import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigserial,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { Outline, Quad } from "@/lib/photo/quad";
import type { SentItem } from "@/lib/send-backs/logic";

const ts = (name: string) => timestamp(name, { withTimezone: true });
const created = () => ts("created_at").notNull().defaultNow();
const updated = () =>
  ts("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// ─── Better Auth core tables (property names are Better Auth's field names) ───

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  /** admin | member | viewer (additional field, never client-writable). */
  role: text("role").notNull().default("member"),
  /** Accent colour used for this person in charts and avatars. */
  color: text("color").notNull().default("#0f766e"),
  /** Soft removal: a disabled user cannot sign in; their receipts stay. */
  disabled: boolean("disabled").notNull().default(false),
  /** light | dark | system (follow the device). Settings → Your account. */
  appearance: text("appearance").notNull().default("system"),
  /** People who pay together share one balance. */
  settleGroupId: uuid("settle_group_id").references(() => settleGroups.id, { onDelete: "set null" }),
  /** Who usually covers what they buy, like a student's parents: the key of a choice (lib/split/choices). Their receipts start out that way. */
  coveredBy: text("covered_by"),
  /** When they finished or skipped the short tour. Empty: show it. */
  tourSeenAt: ts("tour_seen_at"),
  createdAt: created(),
  updatedAt: updated(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: ts("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: created(),
    updatedAt: updated(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: ts("access_token_expires_at"),
    refreshTokenExpiresAt: ts("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: ts("expires_at").notNull(),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

export const passkey = pgTable(
  "passkey",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    credentialID: text("credential_id").notNull(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull(),
    transports: text("transports"),
    createdAt: ts("created_at"),
    aaguid: text("aaguid"),
  },
  (t) => [index("passkey_user_idx").on(t.userId), index("passkey_credential_idx").on(t.credentialID)],
);

// ─── Household ───────────────────────────────────────────────────────────────

/** People who pay together, like parents: one balance with everyone else. */
export const settleGroups = pgTable("settle_groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  createdAt: created(),
});

/** Someone without an account who things are bought for. */
export const contacts = pgTable("contacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  color: text("color").notNull().default("#64748b"),
  /** Their share counts as the household's spending. A friend's doesn't, and only whoever added a friend can pick them. */
  household: boolean("household").notNull().default(false),
  addedById: text("added_by_id").references((): AnyPgColumn => user.id, { onDelete: "set null" }),
  settleGroupId: uuid("settle_group_id").references(() => settleGroups.id, { onDelete: "set null" }),
  /** Removed, but still named on old receipts and payments. */
  archived: boolean("archived").notNull().default(false),
  createdAt: created(),
});

export const invites = pgTable("invites", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  role: text("role").notNull().default("member"),
  /** sha256 of the token in the invite link; the token itself is never stored. */
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: ts("expires_at").notNull(),
  createdById: text("created_by_id").references(() => user.id, { onDelete: "set null" }),
  acceptedAt: ts("accepted_at"),
  acceptedUserId: text("accepted_user_id").references(() => user.id, { onDelete: "set null" }),
  revokedAt: ts("revoked_at"),
  createdAt: created(),
});

/** One-time codes that sign a phone in (lib/phone-codes.ts). Kept afterwards as a log. */
export const phoneCodes = pgTable(
  "phone_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Keyed hash; the code itself is never stored. */
    codeHash: text("code_hash").notNull(),
    expiresAt: ts("expires_at").notNull(),
    createdById: text("created_by_id").references(() => user.id, { onDelete: "set null" }),
    /** Wrong codes typed by anyone while this one was live. */
    wrongTries: integer("wrong_tries").notNull().default(0),
    usedAt: ts("used_at"),
    /** "Chrome on Android" */
    usedOn: text("used_on"),
    cancelledAt: ts("cancelled_at"),
    /** replaced | guesses */
    cancelledFor: text("cancelled_for"),
    createdAt: created(),
  },
  (t) => [index("phone_codes_user_idx").on(t.userId), index("phone_codes_created_idx").on(t.createdAt)],
);

/** Wrong codes, by address, to slow down guessing. Dropped after a day. */
export const phoneCodeTries = pgTable(
  "phone_code_tries",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    address: text("address").notNull(),
    createdAt: created(),
  },
  (t) => [index("phone_code_tries_idx").on(t.address, t.createdAt)],
);

