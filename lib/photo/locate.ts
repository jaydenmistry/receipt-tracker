import sharp from "sharp";
import { ocrWords } from "@/lib/ocr";
import { getFile } from "@/lib/storage";
import { type Box, findPaper } from "./paper";
import { aroundText, spotTotal } from "./spot";

/** Longer than this many times its width, a receipt never has its total near the top. */
const LONG = 2.2;
const REMEMBERED = 200;
const MOST_WAITING = 4;

/** Shares of the photo. */
export interface Located {
  /** Where the total is printed. */
  spot: Box | null;
  /** Where the receipt is, if only its print could tell. */
  text: Box | null;
}
const NOTHING: Located = { spot: null, text: null };

const known = new Map<string, Promise<Located>>();
let line: Promise<unknown> = Promise.resolve();
let waiting = 0;

/**
 * Where the total is printed on a photo. Nothing: it wasn't found, or
 * there's no way to look here (no Tesseract). It keeps a processor
 * busy for a second or two, so one photo at a time, and nobody waits in a long
 * line: the question it's for can be answered without.
 */
export function locateTotal(displayKey: string, cents: number | null): Promise<Located> {
  const key = `${displayKey} ${cents}`;
  const had = known.get(key);
  if (had) return had;
  if (waiting >= MOST_WAITING) return Promise.resolve(NOTHING);
  waiting++;
  const looked = line
    .then(() => look(displayKey, cents))
    .catch((err: unknown) => {
      console.error("Looking for a total:", err);
      return NOTHING;
    })
    .finally(() => waiting--);
  line = looked;
  known.set(key, looked);
  if (known.size > REMEMBERED) known.delete(known.keys().next().value!);
  return looked;
}

async function look(displayKey: string, cents: number | null): Promise<Located> {
  const image = await getFile(displayKey);
  const { width, height } = await sharp(image).metadata();
  const { data, info } = await sharp(image).resize({ width: 200, height: 200, fit: "inside" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const sheet = findPaper(data, info.width, info.height, info.channels);
  const paper = sheet ?? { x: 0, y: 0, w: 1, h: 1 };
  const part = { left: Math.floor(paper.x * width), top: Math.floor(paper.y * height), width: Math.floor(paper.w * width), height: Math.floor(paper.h * height) };
  if (part.height > part.width * LONG) {
    const skip = Math.floor(part.height * 0.35);
    part.top += skip;
    part.height -= skip;
  }
  // All of a white table is looked at, so its print is small: that takes more pixels.
  const words = await ocrWords(image, part, sheet ? 1000 : 1700);
  if (!words) return NOTHING;
  const share = (at: Box | null): Box | null => {
    if (!at) return null;
    const [x, y] = [Math.max(0, at.x / width), Math.max(0, at.y / height)];
    return { x, y, w: Math.min(1, (at.x + at.w) / width) - x, h: Math.min(1, (at.y + at.h) / height) - y };
  };
  return { spot: share(spotTotal(words, cents)), text: sheet ? null : share(aroundText(words)) };
}
