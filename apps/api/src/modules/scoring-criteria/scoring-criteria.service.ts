import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common";
import {
	type Database,
	scoringCriteria,
	scoringPolicyChanges,
} from "@workspace/db";
import {
	CRITERION_KEYS,
	type EntityName,
	isCriterionKey,
	type RuleConfig,
	type ScoringCriterionRule,
} from "@workspace/domain";
import { and, eq } from "drizzle-orm";
import type { AuthenticatedUser } from "../../core/auth/auth.types";
import { DATABASE_TOKEN } from "../../core/database/database.module";
import type { ScoringCriterionResponseDto } from "./dto/scoring-criterion-response.dto";
import type {
	ScoringCriterionChangeDto,
	UpdateScoringCriterionDto,
} from "./dto/update-scoring-criterion.dto";

type DbTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

@Injectable()
export class ScoringCriteriaService {
	constructor(@Inject(DATABASE_TOKEN) private readonly db: Database) {}

	async findAll(entity: EntityName): Promise<ScoringCriterionResponseDto[]> {
		const rows = await this.db
			.select()
			.from(scoringCriteria)
			.where(eq(scoringCriteria.entity, entity));
		const byKey = new Map(rows.map((row) => [row.key, row]));

		const ordered: ScoringCriterionResponseDto[] = [];
		for (const key of CRITERION_KEYS) {
			const row = byKey.get(key);
			if (row) {
				ordered.push({
					key: row.key,
					label: row.label,
					weight: row.weight,
					rule: row.ruleConfig,
					updatedAt: row.updatedAt.toISOString(),
				});
			}
		}
		return ordered;
	}

	async getActiveRules(entity: EntityName): Promise<ScoringCriterionRule[]> {
		const criteria = await this.findAll(entity);
		return criteria.map((criterion) => ({
			key: criterion.key,
			label: criterion.label,
			weight: criterion.weight,
			rule: criterion.rule,
		}));
	}

	async update(
		actor: AuthenticatedUser,
		rawKey: string,
		dto: UpdateScoringCriterionDto,
	): Promise<ScoringCriterionResponseDto> {
		this.assertCanManageScoring(actor);
		return this.db.transaction((tx) =>
			this.updateCriterion(tx, actor, rawKey, dto),
		);
	}

	async updateMany(
		actor: AuthenticatedUser,
		updates: ScoringCriterionChangeDto[],
	): Promise<ScoringCriterionResponseDto[]> {
		this.assertCanManageScoring(actor);
		return this.db.transaction(async (tx) => {
			const result: ScoringCriterionResponseDto[] = [];
			for (const update of [...updates].sort((left, right) =>
				left.key.localeCompare(right.key),
			)) {
				result.push(
					await this.updateCriterion(
						tx,
						actor,
						update.key,
						update,
						update.expectedUpdatedAt,
					),
				);
			}
			return result;
		});
	}

	private assertCanManageScoring(actor: AuthenticatedUser): void {
		if (!actor.canManageScoring) {
			throw new ForbiddenException(
				"Seuls les responsables de la notation peuvent modifier les critères.",
			);
		}
	}

	private async updateCriterion(
		tx: DbTransaction,
		actor: AuthenticatedUser,
		rawKey: string,
		dto: UpdateScoringCriterionDto,
		expectedUpdatedAt?: string,
	): Promise<ScoringCriterionResponseDto> {
		if (!isCriterionKey(rawKey)) {
			throw new NotFoundException(`Critère inconnu : "${rawKey}".`);
		}

		const scope = and(
			eq(scoringCriteria.entity, actor.entity),
			eq(scoringCriteria.key, rawKey),
		);
		const [existing] = await tx
			.select()
			.from(scoringCriteria)
			.where(scope)
			.limit(1)
			.for("update");

		if (!existing) {
			throw new NotFoundException(`Critère introuvable : "${rawKey}".`);
		}

		if (
			expectedUpdatedAt !== undefined &&
			expectedUpdatedAt !== existing.updatedAt.toISOString()
		) {
			throw new ConflictException(
				"Les paramètres ont changé. Rouvrez la fenêtre avant de réessayer.",
			);
		}

		const nextWeight = dto.weight ?? existing.weight;
		const nextRule = this.mergeRuleConfig(existing.ruleConfig, dto);

		const [updated] = await tx
			.update(scoringCriteria)
			.set({
				weight: nextWeight,
				ruleType: nextRule.type,
				ruleConfig: nextRule,
				updatedAt: new Date(
					Math.max(Date.now(), existing.updatedAt.getTime() + 1),
				),
			})
			.where(scope)
			.returning();

		if (!updated) {
			throw new NotFoundException(`Critère introuvable : "${rawKey}".`);
		}

		await tx.insert(scoringPolicyChanges).values({
			entity: actor.entity,
			criterionKey: rawKey,
			changedByUserId: actor.id,
			previous: { weight: existing.weight, rule: existing.ruleConfig },
			next: { weight: updated.weight, rule: updated.ruleConfig },
		});

		return {
			key: updated.key,
			label: updated.label,
			weight: updated.weight,
			rule: updated.ruleConfig,
			updatedAt: updated.updatedAt.toISOString(),
		};
	}

	private mergeRuleConfig(
		current: RuleConfig,
		dto: UpdateScoringCriterionDto,
	): RuleConfig {
		switch (current.type) {
			case "range": {
				const min = dto.min ?? current.min;
				const max = dto.max ?? current.max;
				if (min > max) {
					throw new BadRequestException(
						"Le seuil minimum ne peut pas être supérieur au seuil maximum.",
					);
				}
				return { type: "range", min, max };
			}
			case "prefix_list": {
				const prefixes =
					dto.prefixes !== undefined
						? dto.prefixes
								.map((p) => p.trim().toUpperCase())
								.filter((p) => p.length > 0)
						: current.prefixes;
				if (prefixes.length === 0) {
					throw new BadRequestException("Au moins un préfixe NAF est requis.");
				}
				return { type: "prefix_list", prefixes };
			}
			case "equals": {
				const value =
					dto.value !== undefined ? dto.value.trim() : current.value;
				if (value.length === 0) {
					throw new BadRequestException(
						"La valeur attendue ne peut pas être vide.",
					);
				}
				return { type: "equals", value };
			}
			case "gt": {
				const threshold = dto.threshold ?? current.threshold;
				return { type: "gt", threshold };
			}
		}
	}
}
