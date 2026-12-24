ALTER TABLE "line_items" ADD COLUMN "returned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "line_items" ADD COLUMN "return_of_line_id" uuid;--> statement-breakpoint
ALTER TABLE "photo_splits" ADD COLUMN "details" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "photo_splits" ADD COLUMN "long_side" integer;--> statement-breakpoint
ALTER TABLE "receipts" ADD COLUMN "return_of_id" uuid;--> statement-breakpoint
ALTER TABLE "receipts" ADD COLUMN "return_settled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "line_items" ADD CONSTRAINT "line_items_return_of_line_id_line_items_id_fk" FOREIGN KEY ("return_of_line_id") REFERENCES "public"."line_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_return_of_id_receipts_id_fk" FOREIGN KEY ("return_of_id") REFERENCES "public"."receipts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "line_items_return_idx" ON "line_items" USING btree ("return_of_line_id");--> statement-breakpoint
CREATE INDEX "receipts_return_idx" ON "receipts" USING btree ("return_of_id");