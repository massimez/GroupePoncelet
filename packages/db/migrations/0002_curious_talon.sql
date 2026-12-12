CREATE TABLE "scoring_policy_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity" text NOT NULL,
	"criterion_key" text NOT NULL,
	"changed_by_user_id" text,
	"previous" jsonb NOT NULL,
	"next" jsonb NOT NULL,
	"changed_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "can_manage_scoring" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "user" SET "can_manage_scoring" = true
WHERE ("id", "email", "entity") IN (
	('user-horus-demo', 'horus@poncelet.demo', 'Horus'),
	('user-strong-demo', 'strong@poncelet.demo', 'Strong')
);
--> statement-breakpoint
ALTER TABLE "scoring_criteria" ADD COLUMN "entity" text DEFAULT 'Horus' NOT NULL;
--> statement-breakpoint
ALTER TABLE "scoring_criteria" DROP CONSTRAINT "scoring_criteria_pkey";
--> statement-breakpoint
ALTER TABLE "scoring_criteria" ADD CONSTRAINT "scoring_criteria_entity_key_pk" PRIMARY KEY ("entity", "key");
--> statement-breakpoint
INSERT INTO "scoring_criteria" ("entity", "key", "label", "weight", "rule_type", "rule_config", "updated_at")
SELECT 'Strong', "key", "label", "weight", "rule_type", "rule_config", "updated_at"
FROM "scoring_criteria" WHERE "entity" = 'Horus';
--> statement-breakpoint
ALTER TABLE "scoring_criteria" ALTER COLUMN "entity" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "scoring_policy_changes" ADD CONSTRAINT "scoring_policy_changes_changed_by_user_id_user_id_fk" FOREIGN KEY ("changed_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
