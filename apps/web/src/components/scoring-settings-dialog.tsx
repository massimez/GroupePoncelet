"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CriterionKey, EntityName } from "@workspace/domain";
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
import { useState } from "react";
import { toast } from "sonner";
import {
	fetchScoringCriteria,
	recalculateAllTargets,
	type ScoringCriterionChange,
	type ScoringCriterionItem,
	type UpdateCriterionPayload,
	updateScoringCriteria,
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
	entity: EntityName;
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
	entity,
	open,
	onOpenChange,
}: ScoringSettingsDialogProps) {
	const queryClient = useQueryClient();
	const [editing, setEditing] = useState<{
		items: ScoringCriterionItem[];
		drafts: Record<CriterionKey, DraftCriterion>;
	} | null>(null);

	const criteriaQuery = useQuery({
		queryKey: ["scoring-criteria", entity],
		queryFn: fetchScoringCriteria,
		enabled: open,
	});

	const items = editing?.items ?? criteriaQuery.data ?? [];
	const drafts = editing?.drafts ?? toDraftMap(items);

	const saveMutation = useMutation({
		mutationFn: async (recalculateAfter: boolean) => {
			const updates: ScoringCriterionChange[] = [];
			for (const item of items) {
				const payload = buildValidatedPayload(item, drafts[item.key]);
				if (payload) {
					updates.push({
						key: item.key,
						expectedUpdatedAt: item.updatedAt,
						...payload,
					});
				}
			}

			if (updates.length) {
				await updateScoringCriteria(updates);
			}
			if (recalculateAfter) {
				try {
					await recalculateAllTargets();
				} catch {
					return false;
				}
			}
			return true;
		},
		onSuccess: async (completed, recalculateAfter) => {
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: ["scoring-criteria"] }),
				queryClient.invalidateQueries({ queryKey: ["targets"] }),
				queryClient.invalidateQueries({ queryKey: ["target-detail"] }),
			]);
			setEditing(null);
			if (!completed) {
				toast.error(
					"Paramètres enregistrés. Le recalcul a échoué. Réessayez le recalcul.",
				);
				return;
			}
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
		setEditing((current) => {
			const base = current ?? { items, drafts };
			return {
				items: base.items,
				drafts: {
					...base.drafts,
					[key]: { ...base.drafts[key], [field]: val },
				},
			};
		});
	};

	const totalWeight = items.reduce((sum, item) => {
		const raw = Number.parseInt(drafts[item.key].weight, 10);
		return sum + (Number.isFinite(raw) ? raw : 0);
	}, 0);

	return (
		<Dialog
			onOpenChange={(nextOpen) => {
				if (!nextOpen) {
					if (saveMutation.isPending) return;
					setEditing(null);
				}
				onOpenChange(nextOpen);
			}}
			open={open}
		>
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
				) : items.length === 0 ? (
					<div className="flex flex-col items-center gap-3 py-8">
						<p role="alert">Impossible de charger les paramètres.</p>
						<Button
							disabled={criteriaQuery.isFetching}
							onClick={() => criteriaQuery.refetch()}
							variant="outline"
						>
							Réessayer
						</Button>
					</div>
				) : (
					<fieldset
						className="flex flex-col gap-3"
						disabled={saveMutation.isPending}
					>
						{items.map((item) => {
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
					</fieldset>
				)}

				<DialogFooter>
					<Button
						disabled={saveMutation.isPending || items.length === 0}
						onClick={() => saveMutation.mutate(false)}
						variant="outline"
					>
						<Save aria-hidden="true" />
						Enregistrer uniquement
					</Button>
					<Button
						disabled={saveMutation.isPending || items.length === 0}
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
