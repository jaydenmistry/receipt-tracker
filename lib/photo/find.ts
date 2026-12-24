import "server-only";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { AiError, getAiClient } from "@/lib/ai";
import { findProblem } from "@/lib/ai/problem";
import { FIND_SYSTEM, findInstructions } from "@/lib/ai/prompt";
import { findJsonSchema, FindSchema } from "@/lib/ai/schema";
import { noteAiError, noteAiSuccess } from "@/lib/ai/status";
import { db, schema } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { getFile } from "@/lib/storage";
import { store } from "./outlines";
import { grow, type Outline, type Quad, tidy } from "./quad";

/** Big enough to place a corner within a few pixels of the full photo, small enough that Claude doesn't shrink it. */
const LOOK_AT = 1500;

async function look(display: Buffer): Promise<{ found: Outline[]; problem: string | null }> {
  try {
    const client = await getAiClient();
    if (!client) return { found: [], problem: "off" };
    const until = await getSetting("aiLimitedUntil");
    if (until && new Date(until) > new Date()) return { found: [], problem: "limit" };

    const { data, info } = await sharp(display).resize({ width: LOOK_AT, height: LOOK_AT, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer({ resolveWithObject: true });
    const res = await client.run({ system: FIND_SYSTEM, images: [{ data, mediaType: "image/jpeg" }], text: findInstructions(info.width, info.height), jsonSchema: findJsonSchema() });
    const parsed = FindSchema.safeParse(res.output);
    if (!parsed.success) throw new AiError("BadOutput", "Claude's answer didn't match the schema.");
    await noteAiSuccess();
    const at = (p: { x: number; y: number }) => [p.x / info.width, p.y / info.height] as const;
    const outlines = parsed.data.receipts.map((r): Outline => ({ q: [at(r.top_left), at(r.top_right), at(r.bottom_right), at(r.bottom_left)] satisfies Quad, problem: r.problem, retake: null }));
    return { found: tidy(outlines).map((x) => ({ ...x, q: grow(x.q) })), problem: null };
  } catch (err) {
    console.error(err);
    await noteAiError(err);
    return { found: [], problem: findProblem(err) };
  }
}

/** Somebody is waiting on the screen for this, so it never retries later: whatever goes wrong, they try again or draw the outlines themselves. */
export async function runFind(splitId: string): Promise<void> {
  const s = schema.photoSplits;
  const [split] = await db.select().from(s).where(and(eq(s.id, splitId), eq(s.status, "finding")));
  if (!split) return;
  const { found, problem } = await look(await getFile(split.displayKey));
  // They may have started drawing meanwhile: leave that alone.
  await db.update(s).set({ status: "ready", ...store(found), problem }).where(and(eq(s.id, splitId), eq(s.status, "finding")));
}
