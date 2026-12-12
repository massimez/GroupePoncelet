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
	Query,
	UploadedFile,
	UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
	ApiBearerAuth,
	ApiBody,
	ApiConsumes,
	ApiCookieAuth,
	ApiOkResponse,
	ApiOperation,
	ApiParam,
	ApiResponse,
	ApiTags,
} from "@nestjs/swagger";
import type { AuthenticatedUser } from "../../core/auth/auth.types";
import { CurrentUser } from "../../core/auth/current-user.decorator";
import {
	EnrichTargetDto,
	EnrichTargetResultDto,
	ImportTargetsCsvDto,
	ImportTargetsResponseDto,
	RecalculateAllTargetsResponseDto,
	TargetDetailDto,
	TargetListItemDto,
	TargetMutationQueryDto,
} from "./dto/target.dto";
import { TargetPageDto, TargetPageQueryDto } from "./dto/target-page.dto";
import { TargetsService } from "./targets.service";

const MAX_CSV_UPLOAD_BYTES = 2 * 1024 * 1024;

@ApiTags("Cibles d'acquisition")
@ApiBearerAuth()
@ApiCookieAuth()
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
	@ApiOkResponse({
		type: TargetListItemDto,
		isArray: true,
		description: "Liste des cibles avec dernier score et complétude",
	})
	findAll(
		@CurrentUser() user: AuthenticatedUser,
	): Promise<TargetListItemDto[]> {
		return this.targetsService.findAllForEntity(user.entity);
	}

	@Get("page")
	@ApiOperation({
		summary: "Rechercher et trier les cibles de l’entité par page",
	})
	@ApiOkResponse({ type: TargetPageDto })
	@ApiResponse({
		status: 400,
		description: "Paramètres de pagination ou de tri invalides",
	})
	findPage(
		@CurrentUser() user: AuthenticatedUser,
		@Query() query: TargetPageQueryDto,
	): Promise<TargetPageDto> {
		return this.targetsService.findPageForEntity(user.entity, query);
	}

	@Post("import")
	@HttpCode(HttpStatus.OK)
	@UseInterceptors(
		FileInterceptor("file", { limits: { fileSize: MAX_CSV_UPLOAD_BYTES } }),
	)
	@ApiConsumes("application/json", "multipart/form-data")
	@ApiOperation({
		summary:
			"Importer des cibles depuis un fichier CSV (restreint à l'entité de l'utilisateur)",
	})
	@ApiBody({
		type: ImportTargetsCsvDto,
		required: false,
	})
	@ApiOkResponse({
		type: ImportTargetsResponseDto,
		description: "Cibles importées et notées",
	})
	@ApiResponse({ status: 400, description: "Format CSV invalide" })
	@ApiResponse({
		status: 403,
		description: "Tentative d'import pour une autre entité",
	})
	importCsv(
		@CurrentUser() user: AuthenticatedUser,
		@Body() dto: ImportTargetsCsvDto,
		@Query() query: TargetMutationQueryDto,
		@UploadedFile() file?: { buffer: Buffer },
	): Promise<ImportTargetsResponseDto> {
		const csvContent = file ? file.buffer.toString("utf-8") : dto?.csv;
		if (!csvContent || csvContent.trim().length === 0) {
			throw new BadRequestException(
				"Veuillez fournir un fichier CSV (`file`) ou un contenu texte (`csv`).",
			);
		}
		return this.targetsService.importCsv(
			csvContent,
			user,
			query.includeTargets !== "false",
		);
	}

	@Post("recalculate")
	@HttpCode(HttpStatus.OK)
	@ApiOperation({
		summary:
			"Recalculer toutes les cibles de l'entité de l'utilisateur avec les paramètres actifs",
	})
	@ApiOkResponse({
		type: RecalculateAllTargetsResponseDto,
		description: "Recalcul global effectué",
	})
	recalculateAll(
		@CurrentUser() user: AuthenticatedUser,
		@Query() query: TargetMutationQueryDto,
	): Promise<RecalculateAllTargetsResponseDto> {
		return this.targetsService.recalculateAllForEntity(
			user,
			query.includeTargets !== "false",
		);
	}

	@Get(":id")
	@ApiOperation({
		summary:
			"Récupérer le détail d'une cible, la provenance de chaque critère et l'historique des calculs",
	})
	@ApiParam({ name: "id", format: "uuid" })
	@ApiOkResponse({
		type: TargetDetailDto,
		description: "Détail complet de la cible",
	})
	@ApiResponse({
		status: 403,
		description: "Cible appartenant à une autre entité",
	})
	@ApiResponse({ status: 404, description: "Cible introuvable" })
	findOne(
		@Param("id", ParseUUIDPipe) id: string,
		@CurrentUser() user: AuthenticatedUser,
	): Promise<TargetDetailDto> {
		return this.targetsService.findOneForEntity(id, user.entity);
	}

	@Post(":id/enrich")
	@HttpCode(HttpStatus.OK)
	@ApiOperation({
		summary:
			"Enrichir les champs vides (effectif, résultat net) depuis le registre externe sans écraser l'existant",
	})
	@ApiParam({ name: "id", format: "uuid" })
	@ApiOkResponse({
		type: EnrichTargetResultDto,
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
	): Promise<EnrichTargetResultDto> {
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
	@ApiOkResponse({
		type: TargetDetailDto,
		description: "Nouveau calcul enregistré",
	})
	@ApiResponse({
		status: 403,
		description: "Cible appartenant à une autre entité",
	})
	@ApiResponse({ status: 404, description: "Cible introuvable" })
	recalculateOne(
		@Param("id", ParseUUIDPipe) id: string,
		@CurrentUser() user: AuthenticatedUser,
	): Promise<TargetDetailDto> {
		return this.targetsService.recalculateTarget(id, user);
	}
}
