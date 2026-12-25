"use client";

import { useId, useOptimistic, useTransition } from "react";
import { fieldInput, FieldRow, Group } from "@/components/Grouped";
import { toast } from "@/components/Toaster";
import { nth } from "@/lib/bank/statements";
import { setClosingDay } from "./actions";

/** The day a card's statement closes, saved as soon as it's picked. */
export function ClosingDay({ accountId, name, value }: { accountId: string; name: string; value: number | null }) {
  const id = useId();
  const [, start] = useTransition();
  const [shown, setShown] = useOptimistic(value);
  const pick = (day: number | null) =>
    start(async () => {
      setShown(day);
      const r = await setClosingDay(accountId, day);
      if (!r.ok) toast({ message: r.error, tone: "error" });
    });
  return (
    <Group title={name} id={`${id}-card`} note={shown === null ? "It’s the closing date on your statement." : "Turn it off if nobody pays this card back any more. What you left out is kept."}>
      <FieldRow label="Closes on the" htmlFor={id}>
        <select id={id} className={`${fieldInput} field`} value={shown ?? ""} onChange={(e) => pick(e.target.value ? Number(e.target.value) : null)}>
          <option value="">{value === null ? "Pick a day" : "Off"}</option>
          {Array.from({ length: 31 }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {nth(n)}
            </option>
          ))}
        </select>
      </FieldRow>
    </Group>
  );
}
