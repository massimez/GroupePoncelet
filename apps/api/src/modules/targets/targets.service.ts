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
import { desc, eq, inArray, sql } from "drizzle-orm";
import type { AuthenticatedUser } from "../../core/auth/auth.types";
import { DATABASE_TOKEN } from "../../core/database/database.module";
import { RegistryClientService } from "../registry/registry-client.service";
import { ScoringCriteriaService } from "../scoring-criteria/scoring-criteria.service";
import type {
	CalculationSummaryDto,
	EnrichTargetResultDto,
	ImportTargetsResponseDto,
	RecalculateAllTargetsResponseDto,
	TargetDetailDto,
	TargetListItemDto,
} from "./dto/target.dto";

export type {
	CalculationSummaryDto,
	EnrichTargetResultDto,
	ImportTargetsResponseDto,
	RecalculateAllTargetsResponseDto,
	TargetDetailDto,
	TargetListItemDto,
};

type DbTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type DbExecutor = Database | DbTransaction;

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

		const targetIds = this.db
			.select({ id: targets.id })
			.from(targets)
			.where(eq(targets.entity, entity));
		const latestCalculations = await this.db
			.selectDistinctOn([scoreCalculations.targetId])
			.from(scoreCalculations)
			.where(inArray(scoreCalculations.targetId, targetIds))
			.orderBy(
				scoreCalculations.targetId,
				desc(scoreCalculations.calculatedAt),
				desc(scoreCalculations.id),
			);

		const latestByTargetId = new Map<string, ScoreCalculationRecord>(
			latestCalculations.map((calc) => [calc.targetId, calc]),
		);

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
	): Promise<ImportTargetsResponseDto> {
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

		// Bound the work done in a single synchronous import transaction.
		if (parsedRows.length > 1000) {
			throw new BadRequestException(
				"Le CSV est limité à 1 000 cibles par import.",
			);
		}
		const activeRules = await this.scoringCriteriaService.getActiveRules();
		const importedAt = new Date().toISOString();

		await this.db.transaction(async (tx) => {
			// Batch recalculation takes target locks in the same order.
			parsedRows.sort((left, right) => left.siren.localeCompare(right.siren));
			for (const row of parsedRows) {
				const incoming = {
					name: row.name,
					revenue: row.values.chiffre_affaires,
					headcount: row.values.effectif,
					nafCode: row.values.naf,
					region: row.values.region,
					netIncome: row.values.resultat_net,
				};
				const csvMetadata = createEmptyFieldMetadata();
				for (const key of CRITERION_KEYS) {
					if (row.values[key] !== null) {
						csvMetadata[key] = {
							origin: "csv",
							updatedAt: importedAt,
							unavailable: false,
						};
					}
				}

				const [inserted] = await tx
					.insert(targets)
					.values({
						...incoming,
						siren: row.siren,
						entity: user.entity,
						fieldMetadata: csvMetadata,
					})
					.onConflictDoNothing({ target: targets.siren })
					.returning();
				let savedTarget = inserted;

				if (!savedTarget) {
					const [existing] = await tx
						.select()
						.from(targets)
						.where(eq(targets.siren, row.siren))
						.for("update");
					if (!existing) {
						throw new NotFoundException(`Cible introuvable (${row.siren}).`);
					}
					if (existing.entity !== user.entity) {
						throw new ForbiddenException(
							`Import refusé : le SIREN ${existing.siren} appartient déjà à une autre entité.`,
						);
					}
					const metadata = existing.fieldMetadata;
					for (const key of CRITERION_KEYS) {
						if (row.values[key] !== null) {
							metadata[key] = csvMetadata[key];
						}
					}
					[savedTarget] = await tx
						.update(targets)
						.set({
							name: incoming.name,
							revenue: incoming.revenue ?? existing.revenue,
							headcount: incoming.headcount ?? existing.headcount,
							nafCode: incoming.nafCode ?? existing.nafCode,
							region: incoming.region ?? existing.region,
							netIncome: incoming.netIncome ?? existing.netIncome,
							fieldMetadata: metadata,
						})
						.where(eq(targets.id, existing.id))
						.returning();
				}

				if (!savedTarget) {
					throw new NotFoundException(`Cible introuvable (${row.siren}).`);
				}
				await this.persistCalculationSnapshot(
					savedTarget,
					activeRules,
					user.id,
					"import",
					tx,
				);
			}
		});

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

		const activeRules = await this.scoringCriteriaService.getActiveRules();
		const enrichedFields: CriterionKey[] = [];
		const unavailableFields: CriterionKey[] = [];
		const detail = await this.db.transaction(async (tx) => {
			const target = await this.getAuthorizedTarget(id, user.entity, tx);
			const metadata: TargetFieldMetadata = structuredClone(
				target.fieldMetadata,
			);
			const values = {
				effectif: target.headcount,
				resultat_net: target.netIncome,
			};
			for (const key of ["effectif", "resultat_net"] as const) {
				if (values[key] !== null) {
					continue;
				}
				if (registryResult.status === "ok") {
					values[key] = registryResult.data[key];
					metadata[key] = {
						origin: "registre",
						updatedAt: registryResult.data.fetchedAt,
						unavailable: false,
					};
					enrichedFields.push(key);
				} else {
					const unavailable = registryResult.status === "unavailable";
					metadata[key] = { origin: null, updatedAt: null, unavailable };
					if (unavailable) {
						unavailableFields.push(key);
					}
				}
			}

			const [saved] = await tx
				.update(targets)
				.set({
					headcount: values.effectif,
					netIncome: values.resultat_net,
					fieldMetadata: metadata,
					updatedAt: new Date(),
				})
				.where(eq(targets.id, target.id))
				.returning();

			if (!saved) {
				throw new NotFoundException("Cible introuvable après mise à jour.");
			}

			await this.persistCalculationSnapshot(
				saved,
				activeRules,
				user.id,
				"enrichment",
				tx,
			);

			return this.buildTargetDetail(saved, tx);
		});

		let message: string;
		if (registryResult.status === "ok") {
			message =
				enrichedFields.length > 0
					? `Enrichissement réussi depuis le registre (${enrichedFields.join(", ")}).`
					: "Aucune donnée manquante à compléter : les champs existants ont été conservés.";
		} else if (registryResult.status === "not_found") {
			message =
				"Entreprise introuvable dans le registre externe. Les champs manquants restent marqués comme inconnus.";
		} else {
			message =
				unavailableFields.length > 0
					? `Registre indisponible (${registryResult.reason}). Les critères manquants sont marqués comme indisponibles.`
					: `Registre indisponible (${registryResult.reason}), mais les données locales existantes restent intactes.`;
		}

		return {
			registryStatus: registryResult.status,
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
		const activeRules = await this.scoringCriteriaService.getActiveRules();
		return this.db.transaction(async (tx) => {
			const target = await this.getAuthorizedTarget(id, user.entity, tx);
			await this.persistCalculationSnapshot(
				target,
				activeRules,
				user.id,
				"manual_recalculate",
				tx,
			);
			return this.buildTargetDetail(target, tx);
		});
	}

	async recalculateAllForEntity(
		user: AuthenticatedUser,
	): Promise<RecalculateAllTargetsResponseDto> {
		const activeRules = await this.scoringCriteriaService.getActiveRules();
		const recalculatedCount = await this.db.transaction(async (tx) => {
			const entityTargets = await tx
				.select()
				.from(targets)
				.where(eq(targets.entity, user.entity))
				.orderBy(targets.siren)
				.for("update");
			for (const target of entityTargets) {
				await this.persistCalculationSnapshot(
					target,
					activeRules,
					user.id,
					"batch_recalculate",
					tx,
				);
			}
			return entityTargets.length;
		});

		return {
			recalculatedCount,
			targets: await this.findAllForEntity(user.entity),
		};
	}

	private async getAuthorizedTarget(
		id: string,
		entity: EntityName,
		tx?: DbTransaction,
	): Promise<TargetRecord> {
		const query = (tx ?? this.db)
			.select()
			.from(targets)
			.where(eq(targets.id, id))
			.limit(1);
		const [target] = await (tx ? query.for("update") : query);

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
		executor: DbExecutor = this.db,
	): Promise<TargetDetailDto> {
		const history = await executor
			.select()
			.from(scoreCalculations)
			.where(eq(scoreCalculations.targetId, target.id))
			.orderBy(
				desc(scoreCalculations.calculatedAt),
				desc(scoreCalculations.id),
			);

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
		executor: DbTransaction,
	): Promise<ScoreCalculationRecord> {
		const inputsSnapshot = buildInputsSnapshot(
			extractFieldValues(target),
			target.fieldMetadata,
		);
		const computed = computeScore(inputsSnapshot, rules);

		const [inserted] = await executor
			.insert(scoreCalculations)
			.values({
				targetId: target.id,
				triggeredByUserId: userId,
				triggerSource,
				// PostgreSQL now() is the transaction start, which may precede the row lock.
				calculatedAt: sql`clock_timestamp() AT TIME ZONE 'UTC'`,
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
