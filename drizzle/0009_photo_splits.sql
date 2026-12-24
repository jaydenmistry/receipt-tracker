CREATE TABLE "photo_splits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"status" text DEFAULT 'finding' NOT NULL,
	"original_key" text NOT NULL,
	"display_key" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"sha256" text NOT NULL,
	"found" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"problem" text,
	"options" jsonb NOT NULL,
	"from_receipt_id" uuid,
	"receipt_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"filed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "photo_splits" ADD CONSTRAINT "photo_splits_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo_splits" ADD CONSTRAINT "photo_splits_from_receipt_id_receipts_id_fk" FOREIGN KEY ("from_receipt_id") REFERENCES "public"."receipts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "photo_splits_user_idx" ON "photo_splits" USING btree ("user_id","status");