/** Lets someone's iPhone Shortcut add receipts for them, and nothing else (app/api/shortcut). One each. */
export const uploadKeys = pgTable("upload_keys", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  /** sha256 of the key in their link; the key itself is never stored. */
  keyHash: text("key_hash").notNull().unique(),
  lastUsedAt: ts("last_used_at"),
  createdAt: created(),
});

/** Extra addresses a person forwards e-receipts from (their own email is implicit). */
export const userAliases = pgTable("user_aliases", {
  email: text("email").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  createdAt: created(),
});

export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    icon: text("icon").notNull().default("tag"),
    color: text("color").notNull().default("#64748b"),
    parentId: uuid("parent_id"),
    /** Default tax treatment for things filed here (see lib/taxes.ts). */
    taxType: text("tax_type"),
    sortOrder: integer("sort_order").notNull().default(0),
    archived: boolean("archived").notNull().default(false),
    createdAt: created(),
  },
  (t) => [index("categories_parent_idx").on(t.parentId)],
);

export const merchants = pgTable("merchants", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** Lowercased, punctuation/store-number-stripped key used for matching. */
  key: text("key").notNull().unique(),
  defaultCategoryId: uuid("default_category_id").references(() => categories.id, { onDelete: "set null" }),
  createdAt: created(),
});

/** Other names that lead to a store: what it was called before a rename, or a store merged into it. */
export const merchantAliases = pgTable(
  "merchant_aliases",
  {
    key: text("key").primaryKey(),
    merchantId: uuid("merchant_id")
      .notNull()
      .references(() => merchants.id, { onDelete: "cascade" }),
    createdAt: created(),
  },
  (t) => [index("merchant_aliases_merchant_idx").on(t.merchantId)],
);

/** Something bought more than once, in one size: "Whole milk, 1 gal" and "Whole milk, 0.5 gal" are two products. */
export const products = pgTable("products", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  size: real("size"),
  /** A key of UNITS in lib/products/match.ts. */
  unit: text("unit"),
  createdAt: created(),
});

/** Readable names (normalized, size included) that mean a product, at any store. */
export const productNames = pgTable(
  "product_names",
  {
    key: text("key").primaryKey(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
  },
  (t) => [index("product_names_product_idx").on(t.productId)],
);

/** How one store prints a product. Beats the readable name, which can vary from read to read. */
export const productWordings = pgTable(
  "product_wordings",
  {
    merchantId: uuid("merchant_id")
      .notNull()
      .references(() => merchants.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.merchantId, t.key] }), index("product_wordings_product_idx").on(t.productId)],
);

// ─── Receipts ────────────────────────────────────────────────────────────────

