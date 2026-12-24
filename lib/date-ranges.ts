/** The stretches of time people look back over, as whole months and years. */
export interface DateRange {
  label: string;
  from: string;
  to: string;
}

export function quickRanges(today: string): DateRange[] {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const whole = (label: string, y: number, m: number): DateRange => {
    const from = `${y}-${String(m).padStart(2, "0")}`;
    return { label, from: `${from}-01`, to: `${from}-${new Date(Date.UTC(y, m, 0)).getUTCDate()}` };
  };
  return [
    whole("This month", year, month),
    month === 1 ? whole("Last month", year - 1, 12) : whole("Last month", year, month - 1),
    { label: "This year", from: `${year}-01-01`, to: `${year}-12-31` },
    { label: "Last year", from: `${year - 1}-01-01`, to: `${year - 1}-12-31` },
  ];
}

export const rangeOf = (from: string | undefined, to: string | undefined, today: string): DateRange | undefined => quickRanges(today).find((r) => r.from === from && r.to === to);
