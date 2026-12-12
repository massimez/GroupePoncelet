import {
	buildInputsSnapshot,
	CRITERION_KEYS,
	computeScore,
	createEmptyFieldMetadata,
	DEFAULT_SCORING_RULES,
	ENTITIES,
	type EntityName,
	parseTargetsCsv,
	type ScoringCriterionRule,
	SEED_CSV_CONTENT,
	type TargetFieldValues,
} from "@workspace/domain";
import { hashPassword } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import { createDbConnection, getDatabaseUrl } from "./index";
import {
	account,
	scoreCalculations,
	scoringCriteria,
	targets,
	user,
} from "./schema";

export const DEMO_USERS: readonly {
	id: string;
	name: string;
	email: string;
	entity: EntityName;
	password: string;
}[] = [
	{
		id: "user-horus-demo",
		name: "Camille Laurent (Horus)",
		email: "horus@poncelet.demo",
		entity: "Horus",
		password: "Poncelet2026!",
	},
	{
		id: "user-strong-demo",
		name: "Thomas Moreau (Strong)",
		email: "strong@poncelet.demo",
		entity: "Strong",
		password: "Poncelet2026!",
	},
];

export async function seedDatabase(
	databaseUrl = getDatabaseUrl(),
	{ demo = false } = {},
): Promise<void> {
	const { db, close } = createDbConnection(databaseUrl);

	try {
		await db.transaction(async (tx) => {
			for (const demoUser of demo ? DEMO_USERS : []) {
				await tx
					.insert(user)
					.values({
						id: demoUser.id,
						name: demoUser.name,
						email: demoUser.email,
						emailVerified: true,
						entity: demoUser.entity,
						canManageScoring: true,
					})
					.onConflictDoNothing();

				const [seededUser] = await tx
					.select({ id: user.id })
					.from(user)
					.where(eq(user.email, demoUser.email))
					.for("update");
				if (seededUser?.id !== demoUser.id) {
					continue;
				}
				const accountId = `acc-${demoUser.id}`;
				const [credential] = await tx
					.select({ id: account.id })
					.from(account)
					.where(eq(account.id, accountId));
				if (!credential) {
					await tx.insert(account).values({
						id: accountId,
						accountId: demoUser.id,
						providerId: "credential",
						userId: demoUser.id,
						password: await hashPassword(demoUser.password),
					});
				}
			}

			await tx
				.insert(scoringCriteria)
				.values(
					ENTITIES.flatMap((entity) =>
						DEFAULT_SCORING_RULES.map((criterion) => ({
							entity,
							key: criterion.key,
							label: criterion.label,
							weight: criterion.weight,
							ruleType: criterion.rule.type,
							ruleConfig: criterion.rule,
						})),
					),
				)
				.onConflictDoNothing({
					target: [scoringCriteria.entity, scoringCriteria.key],
				});

			if (!demo) return;

			const dbCriteria = await tx.select().from(scoringCriteria);
			const rulesByEntity = new Map<EntityName, ScoringCriterionRule[]>();
			for (const entity of ENTITIES) {
				const rows = dbCriteria.filter(
					(criterion) => criterion.entity === entity,
				);
				rulesByEntity.set(
					entity,
					CRITERION_KEYS.map((key) => {
						const row = rows.find((criterion) => criterion.key === key);
						if (!row) {
							throw new Error(
								`Missing scoring criterion "${key}" for "${entity}".`,
							);
						}
						return {
							key: row.key,
							label: row.label,
							weight: row.weight,
							rule: row.ruleConfig,
						};
					}),
				);
			}

			// 3. Seed 5 fictional companies from the specification CSV (idempotent)
			const parsedTargets = parseTargetsCsv(SEED_CSV_CONTENT);
			const importedAt = new Date().toISOString();

			for (const parsed of parsedTargets) {
				const metadata = createEmptyFieldMetadata();
				for (const key of CRITERION_KEYS) {
					if (parsed.values[key] !== null) {
						metadata[key] = {
							origin: "csv",
							updatedAt: importedAt,
							unavailable: false,
						};
					}
				}

				await tx
					.insert(targets)
					.values({
						siren: parsed.siren,
						name: parsed.name,
						entity: parsed.entity,
						revenue: parsed.values.chiffre_affaires,
						headcount: parsed.values.effectif,
						nafCode: parsed.values.naf,
						region: parsed.values.region,
						netIncome: parsed.values.resultat_net,
						fieldMetadata: metadata,
					})
					.onConflictDoNothing({ target: [targets.entity, targets.siren] });

				const [seeded] = await tx
					.select()
					.from(targets)
					.where(
						and(
							eq(targets.entity, parsed.entity),
							eq(targets.siren, parsed.siren),
						),
					)
					.for("update");
				if (!seeded) {
					continue;
				}
				const [calculation] = await tx
					.select({ id: scoreCalculations.id })
					.from(scoreCalculations)
					.where(eq(scoreCalculations.targetId, seeded.id))
					.limit(1);
				if (calculation) {
					continue;
				}

				const fieldValues: TargetFieldValues = {
					chiffre_affaires: seeded.revenue,
					effectif: seeded.headcount,
					naf: seeded.nafCode,
					region: seeded.region,
					resultat_net: seeded.netIncome,
				};
				const inputsSnapshot = buildInputsSnapshot(
					fieldValues,
					seeded.fieldMetadata,
				);
				const activeRules = rulesByEntity.get(seeded.entity);
				if (!activeRules) {
					throw new Error(`Missing scoring rules for "${seeded.entity}".`);
				}
				const computed = computeScore(inputsSnapshot, activeRules);

				await tx.insert(scoreCalculations).values({
					targetId: seeded.id,
					triggeredByUserId: null,
					triggerSource: "seed",
					inputsSnapshot,
					rulesSnapshot: activeRules,
					criteriaResults: computed.criteriaResults,
					score: computed.score,
					completeness: computed.completeness,
					matchedWeight: computed.matchedWeight,
					knownWeight: computed.knownWeight,
					totalWeight: computed.totalWeight,
					hasUnavailableCriteria: computed.hasUnavailableCriteria,
				});
			}
		});

		console.log("[db] Seed completed successfully.");
	} finally {
		await close();
	}
}

if (import.meta.main) {
	seedDatabase(undefined, {
		demo: process.env.SEED_DEMO_DATA === "true",
	}).catch((error: unknown) => {
		console.error("[db] Seed failed:", error);
		process.exit(1);
	});
}
