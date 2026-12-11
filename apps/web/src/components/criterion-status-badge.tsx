"use client";

import type { CriterionStatus } from "@workspace/domain";
import { Badge } from "@workspace/ui/components/badge";
import { AlertTriangle, CheckCircle2, HelpCircle, XCircle } from "lucide-react";
import { STATUS_LABELS } from "@/lib/format";

export function CriterionStatusBadge({ status }: { status: CriterionStatus }) {
	switch (status) {
		case "match":
			return (
				<Badge variant="success">
					<CheckCircle2 aria-hidden="true" />
					{STATUS_LABELS.match}
				</Badge>
			);
		case "no_match":
			return (
				<Badge variant="destructive">
					<XCircle aria-hidden="true" />
					{STATUS_LABELS.no_match}
				</Badge>
			);
		case "unknown":
			return (
				<Badge variant="neutral">
					<HelpCircle aria-hidden="true" />
					{STATUS_LABELS.unknown}
				</Badge>
			);
		case "unavailable":
			return (
				<Badge variant="warning">
					<AlertTriangle aria-hidden="true" />
					{STATUS_LABELS.unavailable}
				</Badge>
			);
	}
}
