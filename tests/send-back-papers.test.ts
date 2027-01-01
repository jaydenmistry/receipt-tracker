import { extractText, getDocumentProxy } from "unpdf";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import type { ReturnPaper } from "@/lib/ai/schema";
import { linksFor } from "@/lib/send-backs/links";
import { paperFrom } from "@/lib/send-backs/paper";
import { buildProofPdf, type Proof, proofFile } from "@/lib/send-backs/proof";

const TODAY = "2027-02-10";
const read = (over: Partial<ReturnPaper> = {}): ReturnPaper => ({ kind: "slip", store: "Amazon.com", items: [], send_by: null, place: null, dropped_off_on: null, return_number: null, order_number: null, tracking_number: null, refund: null, ...over });

describe("what a slip says", () => {
  it("is tidied, and keeps the long name next to the short one", () => {
    const x = paperFrom(read({ items: [{ name: "table protector pad", printed: "ACME  Heavy Duty Table\nProtector Pad", quantity: null }], send_by: "2027-03-01", place: "Kohl's", return_number: " 100200300 ", refund: 34.02 }), TODAY);
    expect(x).toMatchObject({ store: "Amazon", items: [{ name: "Table protector pad", printed: "ACME Heavy Duty Table Protector Pad", quantity: 1 }], sendBy: "2027-03-01", place: "Kohl's", returnNumber: "100200300", cents: 3402, droppedOn: null });
    expect(paperFrom(read({ items: [{ name: "Mug", printed: "MUG", quantity: 2 }] }), TODAY).items).toEqual([{ name: "Mug", printed: null, quantity: 2 }]);
  });

  it("leaves a name that's all initials alone", () => {
    expect(paperFrom(read({ store: "REI", place: "USPS" }), TODAY)).toMatchObject({ store: "REI", place: "USPS" });
    expect(paperFrom(read({ store: "TARGET" }), TODAY).store).toBe("Target");
  });

  it("has no date rather than an impossible one", () => {
    expect(paperFrom(read({ send_by: "2017-02-01" }), TODAY).sendBy).toBeNull();
    expect(paperFrom(read({ send_by: "soon" }), TODAY).sendBy).toBeNull();
    // Handed over tomorrow? Then it was today.
    expect(paperFrom(read({ kind: "drop_off", dropped_off_on: "2027-02-11" }), TODAY).droppedOn).toBe(TODAY);
    expect(paperFrom(read({ kind: "drop_off", dropped_off_on: "2027-02-03" }), TODAY).droppedOn).toBe("2027-02-03");
    expect(paperFrom(read({ dropped_off_on: "2027-02-03" }), TODAY).droppedOn).toBeNull(); // a slip proves nothing
  });

  it("doesn't take the counter for the store", () => {
    expect(paperFrom(read({ kind: "drop_off", store: "THE UPS STORE", place: "UPS Store" }), TODAY).store).toBeNull();
    expect(paperFrom(read({ kind: "drop_off", store: "Amazon", place: "Kohl's" }), TODAY)).toMatchObject({ store: "Amazon", place: "Kohl's" });
  });
});

it("knows where to ask about it", () => {
  expect(linksFor("Amazon")?.orders).toMatch(/^https:\/\/www\.amazon\.com\//);
  expect(linksFor("Lark Outfitters")).toBeNull();
  expect(linksFor(null)).toBeNull();
});

describe("the proof", () => {
  const proof = (over: Partial<Proof> = {}): Proof => ({ store: "Amazon", items: [{ name: "Table protector pad", printed: "ACME Heavy Duty Table Protector Pad", quantity: 1 }], returnNumber: "100200300", orderNumber: null, trackingNumber: null, takeTo: "Kohl's", sendBy: "2027-01-20", droppedOn: "2027-01-05", expectedCents: 3402, outcome: null, closedOn: null, refundedCents: null, contactedOn: null, photos: [], ...over });
  const textOf = async (x: Proof) => {
    const doc = await getDocumentProxy(new Uint8Array(await buildProofPdf(x, TODAY)));
    return { pages: doc.numPages, text: (await extractText(doc, { mergePages: true })).text.replace(/\s+/g, " ") };
  };

  it("has the numbers, the days and every photo", async () => {
    const jpeg = await sharp({ create: { width: 300, height: 900, channels: 3, background: "#eee" } }).jpeg().toBuffer();
    const { pages, text } = await textOf(proof({ photos: [{ kind: "slip", jpeg }, { kind: "drop_off", jpeg }, { kind: "drop_off", jpeg }] }));
    expect(pages).toBe(4);
    for (const s of ["Return to Amazon", "100200300", "ACME Heavy Duty Table Protector Pad", "Jan 5, 2027, at Kohl's", "$34.02", "Not received 36 days after it was handed over", "The return slip", "Received when it was handed over, 2"]) expect(text).toContain(s);
  });

  it("leaves out what nobody knows", async () => {
    const { text } = await textOf(proof({ returnNumber: null, expectedCents: null, droppedOn: null }));
    for (const s of ["Return number", "Refund due", "Handed over", "Not received", "null"]) expect(text).not.toContain(s);
    expect((await textOf(proof({ outcome: "refunded", closedOn: "2027-01-09", refundedCents: 3402 }))).text).toContain("$34.02, Jan 9, 2027");
  });

  it("is called by what the store knows it by", () => {
    expect(proofFile(proof())).toBe("amazon-return-100200300.pdf");
    expect(proofFile(proof({ store: null, returnNumber: null }))).toBe("return-table-protector-pad.pdf");
  });
});
