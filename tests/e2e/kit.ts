import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { Page } from "playwright/test";
import sharp from "sharp";
import { e2eEnv } from "./env.mjs";
import { sql } from "./helpers";

/** What the tests of returns share (send-backs.spec.ts, send-backs-more.spec.ts), and the worker's jobs for anyone. */

/** The worker's jobs (worker.ts), in one process for a whole file: starting one takes seconds. */
export function startWorker() {
  const child = spawn(process.execPath, ["--conditions=react-server", "--import", "tsx", "tests/e2e/worker.ts"], { env: e2eEnv, stdio: ["pipe", "pipe", "inherit"] });
  const said = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  return {
    async run(...job: [string, string?, object?]): Promise<string> {
      child.stdin.write(`${JSON.stringify(job)}\n`);
      // What the app's own code logs comes out in between.
      for (;;) {
        const { value, done } = (await said.next()) as { value?: string; done?: boolean };
        if (done || value === undefined) throw new Error("the worker stopped");
        if (!/^\{"ok":/.test(value)) continue;
        const answer = JSON.parse(value) as { ok: boolean; said: string };
        if (!answer.ok) throw new Error(answer.said);
        return answer.said;
      }
    },
    stop: () => void child.stdin.end(),
  };
}

export const shot = (page: Page, name: string, fullPage = true) => page.waitForTimeout(450).then(() => page.screenshot({ path: `data/e2e/shots/${name}.png`, fullPage }));

/** A made-up paper on a table: a whole sheet for a slip, a narrow strip for what a till prints. */
function paper(lines: string[], w = 850, h = 1100) {
  const text = lines.map((l, i) => `<text x="${w * 0.1}" y="${h * 0.14 + i * 46}" font-size="${i ? 26 : 38}" font-weight="${i ? 400 : 700}" font-family="sans-serif" fill="#222">${l}</text>`).join("");
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w + 120}" height="${h + 120}"><rect width="100%" height="100%" fill="#8b6f5a"/><rect x="60" y="60" width="${w}" height="${h}" fill="#fbfaf7"/><g transform="translate(60 60)">${text}</g></svg>`)).jpeg().toBuffer();
}
const file = (buffer: Buffer) => ({ name: "photo.jpg", mimeType: "image/jpeg", buffer });
/** `n` makes each one another picture: the same one twice is the same thing. */
export const slipPhoto = async (n: string) => file(await paper(["Return Summary Card", "Send by soon", "Heavy duty table protector pad", `RMA ID: ${n}`]));
export const tillPhoto = async (n: string) => file(await paper(["PARCEL COUNTER", `Return received ${n}`, "Keep this receipt"], 420, 900));

export const day = async (n: number) => (await sql<{ d: string }>("select to_char(current_date + $1::int, 'FMMon FMDD') d", [n]))[0]!.d;
export const iso = async (n: number) => (await sql<{ d: string }>("select (current_date + $1::int)::text d", [n]))[0]!.d;

type Row = { dropped_on: string | null; outcome: string | null; expected_cents: number | null; refunded_cents: number | null; quiet_until: string | null; files: string[] };
export const returnRow = async (id: string) => (await sql<Row>("select dropped_on::text, outcome, expected_cents, refunded_cents, quiet_until::text, array(select kind from send_back_files f where f.send_back_id = s.id order by kind) files from send_backs s where id = $1", [id]))[0]!;

export const lastReceipt = async (email: string) => (await sql<{ id: string }>(`select r.id from receipts r join "user" u on u.id = r.uploaded_by_id where u.email = $1 order by r.created_at desc limit 1`, [email]))[0]!.id;

/** One that was typed in, and is private: others' tests have no use for it on their Home. */
export async function typedReturn(email: string, what: string, over: { store?: string; sendBy?: number } = {}) {
  const [x] = await sql<{ id: string }>(
    `insert into send_backs (store, items, send_by, added_by_id, visibility) select $2, jsonb_build_array(jsonb_build_object('name', $3::text, 'quantity', 1)), current_date + $4::int, id, 'private' from "user" where email = $1 returning id`,
    [email, over.store ?? "Amazon", what, over.sendBy ?? null],
  );
  return x!.id;
}

export async function forgetReturns(email: string) {
  const who = `(select id from "user" where email = '${email}')`;
  for (const [table, column] of [["send_backs", "added_by_id"], ["receipts", "uploaded_by_id"], ["bank_accounts", "added_by_id"]]) await sql(`delete from ${table} where ${column} = ${who}`);
}