export const receipts = pgTable(
  "receipts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** processing | needs_review | filed | failed */
    status: text("status").notNull().default("processing"),
    /** camera | upload | share | email | shortcut | manual */
    source: text("source").notNull().default("upload"),
    uploadedById: text("uploaded_by_id").references(() => user.id, { onDelete: "set null" }),
    /** Whose purchase this is (defaults to the uploader). */
    ownerId: text("owner_id").references(() => user.id, { onDelete: "set null" }),
    /** Who paid. Empty: whoever it's for, so nobody owes anything. */
    paidById: text("paid_by_id").references(() => user.id, { onDelete: "set null" }),
    /** even | amount | item, when it's for several people or someone without an account, or somebody else covers it (receipt_shares). */
    splitMode: text("split_mode"),
    /** When someone last said who it's for. */
    splitAt: ts("split_at"),
    /** household | private */
    visibility: text("visibility").notNull().default("household"),

    merchantId: uuid("merchant_id").references(() => merchants.id, { onDelete: "set null" }),
    merchantName: text("merchant_name"),
    merchantAddress: text("merchant_address"),
    purchaseDate: date("purchase_date"),
    purchaseTime: text("purchase_time"),
    subtotalCents: integer("subtotal_cents"),
    taxCents: integer("tax_cents"),
    tipCents: integer("tip_cents"),
    /** Shipping, delivery, service and card fees, when they come on top of the subtotal. */
    feesCents: integer("fees_cents"),
    discountCents: integer("discount_cents"),
    totalCents: integer("total_cents"),
    currency: text("currency").notNull().default("USD"),
    /** card | cash | gift_card | mobile | check | other */
    paymentMethod: text("payment_method"),
    cardBrand: text("card_brand"),
    cardLast4: text("card_last4"),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
    taxType: text("tax_type"),
    notes: text("notes"),
    returnBy: date("return_by"),
    returnPolicy: text("return_policy"),

    /** claude | ocr | manual */
    extractionSource: text("extraction_source"),
    aiProvider: text("ai_provider"),
    aiModel: text("ai_model"),
    aiConfidence: real("ai_confidence"),
    aiAttempts: integer("ai_attempts").notNull().default(0),
    extractedAt: ts("extracted_at"),
    reviewReasons: text("review_reasons").array().notNull().default(sql`'{}'::text[]`),
    rawExtraction: jsonb("raw_extraction"),
    ocrText: text("ocr_text"),
    lastError: text("last_error"),

    /** 64-bit dHash of page 1 as 16 hex chars, for near-duplicate detection. */
    phash: text("phash"),
    sha256: text("sha256"),
    duplicateOfId: uuid("duplicate_of_id"),
    /** For a return: the purchase it came from, when that's here (lib/returns). */
    returnOfId: uuid("return_of_id").references((): AnyPgColumn => receipts.id, { onDelete: "set null" }),
    /** For a return: when someone said what it came from, or that it isn't here. Only purchases added later are offered again. */
    returnSettledAt: ts("return_settled_at"),
    emailMessageId: text("email_message_id"),

    /** Merchant + items + notes, maintained by the app, indexed for full-text search. */
    searchText: text("search_text").notNull().default(""),

    reviewedById: text("reviewed_by_id").references(() => user.id, { onDelete: "set null" }),
    reviewedAt: ts("reviewed_at"),
    deletedAt: ts("deleted_at"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    index("receipts_status_idx").on(t.status),
    index("receipts_date_idx").on(t.purchaseDate),
    index("receipts_owner_idx").on(t.ownerId),
    index("receipts_category_idx").on(t.categoryId),
    index("receipts_merchant_idx").on(t.merchantId),
    index("receipts_sha_idx").on(t.sha256),
    index("receipts_return_idx").on(t.returnOfId),
    uniqueIndex("receipts_email_msg_idx").on(t.emailMessageId),
    index("receipts_search_idx").using("gin", sql`to_tsvector('english', ${t.searchText})`),
  ],
);

export const receiptFiles = pgTable(
  "receipt_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    receiptId: uuid("receipt_id")
      .notNull()
      .references(() => receipts.id, { onDelete: "cascade" }),
    /** page | pdf | email | replaced (a page that was photographed again) */
    kind: text("kind").notNull(),
    pageNo: integer("page_no").notNull().default(1),
    /** Paths relative to UPLOAD_DIR. Never taken from the client. */
    originalKey: text("original_key").notNull(),
    displayKey: text("display_key"),
    thumbKey: text("thumb_key"),
    mime: text("mime").notNull(),
    bytes: integer("bytes").notNull(),
    width: integer("width"),
    height: integer("height"),
    sha256: text("sha256").notNull(),
    createdAt: created(),
  },
  (t) => [index("receipt_files_receipt_idx").on(t.receiptId)],
);

/** One photo of several receipts, on its way to being cut up (lib/photo/splits.ts). */
export const photoSplits = pgTable(
  "photo_splits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** finding | ready | filing | done */
    status: text("status").notNull().default("finding"),
    originalKey: text("original_key").notNull(),
    displayKey: text("display_key").notNull(),
    /** Size of the photo as shown, the right way up. */
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    sha256: text("sha256").notNull(),
    /** What Claude found, in reading order. */
    found: jsonb("found").$type<Quad[]>().notNull().default([]),
    /** One for each of `found`: what may stop it being read, and the photo taken of just that one, if any. */
    details: jsonb("details").$type<Omit<Outline, "q">[]>().notNull().default([]),
    /** The long side of the photo as it was sent, in pixels: `width` and `height` are of a smaller copy. */
    longSide: integer("long_side"),
    /** Why nothing was found: off | limit | login | failed | skipped. The outlines can still be drawn by hand. */
    problem: text("problem"),
    /** What was chosen on the Add screen, for every receipt in the photo. */
    options: jsonb("options").$type<PhotoSplitOptions>().notNull(),
    /** The receipt this photo was first filed as, replaced by the ones cut out of it. */
    fromReceiptId: uuid("from_receipt_id").references(() => receipts.id, { onDelete: "set null" }),
    receiptIds: uuid("receipt_ids").array().notNull().default(sql`'{}'::uuid[]`),
    createdAt: created(),
    /** When filing last started. */
    filedAt: ts("filed_at"),
  },
  (t) => [index("photo_splits_user_idx").on(t.userId, t.status)],
);
export interface PhotoSplitOptions {
  source: "camera" | "upload" | "share";
  visibility: "household" | "private";
  note: string | null;
  /** lib/split: Bought. */
  bought?: { paidById: string | null; forWho: string[]; covered?: Record<string, string[]>; assumed?: boolean };
}

