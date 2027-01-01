ALTER TABLE "bank_accounts" ADD COLUMN "only_refunds" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "bank_connections" ADD COLUMN "for_refunds" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "bank_links" ADD COLUMN "for_refunds" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "send_backs" ADD COLUMN "maybe_charge_id" uuid;--> statement-breakpoint
ALTER TABLE "send_backs" ADD CONSTRAINT "send_backs_maybe_charge_id_bank_charges_id_fk" FOREIGN KEY ("maybe_charge_id") REFERENCES "public"."bank_charges"("id") ON DELETE set null ON UPDATE no action;