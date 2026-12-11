import {
	BadRequestException,
	Body,
	Controller,
	Get,
	HttpCode,
	HttpStatus,
	Inject,
	Param,
	ParseUUIDPipe,
	Post,
	UploadedFile,
	UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
	ApiBearerAuth,
	ApiBody,
	ApiConsumes,
	ApiCookieAuth,
	ApiOperation,
	ApiParam,
	ApiResponse,
	ApiTags,
} from "@nestjs/swagger";
import type { AuthenticatedUser } from "../../core/auth/auth.types";
import { CurrentUser } from "../../core/auth/current-user.decorator";
import { EnrichTargetDto, ImportTargetsCsvDto } from "./dto/target.dto";
import { TargetsService } from "./targets.service";

@ApiTags("Cibles d'acquisition")
@ApiBearerAuth()
@ApiCookieAuth("better-auth.session_token")
@Controller("targets")
export class TargetsController {
	constructor(
		@Inject(TargetsService) private readonly targetsService: TargetsService,
	) {}

	@Get()
	@ApiOperation({
		summary:
			"Lister les cibles de l'entité de l'utilisateur triées par score décroissant",
	})
	@ApiResponse({
		status: 200,
		description: "Liste des cibles avec dernier score et complétude",
	})
	findAll(@CurrentUser() user: AuthenticatedUser) {
		return this.targetsService.findAllForEntity(user.entity);
	}

	@Post("import")
	@HttpCode(HttpStatus.OK)
	@UseInterceptors(FileInterceptor("file"))
	@ApiConsumes("application/json", "multipart/form-data")
	@ApiOperation({
		summary:
			"Importer des cibles depuis un fichier CSV (restreint à l'entité de l'utilisateur)",
	})
	@ApiBody({
		type: ImportTargetsCsvDto,
		required: false,
	})
	@ApiResponse({ status: 200, description: "Cibles importées et notées" })
	@ApiResponse({ status: 400, description: "Format CSV invalide" })
	@ApiResponse({
		status: 403,
		description: "Tentative d'import pour une autre entité",
	})
	importCsv(
		@CurrentUser() user: AuthenticatedUser,
		@Body() dto: ImportTargetsCsvDto,
		@UploadedFile() file?: { buffer: Buffer },
	) {
		const csvContent = file ? file.buffer.toString("utf-8") : dto?.csv;
		if (!csvContent || csvContent.trim().length === 0) {
			throw new BadRequestException(
				"Veuillez fournir un fichier CSV (`file`) ou un contenu texte (`csv`).",
			);
		}
		return this.targetsService.importCsv(csvContent, user);
	}

	@Post("recalculate")
	@HttpCode(HttpStatus.OK)
	@ApiOperation({
		summary:
			"Recalculer toutes les cibles de l'entité de l'utilisateur avec les paramètres actifs",
	})
	@ApiResponse({ status: 200, description: "Recalcul global effectué" })
	recalculateAll(@CurrentUser() user: AuthenticatedUser) {
		return this.targetsService.recalculateAllForEntity(user);
	}

	@Get(":id")
	@ApiOperation({
		summary:
			"Récupérer le détail d'une cible, la provenance de chaque critère et l'historique des calculs",
	})
	@ApiParam({ name: "id", format: "uuid" })
	@ApiResponse({ status: 200, description: "Détail complet de la cible" })
	@ApiResponse({
		status: 403,
		description: "Cible appartenant à une autre entité",
	})
	@ApiResponse({ status: 404, description: "Cible introuvable" })
	findOne(
		@Param("id", ParseUUIDPipe) id: string,
		@CurrentUser() user: AuthenticatedUser,
	) {
		return this.targetsService.findOneForEntity(id, user.entity);
	}

	@Post(":id/enrich")
	@HttpCode(HttpStatus.OK)
	@ApiOperation({
		summary:
			"Enrichir les champs vides (effectif, résultat net) depuis le registre externe sans écraser l'existant",
	})
	@ApiParam({ name: "id", format: "uuid" })
	@ApiResponse({
		status: 200,
		description:
			"Enrichissement traité (succès ou panne gérée avec marquage indisponible)",
	})
	@ApiResponse({
		status: 403,
		description: "Cible appartenant à une autre entité",
	})
	@ApiResponse({ status: 404, description: "Cible introuvable" })
	enrich(
		@Param("id", ParseUUIDPipe) id: string,
		@CurrentUser() user: AuthenticatedUser,
		@Body() dto?: EnrichTargetDto,
	) {
		return this.targetsService.enrichTarget(
			id,
			user,
			dto?.simulateFailure ?? false,
		);
	}

	@Post(":id/recalculate")
	@HttpCode(HttpStatus.OK)
	@ApiOperation({
		summary:
			"Recalculer le score d'une cible avec les règles courantes et archiver un nouveau snapshot",
	})
	@ApiParam({ name: "id", format: "uuid" })
	@ApiResponse({ status: 200, description: "Nouveau calcul enregistré" })
	@ApiResponse({
		status: 403,
		description: "Cible appartenant à une autre entité",
	})
	@ApiResponse({ status: 404, description: "Cible introuvable" })
	recalculateOne(
		@Param("id", ParseUUIDPipe) id: string,
		@CurrentUser() user: AuthenticatedUser,
	) {
		return this.targetsService.recalculateTarget(id, user);
	}
}
