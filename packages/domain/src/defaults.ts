import type { ScoringCriterionRule } from "./types";

export const DEFAULT_SCORING_RULES: readonly ScoringCriterionRule[] = [
	{
		key: "chiffre_affaires",
		label: "Chiffre d'affaires",
		weight: 30,
		rule: {
			type: "range",
			min: 500_000,
			max: 2_000_000,
		},
	},
	{
		key: "effectif",
		label: "Effectif",
		weight: 20,
		rule: {
			type: "range",
			min: 5,
			max: 30,
		},
	},
	{
		key: "naf",
		label: "Code NAF",
		weight: 25,
		rule: {
			type: "prefix_list",
			prefixes: ["62", "63"],
		},
	},
	{
		key: "region",
		label: "Région",
		weight: 15,
		rule: {
			type: "equals",
			value: "Grand Est",
		},
	},
	{
		key: "resultat_net",
		label: "Résultat net",
		weight: 10,
		rule: {
			type: "gt",
			threshold: 0,
		},
	},
] as const;

export const SEED_CSV_CONTENT = [
	"siren,nom,entite,chiffre_affaires,effectif,naf,region,resultat_net",
	"111111111,Alpha Logiciels,Horus,1200000,12,6201Z,Grand Est,85000",
	"222222222,Beta Conseil,Strong,,8,7022Z,Grand Est,",
	"333333333,Gamma Data,Horus,3500000,45,6311Z,Île-de-France,-20000",
	"444444444,Delta Info,Horus,800000,,6202A,Grand Est,",
	"555555555,Epsilon Web,Strong,,,6312Z,Hauts-de-France,",
].join("\n");
