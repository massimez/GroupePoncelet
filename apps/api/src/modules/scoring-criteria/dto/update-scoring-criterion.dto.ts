import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { CRITERION_KEYS, type CriterionKey } from "@workspace/domain";
import { Type } from "class-transformer";
import {
	ArrayMaxSize,
	ArrayMinSize,
	ArrayUnique,
	IsArray,
	IsIn,
	IsInt,
	IsISO8601,
	IsNumber,
	IsObject,
	IsString,
	Max,
	Min,
	ValidateIf,
	ValidateNested,
} from "class-validator";

export class UpdateScoringCriterionDto {
	@ApiPropertyOptional({
		description: "Poids du critère dans la notation (entier >= 0)",
		example: 30,
		minimum: 0,
		maximum: 1000,
	})
	@ValidateIf((_object, value: unknown) => value !== undefined)
	@IsInt()
	@Min(0)
	@Max(1000)
	weight?: number;

	@ApiPropertyOptional({
		description: "Seuil minimum (critères de type intervalle : CA, effectif)",
		example: 500000,
	})
	@ValidateIf((_object, value: unknown) => value !== undefined)
	@IsNumber()
	min?: number;

	@ApiPropertyOptional({
		description: "Seuil maximum (critères de type intervalle : CA, effectif)",
		example: 2000000,
	})
	@ValidateIf((_object, value: unknown) => value !== undefined)
	@IsNumber()
	max?: number;

	@ApiPropertyOptional({
		description: "Liste de préfixes autorisés (critère Code NAF)",
		example: ["62", "63"],
		type: [String],
	})
	@ValidateIf((_object, value: unknown) => value !== undefined)
	@IsArray()
	@IsString({ each: true })
	prefixes?: string[];

	@ApiPropertyOptional({
		description: "Valeur exacte attendue (critère Région)",
		example: "Grand Est",
	})
	@ValidateIf((_object, value: unknown) => value !== undefined)
	@IsString()
	value?: string;

	@ApiPropertyOptional({
		description: "Seuil strictement supérieur (critère Résultat net)",
		example: 0,
	})
	@ValidateIf((_object, value: unknown) => value !== undefined)
	@IsNumber()
	threshold?: number;
}

export class ScoringCriterionChangeDto extends UpdateScoringCriterionDto {
	@ApiProperty({ enum: CRITERION_KEYS })
	@IsIn(CRITERION_KEYS)
	key!: CriterionKey;

	@ApiProperty({ format: "date-time" })
	@IsISO8601()
	expectedUpdatedAt!: string;
}

export class UpdateScoringCriteriaDto {
	@ApiProperty({
		type: [ScoringCriterionChangeDto],
		minItems: 1,
		maxItems: CRITERION_KEYS.length,
	})
	@IsArray()
	@ArrayMinSize(1)
	@ArrayMaxSize(CRITERION_KEYS.length)
	@ArrayUnique((item: ScoringCriterionChangeDto | null) => item?.key)
	@IsObject({ each: true })
	@ValidateNested({ each: true })
	@Type(() => ScoringCriterionChangeDto)
	updates!: ScoringCriterionChangeDto[];
}
