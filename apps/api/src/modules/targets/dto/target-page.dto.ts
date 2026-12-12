import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
	IsIn,
	IsInt,
	IsOptional,
	IsString,
	Max,
	MaxLength,
	Min,
} from "class-validator";
import { TargetListItemDto } from "./target.dto";

const SORT_FIELDS = [
	"score",
	"completeness",
	"name",
	"calculatedAt",
	"siren",
] as const;
const SORT_ORDERS = ["asc", "desc"] as const;

export class TargetPageQueryDto {
	@ApiPropertyOptional({ default: 1, minimum: 1, type: Number })
	@Type(() => Number)
	@IsOptional()
	@IsInt()
	@Min(1)
	page?: number;

	@ApiPropertyOptional({ default: 25, minimum: 1, maximum: 100, type: Number })
	@Type(() => Number)
	@IsOptional()
	@IsInt()
	@Min(1)
	@Max(100)
	limit?: number;

	@ApiPropertyOptional({
		description: "Recherche dans le nom de l’entreprise",
		maxLength: 120,
		type: String,
	})
	@IsOptional()
	@IsString()
	@MaxLength(120)
	search?: string;

	@ApiPropertyOptional({ enum: SORT_FIELDS, default: "score" })
	@IsOptional()
	@IsIn(SORT_FIELDS)
	sortBy?: (typeof SORT_FIELDS)[number];

	@ApiPropertyOptional({ enum: SORT_ORDERS, default: "desc" })
	@IsOptional()
	@IsIn(SORT_ORDERS)
	order?: (typeof SORT_ORDERS)[number];
}

export class TargetPageDto {
	@ApiProperty({ type: () => [TargetListItemDto] })
	targets!: TargetListItemDto[];

	@ApiProperty({ type: Number })
	page!: number;

	@ApiProperty({ type: Number })
	limit!: number;

	@ApiProperty({
		type: Number,
		description: "Nombre de cibles correspondant à la recherche",
	})
	total!: number;

	@ApiProperty({
		type: Number,
		description: "Nombre total de cibles de l’entité",
	})
	entityTotal!: number;

	@ApiProperty({
		type: Number,
		nullable: true,
		description: "Moyenne des scores calculables de l’entité",
	})
	averageScore!: number | null;

	@ApiProperty({
		type: Number,
		description:
			"Nombre de cibles de l’entité affectées par une panne du registre",
	})
	unavailableCount!: number;
}
