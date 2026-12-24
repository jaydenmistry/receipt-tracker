import { formatDate, formatMonth, money } from "@/lib/format";
import { reasonLabel } from "@/lib/review";

/**
 * What a notification says. Pure: the worker loads the context, this turns a
 * job payload into the title/body/link a phone shows.
 */

export type NotifyKind = "receipt_filed" | "review_needed" | "budget_alert" | "return_reminder" | "warranty_reminder" | "monthly_report" | "bank_login" | "system";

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

export function buildMessage(p: NotifyPayload, receipt?: ReceiptContext | null): PushMessage {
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
    case "system":
      return { title: clip(p.title, 80), body: clip(p.body, 200), url: safePath(p.url, "/settings/system"), tag: `system-${p.title}` };
  }
}
