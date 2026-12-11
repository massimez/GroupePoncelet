import { ApiProperty } from "@nestjs/swagger";
import type { TriggerSource } from "@workspace/domain";
import {
	ScoreComputationResultDto,
	ScoringCriterionRuleDto,
	ScoringInputsSnapshotDto,
	TRIGGER_SOURCES,
} from "../../../common/dto/scoring-domain.dto";

export class ReplayCalculationResponseDto {
	@ApiProperty({ type: String, format: "uuid" })
	calculationId!: string;

	@ApiProperty({ type: String, format: "uuid" })
	targetId!: string;

	@ApiProperty({ type: String })
	targetName!: string;

	@ApiProperty({ type: String })
	calculatedAt!: string;

	@ApiProperty({ type: String, enum: TRIGGER_SOURCES })
	triggerSource!: TriggerSource;

	@ApiProperty({ type: Number, nullable: true })
	recordedScore!: number | null;

	@ApiProperty({ type: Number, nullable: true })
	recomputedScore!: number | null;

	@ApiProperty({ type: Number })
	recordedCompleteness!: number;

	@ApiProperty({ type: Number })
	recomputedCompleteness!: number;

	@ApiProperty({ type: Boolean })
	matchesRecorded!: boolean;

	@ApiProperty({ type: () => ScoringInputsSnapshotDto })
	inputsSnapshot!: ScoringInputsSnapshotDto;

	@ApiProperty({ type: () => [ScoringCriterionRuleDto] })
	rulesSnapshot!: ScoringCriterionRuleDto[];

	@ApiProperty({ type: () => ScoreComputationResultDto })
	recomputed!: ScoreComputationResultDto;
}
