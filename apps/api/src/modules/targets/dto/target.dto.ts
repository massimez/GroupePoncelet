import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsBoolean, IsOptional, IsString } from "class-validator";

export class ImportTargetsCsvDto {
	@ApiPropertyOptional({
		description:
			"Contenu CSV brut (alternatif à l'envoi d'un fichier multipart via le champ `file`)",
		example:
			"siren,nom,entite,chiffre_affaires,effectif,naf,region,resultat_net\n666666666,Zeta Cloud,Horus,950000,14,6201Z,Grand Est,30000",
	})
	@IsOptional()
	@IsString()
	csv?: string;
}

export class EnrichTargetDto {
	@ApiPropertyOptional({
		description:
			"Force une panne simulée du registre externe pour démontrer la résilience",
		default: false,
	})
	@IsOptional()
	@IsBoolean()
	simulateFailure?: boolean;
}
