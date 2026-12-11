import "reflect-metadata";
import { createConfiguredApp } from "./app.factory";

async function bootstrap(): Promise<void> {
	const app = await createConfiguredApp();
	app.enableShutdownHooks();
	const port = Number(process.env.API_PORT ?? process.env.PORT ?? "3001");
	await app.listen(port, "0.0.0.0");
	console.log(`[api] NestJS listening on http://0.0.0.0:${port}`);
	console.log(`[api] Swagger UI available at http://0.0.0.0:${port}/api/docs`);
}

bootstrap().catch((error: unknown) => {
	console.error("[api] Failed to start:", error);
	process.exit(1);
});