export const lineItems = pgTable(
  "line_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    receiptId: uuid("receipt_id")
      .notNull()
      .references(() => receipts.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    description: text("description").notNull(),
    /** A readable product name Claude expands from receipt shorthand. */
    normalizedName: text("normalized_name"),
    quantity: real("quantity").notNull().default(1),
    unitPriceCents: integer("unit_price_cents"),
    totalCents: integer("total_cents").notNull(),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
    taxType: text("tax_type"),
    isWarrantyCandidate: boolean("is_warranty_candidate").notNull().default(false),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    /** Given back for a refund, rather than a coupon or a discount. */
    returned: boolean("returned").notNull().default(false),
    /** The line of the purchase it gives back. */
    returnOfLineId: uuid("return_of_line_id").references((): AnyPgColumn => lineItems.id, { onDelete: "set null" }),
  },
  (t) => [index("line_items_receipt_idx").on(t.receiptId), index("line_items_category_idx").on(t.categoryId), index("line_items_product_idx").on(t.productId), index("line_items_return_idx").on(t.returnOfLineId)],
);

/** Who a receipt is for, when that isn't simply its owner. Amounts are worked out in lib/split/shares.ts. */
export const receiptShares = pgTable(
  "receipt_shares",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    receiptId: uuid("receipt_id")
      .notNull()
      .references(() => receipts.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => contacts.id),
    position: integer("position").notNull(),
    /** Only for amounts typed in. */
    cents: integer("cents"),
    /** Who pays for this part in the end, if that's someone else: "u:<user id>" or "c:<contact id>", evenly between them. */
    coveredBy: text("covered_by").array(),
  },
  (t) => [
    unique("receipt_shares_user").on(t.receiptId, t.userId),
    unique("receipt_shares_contact").on(t.receiptId, t.contactId),
    index("receipt_shares_user_idx").on(t.userId),
    index("receipt_shares_contact_idx").on(t.contactId),
    check("receipt_shares_one", sql`num_nonnulls(${t.userId}, ${t.contactId}) = 1`),
    check("receipt_shares_covered", sql`cardinality(${t.coveredBy}) > 0`),
  ],
);

/** Who one line is for, when a receipt is split by item. */
export const lineItemShares = pgTable(
  "line_item_shares",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    lineItemId: uuid("line_item_id")
      .notNull()
      .references(() => lineItems.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => contacts.id),
  },
  (t) => [
    unique("line_item_shares_user").on(t.lineItemId, t.userId),
    unique("line_item_shares_contact").on(t.lineItemId, t.contactId),
    check("line_item_shares_one", sql`num_nonnulls(${t.userId}, ${t.contactId}) = 1`),
  ],
);

export const warranties = pgTable(
  "warranties",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    receiptId: uuid("receipt_id")
      .notNull()
      .references(() => receipts.id, { onDelete: "cascade" }),
    lineItemId: uuid("line_item_id").references(() => lineItems.id, { onDelete: "set null" }),
    itemName: text("item_name").notNull(),
    purchaseDate: date("purchase_date"),
    returnBy: date("return_by"),
    warrantyUntil: date("warranty_until"),
    notes: text("notes"),
    /** active | dismissed | returned */
    status: text("status").notNull().default("active"),
    /** Set when the return window is settled (kept or returned) while the warranty stays tracked. */
    returnClosedAt: timestamp("return_closed_at", { withTimezone: true }),
    /** Reminder stages already sent, e.g. "return:7", "warranty:30". */
    remindersSent: text("reminders_sent").array().notNull().default(sql`'{}'::text[]`),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [index("warranties_receipt_idx").on(t.receiptId)],
);

export const categoryRules = pgTable(
  "category_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** merchant | item */
    matchType: text("match_type").notNull(),
    /** Lowercased merchant key, or a lowercased keyword contained in an item description. */
    pattern: text("pattern").notNull(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    taxType: text("tax_type"),
    hits: integer("hits").notNull().default(0),
    createdById: text("created_by_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: created(),
  },
  (t) => [unique("category_rules_match_unique").on(t.matchType, t.pattern)],
);

export const receiptEvents = pgTable(
  "receipt_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    receiptId: uuid("receipt_id")
      .notNull()
      .references(() => receipts.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    type: text("type").notNull(),
    data: jsonb("data"),
    createdAt: created(),
  },
  (t) => [index("receipt_events_receipt_idx").on(t.receiptId)],
);

// ─── Money ───────────────────────────────────────────────────────────────────

export const budgets = pgTable(
  "budgets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** null = the overall household budget. */
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "cascade" }),
    amountCents: integer("amount_cents").notNull(),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [unique("budgets_category_unique").on(t.categoryId).nullsNotDistinct()],
);

