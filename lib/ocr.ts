import { spawn } from "node:child_process";
import sharp from "sharp";

/**
 * Local OCR with the Tesseract binary (installed in the Docker image). Used
 * only when Claude is unavailable, so a receipt still gets a provisional
 * merchant/date/total instead of sitting empty.
 *
 * Returns null when tesseract isn't installed (e.g. a dev machine).
 */
export async function ocrImage(image: Buffer, timeoutMs = 60_000): Promise<string | null> {
  // Grayscale, stretch contrast, and make sure small print has enough pixels.
  const meta = await sharp(image).metadata();
  const prepared = await sharp(image)
    .grayscale()
    .normalise()
    .resize({ width: Math.max(meta.width ?? 0, 1600), withoutEnlargement: false })
    .sharpen()
    .png()
    .toBuffer();

  return new Promise((resolve, reject) => {
    // psm 4: a single column of text of variable sizes — how receipts look.
    const child = spawn("tesseract", ["stdin", "stdout", "-l", "eng", "--psm", "4"], { stdio: ["pipe", "pipe", "pipe"] });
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
