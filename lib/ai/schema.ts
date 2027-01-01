import { z } from "zod";
import { UNIT_KEYS } from "@/lib/products/match";

/**
 * What Claude returns for one receipt. Amounts are in DOLLARS as printed (the
 * app converts to integer cents). Kept deliberately flat and forgiving:
 * anything the receipt doesn't show is null rather than guessed.
 */

const money = z.number().nullable();

export const LineItemSchema = z.object({
  description: z.string().describe("The line exactly as printed, e.g. 'GV 2% MLK GAL'"),
  name: z.string().nullable().describe("Plain-English product name, e.g. 'Great Value 2% milk, 1 gallon'"),
  product: z
    .string()
    .nullable()
    .describe("What it is, for comparing prices between stores: no store brand and no size, but keep national brands, e.g. '2% milk', 'Large eggs', 'Cheerios'"),
  size: z.number().nullable().describe("Package size as a number, e.g. 1 for '1 gallon', 12 for '12 ct'; 1 for items sold by weight; null if not shown"),
  size_unit: z.enum(UNIT_KEYS).nullable().describe("Unit of size; for items sold by weight, the unit of the weight (usually lb)"),
  quantity: z.number().nullable().describe("How many packages, or the weight for items sold by weight"),
  unit_price: money,
  total: z.number().describe("Line total in dollars; negative for discounts/coupons on their own line, and for items given back"),
  returned: z.boolean().describe("true only for an item given back for a refund; never for a coupon or discount"),
  category: z.string().nullable().describe("Category slug from the provided list"),
  tax_type: z.enum(["medical", "charitable", "business", "home_office", "education", "childcare"]).nullable(),
  warranty_months: z
    .number()
    .nullable()
    .describe("For durable goods (electronics, appliances, tools): typical manufacturer warranty in months, else null"),
});

/** A paper about sending something back that isn't a receipt for it: a return label, or proof that it was handed over. */
export const ReturnPaperSchema = z.object({
  kind: z
    .enum(["slip", "drop_off"])
    .describe("slip: made before it's handed over (a return label, return summary card, return authorization, drop-off code). drop_off: made once it was handed over (the receipt from the counter or carrier that took it in, or a message that the return was dropped off)"),
  store: z.string().nullable().describe("The seller it goes back to, e.g. 'Amazon'. null if the paper only names the shop or carrier that takes it in"),
  items: z.array(
    z.object({
      name: z.string().describe("What it is in 2 to 5 plain words, no brand unless it's well known, e.g. 'Table protector pad'"),
      printed: z.string().nullable().describe("Its description as printed"),
      quantity: z.number().nullable(),
    }),
  ),
  send_by: z.string().nullable().describe("YYYY-MM-DD: the last day to send it or drop it off, if printed"),
  place: z.string().nullable().describe("The shop or carrier that takes it in, as a shopper would say it, e.g. 'Kohl's', 'UPS Store', 'Whole Foods'"),
  dropped_off_on: z.string().nullable().describe("drop_off only: YYYY-MM-DD it was handed over"),
  return_number: z.string().nullable().describe("RMA, return ID or return authorization number, exactly as printed"),
  order_number: z.string().nullable(),
  tracking_number: z.string().nullable().describe("The carrier's tracking number, if printed"),
  refund: z.number().nullable().describe("Dollars that will come back, only if printed"),
});
export type ReturnPaper = z.infer<typeof ReturnPaperSchema>;

export const ExtractionSchema = z.object({
  is_receipt: z.boolean().describe("false if the image is not a receipt, invoice or order confirmation"),
  return_paper: ReturnPaperSchema.nullable().describe("Only for a paper about sending something back that isn't a receipt for the refund; otherwise null"),
  several_receipts: z.boolean().describe("true only if the photo shows two or more whole receipts from different purchases"),
  merchant_name: z.string().nullable().describe("Store/brand name as a shopper would say it, e.g. 'Walmart', not 'WAL-MART #1234'"),
  merchant_address: z.string().nullable(),
  purchase_date: z.string().nullable().describe("YYYY-MM-DD"),
  purchase_time: z.string().nullable().describe("HH:MM, 24-hour"),
  currency: z.string().describe("ISO 4217 code, usually USD"),
  subtotal: money,
  tax: money,
  tip: money,
  fees: money.describe("Shipping, delivery, service, handling or card fees charged on top of the subtotal, added up"),
  discount: money.describe("Total savings/discounts as a POSITIVE number, if shown"),
  total: money.describe("The amount actually charged"),
  payment_method: z.enum(["card", "cash", "gift_card", "mobile", "check", "other"]).nullable(),
  card_brand: z.string().nullable(),
  card_last4: z.string().nullable().describe("Last 4 digits of the card, digits only"),
  category: z.string().nullable().describe("Best category slug for the whole receipt"),
  tax_type: z.enum(["medical", "charitable", "business", "home_office", "education", "childcare"]).nullable(),
  line_items: z.array(LineItemSchema),
  return_days: z.number().nullable().describe("Return window in days if the receipt states one"),
  return_by: z.string().nullable().describe("YYYY-MM-DD return deadline if printed or computable"),
  return_policy: z.string().nullable().describe("Short quote of the return policy, if printed"),
  original_date: z.string().nullable().describe("On a return or refund receipt: the YYYY-MM-DD date of the original purchase, if printed"),
  confidence: z.number().describe("0 to 1: how sure you are the header fields are right"),
  issues: z.array(z.string()).describe("Problems, e.g. 'blurry', 'total cut off', 'handwritten amounts'"),
});

export type Extraction = z.infer<typeof ExtractionSchema>;
export type ExtractedLineItem = z.infer<typeof LineItemSchema>;

/** JSON Schema for the Agent SDK (validated as draft-07). */
export function extractionJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(ExtractionSchema, { target: "draft-7" }) as Record<string, unknown>;
}

export const InsightsSchema = z.object({
  headline: z.string().describe("One sentence summary of the month"),
  markdown: z.string().describe("The report body in Markdown, 150-350 words"),
});
export type InsightsOutput = z.infer<typeof InsightsSchema>;

const Corner = z.object({ x: z.number(), y: z.number() });

/** Where the receipts are in a photo of several. */
export const FindSchema = z.object({
  receipts: z.array(
    z.object({
      looks_like: z.string().describe("The store's name or the first words printed, to tell them apart"),
      top_left: Corner.describe("Where the receipt's first line starts"),
      top_right: Corner,
      bottom_right: Corner,
      bottom_left: Corner,
      problem: z.enum(["blurry", "cut_off", "covered"]).nullable().describe("What will stop someone reading its store, date or total from this photo, or null"),
    }),
  ),
});

export function findJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(FindSchema, { target: "draft-7" }) as Record<string, unknown>;
}
