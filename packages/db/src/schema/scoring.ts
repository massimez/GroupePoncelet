import type {
	CriterionEvaluationResult,
	CriterionKey,
	EntityName,
	RuleConfig,
	RuleType,
	ScoringCriterionRule,
	ScoringInputsSnapshot,
	TargetFieldMetadata,
	TriggerSource,
} from "@workspace/domain";
import {
	boolean,
	doublePrecision,
	index,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	text,
	timestamp,
	unique,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";

export const scoringCriteria = pgTable(
	"scoring_criteria",
	{
		entity: text("entity").$type<EntityName>().notNull(),
		key: text("key").$type<CriterionKey>().notNull(),
		label: text("label").notNull(),
		weight: integer("weight").notNull(),
		ruleType: text("rule_type").$type<RuleType>().notNull(),
		ruleConfig: jsonb("rule_config").$type<RuleConfig>().notNull(),
		updatedAt: timestamp("updated_at")
			.defaultNow()
			.$onUpdateFn(() => new Date())
			.notNull(),
	},
	(table) => [primaryKey({ columns: [table.entity, table.key] })],
);

type ScoringRuleSettings = Pick<ScoringCriterionRule, "weight" | "rule">;

export const scoringPolicyChanges = pgTable("scoring_policy_changes", {
	id: uuid("id").defaultRandom().primaryKey(),
	entity: text("entity").$type<EntityName>().notNull(),
	criterionKey: text("criterion_key").$type<CriterionKey>().notNull(),
	changedByUserId: text("changed_by_user_id").references(() => user.id, {
		onDelete: "set null",
	}),
	previous: jsonb("previous").$type<ScoringRuleSettings>().notNull(),
	next: jsonb("next").$type<ScoringRuleSettings>().notNull(),
	changedAt: timestamp("changed_at").defaultNow().notNull(),
});

export const targets = pgTable(
	"targets",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		siren: text("siren").notNull(),
		name: text("name").notNull(),
		entity: text("entity").$type<EntityName>().notNull(),
		revenue: doublePrecision("revenue"),
		headcount: integer("headcount"),
		nafCode: text("naf_code"),
		region: text("region"),
		netIncome: doublePrecision("net_income"),
		fieldMetadata: jsonb("field_metadata")
			.$type<TargetFieldMetadata>()
			.notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at")
			.defaultNow()
			.$onUpdateFn(() => new Date())
			.notNull(),
	},
	(table) => [
		index("targets_entity_idx").on(table.entity),
		unique("targets_entity_siren_unique").on(table.entity, table.siren),
	],
);

export const scoreCalculations = pgTable(
	"score_calculations",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		targetId: uuid("target_id")
			.notNull()
			.references(() => targets.id, { onDelete: "cascade" }),
		triggeredByUserId: text("triggered_by_user_id").references(() => user.id, {
			onDelete: "set null",
		}),
		triggerSource: text("trigger_source").$type<TriggerSource>().notNull(),
		inputsSnapshot: jsonb("inputs_snapshot")
			.$type<ScoringInputsSnapshot>()
			.notNull(),
		rulesSnapshot: jsonb("rules_snapshot")
			.$type<ScoringCriterionRule[]>()
			.notNull(),
		criteriaResults: jsonb("criteria_results")
			.$type<CriterionEvaluationResult[]>()
			.notNull(),
		score: doublePrecision("score"),
		completeness: doublePrecision("completeness").notNull(),
		matchedWeight: integer("matched_weight").notNull(),
		knownWeight: integer("known_weight").notNull(),
		totalWeight: integer("total_weight").notNull(),
		hasUnavailableCriteria: boolean("has_unavailable_criteria")
			.default(false)
			.notNull(),
		calculatedAt: timestamp("calculated_at").defaultNow().notNull(),
	},
	(table) => [
		index("score_calculations_target_calculated_idx").on(
			table.targetId,
			table.calculatedAt,
		),
	],
);

export type ScoringCriterionRecord = typeof scoringCriteria.$inferSelect;
export type TargetRecord = typeof targets.$inferSelect;
export type ScoreCalculationRecord = typeof scoreCalculations.$inferSelect;
