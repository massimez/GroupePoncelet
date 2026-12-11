import {
	buildInputsSnapshot,
	CRITERION_KEYS,
	computeScore,
	createEmptyFieldMetadata,
	DEFAULT_SCORING_RULES,
	type EntityName,
	parseTargetsCsv,
	type ScoringCriterionRule,
	SEED_CSV_CONTENT,
	type TargetFieldValues,
} from "@workspace/domain";
import { hashPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";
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
): Promise<void> {
	const { db, close } = createDbConnection(databaseUrl);

	try {
		// 1. Seed demo users for Horus and Strong (idempotent)
		for (const demoUser of DEMO_USERS) {
			const existingUsers = await db
				.select({ id: user.id })
				.from(user)
				.where(eq(user.email, demoUser.email))
				.limit(1);

			if (existingUsers.length === 0) {
				const passwordHash = await hashPassword(demoUser.password);
				await db.insert(user).values({
					id: demoUser.id,
					name: demoUser.name,
					email: demoUser.email,
					emailVerified: true,
					entity: demoUser.entity,
				});
				await db.insert(account).values({
					id: `acc-${demoUser.id}`,
					accountId: demoUser.id,
					providerId: "credential",
					userId: demoUser.id,
					password: passwordHash,
				});
			}
		}

		// 2. Seed default scoring criteria (idempotent)
		for (const criterion of DEFAULT_SCORING_RULES) {
			await db
				.insert(scoringCriteria)
				.values({
					key: criterion.key,
					label: criterion.label,
					weight: criterion.weight,
					ruleType: criterion.rule.type,
					ruleConfig: criterion.rule,
				})
				.onConflictDoNothing({ target: scoringCriteria.key });
		}

		const dbCriteria = await db.select().from(scoringCriteria);
		const activeRules: ScoringCriterionRule[] = CRITERION_KEYS.map((key) => {
			const row = dbCriteria.find((c) => c.key === key);
			if (!row) {
				throw new Error(`Missing scoring criterion "${key}" in database.`);
			}
			return {
				key: row.key,
				label: row.label,
				weight: row.weight,
				rule: row.ruleConfig,
			};
		});

		// 3. Seed 5 fictional companies from the specification CSV (idempotent)
		const parsedTargets = parseTargetsCsv(SEED_CSV_CONTENT);
		const importedAt = new Date().toISOString();

		for (const parsed of parsedTargets) {
			const existing = await db
				.select({ id: targets.id })
				.from(targets)
				.where(eq(targets.siren, parsed.siren))
				.limit(1);

			if (existing.length > 0) {
				continue;
			}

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

			const [inserted] = await db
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
				.returning();

			if (!inserted) {
				continue;
			}

			const fieldValues: TargetFieldValues = {
				chiffre_affaires: inserted.revenue,
				effectif: inserted.headcount,
				naf: inserted.nafCode,
				region: inserted.region,
				resultat_net: inserted.netIncome,
			};
			const inputsSnapshot = buildInputsSnapshot(
				fieldValues,
				inserted.fieldMetadata,
			);
			const computed = computeScore(inputsSnapshot, activeRules);

			await db.insert(scoreCalculations).values({
				targetId: inserted.id,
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

		console.log("[db] Seed completed successfully.");
	} finally {
		await close();
	}
}

if (import.meta.main) {
	seedDatabase().catch((error: unknown) => {
		console.error("[db] Seed failed:", error);
		process.exit(1);
	});
}
