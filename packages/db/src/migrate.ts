import path from "node:path";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDbConnection, getDatabaseUrl } from "./index";

export async function runMigrations(
	databaseUrl = getDatabaseUrl(),
): Promise<void> {
	const { db, close } = createDbConnection(databaseUrl);
	const migrationsFolder = path.resolve(import.meta.dirname, "../migrations");

	try {
		await migrate(db, { migrationsFolder });
		console.log("[db] Migrations applied successfully.");
	} finally {
		await close();
	}
}

if (import.meta.main) {
	runMigrations().catch((error: unknown) => {
		console.error("[db] Migration failed:", error);
		process.exit(1);
	});
}
