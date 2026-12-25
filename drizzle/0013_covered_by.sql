ALTER TABLE "receipt_shares" ADD COLUMN "covered_by" text[];--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "covered_by" text;--> statement-breakpoint
ALTER TABLE "receipt_shares" ADD CONSTRAINT "receipt_shares_covered" CHECK (cardinality("receipt_shares"."covered_by") > 0);