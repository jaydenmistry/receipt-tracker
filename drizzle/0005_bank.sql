CREATE TABLE "bank_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text DEFAULT 'card' NOT NULL,
	"name" text NOT NULL,
	"last4s" text[] DEFAULT '{}'::text[] NOT NULL,
	"holder_id" text,
	"visibility" text DEFAULT 'household' NOT NULL,
	"added_by_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bank_charges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"import_id" uuid NOT NULL,
	"date" date NOT NULL,
	"bought" boolean DEFAULT false NOT NULL,
	"description" text NOT NULL,
	"key" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"kind" text NOT NULL,
	"ignored" boolean DEFAULT false NOT NULL,
	"fingerprint" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_charges_same" UNIQUE("account_id","fingerprint")
);
--> statement-breakpoint
CREATE TABLE "bank_ignores" (
	"account_id" uuid NOT NULL,
	"key" text NOT NULL,
	CONSTRAINT "bank_ignores_account_id_key_pk" PRIMARY KEY("account_id","key")
);
--> statement-breakpoint
CREATE TABLE "bank_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"uploaded_by_id" text,
	"from_date" date NOT NULL,
	"to_date" date NOT NULL,
	"added" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bank_wordings" (
	"key" text PRIMARY KEY NOT NULL,
	"merchant_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "charge_matches" (
	"charge_id" uuid NOT NULL,
	"receipt_id" uuid NOT NULL,
	"state" text NOT NULL,
	"part" boolean DEFAULT false NOT NULL,
	"tip_cents" integer,
	"by_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "charge_matches_charge_id_receipt_id_pk" PRIMARY KEY("charge_id","receipt_id")
);
--> statement-breakpoint
CREATE TABLE "csv_formats" (
	"layout" text PRIMARY KEY NOT NULL,
	"columns" jsonb NOT NULL,
	"negative" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_holder_id_user_id_fk" FOREIGN KEY ("holder_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_added_by_id_user_id_fk" FOREIGN KEY ("added_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_charges" ADD CONSTRAINT "bank_charges_account_id_bank_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."bank_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_charges" ADD CONSTRAINT "bank_charges_import_id_bank_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."bank_imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_ignores" ADD CONSTRAINT "bank_ignores_account_id_bank_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."bank_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_imports" ADD CONSTRAINT "bank_imports_account_id_bank_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."bank_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_imports" ADD CONSTRAINT "bank_imports_uploaded_by_id_user_id_fk" FOREIGN KEY ("uploaded_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_wordings" ADD CONSTRAINT "bank_wordings_merchant_id_merchants_id_fk" FOREIGN KEY ("merchant_id") REFERENCES "public"."merchants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "charge_matches" ADD CONSTRAINT "charge_matches_charge_id_bank_charges_id_fk" FOREIGN KEY ("charge_id") REFERENCES "public"."bank_charges"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "charge_matches" ADD CONSTRAINT "charge_matches_receipt_id_receipts_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "public"."receipts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "charge_matches" ADD CONSTRAINT "charge_matches_by_id_user_id_fk" FOREIGN KEY ("by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bank_charges_date_idx" ON "bank_charges" USING btree ("date");--> statement-breakpoint
CREATE INDEX "bank_charges_import_idx" ON "bank_charges" USING btree ("import_id");--> statement-breakpoint
CREATE INDEX "bank_imports_account_idx" ON "bank_imports" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "bank_wordings_merchant_idx" ON "bank_wordings" USING btree ("merchant_id");--> statement-breakpoint
CREATE INDEX "charge_matches_receipt_idx" ON "charge_matches" USING btree ("receipt_id");