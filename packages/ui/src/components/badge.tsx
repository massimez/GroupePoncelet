import { Slot as SlotPrimitive } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "../lib/utils";

export interface BadgeProps
	extends React.ComponentProps<"span">,
		VariantProps<typeof badgeVariants> {
	asChild?: boolean;
}

const badgeVariants = cva(
	"inline-flex items-center justify-center rounded-md border border-transparent font-medium whitespace-nowrap [&_svg]:shrink-0",
	{
		variants: {
			variant: {
				primary: "bg-primary text-primary-foreground",
				secondary: "bg-secondary text-secondary-foreground",
				success: "border-emerald-200 bg-emerald-50 text-emerald-800",
				warning: "border-amber-200 bg-amber-50 text-amber-800",
				info: "border-blue-200 bg-blue-50 text-blue-800",
				outline: "border-border text-foreground bg-transparent",
				destructive: "border-red-200 bg-red-50 text-red-800",
				neutral: "border-slate-200 bg-slate-100 text-slate-700",
			},
			size: {
				lg: "h-7 gap-1.5 px-2.5 text-xs [&_svg]:size-3.5",
				md: "h-6 gap-1.5 px-2 text-xs [&_svg]:size-3.5",
				sm: "h-5 gap-1 px-1.5 text-[0.6875rem] [&_svg]:size-3",
			},
		},
		defaultVariants: {
			variant: "primary",
			size: "md",
		},
	},
);

function Badge({
	className,
	variant,
	size,
	asChild = false,
	...props
}: BadgeProps) {
	const Comp = asChild ? SlotPrimitive : "span";

	return (
		<Comp
			className={cn(badgeVariants({ variant, size }), className)}
			data-slot="badge"
			{...props}
		/>
	);
}

export { Badge, badgeVariants };
