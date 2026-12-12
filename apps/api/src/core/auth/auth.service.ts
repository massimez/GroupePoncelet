import { Inject, Injectable } from "@nestjs/common";
import type { Database } from "@workspace/db";
import { isEntityName } from "@workspace/domain";
import { toNodeHandler } from "better-auth/node";
import { DATABASE_TOKEN } from "../database/database.module";
import { type AuthInstance, createAuthInstance } from "./auth.instance";
import type { AuthenticatedUser } from "./auth.types";

@Injectable()
export class AuthService {
	readonly instance: AuthInstance;
	readonly nodeHandler: ReturnType<typeof toNodeHandler>;

	constructor(@Inject(DATABASE_TOKEN) db: Database) {
		this.instance = createAuthInstance(db);
		this.nodeHandler = toNodeHandler(this.instance);
	}

	async resolveUserFromHeaders(
		headers: Headers,
	): Promise<AuthenticatedUser | null> {
		const sessionData = await this.instance.api.getSession({ headers });
		if (!sessionData?.user) {
			return null;
		}

		const { entity, canManageScoring } = sessionData.user;
		if (typeof entity !== "string" || !isEntityName(entity)) {
			return null;
		}

		return {
			id: sessionData.user.id,
			email: sessionData.user.email,
			name: sessionData.user.name,
			entity,
			canManageScoring: canManageScoring === true,
		};
	}
}