export const budgetAlerts = pgTable(
  "budget_alerts",
  {
    budgetId: uuid("budget_id")
      .notNull()
      .references(() => budgets.id, { onDelete: "cascade" }),
    month: text("month").notNull(),
    threshold: integer("threshold").notNull(),
    sentAt: created(),
  },
  (t) => [primaryKey({ columns: [t.budgetId, t.month, t.threshold] })],
);

export const recurringSeries = pgTable("recurring_series", {
  id: uuid("id").primaryKey().defaultRandom(),
  merchantId: uuid("merchant_id")
    .notNull()
    .unique()
    .references(() => merchants.id, { onDelete: "cascade" }),
  merchantName: text("merchant_name").notNull(),
  /** weekly | monthly | quarterly | yearly */
  cadence: text("cadence").notNull(),
  avgAmountCents: integer("avg_amount_cents").notNull(),
  lastAmountCents: integer("last_amount_cents").notNull(),
  lastDate: date("last_date").notNull(),
  nextExpected: date("next_expected"),
  occurrences: integer("occurrences").notNull(),
  /** Amounts within a few percent of each other: looks like a subscription. */
  isSubscription: boolean("is_subscription").notNull().default(false),
  categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
  dismissed: boolean("dismissed").notNull().default(false),
  updatedAt: updated(),
});

export const insights = pgTable("insights", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** YYYY-MM */
  month: text("month").notNull().unique(),
  markdown: text("markdown").notNull(),
  stats: jsonb("stats").notNull(),
  model: text("model"),
  createdAt: created(),
});

// ─── Bank charges ────────────────────────────────────────────────────────────

/** A card or checking account whose charges get uploaded. Named apart from Better Auth's `account`. */
/** A bank someone signed in to through Plaid (lib/plaid). Only theirs to see and change. */
export const bankConnections = pgTable(
  "bank_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull().unique(),
    /** Encrypted (lib/plaid/secret.ts). */
    token: text("token").notNull(),
    bank: text("bank").notNull(),
    /** setup (accounts not picked yet) | ok | login (the bank wants them to sign in again) */
    status: text("status").notNull().default("setup"),
    /** What the bank offered, until it's been set up. After that: cards it shares since, until they've said what to do with them. */
    offered: jsonb("offered").$type<OfferedAccount[]>().notNull().default([]),
    /** Accounts there that they don't want here. */
    leftOut: text("left_out").array().notNull().default(sql`'{}'::text[]`),
    /** Where the last sync got to. */
    cursor: text("cursor"),
    /** Plaid has fetched everything it was asked for. */
    complete: boolean("complete").notNull().default(false),
    syncedAt: ts("synced_at"),
    /** The last sync's problem, when it isn't about signing in. */
    problem: text("problem"),
    /** They connected it to have refunds noticed: what's picked, and what turns up there later, starts out as only that. */
    forRefunds: boolean("for_refunds").notNull().default(false),
    createdAt: created(),
  },
  (t) => [index("bank_connections_user_idx").on(t.userId)],
);
export interface OfferedAccount {
  id: string;
  name: string;
  last4: string | null;
  kind: "card" | "checking";
}

/** Someone is on Plaid's page right now, or closed it. Dropped after a day. */
export const bankLinks = pgTable("bank_links", {
  /** From Plaid: only good for asking how it went. */
  token: text("token").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  /** Signing in again to one that's already here. */
  connectionId: uuid("connection_id").references(() => bankConnections.id, { onDelete: "cascade" }),
  forRefunds: boolean("for_refunds").notNull().default(false),
  createdAt: created(),
});

