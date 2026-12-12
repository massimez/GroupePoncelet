import { describe, expect, test } from "bun:test";
import { parseTargetsCsv } from "./csv";
import { DEFAULT_SCORING_RULES, SEED_CSV_CONTENT } from "./defaults";
import {
	buildInputsSnapshot,
	computeScore,
	formatScoreSummary,
	replayCalculation,
} from "./scoring";
import {
	createEmptyFieldMetadata,
	type ScoringCriterionRule,
	type TargetFieldMetadata,
	type TargetFieldValues,
} from "./types";

function makeInputs(
	values: Partial<TargetFieldValues>,
	metadataOverrides: Partial<TargetFieldMetadata> = {},
) {
	const fullValues: TargetFieldValues = {
		chiffre_affaires: null,
		effectif: null,
		naf: null,
		region: null,
		resultat_net: null,
		...values,
	};
	const baseMeta = createEmptyFieldMetadata();
	const now = "2026-01-15T10:00:00.000Z";
	for (const key of Object.keys(fullValues) as (keyof TargetFieldValues)[]) {
		if (fullValues[key] !== null) {
			baseMeta[key] = { origin: "csv", updatedAt: now, unavailable: false };
		}
	}
	const fullMeta: TargetFieldMetadata = {
		...baseMeta,
		...metadataOverrides,
	};
	return buildInputsSnapshot(fullValues, fullMeta);
}

