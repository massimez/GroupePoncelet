"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Label } from "@workspace/ui/components/label";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from "@workspace/ui/components/sheet";
import { Switch } from "@workspace/ui/components/switch";
import {
	AlertTriangle,
	Building2,
	CheckCircle2,
	Database,
	History,
	RefreshCw,
	RotateCcw,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
	enrichTarget,
	fetchTargetDetail,
	type ReplayResponse,
	recalculateTarget,
	replayCalculation,
} from "@/lib/api";
import {
	formatCriterionValue,
	formatDateTime,
	ORIGIN_LABELS,
	TRIGGER_LABELS,
} from "@/lib/format";
import { CriterionStatusBadge } from "./criterion-status-badge";

interface TargetDetailDrawerProps {
	targetId: string | null;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export function TargetDetailDrawer({
	targetId,
	open,
	onOpenChange,
}: TargetDetailDrawerProps) {
	const queryClient = useQueryClient();
	const [simulateFailure, setSimulateFailure] = useState(false);
	const [replayedById, setReplayedById] = useState<
		Record<string, ReplayResponse>
	>({});

	const detailQuery = useQuery({
		queryKey: ["target-detail", targetId],
		queryFn: () => {
			if (!targetId) {
				throw new Error("Aucune cible sélectionnée.");
			}
			return fetchTargetDetail(targetId);
		},
		enabled: open && Boolean(targetId),
	});

	const enrichMutation = useMutation({
		mutationFn: () => {
			if (!targetId) {
				throw new Error("Aucune cible sélectionnée.");
			}
			return enrichTarget(targetId, simulateFailure);
		},
		onSuccess: (result) => {
			queryClient.setQueryData(
				["target-detail", result.target.id],
				result.target,
			);
			queryClient.invalidateQueries({ queryKey: ["targets"] });
			if (result.registryStatus === "unavailable") {
				toast.warning(result.message);
			} else if (result.registryStatus === "not_found") {
				toast.info(result.message);
			} else {
				toast.success(result.message);
			}
		},
		onError: (error: Error) => {
			toast.error(error.message);
		},
	});

	const recalculateMutation = useMutation({
		mutationFn: () => {
			if (!targetId) {
				throw new Error("Aucune cible sélectionnée.");
			}
			return recalculateTarget(targetId);
		},
		onSuccess: (updated) => {
			queryClient.setQueryData(["target-detail", updated.id], updated);
			queryClient.invalidateQueries({ queryKey: ["targets"] });
			toast.success("Score recalculé et archivé dans l'historique.");
		},
		onError: (error: Error) => {
			toast.error(error.message);
		},
	});

	const replayMutation = useMutation({
		mutationFn: (calculationId: string) => replayCalculation(calculationId),
		onSuccess: (result) => {
			setReplayedById((prev) => ({ ...prev, [result.calculationId]: result }));
			if (result.matchesRecorded) {
				toast.success("Rejeu vérifié : résultat strictement identique.");
			} else {
				toast.error("Divergence détectée lors du rejeu.");
			}
		},
		onError: (error: Error) => {
			toast.error(error.message);
		},
	});

	const target = detailQuery.data;
	const latest = target?.latestCalculation ?? null;

	return (
		<Sheet onOpenChange={onOpenChange} open={open}>
			<SheetContent className="sm:max-w-2xl">
				<SheetHeader className="pe-8">
					<div className="flex flex-wrap items-center gap-2">
						<SheetTitle className="text-xl">
							{target?.name ?? "Chargement de la cible..."}
						</SheetTitle>
						{target ? (
							<Badge variant="info">Entité {target.entity}</Badge>
						) : null}
					</div>
					<SheetDescription>
						{target
							? `SIREN ${target.siren}`
							: "Récupération des critères et de l'historique"}
					</SheetDescription>
				</SheetHeader>

				{detailQuery.isLoading ? (
					<div className="text-muted-foreground py-12 text-center text-sm">
						Chargement du détail de la cible...
					</div>
				) : detailQuery.isError ? (
					<div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
						{detailQuery.error.message}
					</div>
				) : target ? (
					<div className="flex flex-col gap-6 pb-6">
						{/* Score Summary Card */}
						<section className="rounded-xl border bg-muted/30 p-4">
							<div className="flex flex-wrap items-baseline justify-between gap-2">
								<div>
									<p className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
										Note actuelle
									</p>
									<p className="mt-1 text-2xl font-bold tracking-tight">
										{latest?.score !== null && latest?.score !== undefined
											? `${Math.round(latest.score)} %`
											: "Non calculable"}
									</p>
								</div>
								<div className="text-end">
									<p className="text-sm font-medium">
										{latest?.scoreSummary ?? "Aucun calcul enregistré"}
									</p>
									{latest ? (
										<p className="text-muted-foreground mt-0.5 text-xs">
											Poids connus : {latest.knownWeight} / {latest.totalWeight}{" "}
											pts • {formatDateTime(latest.calculatedAt)}
										</p>
									) : null}
								</div>
							</div>

							{latest?.hasUnavailableCriteria ? (
								<div
									className="mt-3 flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900"
									role="alert"
								>
									<AlertTriangle
										aria-hidden="true"
										className="mt-0.5 size-4 shrink-0 text-amber-700"
									/>
									<div>
										<p className="font-semibold">
											Score incomplet en raison d&apos;une panne du registre
											externe
										</p>
										<p className="mt-0.5 text-amber-800">
											Un ou plusieurs critères alimentés par le registre
											d&apos;entreprises n&apos;ont pas pu être récupérés et
											sont marqués comme <strong>Indisponible</strong> (exclus
											du dénominateur).
										</p>
									</div>
								</div>
							) : null}
						</section>

						{/* Actions Bar */}
						<section className="flex flex-col gap-3 rounded-xl border p-4">
							<div className="flex flex-wrap items-center gap-2">
								<Button
									disabled={
										enrichMutation.isPending || recalculateMutation.isPending
									}
									onClick={() => enrichMutation.mutate()}
									size="sm"
								>
									<Database aria-hidden="true" />
									{enrichMutation.isPending
										? "Enrichissement..."
										: "Enrichir depuis le registre"}
								</Button>
								<Button
									disabled={
										recalculateMutation.isPending || enrichMutation.isPending
									}
									onClick={() => recalculateMutation.mutate()}
									size="sm"
									variant="outline"
								>
									<RefreshCw aria-hidden="true" />
									{recalculateMutation.isPending ? "Recalcul..." : "Recalculer"}
								</Button>
							</div>
							<div className="flex items-center justify-between gap-3 border-t pt-3">
								<div className="flex items-center gap-2">
									<Switch
										checked={simulateFailure}
										id="simulate-registry-failure"
										onCheckedChange={setSimulateFailure}
									/>
									<Label
										className="text-muted-foreground cursor-pointer text-xs font-normal"
										htmlFor="simulate-registry-failure"
									>
										Simuler une panne du registre externe lors du prochain
										enrichissement
									</Label>
								</div>
							</div>
						</section>

						{/* Criteria Breakdown */}
						<section className="flex flex-col gap-3">
							<div className="flex items-center gap-2">
								<Building2
									aria-hidden="true"
									className="text-muted-foreground size-4"
								/>
								<h3 className="text-sm font-semibold">
									Détail des critères et provenance des données
								</h3>
							</div>
							<div className="divide-y rounded-xl border">
								{(latest?.criteriaResults ?? []).map((criterion) => (
									<div
										className="flex flex-col gap-2 p-3.5 sm:flex-row sm:items-center sm:justify-between"
										key={criterion.key}
									>
										<div className="min-w-0">
											<div className="flex items-center gap-2">
												<span className="font-medium text-sm">
													{criterion.label}
												</span>
												<span className="text-muted-foreground text-xs">
													({criterion.weight} pts)
												</span>
											</div>
											<p className="mt-0.5 font-mono text-sm">
												{formatCriterionValue(criterion.key, criterion.value)}
											</p>
										</div>
										<div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
											<CriterionStatusBadge status={criterion.status} />
											<div className="text-muted-foreground flex items-center gap-1.5 text-xs">
												<span>
													Origine :{" "}
													<strong className="text-foreground font-medium">
														{criterion.origin
															? ORIGIN_LABELS[criterion.origin]
															: "Aucune"}
													</strong>
												</span>
												{criterion.updatedAt ? (
													<span>• {formatDateTime(criterion.updatedAt)}</span>
												) : null}
											</div>
										</div>
									</div>
								))}
							</div>
						</section>

						{/* Calculation Audit History */}
						<section className="flex flex-col gap-3">
							<div className="flex items-center justify-between">
								<div className="flex items-center gap-2">
									<History
										aria-hidden="true"
										className="text-muted-foreground size-4"
									/>
									<h3 className="text-sm font-semibold">
										Historique des calculs ({target.calculations.length})
									</h3>
								</div>
								<span className="text-muted-foreground text-xs">
									Snapshots immuables reproductibles
								</span>
							</div>

							<div className="flex flex-col gap-2.5">
								{target.calculations.map((calc, index) => {
									const replay = replayedById[calc.id];
									return (
										<div
											className="rounded-lg border p-3 text-sm"
											key={calc.id}
										>
											<div className="flex flex-wrap items-center justify-between gap-2">
												<div className="flex flex-wrap items-center gap-2">
													<span className="font-semibold">
														{calc.scoreSummary}
													</span>
													{index === 0 ? (
														<Badge size="sm" variant="primary">
															Actuel
														</Badge>
													) : null}
													{calc.hasUnavailableCriteria ? (
														<Badge size="sm" variant="warning">
															Panne source
														</Badge>
													) : null}
												</div>
												<Button
													disabled={replayMutation.isPending}
													onClick={() => replayMutation.mutate(calc.id)}
													size="sm"
													variant="ghost"
												>
													<RotateCcw aria-hidden="true" />
													Rejouer
												</Button>
											</div>
											<div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
												<span>{TRIGGER_LABELS[calc.triggerSource]}</span>
												<span>•</span>
												<span>{formatDateTime(calc.calculatedAt)}</span>
												<span>•</span>
												<span>
													Poids :{" "}
													{calc.rulesSnapshot
														.map((r) => `${r.key}:${r.weight}`)
														.join(", ")}
												</span>
											</div>
											{replay && !replay.matchesRecorded ? (
												<p className="text-destructive mt-2 text-xs">
													Divergence détectée lors du rejeu.
												</p>
											) : replay ? (
												<div className="mt-2 flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-800">
													<CheckCircle2
														aria-hidden="true"
														className="size-3.5 shrink-0"
													/>
													<span>
														Rejeu vérifié à l&apos;identique :{" "}
														{replay.recomputedScore !== null
															? `${Math.round(replay.recomputedScore)} %`
															: "Non calculable"}{" "}
														sur {Math.round(replay.recomputedCompleteness)} %
														des critères
													</span>
												</div>
											) : null}
										</div>
									);
								})}
							</div>
						</section>
					</div>
				) : null}
			</SheetContent>
		</Sheet>
	);
}
