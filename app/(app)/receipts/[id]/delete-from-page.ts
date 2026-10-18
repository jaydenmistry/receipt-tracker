"use client";

import { dismissToast, toast } from "@/components/Toaster";
import { deleteReceipt, restoreReceipt } from "../actions";

/**
 * Deletes the open receipt and goes back to the list (sliding back), with Undo
 * in a toast instead of a confirm. Returns an error message if it didn't work.
 */
export async function deleteFromPage(id: string, name: string | null): Promise<string | null> {
  const t = toast({
    message: `Deleted ${name?.trim() || "the receipt"}`,
    action: {
      label: "Undo",
      run: () => void restoreReceipt(id).then((r) => !r.ok && toast({ message: r.error, tone: "error" })),
    },
  });
  const root = document.documentElement;
  root.dataset.nav = "back";
  root.dataset.navTo = "/receipts";
  const r = await deleteReceipt(id, "page");
  if (r && !r.ok) {
    dismissToast(t);
    delete root.dataset.nav;
    delete root.dataset.navTo;
    return r.error;
  }
  return null;
}
