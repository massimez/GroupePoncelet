import {
	createParamDecorator,
	type ExecutionContext,
	UnauthorizedException,
} from "@nestjs/common";
import type { AuthenticatedRequest, AuthenticatedUser } from "./auth.types";

export const CurrentUser = createParamDecorator(
	(_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
		const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
		if (!request.authUser) {
			throw new UnauthorizedException("Session utilisateur introuvable.");
		}
		return request.authUser;
	},
);
