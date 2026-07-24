import { createReadStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/lib/env";

/**
 * Receipt files on the uploads volume. Keys are server-generated relative
 * paths ("2026/12/<receiptId>/p1-original.jpg"); resolveKey refuses anything
 * that would escape the root, so a corrupted row can never read /etc/passwd.
 */

export function uploadRoot(): string {
  return path.resolve(env.uploadDir);
}

export function resolveKey(key: string): string {
  if (!key || key.includes("\0") || path.isAbsolute(key)) throw new Error("invalid storage key");
  const root = uploadRoot();
  const full = path.resolve(root, key);
  if (full !== root && !full.startsWith(root + path.sep)) throw new Error("storage key escapes root");
  return full;
}

export function receiptDir(receiptId: string, when = new Date()): string {
  const y = when.getUTCFullYear();
  const m = String(when.getUTCMonth() + 1).padStart(2, "0");
  return `${y}/${m}/${receiptId}`;
}

/** Atomic write: temp file + rename, so a crash never leaves a half file. */
export async function putFile(key: string, data: Buffer): Promise<void> {
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  const tmp = `${full}.partial-${process.pid}-${Date.now()}`;
  await writeFile(tmp, data, { mode: 0o640 });
  await rename(tmp, full);
}

export async function getFile(key: string): Promise<Buffer> {
  return readFile(resolveKey(key));
}

export async function fileSize(key: string): Promise<number | null> {
  try {
    return (await stat(resolveKey(key))).size;
  } catch {
    return null;
  }
}

export function streamFile(key: string) {
  return createReadStream(resolveKey(key));
}

export async function removeDir(dirKey: string): Promise<void> {
  await rm(resolveKey(dirKey), { recursive: true, force: true });
}
