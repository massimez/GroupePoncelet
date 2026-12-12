"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { EntityName } from "@workspace/domain";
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
import { Upload } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { importTargetsCsv } from "@/lib/api";

interface CsvImportDialogProps {
	entity: EntityName;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

function buildSampleCsv(entity: EntityName): string {
	const siren = entity === "Horus" ? "666666666" : "777777777";
	return [
		"siren,nom,entite,chiffre_affaires,effectif,naf,region,resultat_net",
		`${siren},Zeta Cloud,${entity},1150000,,6201Z,Grand Est,`,
	].join("\n");
}

export function CsvImportDialog({
	entity,
	open,
	onOpenChange,
}: CsvImportDialogProps) {
	const queryClient = useQueryClient();
	const [selectedFile, setSelectedFile] = useState<File | null>(null);
	const [csvText, setCsvText] = useState("");
	const [errorMessage, setErrorMessage] = useState<string | null>(null);

	const importMutation = useMutation({
		mutationFn: async () => {
			if (selectedFile) {
				return importTargetsCsv(selectedFile);
			}
			return importTargetsCsv(csvText);
		},
		onSuccess: (result) => {
			queryClient.invalidateQueries({ queryKey: ["targets"] });
			queryClient.invalidateQueries({ queryKey: ["target-detail"] });
			toast.success(
				`${result.importedCount} cible(s) importée(s) et notée(s) avec succès.`,
			);
			setSelectedFile(null);
			setCsvText("");
			setErrorMessage(null);
			onOpenChange(false);
		},
		onError: (error: Error) => {
			setErrorMessage(error.message);
		},
	});

	const canSubmit = Boolean(selectedFile) || csvText.trim().length > 0;

	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Importer des cibles (CSV)</DialogTitle>
					<DialogDescription>
						Seules les cibles appartenant à votre entité (
						<strong>{entity}</strong>) sont autorisées par le contrôle serveur.
					</DialogDescription>
				</DialogHeader>

				<div className="flex flex-col gap-4">
					<div>
						<Label htmlFor="csv-file-input">Fichier .csv</Label>
						<Input
							accept=".csv,text/csv"
							className="mt-1.5"
							id="csv-file-input"
							onChange={(e) => {
								const file = e.target.files?.[0] ?? null;
								setSelectedFile(file);
								setErrorMessage(null);
							}}
							type="file"
						/>
					</div>

					<div>
						<div className="flex items-center justify-between">
							<Label htmlFor="csv-raw-input">Ou coller du CSV brut</Label>
							<button
								className="text-primary text-xs font-medium hover:underline"
								onClick={() => {
									setSelectedFile(null);
									setCsvText(buildSampleCsv(entity));
									setErrorMessage(null);
								}}
								type="button"
							>
								Insérer un exemple ({entity})
							</button>
						</div>
						<textarea
							className="border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/40 mt-1.5 min-h-32 w-full rounded-md border bg-background p-3 font-mono text-xs outline-none focus-visible:ring-[3px]"
							id="csv-raw-input"
							onChange={(e) => {
								setSelectedFile(null);
								setCsvText(e.target.value);
								setErrorMessage(null);
							}}
							placeholder="siren,nom,entite,chiffre_affaires,effectif,naf,region,resultat_net"
							value={csvText}
						/>
					</div>

					{errorMessage ? (
						<div
							className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
							role="alert"
						>
							{errorMessage}
						</div>
					) : null}
				</div>

				<DialogFooter>
					<Button onClick={() => onOpenChange(false)} variant="outline">
						Annuler
					</Button>
					<Button
						disabled={!canSubmit || importMutation.isPending}
						onClick={() => importMutation.mutate()}
					>
						<Upload aria-hidden="true" />
						{importMutation.isPending ? "Import en cours..." : "Importer"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
