"use client";

import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@workspace/ui/components/card";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Lock, LogIn } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";

const demoMode = process.env.NEXT_PUBLIC_DEMO_MODE === "true";

const DEMO_ACCOUNTS = [
	{
		entity: "Horus" as const,
		name: "Camille Laurent",
		email: "horus@poncelet.demo",
		password: "Poncelet2026!",
		summary: "3 cibles : Alpha Logiciels, Gamma Data, Delta Info",
	},
	{
		entity: "Strong" as const,
		name: "Thomas Moreau",
		email: "strong@poncelet.demo",
		password: "Poncelet2026!",
		summary: "2 cibles : Beta Conseil, Epsilon Web",
	},
] as const;

export default function LoginPage() {
	const router = useRouter();
	const [email, setEmail] = useState<string>(
		demoMode ? DEMO_ACCOUNTS[0].email : "",
	);
	const [password, setPassword] = useState<string>(
		demoMode ? DEMO_ACCOUNTS[0].password : "",
	);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	async function performSignIn(targetEmail: string, targetPassword: string) {
		setLoading(true);
		setError(null);
		try {
			const res = await authClient.signIn.email({
				email: targetEmail,
				password: targetPassword,
			});
			if (res.error) {
				setError(
					res.error.message ?? "Identifiants invalides. Veuillez réessayer.",
				);
				return;
			}
			toast.success("Connexion réussie.");
			router.push("/");
			router.refresh();
		} catch (err: unknown) {
			setError(
				err instanceof Error ? err.message : "Impossible de se connecter.",
			);
		} finally {
			setLoading(false);
		}
	}

	async function handleSubmit(event: FormEvent) {
		event.preventDefault();
		await performSignIn(email, password);
	}

	return (
		<main className="flex min-h-screen items-center justify-center bg-muted/30 px-4 py-12">
			<div className="flex w-full max-w-md flex-col gap-6">
				<div className="flex flex-col items-center gap-2 text-center">
					<h1 className="text-2xl font-bold tracking-tight">Groupe Poncelet</h1>
					<p className="text-muted-foreground text-sm">
						Notation des cibles d&apos;acquisition — Accès sécurisé par entité
					</p>
				</div>

				{demoMode ? (
					<Card>
						<CardHeader>
							<CardTitle>Connexion rapide (comptes de démonstration)</CardTitle>
							<CardDescription>
								Choisissez une entité pour tester l&apos;isolation serveur entre
								Horus et Strong.
							</CardDescription>
						</CardHeader>
						<CardContent className="flex flex-col gap-2.5">
							{DEMO_ACCOUNTS.map((account) => (
								<button
									className="hover:bg-accent flex w-full cursor-pointer items-center justify-between rounded-lg border p-3 text-start transition-colors disabled:opacity-60"
									disabled={loading}
									key={account.email}
									onClick={() => {
										setEmail(account.email);
										setPassword(account.password);
										void performSignIn(account.email, account.password);
									}}
									type="button"
								>
									<div>
										<div className="flex items-center gap-2">
											<span className="text-sm font-semibold">
												{account.name}
											</span>
											<Badge size="sm" variant="info">
												{account.entity}
											</Badge>
										</div>
										<p className="text-muted-foreground mt-0.5 text-xs">
											{account.summary}
										</p>
									</div>
									<LogIn
										aria-hidden="true"
										className="text-muted-foreground size-4 shrink-0"
									/>
								</button>
							))}
						</CardContent>
					</Card>
				) : null}

				<Card>
					<CardHeader>
						<CardTitle className="flex items-center gap-2 text-base">
							<Lock aria-hidden="true" className="size-4" />
							Connexion par e-mail
						</CardTitle>
					</CardHeader>
					<CardContent>
						<form className="flex flex-col gap-4" onSubmit={handleSubmit}>
							<div>
								<Label htmlFor="email">Adresse e-mail</Label>
								<Input
									autoComplete="email"
									className="mt-1.5"
									id="email"
									onChange={(e) => setEmail(e.target.value)}
									required
									type="email"
									value={email}
								/>
							</div>
							<div>
								<Label htmlFor="password">Mot de passe</Label>
								<Input
									autoComplete="current-password"
									className="mt-1.5"
									id="password"
									onChange={(e) => setPassword(e.target.value)}
									required
									type="password"
									value={password}
								/>
							</div>

							{error ? (
								<div
									className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
									role="alert"
								>
									{error}
								</div>
							) : null}

							<Button disabled={loading} type="submit">
								{loading ? "Connexion..." : "Se connecter"}
							</Button>
						</form>
					</CardContent>
				</Card>
			</div>
		</main>
	);
}
