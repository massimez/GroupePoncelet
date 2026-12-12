import {
	ENTITIES,
	isEntityName,
	isValidHeadcount,
	type ParsedCsvTarget,
	type TargetFieldValues,
} from "./types";

const REQUIRED_HEADERS = [
	"siren",
	"nom",
	"entite",
	"chiffre_affaires",
	"effectif",
	"naf",
	"region",
	"resultat_net",
] as const;

type CsvHeader = (typeof REQUIRED_HEADERS)[number];

const SIREN_REGEX = /^\d{9}$/;

export class CsvParseError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "CsvParseError";
	}
}

function splitCsvLine(line: string): string[] {
	const cells: string[] = [];
	let current = "";
	let inQuotes = false;

	for (let i = 0; i < line.length; i += 1) {
		const char = line[i];
		if (char === '"') {
			const nextChar = line[i + 1];
			if (inQuotes && nextChar === '"') {
				current += '"';
				i += 1;
			} else {
				inQuotes = !inQuotes;
			}
		} else if (char === "," && !inQuotes) {
			cells.push(current.trim());
			current = "";
		} else {
			current += char;
		}
	}

	if (inQuotes) {
		throw new CsvParseError("Guillemet non fermé dans le fichier CSV.");
	}

	cells.push(current.trim());
	return cells;
}

function parseOptionalNumber(
	raw: string,
	columnName: string,
	lineNumber: number,
): number | null {
	const trimmed = raw.trim();
	if (trimmed.length === 0) {
		return null;
	}
	const parsed = Number(trimmed);
	if (!Number.isFinite(parsed)) {
		throw new CsvParseError(
			`Ligne ${lineNumber} : valeur numérique invalide pour "${columnName}" ("${trimmed}").`,
		);
	}
	return parsed;
}

function parseOptionalText(raw: string): string | null {
	const trimmed = raw.trim();
	return trimmed.length > 0 ? trimmed : null;
}

export function parseTargetsCsv(csvText: string): ParsedCsvTarget[] {
	const cleaned = csvText.replace(/^\uFEFF/, "");
	const rawLines = cleaned
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line.length > 0);

	if (rawLines.length < 2) {
		throw new CsvParseError(
			"Le CSV doit contenir une ligne d'en-tête et au moins une cible.",
		);
	}

	const headerLine = rawLines[0];
	if (headerLine === undefined) {
		throw new CsvParseError("En-tête CSV manquant.");
	}

	const headers = splitCsvLine(headerLine).map((header) =>
		header.toLowerCase(),
	);
	const seenHeaders = new Set<string>();
	for (const header of headers) {
		if (seenHeaders.has(header)) {
			throw new CsvParseError(`Colonne CSV en doublon : "${header}".`);
		}
		seenHeaders.add(header);
	}

	const headerIndex = new Map<CsvHeader, number>();

	for (const required of REQUIRED_HEADERS) {
		const idx = headers.indexOf(required);
		if (idx === -1) {
			throw new CsvParseError(
				`Colonne CSV obligatoire manquante : ${required}`,
			);
		}
		headerIndex.set(required, idx);
	}

	const targets: ParsedCsvTarget[] = [];
	const seenSirens = new Set<string>();

	for (let i = 1; i < rawLines.length; i += 1) {
		const line = rawLines[i];
		if (line === undefined) {
			continue;
		}
		const lineNumber = i + 1;
		const cells = splitCsvLine(line);
		if (cells.length !== headers.length) {
			throw new CsvParseError(
				`Ligne ${lineNumber} : ${headers.length} colonnes attendues, ${cells.length} reçues.`,
			);
		}
		const cell = (name: CsvHeader): string => {
			const idx = headerIndex.get(name);
			return idx === undefined ? "" : (cells[idx] ?? "");
		};

		const siren = cell("siren");
		if (!SIREN_REGEX.test(siren)) {
			throw new CsvParseError(
				`Ligne ${lineNumber} : SIREN invalide ("${siren}"). 9 chiffres attendus.`,
			);
		}
		if (seenSirens.has(siren)) {
			throw new CsvParseError(
				`Ligne ${lineNumber} : SIREN en doublon dans le fichier CSV ("${siren}").`,
			);
		}
		seenSirens.add(siren);

		const name = cell("nom");
		if (name.length === 0) {
			throw new CsvParseError(`Ligne ${lineNumber} : nom de cible manquant.`);
		}

		const entityRaw = cell("entite");
		if (!isEntityName(entityRaw)) {
			throw new CsvParseError(
				`Ligne ${lineNumber} : entité invalide ("${entityRaw}"). Valeurs autorisées : ${ENTITIES.join(", ")}.`,
			);
		}

		const headcount = parseOptionalNumber(
			cell("effectif"),
			"effectif",
			lineNumber,
		);
		if (headcount !== null && !isValidHeadcount(headcount)) {
			throw new CsvParseError(
				`Ligne ${lineNumber} : l’effectif doit être un entier compris entre 0 et 2147483647.`,
			);
		}

		const values: TargetFieldValues = {
			chiffre_affaires: parseOptionalNumber(
				cell("chiffre_affaires"),
				"chiffre_affaires",
				lineNumber,
			),
			effectif: headcount,
			naf: parseOptionalText(cell("naf")),
			region: parseOptionalText(cell("region")),
			resultat_net: parseOptionalNumber(
				cell("resultat_net"),
				"resultat_net",
				lineNumber,
			),
		};

		targets.push({
			siren,
			name,
			entity: entityRaw,
			values,
		});
	}

	return targets;
}
