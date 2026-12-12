import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
	generateOpenApiJson,
	OPENAPI_OUTPUT_PATH,
} from "../src/export-openapi";

describe("OpenAPI contract freshness", () => {
	test("committed openapi.json matches live NestJS Swagger document", async () => {
		const committed = readFileSync(OPENAPI_OUTPUT_PATH, "utf8");
		const generated = await generateOpenApiJson();
		expect(committed).toBe(generated);
	});

	test("documents cookie authentication and multipart CSV files", () => {
		const document = JSON.parse(readFileSync(OPENAPI_OUTPUT_PATH, "utf8"));
		const targets = document.paths["/api/targets"].get;
		expect(targets.security).toContainEqual({ cookie: [] });
		expect(document.components.securitySchemes.cookie.in).toBe("cookie");
		const request = document.paths["/api/targets/import"].post.requestBody;
		expect(request.content["application/json"].schema.$ref).toContain(
			"ImportTargetsCsvDto",
		);
		expect(
			request.content["multipart/form-data"].schema.properties.file,
		).toEqual({
			type: "string",
			format: "binary",
		});
	});
});
