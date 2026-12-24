import { spawn } from "node:child_process";
import sharp, { type Sharp } from "sharp";

/**
 * Local OCR with the Tesseract binary (installed in the Docker image). Used
 * when Claude is unavailable, so a receipt still gets a provisional
 * merchant/date/total instead of sitting empty.
 *
 * Returns null when tesseract isn't installed (e.g. a dev machine).
 */
export async function ocrImage(image: Buffer, timeoutMs = 60_000): Promise<string | null> {
  // Make sure small print has enough pixels.
  const { width } = await sharp(image).metadata();
  return tesseract(await legible(sharp(image), Math.max(width ?? 0, 1600)), [], timeoutMs);
}

/** A word as it stands on the picture, in the picture's pixels. */
export interface Word {
  text: string;
  /** Words with the same one are on a line together. */
  line: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Every word and where it is, on a part of a picture. Null when tesseract isn't installed. */
export async function ocrWords(image: Buffer, part: { left: number; top: number; width: number; height: number }, size = 1000, timeoutMs = 10_000): Promise<Word[] | null> {
  // A receipt has some 40 letters to a line: at 1000px across they're the size Tesseract reads best, and it's quick.
  const scale = size / part.width;
  const tsv = await tesseract(await legible(sharp(image).extract(part), size), ["tsv"], timeoutMs);
  if (tsv === null) return null;
  return tsv.split("\n").flatMap((line) => {
    const f = line.split("\t");
    const text = f[11]?.trim();
    if (f[0] !== "5" || !text) return []; // 5: a word; the rest are blocks and lines
    const [x, y, w, h] = f.slice(6, 10).map((n) => Number(n) / scale) as [number, number, number, number];
    return [{ text, line: f.slice(2, 5).join("."), x: part.left + x, y: part.top + y, w, h }];
  });
}

/** Grayscale, with the contrast stretched. */
const legible = (picture: Sharp, width: number): Promise<Buffer> => picture.grayscale().normalise().resize({ width, withoutEnlargement: false }).sharpen().png().toBuffer();

function tesseract(prepared: Buffer, output: string[], timeoutMs: number): Promise<string | null> {
  return new Promise((resolve, reject) => {
    // psm 6: one block of text, so an amount stays on the line it belongs to. As a column of text (4), whatever is across a wide gap goes missing, and on a receipt that's every price.
    const child = spawn("tesseract", ["stdin", "stdout", "-l", "eng", "--psm", "6", ...output], { stdio: ["pipe", "pipe", "pipe"] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.stdout.on("data", (c: Buffer) => out.push(c));
    child.stderr.on("data", (c: Buffer) => err.push(c));
    child.on("error", (e: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      if (e.code === "ENOENT") resolve(null);
      else reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(out).toString("utf8"));
      else reject(new Error(`tesseract exited ${code}: ${Buffer.concat(err).toString("utf8").slice(0, 300)}`));
    });
    child.stdin.on("error", () => {}); // EPIPE if tesseract dies early; 'close' reports it
    child.stdin.end(prepared);
  });
}