describe("computeScore", () => {
	test("scores all five seeded companies deterministically with renormalization", () => {
		const parsed = parseTargetsCsv(SEED_CSV_CONTENT);
		const results = parsed.map((target) => ({
			siren: target.siren,
			...computeScore(makeInputs(target.values), DEFAULT_SCORING_RULES),
		}));

		// Alpha Logiciels: all 5 match -> 100 / 100
		expect(results[0]?.score).toBe(100);
		expect(results[0]?.completeness).toBe(100);

		// Beta Conseil: eff=8 (20 match), naf=7022Z (25 no_match), region=Grand Est (15 match) -> 35/60
		expect(results[1]?.score).toBe(58.33);
		expect(results[1]?.completeness).toBe(60);

		// Gamma Data: only naf=6311Z (25) matches out of 100
		expect(results[2]?.score).toBe(25);
		expect(results[2]?.completeness).toBe(100);

		// Delta Info: CA (30), NAF (25), region (15) all match -> 70/70 = 100%, 70% completeness
		expect(results[3]?.score).toBe(100);
		expect(results[3]?.completeness).toBe(70);

		// Epsilon Web: NAF=6312Z (25 match), region=Hauts-de-France (15 no_match) -> 25/40 = 62.5%, 40% completeness
		expect(results[4]?.score).toBe(62.5);
		expect(results[4]?.completeness).toBe(40);
	});

	test("handles exact inclusive and exclusive boundary values", () => {
		const atLowerAndUpperBounds = computeScore(
			makeInputs({
				chiffre_affaires: 500_000,
				effectif: 5,
				naf: "6201Z",
				region: "Grand Est",
				resultat_net: 1,
			}),
			DEFAULT_SCORING_RULES,
		);
		expect(atLowerAndUpperBounds.score).toBe(100);
		expect(
			atLowerAndUpperBounds.criteriaResults.every((c) => c.status === "match"),
		).toBe(true);

		const atUpperBounds = computeScore(
			makeInputs({
				chiffre_affaires: 2_000_000,
				effectif: 30,
				naf: "6399Z",
				region: "grand est",
				resultat_net: 0.01,
			}),
			DEFAULT_SCORING_RULES,
		);
		expect(atUpperBounds.score).toBe(100);

		const justOutsideBounds = computeScore(
			makeInputs({
				chiffre_affaires: 499_999,
				effectif: 4,
				naf: "7022Z",
				region: "Île-de-France",
				resultat_net: 0,
			}),
			DEFAULT_SCORING_RULES,
		);
		expect(justOutsideBounds.score).toBe(0);
		expect(justOutsideBounds.completeness).toBe(100);
		expect(
			justOutsideBounds.criteriaResults.every((c) => c.status === "no_match"),
		).toBe(true);

		const aboveUpperBounds = computeScore(
			makeInputs({
				chiffre_affaires: 2_000_001,
				effectif: 31,
				naf: "6199Z",
				region: "Hauts-de-France",
				resultat_net: -1,
			}),
			DEFAULT_SCORING_RULES,
		);
		expect(aboveUpperBounds.score).toBe(0);
	});

	test("handles edge case where ALL criteria are unknown without NaN", () => {
		const result = computeScore(makeInputs({}), DEFAULT_SCORING_RULES);

		expect(result.score).toBeNull();
		expect(Number.isNaN(result.score)).toBe(false);
		expect(result.completeness).toBe(0);
		expect(result.knownWeight).toBe(0);
		expect(result.totalWeight).toBe(100);
		expect(result.hasUnavailableCriteria).toBe(false);
		expect(result.criteriaResults.every((c) => c.status === "unknown")).toBe(
			true,
		);
	});

	test("distinguishes unknown from unavailable criteria when registry fails", () => {
		const inputs = makeInputs(
			{
				chiffre_affaires: null, // unknown (not registry-backed)
				effectif: null, // unavailable after registry outage
				naf: "6202A",
				region: "Grand Est",
				resultat_net: null, // unavailable after registry outage
			},
			{
				effectif: { origin: null, updatedAt: null, unavailable: true },
				resultat_net: { origin: null, updatedAt: null, unavailable: true },
			},
		);

		const result = computeScore(inputs, DEFAULT_SCORING_RULES);

		expect(result.score).toBe(100); // 40 / 40
		expect(result.completeness).toBe(40);
		expect(result.hasUnavailableCriteria).toBe(true);

		const byKey = Object.fromEntries(
			result.criteriaResults.map((c) => [c.key, c.status]),
		);
		expect(byKey.chiffre_affaires).toBe("unknown");
		expect(byKey.effectif).toBe("unavailable");
		expect(byKey.resultat_net).toBe("unavailable");
		expect(byKey.naf).toBe("match");
		expect(byKey.region).toBe("match");
	});

	test("handles all criteria unavailable cleanly", () => {
		const inputs = makeInputs(
			{},
			{
				chiffre_affaires: { origin: null, updatedAt: null, unavailable: true },
				effectif: { origin: null, updatedAt: null, unavailable: true },
				naf: { origin: null, updatedAt: null, unavailable: true },
				region: { origin: null, updatedAt: null, unavailable: true },
				resultat_net: { origin: null, updatedAt: null, unavailable: true },
			},
		);

		const result = computeScore(inputs, DEFAULT_SCORING_RULES);
		expect(result.score).toBeNull();
		expect(result.completeness).toBe(0);
		expect(result.hasUnavailableCriteria).toBe(true);
	});

	test("replays historical snapshots identically even after live weights change", () => {
		const inputsSnapshot = makeInputs({
			chiffre_affaires: 3_500_000,
			effectif: 45,
			naf: "6311Z",
			region: "Île-de-France",
			resultat_net: -20_000,
		});

		const originalRulesSnapshot: ScoringCriterionRule[] =
			DEFAULT_SCORING_RULES.map((r) => ({ ...r }));
		const original = computeScore(inputsSnapshot, originalRulesSnapshot);

		// Simulate changing live weights later
		const updatedRules: ScoringCriterionRule[] = DEFAULT_SCORING_RULES.map(
			(r) => (r.key === "naf" ? { ...r, weight: 80 } : r),
		);
		const recalculatedWithNewRules = computeScore(inputsSnapshot, updatedRules);
		expect(recalculatedWithNewRules.score).not.toBe(original.score);

		// Replaying the original snapshot must reproduce the exact historical score
		const recorded = {
			...original,
			inputsSnapshot,
			rulesSnapshot: originalRulesSnapshot,
		};
		const replay = replayCalculation(recorded);
		expect(replay.matchesRecorded).toBe(true);
		expect(replay.recomputed.score).toBe(original.score);
		expect(replay.recomputed.completeness).toBe(original.completeness);

		expect(
			replayCalculation({ ...recorded, totalWeight: recorded.totalWeight + 1 })
				.matchesRecorded,
		).toBe(false);
		const criteriaResults = recorded.criteriaResults.map((result) => ({
			...result,
			origin: null,
		}));
		expect(
			replayCalculation({ ...recorded, criteriaResults }).matchesRecorded,
		).toBe(false);
	});

	test("formats score summary with completeness in French", () => {
		expect(formatScoreSummary(84.2, 71.1, false)).toBe(
			"84 % calculé sur 71 % des critères",
		);
		expect(formatScoreSummary(null, 0, false)).toBe(
			"Non calculable (0 % des critères)",
		);
		expect(formatScoreSummary(null, 0, true)).toBe(
			"Non calculable (0 % des critères — source indisponible)",
		);
	});
});
