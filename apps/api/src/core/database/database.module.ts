import {
	Global,
	Inject,
	Module,
	type OnApplicationShutdown,
} from "@nestjs/common";
import {
	createDbConnection,
	type Database,
	getDatabaseUrl,
} from "@workspace/db";

export const DATABASE_TOKEN = Symbol("DATABASE_TOKEN");
const DATABASE_CONNECTION_TOKEN = Symbol("DATABASE_CONNECTION_TOKEN");

interface DatabaseConnectionHolder {
	db: Database;
	close: () => Promise<void>;
}

@Global()
@Module({
	providers: [
		{
			provide: DATABASE_CONNECTION_TOKEN,
			useFactory: (): DatabaseConnectionHolder => {
				const { db, close } = createDbConnection(getDatabaseUrl());
				return { db, close };
			},
		},
		{
			provide: DATABASE_TOKEN,
			inject: [DATABASE_CONNECTION_TOKEN],
			useFactory: (holder: DatabaseConnectionHolder): Database => holder.db,
		},
	],
	exports: [DATABASE_TOKEN],
})
export class DatabaseModule implements OnApplicationShutdown {
	constructor(
		@Inject(DATABASE_CONNECTION_TOKEN)
		private readonly holder: DatabaseConnectionHolder,
	) {}

	async onApplicationShutdown(): Promise<void> {
		await this.holder.close();
	}
}
