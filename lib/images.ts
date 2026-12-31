import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { Worker } from "node:worker_threads";
import sharp, { type Sharp } from "sharp";

const run = promisify(execFile);

export type SniffedType = "jpeg" | "png" | "webp" | "gif" | "heic" | "avif" | "tiff" | "pdf";

/** Identify a file by its magic bytes; the client's MIME type and name are never trusted. */
export function sniff(buf: Buffer): SniffedType | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "webp";
  if (buf.toString("ascii", 0, 3) === "GIF") return "gif";
  if (buf.toString("ascii", 0, 5) === "%PDF-") return "pdf";
  if ((buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a) || (buf[0] === 0x4d && buf[1] === 0x4d && buf[3] === 0x2a)) return "tiff";
  if (buf.toString("ascii", 4, 8) === "ftyp") {
    // What it is, then what else it can be read as: an AVIF may say "mif1" first, like some HEICs.
    const brands = buf.toString("ascii", 8, 40);
    if (/avi[fs]/.test(brands)) return "avif";
    if (["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(brands.slice(0, 4))) return "heic";
  }
  return null;
}

export function sha256(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

export const MIME: Record<SniffedType, string> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  avif: "image/avif",
  tiff: "image/tiff",
  pdf: "application/pdf",
};

export const EXT: Record<SniffedType, string> = {
  jpeg: "jpg",
  png: "png",
  webp: "webp",
  gif: "gif",
  heic: "heic",
  avif: "avif",
  tiff: "tiff",
  pdf: "pdf",
};

const SAFE = { failOn: "none", limitInputPixels: 120_000_000 } as const;

/**
 * Opens an iPhone's photo (HEIC) in a thread of its own: it takes seconds, and
 * nobody else should have to wait for them. The memory, hundreds of MB for a
 * big one, goes back when it's done. The build can't see which package this
 * needs, so next.config.ts says it.
 */
const OPEN_HEIC = `const { parentPort, workerData } = require("node:worker_threads");
require("heic-decode")({ buffer: workerData }).then((p) => parentPort.postMessage(p, [p.data.buffer]));`;
const openHeic = (buf: Buffer) =>
  new Promise<{ width: number; height: number; data: Uint8ClampedArray }>((done, fail) => {
    const thread = new Worker(OPEN_HEIC, { eval: true, workerData: buf });
    const tooLong = setTimeout(() => void thread.terminate(), 60_000);
    thread.once("message", done).once("error", fail);
    thread.once("exit", () => {
      clearTimeout(tooLong);
      fail(new Error("no picture came out of it"));
    });
  });

/** A photo, ready to work with. sharp can say how big a HEIC is, but has nothing to open one with. */
async function open(buf: Buffer, type: SniffedType): Promise<Sharp> {
  if (type !== "heic") return sharp(buf, SAFE);
  const { width, height } = await sharp(buf).metadata();
  if (width * height > SAFE.limitInputPixels) throw new Error(`${width} x ${height} is too large`);
  const p = await openHeic(buf);
  return sharp(p.data, { ...SAFE, raw: { width: p.width, height: p.height, channels: 4 } });
}

export interface ProcessedImage {
  display: Buffer; // ≤2000px long edge JPEG, EXIF stripped, auto-rotated
  thumb: Buffer; // 480px wide JPEG
  width: number;
  height: number;
  /** The long side of the photo as it came, in pixels. */
  longSide: number;
  dhash: string;
}

/**
 * Normalise a photo: honour EXIF orientation, then re-encode WITHOUT metadata
 * (sharp drops EXIF/GPS unless asked to keep it), so neither the copy we show
 * nor the copy Claude sees carries location data.
 */
export async function processImage(buf: Buffer, type: SniffedType): Promise<ProcessedImage> {
  try {
    const photo = await open(buf, type);
    const asItCame = await photo.metadata();
    const display = await photo
      .rotate()
      .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 84, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    const thumb = await sharp(display.data).resize({ width: 480, withoutEnlargement: true }).jpeg({ quality: 76, mozjpeg: true }).toBuffer();
    return {
      display: display.data,
      thumb,
      width: display.info.width,
      height: display.info.height,
      longSide: Math.max(asItCame.width, asItCame.height),
      dhash: await dHash(display.data),
    };
  } catch (err) {
    // People only hear that it couldn't be opened. Why is for the log.
    console.error(`Couldn't open a ${type} of ${buf.length} bytes:`, err);
    throw err;
  }
}

/** The whole photo the right way up as raw pixels, at most `max` on its long side, so a huge one can't use up the memory. */
export async function uprightPixels(buf: Buffer, type: SniffedType, max = 6500): Promise<{ data: Buffer; width: number; height: number; channels: number }> {
  const { data, info } = await (await open(buf, type))
    .rotate()
    .resize({ width: max, height: max, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .toColourspace("srgb")
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels };
}

export const pixelsToJpeg = (p: { data: Uint8Array; width: number; height: number }, channels: number): Promise<Buffer> =>
  sharp(p.data, { raw: { width: p.width, height: p.height, channels: channels as 1 | 3 } })
    .jpeg({ quality: 92 })
    .toBuffer();

/** 64-bit difference hash: robust to rescaling and recompression, cheap to compare. */
export async function dHash(buf: Buffer): Promise<string> {
  const { data } = await sharp(buf).greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
  let bits = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const left = data[y * 9 + x]!;
      const right = data[y * 9 + x + 1]!;
      bits = (bits << 1n) | (left > right ? 1n : 0n);
    }
  }
  return bits.toString(16).padStart(16, "0");
}

