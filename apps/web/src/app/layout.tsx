import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppProviders } from "@/providers/app-providers";
import "./globals.css";

export const metadata: Metadata = {
	title: "Groupe Poncelet — Notation des cibles d'acquisition",
	description:
		"Outil interne de notation pondérée des PME candidates au rachat, avec isolation par entité et traçabilité complète.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
	return (
		<html lang="fr">
			<body className="min-h-screen font-sans">
				<AppProviders>{children}</AppProviders>
			</body>
		</html>
	);
}
