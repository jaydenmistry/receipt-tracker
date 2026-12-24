/** A check mark that draws itself, for the few things worth finishing: a receipt filed, nothing left to check, nobody owing anyone. `after`: how long it waits, in ms. */
export function DrawnCheck({ className = "size-12", ring = false, after = 0, still = false }: { className?: string; ring?: boolean; after?: number; /** It was done already: just there, not drawn. */ still?: boolean }) {
  const draw = (ms: number) => (still ? {} : { className: "check-draws", style: { animationDelay: `${ms}ms` } });
  return (
    <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ring && <circle cx={12} cy={12} r={10} pathLength={1} strokeWidth={2} transform="rotate(-90 12 12)" {...draw(after)} />}
      <path d={ring ? "M7.5 12.4l3 3 6-6.4" : "M5 12.5l4.5 4.5L19 7.5"} pathLength={1} strokeWidth={ring ? 2 : 3} {...draw(ring ? after + 240 : after)} />
    </svg>
  );
}
