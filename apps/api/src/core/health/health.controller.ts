import {
	Controller,
	Get,
	Inject,
	ServiceUnavailableException,
} from "@nestjs/common";
import {
	ApiOkResponse,
	ApiOperation,
	ApiProperty,
	ApiResponse,
	ApiTags,
} from "@nestjs/swagger";
import type { Database } from "@workspace/db";
import { sql } from "drizzle-orm";
import { Public } from "../auth/public.decorator";
import { DATABASE_TOKEN } from "../database/database.module";

export class HealthResponseDto {
	@ApiProperty({ type: String, enum: ["ok"] })
	status!: "ok";

	@ApiProperty({ type: String })
	timestamp!: string;
}

@ApiTags("Système")
@Controller("health")
export class HealthController {
	constructor(@Inject(DATABASE_TOKEN) private readonly db: Database) {}

	@Public()
	@Get()
	@ApiOperation({ summary: "Vérifier l'état de l'API" })
	@ApiOkResponse({
		type: HealthResponseDto,
		description: "API opérationnelle",
	})
	getHealth(): HealthResponseDto {
		return {
			status: "ok",
			timestamp: new Date().toISOString(),
		};
	}

	@Public()
	@Get("ready")
	@ApiOperation({ summary: "Vérifier la disponibilité de la base de données" })
	@ApiOkResponse({ type: HealthResponseDto })
	@ApiResponse({ status: 503, description: "Base de données indisponible" })
	async getReadiness(): Promise<HealthResponseDto> {
		try {
			await this.db.execute(sql`select 1`);
		} catch {
			throw new ServiceUnavailableException("Base de données indisponible.");
		}
		return this.getHealth();
	}
}