export function hammingHex(a: string, b: string): number {
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let n = 0;
  while (x) {
    n += Number(x & 1n);
    x >>= 1n;
  }
  return n;
}

/**
 * Images for Claude. Claude downsizes anything over ~1.15 megapixels, which
 * makes the small print on a long receipt unreadable. So a tall receipt is cut
 * into overlapping top-to-bottom tiles that each stay under the limit at full
 * width; a normal one is sent whole.
 */
export async function aiTiles(display: Buffer, opts: { maxPixels?: number; maxTiles?: number } = {}): Promise<Buffer[]> {
  const maxPixels = opts.maxPixels ?? 1_150_000;
  const maxTiles = opts.maxTiles ?? 4;
  const img = sharp(display);
  const { width = 0, height = 0 } = await img.metadata();
  if (!width || !height) return [display];

  // Target width: legible but not wasteful (receipts are narrow). For a very
  // long receipt, narrow it just enough that it fits in maxTiles tiles.
  const fitW = Math.floor(Math.sqrt((maxTiles * maxPixels * 0.88 * width) / height));
  const targetW = Math.max(1, Math.min(width, 1100, fitW));
  const scaledH = Math.max(1, Math.round(height * (targetW / width)));
  const tileH = Math.max(1, Math.floor(maxPixels / targetW));

  if (scaledH <= tileH * 1.15) {
    return [await sharp(display).resize({ width: targetW }).jpeg({ quality: 85 }).toBuffer()];
  }

  const resized = await sharp(display).resize({ width: targetW }).jpeg({ quality: 90 }).toBuffer();
  const overlap = Math.round(tileH * 0.08);
  const step = tileH - overlap;
  const count = Math.min(maxTiles, Math.max(1, Math.ceil((scaledH - overlap) / step)));
  const tiles: Buffer[] = [];
  for (let i = 0; i < count; i++) {
    const top = i === count - 1 ? Math.max(0, scaledH - tileH) : i * step;
    const h = Math.min(tileH, scaledH - top);
    tiles.push(await sharp(resized).extract({ left: 0, top, width: targetW, height: h }).jpeg({ quality: 85 }).toBuffer());
  }
  return tiles;
}

/** Rasterise PDF pages with poppler's pdftoppm (present in the Docker image). */
export async function pdfToImages(pdf: Buffer, maxPages = 5): Promise<Buffer[]> {
  const dir = await mkdtemp(path.join(tmpdir(), "rt-pdf-"));
  try {
    const src = path.join(dir, "in.pdf");
    await writeFile(src, pdf);
    await run("pdftoppm", ["-r", "150", "-jpeg", "-jpegopt", "quality=88", "-f", "1", "-l", String(maxPages), src, path.join(dir, "p")], {
      timeout: 60_000,
    });
    const files = (await readdir(dir)).filter((f) => f.startsWith("p") && f.endsWith(".jpg")).sort();
    return Promise.all(files.map((f) => readFile(path.join(dir, f))));
  } catch {
    return [];
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The PDF's text layer (e-receipts usually have one). Empty string if none. */
export async function pdfText(pdf: Buffer): Promise<string> {
  try {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const doc = await getDocumentProxy(new Uint8Array(pdf));
    const { text } = await extractText(doc, { mergePages: true });
    return (Array.isArray(text) ? text.join("\n") : text).trim();
  } catch {
    return "";
  }
}
