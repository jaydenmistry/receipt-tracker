import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/lib/env";

/** What scripts/backup.sh writes to $BACKUP_DIR/status.json after every run. */
export interface BackupStatus {
  lastRunAt: string | null;
  lastRunOk: boolean | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  dumpBytes: number | null;
  dumps: number | null;
  photos: number | null;
  lastRestoreCheckAt: string | null;
  lastRestoreCheckOk: boolean | null;
  restoreCheckNote: string | null;
}

const STALE_HOURS = 36;

function str(v: unknown): string | null {
  return typeof v === "string" && v !== "" ? v : null;
}
function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}
function bool(v: unknown): boolean | null {
  if (typeof v === "boolean") return v;
  if (v === "true") return true;
  if (v === "false") return false;
  return null;
}

/** null when backups aren't set up here (no BACKUP_DIR) or haven't run yet. */
export async function readBackupStatus(dir = env.backupDir): Promise<BackupStatus | null> {
  if (!dir) return null;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(await readFile(path.join(dir, "status.json"), "utf8"));
  } catch {
    return null;
  }
  return {
    lastRunAt: str(raw.lastRunAt),
    lastRunOk: bool(raw.lastRunOk),
    lastSuccessAt: str(raw.lastSuccessAt),
    lastError: str(raw.lastError),
    dumpBytes: num(raw.dumpBytes),
    dumps: num(raw.dumps),
    photos: num(raw.photos),
    lastRestoreCheckAt: str(raw.lastRestoreCheckAt),
    lastRestoreCheckOk: bool(raw.lastRestoreCheckOk),
    restoreCheckNote: str(raw.restoreCheckNote),
  };
}

/** One sentence about what's wrong, or null when backups look healthy. */
export function backupProblem(s: BackupStatus | null, now = new Date()): string | null {
  if (!s) return "No backup has run yet.";
  if (s.lastRunOk === false) return `The last backup failed${s.lastError ? `: ${s.lastError}` : "."}`;
  const last = s.lastSuccessAt ? new Date(s.lastSuccessAt) : null;
  if (!last || Number.isNaN(last.getTime())) return "No backup has finished yet.";
  const hours = (now.getTime() - last.getTime()) / 3_600_000;
  if (hours > STALE_HOURS) return `The last good backup was ${Math.floor(hours / 24) >= 2 ? `${Math.floor(hours / 24)} days` : `${Math.round(hours)} hours`} ago.`;
  if (s.lastRestoreCheckOk === false) return `The weekly restore test failed${s.restoreCheckNote ? `: ${s.restoreCheckNote}` : "."}`;
  return null;
}
