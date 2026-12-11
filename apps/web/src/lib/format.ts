import type {
	CriterionKey,
	CriterionStatus,
	FieldOrigin,
	RuleConfig,
	TriggerSource,
} from "@workspace/domain";

const euroFormatter = new Intl.NumberFormat("fr-FR", {
	style: "currency",
	currency: "EUR",
	maximumFractionDigits: 0,
});

const dateTimeFormatter = new Intl.DateTimeFormat("fr-FR", {
	dateStyle: "short",
	timeStyle: "short",
});

export function formatCriterionValue(
	key: CriterionKey,
	value: number | string | null,
): string {
	if (value === null || value === "") {
		return "—";
	}
	if (key === "chiffre_affaires" || key === "resultat_net") {
		return typeof value === "number"
			? euroFormatter.format(value)
			: String(value);
	}
	if (key === "effectif") {
		return `${value} salariés`;
	}
	return String(value);
}

export function formatDateTime(iso: string | null | undefined): string {
	if (!iso) {
		return "—";
	}
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) {
		return "—";
	}
	return dateTimeFormatter.format(date);
}

export function formatRuleDescription(rule: RuleConfig): string {
	switch (rule.type) {
		case "range":
			return rule.max >= 10_000
				? `Entre ${euroFormatter.format(rule.min)} et ${euroFormatter.format(rule.max)}`
				: `Entre ${rule.min} et ${rule.max}`;
		case "prefix_list":
			return `Commence par ${rule.prefixes.join(" ou ")}`;
		case "equals":
			return `Égal à « ${rule.value} »`;
		case "gt":
			return `Strictement supérieur à ${euroFormatter.format(rule.threshold)}`;
	}
}

export const STATUS_LABELS: Record<CriterionStatus, string> = {
	match: "Correspond",
	no_match: "Ne correspond pas",
	unknown: "Inconnu",
	unavailable: "Indisponible",
};

export const ORIGIN_LABELS: Record<FieldOrigin, string> = {
	csv: "CSV",
	registre: "Registre",
};

export const TRIGGER_LABELS: Record<TriggerSource, string> = {
	seed: "Initialisation",
	import: "Import CSV",
	enrichment: "Enrichissement registre",
	manual_recalculate: "Recalcul manuel",
	batch_recalculate: "Recalcul global",
};
