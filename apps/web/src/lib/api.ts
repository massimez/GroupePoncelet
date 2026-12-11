import type { CriterionKey } from "@workspace/domain";
import createClient from "openapi-fetch";
import type { components, paths } from "./api.generated";

export type CalculationSummary = components["schemas"]["CalculationSummaryDto"];
export type TargetListItem = components["schemas"]["TargetListItemDto"];
export type TargetDetail = components["schemas"]["TargetDetailDto"];
export type ScoringCriterionItem =
	components["schemas"]["ScoringCriterionResponseDto"];
export type EnrichTargetResponse =
	components["schemas"]["EnrichTargetResultDto"];
export type ReplayResponse =
	components["schemas"]["ReplayCalculationResponseDto"];
export type UpdateCriterionPayload =
	components["schemas"]["UpdateScoringCriterionDto"];
export type ImportTargetsResponse =
	components["schemas"]["ImportTargetsResponseDto"];
export type RecalculateAllTargetsResponse =
	components["schemas"]["RecalculateAllTargetsResponseDto"];

export class ApiError extends Error {
	readonly status: number;

	constructor(message: string, status: number) {
		super(message);
		this.name = "ApiError";
		this.status = status;
	}
}

export const apiClient = createClient<paths>({
	credentials: "include",
});

function formatErrorMessage(error: unknown, status: number): string {
	if (typeof error === "string" && error.trim().length > 0) {
		return error.slice(0, 200);
	}
	if (error && typeof error === "object" && "message" in error) {
		const { message } = error as { message?: unknown };
		if (Array.isArray(message)) {
			const parts = message.filter(
				(item): item is string => typeof item === "string" && item.length > 0,
			);
			if (parts.length > 0) {
				return parts.join(" — ");
			}
		}
		if (typeof message === "string" && message.trim().length > 0) {
			return message;
		}
	}
	return `Erreur HTTP ${status}`;
}

function unwrap<T>(result: {
	data?: T;
	error?: unknown;
	response: Response;
}): T {
	if (!result.response.ok || result.data === undefined) {
		throw new ApiError(
			formatErrorMessage(result.error, result.response.status),
			result.response.status,
		);
	}
	return result.data;
}

export async function fetchTargets(): Promise<TargetListItem[]> {
	return unwrap(await apiClient.GET("/api/targets"));
}

export async function fetchTargetDetail(id: string): Promise<TargetDetail> {
	return unwrap(
		await apiClient.GET("/api/targets/{id}", {
			params: { path: { id } },
		}),
	);
}

export async function enrichTarget(
	id: string,
	simulateFailure: boolean,
): Promise<EnrichTargetResponse> {
	return unwrap(
		await apiClient.POST("/api/targets/{id}/enrich", {
			params: { path: { id } },
			body: { simulateFailure },
		}),
	);
}

export async function recalculateTarget(id: string): Promise<TargetDetail> {
	return unwrap(
		await apiClient.POST("/api/targets/{id}/recalculate", {
			params: { path: { id } },
		}),
	);
}

export async function recalculateAllTargets(): Promise<RecalculateAllTargetsResponse> {
	return unwrap(await apiClient.POST("/api/targets/recalculate"));
}

export async function importTargetsCsv(
	payload: File | string,
): Promise<ImportTargetsResponse> {
	if (payload instanceof File) {
		const formData = new FormData();
		formData.append("file", payload);
		return unwrap(
			await apiClient.POST("/api/targets/import", {
				body: {},
				bodySerializer: () => formData,
			}),
		);
	}
	return unwrap(
		await apiClient.POST("/api/targets/import", {
			body: { csv: payload },
		}),
	);
}

export async function fetchScoringCriteria(): Promise<ScoringCriterionItem[]> {
	return unwrap(await apiClient.GET("/api/scoring-criteria"));
}

export async function updateScoringCriterion(
	key: CriterionKey,
	payload: UpdateCriterionPayload,
): Promise<ScoringCriterionItem> {
	return unwrap(
		await apiClient.PATCH("/api/scoring-criteria/{key}", {
			params: { path: { key } },
			body: payload,
		}),
	);
}

export async function replayCalculation(
	calculationId: string,
): Promise<ReplayResponse> {
	return unwrap(
		await apiClient.GET("/api/calculations/{id}/replay", {
			params: { path: { id: calculationId } },
		}),
	);
}
