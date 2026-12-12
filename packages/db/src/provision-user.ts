import { type EntityName, isEntityName } from "@workspace/domain";
import { hashPassword } from "better-auth/crypto";
import { createDbConnection, getDatabaseUrl } from "./index";
import { account, user } from "./schema";

class ProvisioningError extends Error {}

export async function provisionUser(
	databaseUrl: string,
	input: {
		email: string;
		name: string;
		entity: EntityName;
		password: string;
		canManageScoring?: boolean;
	},
): Promise<string> {
	const email = input.email.trim().toLowerCase();
	const name = input.name.trim();
	if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name) {
		throw new ProvisioningError("A valid email and name are required.");
	}
	if (input.password.length < 12 || input.password.length > 128) {
		throw new ProvisioningError(
			"The password must contain 12 to 128 characters.",
		);
	}

	const password = await hashPassword(input.password);
	const { db, close } = createDbConnection(databaseUrl);
	try {
		return await db.transaction(async (tx) => {
			const id = crypto.randomUUID();
			const [created] = await tx
				.insert(user)
				.values({
					id,
					name,
					email,
					emailVerified: true,
					entity: input.entity,
					canManageScoring: input.canManageScoring ?? false,
				})
				.onConflictDoNothing({ target: user.email })
				.returning({ id: user.id });

			if (!created) {
				throw new ProvisioningError(
					"An account with this email already exists.",
				);
			}
			await tx.insert(account).values({
				id: crypto.randomUUID(),
				accountId: id,
				providerId: "credential",
				userId: id,
				password,
			});
			return created.id;
		});
	} finally {
		await close();
	}
}

async function main(): Promise<void> {
	const [email, name, entity, flag, ...extra] = process.argv.slice(2);
	if (
		!email ||
		!name ||
		!entity ||
		!isEntityName(entity) ||
		(flag !== undefined && flag !== "--manage-scoring") ||
		extra.length > 0
	) {
		throw new ProvisioningError(
			"Usage: db:create-user <email> <name> <Horus|Strong> [--manage-scoring]. Read the password from stdin.",
		);
	}
	const password = (await Bun.stdin.text()).replace(/\r?\n$/, "");
	await provisionUser(getDatabaseUrl(), {
		email,
		name,
		entity,
		password,
		canManageScoring: flag === "--manage-scoring",
	});
	console.log("User created.");
}

if (import.meta.main) {
	main().catch((error: unknown) => {
		console.error(
			error instanceof ProvisioningError
				? error.message
				: "Could not provision the user. Verify the database connection and migrations.",
		);
		process.exitCode = 1;
	});
}
