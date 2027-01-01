import { describe, expect, it } from "vitest";
import { buildMessage, isNotifyPayload, type ReturnNews, whenText } from "@/lib/notify/messages";

const receipt = { merchantName: "Trader Joe's", totalCents: 4604, purchaseDate: "2026-12-14", categoryName: "Groceries", reviewReasons: ["totals_mismatch"] };

describe("notification messages", () => {
  it("says when", () => {
    expect([0, 1, 7].map(whenText)).toEqual(["today", "tomorrow", "in 7 days"]);
  });

  it("filed receipt", () => {
    const m = buildMessage({ kind: "receipt_filed", receiptId: "r1", userId: "u" }, receipt);
    expect(m.title).toBe("Filed: Trader Joe's · $46.04");
    expect(m.body).toBe("Groceries · Dec 14, 2026");
    expect(m.url).toBe("/receipts/r1");
  });

  it("review needed uses the first reason", () => {
    const m = buildMessage({ kind: "review_needed", receiptId: "r1", userId: "u" }, receipt);
    expect(m.title).toBe("Trader Joe's has something to check");
    expect(m.body.length).toBeGreaterThan(5);
    expect(buildMessage({ kind: "review_needed", receiptId: "r2", userId: "u" }, null).title).toBe("A receipt has something to check");
  });

  it("budget alerts", () => {
    const base = { kind: "budget_alert" as const, budgetName: "Groceries", month: "2026-12", spentCents: 96_000, amountCents: 120_000 };
    expect(buildMessage({ ...base, threshold: 80 }).title).toBe("Groceries budget is 80% used");
    expect(buildMessage({ ...base, threshold: 100 }).title).toBe("Groceries budget is used up");
    expect(buildMessage({ ...base, threshold: 80 }).body).toBe("$960 of $1,200 spent in December 2026.");
  });

  it("reminders", () => {
    const m = buildMessage({ kind: "return_reminder", receiptId: "r", itemName: "Headphones", merchantName: "Best Buy", date: "2026-12-30", days: 2, userIds: [] });
    expect(m.title).toBe("Return window closes in 2 days");
    expect(m.body).toBe("Headphones: return to Best Buy by Dec 30, 2026.");
  });

  it("system links stay on site", () => {
    expect(buildMessage({ kind: "system", title: "x", body: "y", url: "https://evil.example" }).url).toBe("/settings/system");
    expect(buildMessage({ kind: "system", title: "x", body: "y", url: "//evil.example" }).url).toBe("/settings/system");
    expect(buildMessage({ kind: "system", title: "x", body: "y", url: "/review" }).url).toBe("/review");
  });

  it("clips long text", () => {
    const m = buildMessage({ kind: "system", title: "t".repeat(200), body: "b" });
    expect(m.title.length).toBe(80);
  });

  it("validates payloads", () => {
    expect(isNotifyPayload({ kind: "budget_alert" })).toBe(true);
    expect(isNotifyPayload({ kind: "nope" })).toBe(false);
    expect(isNotifyPayload(null)).toBe(false);
  });
});

describe("something that went back to a store", () => {
  const back = { title: "Table protector pad", store: "Amazon", sendBy: "2027-02-01", droppedOn: "2027-01-05", expectedCents: 3402, refundedCents: 3402, foundCents: 1250 };
  const say = (about: ReturnNews, days?: number, over: Partial<typeof back> = {}) => buildMessage({ kind: "send_back", about, sendBackId: "x", days }, null, { ...back, ...over });

  it("says what there is to do, and opens the return", () => {
    expect(say("send", 2)).toMatchObject({ title: "2 days left to send it back", body: "Table protector pad, to Amazon, by Feb 1.", url: "/returns/x" });
    expect(say("send", 0).title).toBe("Today is the last day to send it back");
    expect(say("overdue", -1)).toMatchObject({ title: "Did it go back?", body: "Table protector pad: the last day was Feb 1." });
    expect(say("found")).toMatchObject({ title: "Amazon gave back $12.50", body: "Is that for Table protector pad?" });
    expect(say("ask", 14)).toMatchObject({ title: "Has the refund come?", body: "Table protector pad, dropped off Jan 5. Amazon owes $34.02." });
    expect(say("late", 31)).toMatchObject({ title: "Amazon still owes $34.02", body: "Table protector pad went back 31 days ago. Your proof is ready to send." });
    expect(say("refunded")).toMatchObject({ title: "Amazon refunded $34.02", body: "For Table protector pad." });
    expect(say("again").title).toBe("Amazon charged $34.02 again");
  });

  it("does without what nobody knows", () => {
    const unknown = { store: null as never, expectedCents: null as never, refundedCents: null as never };
    expect(say("late", 40, unknown).title).toBe("The store still owes a refund");
    expect(say("refunded", undefined, unknown).title).toBe("The store refunded it");
  });
});
