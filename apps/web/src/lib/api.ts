import type {
	CriterionEvaluationResult,
	CriterionKey,
	EntityName,
	RuleConfig,
	ScoringCriterionRule,
	ScoringInputsSnapshot,
	TargetFieldMetadata,
	TargetFieldValues,
	TriggerSource,
} from "@workspace/domain";

export interface CalculationSummary {
	id: string;
	triggerSource: TriggerSource;
	score: number | null;
	completeness: number;
	scoreSummary: string;
	matchedWeight: number;
	knownWeight: number;
	totalWeight: number;
	hasUnavailableCriteria: boolean;
	criteriaResults: CriterionEvaluationResult[];
	rulesSnapshot: ScoringCriterionRule[];
	inputsSnapshot: ScoringInputsSnapshot;
	calculatedAt: string;
}

export interface TargetListItem {
	id: string;
	siren: string;
	name: string;
	entity: EntityName;
	values: TargetFieldValues;
	fieldMetadata: TargetFieldMetadata;
	latestCalculation: CalculationSummary | null;
	createdAt: string;
	updatedAt: string;
}

export interface TargetDetail extends TargetListItem {
	calculations: CalculationSummary[];
}

export interface ScoringCriterionItem {
	key: CriterionKey;
	label: string;
	weight: number;
	rule: RuleConfig;
	updatedAt: string;
}

export interface EnrichTargetResponse {
	registryStatus: "ok" | "unavailable";
	enrichedFields: CriterionKey[];
	unavailableFields: CriterionKey[];
	message: string;
	target: TargetDetail;
}

export interface ReplayResponse {
	calculationId: string;
	targetId: string;
	targetName: string;
	calculatedAt: string;
	triggerSource: TriggerSource;
	recordedScore: number | null;
	recomputedScore: number | null;
	recordedCompleteness: number;
	recomputedCompleteness: number;
	matchesRecorded: boolean;
}

export interface UpdateCriterionPayload {
	weight?: number;
	min?: number;
	max?: number;
	prefixes?: string[];
	value?: string;
	threshold?: number;
}

export class ApiError extends Error {
	readonly status: number;

	constructor(message: string, status: number) {
		super(message);
		this.name = "ApiError";
		this.status = status;
	}
}

async function parseError(response: Response): Promise<string> {
	const raw = await response.text().catch(() => "");
	if (!raw) {
		return `Erreur HTTP ${response.status}`;
	}
	try {
		const data = JSON.parse(raw) as { message?: string | string[] };
		if (Array.isArray(data.message)) {
			return data.message.join(" — ");
		}
		if (typeof data.message === "string" && data.message.trim().length > 0) {
			return data.message;
		}
	} catch {
		// Fall through to raw text
	}
	return raw.slice(0, 200);
}

async function requestJson<T>(
	input: string,
	init: RequestInit = {},
): Promise<T> {
	const headers = new Headers(init.headers);
	if (
		init.body &&
		typeof init.body === "string" &&
		!headers.has("Content-Type")
	) {
		headers.set("Content-Type", "application/json");
	}

	const response = await fetch(input, {
		...init,
		headers,
		credentials: "include",
	});

	if (!response.ok) {
		const message = await parseError(response);
		throw new ApiError(message, response.status);
	}

	return (await response.json()) as T;
}

export function fetchTargets(): Promise<TargetListItem[]> {
	return requestJson<TargetListItem[]>("/api/targets");
}

export function fetchTargetDetail(id: string): Promise<TargetDetail> {
	return requestJson<TargetDetail>(`/api/targets/${id}`);
}

export function enrichTarget(
	id: string,
	simulateFailure: boolean,
): Promise<EnrichTargetResponse> {
	return requestJson<EnrichTargetResponse>(`/api/targets/${id}/enrich`, {
		method: "POST",
		body: JSON.stringify({ simulateFailure }),
	});
}

export function recalculateTarget(id: string): Promise<TargetDetail> {
	return requestJson<TargetDetail>(`/api/targets/${id}/recalculate`, {
		method: "POST",
	});
}

export function recalculateAllTargets(): Promise<{
	recalculatedCount: number;
	targets: TargetListItem[];
}> {
	return requestJson("/api/targets/recalculate", {
		method: "POST",
	});
}

export function importTargetsCsv(
	payload: File | string,
): Promise<{ importedCount: number; targets: TargetListItem[] }> {
	if (payload instanceof File) {
		const formData = new FormData();
		formData.append("file", payload);
		return requestJson("/api/targets/import", {
			method: "POST",
			body: formData,
		});
	}
	return requestJson("/api/targets/import", {
		method: "POST",
		body: JSON.stringify({ csv: payload }),
	});
}

export function fetchScoringCriteria(): Promise<ScoringCriterionItem[]> {
	return requestJson<ScoringCriterionItem[]>("/api/scoring-criteria");
}

export function updateScoringCriterion(
	key: CriterionKey,
	payload: UpdateCriterionPayload,
): Promise<ScoringCriterionItem> {
	return requestJson<ScoringCriterionItem>(`/api/scoring-criteria/${key}`, {
		method: "PATCH",
		body: JSON.stringify(payload),
	});
}

export function replayCalculation(
	calculationId: string,
): Promise<ReplayResponse> {
	return requestJson<ReplayResponse>(
		`/api/calculations/${calculationId}/replay`,
	);
}
