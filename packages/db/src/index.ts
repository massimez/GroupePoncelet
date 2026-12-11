import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
export * from "./schema";

type Schema = typeof schema;
export type Database = ReturnType<typeof drizzle<Schema>>;

export function getDatabaseUrl(): string {
	const url = process.env.DATABASE_URL;
	if (url && url.trim().length > 0) {
		return url;
	}
	if (process.env.NODE_ENV === "production") {
		throw new Error(
			"DATABASE_URL environment variable is required in production",
		);
	}
	return "postgresql://postgres:postgres@localhost:5432/poncelet_scoring";
}

export function createDbConnection(databaseUrl = getDatabaseUrl()): {
	client: postgres.Sql;
	db: Database;
	close: () => Promise<void>;
} {
	const client = postgres(databaseUrl, {
		max: process.env.NODE_ENV === "production" ? 20 : 10,
		idle_timeout: 20,
		connect_timeout: 10,
		prepare: false,
	});
	const db = drizzle(client, { schema });

	return {
		client,
		db,
		close: async () => {
			await client.end({ timeout: 5 });
		},
	};
}

const globalForDb = globalThis as unknown as {
	_pgClient?: postgres.Sql;
	_drizzleDb?: Database;
};

export function getDb(): Database {
	if (!globalForDb._drizzleDb) {
		const { client, db } = createDbConnection();
		globalForDb._pgClient = client;
		globalForDb._drizzleDb = db;
	}
	return globalForDb._drizzleDb;
}

export async function closeDb(): Promise<void> {
	if (globalForDb._pgClient) {
		try {
			await globalForDb._pgClient.end({ timeout: 5 });
		} finally {
			globalForDb._pgClient = undefined;
			globalForDb._drizzleDb = undefined;
		}
	}
}
