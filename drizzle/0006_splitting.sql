CREATE TABLE "contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"color" text DEFAULT '#64748b' NOT NULL,
	"household" boolean DEFAULT false NOT NULL,
	"added_by_id" text,
	"settle_group_id" uuid,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "line_item_shares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"line_item_id" uuid NOT NULL,
	"user_id" text,
	"contact_id" uuid,
	CONSTRAINT "line_item_shares_user" UNIQUE("line_item_id","user_id"),
	CONSTRAINT "line_item_shares_contact" UNIQUE("line_item_id","contact_id"),
	CONSTRAINT "line_item_shares_one" CHECK (num_nonnulls("line_item_shares"."user_id", "line_item_shares"."contact_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "receipt_shares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"receipt_id" uuid NOT NULL,
	"user_id" text,
	"contact_id" uuid,
	"position" integer NOT NULL,
	"cents" integer,
	CONSTRAINT "receipt_shares_user" UNIQUE("receipt_id","user_id"),
	CONSTRAINT "receipt_shares_contact" UNIQUE("receipt_id","contact_id"),
	CONSTRAINT "receipt_shares_one" CHECK (num_nonnulls("receipt_shares"."user_id", "receipt_shares"."contact_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "settle_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"from_user_id" text,
	"from_contact_id" uuid,
	"to_user_id" text,
	"to_contact_id" uuid,
	"cents" integer NOT NULL,
	"date" date NOT NULL,
	"method" text DEFAULT 'other' NOT NULL,
	"charge_id" uuid,
	"created_by_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "settlements_charge_id_unique" UNIQUE("charge_id"),
	CONSTRAINT "settlements_from" CHECK (num_nonnulls("settlements"."from_user_id", "settlements"."from_contact_id") = 1),
	CONSTRAINT "settlements_to" CHECK (num_nonnulls("settlements"."to_user_id", "settlements"."to_contact_id") = 1),
	CONSTRAINT "settlements_cents" CHECK ("settlements"."cents" > 0)
);
--> statement-breakpoint
ALTER TABLE "bank_charges" ADD COLUMN "not_repayment" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "receipts" ADD COLUMN "paid_by_id" text;--> statement-breakpoint
ALTER TABLE "receipts" ADD COLUMN "split_mode" text;--> statement-breakpoint
ALTER TABLE "receipts" ADD COLUMN "split_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "settle_group_id" uuid;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_added_by_id_user_id_fk" FOREIGN KEY ("added_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_settle_group_id_settle_groups_id_fk" FOREIGN KEY ("settle_group_id") REFERENCES "public"."settle_groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "line_item_shares" ADD CONSTRAINT "line_item_shares_line_item_id_line_items_id_fk" FOREIGN KEY ("line_item_id") REFERENCES "public"."line_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "line_item_shares" ADD CONSTRAINT "line_item_shares_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "line_item_shares" ADD CONSTRAINT "line_item_shares_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipt_shares" ADD CONSTRAINT "receipt_shares_receipt_id_receipts_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "public"."receipts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipt_shares" ADD CONSTRAINT "receipt_shares_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipt_shares" ADD CONSTRAINT "receipt_shares_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_from_user_id_user_id_fk" FOREIGN KEY ("from_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_from_contact_id_contacts_id_fk" FOREIGN KEY ("from_contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_to_user_id_user_id_fk" FOREIGN KEY ("to_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_to_contact_id_contacts_id_fk" FOREIGN KEY ("to_contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_charge_id_bank_charges_id_fk" FOREIGN KEY ("charge_id") REFERENCES "public"."bank_charges"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_created_by_id_user_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "receipt_shares_user_idx" ON "receipt_shares" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "receipt_shares_contact_idx" ON "receipt_shares" USING btree ("contact_id");--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_paid_by_id_user_id_fk" FOREIGN KEY ("paid_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_settle_group_id_settle_groups_id_fk" FOREIGN KEY ("settle_group_id") REFERENCES "public"."settle_groups"("id") ON DELETE set null ON UPDATE no action;