export const bankAccounts = pgTable(
  "bank_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** card | checking */
    kind: text("kind").notNull().default("card"),
    name: text("name").notNull(),
    /** Every number this card shows up as on receipts: its own, and the ones phone wallets print. */
    last4s: text("last4s").array().notNull().default(sql`'{}'::text[]`),
    /** Who pays its bill. */
    holderId: text("holder_id").references(() => user.id, { onDelete: "set null" }),
    /** household | private: private ones exist only for `addedById`. */
    visibility: text("visibility").notNull().default("household"),
    addedById: text("added_by_id").references(() => user.id, { onDelete: "set null" }),
    /** Its charges arrive by themselves through this connection. */
    connectionId: uuid("connection_id").references(() => bankConnections.id, { onDelete: "set null" }),
    /** Which account it is there. */
    feedId: text("feed_id"),
    /** The day of the month a card's statement closes. Set by its holder, when someone pays them back statement by statement. */
    closingDay: smallint("closing_day"),
    /** Only here to notice refunds for what was sent back (lib/send-backs). Nothing else from it is kept, and it isn't among the bank charges. */
    onlyRefunds: boolean("only_refunds").notNull().default(false),
    createdAt: created(),
  },
  (t) => [uniqueIndex("bank_accounts_feed_idx").on(t.connectionId, t.feedId), check("bank_accounts_closing_day", sql`${t.closingDay} between 1 and 31`)],
);

/** One uploaded file (never kept itself), or everything a connection brought in for an account. */
export const bankImports = pgTable(
  "bank_imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => bankAccounts.id, { onDelete: "cascade" }),
    uploadedById: text("uploaded_by_id").references(() => user.id, { onDelete: "set null" }),
    fromDate: date("from_date").notNull(),
    toDate: date("to_date").notNull(),
    added: integer("added").notNull(),
    /** file | feed */
    source: text("source").notNull().default("file"),
    createdAt: created(),
  },
  (t) => [index("bank_imports_account_idx").on(t.accountId)],
);

export const bankCharges = pgTable(
  "bank_charges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => bankAccounts.id, { onDelete: "cascade" }),
    importId: uuid("import_id")
      .notNull()
      .references(() => bankImports.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    /** `date` is the day it was bought, not when it posted. */
    bought: boolean("bought").notNull().default(false),
    /** The day it posted, which decides the statement it's on. Empty: `date` is all there is. */
    posted: date("posted"),
    /** As the bank prints it, without account, phone and reference numbers. */
    description: text("description").notNull(),
    /** bankKey(description): the same store charging the same way. */
    key: text("key").notNull(),
    /** Positive is money out. */
    amountCents: integer("amount_cents").notNull(),
    /** purchase | refund | transfer | fee | income (lib/bank/describe.ts) */
    kind: text("kind").notNull(),
    ignored: boolean("ignored").notNull().default(false),
    /** Money in that someone said isn't a repayment. */
    notRepayment: boolean("not_repayment").notNull().default(false),
    /** How much of it the card's holder pays for themselves, once they've said. Only ever theirs to see. */
    keptCents: integer("kept_cents"),
    /** The same charge in another file has the same one. */
    fingerprint: text("fingerprint").notNull(),
    createdAt: created(),
  },
  (t) => [unique("bank_charges_same").on(t.accountId, t.fingerprint), index("bank_charges_date_idx").on(t.date), index("bank_charges_import_idx").on(t.importId)],
);

/** A card statement someone paid back to the card's holder. Only the holder sees it. */
export const statementPayments = pgTable(
  "statement_payments",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => bankAccounts.id, { onDelete: "cascade" }),
    /** The day the statement closed. */
    closes: date("closes").notNull(),
    cents: integer("cents").notNull(),
    date: date("date").notNull(),
    /** The money coming in, when it was seen on their checking account. */
    chargeId: uuid("charge_id").references(() => bankCharges.id, { onDelete: "set null" }),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.closes] })],
);

export const chargeMatches = pgTable(
  "charge_matches",
  {
    chargeId: uuid("charge_id")
      .notNull()
      .references(() => bankCharges.id, { onDelete: "cascade" }),
    receiptId: uuid("receipt_id")
      .notNull()
      .references(() => receipts.id, { onDelete: "cascade" }),
    /** auto | suggested | confirmed | refused (someone said no: never proposed again) */
    state: text("state").notNull(),
    /** One of several charges for this receipt. */
    part: boolean("part").notNull().default(false),
    /** Added to the receipt when this was confirmed, so undoing takes it off again. */
    tipCents: integer("tip_cents"),
    byId: text("by_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.chargeId, t.receiptId] }), index("charge_matches_receipt_idx").on(t.receiptId)],
);

/** Bank wording learned from confirmed matches: which store it means. */
export const bankWordings = pgTable(
  "bank_wordings",
  {
    key: text("key").primaryKey(),
    merchantId: uuid("merchant_id")
      .notNull()
      .references(() => merchants.id, { onDelete: "cascade" }),
  },
  (t) => [index("bank_wordings_merchant_idx").on(t.merchantId)],
);

/** "Always ignore" for one account's wording. */
export const bankIgnores = pgTable(
  "bank_ignores",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => bankAccounts.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.key] })],
);

