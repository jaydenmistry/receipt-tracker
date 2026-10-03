import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { backupProblem, readBackupStatus } = await import("@/lib/backups");

const now = new Date("2026-12-20T12:00:00Z");
const good = {
  lastRunAt: "2026-12-20T08:15:00Z",
  lastRunOk: true,
  lastSuccessAt: "2026-12-20T08:15:00Z",
  lastError: null,
  dumpBytes: 1000,
  dumps: 3,
  photos: 10,
  lastRestoreCheckAt: "2026-12-18T08:15:00Z",
  lastRestoreCheckOk: true,
  restoreCheckNote: null,
};

describe("backup status", () => {
  it("reads what backup.sh writes, including quoted numbers", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "rt-backup-"));
    await writeFile(path.join(dir, "status.json"), '{\n  "lastRunOk": true,\n  "dumps": "12",\n  "lastError": "",\n  "lastRestoreCheckOk": "false"\n}\n');
    const s = await readBackupStatus(dir);
    expect(s).toMatchObject({ lastRunOk: true, dumps: 12, lastError: null, lastRestoreCheckOk: false, photos: null });
  });
  it("is null when there's no status file", async () => {
    expect(await readBackupStatus(path.join(tmpdir(), "rt-nope-" + Date.now()))).toBeNull();
    expect(await readBackupStatus(undefined)).toBeNull();
  });
  it("finds the problem", () => {
    expect(backupProblem(good, now)).toBeNull();
    expect(backupProblem(null, now)).toMatch(/No backup/);
    expect(backupProblem({ ...good, lastRunOk: false, lastError: "disk full" }, now)).toBe("The last backup failed: disk full");
    expect(backupProblem({ ...good, lastSuccessAt: "2026-12-18T12:00:00Z" }, now)).toBe("The last good backup was 2 days ago.");
    expect(backupProblem({ ...good, lastSuccessAt: "2026-12-18T22:00:00Z" }, now)).toBe("The last good backup was 38 hours ago.");
    expect(backupProblem({ ...good, lastRestoreCheckOk: false, restoreCheckNote: "receipts 3 vs 4" }, now)).toBe("The weekly restore test failed: receipts 3 vs 4");
  });
});
