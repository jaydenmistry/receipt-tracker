CREATE TABLE "send_back_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"send_back_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"page_no" integer DEFAULT 1 NOT NULL,
	"original_key" text NOT NULL,
	"display_key" text,
	"thumb_key" text,
	"mime" text NOT NULL,
	"bytes" integer NOT NULL,
	"width" integer,
	"height" integer,
	"sha256" text NOT NULL,
	"receipt_id" uuid,
	"added_by_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "send_backs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"store" text,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"return_number" text,
	"order_number" text,
	"tracking_number" text,
	"take_to" text,
	"send_by" date,
	"expected_cents" integer,
	"charge_id" uuid,
	"notes" text,
	"added_by_id" text,
	"visibility" text DEFAULT 'household' NOT NULL,
	"dropped_on" date,
	"dropped_by_id" text,
	"asks_which" boolean DEFAULT false NOT NULL,
	"outcome" text,
	"closed_on" date,
	"closed_by_id" text,
	"refunded_cents" integer,
	"refund_charge_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"refund_receipt_id" uuid,
	"not_refund_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"quiet_until" date,
	"contacted_on" date,
	"again_charge_id" uuid,
	"again_settled_at" timestamp with time zone,
	"reminders_sent" text[] DEFAULT '{}'::text[] NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "send_back_files" ADD CONSTRAINT "send_back_files_send_back_id_send_backs_id_fk" FOREIGN KEY ("send_back_id") REFERENCES "public"."send_backs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "send_back_files" ADD CONSTRAINT "send_back_files_added_by_id_user_id_fk" FOREIGN KEY ("added_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "send_backs" ADD CONSTRAINT "send_backs_charge_id_bank_charges_id_fk" FOREIGN KEY ("charge_id") REFERENCES "public"."bank_charges"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "send_backs" ADD CONSTRAINT "send_backs_added_by_id_user_id_fk" FOREIGN KEY ("added_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "send_backs" ADD CONSTRAINT "send_backs_dropped_by_id_user_id_fk" FOREIGN KEY ("dropped_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "send_backs" ADD CONSTRAINT "send_backs_closed_by_id_user_id_fk" FOREIGN KEY ("closed_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "send_backs" ADD CONSTRAINT "send_backs_refund_receipt_id_receipts_id_fk" FOREIGN KEY ("refund_receipt_id") REFERENCES "public"."receipts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "send_backs" ADD CONSTRAINT "send_backs_again_charge_id_bank_charges_id_fk" FOREIGN KEY ("again_charge_id") REFERENCES "public"."bank_charges"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "send_back_files_send_back_idx" ON "send_back_files" USING btree ("send_back_id");--> statement-breakpoint
CREATE INDEX "send_back_files_receipt_idx" ON "send_back_files" USING btree ("receipt_id");--> statement-breakpoint
CREATE INDEX "send_back_files_sha_idx" ON "send_back_files" USING btree ("sha256");--> statement-breakpoint
CREATE INDEX "send_backs_open_idx" ON "send_backs" USING btree ("send_by") WHERE "send_backs"."outcome" is null and "send_backs"."deleted_at" is null;