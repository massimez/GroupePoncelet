"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CriterionKey } from "@workspace/domain";
import { Button } from "@workspace/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@workspace/ui/components/dialog";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { RefreshCw, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
	fetchScoringCriteria,
	recalculateAllTargets,
	type ScoringCriterionItem,
	type UpdateCriterionPayload,
	updateScoringCriterion,
} from "@/lib/api";

interface DraftCriterion {
	weight: string;
	min: string;
	max: string;
	prefixes: string;
	value: string;
	threshold: string;
}

function toDraftMap(
	items: ScoringCriterionItem[],
): Record<CriterionKey, DraftCriterion> {
	const map = {} as Record<CriterionKey, DraftCriterion>;
	for (const item of items) {
		map[item.key] = {
			weight: String(item.weight),
			min: item.rule.type === "range" ? String(item.rule.min) : "",
			max: item.rule.type === "range" ? String(item.rule.max) : "",
			prefixes:
				item.rule.type === "prefix_list" ? item.rule.prefixes.join(", ") : "",
			value: item.rule.type === "equals" ? item.rule.value : "",
			threshold: item.rule.type === "gt" ? String(item.rule.threshold) : "",
		};
	}
	return map;
}

interface ScoringSettingsDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

function parseRequiredNumber(raw: string, fieldLabel: string): number {
	const trimmed = raw.trim();
	if (trimmed.length === 0) {
		throw new Error(`Le champ « ${fieldLabel} » est requis.`);
	}
	const parsed = Number(trimmed);
	if (!Number.isFinite(parsed)) {
		throw new Error(`Valeur numérique invalide pour « ${fieldLabel} ».`);
	}
	return parsed;
}

function buildValidatedPayload(
	item: ScoringCriterionItem,
	draft: DraftCriterion,
): UpdateCriterionPayload | null {
	const weight = parseRequiredNumber(draft.weight, `${item.label} (poids)`);
	if (!Number.isInteger(weight) || weight < 0 || weight > 1000) {
		throw new Error(
			`Le poids de « ${item.label} » doit être un entier entre 0 et 1000.`,
		);
	}

	const payload: UpdateCriterionPayload = { weight };
	let changed = weight !== item.weight;

	if (item.rule.type === "range") {
		const min = parseRequiredNumber(draft.min, `${item.label} (seuil min)`);
		const max = parseRequiredNumber(draft.max, `${item.label} (seuil max)`);
		if (min > max) {
			throw new Error(
				`Pour « ${item.label} », le seuil minimum ne peut pas dépasser le seuil maximum.`,
			);
		}
		payload.min = min;
		payload.max = max;
		changed = changed || min !== item.rule.min || max !== item.rule.max;
	} else if (item.rule.type === "prefix_list") {
		const prefixes = draft.prefixes
			.split(",")
			.map((p) => p.trim().toUpperCase())
			.filter((p) => p.length > 0);
		if (prefixes.length === 0) {
			throw new Error(
				`Pour « ${item.label} », au moins un préfixe est requis.`,
			);
		}
		const existingPrefixes = item.rule.prefixes;
		payload.prefixes = prefixes;
		changed =
			changed ||
			prefixes.length !== existingPrefixes.length ||
			prefixes.some((prefix, index) => prefix !== existingPrefixes[index]);
	} else if (item.rule.type === "equals") {
		const value = draft.value.trim();
		if (value.length === 0) {
			throw new Error(
				`Pour « ${item.label} », la valeur attendue ne peut pas être vide.`,
			);
		}
		payload.value = value;
		changed = changed || value !== item.rule.value;
	} else if (item.rule.type === "gt") {
		const threshold = parseRequiredNumber(
			draft.threshold,
			`${item.label} (seuil)`,
		);
		payload.threshold = threshold;
		changed = changed || threshold !== item.rule.threshold;
	}

	return changed ? payload : null;
}

