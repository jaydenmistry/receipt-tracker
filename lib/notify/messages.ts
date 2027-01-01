import { formatDate, formatMonth, money } from "@/lib/format";
import { reasonLabel } from "@/lib/review";

/**
 * What a notification says. Pure: the worker loads the context, this turns a
 * job payload into the title/body/link a phone shows.
 */

export type NotifyKind = "receipt_filed" | "review_needed" | "budget_alert" | "return_reminder" | "warranty_reminder" | "monthly_report" | "bank_login" | "send_back" | "send_back_added" | "send_back_which" | "system";

/** What there is to say about something going back to a store (lib/send-backs). */
export type ReturnNews = "send" | "overdue" | "found" | "ask" | "late" | "refunded" | "again";

export type NotifyPayload =
  | { kind: "receipt_filed" | "review_needed"; receiptId: string; userId: string }
  | { kind: "budget_alert"; budgetName: string; month: string; threshold: number; spentCents: number; amountCents: number }
  | {
      kind: "return_reminder" | "warranty_reminder";
      receiptId: string;
      itemName: string;
      merchantName: string | null;
      date: string;
      days: number;
      userIds: string[];
    }
  | { kind: "monthly_report"; month: string }
  | { kind: "bank_login"; bank: string; userId: string }
  | { kind: "send_back"; about: ReturnNews; sendBackId: string; /** Until its last day, or since it went. */ days?: number }
  | { kind: "send_back_added" | "send_back_which"; sendBackId: string; userId: string }
  | { kind: "system"; title: string; body: string; url?: string };

export interface PushMessage {
  title: string;
  body: string;
  /** Opened when the notification is tapped. Always a same-site path. */
  url: string;
  /** A newer notification with the same tag replaces the older one. */
  tag: string;
}

export interface ReceiptContext {
  merchantName: string | null;
  totalCents: number | null;
  purchaseDate: string | null;
  categoryName: string | null;
  reviewReasons: string[];
}

export interface ReturnContext {
  title: string;
  store: string | null;
  sendBy: string | null;
  droppedOn: string | null;
  expectedCents: number | null;
  refundedCents: number | null;
  /** Money that came in and may be for it. */
  foundCents: number | null;
}

/** Notification preference columns, by kind. */
export const PREF_FOR_KIND = {
  receipt_filed: "receiptFiled",
  review_needed: "reviewNeeded",
  budget_alert: "budgetAlerts",
  return_reminder: "returnReminders",
  warranty_reminder: "warrantyReminders",
  monthly_report: "monthlyReport",
  // Something only they can put right, like a receipt to check.
  bank_login: "reviewNeeded",
  send_back: "returnReminders",
  send_back_added: "receiptFiled",
  send_back_which: "reviewNeeded",
  system: "systemAlerts",
} as const satisfies Record<NotifyKind, string>;

export type PrefKey = (typeof PREF_FOR_KIND)[NotifyKind];

/** Same as the column defaults in notification_prefs. */
export const DEFAULT_PREFS: Record<PrefKey, boolean> = {
  receiptFiled: false,
  reviewNeeded: true,
  budgetAlerts: true,
  returnReminders: true,
  warrantyReminders: true,
  monthlyReport: true,
  systemAlerts: true,
};

export const NOTIFY_KINDS = Object.keys(PREF_FOR_KIND) as NotifyKind[];

export function isNotifyPayload(v: unknown): v is NotifyPayload {
  return typeof v === "object" && v !== null && NOTIFY_KINDS.includes((v as { kind?: NotifyKind }).kind as NotifyKind);
}

export function whenText(days: number): string {
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}

