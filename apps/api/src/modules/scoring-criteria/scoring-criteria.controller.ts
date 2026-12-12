import { Body, Controller, Get, Inject, Param, Patch } from "@nestjs/common";
import {
	ApiBearerAuth,
	ApiCookieAuth,
	ApiOkResponse,
	ApiOperation,
	ApiParam,
	ApiResponse,
	ApiTags,
} from "@nestjs/swagger";
import { CRITERION_KEYS } from "@workspace/domain";
import type { AuthenticatedUser } from "../../core/auth/auth.types";
import { CurrentUser } from "../../core/auth/current-user.decorator";
import { ScoringCriterionResponseDto } from "./dto/scoring-criterion-response.dto";
import {
	UpdateScoringCriteriaDto,
	UpdateScoringCriterionDto,
} from "./dto/update-scoring-criterion.dto";
import { ScoringCriteriaService } from "./scoring-criteria.service";

@ApiTags("Paramètres de notation")
@ApiBearerAuth()
@ApiCookieAuth()
@Controller("scoring-criteria")
export class ScoringCriteriaController {
	constructor(
		@Inject(ScoringCriteriaService)
		private readonly scoringCriteriaService: ScoringCriteriaService,
	) {}

	@Get()
	@ApiOperation({
		summary: "Lister les critères de notation de l’entité connectée",
	})
	@ApiOkResponse({
		type: ScoringCriterionResponseDto,
		isArray: true,
		description: "Liste des critères actifs",
	})
	findAll(
		@CurrentUser() actor: AuthenticatedUser,
	): Promise<ScoringCriterionResponseDto[]> {
		return this.scoringCriteriaService.findAll(actor.entity);
	}

	@Patch()
	@ApiOperation({
		summary:
			"Enregistrer les modifications de critères en une seule transaction",
	})
	@ApiOkResponse({ type: ScoringCriterionResponseDto, isArray: true })
	@ApiResponse({ status: 400, description: "Paramètres invalides" })
	@ApiResponse({
		status: 403,
		description: "Modification réservée aux responsables de la notation",
	})
	@ApiResponse({
		status: 409,
		description: "Un critère a changé depuis l’ouverture des paramètres",
	})
	updateMany(
		@CurrentUser() actor: AuthenticatedUser,
		@Body() dto: UpdateScoringCriteriaDto,
	): Promise<ScoringCriterionResponseDto[]> {
		return this.scoringCriteriaService.updateMany(actor, dto.updates);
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
	@ApiOkResponse({
		type: ScoringCriterionResponseDto,
		description: "Critère mis à jour",
	})
	@ApiResponse({ status: 400, description: "Paramètres invalides" })
	@ApiResponse({
		status: 403,
		description: "Modification réservée aux responsables de la notation",
	})
	@ApiResponse({ status: 404, description: "Critère introuvable" })
	update(
		@CurrentUser() actor: AuthenticatedUser,
		@Param("key") key: string,
		@Body() dto: UpdateScoringCriterionDto,
	): Promise<ScoringCriterionResponseDto> {
		return this.scoringCriteriaService.update(actor, key, dto);
	}
}
