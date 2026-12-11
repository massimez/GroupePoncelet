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
});