/** What was picked for a bank's file layout, so it isn't asked again. */
export const csvFormats = pgTable("csv_formats", {
  layout: text("layout").primaryKey(),
  /** Columns in lib/bank/csv.ts, and whether money out is printed as a minus. */
  columns: jsonb("columns").notNull(),
  negative: boolean("negative").notNull(),
  updatedAt: updated(),
});

// ─── Paying back ─────────────────────────────────────────────────────────────

/** Money that changed hands to settle up. Never counted as spending or income. */
export const settlements = pgTable(
  "settlements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fromUserId: text("from_user_id").references(() => user.id, { onDelete: "cascade" }),
    fromContactId: uuid("from_contact_id").references(() => contacts.id),
    toUserId: text("to_user_id").references(() => user.id, { onDelete: "cascade" }),
    toContactId: uuid("to_contact_id").references(() => contacts.id),
    cents: integer("cents").notNull(),
    date: date("date").notNull(),
    /** zelle | cash | other */
    method: text("method").notNull().default("other"),
    /** The bank line it was recognised from. */
    chargeId: uuid("charge_id")
      .unique()
      .references(() => bankCharges.id, { onDelete: "set null" }),
    createdById: text("created_by_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: created(),
  },
  (t) => [
    check("settlements_from", sql`num_nonnulls(${t.fromUserId}, ${t.fromContactId}) = 1`),
    check("settlements_to", sql`num_nonnulls(${t.toUserId}, ${t.toContactId}) = 1`),
    check("settlements_cents", sql`${t.cents} > 0`),
  ],
);

// ─── Notifications ───────────────────────────────────────────────────────────

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    failures: integer("failures").notNull().default(0),
    lastSuccessAt: ts("last_success_at"),
    createdAt: created(),
  },
  (t) => [index("push_subscriptions_user_idx").on(t.userId)],
);

export const notificationPrefs = pgTable("notification_prefs", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  reviewNeeded: boolean("review_needed").notNull().default(true),
  receiptFiled: boolean("receipt_filed").notNull().default(false),
  returnReminders: boolean("return_reminders").notNull().default(true),
  warrantyReminders: boolean("warranty_reminders").notNull().default(true),
  budgetAlerts: boolean("budget_alerts").notNull().default(true),
  monthlyReport: boolean("monthly_report").notNull().default(true),
  /** Admin-only: AI outages, backup failures. */
  systemAlerts: boolean("system_alerts").notNull().default(true),
  updatedAt: updated(),
});

// ─── Infrastructure ──────────────────────────────────────────────────────────

export const jobs = pgTable(
  "jobs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    type: text("type").notNull(),
    payload: jsonb("payload").notNull().default({}),
    /** pending | running | done | failed */
    status: text("status").notNull().default("pending"),
    runAt: ts("run_at").notNull().defaultNow(),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    lastError: text("last_error"),
    /** At most one pending/running job per key (e.g. "extract:<receiptId>"). */
    dedupeKey: text("dedupe_key"),
    lockedAt: ts("locked_at"),
    lockedBy: text("locked_by"),
    finishedAt: ts("finished_at"),
    createdAt: created(),
  },
  (t) => [
    index("jobs_ready_idx").on(t.status, t.runAt),
    uniqueIndex("jobs_dedupe_idx")
      .on(t.dedupeKey)
      .where(sql`${t.status} in ('pending', 'running') and ${t.dedupeKey} is not null`),
  ],
);

