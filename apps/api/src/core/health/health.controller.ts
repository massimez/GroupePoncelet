import { Controller, Get } from "@nestjs/common";
import { ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import { Public } from "../auth/public.decorator";

@ApiTags("Système")
@Controller("health")
export class HealthController {
	@Public()
	@Get()
	@ApiOperation({ summary: "Vérifier l'état de l'API" })
	@ApiResponse({ status: 200, description: "API opérationnelle" })
	getHealth() {
		return {
			status: "ok",
			timestamp: new Date().toISOString(),
		};
	}
}
