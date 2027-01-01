"use client";

import { PackageCheck } from "lucide-react";
import { useState } from "react";
import { DropOffSheet, type ToDrop } from "./DropOffSheet";

/** "Dropped off", for one return or for everything that was in the car. */
export function DropOffButton({ items, chosen, userId, today, yesterday, className, children }: { items: ToDrop[]; chosen: string[]; userId: string; today: string; yesterday: string; className: string; children?: React.ReactNode }) {
  const [sheet, setSheet] = useState({ key: 0, open: false });
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" onClick={() => setSheet((s) => ({ key: s.key + 1, open: true }))}>
        <PackageCheck size={18} aria-hidden /> {children ?? "Dropped off"}
      </button>
      {sheet.key > 0 && <DropOffSheet key={sheet.key} open={sheet.open} onClose={() => setSheet((s) => ({ ...s, open: false }))} items={items} chosen={chosen} userId={userId} today={today} yesterday={yesterday} />}
    </>
  );
}
