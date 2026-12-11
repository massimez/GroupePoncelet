import type { EntityName } from "@workspace/domain";
import type { Request } from "express";

export interface AuthenticatedUser {
	id: string;
	email: string;
	name: string;
	entity: EntityName;
}

export interface AuthenticatedRequest extends Request {
	authUser?: AuthenticatedUser;
}
