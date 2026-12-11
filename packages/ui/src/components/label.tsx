"use client";

import { Root as LabelPrimitive } from "@radix-ui/react-label";
import type * as React from "react";
import { cn } from "../lib/utils";

function Label({
	className,
	...props
}: React.ComponentProps<typeof LabelPrimitive>) {
	return (
		<LabelPrimitive
			className={cn(
				"flex items-center gap-2 text-sm leading-none font-medium select-none peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
				className,
			)}
			data-slot="label"
			{...props}
		/>
	);
}

export { Label };
