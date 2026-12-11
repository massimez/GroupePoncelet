import { Controller, Get } from "@nestjs/common";
import {
	ApiOkResponse,
	ApiOperation,
	ApiProperty,
	ApiTags,
} from "@nestjs/swagger";
import { Public } from "../auth/public.decorator";

export class HealthResponseDto {
	@ApiProperty({ type: String, enum: ["ok"] })
	status!: "ok";

	@ApiProperty({ type: String })
	timestamp!: string;
}

@ApiTags("Système")
@Controller("health")
export class HealthController {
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
}
