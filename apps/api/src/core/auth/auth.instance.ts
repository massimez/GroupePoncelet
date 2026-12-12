import type { Database } from "@workspace/db";
import * as schema from "@workspace/db/schema";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { bearer } from "better-auth/plugins";

function parseTrustedOrigins(): string[] {
	const defaults = [
		"http://localhost:3000",
		"http://localhost:3001",
		"http://127.0.0.1:3000",
		"http://127.0.0.1:3001",
	];
	const configured = (process.env.CORS_ORIGINS ?? "")
		.split(",")
		.map((origin) => origin.trim())
		.filter((origin) => origin.length > 0);
	const appUrl = process.env.BETTER_AUTH_URL?.trim();
	return Array.from(
		new Set([...defaults, ...configured, ...(appUrl ? [appUrl] : [])]),
	);
}

function resolveAuthSecret(): string {
	const developmentSecret = "poncelet-dev-secret-change-in-production-32chars";
	const secret = process.env.BETTER_AUTH_SECRET?.trim();
	if (
		process.env.NODE_ENV === "production" &&
		(!secret || secret.length < 32 || secret === developmentSecret)
	) {
		throw new Error(
			"BETTER_AUTH_SECRET must be a deployment secret of at least 32 characters in production",
		);
	}
	return secret || developmentSecret;
}

export function createAuthInstance(db: Database) {
	const secret = resolveAuthSecret();
	const baseURL = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";

	return betterAuth({
		baseURL,
		secret,
		trustedOrigins: parseTrustedOrigins(),
		database: drizzleAdapter(db, {
			provider: "pg",
			schema,
		}),
		emailAndPassword: {
			enabled: true,
			disableSignUp: true,
		},
		user: {
			additionalFields: {
				entity: {
					type: "string",
					required: true,
					input: false,
				},
				canManageScoring: {
					type: "boolean",
					required: false,
					defaultValue: false,
					input: false,
				},
			},
		},
		plugins: [bearer()],
	});
}

export type AuthInstance = ReturnType<typeof createAuthInstance>;
