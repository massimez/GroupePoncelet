import {
	BadRequestException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common";
import {
	type Database,
	type ScoringCriterionRecord,
	scoringCriteria,
} from "@workspace/db";
import {
	CRITERION_KEYS,
	isCriterionKey,
	type RuleConfig,
	type ScoringCriterionRule,
} from "@workspace/domain";
import { eq } from "drizzle-orm";
import { DATABASE_TOKEN } from "../../core/database/database.module";
import type { UpdateScoringCriterionDto } from "./dto/update-scoring-criterion.dto";

export interface ScoringCriterionResponse {
	key: ScoringCriterionRecord["key"];
	label: string;
	weight: number;
	rule: RuleConfig;
	updatedAt: string;
}

@Injectable()
export class ScoringCriteriaService {
	constructor(@Inject(DATABASE_TOKEN) private readonly db: Database) {}

	async findAll(): Promise<ScoringCriterionResponse[]> {
		const rows = await this.db.select().from(scoringCriteria);
		const byKey = new Map(rows.map((row) => [row.key, row]));

		const ordered: ScoringCriterionResponse[] = [];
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

	async getActiveRules(): Promise<ScoringCriterionRule[]> {
		const criteria = await this.findAll();
		return criteria.map((criterion) => ({
			key: criterion.key,
			label: criterion.label,
			weight: criterion.weight,
			rule: criterion.rule,
		}));
	}

	async update(
		rawKey: string,
		dto: UpdateScoringCriterionDto,
	): Promise<ScoringCriterionResponse> {
		if (!isCriterionKey(rawKey)) {
			throw new NotFoundException(`Critère inconnu : "${rawKey}".`);
		}

		const [existing] = await this.db
			.select()
			.from(scoringCriteria)
			.where(eq(scoringCriteria.key, rawKey))
			.limit(1);

		if (!existing) {
			throw new NotFoundException(`Critère introuvable : "${rawKey}".`);
		}

		const nextWeight = dto.weight ?? existing.weight;
		const nextRule = this.mergeRuleConfig(existing.ruleConfig, dto);

		const [updated] = await this.db
			.update(scoringCriteria)
			.set({
				weight: nextWeight,
				ruleType: nextRule.type,
				ruleConfig: nextRule,
				updatedAt: new Date(),
			})
			.where(eq(scoringCriteria.key, rawKey))
			.returning();

		if (!updated) {
			throw new NotFoundException(`Critère introuvable : "${rawKey}".`);
		}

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
