import {
	BadRequestException,
	ForbiddenException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common";
import {
	type Database,
	type ScoreCalculationRecord,
	scoreCalculations,
	type TargetRecord,
	targets,
} from "@workspace/db";
import {
	buildInputsSnapshot,
	CRITERION_KEYS,
	type CriterionKey,
	CsvParseError,
	computeScore,
	createEmptyFieldMetadata,
	type EntityName,
	formatScoreSummary,
	parseTargetsCsv,
	type ScoringCriterionRule,
	type TargetFieldMetadata,
	type TargetFieldValues,
	type TriggerSource,
} from "@workspace/domain";
import { desc, eq, inArray } from "drizzle-orm";
import type { AuthenticatedUser } from "../../core/auth/auth.types";
import { DATABASE_TOKEN } from "../../core/database/database.module";
import { RegistryClientService } from "../registry/registry-client.service";
import { ScoringCriteriaService } from "../scoring-criteria/scoring-criteria.service";

export interface CalculationSummaryDto {
	id: string;
	triggerSource: TriggerSource;
	score: number | null;
	completeness: number;
	scoreSummary: string;
	matchedWeight: number;
	knownWeight: number;
	totalWeight: number;
	hasUnavailableCriteria: boolean;
	criteriaResults: ScoreCalculationRecord["criteriaResults"];
	rulesSnapshot: ScoreCalculationRecord["rulesSnapshot"];
	inputsSnapshot: ScoreCalculationRecord["inputsSnapshot"];
	calculatedAt: string;
}

export interface TargetListItemDto {
	id: string;
	siren: string;
	name: string;
	entity: EntityName;
	values: TargetFieldValues;
	fieldMetadata: TargetFieldMetadata;
	latestCalculation: CalculationSummaryDto | null;
	createdAt: string;
	updatedAt: string;
}

export interface TargetDetailDto extends TargetListItemDto {
	calculations: CalculationSummaryDto[];
}

export interface EnrichTargetResultDto {
	registryStatus: "ok" | "unavailable";
	enrichedFields: CriterionKey[];
	unavailableFields: CriterionKey[];
	message: string;
	target: TargetDetailDto;
}

function extractFieldValues(record: TargetRecord): TargetFieldValues {
	return {
		chiffre_affaires: record.revenue,
		effectif: record.headcount,
		naf: record.nafCode,
		region: record.region,
		resultat_net: record.netIncome,
	};
}

function toCalculationSummary(
	record: ScoreCalculationRecord,
): CalculationSummaryDto {
	return {
		id: record.id,
		triggerSource: record.triggerSource,
		score: record.score,
		completeness: record.completeness,
		scoreSummary: formatScoreSummary(
			record.score,
			record.completeness,
			record.hasUnavailableCriteria,
		),
		matchedWeight: record.matchedWeight,
		knownWeight: record.knownWeight,
		totalWeight: record.totalWeight,
		hasUnavailableCriteria: record.hasUnavailableCriteria,
		criteriaResults: record.criteriaResults,
		rulesSnapshot: record.rulesSnapshot,
		inputsSnapshot: record.inputsSnapshot,
		calculatedAt: record.calculatedAt.toISOString(),
	};
}

function toTargetListItem(
	record: TargetRecord,
	latestCalculation: ScoreCalculationRecord | null,
): TargetListItemDto {
	return {
		id: record.id,
		siren: record.siren,
		name: record.name,
		entity: record.entity,
		values: extractFieldValues(record),
		fieldMetadata: record.fieldMetadata,
		latestCalculation: latestCalculation
			? toCalculationSummary(latestCalculation)
			: null,
		createdAt: record.createdAt.toISOString(),
		updatedAt: record.updatedAt.toISOString(),
	};
}

function compareTargetItems(
	a: TargetListItemDto,
	b: TargetListItemDto,
): number {
	const scoreA = a.latestCalculation?.score ?? null;
	const scoreB = b.latestCalculation?.score ?? null;

	if (scoreA === null && scoreB !== null) {
		return 1;
	}
	if (scoreA !== null && scoreB === null) {
		return -1;
	}
	if (scoreA !== null && scoreB !== null && scoreA !== scoreB) {
		return scoreB - scoreA;
	}

	const compA = a.latestCalculation?.completeness ?? 0;
	const compB = b.latestCalculation?.completeness ?? 0;
	if (compA !== compB) {
		return compB - compA;
	}

	return a.name.localeCompare(b.name, "fr");
}

@Injectable()
export class TargetsService {
	constructor(
		@Inject(DATABASE_TOKEN) private readonly db: Database,
		@Inject(ScoringCriteriaService)
		private readonly scoringCriteriaService: ScoringCriteriaService,
		@Inject(RegistryClientService)
		private readonly registryClient: RegistryClientService,
	) {}

	async findAllForEntity(entity: EntityName): Promise<TargetListItemDto[]> {
		const entityTargets = await this.db
			.select()
			.from(targets)
			.where(eq(targets.entity, entity));

		if (entityTargets.length === 0) {
			return [];
		}

		const targetIds = entityTargets.map((target) => target.id);
		const allCalculations = await this.db
			.select()
			.from(scoreCalculations)
			.where(inArray(scoreCalculations.targetId, targetIds))
			.orderBy(desc(scoreCalculations.calculatedAt));

		const latestByTargetId = new Map<string, ScoreCalculationRecord>();
		for (const calc of allCalculations) {
			if (!latestByTargetId.has(calc.targetId)) {
				latestByTargetId.set(calc.targetId, calc);
			}
		}

		return entityTargets
			.map((target) =>
				toTargetListItem(target, latestByTargetId.get(target.id) ?? null),
			)
			.sort(compareTargetItems);
	}

	async findOneForEntity(
		id: string,
		entity: EntityName,
	): Promise<TargetDetailDto> {
		const target = await this.getAuthorizedTarget(id, entity);
		return this.buildTargetDetail(target);
	}

	async importCsv(
		csvText: string,
		user: AuthenticatedUser,
	): Promise<{ importedCount: number; targets: TargetListItemDto[] }> {
		let parsedRows: ReturnType<typeof parseTargetsCsv>;
		try {
			parsedRows = parseTargetsCsv(csvText);
		} catch (error: unknown) {
			if (error instanceof CsvParseError) {
				throw new BadRequestException(error.message);
			}
			throw error;
		}

		for (const row of parsedRows) {
			if (row.entity !== user.entity) {
				throw new ForbiddenException(
					`Import refusé : la cible "${row.name}" (${row.siren}) appartient à l'entité ${row.entity}, mais votre compte est limité à ${user.entity}.`,
				);
			}
		}

		const sirens = parsedRows.map((row) => row.siren);
		const existingBySiren = new Map<string, TargetRecord>();
		if (sirens.length > 0) {
			const existingRows = await this.db
				.select()
				.from(targets)
				.where(inArray(targets.siren, sirens));
			for (const existing of existingRows) {
				if (existing.entity !== user.entity) {
					throw new ForbiddenException(
						`Import refusé : le SIREN ${existing.siren} appartient déjà à une autre entité.`,
					);
				}
				existingBySiren.set(existing.siren, existing);
			}
		}

		const activeRules = await this.scoringCriteriaService.getActiveRules();
		const importedAt = new Date().toISOString();

		for (const row of parsedRows) {
			const existing = existingBySiren.get(row.siren);
			const metadata = existing
				? structuredClone(existing.fieldMetadata)
				: createEmptyFieldMetadata();

			for (const key of CRITERION_KEYS) {
				if (row.values[key] !== null) {
					metadata[key] = {
						origin: "csv",
						updatedAt: importedAt,
						unavailable: false,
					};
				} else if (!existing) {
					metadata[key] = {
						origin: null,
						updatedAt: null,
						unavailable: false,
					};
				}
			}

			let savedTarget: TargetRecord | undefined;
			if (existing) {
				const [updated] = await this.db
					.update(targets)
					.set({
						name: row.name,
						revenue: row.values.chiffre_affaires ?? existing.revenue,
						headcount: row.values.effectif ?? existing.headcount,
						nafCode: row.values.naf ?? existing.nafCode,
						region: row.values.region ?? existing.region,
						netIncome: row.values.resultat_net ?? existing.netIncome,
						fieldMetadata: metadata,
						updatedAt: new Date(),
					})
					.where(eq(targets.id, existing.id))
					.returning();
				savedTarget = updated;
			} else {
				const [inserted] = await this.db
					.insert(targets)
					.values({
						siren: row.siren,
						name: row.name,
						entity: user.entity,
						revenue: row.values.chiffre_affaires,
						headcount: row.values.effectif,
						nafCode: row.values.naf,
						region: row.values.region,
						netIncome: row.values.resultat_net,
						fieldMetadata: metadata,
					})
					.returning();
				savedTarget = inserted;
			}

			if (savedTarget) {
				await this.persistCalculationSnapshot(
					savedTarget,
					activeRules,
					user.id,
					"import",
				);
			}
		}

		const updatedList = await this.findAllForEntity(user.entity);
		return {
			importedCount: parsedRows.length,
			targets: updatedList,
		};
	}

	async enrichTarget(
		id: string,
		user: AuthenticatedUser,
		simulateFailure = false,
	): Promise<EnrichTargetResultDto> {
		const target = await this.getAuthorizedTarget(id, user.entity);
		const registryResult = await this.registryClient.fetchCompany(
			target.siren,
			{ simulateFailure },
		);

		const metadata: TargetFieldMetadata = structuredClone(target.fieldMetadata);
		let nextHeadcount = target.headcount;
		let nextNetIncome = target.netIncome;
		const enrichedFields: CriterionKey[] = [];
		const unavailableFields: CriterionKey[] = [];

		if (registryResult.ok) {
			if (nextHeadcount === null) {
				nextHeadcount = registryResult.data.effectif;
				metadata.effectif = {
					origin: "registre",
					updatedAt: registryResult.data.fetchedAt,
					unavailable: false,
				};
				enrichedFields.push("effectif");
			}
			if (nextNetIncome === null) {
				nextNetIncome = registryResult.data.resultat_net;
				metadata.resultat_net = {
					origin: "registre",
					updatedAt: registryResult.data.fetchedAt,
					unavailable: false,
				};
				enrichedFields.push("resultat_net");
			}
		} else {
			if (nextHeadcount === null) {
				metadata.effectif = {
					origin: null,
					updatedAt: null,
					unavailable: true,
				};
				unavailableFields.push("effectif");
			}
			if (nextNetIncome === null) {
				metadata.resultat_net = {
					origin: null,
					updatedAt: null,
					unavailable: true,
				};
				unavailableFields.push("resultat_net");
			}
		}

		const [updatedTarget] = await this.db
			.update(targets)
			.set({
				headcount: nextHeadcount,
				netIncome: nextNetIncome,
				fieldMetadata: metadata,
				updatedAt: new Date(),
			})
			.where(eq(targets.id, target.id))
			.returning();

		if (!updatedTarget) {
			throw new NotFoundException("Cible introuvable après mise à jour.");
		}

		const activeRules = await this.scoringCriteriaService.getActiveRules();
		await this.persistCalculationSnapshot(
			updatedTarget,
			activeRules,
			user.id,
			"enrichment",
		);

		const detail = await this.buildTargetDetail(updatedTarget);

		let message: string;
		if (registryResult.ok) {
			message =
				enrichedFields.length > 0
					? `Enrichissement réussi depuis le registre (${enrichedFields.join(", ")}).`
					: "Aucune donnée manquante à compléter : les champs existants ont été conservés.";
		} else {
			message =
				unavailableFields.length > 0
					? `Registre indisponible (${registryResult.reason}). Les critères manquants sont marqués comme indisponibles.`
					: `Registre indisponible (${registryResult.reason}), mais les données locales existantes restent intactes.`;
		}

		return {
			registryStatus: registryResult.ok ? "ok" : "unavailable",
			enrichedFields,
			unavailableFields,
			message,
			target: detail,
		};
	}

	async recalculateTarget(
		id: string,
		user: AuthenticatedUser,
	): Promise<TargetDetailDto> {
		const target = await this.getAuthorizedTarget(id, user.entity);
		const activeRules = await this.scoringCriteriaService.getActiveRules();
		await this.persistCalculationSnapshot(
			target,
			activeRules,
			user.id,
			"manual_recalculate",
		);
		return this.buildTargetDetail(target);
	}

	async recalculateAllForEntity(user: AuthenticatedUser): Promise<{
		recalculatedCount: number;
		targets: TargetListItemDto[];
	}> {
		const entityTargets = await this.db
			.select()
			.from(targets)
			.where(eq(targets.entity, user.entity));

		const activeRules = await this.scoringCriteriaService.getActiveRules();
		for (const target of entityTargets) {
			await this.persistCalculationSnapshot(
				target,
				activeRules,
				user.id,
				"batch_recalculate",
			);
		}

		const updated = await this.findAllForEntity(user.entity);
		return {
			recalculatedCount: entityTargets.length,
			targets: updated,
		};
	}

	private async getAuthorizedTarget(
		id: string,
		entity: EntityName,
	): Promise<TargetRecord> {
		const [target] = await this.db
			.select()
			.from(targets)
			.where(eq(targets.id, id))
			.limit(1);

		if (!target) {
			throw new NotFoundException(`Cible introuvable (${id}).`);
		}

		if (target.entity !== entity) {
			throw new ForbiddenException(
				"Accès refusé : cette cible appartient à une autre entité.",
			);
		}

		return target;
	}

	private async buildTargetDetail(
		target: TargetRecord,
	): Promise<TargetDetailDto> {
		const history = await this.db
			.select()
			.from(scoreCalculations)
			.where(eq(scoreCalculations.targetId, target.id))
			.orderBy(desc(scoreCalculations.calculatedAt));

		const latest = history[0] ?? null;
		return {
			...toTargetListItem(target, latest),
			calculations: history.map(toCalculationSummary),
		};
	}

	private async persistCalculationSnapshot(
		target: TargetRecord,
		rules: readonly ScoringCriterionRule[],
		userId: string | null,
		triggerSource: TriggerSource,
	): Promise<ScoreCalculationRecord> {
		const inputsSnapshot = buildInputsSnapshot(
			extractFieldValues(target),
			target.fieldMetadata,
		);
		const computed = computeScore(inputsSnapshot, rules);

		const [inserted] = await this.db
			.insert(scoreCalculations)
			.values({
				targetId: target.id,
				triggeredByUserId: userId,
				triggerSource,
				inputsSnapshot,
				rulesSnapshot: rules.map((r) => ({ ...r })),
				criteriaResults: computed.criteriaResults,
				score: computed.score,
				completeness: computed.completeness,
				matchedWeight: computed.matchedWeight,
				knownWeight: computed.knownWeight,
				totalWeight: computed.totalWeight,
				hasUnavailableCriteria: computed.hasUnavailableCriteria,
			})
			.returning();

		if (!inserted) {
			throw new Error("Impossible d'enregistrer le snapshot de calcul.");
		}

		return inserted;
	}
}
