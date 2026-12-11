import "reflect-metadata";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import express, {
	type NextFunction,
	type Request,
	type Response,
} from "express";
import { AppModule } from "./app.module";
import { AuthService } from "./core/auth/auth.service";

function parseCorsOrigins(): string[] {
	const defaults = ["http://localhost:3000", "http://localhost:3001"];
	const configured = (process.env.CORS_ORIGINS ?? "")
		.split(",")
		.map((origin) => origin.trim())
		.filter((origin) => origin.length > 0);
	return Array.from(new Set([...defaults, ...configured]));
}

export async function createConfiguredApp(): Promise<NestExpressApplication> {
	const app = await NestFactory.create<NestExpressApplication>(AppModule, {
		bodyParser: false,
	});

	app.enableCors({
		origin: parseCorsOrigins(),
		credentials: true,
	});

	const authService = app.get(AuthService);
	const expressApp = app.getHttpAdapter().getInstance();

	// Mount Better Auth BEFORE Express JSON body parsing so Better Auth handles raw bodies cleanly
	expressApp.all(
		"/api/auth/*splat",
		(req: Request, res: Response, next: NextFunction) => {
			Promise.resolve(authService.nodeHandler(req, res)).catch(next);
		},
	);

	expressApp.use(express.json({ limit: "2mb" }));
	expressApp.use(express.urlencoded({ extended: true, limit: "2mb" }));

	app.setGlobalPrefix("api");
	app.useGlobalPipes(
		new ValidationPipe({
			whitelist: true,
			forbidNonWhitelisted: true,
			transform: true,
		}),
	);

	const swaggerConfig = new DocumentBuilder()
		.setTitle("Groupe Poncelet — API Notation de Cibles d'Acquisition")
		.setDescription(
			"API REST de notation pondérée de cibles PME, historique reproductible et enrichissement résilient depuis le registre d'entreprises.",
		)
		.setVersion("1.0.0")
		.addBearerAuth()
		.addCookieAuth("better-auth.session_token")
		.build();

	const document = SwaggerModule.createDocument(app, swaggerConfig);
	SwaggerModule.setup("api/docs", app, document);

	return app;
}
