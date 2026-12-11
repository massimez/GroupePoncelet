"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isEntityName } from "@workspace/domain";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Card, CardContent } from "@workspace/ui/components/card";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import {
	AlertTriangle,
	Building2,
	ChevronRight,
	ExternalLink,
	LogOut,
	RefreshCw,
	SlidersHorizontal,
	Upload,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CsvImportDialog } from "@/components/csv-import-dialog";
import { ScoringSettingsDialog } from "@/components/scoring-settings-dialog";
import { TargetDetailDrawer } from "@/components/target-detail-drawer";
import {
	fetchScoringCriteria,
	fetchTargets,
	recalculateAllTargets,
} from "@/lib/api";
import { authClient, useSession } from "@/lib/auth-client";
import { formatDateTime } from "@/lib/format";

export default function DashboardPage() {
	const router = useRouter();
	const queryClient = useQueryClient();
	const { data: session, isPending: isSessionPending } = useSession();

	const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [importOpen, setImportOpen] = useState(false);

	useEffect(() => {
		if (!isSessionPending && !session?.user) {
			router.replace("/login");
		}
	}, [isSessionPending, router, session]);

	const userEntityRaw = (session?.user as { entity?: string } | undefined)
		?.entity;
	const userEntity =
		userEntityRaw && isEntityName(userEntityRaw) ? userEntityRaw : null;

	const targetsQuery = useQuery({
		queryKey: ["targets", userEntity],
		queryFn: fetchTargets,
		enabled: Boolean(session?.user),
	});

	const criteriaQuery = useQuery({
		queryKey: ["scoring-criteria"],
		queryFn: fetchScoringCriteria,
		enabled: Boolean(session?.user),
	});

	const recalculateAllMutation = useMutation({
		mutationFn: recalculateAllTargets,
		onSuccess: (result) => {
			queryClient.setQueryData(["targets", userEntity], result.targets);
			queryClient.invalidateQueries({ queryKey: ["target-detail"] });
			toast.success(
				`${result.recalculatedCount} cible(s) recalculée(s) avec les paramètres actifs.`,
			);
		},
		onError: (error: Error) => {
			toast.error(error.message);
		},
	});

	async function handleSignOut() {
		await authClient.signOut();
		queryClient.clear();
		router.push("/login");
		router.refresh();
	}

	if (isSessionPending || !session?.user || !userEntity) {
		return (
			<div className="text-muted-foreground flex min-h-screen items-center justify-center text-sm">
				Vérification de votre session...
			</div>
		);
	}

	const targets = targetsQuery.data ?? [];
	const calculableScores = targets
		.map((t) => t.latestCalculation?.score)
		.filter((s): s is number => typeof s === "number");
	const averageScore =
		calculableScores.length > 0
			? Math.round(
					calculableScores.reduce((acc, s) => acc + s, 0) /
						calculableScores.length,
				)
			: null;
	const unavailableCount = targets.filter(
		(t) => t.latestCalculation?.hasUnavailableCriteria,
	).length;
	const totalWeight = (criteriaQuery.data ?? []).reduce(
		(sum, c) => sum + c.weight,
		0,
	);

	return (
		<div className="min-h-screen bg-muted/20">
			{/* Header */}
			<header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur-xs">
				<div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
					<div className="flex items-center gap-3">
						<div className="bg-primary text-primary-foreground flex size-9 items-center justify-center rounded-lg">
							<Building2 aria-hidden="true" className="size-4" />
						</div>
						<div>
							<div className="flex items-center gap-2">
								<h1 className="text-base font-bold tracking-tight">
									Groupe Poncelet
								</h1>
								<Badge variant="info">Entité {userEntity}</Badge>
							</div>
							<p className="text-muted-foreground text-xs">
								Notation des cibles d&apos;acquisition
							</p>
						</div>
					</div>

					<div className="flex flex-wrap items-center gap-2.5">
						<a
							className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs font-medium transition-colors"
							href="http://localhost:3001/api/docs"
							rel="noreferrer"
							target="_blank"
						>
							Swagger API
							<ExternalLink aria-hidden="true" className="size-3.5" />
						</a>
						<span className="text-muted-foreground hidden text-xs sm:inline">
							• {session.user.name}
						</span>
						<Button onClick={handleSignOut} size="sm" variant="outline">
							<LogOut aria-hidden="true" />
							Déconnexion
						</Button>
					</div>
				</div>
			</header>

			<main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6">
				{/* KPI Strip */}
				<section
					aria-label="Indicateurs clés de l'entité"
					className="grid grid-cols-1 gap-4 sm:grid-cols-3"
				>
					<Card className="py-4">
						<CardContent className="flex flex-col gap-1">
							<span className="text-muted-foreground text-xs font-medium uppercase">
								Cibles suivies ({userEntity})
							</span>
							<span className="text-2xl font-bold">{targets.length}</span>
						</CardContent>
					</Card>
					<Card className="py-4">
						<CardContent className="flex flex-col gap-1">
							<span className="text-muted-foreground text-xs font-medium uppercase">
								Score moyen calculable
							</span>
							<span className="text-2xl font-bold">
								{averageScore !== null ? `${averageScore} %` : "—"}
							</span>
						</CardContent>
					</Card>
					<Card className="py-4">
						<CardContent className="flex flex-col gap-1">
							<span className="text-muted-foreground text-xs font-medium uppercase">
								Critères actifs / Alertes source
							</span>
							<div className="flex items-center gap-2">
								<span className="text-2xl font-bold">{totalWeight} pts</span>
								{unavailableCount > 0 ? (
									<Badge variant="warning">
										<AlertTriangle aria-hidden="true" />
										{unavailableCount} incomplète(s)
									</Badge>
								) : null}
							</div>
						</CardContent>
					</Card>
				</section>

				{/* Action Toolbar */}
				<section className="flex flex-wrap items-center justify-between gap-3">
					<div>
						<h2 className="text-lg font-semibold tracking-tight">
							Portefeuille de cibles — {userEntity}
						</h2>
						<p className="text-muted-foreground text-sm">
							Triées par score décroissant. Cliquez sur une cible pour consulter
							les critères, l&apos;origine des valeurs et l&apos;historique.
						</p>
					</div>

					<div className="flex flex-wrap items-center gap-2">
						<Button
							onClick={() => setImportOpen(true)}
							size="sm"
							variant="outline"
						>
							<Upload aria-hidden="true" />
							Importer CSV
						</Button>
						<Button
							onClick={() => setSettingsOpen(true)}
							size="sm"
							variant="outline"
						>
							<SlidersHorizontal aria-hidden="true" />
							Paramètres de notation
						</Button>
						<Button
							disabled={recalculateAllMutation.isPending}
							onClick={() => recalculateAllMutation.mutate()}
							size="sm"
						>
							<RefreshCw aria-hidden="true" />
							{recalculateAllMutation.isPending
								? "Recalcul..."
								: "Recalculer tout"}
						</Button>
					</div>
				</section>

				{/* Targets Table */}
				<section
					aria-label="Tableau des cibles d'acquisition"
					className="flex flex-col gap-3"
				>
					{targetsQuery.isLoading ? (
						<Card>
							<CardContent className="text-muted-foreground py-12 text-center text-sm">
								Chargement des cibles de l&apos;entité {userEntity}...
							</CardContent>
						</Card>
					) : targetsQuery.isError ? (
						<div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
							{(targetsQuery.error as Error).message}
						</div>
					) : targets.length === 0 ? (
						<Card>
							<CardContent className="text-muted-foreground py-12 text-center text-sm">
								Aucune cible pour l&apos;entité {userEntity}. Importez un
								fichier CSV pour commencer.
							</CardContent>
						</Card>
					) : (
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead scope="col">SIREN</TableHead>
									<TableHead scope="col">Entreprise</TableHead>
									<TableHead scope="col">Score &amp; complétude</TableHead>
									<TableHead scope="col">État source</TableHead>
									<TableHead scope="col">Dernier calcul</TableHead>
									<TableHead className="text-end" scope="col">
										Détail
									</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{targets.map((target) => {
									const calc = target.latestCalculation;
									const roundedScore =
										calc?.score !== null && calc?.score !== undefined
											? Math.round(calc.score)
											: null;
									return (
										<TableRow
											className="cursor-pointer"
											key={target.id}
											onClick={() => setSelectedTargetId(target.id)}
										>
											<TableCell className="font-mono text-xs text-muted-foreground">
												{target.siren}
											</TableCell>
											<TableCell>
												<div className="font-semibold">{target.name}</div>
												<div className="text-muted-foreground text-xs">
													{[target.values.naf, target.values.region]
														.filter(Boolean)
														.join(" • ") || "Données partielles"}
												</div>
											</TableCell>
											<TableCell>
												<div className="flex flex-col gap-1.5">
													<span className="font-medium text-sm">
														{calc?.scoreSummary ?? "Non calculé"}
													</span>
													<div
														aria-hidden="true"
														className="h-1.5 w-44 overflow-hidden rounded-full bg-muted"
													>
														<div
															className="h-full rounded-full bg-primary transition-all"
															style={{
																width: `${roundedScore ?? 0}%`,
															}}
														/>
													</div>
												</div>
											</TableCell>
											<TableCell>
												{calc?.hasUnavailableCriteria ? (
													<Badge variant="warning">
														<AlertTriangle aria-hidden="true" />
														Source indisponible
													</Badge>
												) : calc && calc.completeness < 100 ? (
													<Badge variant="neutral">Données partielles</Badge>
												) : (
													<Badge variant="success">Complet</Badge>
												)}
											</TableCell>
											<TableCell className="text-muted-foreground text-xs whitespace-nowrap">
												{formatDateTime(calc?.calculatedAt)}
											</TableCell>
											<TableCell className="text-end">
												<Button
													aria-label={`Ouvrir le détail de ${target.name}`}
													onClick={(e) => {
														e.stopPropagation();
														setSelectedTargetId(target.id);
													}}
													size="sm"
													variant="ghost"
												>
													Voir
													<ChevronRight aria-hidden="true" />
												</Button>
											</TableCell>
										</TableRow>
									);
								})}
							</TableBody>
						</Table>
					)}
				</section>
			</main>

			<TargetDetailDrawer
				onOpenChange={(open) => {
					if (!open) {
						setSelectedTargetId(null);
					}
				}}
				open={Boolean(selectedTargetId)}
				targetId={selectedTargetId}
			/>

			<ScoringSettingsDialog
				onOpenChange={setSettingsOpen}
				open={settingsOpen}
			/>

			<CsvImportDialog
				entity={userEntity}
				onOpenChange={setImportOpen}
				open={importOpen}
			/>
		</div>
	);
}
