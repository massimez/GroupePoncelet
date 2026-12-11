import { ApiProperty, refs } from "@nestjs/swagger";
import {
	CRITERION_KEYS,
	type CriterionKey,
	type RuleConfig,
} from "@workspace/domain";
import {
	EqualsRuleConfigDto,
	GtRuleConfigDto,
	PrefixListRuleConfigDto,
	RangeRuleConfigDto,
} from "../../../common/dto/scoring-domain.dto";

export class ScoringCriterionResponseDto {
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

	@ApiProperty({ type: String })
	updatedAt!: string;
}
