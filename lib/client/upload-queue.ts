"use client";

/**
 * Receipts captured with no connection wait in IndexedDB (files included)
 * and upload when the app is next open and online. Each entry remembers who
 * captured it, so it only ever uploads under that person's sign-in.
 */

export interface QueuedUpload {
  id: string;
  userId: string;
  createdAt: number;
  files: File[];
  fields: Record<string, string>;
  attempts: number;
  lastError?: string;
}

const DB_NAME = "rt-uploads";
const STORE = "queue";
export const QUEUE_EVENT = "rt-upload-queue";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

function changed() {
  window.dispatchEvent(new Event(QUEUE_EVENT));
}

/** Gives back its id in the queue. */
export async function queueUpload(item: Pick<QueuedUpload, "userId" | "files" | "fields">): Promise<string> {
  const entry: QueuedUpload = { ...item, id: crypto.randomUUID(), createdAt: Date.now(), attempts: 0 };
  await tx("readwrite", (s) => s.put(entry));
  // Ask the browser not to evict it under storage pressure. Best effort.
  await navigator.storage?.persist?.().catch(() => false);
  changed();
  return entry.id;
}

export async function listUploads(userId: string): Promise<QueuedUpload[]> {
  const all = await tx<QueuedUpload[]>("readonly", (s) => s.getAll() as IDBRequest<QueuedUpload[]>);
  return all.filter((u) => u.userId === userId).sort((a, b) => a.createdAt - b.createdAt);
}

async function removeUpload(id: string) {
  await tx("readwrite", (s) => s.delete(id));
}

async function saveUpload(u: QueuedUpload) {
  await tx("readwrite", (s) => s.put(u));
}

export interface FlushResult {
  uploaded: number;
  /** The receipts they became. */
  receiptIds: string[];
  /** No longer in the queue: uploaded, or the server won't have them. */
  gone: string[];
  rejected: { names: string; error: string }[];
  remaining: number;
  stoppedBy?: "offline" | "signed-out";
}

/** Upload this person's queued receipts, oldest first. Stops at the first network failure. */
export async function flushUploads(userId: string): Promise<FlushResult> {
  const result: FlushResult = { uploaded: 0, receiptIds: [], gone: [], rejected: [], remaining: 0 };
  const items = await listUploads(userId);
  for (const [i, item] of items.entries()) {
    const form = new FormData();
    for (const f of item.files) form.append("files", f, f.name);
    for (const [k, v] of Object.entries(item.fields)) form.append(k, v);
    let res: Response;
    try {
      res = await fetch("/api/receipts", { method: "POST", body: form, credentials: "same-origin" });
    } catch {
      result.stoppedBy = "offline";
      result.remaining = items.length - i;
      break;
    }
    if (res.status === 401) {
      result.stoppedBy = "signed-out";
      result.remaining = items.length - i;
      break;
    }
    if (res.ok) {
      const body = (await res.json().catch(() => null)) as { receipts?: { id?: string; duplicate?: boolean }[] } | null;
      result.uploaded += 1;
      result.receiptIds.push(...(body?.receipts ?? []).flatMap((r) => (r.id && !r.duplicate ? [r.id] : [])));
      result.gone.push(item.id);
      await removeUpload(item.id);
    } else if (res.status >= 400 && res.status < 500) {
      // The server won't take it (bad file type, too big): retrying won't help.
      const body = (await res.json().catch(() => null)) as { error?: string; receipts?: { error?: string }[] } | null;
      const error = body?.receipts?.map((r) => r.error).filter(Boolean).join(" ") || body?.error || `Upload refused (${res.status}).`;
      result.rejected.push({ names: item.files.map((f) => f.name).join(", "), error });
      result.gone.push(item.id);
      await removeUpload(item.id);
    } else {
      await saveUpload({ ...item, attempts: item.attempts + 1, lastError: `Server error ${res.status}` });
      result.remaining += 1;
    }
  }
  changed();
  return result;
}
