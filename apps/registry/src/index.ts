import {
	createServer,
	type IncomingMessage,
	type ServerResponse,
} from "node:http";

interface RegistryCompanyRecord {
	effectif: number;
	resultat_net: number;
}

const KNOWN_COMPANIES: Record<string, RegistryCompanyRecord> = {
	"111111111": { effectif: 12, resultat_net: 85_000 },
	"222222222": { effectif: 14, resultat_net: 42_000 },
	"333333333": { effectif: 45, resultat_net: -20_000 },
	"444444444": { effectif: 18, resultat_net: 65_000 },
	"555555555": { effectif: 22, resultat_net: -15_000 },
};

const SIREN_REGEX = /^\d{9}$/;

function parseFailureRate(): number {
	const raw = Number(process.env.FAILURE_RATE ?? "0");
	if (!Number.isFinite(raw) || raw < 0 || raw > 1) {
		return 0;
	}
	return raw;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
	res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
	res.end(JSON.stringify(body));
}

function buildFallbackRecord(siren: string): RegistryCompanyRecord {
	const seed = Number.parseInt(siren.slice(-4), 10);
	const effectif = 6 + (seed % 25);
	const resultat_net =
		seed % 3 === 0 ? -(10_000 + (seed % 40_000)) : 25_000 + (seed % 90_000);
	return { effectif, resultat_net };
}

export function createRegistryServer() {
	const failureRate = parseFailureRate();

	return createServer((req: IncomingMessage, res: ServerResponse) => {
		const url = new URL(req.url ?? "/", "http://localhost");

		if (req.method === "GET" && url.pathname === "/health") {
			sendJson(res, 200, { status: "ok", failureRate });
			return;
		}

		const match = /^\/registre\/([^/]+)$/.exec(url.pathname);
		if (req.method !== "GET" || !match) {
			sendJson(res, 404, { error: "Route introuvable" });
			return;
		}

		const simulateFailQuery = url.searchParams.get("fail") === "true";
		const simulateFailHeader =
			req.headers["x-simulate-failure"]?.toString().toLowerCase() === "true";

		if (
			simulateFailQuery ||
			simulateFailHeader ||
			(failureRate > 0 && Math.random() < failureRate)
		) {
			sendJson(res, 503, {
				error: "Registre d'entreprises temporairement indisponible",
				simulated: simulateFailQuery || simulateFailHeader,
			});
			return;
		}

		const siren = match[1] ?? "";
		if (!SIREN_REGEX.test(siren)) {
			sendJson(res, 400, { error: "SIREN invalide (9 chiffres requis)" });
			return;
		}

		const record = KNOWN_COMPANIES[siren] ?? buildFallbackRecord(siren);
		sendJson(res, 200, {
			siren,
			effectif: record.effectif,
			resultat_net: record.resultat_net,
			fetchedAt: new Date().toISOString(),
		});
	});
}

if (import.meta.main) {
	const port = Number(process.env.REGISTRY_PORT ?? process.env.PORT ?? "3002");
	const server = createRegistryServer();
	server.listen(port, "0.0.0.0", () => {
		console.log(`[registry] Mock registry listening on http://0.0.0.0:${port}`);
	});
}
