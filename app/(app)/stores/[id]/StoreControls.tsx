"use client";

import { NameSheet } from "@/components/NameSheet";
import type { Choice } from "@/components/PickList";
import { combineStores, saveStoreName } from "../actions";

export function StoreControls({ id, name, others }: { id: string; name: string; others: Choice[] }) {
  return (
    <NameSheet
      kind="store"
      name={name}
      others={others}
      combineNote="Its receipts move there, and so do new ones with this name. This can't be undone."
      onRename={(v) => saveStoreName(id, v)}
      onCombine={(into) => combineStores(id, into)}
    />
  );
}
