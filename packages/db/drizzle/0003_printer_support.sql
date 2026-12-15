ALTER TABLE "Printer" ADD COLUMN "support" jsonb;--> statement-breakpoint
UPDATE "Printer" SET "support" = '[]'::jsonb;--> statement-breakpoint
ALTER TABLE "Printer" ALTER COLUMN "support" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "Printer" DROP COLUMN "supportText";
