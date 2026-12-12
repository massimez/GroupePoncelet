import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AddressInfo } from "node:net";
import type { NestExpressApplication } from "@nestjs/platform-express";
import {
	createDbConnection,
	scoreCalculations,
	scoringCriteria,
	targets,
} from "@workspace/db";
import { runMigrations } from "@workspace/db/migrate";
import { DEMO_USERS, seedDatabase } from "@workspace/db/seed";
import { createRegistryServer } from "../../registry/src/index";
import { createConfiguredApp } from "../src/app.factory";
import type { ReplayCalculationResponseDto } from "../src/modules/calculations/dto/replay-calculation-response.dto";
import type {
	EnrichTargetResultDto,
	TargetDetailDto,
	TargetListItemDto,
} from "../src/modules/targets/dto/target.dto";

describe("NestJS API E2E (Auth, Entity Isolation, Registry Resilience, Replay)", () => {
	let app: NestExpressApplication;
	let apiBaseUrl: string;
	let registryServer: ReturnType<typeof createRegistryServer>;
	let horusToken: string;
	let strongToken: string;
	const originalEnv = {
		DATABASE_URL: process.env.DATABASE_URL,
		REGISTRY_URL: process.env.REGISTRY_URL,
		REGISTRY_TIMEOUT_MS: process.env.REGISTRY_TIMEOUT_MS,
	};

	async function signIn(email: string, password: string): Promise<string> {
		const res = await fetch(`${apiBaseUrl}/api/auth/sign-in/email`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ email, password }),
		});
		expect(res.status).toBe(200);
		const data = (await res.json()) as { token?: string };
		const headerToken = res.headers.get("set-auth-token");
		const token = data.token ?? headerToken;
		expect(token).toBeTruthy();
		return token as string;
	}

	async function apiFetch(
		path: string,
		options: RequestInit & { token?: string } = {},
	) {
		const headers = new Headers(options.headers);
		if (options.token) {
			headers.set("Authorization", `Bearer ${options.token}`);
		}
		if (
			options.body &&
			typeof options.body === "string" &&
			!headers.has("Content-Type")
		) {
			headers.set("Content-Type", "application/json");
		}
		return fetch(`${apiBaseUrl}${path}`, {
			...options,
			headers,
		});
	}

	beforeAll(async () => {
		const dbUrl = process.env.TEST_DATABASE_URL;
		if (!dbUrl || !/^\/[a-zA-Z0-9_]*_test$/.test(new URL(dbUrl).pathname)) {
			throw new Error(
				"TEST_DATABASE_URL must point to a dedicated PostgreSQL database ending in _test.",
			);
		}
		if (
			originalEnv.DATABASE_URL &&
			new URL(originalEnv.DATABASE_URL).pathname === new URL(dbUrl).pathname
		) {
			throw new Error("The application and test database names must differ.");
		}
		process.env.DATABASE_URL = dbUrl;
		await runMigrations(dbUrl);

		// Reset domain tables so E2E starts from a deterministic seeded state
		const { db, close } = createDbConnection(dbUrl);
		try {
			await db.delete(scoreCalculations);
			await db.delete(targets);
			await db.delete(scoringCriteria);
		} finally {
			await close();
		}

		await seedDatabase(dbUrl, { demo: true });

		// Start real mock registry server on ephemeral port
		registryServer = createRegistryServer();
		await new Promise<void>((resolve) => {
			registryServer.listen(0, "127.0.0.1", () => resolve());
		});
		const registryAddress = registryServer.address() as AddressInfo;
		process.env.REGISTRY_URL = `http://127.0.0.1:${registryAddress.port}`;
		process.env.REGISTRY_TIMEOUT_MS = "1500";

		// Start real NestJS app on ephemeral port
		app = await createConfiguredApp();
		await app.listen(0, "127.0.0.1");
		const httpServer = app.getHttpServer();
		const address = httpServer.address() as AddressInfo;
		apiBaseUrl = `http://127.0.0.1:${address.port}`;

		const horusUser = DEMO_USERS[0];
		const strongUser = DEMO_USERS[1];
		if (!horusUser || !strongUser) {
			throw new Error("Missing demo users");
		}
		horusToken = await signIn(horusUser.email, horusUser.password);
		strongToken = await signIn(strongUser.email, strongUser.password);
	});

	afterAll(async () => {
		await app?.close();
		if (registryServer) {
			await new Promise<void>((resolve) => {
				registryServer.close(() => resolve());
			});
		}
		for (const [key, value] of Object.entries(originalEnv)) {
			if (value === undefined) {
				delete process.env[key];
			} else {
				process.env[key] = value;
			}
		}
	});

	test("rejects unauthenticated requests to protected endpoints while keeping /api/health public", async () => {
		const healthRes = await apiFetch("/api/health");
		expect(healthRes.status).toBe(200);

		const targetsRes = await apiFetch("/api/targets");
		expect(targetsRes.status).toBe(401);
	});

	test("enforces server-side entity isolation across list, detail, enrich, recalculate, replay, and import", async () => {
		const horusListRes = await apiFetch("/api/targets", { token: horusToken });
		expect(horusListRes.status).toBe(200);
		const horusTargets = (await horusListRes.json()) as TargetListItemDto[];
		expect(horusTargets).toHaveLength(3);
		expect(horusTargets.every((t) => t.entity === "Horus")).toBe(true);

		const strongListRes = await apiFetch("/api/targets", {
			token: strongToken,
		});
		expect(strongListRes.status).toBe(200);
		const strongTargets = (await strongListRes.json()) as TargetListItemDto[];
		expect(strongTargets).toHaveLength(2);
		expect(strongTargets.every((t) => t.entity === "Strong")).toBe(true);

		const strongTarget = strongTargets[0];
		expect(strongTarget?.latestCalculation).toBeDefined();
		if (!strongTarget?.latestCalculation) {
			throw new Error("Expected seeded Strong target with calculation");
		}
		const strongId = strongTarget.id;
		const strongCalcId = strongTarget.latestCalculation.id;

		// Horus user attempting direct API calls against a Strong target MUST get 403 Forbidden
		const detailRes = await apiFetch(`/api/targets/${strongId}`, {
			token: horusToken,
		});
		expect(detailRes.status).toBe(403);

		const enrichRes = await apiFetch(`/api/targets/${strongId}/enrich`, {
			method: "POST",
			token: horusToken,
			body: JSON.stringify({}),
		});
		expect(enrichRes.status).toBe(403);

		const recalcRes = await apiFetch(`/api/targets/${strongId}/recalculate`, {
			method: "POST",
			token: horusToken,
		});
		expect(recalcRes.status).toBe(403);

		const replayRes = await apiFetch(
			`/api/calculations/${strongCalcId}/replay`,
			{
				token: horusToken,
			},
		);
		expect(replayRes.status).toBe(403);

		// Horus user importing a CSV row for Strong MUST get 403 Forbidden
		const crossImportRes = await apiFetch("/api/targets/import", {
			method: "POST",
			token: horusToken,
			body: JSON.stringify({
				csv: "siren,nom,entite,chiffre_affaires,effectif,naf,region,resultat_net\n999999999,Intruder SAS,Strong,1000000,10,6201Z,Grand Est,50000",
			}),
		});
		expect(crossImportRes.status).toBe(403);
	});

	test("handles external registry outage gracefully without overwriting existing CSV values", async () => {
		const strongListRes = await apiFetch("/api/targets", {
			token: strongToken,
		});
		const strongTargets = (await strongListRes.json()) as TargetListItemDto[];
		const betaConseil = strongTargets.find((t) => t.siren === "222222222");
		expect(betaConseil).toBeDefined();
		if (!betaConseil) {
			throw new Error("Expected seeded Beta Conseil target");
		}
		const betaId = betaConseil.id;

		// 1. Trigger simulated outage on Beta Conseil (effectif=8 from CSV, resultat_net=null, CA=null)
		const outageRes = await apiFetch(`/api/targets/${betaId}/enrich`, {
			method: "POST",
			token: strongToken,
			body: JSON.stringify({ simulateFailure: true }),
		});
		expect(outageRes.status).toBe(200);
		const outageBody = (await outageRes.json()) as EnrichTargetResultDto;
		expect(outageBody.registryStatus).toBe("unavailable");
		expect(outageBody.unavailableFields).toEqual(["resultat_net"]);

		// Existing CSV value (effectif=8) MUST remain untouched
		expect(outageBody.target.values.effectif).toBe(8);
		expect(outageBody.target.fieldMetadata.effectif?.origin).toBe("csv");
		expect(outageBody.target.fieldMetadata.effectif?.unavailable).toBe(false);

		// Empty registry field (resultat_net) MUST be marked unavailable; non-registry CA remains unknown
		const outageCriteria = Object.fromEntries(
			(outageBody.target.latestCalculation?.criteriaResults ?? []).map((c) => [
				c.key,
				c.status,
			]),
		);
		expect(outageCriteria.resultat_net).toBe("unavailable");
		expect(outageCriteria.chiffre_affaires).toBe("unknown");
		expect(outageCriteria.effectif).toBe("match");
		expect(outageBody.target.latestCalculation?.hasUnavailableCriteria).toBe(
			true,
		);

		// 2. Now enrich when registry is healthy: must keep effectif=8 (csv) and fill only resultat_net=42000 (registre)
		const okRes = await apiFetch(`/api/targets/${betaId}/enrich`, {
			method: "POST",
			token: strongToken,
			body: JSON.stringify({ simulateFailure: false }),
		});
		expect(okRes.status).toBe(200);
		const okBody = (await okRes.json()) as EnrichTargetResultDto;
		expect(okBody.registryStatus).toBe("ok");
		expect(okBody.enrichedFields).toEqual(["resultat_net"]);
		expect(okBody.target.values.effectif).toBe(8);
		expect(okBody.target.fieldMetadata.effectif?.origin).toBe("csv");
		expect(okBody.target.values.resultat_net).toBe(42_000);
		expect(okBody.target.fieldMetadata.resultat_net?.origin).toBe("registre");
		expect(okBody.target.fieldMetadata.resultat_net?.updatedAt).toBeTruthy();
		expect(okBody.target.latestCalculation?.hasUnavailableCriteria).toBe(false);
		expect(okBody.target.latestCalculation?.completeness).toBe(70);
	});

	test("replays historical calculations identically after live weights are modified", async () => {
		const horusListRes = await apiFetch("/api/targets", { token: horusToken });
		const horusTargets = (await horusListRes.json()) as TargetListItemDto[];
		const gamma = horusTargets.find((t) => t.siren === "333333333");
		expect(gamma?.latestCalculation).toBeDefined();
		if (!gamma?.latestCalculation) {
			throw new Error("Expected seeded Gamma Data target with calculation");
		}
		const gammaId = gamma.id;
		const originalCalcId = gamma.latestCalculation.id;
		expect(gamma.latestCalculation.score).toBe(25);

		// Change NAF weight from 25 to 75
		const patchRes = await apiFetch("/api/scoring-criteria/naf", {
			method: "PATCH",
			token: horusToken,
			body: JSON.stringify({ weight: 75 }),
		});
		expect(patchRes.status).toBe(200);

		// Recalculate Gamma Data with new weights -> score becomes 75 / 150 = 50
		const recalcRes = await apiFetch(`/api/targets/${gammaId}/recalculate`, {
			method: "POST",
			token: horusToken,
		});
		expect(recalcRes.status).toBe(200);
		const updatedGamma = (await recalcRes.json()) as TargetDetailDto;
		expect(updatedGamma.latestCalculation?.score).toBe(50);

		// Replay original calculation -> must still match recorded 25
		const replayRes = await apiFetch(
			`/api/calculations/${originalCalcId}/replay`,
			{
				token: horusToken,
			},
		);
		expect(replayRes.status).toBe(200);
		const replayData = (await replayRes.json()) as ReplayCalculationResponseDto;
		expect(replayData.matchesRecorded).toBe(true);
		expect(replayData.recordedScore).toBe(25);
		expect(replayData.recomputedScore).toBe(25);

		// Restore default NAF weight
		const restoreRes = await apiFetch("/api/scoring-criteria/naf", {
			method: "PATCH",
			token: horusToken,
			body: JSON.stringify({ weight: 25 }),
		});
		expect(restoreRes.status).toBe(200);
	});

	test("keeps missing fields as unknown (not unavailable) when SIREN is not found in registry", async () => {
		const importRes = await apiFetch("/api/targets/import", {
			method: "POST",
			token: horusToken,
			body: JSON.stringify({
				csv: "siren,nom,entite,chiffre_affaires,effectif,naf,region,resultat_net\n666666666,Inconnue SAS,Horus,900000,,6201Z,Grand Est,",
			}),
		});
		expect(importRes.status).toBe(200);
		const imported = (await importRes.json()) as {
			targets: TargetListItemDto[];
		};
		const unknownTarget = imported.targets.find((t) => t.siren === "666666666");
		expect(unknownTarget).toBeDefined();
		if (!unknownTarget) {
			throw new Error("Expected imported target with unknown SIREN");
		}

		const enrichRes = await apiFetch(
			`/api/targets/${unknownTarget.id}/enrich`,
			{
				method: "POST",
				token: horusToken,
				body: JSON.stringify({ simulateFailure: false }),
			},
		);
		expect(enrichRes.status).toBe(200);
		const body = (await enrichRes.json()) as EnrichTargetResultDto;
		expect(body.registryStatus).toBe("not_found");
		expect(body.enrichedFields).toEqual([]);
		expect(body.unavailableFields).toEqual([]);
		expect(body.target.latestCalculation?.hasUnavailableCriteria).toBe(false);

		const byKey = Object.fromEntries(
			(body.target.latestCalculation?.criteriaResults ?? []).map((c) => [
				c.key,
				c.status,
			]),
		);
		expect(byKey.effectif).toBe("unknown");
		expect(byKey.resultat_net).toBe("unknown");
	});
});
