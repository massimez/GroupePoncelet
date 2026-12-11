import {
	type CanActivate,
	type ExecutionContext,
	Inject,
	Injectable,
	UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { AuthService } from "./auth.service";
import type { AuthenticatedRequest } from "./auth.types";
import { IS_PUBLIC_KEY } from "./public.decorator";

function toWebHeaders(nodeHeaders: AuthenticatedRequest["headers"]): Headers {
	const headers = new Headers();
	for (const [key, value] of Object.entries(nodeHeaders)) {
		if (Array.isArray(value)) {
			for (const entry of value) {
				headers.append(key, entry);
			}
		} else if (typeof value === "string") {
			headers.set(key, value);
		}
	}
	return headers;
}

@Injectable()
export class AuthGuard implements CanActivate {
	constructor(
		@Inject(Reflector) private readonly reflector: Reflector,
		@Inject(AuthService) private readonly authService: AuthService,
	) {}

	async canActivate(context: ExecutionContext): Promise<boolean> {
		const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
			context.getHandler(),
			context.getClass(),
		]);
		if (isPublic) {
			return true;
		}

		const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
		const user = await this.authService.resolveUserFromHeaders(
			toWebHeaders(request.headers),
		);

		if (!user) {
			throw new UnauthorizedException(
				"Authentification requise pour accéder à cette ressource.",
			);
		}

		request.authUser = user;
		return true;
	}
}
