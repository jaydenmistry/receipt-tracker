"use client";

import { Copy } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { notDuplicate } from "../actions";
import { deleteFromPage } from "./delete-from-page";

export function DuplicateBanner({
  receiptId,
  editable,
  other,
}: {
  receiptId: string;
  editable: boolean;
  other: { id: string; merchant: string | null; date: string; total: string };
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mb-4 rounded-2xl bg-warn-soft px-4 py-3 text-callout text-warn">
      <p className="flex items-center gap-2 font-medium">
        <Copy size={16} /> This looks like a receipt you already have
      </p>
      <p className="mt-1 pl-6">
        <Link href={`/receipts/${other.id}`} className="underline underline-offset-2">
          {other.merchant ?? "Receipt"} · {other.date} · {other.total}
        </Link>
      </p>
      {editable && (
        <div className="mt-2 flex gap-2 pl-6">
          <button
            type="button"
            className="btn-secondary min-h-9 px-3 text-callout"
            disabled={pending}
            onClick={() => {
              start(async () => {
                const err = await deleteFromPage(receiptId, "this copy");
                if (err) setError(err);
              });
            }}
          >
            Delete this copy
          </button>
          <button
            type="button"
            className="btn-ghost min-h-9 px-3 text-callout"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await notDuplicate(receiptId);
                if (!r.ok) setError(r.error);
              })
            }
          >
            Not a duplicate
          </button>
        </div>
      )}
      {error && <p className="mt-1 pl-6 text-bad">{error}</p>}
    </div>
  );
}
