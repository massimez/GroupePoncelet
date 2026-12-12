"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isEntityName } from "@workspace/domain";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Card, CardContent } from "@workspace/ui/components/card";
import { Input } from "@workspace/ui/components/input";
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
	ChevronLeft,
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
	fetchTargetPage,
	recalculateAllTargets,
	type TargetPageQuery,
} from "@/lib/api";
import { authClient, useSession } from "@/lib/auth-client";
import { formatDateTime } from "@/lib/format";

const TARGETS_PER_PAGE = 25;
const selectClassName =
	"border-input bg-background focus-visible:ring-ring h-9 rounded-md border px-2 focus-visible:ring-2 focus-visible:outline-hidden";

export default function DashboardPage() {
	const router = useRouter();
	const queryClient = useQueryClient();
	const { data: session, isPending: isSessionPending } = useSession();

	const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [importOpen, setImportOpen] = useState(false);
	const [searchInput, setSearchInput] = useState("");
	const [filters, setFilters] = useState<Required<TargetPageQuery>>({
		page: 1,
		limit: TARGETS_PER_PAGE,
		search: "",
		sortBy: "score",
		order: "desc",
	});

	useEffect(() => {
		if (!isSessionPending && !session?.user) {
			router.replace("/login");
		}
	}, [isSessionPending, router, session]);

	useEffect(() => {
		const search = searchInput.trim();
		const timer = window.setTimeout(() => {
			setFilters((current) =>
				current.search === search ? current : { ...current, search, page: 1 },
			);
		}, 250);
		return () => window.clearTimeout(timer);
	}, [searchInput]);

	const userEntityRaw = session?.user.entity;
	const userEntity =
		userEntityRaw && isEntityName(userEntityRaw) ? userEntityRaw : null;

	const targetsQuery = useQuery({
		queryKey: ["targets", session?.user.id, userEntity, filters],
		queryFn: ({ signal }) => fetchTargetPage(filters, signal),
		enabled: Boolean(session?.user && userEntity),
		placeholderData: (previous, query) =>
			query?.queryKey[1] === session?.user.id &&
			query?.queryKey[2] === userEntity
				? previous
				: undefined,
	});

	const criteriaQuery = useQuery({
		queryKey: ["scoring-criteria", userEntity],
		queryFn: fetchScoringCriteria,
		enabled: Boolean(session?.user),
	});

	const recalculateAllMutation = useMutation({
		mutationFn: recalculateAllTargets,
		onSuccess: (result) => {
			queryClient.invalidateQueries({ queryKey: ["targets"] });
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

	const pageData = targetsQuery.data;
	const targets = pageData?.targets ?? [];
	const total = pageData?.total ?? 0;
	const limit = pageData?.limit ?? TARGETS_PER_PAGE;
	const pageCount = Math.max(1, Math.ceil(total / limit));
	const page = pageData?.page ?? 1;
	const pageStart = (page - 1) * limit;
	const pageEnd = pageStart + targets.length;
	const setPage = (nextPage: number) =>
		setFilters((current) => ({ ...current, page: nextPage }));
	const averageScore =
		pageData?.averageScore == null ? null : Math.round(pageData.averageScore);
	const unavailableCount = pageData?.unavailableCount ?? 0;
	const totalWeight = (criteriaQuery.data ?? []).reduce(
		(sum, c) => sum + c.weight,
		0,
	);

	return (
		<div className="flex min-h-screen flex-col bg-muted/20">
			{/* Header */}
			<header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur-xs">
				<div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
					<div className="flex items-center gap-3">
						<div>
							<div className="flex items-center gap-2">
								<h1 className="text-base font-bold tracking-tight">
									Groupe Poncelet
								</h1>
							</div>
							<p className="text-muted-foreground text-xs">
								Notation des cibles d&apos;acquisition
							</p>
						</div>
					</div>

					<div className="flex flex-wrap items-center gap-2.5">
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

			<main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6">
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
							<span className="text-2xl font-bold">
								{pageData?.entityTotal ?? "—"}
							</span>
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
							Cliquez sur une cible pour consulter les critères, l&apos;origine
							des valeurs et l&apos;historique.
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
						{session.user.canManageScoring ? (
							<Button
								onClick={() => setSettingsOpen(true)}
								size="sm"
								variant="outline"
							>
								<SlidersHorizontal aria-hidden="true" />
								Paramètres de notation
							</Button>
						) : null}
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
					aria-busy={targetsQuery.isFetching}
					aria-label="Tableau des cibles d'acquisition"
					className="flex flex-col gap-3"
				>
					<div className="flex flex-wrap items-end gap-3">
						<label
							className="flex min-w-52 flex-1 flex-col gap-1 text-sm font-medium"
							htmlFor="target-name-search"
						>
							<span>Rechercher par nom</span>
							<Input
								id="target-name-search"
								maxLength={120}
								onChange={(event) => setSearchInput(event.currentTarget.value)}
								placeholder="Nom de l’entreprise"
								type="search"
								value={searchInput}
							/>
						</label>
						<label className="flex flex-col gap-1 text-sm font-medium">
							<span>Trier par</span>
							<select
								className={selectClassName}
								onChange={(event) => {
									const sortBy = event.currentTarget
										.value as typeof filters.sortBy;
									const order =
										sortBy === "name" || sortBy === "siren" ? "asc" : "desc";
									setFilters((current) => ({
										...current,
										sortBy,
										order,
										page: 1,
									}));
								}}
								value={filters.sortBy}
							>
								<option value="score">Score</option>
								<option value="completeness">Complétude</option>
								<option value="name">Entreprise</option>
								<option value="calculatedAt">Dernier calcul</option>
								<option value="siren">SIREN</option>
							</select>
						</label>
						<label className="flex flex-col gap-1 text-sm font-medium">
							<span>Ordre</span>
							<select
								className={selectClassName}
								onChange={(event) => {
									const order =
										event.currentTarget.value === "asc" ? "asc" : "desc";
									setFilters((current) => ({ ...current, order, page: 1 }));
								}}
								value={filters.order}
							>
								<option value="desc">Décroissant</option>
								<option value="asc">Croissant</option>
							</select>
						</label>
					</div>
					{targetsQuery.isLoading ? (
						<Card>
							<CardContent className="text-muted-foreground py-12 text-center text-sm">
								Chargement des cibles de l&apos;entité {userEntity}...
							</CardContent>
						</Card>
					) : targetsQuery.isError ? (
						<div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
							{targetsQuery.error.message}
						</div>
					) : targets.length === 0 ? (
						<Card>
							<CardContent className="text-muted-foreground py-12 text-center text-sm">
								{filters.search
									? "Aucune entreprise ne correspond à votre recherche."
									: `Aucune cible pour l’entité ${userEntity}. Importez un fichier CSV pour commencer.`}
							</CardContent>
						</Card>
					) : (
						<Table id="targets-table">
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
					{pageCount > 1 && !targetsQuery.isError ? (
						<nav
							aria-label="Pagination des cibles"
							className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background px-3 py-2"
						>
							<p aria-live="polite" className="text-muted-foreground text-sm">
								Cibles {pageStart + 1} à {pageEnd} sur {total}
							</p>
							<div className="flex flex-wrap items-center gap-2">
								<Button
									aria-controls="targets-table"
									aria-label="Page précédente"
									disabled={page === 1}
									onClick={() => setPage(page - 1)}
									size="sm"
									variant="outline"
								>
									<ChevronLeft aria-hidden="true" />
								</Button>
								<label className="flex items-center gap-2 text-sm">
									<span>Page</span>
									<select
										aria-controls="targets-table"
										className={selectClassName}
										onChange={(event) =>
											setPage(Number(event.currentTarget.value))
										}
										value={page}
									>
										{Array.from(
											{ length: pageCount },
											(_, index) => index + 1,
										).map((pageNumber) => (
											<option key={pageNumber} value={pageNumber}>
												{pageNumber}
											</option>
										))}
									</select>
									<span aria-hidden="true">/ {pageCount}</span>
								</label>
								<Button
									aria-controls="targets-table"
									aria-label="Page suivante"
									disabled={page === pageCount}
									onClick={() => setPage(page + 1)}
									size="sm"
									variant="outline"
								>
									<ChevronRight aria-hidden="true" />
								</Button>
							</div>
						</nav>
					) : null}
				</section>
			</main>

			<footer className="border-t bg-background">
				<div className="mx-auto flex max-w-6xl justify-end px-4 py-4 sm:px-6">
					<a
						className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs font-medium transition-colors"
						href="/api/docs"
						rel="noreferrer"
						target="_blank"
					>
						Swagger API
						<ExternalLink aria-hidden="true" className="size-3.5" />
					</a>
				</div>
			</footer>

			<TargetDetailDrawer
				onOpenChange={(open) => {
					if (!open) {
						setSelectedTargetId(null);
					}
				}}
				open={Boolean(selectedTargetId)}
				targetId={selectedTargetId}
			/>

			{session.user.canManageScoring ? (
				<ScoringSettingsDialog
					entity={userEntity}
					key={userEntity}
					onOpenChange={setSettingsOpen}
					open={settingsOpen}
				/>
			) : null}

			<CsvImportDialog
				entity={userEntity}
				onOpenChange={setImportOpen}
				open={importOpen}
			/>
		</div>
	);
}
