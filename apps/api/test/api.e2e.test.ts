import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import type { AddressInfo } from "node:net";
import type { NestExpressApplication } from "@nestjs/platform-express";
import {
	account,
	createDbConnection,
	type Database,
	scoreCalculations,
	scoringCriteria,
	scoringPolicyChanges,
	targets,
	user,
} from "@workspace/db";
import { runMigrations } from "@workspace/db/migrate";
import { provisionUser } from "@workspace/db/provision-user";
import { DEMO_USERS, seedDatabase } from "@workspace/db/seed";
import { and, eq } from "drizzle-orm";
import { createRegistryServer } from "../../registry/src/index";
import { createConfiguredApp } from "../src/app.factory";
import { DATABASE_TOKEN } from "../src/core/database/database.module";
import type { ReplayCalculationResponseDto } from "../src/modules/calculations/dto/replay-calculation-response.dto";
import {
	RegistryClientService,
	type RegistryFetchResult,
} from "../src/modules/registry/registry-client.service";
import type { ScoringCriterionResponseDto } from "../src/modules/scoring-criteria/dto/scoring-criterion-response.dto";
import type {
	EnrichTargetResultDto,
	TargetDetailDto,
	TargetListItemDto,
} from "../src/modules/targets/dto/target.dto";
import type { TargetPageDto } from "../src/modules/targets/dto/target-page.dto";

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
			await db.delete(scoringPolicyChanges);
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

	test("reports database readiness separately from process liveness", async () => {
		expect((await apiFetch("/api/health/ready")).status).toBe(200);
		const db = app.get<Database>(DATABASE_TOKEN);
		const execute = spyOn(db, "execute").mockImplementationOnce(() => {
			throw new Error("Database unavailable");
		});
		try {
			expect((await apiFetch("/api/health/ready")).status).toBe(503);
			expect((await apiFetch("/api/health")).status).toBe(200);
		} finally {
			execute.mockRestore();
		}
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

	test("preserves a CSV import that completes during registry enrichment", async () => {
		const header =
			"siren,nom,entite,chiffre_affaires,effectif,naf,region,resultat_net";
		const importTarget = (headcount: string) =>
			apiFetch("/api/targets/import", {
				method: "POST",
				token: horusToken,
				body: JSON.stringify({
					csv: `${header}\n888888888,Concurrent SAS,Horus,900000,${headcount},6201Z,Grand Est,`,
				}),
			});
		const form = new FormData();
		form.set(
			"file",
			new File(
				[`${header}\n888888888,Concurrent SAS,Horus,900000,,6201Z,Grand Est,`],
				"cibles.csv",
				{ type: "text/csv" },
			),
		);
		const created = await apiFetch("/api/targets/import", {
			method: "POST",
			token: horusToken,
			body: form,
		});
		expect(created.status).toBe(200);
		const { targets } = (await created.json()) as {
			targets: TargetListItemDto[];
		};
		const target = targets.find((item) => item.siren === "888888888");
		if (!target) throw new Error("Expected imported target");

		const entered = Promise.withResolvers<void>();
		const registry = Promise.withResolvers<RegistryFetchResult>();
		const fetchCompany = spyOn(
			app.get(RegistryClientService),
			"fetchCompany",
		).mockImplementationOnce(() => {
			entered.resolve();
			return registry.promise;
		});
		const pending = apiFetch(`/api/targets/${target.id}/enrich`, {
			method: "POST",
			token: horusToken,
		});
		try {
			await Promise.race([
				entered.promise,
				pending.then((response) => {
					throw new Error(`Enrichment completed early: ${response.status}`);
				}),
			]);
			expect((await importTarget("23")).status).toBe(200);
		} finally {
			registry.resolve({ status: "unavailable", reason: "Panne simulée" });
			fetchCompany.mockRestore();
		}
		const response = await pending;
		expect(response.status).toBe(200);
		const result = (await response.json()) as EnrichTargetResultDto;
		expect(result.target.values.effectif).toBe(23);
		expect(result.target.fieldMetadata.effectif.origin).toBe("csv");
		expect(result.target.latestCalculation?.inputsSnapshot.effectif.value).toBe(
			23,
		);
		expect(result.unavailableFields).toEqual(["resultat_net"]);
	});

	test("rejects null criteria and rolls back a batch when a later criterion conflicts", async () => {
		const request = (path: string, body: unknown) =>
			apiFetch(path, {
				method: "PATCH",
				token: horusToken,
				body: JSON.stringify(body),
			});
		const listCriteria = async () =>
			(await (
				await apiFetch("/api/scoring-criteria", { token: horusToken })
			).json()) as ScoringCriterionResponseDto[];
		expect(
			(await request("/api/scoring-criteria/naf", { prefixes: null })).status,
		).toBe(400);

		const criteria = await listCriteria();
		const revenue = criteria.find((item) => item.key === "chiffre_affaires");
		const naf = criteria.find((item) => item.key === "naf");
		if (!revenue || !naf) throw new Error("Expected seeded criteria");
		const updates = [
			{
				key: revenue.key,
				weight: revenue.weight + 1,
				expectedUpdatedAt: revenue.updatedAt,
			},
			{
				key: naf.key,
				weight: naf.weight + 1,
				expectedUpdatedAt: "2000-01-01T00:00:00.000Z",
			},
		] as const;
		expect((await request("/api/scoring-criteria", { updates })).status).toBe(
			409,
		);
		expect(await listCriteria()).toEqual(criteria);
		const currentUpdates = [
			updates[0],
			{ ...updates[1], expectedUpdatedAt: naf.updatedAt },
		];
		expect(
			(await request("/api/scoring-criteria", { updates: currentUpdates }))
				.status,
		).toBe(200);
		const updated = await listCriteria();
		expect(updated.find((item) => item.key === revenue.key)?.weight).toBe(
			revenue.weight + 1,
		);
		expect(updated.find((item) => item.key === naf.key)?.weight).toBe(
			naf.weight + 1,
		);
	});

	test("repairs a demo user without credentials and a demo target without a snapshot on reseed", async () => {
		const dbUrl = process.env.DATABASE_URL;
		const { db, close } = createDbConnection(dbUrl);
		try {
			const [target] = await db
				.select({ id: targets.id })
				.from(targets)
				.where(
					and(eq(targets.entity, "Horus"), eq(targets.siren, "111111111")),
				);
			const demoUser = DEMO_USERS.find(({ entity }) => entity === "Horus");
			if (!target || !demoUser) throw new Error("Expected demo fixtures");

			await db.delete(account).where(eq(account.userId, demoUser.id));
			await db
				.delete(scoreCalculations)
				.where(eq(scoreCalculations.targetId, target.id));
			await seedDatabase(dbUrl, { demo: true });
			await seedDatabase(dbUrl, { demo: true });

			await signIn(demoUser.email, demoUser.password);
			const calculations = await db
				.select()
				.from(scoreCalculations)
				.where(eq(scoreCalculations.targetId, target.id));
			expect(calculations).toHaveLength(1);
			expect(calculations[0]?.triggerSource).toBe("seed");
		} finally {
			await close();
		}
	});

	test("allows both entities to score the same SIREN with private data and history", async () => {
		const siren = "222222222";
		const strongList = await apiFetch("/api/targets", { token: strongToken });
		const strongTargets = (await strongList.json()) as TargetListItemDto[];
		const strongTarget = strongTargets.find((target) => target.siren === siren);
		if (!strongTarget?.latestCalculation) {
			throw new Error("Expected the seeded Strong target and score");
		}
		const strongDetailPath = `/api/targets/${strongTarget.id}`;
		const strongBefore = (await (
			await apiFetch(strongDetailPath, { token: strongToken })
		).json()) as TargetDetailDto;

		const importForHorus = async (revenue: number, headcount: string) => {
			const response = await apiFetch("/api/targets/import", {
				token: horusToken,
				method: "POST",
				body: JSON.stringify({
					csv: `siren,nom,entite,chiffre_affaires,effectif,naf,region,resultat_net\n${siren},Beta Conseil,Horus,${revenue},${headcount},6201Z,Grand Est,50000`,
				}),
			});
			expect(response.status).toBe(200);
			const { targets } = (await response.json()) as {
				targets: TargetListItemDto[];
			};
			const [target, ...duplicates] = targets.filter(
				(item) => item.siren === siren,
			);
			expect(duplicates).toHaveLength(0);
			if (!target?.latestCalculation) {
				throw new Error("Expected a single Horus target and score");
			}
			expect(target.entity).toBe("Horus");
			return target;
		};

		const created = await importForHorus(900_000, "32");
		const updated = await importForHorus(950_000, "");
		expect(created.id).not.toBe(strongTarget.id);
		expect(updated.id).toBe(created.id);

		const horusDetailPath = `/api/targets/${created.id}`;
		const horusDetail = (await (
			await apiFetch(horusDetailPath, { token: horusToken })
		).json()) as TargetDetailDto;
		expect(horusDetail.values.chiffre_affaires).toBe(950_000);
		expect(horusDetail.values.effectif).toBe(32);
		expect(horusDetail.calculations).toHaveLength(2);
		const strongAfter = (await (
			await apiFetch(strongDetailPath, { token: strongToken })
		).json()) as TargetDetailDto;
		expect(strongAfter).toEqual(strongBefore);

		expect(
			(await apiFetch(strongDetailPath, { token: horusToken })).status,
		).toBe(403);
		expect(
			(await apiFetch(horusDetailPath, { token: strongToken })).status,
		).toBe(403);
		expect(
			(
				await apiFetch(
					`/api/calculations/${strongTarget.latestCalculation.id}/replay`,
					{ token: horusToken },
				)
			).status,
		).toBe(403);
	});

	test("paginates, searches and sorts the signed-in entity’s targets", async () => {
		const csv = [
			"siren,nom,entite,chiffre_affaires,effectif,naf,region,resultat_net",
			"911000001,Portefeuille Alpha,Horus,1000000,12,6201Z,Grand Est,85000",
			"911000002,Portefeuille Beta,Horus,3500000,50,7022Z,Occitanie,-1",
			"911000003,Portefeuille 100%,Horus,,,,,",
		].join("\n");
		const imported = await apiFetch("/api/targets/import", {
			method: "POST",
			token: horusToken,
			body: JSON.stringify({ csv }),
		});
		expect(imported.status).toBe(200);

		const getPage = async (query: string, token = horusToken) => {
			const response = await apiFetch(`/api/targets/page?${query}`, { token });
			expect(response.status).toBe(200);
			return (await response.json()) as TargetPageDto;
		};

		const first = await getPage(
			"search=PORTEFEUILLE&sortBy=score&order=asc&limit=1",
		);
		expect(first).toMatchObject({ total: 3, limit: 1, page: 1 });
		expect(first.targets.map((target) => target.name)).toEqual([
			"Portefeuille Beta",
		]);
		const second = await getPage(
			"search=portefeuille&sortBy=score&order=asc&limit=1&page=2",
		);
		expect(second.targets.map((target) => target.name)).toEqual([
			"Portefeuille Alpha",
		]);
		const last = await getPage(
			"search=portefeuille&sortBy=score&order=asc&limit=1&page=99",
		);
		expect(last).toMatchObject({ page: 3, total: 3 });
		expect(last.targets.map((target) => target.name)).toEqual([
			"Portefeuille 100%",
		]);

		const byName = await getPage("search=portefeuille&sortBy=name&order=desc");
		expect(byName.targets.map((target) => target.name)).toEqual([
			"Portefeuille Beta",
			"Portefeuille Alpha",
			"Portefeuille 100%",
		]);
		const byCompleteness = await getPage(
			"search=portefeuille&sortBy=completeness",
		);
		expect(
			byCompleteness.targets.map(
				(target) => target.latestCalculation?.completeness,
			),
		).toEqual([100, 100, 0]);
		const byDate = await getPage(
			"search=portefeuille&sortBy=calculatedAt&limit=1",
		);
		expect(byDate.targets[0]?.name).toBe("Portefeuille 100%");

		const literal = await getPage("search=%25");
		expect(literal.targets.map((target) => target.name)).toEqual([
			"Portefeuille 100%",
		]);
		const unfiltered = await getPage("");
		expect(literal.entityTotal).toBe(unfiltered.total);
		expect(literal.averageScore).toBe(unfiltered.averageScore);
		expect(literal.unavailableCount).toBe(unfiltered.unavailableCount);
		const fullList = await apiFetch("/api/targets", { token: horusToken });
		expect(fullList.status).toBe(200);
		expect(await fullList.json()).toEqual(unfiltered.targets);

		const otherEntity = await getPage("search=portefeuille", strongToken);
		expect(otherEntity).toMatchObject({ targets: [], total: 0 });

		expect((await apiFetch("/api/targets/page")).status).toBe(401);
		expect(
			(await apiFetch("/api/targets/page?limit=101", { token: horusToken }))
				.status,
		).toBe(400);
		expect(
			(await apiFetch("/api/targets/page?sortBy=entity", { token: horusToken }))
				.status,
		).toBe(400);
	});

	test("can omit the full target list after import and bulk recalculation", async () => {
		const csv = [
			"siren,nom,entite,chiffre_affaires,effectif,naf,region,resultat_net",
			"911000004,Zèbre Éditions,Strong,1000000,12,6201Z,Grand Est,85000",
			"911000005,Éclair Éditions,Strong,1000000,12,6201Z,Grand Est,85000",
		].join("\n");
		const form = new FormData();
		form.set("file", new File([csv], "cibles.csv", { type: "text/csv" }));
		const imported = await apiFetch(
			"/api/targets/import?includeTargets=false",
			{
				method: "POST",
				token: strongToken,
				body: form,
			},
		);
		expect(imported.status).toBe(200);
		expect(await imported.json()).toEqual({ importedCount: 2 });

		const recalculate = (query = "") =>
			apiFetch(`/api/targets/recalculate${query}`, {
				method: "POST",
				token: strongToken,
			});
		const countOnly = await recalculate("?includeTargets=false");
		expect(countOnly.status).toBe(200);
		expect(await countOnly.json()).toEqual({ recalculatedCount: 4 });
		const full = await recalculate();
		expect(full.status).toBe(200);
		const result = (await full.json()) as {
			recalculatedCount: number;
			targets: TargetListItemDto[];
		};
		expect(result.recalculatedCount).toBe(4);
		expect(result.targets).toHaveLength(4);

		const page = await apiFetch("/api/targets/page", { token: strongToken });
		expect(page.status).toBe(200);
		const pageData = (await page.json()) as TargetPageDto;
		expect(pageData.targets).toEqual(result.targets);
	});

	test("scopes scoring policy and its audit trail to the authenticated entity", async () => {
		const policyPath = "/api/scoring-criteria";
		const strongPolicy = await (
			await apiFetch(policyPath, { token: strongToken })
		).json();
		const change = await apiFetch(`${policyPath}/naf`, {
			method: "PATCH",
			token: horusToken,
			body: JSON.stringify({ weight: 81 }),
		});
		expect(change.status).toBe(200);
		expect(await change.json()).toMatchObject({ key: "naf", weight: 81 });
		expect(
			await (await apiFetch(policyPath, { token: strongToken })).json(),
		).toEqual(strongPolicy);

		for (const [token, expectedNafWeight] of [
			[horusToken, 81],
			[strongToken, 25],
		] as const) {
			const response = await apiFetch("/api/targets", { token });
			const [target] = (await response.json()) as TargetListItemDto[];
			if (!target) throw new Error("Expected a seeded target.");
			const recalculated = await apiFetch(
				`/api/targets/${target.id}/recalculate`,
				{ method: "POST", token },
			);
			expect(recalculated.status).toBe(200);
			const detail = (await recalculated.json()) as TargetDetailDto;
			expect(
				detail.latestCalculation?.rulesSnapshot.find(
					(rule) => rule.key === "naf",
				)?.weight,
			).toBe(expectedNafWeight);
		}

		const db = app.get<Database>(DATABASE_TOKEN);
		const changes = await db
			.select()
			.from(scoringPolicyChanges)
			.where(eq(scoringPolicyChanges.criterionKey, "naf"));
		expect(changes).toContainEqual(
			expect.objectContaining({
				entity: "Horus",
				changedByUserId: "user-horus-demo",
				next: expect.objectContaining({ weight: 81 }),
			}),
		);
		expect(changes.every((entry) => entry.entity === "Horus")).toBe(true);
	});

	test("provisions an analyst who can read but cannot update scoring policy", async () => {
		const dbUrl = process.env.TEST_DATABASE_URL;
		if (!dbUrl) throw new Error("Expected TEST_DATABASE_URL.");
		const email = `analyst-${crypto.randomUUID()}@example.test`;
		const password = crypto.randomUUID();
		const id = await provisionUser(dbUrl, {
			email,
			name: "Analyst",
			entity: "Strong",
			password,
		});
		const db = app.get<Database>(DATABASE_TOKEN);
		try {
			const token = await signIn(email, password);
			expect((await apiFetch("/api/scoring-criteria", { token })).status).toBe(
				200,
			);
			expect(
				(
					await apiFetch("/api/scoring-criteria/naf", {
						method: "PATCH",
						token,
						body: JSON.stringify({ weight: 100 }),
					})
				).status,
			).toBe(403);
		} finally {
			await db.delete(user).where(eq(user.id, id));
		}
	});
});