/** Something going back to a store (lib/send-backs): from its slip, to the counter, to the money. */
export const sendBacks = pgTable(
  "send_backs",
  {
    /** The id its first photo was added under, so links from then still lead here. */
    id: uuid("id").primaryKey().defaultRandom(),
    store: text("store"),
    items: jsonb("items").$type<SentItem[]>().notNull().default([]),
    /** What the store looks it up by, as printed: "RMA ID". */
    returnNumber: text("return_number"),
    orderNumber: text("order_number"),
    trackingNumber: text("tracking_number"),
    /** Where to take it. */
    takeTo: text("take_to"),
    sendBy: date("send_by"),
    /** What should come back. Empty: nobody has said. */
    expectedCents: integer("expected_cents"),
    /** The charge it was bought with, when that's how they said what should come back. */
    chargeId: uuid("charge_id").references(() => bankCharges.id, { onDelete: "set null" }),
    notes: text("notes"),
    addedById: text("added_by_id").references(() => user.id, { onDelete: "set null" }),
    /** household | private: private ones exist only for `addedById`. */
    visibility: text("visibility").notNull().default("household"),

    /** The day it was handed over. Empty: it still has to go. */
    droppedOn: date("dropped_on"),
    droppedById: text("dropped_by_id").references(() => user.id, { onDelete: "set null" }),
    /** It began with a drop-off receipt that could be for any of several returns. */
    asksWhich: boolean("asks_which").notNull().default(false),

    /** refunded | replaced | kept | given_up. Empty: it isn't over. */
    outcome: text("outcome"),
    closedOn: date("closed_on"),
    /** Empty with an outcome: the refund was seen on a card. */
    closedById: text("closed_by_id").references(() => user.id, { onDelete: "set null" }),
    refundedCents: integer("refunded_cents"),
    /** The refund on a card: one, or a few that add up. */
    refundChargeIds: uuid("refund_charge_ids").array().notNull().default(sql`'{}'::uuid[]`),
    /** Or a refund receipt for it. */
    refundReceiptId: uuid("refund_receipt_id").references(() => receipts.id, { onDelete: "set null" }),
    /** Money from the same store that may well be it. Somebody has to say. */
    maybeChargeId: uuid("maybe_charge_id").references(() => bankCharges.id, { onDelete: "set null" }),
    /** Charges and receipts someone said aren't its refund: never taken for it again. */
    notRefundIds: uuid("not_refund_ids").array().notNull().default(sql`'{}'::uuid[]`),
    /** Not yet, they said: nothing is asked before this day. */
    quietUntil: date("quiet_until"),
    /** When they last asked the store about it. */
    contactedOn: date("contacted_on"),
    /** The store charged the same amount again after giving it back. */
    againChargeId: uuid("again_charge_id").references(() => bankCharges.id, { onDelete: "set null" }),
    /** Someone said that was something else. */
    againSettledAt: ts("again_settled_at"),

    /** Reminders already sent, e.g. "send:7", "refund:14". */
    remindersSent: text("reminders_sent").array().notNull().default(sql`'{}'::text[]`),
    deletedAt: ts("deleted_at"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [index("send_backs_open_idx").on(t.sendBy).where(sql`${t.outcome} is null and ${t.deletedAt} is null`)],
);

/** The slip, and what proves it was handed over. One drop-off receipt can be for several: then each has a row for the same picture. */
export const sendBackFiles = pgTable(
  "send_back_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sendBackId: uuid("send_back_id")
      .notNull()
      .references(() => sendBacks.id, { onDelete: "cascade" }),
    /** slip | drop_off */
    kind: text("kind").notNull(),
    /** 0: the PDF itself, whose pages follow. */
    pageNo: integer("page_no").notNull().default(1),
    originalKey: text("original_key").notNull(),
    displayKey: text("display_key"),
    thumbKey: text("thumb_key"),
    mime: text("mime").notNull(),
    bytes: integer("bytes").notNull(),
    width: integer("width"),
    height: integer("height"),
    sha256: text("sha256").notNull(),
    /** What it was added as, before it was read. */
    receiptId: uuid("receipt_id"),
    addedById: text("added_by_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: created(),
  },
  (t) => [index("send_back_files_send_back_idx").on(t.sendBackId), index("send_back_files_receipt_idx").on(t.receiptId), index("send_back_files_sha_idx").on(t.sha256)],
);

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: updated(),
});

export type User = typeof user.$inferSelect;
export type Receipt = typeof receipts.$inferSelect;
export type ReceiptFile = typeof receiptFiles.$inferSelect;
export type LineItem = typeof lineItems.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type Warranty = typeof warranties.$inferSelect;
export type BankAccount = typeof bankAccounts.$inferSelect;
export type BankConnection = typeof bankConnections.$inferSelect;
export type BankCharge = typeof bankCharges.$inferSelect;
export type Contact = typeof contacts.$inferSelect;
export type Settlement = typeof settlements.$inferSelect;
export type PhotoSplit = typeof photoSplits.$inferSelect;
export type Job = typeof jobs.$inferSelect;
export type SendBack = typeof sendBacks.$inferSelect;
export type SendBackFile = typeof sendBackFiles.$inferSelect;
