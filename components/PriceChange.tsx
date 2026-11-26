import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { money } from "@/lib/format";

/** How a price moved since the visit before: an arrow and words, never colour alone. */
export function PriceChange({ cents }: { cents: number | null }) {
  if (cents === null) return null;
  if (cents === 0) return <>same as last time</>;
  const Icon = cents > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span>
      <Icon size={13} className="mr-0.5 mb-0.5 inline" aria-hidden />
      {money(Math.abs(cents))} {cents > 0 ? "more" : "less"} than last time
    </span>
  );
}
