import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { visibleTo } from "@/lib/receipts/access";
import { wentBack } from "@/lib/returns";

export type Tracked = {
  id: string;
  receiptId: string;
  itemName: string;
  purchaseDate: string | null;
  returnBy: string | null;
  warrantyUntil: string | null;
  status: string;
  returnClosedAt: Date | null;
  /** It's back at the store. */
  wentBack: boolean;
  merchant: string | null;
};

/** What's tracked on receipts: what can still go back to its store (shown with the returns), what's under warranty, and what's over. */
export async function trackedItems(userId: string, today: string) {
  const w = schema.warranties;
  const rows: Tracked[] = await db
    .select({
      id: w.id,
      receiptId: w.receiptId,
      itemName: w.itemName,
      purchaseDate: w.purchaseDate,
      returnBy: w.returnBy,
      warrantyUntil: w.warrantyUntil,
      status: w.status,
      returnClosedAt: w.returnClosedAt,
      wentBack,
      merchant: schema.receipts.merchantName,
    })
    .from(w)
    .innerJoin(schema.receipts, eq(schema.receipts.id, w.receiptId))
    .where(visibleTo(userId));
  const active = rows.filter((r) => r.status === "active" && !r.wentBack);
  const windows = active.filter((r) => r.returnBy && r.returnBy >= today && !r.returnClosedAt).sort((a, b) => a.returnBy!.localeCompare(b.returnBy!));
  const covered = active.filter((r) => r.warrantyUntil && r.warrantyUntil >= today).sort((a, b) => a.warrantyUntil!.localeCompare(b.warrantyUntil!));
  const past = rows.filter((r) => r.status !== "active" || r.wentBack || r.returnClosedAt || (!windows.includes(r) && !covered.includes(r)));
  return { windows, covered, pastWindows: past.filter((r) => !r.warrantyUntil), pastWarranties: past.filter((r) => r.warrantyUntil) };
}
