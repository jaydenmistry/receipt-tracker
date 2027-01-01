import { INK2, Layout, PAGE } from "@/lib/exports/pdf-layout";
import { formatDate, money, plural, relativeDays } from "@/lib/format";
import { type Outcome, type SentItem, titleOf } from "./logic";

export interface Proof {
  store: string | null;
  items: readonly SentItem[];
  returnNumber: string | null;
  orderNumber: string | null;
  trackingNumber: string | null;
  takeTo: string | null;
  sendBy: string | null;
  droppedOn: string | null;
  expectedCents: number | null;
  outcome: Outcome | null;
  closedOn: string | null;
  refundedCents: number | null;
  contactedOn: string | null;
  /** The pictures themselves, as JPEGs. */
  photos: { kind: "slip" | "drop_off"; jpeg: Buffer }[];
}

/** What there is to show that something went back: for the store, or for the bank when the store won't pay. */
export async function buildProofPdf(x: Proof, today: string): Promise<Buffer> {
  const title = x.store ? `Return to ${x.store}` : "Return";
  const l = await Layout.create(title, `${[title, x.returnNumber].filter(Boolean).join(", ")}. Made ${formatDate(today)}.`);
  l.title(title, titleOf(x));

  const waited = x.droppedOn ? relativeDays(x.droppedOn, today) : 0;
  const facts: [string, string | null][] = [
    ["Return number", x.returnNumber],
    ["Order number", x.orderNumber],
    ["Tracking number", x.trackingNumber],
    [x.items.length > 1 ? "Items" : "Item", x.items.map((i) => `${i.printed ?? i.name}${i.quantity > 1 ? ` (${i.quantity})` : ""}`).join("\n") || null],
    ["Send back by", x.sendBy && formatDate(x.sendBy)],
    ["Handed over", x.droppedOn && `${formatDate(x.droppedOn)}${x.takeTo ? `, at ${x.takeTo}` : ""}`],
    ["Refund due", x.expectedCents ? money(x.expectedCents) : null],
    ["Asked about it", x.contactedOn && formatDate(x.contactedOn)],
    ["Refund", x.outcome === "refunded" ? [x.refundedCents ? money(x.refundedCents) : "Received", x.closedOn && formatDate(x.closedOn)].filter(Boolean).join(", ") : x.droppedOn && !x.outcome ? `Not received ${plural(waited, "day")} after it was handed over` : null],
  ];
  const label = 120;
  for (const [name, value] of facts) {
    if (!value) continue;
    const lines = l.wrap(value, 11, l.contentW - label);
    l.ensure(lines.length * 15 + 8);
    l.draw(name, PAGE.margin, l.y - 11, 10, { color: INK2 });
    for (const line of lines) {
      l.draw(line, PAGE.margin + label, l.y - 11, 11);
      l.y -= 15;
    }
    l.y -= 7;
  }

  const many = (kind: string) => x.photos.filter((p) => p.kind === kind).length > 1;
  const count = { slip: 0, drop_off: 0 };
  for (const { kind, jpeg } of x.photos) {
    const picture = await l.doc.embedJpg(jpeg);
    l.newPage();
    count[kind] += 1;
    const top = `${kind === "slip" ? "The return slip" : "Received when it was handed over"}${many(kind) ? `, ${count[kind]}` : ""}`;
    l.draw(top, PAGE.margin, l.y - 13, 13, { bold: true });
    const room = { w: l.contentW, h: l.y - 26 - PAGE.margin };
    const scale = Math.min(room.w / picture.width, room.h / picture.height, 1);
    const [w, h] = [picture.width * scale, picture.height * scale];
    l.page.drawImage(picture, { x: PAGE.margin + (room.w - w) / 2, y: l.y - 26 - h, width: w, height: h });
  }
  return l.finish();
}

/** "amazon-return-100200300.pdf" */
export const proofFile = (x: Pick<Proof, "store" | "items" | "returnNumber">): string =>
  `${[x.store, "return", x.returnNumber ?? titleOf(x)]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)}.pdf`;
