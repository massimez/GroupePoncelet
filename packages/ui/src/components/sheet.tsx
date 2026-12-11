"use client";

import { Content } from "@radix-ui/react-dialog";
import { XIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "../lib/utils";
import { Button } from "./button";
import { DialogClose, DialogOverlay, DialogPortal } from "./dialog";

export {
	Dialog as Sheet,
	DialogDescription as SheetDescription,
	DialogHeader as SheetHeader,
	DialogTitle as SheetTitle,
	DialogTrigger as SheetTrigger,
} from "./dialog";

export function SheetContent({
	children,
	className,
	closeLabel = "Fermer le volet",
	...props
}: ComponentProps<typeof Content> & { closeLabel?: string }) {
	return (
		<DialogPortal>
			<DialogOverlay />
			<Content
				className={cn(
					"bg-background text-foreground fixed inset-y-0 inset-e-0 z-50 flex w-full max-w-2xl flex-col gap-5 overflow-y-auto overscroll-contain border-s p-5 shadow-2xl sm:p-6",
					"motion-safe:data-[state=open]:animate-in motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=open]:slide-in-from-right motion-safe:data-[state=closed]:slide-out-to-right",
					className,
				)}
				data-slot="sheet-content"
				{...props}
			>
				<DialogClose asChild>
					<Button
						aria-label={closeLabel}
						className="absolute inset-e-3 top-3 size-9"
						size="icon"
						type="button"
						variant="ghost"
					>
						<XIcon aria-hidden="true" />
					</Button>
				</DialogClose>
				{children}
			</Content>
		</DialogPortal>
	);
}
