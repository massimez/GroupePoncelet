import "reflect-metadata";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { createOpenApiDocument } from "./openapi.config";

export const OPENAPI_OUTPUT_PATH = resolve(
	import.meta.dirname,
	"../openapi.json",
);

export async function generateOpenApiJson(): Promise<string> {
	if (!process.env.DATABASE_URL) {
		process.env.DATABASE_URL =
			"postgresql://postgres:postgres@localhost:5432/poncelet_scoring";
	}
	if (!process.env.BETTER_AUTH_SECRET) {
		process.env.BETTER_AUTH_SECRET =
			"openapi-export-placeholder-secret-32chars";
	}

	const app = await NestFactory.create(AppModule, {
		logger: false,
		bodyParser: false,
	});

	try {
		app.setGlobalPrefix("api");
		const document = createOpenApiDocument(app);
		return `${JSON.stringify(document, null, 2)}\n`;
	} finally {
		await app.close();
	}
}

async function main(): Promise<void> {
	const checkOnly = process.argv.includes("--check");
	const generated = await generateOpenApiJson();

	if (checkOnly) {
		let current = "";
		try {
			current = readFileSync(OPENAPI_OUTPUT_PATH, "utf8");
		} catch {
			console.error(
				`Missing ${OPENAPI_OUTPUT_PATH}. Run \`bun run api:generate\`.`,
			);
			process.exit(1);
		}
		if (current !== generated) {
			console.error(
				"OpenAPI schema is out of date. Run `bun run api:generate` to update apps/api/openapi.json and apps/web/src/lib/api.generated.ts.",
			);
			process.exit(1);
		}
		console.log("OpenAPI schema is up to date.");
		return;
	}

	writeFileSync(OPENAPI_OUTPUT_PATH, generated, "utf8");
	console.log(`Exported OpenAPI schema to ${OPENAPI_OUTPUT_PATH}`);
}

if (import.meta.main) {
	main().catch((error: unknown) => {
		console.error("Failed to export OpenAPI schema:", error);
		process.exit(1);
	});
}
