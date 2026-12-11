import { Body, Controller, Get, Inject, Param, Patch } from "@nestjs/common";
import {
	ApiBearerAuth,
	ApiCookieAuth,
	ApiOperation,
	ApiParam,
	ApiResponse,
	ApiTags,
} from "@nestjs/swagger";
import { CRITERION_KEYS } from "@workspace/domain";
import { UpdateScoringCriterionDto } from "./dto/update-scoring-criterion.dto";
import { ScoringCriteriaService } from "./scoring-criteria.service";

@ApiTags("Paramètres de notation")
@ApiBearerAuth()
@ApiCookieAuth("better-auth.session_token")
@Controller("scoring-criteria")
export class ScoringCriteriaController {
	constructor(
		@Inject(ScoringCriteriaService)
		private readonly scoringCriteriaService: ScoringCriteriaService,
	) {}

	@Get()
	@ApiOperation({
		summary: "Lister les critères de notation, leurs poids et leurs seuils",
	})
	@ApiResponse({ status: 200, description: "Liste des critères actifs" })
	findAll() {
		return this.scoringCriteriaService.findAll();
	}

	@Patch(":key")
	@ApiOperation({
		summary:
			"Modifier le poids ou les seuils d'un critère sans toucher au code",
	})
	@ApiParam({
		name: "key",
		enum: CRITERION_KEYS,
		description: "Identifiant technique du critère",
	})
	@ApiResponse({ status: 200, description: "Critère mis à jour" })
	@ApiResponse({ status: 400, description: "Paramètres invalides" })
	@ApiResponse({ status: 404, description: "Critère introuvable" })
	update(@Param("key") key: string, @Body() dto: UpdateScoringCriterionDto) {
		return this.scoringCriteriaService.update(key, dto);
	}
}
