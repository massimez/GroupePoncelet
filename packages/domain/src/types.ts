export const ENTITIES = ["Horus", "Strong"] as const;
export type EntityName = (typeof ENTITIES)[number];

export const CRITERION_KEYS = [
	"chiffre_affaires",
	"effectif",
	"naf",
	"region",
	"resultat_net",
] as const;
export type CriterionKey = (typeof CRITERION_KEYS)[number];

export const REGISTRY_BACKED_CRITERIA = ["effectif", "resultat_net"] as const;
export type RegistryBackedCriterionKey =
	(typeof REGISTRY_BACKED_CRITERIA)[number];

export type FieldOrigin = "csv" | "registre";

export type CriterionStatus = "match" | "no_match" | "unknown" | "unavailable";

export type TriggerSource =
	| "seed"
	| "import"
	| "enrichment"
	| "manual_recalculate"
	| "batch_recalculate";

export type RuleConfig =
	| {
			type: "range";
			min: number;
			max: number;
	  }
	| {
			type: "prefix_list";
			prefixes: string[];
	  }
	| {
			type: "equals";
			value: string;
	  }
	| {
			type: "gt";
			threshold: number;
	  };

export type RuleType = RuleConfig["type"];

export interface ScoringCriterionRule {
	key: CriterionKey;
	label: string;
	weight: number;
	rule: RuleConfig;
}

export interface FieldProvenance {
	origin: FieldOrigin | null;
	updatedAt: string | null;
	unavailable: boolean;
}

export type TargetFieldMetadata = Record<CriterionKey, FieldProvenance>;

export interface TargetFieldValues {
	chiffre_affaires: number | null;
	effectif: number | null;
	naf: string | null;
	region: string | null;
	resultat_net: number | null;
}

export interface CriterionInputSnapshot {
	value: number | string | null;
	origin: FieldOrigin | null;
	updatedAt: string | null;
	unavailable: boolean;
}

export type ScoringInputsSnapshot = Record<
	CriterionKey,
	CriterionInputSnapshot
>;

export interface CriterionEvaluationResult {
	key: CriterionKey;
	label: string;
	weight: number;
	status: CriterionStatus;
	value: number | string | null;
	origin: FieldOrigin | null;
	updatedAt: string | null;
}

export interface ScoreComputationResult {
	score: number | null;
	completeness: number;
	matchedWeight: number;
	knownWeight: number;
	totalWeight: number;
	hasUnavailableCriteria: boolean;
	criteriaResults: CriterionEvaluationResult[];
}

export interface RecordedCalculationSnapshot
	extends Omit<ScoreComputationResult, "criteriaResults"> {
	inputsSnapshot: ScoringInputsSnapshot;
	rulesSnapshot: readonly ScoringCriterionRule[];
	criteriaResults: readonly CriterionEvaluationResult[];
}

export interface ReplayVerificationResult {
	recomputed: ScoreComputationResult;
	matchesRecorded: boolean;
}

export interface ParsedCsvTarget {
	siren: string;
	name: string;
	entity: EntityName;
	values: TargetFieldValues;
}

export function isEntityName(value: string): value is EntityName {
	return (ENTITIES as readonly string[]).includes(value);
}

export function isCriterionKey(value: string): value is CriterionKey {
	return (CRITERION_KEYS as readonly string[]).includes(value);
}

export function createEmptyFieldMetadata(): TargetFieldMetadata {
	return {
		chiffre_affaires: { origin: null, updatedAt: null, unavailable: false },
		effectif: { origin: null, updatedAt: null, unavailable: false },
		naf: { origin: null, updatedAt: null, unavailable: false },
		region: { origin: null, updatedAt: null, unavailable: false },
		resultat_net: { origin: null, updatedAt: null, unavailable: false },
	};
}

export function isValidHeadcount(value: number): boolean {
	return Number.isInteger(value) && value >= 0 && value <= 2_147_483_647;
}
