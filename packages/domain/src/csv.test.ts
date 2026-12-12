import { describe, expect, test } from "bun:test";
import { CsvParseError, parseTargetsCsv } from "./csv";
import { SEED_CSV_CONTENT } from "./defaults";

describe("parseTargetsCsv", () => {
	test("parses the 5 seeded companies from the specification", () => {
		const targets = parseTargetsCsv(SEED_CSV_CONTENT);
		expect(targets).toHaveLength(5);
		expect(targets[0]).toEqual({
			siren: "111111111",
			name: "Alpha Logiciels",
			entity: "Horus",
			values: {
				chiffre_affaires: 1_200_000,
				effectif: 12,
				naf: "6201Z",
				region: "Grand Est",
				resultat_net: 85_000,
			},
		});
		expect(targets[4]?.values.chiffre_affaires).toBeNull();
		expect(targets[4]?.values.effectif).toBeNull();
		expect(targets[4]?.values.resultat_net).toBeNull();
	});

	test("trims whitespace around headers and values and strips UTF-8 BOM", () => {
		const messyCsv =
			"\uFEFF siren , nom , entite , chiffre_affaires , effectif , naf , region , resultat_net \r\n" +
			" 666666666 ,  Zeta Cloud  , Horus , 950000 , 10 , 6201Z , Grand Est , 15000 \r\n\r\n";

		const targets = parseTargetsCsv(messyCsv);
		expect(targets).toHaveLength(1);
		expect(targets[0]).toEqual({
			siren: "666666666",
			name: "Zeta Cloud",
			entity: "Horus",
			values: {
				chiffre_affaires: 950_000,
				effectif: 10,
				naf: "6201Z",
				region: "Grand Est",
				resultat_net: 15_000,
			},
		});
	});

	test("throws CsvParseError on invalid entity or non-numeric fields", () => {
		const badEntityCsv =
			"siren,nom,entite,chiffre_affaires,effectif,naf,region,resultat_net\n" +
			"777777777,Unknown Co,OtherEntity,1000000,10,6201Z,Grand Est,1000";

		expect(() => parseTargetsCsv(badEntityCsv)).toThrow(CsvParseError);

		const badNumberCsv =
			"siren,nom,entite,chiffre_affaires,effectif,naf,region,resultat_net\n" +
			"777777777,Bad Number,Horus,abc,10,6201Z,Grand Est,1000";

		expect(() => parseTargetsCsv(badNumberCsv)).toThrow(CsvParseError);
	});

	test("throws CsvParseError on duplicate SIREN within the same CSV", () => {
		const duplicateSirenCsv =
			"siren,nom,entite,chiffre_affaires,effectif,naf,region,resultat_net\n" +
			"888888888,First Co,Horus,1000000,10,6201Z,Grand Est,1000\n" +
			"888888888,Second Co,Horus,1200000,15,6201Z,Grand Est,2000";

		expect(() => parseTargetsCsv(duplicateSirenCsv)).toThrow(CsvParseError);
	});
	test("rejects a headcount outside the PostgreSQL integer range", () => {
		const csv =
			"siren,nom,entite,chiffre_affaires,effectif,naf,region,resultat_net\n999999999,Limite SAS,Horus,1,2147483648,62,Grand Est,1";
		expect(() => parseTargetsCsv(csv)).toThrow(CsvParseError);
	});

	test("rejects duplicate headers and rows with omitted or extra columns", () => {
		const header =
			"siren,nom,entite,chiffre_affaires,effectif,naf,region,resultat_net";
		expect(() =>
			parseTargetsCsv(
				`${header},Effectif\n123456789,Test,Horus,1000000,8,6201Z,Grand Est,50000,18`,
			),
		).toThrow(/Colonne CSV en doublon/);
		expect(() =>
			parseTargetsCsv(`${header}\n123456789,Test,Horus,1000000,12`),
		).toThrow(/8 colonnes attendues/);
		expect(() =>
			parseTargetsCsv(
				`${header}\n123456789,Test,Horus,1000000,12,6201Z,Grand Est,10,surplus`,
			),
		).toThrow(/8 colonnes attendues/);
	});
});
