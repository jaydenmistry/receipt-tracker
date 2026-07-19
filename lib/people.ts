import { sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/** Distinct, accessible person colours (light & dark mode safe). */
export const PERSON_COLORS = [
  "#0f766e", // teal
  "#7c3aed", // violet
  "#c2410c", // orange
  "#2563eb", // blue
  "#be185d", // pink
  "#4d7c0f", // lime
  "#a16207", // amber
  "#0e7490", // cyan
];

export async function pickUserColor(): Promise<string> {
  const used = await db
    .select({ color: schema.user.color, n: sql<number>`count(*)::int` })
    .from(schema.user)
    .groupBy(schema.user.color);
  const counts = new Map(used.map((u) => [u.color, u.n]));
  let best = PERSON_COLORS[0]!;
  let bestN = Number.POSITIVE_INFINITY;
  for (const c of PERSON_COLORS) {
    const n = counts.get(c) ?? 0;
    if (n < bestN) {
      best = c;
      bestN = n;
    }
  }
  return best;
}
