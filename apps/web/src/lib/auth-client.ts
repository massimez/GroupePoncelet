"use client";

import { inferAdditionalFields } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

function resolveBaseUrl(): string {
	if (typeof window !== "undefined") {
		return window.location.origin;
	}
	return process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
}

export const authClient = createAuthClient({
	baseURL: resolveBaseUrl(),
	plugins: [
		inferAdditionalFields({
			user: {
				entity: {
					type: "string",
					required: true,
				},
				canManageScoring: {
					type: "boolean",
					required: false,
				},
			},
		}),
	],
});

export const { useSession } = authClient;