export function ScoringSettingsDialog({
	open,
	onOpenChange,
}: ScoringSettingsDialogProps) {
	const queryClient = useQueryClient();
	const [drafts, setDrafts] = useState<
		Partial<Record<CriterionKey, DraftCriterion>>
	>({});

	const criteriaQuery = useQuery({
		queryKey: ["scoring-criteria"],
		queryFn: fetchScoringCriteria,
		enabled: open,
	});

	useEffect(() => {
		if (criteriaQuery.data) {
			setDrafts(toDraftMap(criteriaQuery.data));
		}
	}, [criteriaQuery.data]);

	const saveMutation = useMutation({
		mutationFn: async (recalculateAfter: boolean) => {
			const items = criteriaQuery.data ?? [];
			const pendingUpdates: Array<{
				key: CriterionKey;
				payload: UpdateCriterionPayload;
			}> = [];

			for (const item of items) {
				const draft = drafts[item.key];
				if (!draft) {
					continue;
				}
				const payload = buildValidatedPayload(item, draft);
				if (payload) {
					pendingUpdates.push({ key: item.key, payload });
				}
			}

			for (const update of pendingUpdates) {
				await updateScoringCriterion(update.key, update.payload);
			}
			if (recalculateAfter) {
				await recalculateAllTargets();
			}
		},
		onSuccess: (_data, recalculateAfter) => {
			queryClient.invalidateQueries({ queryKey: ["scoring-criteria"] });
			queryClient.invalidateQueries({ queryKey: ["targets"] });
			queryClient.invalidateQueries({ queryKey: ["target-detail"] });
			toast.success(
				recalculateAfter
					? "Paramètres enregistrés et cibles recalculées."
					: "Paramètres de notation enregistrés.",
			);
			onOpenChange(false);
		},
		onError: (error: Error) => {
			toast.error(error.message);
		},
	});

	const updateField = (
		key: CriterionKey,
		field: keyof DraftCriterion,
		val: string,
	) => {
		setDrafts((prev) => {
			const current = prev[key];
			if (!current) {
				return prev;
			}
			return {
				...prev,
				[key]: { ...current, [field]: val },
			};
		});
	};

	const totalWeight = (criteriaQuery.data ?? []).reduce((sum, item) => {
		const raw = Number.parseInt(drafts[item.key]?.weight ?? "0", 10);
		return sum + (Number.isFinite(raw) ? raw : 0);
	}, 0);

	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>Paramètres de notation</DialogTitle>
					<DialogDescription>
						Modifiez les poids et seuils sans toucher au code. Les anciens
						calculs conservent leurs règles figées pour le rejeu.
					</DialogDescription>
				</DialogHeader>

				{criteriaQuery.isLoading ? (
					<div className="text-muted-foreground py-8 text-center text-sm">
						Chargement des paramètres...
					</div>
				) : (
					<div className="flex flex-col gap-3">
						{(criteriaQuery.data ?? []).map((item) => {
							const draft = drafts[item.key];
							if (!draft) {
								return null;
							}
							return (
								<div
									className="grid grid-cols-1 gap-3 rounded-lg border p-3.5 sm:grid-cols-12 sm:items-end"
									key={item.key}
								>
									<div className="sm:col-span-3">
										<Label className="text-xs" htmlFor={`weight-${item.key}`}>
											{item.label} (poids)
										</Label>
										<Input
											className="mt-1"
											id={`weight-${item.key}`}
											min={0}
											onChange={(e) =>
												updateField(item.key, "weight", e.target.value)
											}
											type="number"
											value={draft.weight}
										/>
									</div>

									{item.rule.type === "range" ? (
										<>
											<div className="sm:col-span-4">
												<Label className="text-xs" htmlFor={`min-${item.key}`}>
													Seuil min
												</Label>
												<Input
													className="mt-1"
													id={`min-${item.key}`}
													onChange={(e) =>
														updateField(item.key, "min", e.target.value)
													}
													type="number"
													value={draft.min}
												/>
											</div>
											<div className="sm:col-span-5">
												<Label className="text-xs" htmlFor={`max-${item.key}`}>
													Seuil max
												</Label>
												<Input
													className="mt-1"
													id={`max-${item.key}`}
													onChange={(e) =>
														updateField(item.key, "max", e.target.value)
													}
													type="number"
													value={draft.max}
												/>
											</div>
										</>
									) : null}

									{item.rule.type === "prefix_list" ? (
										<div className="sm:col-span-9">
											<Label
												className="text-xs"
												htmlFor={`prefixes-${item.key}`}
											>
												Préfixes autorisés (séparés par des virgules)
											</Label>
											<Input
												className="mt-1"
												id={`prefixes-${item.key}`}
												onChange={(e) =>
													updateField(item.key, "prefixes", e.target.value)
												}
												value={draft.prefixes}
											/>
										</div>
									) : null}

									{item.rule.type === "equals" ? (
										<div className="sm:col-span-9">
											<Label className="text-xs" htmlFor={`value-${item.key}`}>
												Valeur attendue
											</Label>
											<Input
												className="mt-1"
												id={`value-${item.key}`}
												onChange={(e) =>
													updateField(item.key, "value", e.target.value)
												}
												value={draft.value}
											/>
										</div>
									) : null}

									{item.rule.type === "gt" ? (
										<div className="sm:col-span-9">
											<Label
												className="text-xs"
												htmlFor={`threshold-${item.key}`}
											>
												Strictement supérieur à (€)
											</Label>
											<Input
												className="mt-1"
												id={`threshold-${item.key}`}
												onChange={(e) =>
													updateField(item.key, "threshold", e.target.value)
												}
												type="number"
												value={draft.threshold}
											/>
										</div>
									) : null}
								</div>
							);
						})}
						<p className="text-muted-foreground text-end text-xs">
							Somme totale des poids :{" "}
							<strong className="text-foreground">{totalWeight} pts</strong>
						</p>
					</div>
				)}

				<DialogFooter>
					<Button
						disabled={saveMutation.isPending}
						onClick={() => saveMutation.mutate(false)}
						variant="outline"
					>
						<Save aria-hidden="true" />
						Enregistrer uniquement
					</Button>
					<Button
						disabled={saveMutation.isPending}
						onClick={() => saveMutation.mutate(true)}
					>
						<RefreshCw aria-hidden="true" />
						{saveMutation.isPending
							? "Enregistrement..."
							: "Enregistrer et recalculer"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
