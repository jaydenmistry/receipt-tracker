import { z } from "zod";
import type { PhotoSplit } from "@/lib/db/schema";
import { isUsable, MAX_RECEIPTS, type Outline } from "./quad";

const n = z.number().min(0).max(1);
const Outlines = z
  .array(z.object({ q: z.array(z.tuple([n, n])).length(4), problem: z.enum(["blurry", "cut_off", "covered"]).nullable(), retake: z.string().uuid().nullable() }))
  .min(1)
  .max(MAX_RECEIPTS);

/** Outlines as the screen sends them, or null if one of them can't be cut out. */
export function parseOutlines(raw: unknown): Outline[] | null {
  const x = Outlines.safeParse(raw);
  if (!x.success) return null;
  const list = x.data as unknown as Outline[];
  return list.every((o) => isUsable(o.q)) ? list : null;
}

/** How they're kept: where they are, and beside that what else is known about each. */
export const store = (list: readonly Outline[]) => ({ found: list.map((x) => x.q), details: list.map(({ problem, retake }) => ({ problem, retake })) });
export const outlinesOf = (s: Pick<PhotoSplit, "found" | "details">): Outline[] => s.found.map((q, i) => ({ q, problem: s.details[i]?.problem ?? null, retake: s.details[i]?.retake ?? null }));