/** Push services cap payloads near 4 KB; notification UIs show far less. */
function clip(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function safePath(url: string | undefined, fallback: string): string {
  return url && url.startsWith("/") && !url.startsWith("//") ? url : fallback;
}

function returnMessage(about: ReturnNews, days: number, x: ReturnContext): Pick<PushMessage, "title" | "body"> {
  const store = x.store ?? "The store";
  const by = x.sendBy ? formatDate(x.sendBy, "day") : "";
  switch (about) {
    case "send":
      return { title: days <= 0 ? "Today is the last day to send it back" : days === 1 ? "Tomorrow is the last day to send it back" : `${days} days left to send it back`, body: `${x.title}${x.store ? `, to ${x.store}` : ""}, by ${by}.` };
    case "overdue":
      return { title: "Did it go back?", body: `${x.title}: the last day was ${by}.` };
    case "ask":
      return { title: "Has the refund come?", body: `${x.title}, dropped off ${formatDate(x.droppedOn, "day")}.${x.expectedCents ? ` ${store} owes ${money(x.expectedCents)}.` : ""}` };
    case "late":
      return { title: `${store} still owes ${x.expectedCents ? money(x.expectedCents) : "a refund"}`, body: `${x.title} went back ${days} days ago. Your proof is ready to send.` };
    case "found":
      return { title: `${store} gave back ${x.foundCents ? money(x.foundCents) : "money"}`, body: `Is that for ${x.title}?` };
    case "refunded":
      return { title: `${store} refunded ${x.refundedCents ? money(x.refundedCents) : "it"}`, body: `For ${x.title}.` };
    case "again":
      return { title: `${store} charged ${x.refundedCents ? money(x.refundedCents) : "it"} again`, body: `That’s what it gave back for ${x.title}. Have a look.` };
  }
}

export function buildMessage(p: NotifyPayload, receipt?: ReceiptContext | null, back?: ReturnContext | null): PushMessage {
  switch (p.kind) {
    case "receipt_filed": {
      const where = receipt?.merchantName ?? "Receipt";
      const amount = receipt?.totalCents != null ? ` · ${money(receipt.totalCents)}` : "";
      const detail = [receipt?.categoryName, receipt?.purchaseDate ? formatDate(receipt.purchaseDate) : null].filter(Boolean).join(" · ");
      return { title: clip(`Filed: ${where}${amount}`, 80), body: detail || "Filed automatically.", url: `/receipts/${p.receiptId}`, tag: `receipt-${p.receiptId}` };
    }
    case "review_needed": {
      const where = receipt?.merchantName ?? "A receipt";
      const why = receipt?.reviewReasons[0] ? reasonLabel(receipt.reviewReasons[0]) : "We weren't sure about part of it.";
      return { title: clip(`${where} has something to check`, 80), body: clip(why, 160), url: `/receipts/${p.receiptId}`, tag: `receipt-${p.receiptId}` };
    }
    case "budget_alert": {
      const over = p.threshold >= 100;
      const title = over ? `${p.budgetName} budget is used up` : `${p.budgetName} budget is ${p.threshold}% used`;
      const body = `${money(p.spentCents, { whole: true })} of ${money(p.amountCents, { whole: true })} spent in ${formatMonth(p.month)}.`;
      return { title: clip(title, 80), body, url: `/budgets?month=${p.month}`, tag: `budget-${p.budgetName}-${p.month}` };
    }
    case "return_reminder": {
      const from = p.merchantName ? ` to ${p.merchantName}` : "";
      return {
        title: clip(`Return window closes ${whenText(p.days)}`, 80),
        body: clip(`${p.itemName}: return${from} by ${formatDate(p.date)}.`, 160),
        url: `/receipts/${p.receiptId}`,
        tag: `return-${p.receiptId}`,
      };
    }
    case "warranty_reminder":
      return {
        title: clip(`Warranty ends ${whenText(p.days)}`, 80),
        body: clip(`${p.itemName}${p.merchantName ? ` (${p.merchantName})` : ""} is covered until ${formatDate(p.date)}.`, 160),
        url: `/receipts/${p.receiptId}`,
        tag: `warranty-${p.receiptId}`,
      };
    case "monthly_report":
      return { title: `Your ${formatMonth(p.month)} report is ready`, body: "Where the money went, and what changed.", url: `/insights?month=${p.month}`, tag: `report-${p.month}` };
    case "bank_login":
      return { title: clip(`${p.bank} needs you to sign in again`, 80), body: "Until then, no new charges come in from there.", url: "/bank", tag: `bank-${p.bank}` };
    case "send_back": {
      const { title, body } = back ? returnMessage(p.about, p.days ?? 0, back) : { title: "A return has news", body: "Open it to see." };
      return { title: clip(title, 80), body: clip(body, 160), url: `/returns/${p.sendBackId}`, tag: `return-${p.sendBackId}` };
    }
    case "send_back_added":
      return {
        title: clip(`Return added: ${back?.title ?? "something"}`, 80),
        body: back?.droppedOn ? `Dropped off ${formatDate(back.droppedOn, "day")}.` : back?.sendBy ? `Send it back by ${formatDate(back.sendBy, "day")}.` : "We’ll keep track of it.",
        url: `/returns/${p.sendBackId}`,
        tag: `return-${p.sendBackId}`,
      };
    case "send_back_which":
      return { title: "Which return is this receipt for?", body: "You added a drop-off receipt, and more than one return still had to go.", url: `/returns/${p.sendBackId}`, tag: `return-${p.sendBackId}` };
    case "system":
      return { title: clip(p.title, 80), body: clip(p.body, 200), url: safePath(p.url, "/settings/system"), tag: `system-${p.title}` };
  }
}
