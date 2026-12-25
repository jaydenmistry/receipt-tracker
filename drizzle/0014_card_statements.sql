CREATE TABLE "statement_payments" (
	"account_id" uuid NOT NULL,
	"closes" date NOT NULL,
	"cents" integer NOT NULL,
	"date" date NOT NULL,
	"charge_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "statement_payments_account_id_closes_pk" PRIMARY KEY("account_id","closes")
);
--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD COLUMN "closing_day" smallint;--> statement-breakpoint
ALTER TABLE "bank_charges" ADD COLUMN "posted" date;--> statement-breakpoint
ALTER TABLE "bank_charges" ADD COLUMN "kept_cents" integer;--> statement-breakpoint
ALTER TABLE "statement_payments" ADD CONSTRAINT "statement_payments_account_id_bank_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."bank_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "statement_payments" ADD CONSTRAINT "statement_payments_charge_id_bank_charges_id_fk" FOREIGN KEY ("charge_id") REFERENCES "public"."bank_charges"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_closing_day" CHECK ("bank_accounts"."closing_day" between 1 and 31);--> statement-breakpoint
-- Money out on a card is something bought, whatever the bank's category says. Only its bill being paid is a transfer.
UPDATE "bank_charges" c SET "kind" = 'purchase' FROM "bank_accounts" a WHERE a."id" = c."account_id" AND a."kind" = 'card' AND c."kind" = 'transfer' AND c."amount_cents" > 0;--> statement-breakpoint
-- Everything is fetched once more, to learn the day each charge posted.
UPDATE "bank_connections" SET "cursor" = NULL;
