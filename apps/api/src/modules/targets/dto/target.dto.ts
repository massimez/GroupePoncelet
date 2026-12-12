import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
	CRITERION_KEYS,
	type CriterionKey,
	ENTITIES,
	type EntityName,
	type TriggerSource,
} from "@workspace/domain";
import { IsBoolean, IsIn, IsOptional, IsString } from "class-validator";
import {
	CriterionEvaluationResultDto,
	ScoringCriterionRuleDto,
	ScoringInputsSnapshotDto,
	TargetFieldMetadataDto,
	TargetFieldValuesDto,
	TRIGGER_SOURCES,
} from "../../../common/dto/scoring-domain.dto";

export class ImportTargetsCsvDto {
	@ApiPropertyOptional({
		description:
			"Contenu CSV brut (alternatif à l'envoi d'un fichier multipart via le champ `file`)",
		example:
			"siren,nom,entite,chiffre_affaires,effectif,naf,region,resultat_net\n666666666,Zeta Cloud,Horus,950000,14,6201Z,Grand Est,30000",
	})
	@IsOptional()
	@IsString()
	csv?: string;
}

export class EnrichTargetDto {
	@ApiPropertyOptional({
		description:
			"Force une panne simulée du registre externe pour démontrer la résilience",
		default: false,
	})
	@IsOptional()
	@IsBoolean()
	simulateFailure?: boolean;
}

export class CalculationSummaryDto {
	@ApiProperty({ type: String, format: "uuid" })
	id!: string;

	@ApiProperty({ type: String, enum: TRIGGER_SOURCES })
	triggerSource!: TriggerSource;

	@ApiProperty({ type: Number, nullable: true })
	score!: number | null;

	@ApiProperty({ type: Number })
	completeness!: number;

	@ApiProperty({ type: String })
	scoreSummary!: string;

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

	@ApiProperty({ type: () => [ScoringCriterionRuleDto] })
	rulesSnapshot!: ScoringCriterionRuleDto[];

	@ApiProperty({ type: () => ScoringInputsSnapshotDto })
	inputsSnapshot!: ScoringInputsSnapshotDto;

	@ApiProperty({ type: String })
	calculatedAt!: string;
}

export class TargetListItemDto {
	@ApiProperty({ type: String, format: "uuid" })
	id!: string;

	@ApiProperty({ type: String })
	siren!: string;

	@ApiProperty({ type: String })
	name!: string;

	@ApiProperty({ type: String, enum: ENTITIES })
	entity!: EntityName;

	@ApiProperty({ type: () => TargetFieldValuesDto })
	values!: TargetFieldValuesDto;

	@ApiProperty({ type: () => TargetFieldMetadataDto })
	fieldMetadata!: TargetFieldMetadataDto;

	@ApiProperty({ type: () => CalculationSummaryDto, nullable: true })
	latestCalculation!: CalculationSummaryDto | null;

	@ApiProperty({ type: String })
	createdAt!: string;

	@ApiProperty({ type: String })
	updatedAt!: string;
}

export class TargetDetailDto extends TargetListItemDto {
	@ApiProperty({ type: () => [CalculationSummaryDto] })
	calculations!: CalculationSummaryDto[];
}

export class EnrichTargetResultDto {
	@ApiProperty({ type: String, enum: ["ok", "not_found", "unavailable"] })
	registryStatus!: "ok" | "not_found" | "unavailable";

	@ApiProperty({ type: [String], enum: CRITERION_KEYS })
	enrichedFields!: CriterionKey[];

	@ApiProperty({ type: [String], enum: CRITERION_KEYS })
	unavailableFields!: CriterionKey[];

	@ApiProperty({ type: String })
	message!: string;

	@ApiProperty({ type: () => TargetDetailDto })
	target!: TargetDetailDto;
}

const INCLUDE_TARGETS_VALUES = ["true", "false"] as const;

export class TargetMutationQueryDto {
	@ApiPropertyOptional({
		enum: INCLUDE_TARGETS_VALUES,
		default: "true",
		description: "Inclure la liste complète des cibles dans la réponse",
	})
	@IsOptional()
	@IsIn(INCLUDE_TARGETS_VALUES)
	includeTargets?: (typeof INCLUDE_TARGETS_VALUES)[number];
}

export class ImportTargetsResponseDto {
	@ApiProperty({ type: Number })
	importedCount!: number;

	@ApiPropertyOptional({ type: () => [TargetListItemDto] })
	targets?: TargetListItemDto[];
}

export class RecalculateAllTargetsResponseDto {
	@ApiProperty({ type: Number })
	recalculatedCount!: number;

	@ApiPropertyOptional({ type: () => [TargetListItemDto] })
	targets?: TargetListItemDto[];
}
