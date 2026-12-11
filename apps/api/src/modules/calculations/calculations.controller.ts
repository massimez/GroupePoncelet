import { Controller, Get, Inject, Param, ParseUUIDPipe } from "@nestjs/common";
import {
	ApiBearerAuth,
	ApiCookieAuth,
	ApiOkResponse,
	ApiOperation,
	ApiParam,
	ApiResponse,
	ApiTags,
} from "@nestjs/swagger";
import type { AuthenticatedUser } from "../../core/auth/auth.types";
import { CurrentUser } from "../../core/auth/current-user.decorator";
import { CalculationsService } from "./calculations.service";
import { ReplayCalculationResponseDto } from "./dto/replay-calculation-response.dto";

@ApiTags("Historique & Reproductibilité")
@ApiBearerAuth()
@ApiCookieAuth("better-auth.session_token")
@Controller("calculations")
export class CalculationsController {
	constructor(
		@Inject(CalculationsService)
		private readonly calculationsService: CalculationsService,
	) {}

	@Get(":id/replay")
	@ApiOperation({
		summary:
			"Rejouer un calcul historique à partir de son snapshot (entrées + poids figés) et vérifier la reproductibilité",
	})
	@ApiParam({ name: "id", format: "uuid" })
	@ApiOkResponse({
		type: ReplayCalculationResponseDto,
		description: "Résultat du rejeu et vérification d'identité",
	})
	@ApiResponse({
		status: 403,
		description: "Calcul appartenant à une autre entité",
	})
	@ApiResponse({ status: 404, description: "Calcul introuvable" })
	replay(
		@Param("id", ParseUUIDPipe) id: string,
		@CurrentUser() user: AuthenticatedUser,
	): Promise<ReplayCalculationResponseDto> {
		return this.calculationsService.replay(id, user);
	}
}
