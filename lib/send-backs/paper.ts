import type { ReturnPaper } from "@/lib/ai/schema";
import { tidyMerchantName } from "@/lib/merchants";
import { addDays, validDate } from "@/lib/receipts/derive";
import { type Paper, sameStore } from "./logic";

/** What Claude read on a return slip or a drop-off receipt, checked and tidied. Pure. */

const line = (s: string | null | undefined, max = 120) => s?.replace(/\s+/g, " ").trim().slice(0, max) || null;
/** "Amazon.com" is where it was bought, and "Amazon" what everyone calls it. */
const store = (s: string | null) => {
  const name = line(s)?.replace(/\.(com|net|org)$/i, "");
  // USPS, CVS, REI: those are their names.
  return name ? (/^[A-Z&]{2,4}$/.test(name) ? name : tidyMerchantName(name)) : null;
};

/** Nothing but the photo is known about it. */
export const BLANK: Paper = { kind: "slip", store: null, items: [], sendBy: null, place: null, droppedOn: null, returnNumber: null, orderNumber: null, trackingNumber: null, cents: null };

export function paperFrom(x: ReturnPaper, today: string): Paper {
  const place = store(x.place);
  const seller = store(x.store);
  const sendBy = validDate(x.send_by);
  const droppedOn = validDate(x.dropped_off_on);
  return {
    kind: x.kind,
    // The counter that took it in is easily taken for the store it goes to.
    store: x.kind === "drop_off" && seller && place && sameStore(seller, place) ? null : seller,
    items: x.items.slice(0, 30).flatMap((i) => {
      const [name, printed] = [line(i.name), line(i.printed, 300)];
      const called = name ?? printed;
      return called ? [{ name: called[0]!.toUpperCase() + called.slice(1), printed: printed && printed.toLowerCase() !== called.toLowerCase() ? printed : null, quantity: Math.min(999, Math.max(1, Math.round(i.quantity ?? 1))) }] : [];
    }),
    // A misread year is worse than no date.
    sendBy: sendBy && sendBy > addDays(today, -365) && sendBy < addDays(today, 365) ? sendBy : null,
    place,
    droppedOn: x.kind === "drop_off" ? (droppedOn && droppedOn <= today && droppedOn > addDays(today, -365) ? droppedOn : today) : null,
    returnNumber: line(x.return_number, 60),
    orderNumber: line(x.order_number, 60),
    trackingNumber: line(x.tracking_number, 60),
    cents: x.refund && x.refund > 0 && x.refund < 1_000_000 ? Math.round(x.refund * 100) : null,
  };
}
