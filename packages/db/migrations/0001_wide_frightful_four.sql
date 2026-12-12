ALTER TABLE "targets" DROP CONSTRAINT "targets_siren_unique";--> statement-breakpoint
ALTER TABLE "targets" ADD CONSTRAINT "targets_entity_siren_unique" UNIQUE("entity","siren");