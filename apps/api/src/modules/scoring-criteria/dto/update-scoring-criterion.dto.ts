import { ApiPropertyOptional } from "@nestjs/swagger";
import {
	IsArray,
	IsInt,
	IsNumber,
	IsOptional,
	IsString,
	Max,
	Min,
} from "class-validator";

export class UpdateScoringCriterionDto {
	@ApiPropertyOptional({
		description: "Poids du critère dans la notation (entier >= 0)",
		example: 30,
		minimum: 0,
		maximum: 1000,
	})
	@IsOptional()
	@IsInt()
	@Min(0)
	@Max(1000)
	weight?: number;

	@ApiPropertyOptional({
		description: "Seuil minimum (critères de type intervalle : CA, effectif)",
		example: 500000,
	})
	@IsOptional()
	@IsNumber()
	min?: number;

	@ApiPropertyOptional({
		description: "Seuil maximum (critères de type intervalle : CA, effectif)",
		example: 2000000,
	})
	@IsOptional()
	@IsNumber()
	max?: number;

	@ApiPropertyOptional({
		description: "Liste de préfixes autorisés (critère Code NAF)",
		example: ["62", "63"],
		type: [String],
	})
	@IsOptional()
	@IsArray()
	@IsString({ each: true })
	prefixes?: string[];

	@ApiPropertyOptional({
		description: "Valeur exacte attendue (critère Région)",
		example: "Grand Est",
	})
	@IsOptional()
	@IsString()
	value?: string;

	@ApiPropertyOptional({
		description: "Seuil strictement supérieur (critère Résultat net)",
		example: 0,
	})
	@IsOptional()
	@IsNumber()
	threshold?: number;
}
