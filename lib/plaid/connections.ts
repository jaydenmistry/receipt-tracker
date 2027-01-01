import "server-only";
import { and, asc, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { OfferedAccount } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { cardsChanged } from "@/lib/receipts/changed";
import { addDays } from "@/lib/receipts/derive";
import { todayIso } from "@/lib/receipts/extract";
import { attach, offer, sameAccount } from "./accounts";
import { createLink, exchange, getAccounts, getLink, PlaidError, removeItem } from "./client";
import { open, seal } from "./secret";
import { syncSoon } from "./sync";

const k = schema.bankConnections;
const l = schema.bankLinks;
const a = schema.bankAccounts;

function config() {
  const cfg = env.plaid;
  if (!cfg) throw new PlaidError("NOT_SET_UP", "Plaid keys are missing on the server.");
  return cfg;
}

export interface ConnectionView {
  id: string;
  bank: string;
  status: "setup" | "ok" | "login";
  syncedAt: Date | null;
  problem: string | null;
  accounts: { id: string; name: string }[];
  /** Cards there that are new, and wait for an answer. */
  newCards: number;
  /** Connected to have refunds noticed. */
  forRefunds: boolean;
}

/** Set up, with something new to answer. */
const hasNew = and(ne(k.status, "setup"), sql`jsonb_array_length(${k.offered}) > 0`)!;

export async function listConnections(userId: string): Promise<ConnectionView[]> {
  const rows = await db.select().from(k).where(eq(k.userId, userId)).orderBy(asc(k.createdAt));
  const accounts = rows.length ? await db.select({ id: a.id, name: a.name, connectionId: a.connectionId }).from(a).where(inArray(a.connectionId, rows.map((r) => r.id))).orderBy(asc(a.createdAt)) : [];
  return rows.map((r) => ({ id: r.id, bank: r.bank, status: r.status as ConnectionView["status"], syncedAt: r.syncedAt, problem: r.problem, forRefunds: r.forRefunds, accounts: accounts.filter((x) => x.connectionId === r.id).map(({ id, name }) => ({ id, name })), newCards: r.status === "setup" ? 0 : r.offered.length }));
}

/** Someone went to Plaid's page and hasn't been seen back yet. */
export async function waitingLinks(userId: string): Promise<number> {
  return db.$count(l, and(eq(l.userId, userId), gt(l.createdAt, new Date(Date.now() - 2 * 3_600_000))));
}

/** Where to send them to sign in at their bank. `connectionId`: again, for one that's here already. */
export async function startLink(userId: string, connectionId?: string, forRefunds = false): Promise<string> {
  const cfg = config();
  let token: string | undefined;
  if (connectionId) {
    const [row] = await db.select().from(k).where(and(eq(k.id, connectionId), eq(k.userId, userId)));
    if (!row) throw new PlaidError("GONE", "That connection isn't here any more.");
    token = open(row.token, cfg.tokenKey, row.itemId);
  }
  const made = await createLink(userId, `${env.appUrl}/bank/connect?back=1`, token);
  const to = new URL(made.hosted_link_url);
  if (!(to.protocol === "https:" && /(^|\.)plaid\.com$/.test(to.hostname)) && to.origin !== new URL(cfg.url).origin) throw new PlaidError("BAD_ANSWER", "unexpected sign-in address");
  // An earlier visit that was closed isn't waited for any more.
  await db.delete(l).where(and(eq(l.userId, userId), connectionId ? eq(l.connectionId, connectionId) : isNull(l.connectionId)));
  await db.insert(l).values({ token: made.link_token, userId, connectionId, forRefunds });
  return to.href;
}

/**
 * What came of the visits to Plaid's page. Asked for when they come back, or
 * the next time they open Bank charges if the phone lost its way.
 */
export async function finishLinks(userId: string): Promise<{ waiting: boolean; again: string | null; cancelled: boolean }> {
  const cfg = config();
  const out = { waiting: false, again: null as string | null, cancelled: false };
  for (const link of await db.select().from(l).where(and(eq(l.userId, userId), gt(l.createdAt, new Date(Date.now() - 6 * 3_600_000)))).orderBy(asc(l.createdAt))) {
    const sessions = (await getLink(link.token)).link_sessions ?? [];
    const results = sessions.flatMap((s) => s.results?.item_add_results ?? []);
    if (results.length === 0 && !sessions.some((s) => s.finished_at)) {
      out.waiting = true;
      continue;
    }
    // Whoever takes the row away finishes it: two open tabs can't connect it twice.
    const [mine] = await db.delete(l).where(eq(l.token, link.token)).returning();
    if (!mine) continue;
    try {
      if (link.connectionId) {
        const [row] = await db.update(k).set({ status: "ok", problem: null }).where(and(eq(k.id, link.connectionId), eq(k.status, "login"))).returning({ id: k.id, bank: k.bank });
        await syncSoon(link.connectionId);
        if (row) out.again = row.bank;
        continue;
      }
      if (results.length === 0) out.cancelled = true;
      for (const r of results) {
        const item = await exchange(r.public_token);
        // Saved before anything else can go wrong: from here on, Plaid counts it. Its accounts are asked for in toSetUp.
        await db.insert(k).values({ userId, itemId: item.item_id, token: seal(item.access_token, cfg.tokenKey, item.item_id), bank: (r.institution?.name ?? "Your bank").slice(0, 60), forRefunds: mine.forRefunds }).onConflictDoNothing();
      }
    } catch (err) {
      await db.insert(l).values(mine).onConflictDoNothing();
      throw err;
    }
  }
  return out;
}

export interface SetupAccount extends OfferedAccount {
  /** The card or account it already is here, whose charges it takes over. */
  existing: string | null;
  /** Coming in through another connection already. */
  already: boolean;
}

/** The next connection whose accounts haven't been picked, or with a card there that's new. `more`: it was set up before. */
export async function toSetUp(userId: string): Promise<{ id: string; bank: string; more: boolean; forRefunds: boolean; accounts: SetupAccount[] } | null> {
  const [row] = await db
    .select()
    .from(k)
    .where(and(eq(k.userId, userId), or(eq(k.status, "setup"), hasNew)))
    .orderBy(asc(k.createdAt))
    .limit(1);
  if (!row) return null;
  if (row.offered.length === 0) {
    row.offered = (await getAccounts(open(row.token, config().tokenKey, row.itemId))).accounts.flatMap(offer);
    await db.update(k).set({ offered: row.offered }).where(eq(k.id, row.id));
  }
  const accounts: SetupAccount[] = [];
  for (const x of row.offered) {
    const here = await sameAccount(userId, x);
    accounts.push({ ...x, existing: here?.name ?? null, already: Boolean(here?.connectionId) });
  }
  return { id: row.id, bank: row.bank, more: row.status !== "setup", forRefunds: row.forRefunds, accounts };
}

export interface Picked {
  id: string;
  name: string;
  /** Checking accounts only; cards are always shared. */
  shared: boolean;
  /** Nothing else from it is kept, and it isn't among the bank charges. */
  onlyRefunds: boolean;
}

export async function setUp(userId: string, connectionId: string, picked: Picked[], days: number): Promise<boolean> {
  const waiting = or(eq(k.status, "setup"), hasNew);
  const [row] = await db.select().from(k).where(and(eq(k.id, connectionId), eq(k.userId, userId), waiting));
  if (!row) return false;
  const more = row.status !== "setup";
  const from = addDays(todayIso(), -days);
  const chosen = picked.flatMap((p) => row.offered.filter((o) => o.id === p.id).map((o) => ({ ...o, name: p.name, shared: p.shared, onlyRefunds: p.onlyRefunds })));
  const matches = new Map(await Promise.all(chosen.map(async (x) => [x.id, await sameAccount(userId, x)] as const)));
  // What they didn't pick isn't brought up again.
  const leftOut = [...row.leftOut, ...row.offered.filter((o) => !chosen.some((x) => x.id === o.id)).map((o) => o.id)];
  await db.transaction(async (tx) => {
    // From the start, so nothing is missed that was handed out before they picked.
    const [mine] = await tx.update(k).set({ status: more ? row.status : "ok", offered: [], leftOut, ...(chosen.length ? { cursor: null } : {}) }).where(and(eq(k.id, row.id), waiting)).returning({ id: k.id });
    if (mine) for (const x of chosen) await attach(tx, row, x, matches.get(x.id) ?? null, from);
  });
  if (chosen.length === 0 && !more) await disconnect(userId, connectionId);
  else await syncSoon(connectionId);
  await cardsChanged();
  return true;
}

/** Ends Plaid's access. The charges it brought in stay. */
export async function disconnect(userId: string, connectionId: string): Promise<boolean> {
  const cfg = config();
  const [row] = await db.select().from(k).where(and(eq(k.id, connectionId), eq(k.userId, userId)));
  if (!row) return false;
  try {
    await removeItem(open(row.token, cfg.tokenKey, row.itemId));
  } catch (err) {
    // Gone at Plaid already is what we want. Anything else: keep it, so it can be tried again rather than left open there.
    if (!(err instanceof PlaidError) || !["ITEM_NOT_FOUND", "INVALID_ACCESS_TOKEN"].includes(err.code)) throw err;
  }
  await db.transaction(async (tx) => {
    await tx.update(a).set({ connectionId: null, feedId: null }).where(eq(a.connectionId, row.id));
    await tx.delete(k).where(eq(k.id, row.id));
  });
  return true;
}

/** For the System page: how the connections are doing, without saying whose. */
export async function connectionHealth(): Promise<{ on: boolean; total: number; login: number; problems: number; syncedAt: Date | null }> {
  const [row] = await db.select({ total: sql<number>`count(*)::int`, login: sql<number>`(count(*) filter (where ${k.status} = 'login'))::int`, problems: sql<number>`(count(*) filter (where ${k.problem} is not null))::int`, syncedAt: sql<string | null>`max(${k.syncedAt})` }).from(k);
  return { on: env.plaid !== null, total: row?.total ?? 0, login: row?.login ?? 0, problems: row?.problems ?? 0, syncedAt: row?.syncedAt ? new Date(row.syncedAt) : null };
}
