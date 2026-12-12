import type { INestApplication } from "@nestjs/common";
import {
	DocumentBuilder,
	type OpenAPIObject,
	SwaggerModule,
} from "@nestjs/swagger";
import { RULE_CONFIG_EXTRA_MODELS } from "./common/dto/scoring-domain.dto";

export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
	const swaggerConfig = new DocumentBuilder()
		.setTitle("Groupe Poncelet — API Notation de Cibles d'Acquisition")
		.setDescription(
			"API REST de notation pondérée de cibles PME, historique reproductible et enrichissement résilient depuis le registre d'entreprises.",
		)
		.setVersion("1.0.0")
		.addBearerAuth()
		.addCookieAuth("better-auth.session_token")
		.build();

	const document = SwaggerModule.createDocument(app, swaggerConfig, {
		extraModels: RULE_CONFIG_EXTRA_MODELS,
	});

	const importBody = document.paths["/api/targets/import"]?.post?.requestBody;
	if (importBody && "content" in importBody) {
		importBody.content["multipart/form-data"] = {
			schema: {
				type: "object",
				properties: {
					file: { type: "string", format: "binary" },
					csv: { type: "string" },
				},
				anyOf: [{ required: ["file"] }, { required: ["csv"] }],
			},
		};
	}
	return document;
}
