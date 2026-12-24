import { describe, expect, it } from "vitest";
import { buildMessage, isNotifyPayload, whenText } from "@/lib/notify/messages";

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
