import { ApiProperty, refs } from "@nestjs/swagger";
import {
	CRITERION_KEYS,
	type CriterionEvaluationResult,
	type CriterionInputSnapshot,
	type CriterionKey,
	type CriterionStatus,
	type FieldOrigin,
	type FieldProvenance,
	type RuleConfig,
	type ScoreComputationResult,
	type ScoringCriterionRule,
	type ScoringInputsSnapshot,
	type TargetFieldMetadata,
	type TargetFieldValues,
	type TriggerSource,
} from "@workspace/domain";

export const FIELD_ORIGINS = [
	"csv",
	"registre",
] as const satisfies readonly FieldOrigin[];

export const CRITERION_STATUSES = [
	"match",
	"no_match",
	"unknown",
	"unavailable",
] as const satisfies readonly CriterionStatus[];

export const TRIGGER_SOURCES = [
	"seed",
	"import",
	"enrichment",
	"manual_recalculate",
	"batch_recalculate",
] as const satisfies readonly TriggerSource[];

export class RangeRuleConfigDto {
	@ApiProperty({ type: String, enum: ["range"] })
	type!: "range";

	@ApiProperty({ type: Number })
	min!: number;

	@ApiProperty({ type: Number })
	max!: number;
}

export class PrefixListRuleConfigDto {
	@ApiProperty({ type: String, enum: ["prefix_list"] })
	type!: "prefix_list";

	@ApiProperty({ type: [String] })
	prefixes!: string[];
}

export class EqualsRuleConfigDto {
	@ApiProperty({ type: String, enum: ["equals"] })
	type!: "equals";

	@ApiProperty({ type: String })
	value!: string;
}

export class GtRuleConfigDto {
	@ApiProperty({ type: String, enum: ["gt"] })
	type!: "gt";

	@ApiProperty({ type: Number })
	threshold!: number;
}

export const RULE_CONFIG_EXTRA_MODELS = [
	RangeRuleConfigDto,
	PrefixListRuleConfigDto,
	EqualsRuleConfigDto,
	GtRuleConfigDto,
];

export class ScoringCriterionRuleDto implements ScoringCriterionRule {
	@ApiProperty({ type: String, enum: CRITERION_KEYS })
	key!: CriterionKey;

	@ApiProperty({ type: String })
	label!: string;

	@ApiProperty({ type: Number })
	weight!: number;

	@ApiProperty({
		oneOf: refs(
			RangeRuleConfigDto,
			PrefixListRuleConfigDto,
			EqualsRuleConfigDto,
			GtRuleConfigDto,
		),
	})
	rule!: RuleConfig;
}

export class FieldProvenanceDto implements FieldProvenance {
	@ApiProperty({ type: String, enum: FIELD_ORIGINS, nullable: true })
	origin!: FieldOrigin | null;

	@ApiProperty({ type: String, nullable: true })
	updatedAt!: string | null;

	@ApiProperty({ type: Boolean })
	unavailable!: boolean;
}

export class TargetFieldMetadataDto implements TargetFieldMetadata {
	@ApiProperty({ type: () => FieldProvenanceDto })
	chiffre_affaires!: FieldProvenanceDto;

	@ApiProperty({ type: () => FieldProvenanceDto })
	effectif!: FieldProvenanceDto;

	@ApiProperty({ type: () => FieldProvenanceDto })
	naf!: FieldProvenanceDto;

	@ApiProperty({ type: () => FieldProvenanceDto })
	region!: FieldProvenanceDto;

	@ApiProperty({ type: () => FieldProvenanceDto })
	resultat_net!: FieldProvenanceDto;
}

export class TargetFieldValuesDto implements TargetFieldValues {
	@ApiProperty({ type: Number, nullable: true })
	chiffre_affaires!: number | null;

	@ApiProperty({ type: Number, nullable: true })
	effectif!: number | null;

	@ApiProperty({ type: String, nullable: true })
	naf!: string | null;

	@ApiProperty({ type: String, nullable: true })
	region!: string | null;

	@ApiProperty({ type: Number, nullable: true })
	resultat_net!: number | null;
}

export class CriterionInputSnapshotDto implements CriterionInputSnapshot {
	@ApiProperty({
		oneOf: [{ type: "number" }, { type: "string" }],
		nullable: true,
	})
	value!: number | string | null;

	@ApiProperty({ type: String, enum: FIELD_ORIGINS, nullable: true })
	origin!: FieldOrigin | null;

	@ApiProperty({ type: String, nullable: true })
	updatedAt!: string | null;

	@ApiProperty({ type: Boolean })
	unavailable!: boolean;
}

export class ScoringInputsSnapshotDto implements ScoringInputsSnapshot {
	@ApiProperty({ type: () => CriterionInputSnapshotDto })
	chiffre_affaires!: CriterionInputSnapshotDto;

	@ApiProperty({ type: () => CriterionInputSnapshotDto })
	effectif!: CriterionInputSnapshotDto;

	@ApiProperty({ type: () => CriterionInputSnapshotDto })
	naf!: CriterionInputSnapshotDto;

	@ApiProperty({ type: () => CriterionInputSnapshotDto })
	region!: CriterionInputSnapshotDto;

	@ApiProperty({ type: () => CriterionInputSnapshotDto })
	resultat_net!: CriterionInputSnapshotDto;
}

export class CriterionEvaluationResultDto implements CriterionEvaluationResult {
	@ApiProperty({ type: String, enum: CRITERION_KEYS })
	key!: CriterionKey;

	@ApiProperty({ type: String })
	label!: string;

	@ApiProperty({ type: Number })
	weight!: number;

	@ApiProperty({ type: String, enum: CRITERION_STATUSES })
	status!: CriterionStatus;

	@ApiProperty({
		oneOf: [{ type: "number" }, { type: "string" }],
		nullable: true,
	})
	value!: number | string | null;

	@ApiProperty({ type: String, enum: FIELD_ORIGINS, nullable: true })
	origin!: FieldOrigin | null;

	@ApiProperty({ type: String, nullable: true })
	updatedAt!: string | null;
}

export class ScoreComputationResultDto implements ScoreComputationResult {
	@ApiProperty({ type: Number, nullable: true })
	score!: number | null;

	@ApiProperty({ type: Number })
	completeness!: number;

	@ApiProperty({ type: Number })
	matchedWeight!: number;

	@ApiProperty({ type: Number })
	knownWeight!: number;

	@ApiProperty({ type: Number })
	totalWeight!: number;

	@ApiProperty({ type: Boolean })
	hasUnavailableCriteria!: boolean;

	@ApiProperty({ type: () => [CriterionEvaluationResultDto] })
	criteriaResults!: CriterionEvaluationResultDto[];
}
