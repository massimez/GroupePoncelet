import {
	CRITERION_KEYS,
	type CriterionEvaluationResult,
	type CriterionStatus,
	type RecordedCalculationSnapshot,
	type ReplayVerificationResult,
	type RuleConfig,
	type ScoreComputationResult,
	type ScoringCriterionRule,
	type ScoringInputsSnapshot,
	type TargetFieldMetadata,
	type TargetFieldValues,
} from "./types";

function roundToTwoDecimals(value: number): number {
	return Math.round(value * 100) / 100;
}

function isMissingValue(value: number | string | null | undefined): boolean {
	if (value === null || value === undefined) {
		return true;
	}
	if (typeof value === "string") {
		return value.trim().length === 0;
	}
	return !Number.isFinite(value);
}

export function evaluateRule(
	value: number | string,
	rule: RuleConfig,
): boolean {
	switch (rule.type) {
		case "range":
			return (
				typeof value === "number" &&
				Number.isFinite(value) &&
				value >= rule.min &&
				value <= rule.max
			);
		case "prefix_list": {
			if (typeof value !== "string") {
				return false;
			}
			const normalized = value.trim().toUpperCase();
			return rule.prefixes.some((prefix) => {
				const cleanPrefix = prefix.trim().toUpperCase();
				return cleanPrefix.length > 0 && normalized.startsWith(cleanPrefix);
			});
		}
		case "equals":
			return (
				typeof value === "string" &&
				value
					.trim()
					.localeCompare(rule.value.trim(), "fr", { sensitivity: "accent" }) ===
					0
			);
		case "gt":
			return (
				typeof value === "number" &&
				Number.isFinite(value) &&
				value > rule.threshold
			);
	}
}

export function buildInputsSnapshot(
	values: TargetFieldValues,
	metadata: TargetFieldMetadata,
): ScoringInputsSnapshot {
	const snapshot = {} as ScoringInputsSnapshot;

	for (const key of CRITERION_KEYS) {
		const fieldMeta = metadata[key];
		snapshot[key] = {
			value: values[key],
			origin: fieldMeta.origin,
			updatedAt: fieldMeta.updatedAt,
			unavailable: fieldMeta.unavailable,
		};
	}

	return snapshot;
}

export function computeScore(
	inputs: ScoringInputsSnapshot,
	rules: readonly ScoringCriterionRule[],
): ScoreComputationResult {
	let matchedWeight = 0;
	let knownWeight = 0;
	let totalWeight = 0;
	let hasUnavailableCriteria = false;

	const criteriaResults: CriterionEvaluationResult[] = rules.map((rule) => {
		const input = inputs[rule.key];
		const safeWeight = Math.max(0, rule.weight);
		totalWeight += safeWeight;

		let status: CriterionStatus;
		if (isMissingValue(input.value)) {
			if (input.unavailable) {
				status = "unavailable";
				hasUnavailableCriteria = true;
			} else {
				status = "unknown";
			}
		} else {
			const matches = evaluateRule(input.value as number | string, rule.rule);
			status = matches ? "match" : "no_match";
			knownWeight += safeWeight;
			if (matches) {
				matchedWeight += safeWeight;
			}
		}

		return {
			key: rule.key,
			label: rule.label,
			weight: safeWeight,
			status,
			value: input.value,
			origin: input.origin,
			updatedAt: input.updatedAt,
		};
	});

	const score =
		knownWeight === 0
			? null
			: roundToTwoDecimals((matchedWeight / knownWeight) * 100);
	const completeness =
		totalWeight === 0
			? 0
			: roundToTwoDecimals((knownWeight / totalWeight) * 100);

	return {
		score,
		completeness,
		matchedWeight,
		knownWeight,
		totalWeight,
		hasUnavailableCriteria,
		criteriaResults,
	};
}

export function replayCalculation(
	recorded: RecordedCalculationSnapshot,
): ReplayVerificationResult {
	const recomputed = computeScore(
		recorded.inputsSnapshot,
		recorded.rulesSnapshot,
	);

	const sameCriteria =
		recomputed.criteriaResults.length === recorded.criteriaResults.length &&
		recomputed.criteriaResults.every((item, index) => {
			const expected = recorded.criteriaResults[index];
			return (
				expected !== undefined &&
				item.key === expected.key &&
				item.weight === expected.weight &&
				item.status === expected.status &&
				item.label === expected.label &&
				item.value === expected.value &&
				item.origin === expected.origin &&
				item.updatedAt === expected.updatedAt
			);
		});

	const matchesRecorded =
		recomputed.score === recorded.score &&
		recomputed.completeness === recorded.completeness &&
		recomputed.matchedWeight === recorded.matchedWeight &&
		recomputed.knownWeight === recorded.knownWeight &&
		recomputed.totalWeight === recorded.totalWeight &&
		recomputed.hasUnavailableCriteria === recorded.hasUnavailableCriteria &&
		sameCriteria;

	return {
		recomputed,
		matchesRecorded,
	};
}

export function formatScoreSummary(
	score: number | null,
	completeness: number,
	hasUnavailableCriteria: boolean,
): string {
	if (score === null) {
		return hasUnavailableCriteria
			? "Non calculable (0 % des critères — source indisponible)"
			: "Non calculable (0 % des critères)";
	}
	return `${Math.round(score)} % calculé sur ${Math.round(completeness)} % des critères`;
}
