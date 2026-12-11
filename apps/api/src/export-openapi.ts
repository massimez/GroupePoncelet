import "reflect-metadata";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { createOpenApiDocument } from "./openapi.config";

async function exportOpenApi(): Promise<void> {
	if (!process.env.DATABASE_URL) {
		process.env.DATABASE_URL =
			"postgresql://postgres:postgres@localhost:5432/poncelet_scoring";
	}

	const app = await NestFactory.create(AppModule, {
		logger: false,
		bodyParser: false,
	});

	try {
		app.setGlobalPrefix("api");
		const document = createOpenApiDocument(app);
		const outputPath = resolve(import.meta.dirname, "../openapi.json");
		writeFileSync(outputPath, `${JSON.stringify(document, null, 2)}\n`, "utf8");
		console.log(`Exported OpenAPI schema to ${outputPath}`);
	} finally {
		await app.close();
	}
}

exportOpenApi().catch((error: unknown) => {
	console.error("Failed to export OpenAPI schema:", error);
	process.exit(1);
});
