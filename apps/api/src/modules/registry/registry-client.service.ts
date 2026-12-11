import { Injectable } from "@nestjs/common";

export interface RegistryRecord {
	siren: string;
	effectif: number;
	resultat_net: number;
	fetchedAt: string;
}

export type RegistryFetchResult =
	| { ok: true; data: RegistryRecord }
	| { ok: false; reason: string };

@Injectable()
export class RegistryClientService {
	private getBaseUrl(): string {
		return (process.env.REGISTRY_URL ?? "http://localhost:3002").replace(
			/\/+$/,
			"",
		);
	}

	private getTimeoutMs(): number {
		const raw = Number(process.env.REGISTRY_TIMEOUT_MS ?? "2500");
		return Number.isFinite(raw) && raw > 0 ? raw : 2500;
	}

	async fetchCompany(
		siren: string,
		options: { simulateFailure?: boolean } = {},
	): Promise<RegistryFetchResult> {
		const url = new URL(`${this.getBaseUrl()}/registre/${siren}`);
		const headers: Record<string, string> = {
			Accept: "application/json",
		};

		if (options.simulateFailure) {
			url.searchParams.set("fail", "true");
			headers["x-simulate-failure"] = "true";
		}

		try {
			const response = await fetch(url, {
				method: "GET",
				headers,
				signal: AbortSignal.timeout(this.getTimeoutMs()),
			});

			if (!response.ok) {
				return {
					ok: false,
					reason: `Le registre a répondu avec le statut HTTP ${response.status}`,
				};
			}

			const payload = (await response.json()) as Partial<RegistryRecord>;
			if (
				typeof payload.effectif !== "number" ||
				!Number.isFinite(payload.effectif) ||
				typeof payload.resultat_net !== "number" ||
				!Number.isFinite(payload.resultat_net)
			) {
				return {
					ok: false,
					reason: "Réponse invalide du registre externe",
				};
			}

			return {
				ok: true,
				data: {
					siren: typeof payload.siren === "string" ? payload.siren : siren,
					effectif: Math.trunc(payload.effectif),
					resultat_net: payload.resultat_net,
					fetchedAt:
						typeof payload.fetchedAt === "string"
							? payload.fetchedAt
							: new Date().toISOString(),
				},
			};
		} catch (error: unknown) {
			const reason =
				error instanceof Error
					? error.message
					: "Erreur réseau lors de l'appel au registre externe";
			return { ok: false, reason };
		}
	}
}
