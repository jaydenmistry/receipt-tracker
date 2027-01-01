import "server-only";
import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { cardHolder, notTheirOwn } from "@/lib/bank";
import { db, schema } from "@/lib/db";
import { groupBy } from "@/lib/group-by";
import { canSee, sharedWith } from "@/lib/receipts/access";
import { type Entry, facing, guessRepayments, type Ledger, ledgers, pairOf, type Party, sinceEven } from "./balances";
import { type Choice, choices, covers, partsOf, payerByCard, sameParts, startsWith } from "./choices";
import { contactWho, isContact, type Share, shareOut, shortNames, type SplitInput, type SplitMode, userWho, whoPays, type Who } from "./shares";

const r = schema.receipts;
const rs = schema.receiptShares;
const ls = schema.lineItemShares;

const whoOf = (x: { userId: string | null; contactId: string | null }): Who => (x.userId ? userWho(x.userId) : contactWho(x.contactId!));

// ─── People ──────────────────────────────────────────────────────────────────

export interface Person {
  who: Who;
  name: string;
  /** The first name, unless someone else has it too. */
  short: string;
  color: string;
  /** Counts as the household: everyone with an account, and relatives without one. */
  household: boolean;
  /** Can be picked: an active account, or a contact that wasn't removed. */
  active: boolean;
  /** For contacts: who added them. */
  addedById: string | null;
  groupId: string | null;
  /** What the people they pay with are called together: "Parents". */
  group: string | null;
  /** Who usually covers what they buy: a choice's key. */
  coveredBy: string | null;
  /** Someone pays back their card statement by statement (lib/statements), so what they buy isn't owed on top of that. */
  byStatement: boolean;
}

/** Everyone a receipt or payment can name, removed ones too. Accounts first. */
export async function loadPeople(q: Pick<typeof db, "select"> = db): Promise<Map<Who, Person>> {
  const [u, c] = [schema.user, schema.contacts];
  const all = [
    q.select({ id: u.id, name: u.name, color: u.color, disabled: u.disabled, groupId: u.settleGroupId, coveredBy: u.coveredBy, byStatement: sql<boolean>`exists (select 1 from bank_accounts b where b.holder_id = "user"."id" and b.kind = 'card' and b.closing_day is not null)` }).from(u).orderBy(asc(u.createdAt)),
    q.select().from(c).orderBy(asc(c.createdAt)),
    q.select().from(schema.settleGroups),
  ] as const;
  // One after the other in a transaction, which has a single connection.
  const [users, contacts, groups] = q === db ? await Promise.all(all) : [await all[0], await all[1], await all[2]];
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const people: Omit<Person, "short" | "group">[] = [
    ...users.map((u) => ({ who: userWho(u.id), name: u.name, color: u.color, household: true, active: !u.disabled, addedById: null, groupId: u.groupId, coveredBy: u.coveredBy, byStatement: u.byStatement })),
    ...contacts.map((x) => ({ who: contactWho(x.id), name: x.name, color: x.color, household: x.household, active: !x.archived, addedById: x.addedById, groupId: x.settleGroupId, coveredBy: null, byStatement: false })),
  ];
  const short = shortNames(people.map((p) => p.name));
  return new Map(people.map((p, i) => [p.who, { ...p, short: short[i]!, group: (p.groupId && groupName.get(p.groupId)) ?? null }]));
}

/** Someone else's friend: nobody but whoever added them hears about them, not even on a receipt everyone can see. */
export const theirFriend = (p: Person | undefined, userId: string): boolean => p !== undefined && !p.household && p.addedById !== userId;

/** Friends are only offered to whoever added them. */
export const canPick = (p: Person, userId: string): boolean => p.active && (p.household || p.addedById === userId);

export interface PersonOption {
  who: Who;
  name: string;
  short: string;
  color: string;
  household: boolean;
  /** People who pay together don't owe each other. */
  groupId: string | null;
  group: string | null;
}

export async function peopleToPick(userId: string): Promise<PersonOption[]> {
  return pickable(userId, await loadPeople());
}

const pickable = (userId: string, people: Map<Who, Person>): PersonOption[] => [...people.values()].filter((p) => canPick(p, userId)).map(toOption);

/** For adding receipts: who can be picked, and who usually covers this person's things. */
export async function whoToPick(userId: string): Promise<{ people: PersonOption[]; cover: Who[] | null }> {
  const people = await loadPeople();
  return { people: pickable(userId, people), cover: coverOf(userId, people)?.who ?? null };
}

export const toOption = ({ who, name, short, color, household, groupId, group }: Person): PersonOption => ({ who, name, short, color, household, groupId, group });

/** Everyone whose spending is the household's, for "whose spending": accounts, then relatives without one. */
export async function spenders(): Promise<{ id: string; name: string; short: string; color: string }[]> {
  return [...(await loadPeople()).values()].filter((p) => p.household && p.active).map((p) => ({ id: p.who.slice(2), name: p.name, short: p.short, color: p.color }));
}

// ─── Splits ──────────────────────────────────────────────────────────────────

export interface LoadedSplit {
  people: Share[];
  /** By line id. */
  lines: Map<string, Who[]>;
}

/** Who each of these receipts is split between. Ones that aren't split are left out. */
export async function loadSplits(receiptIds: string[], q: Pick<typeof db, "select"> = db): Promise<Map<string, LoadedSplit>> {
  const out = new Map<string, LoadedSplit>();
  for (let i = 0; i < receiptIds.length; i += 1000) {
    const ids = receiptIds.slice(i, i + 1000);
    // One after the other: a transaction has a single connection.
    const people = await q.select().from(rs).where(inArray(rs.receiptId, ids)).orderBy(asc(rs.position));
    const lines = await q
      .select({ receiptId: schema.lineItems.receiptId, lineId: ls.lineItemId, userId: ls.userId, contactId: ls.contactId })
      .from(ls)
      .innerJoin(schema.lineItems, eq(schema.lineItems.id, ls.lineItemId))
      .where(inArray(schema.lineItems.receiptId, ids));
    for (const p of people) {
      const s = out.get(p.receiptId) ?? { people: [], lines: new Map<string, Who[]>() };
      s.people.push({ who: whoOf(p), cents: p.cents, ...(p.coveredBy ? { coveredBy: p.coveredBy } : {}) });
      out.set(p.receiptId, s);
    }
    for (const l of lines) {
      const s = out.get(l.receiptId);
      s?.lines.set(l.lineId, [...(s.lines.get(l.lineId) ?? []), whoOf(l)]);
    }
  }
  return out;
}

type Splittable = { totalCents: number; ownerId: string | null; paidById: string | null; splitMode: string | null };

export const payerOf = (x: Pick<Splittable, "ownerId" | "paidById">): Who => userWho(x.paidById ?? x.ownerId ?? "");

export function splitInput(x: Splittable, split: LoadedSplit, items: { id: string; totalCents: number }[]): SplitInput {
  return {
    total: x.totalCents,
    payer: payerOf(x),
    mode: (x.splitMode ?? "even") as SplitMode,
    people: split.people,
    lines: items.map((it) => ({ cents: it.totalCents, who: split.lines.get(it.id) ?? [] })),
  };
}

/** Friends: their share of a receipt isn't the household's spending. */
export async function outsiders(): Promise<Set<Who>> {
  const rows = await db.select({ id: schema.contacts.id }).from(schema.contacts).where(eq(schema.contacts.household, false));
  return new Set(rows.map((x) => contactWho(x.id)));
}

// ─── Balances ────────────────────────────────────────────────────────────────

export interface Side {
  party: Party;
  name: string;
  short: string;
  /** "Parents owe", "Sam owes". */
  plural: boolean;
  household: boolean;
  members: { who: Who; name: string; color: string }[];
}

interface MoneyEntry extends Entry {
  /** The receipt, or the payment's own id. */
  ref: string;
  store: string | null;
  total: number;
  off: boolean;
  method: string | null;
  createdById: string | null;
  /** Whose part of the receipt it is, when it's covered by whoever owes for it. */
  coveredFor: Who | null;
  seenBy: (userId: string) => boolean;
}

export interface BalanceLine {
  id: string;
  kind: "receipt" | "payment";
  ref: string | null;
  date: string;
  /** The store; null for a receipt this person can't see. */
  store: string | null;
  hidden: boolean;
  /** The whole receipt. */
  total: number;
  /** What it adds to what the other side owes. */
  cents: number;
  /** Whose part it is, if all of it is only covered by whoever owes it. */
  coveredFor: { short: string; me: boolean }[];
  /** The split no longer fits the receipt. */
  off: boolean;
  method: string | null;
  removable: boolean;
}

export interface Balance {
  me: Side;
  other: Side;
  /** What `other` owes `me`; negative the other way round. */
  net: number;
  /** Since the last time they were even, newest first. */
  open: BalanceLine[];
  settled: BalanceLine[];
}

/** Parties in links: "u-abc", "g-…". */
export const partySlug = (p: Party): string => p.replace(":", "-");
export const slugParty = (s: string): Party => s.replace("-", ":");

async function loadEntries(): Promise<MoneyEntry[]> {
  const s = schema.settlements;
  const [rows, payments] = await Promise.all([
    db
      .select({ receipt: r, sharedWith })
      .from(r)
      .where(
        and(
          isNull(r.deletedAt),
          inArray(r.status, ["filed", "needs_review"]),
          isNotNull(r.totalCents),
          isNotNull(r.purchaseDate),
          isNotNull(r.ownerId),
          // No payer, no debt: between people who pay together nobody has to say, and it stays that way if they ever stop.
          isNotNull(r.paidById),
          or(isNotNull(r.splitMode), ne(r.paidById, r.ownerId)),
        ),
      ),
    db.select().from(s),
  ]);
  const split = rows.filter((x) => x.receipt.splitMode !== null).map((x) => x.receipt.id);
  const byItem = rows.filter((x) => x.receipt.splitMode === "item").map((x) => x.receipt.id);
  const li = schema.lineItems;
  const [splits, items] = await Promise.all([
    loadSplits(split),
    byItem.length ? db.select({ id: li.id, receiptId: li.receiptId, totalCents: li.totalCents }).from(li).where(inArray(li.receiptId, byItem)) : [],
  ]);
  const itemsOf = groupBy(items, (x) => x.receiptId);

  const entries: MoneyEntry[] = rows.flatMap(({ receipt: x, sharedWith: shared }) => {
    const receipt = { ...x, totalCents: x.totalCents! };
    const s = splits.get(x.id);
    const { parts, off } = s ? shareOut(splitInput(receipt, s, itemsOf.get(x.id) ?? [])) : { parts: new Map([[userWho(x.ownerId!), receipt.totalCents]]), off: false };
    const seen = { ...x, sharedWith: shared };
    return whoPays(s?.people ?? [], parts).map(({ who, of, cents }) => ({
      id: x.id,
      kind: "receipt" as const,
      at: (x.splitAt ?? x.createdAt).getTime(),
      date: x.purchaseDate!,
      paidBy: payerOf(x),
      forWho: who,
      cents,
      coveredFor: who === of ? null : of,
      ref: x.id,
      store: x.merchantName,
      total: receipt.totalCents,
      off,
      method: null,
      createdById: null,
      seenBy: (userId: string) => canSee(seen, userId),
    }));
  });
  for (const p of payments) {
    entries.push({
      id: p.id,
      kind: "payment",
      at: p.createdAt.getTime(),
      date: p.date,
      paidBy: whoOf({ userId: p.fromUserId, contactId: p.fromContactId }),
      forWho: whoOf({ userId: p.toUserId, contactId: p.toContactId }),
      cents: p.cents,
      ref: p.id,
      store: null,
      total: p.cents,
      off: false,
      method: p.method,
      createdById: p.createdById,
      coveredFor: null,
      seenBy: () => true,
    });
  }
  return entries;
}

/**
 * Every balance one person can see: their own, and those between other people
 * in the household. What a friend owes is only for whoever they owe it to.
 */
export async function loadBalances(userId: string): Promise<{ me: Side; mine: Balance[]; others: Balance[] }> {
  const g = schema.settleGroups;
  const [people, groups, entries] = await Promise.all([loadPeople(), db.select().from(g), loadEntries()]);
  const groupName = new Map(groups.map((x) => [x.id, x.name]));
  const partyOf = (who: Who): Party => {
    const id = people.get(who)?.groupId;
    return id && groupName.has(id) ? `g:${id}` : who;
  };
  const side = (party: Party): Side => {
    const members = [...people.values()].filter((p) => partyOf(p.who) === party);
    const group = party.startsWith("g:") ? groupName.get(party.slice(2))! : null;
    return {
      party,
      name: group ?? members[0]?.name ?? "Someone",
      short: group ?? members[0]?.short ?? "Someone",
      plural: party.startsWith("g:"),
      household: members.every((p) => p.household),
      members: members.map(({ who, name, color }) => ({ who, name, color })),
    };
  };
  const mineParty = partyOf(userWho(userId));
  // A receipt is one line, though it can be about several people's parts.
  const lineOf = (e: MoneyEntry) => `${e.kind}-${e.id}~${partyOf(e.forWho)}`;
  const byLine = groupBy(entries, lineOf);
  const coveredFor = (e: MoneyEntry) => {
    const whose = [...new Set(byLine.get(lineOf(e))!.map((x) => x.coveredFor))];
    return whose.flatMap((w) => (w && !whose.includes(null) ? [{ short: people.get(w)?.short ?? "Someone", me: w === userWho(userId) }] : []));
  };
  const view = (l: Ledger<MoneyEntry>, from: Party): Balance => {
    const f = facing(l, from);
    const involved = from === mineParty;
    const line = ({ entry: e, cents }: (typeof f.lines)[number]): BalanceLine => {
      const hidden = !e.seenBy(userId);
      return {
        id: `${e.kind}-${e.id}`,
        kind: e.kind,
        ref: hidden ? null : e.ref,
        date: e.date,
        store: hidden ? null : e.store,
        hidden,
        total: e.total,
        cents,
        coveredFor: hidden ? [] : coveredFor(e),
        off: e.off,
        method: e.method,
        removable: e.kind === "payment" && (involved || e.createdById === userId),
      };
    };
    const { open, settled } = sinceEven(f.lines);
    return { me: side(from), other: side(f.other), net: f.net, open: open.map(line).reverse(), settled: settled.map(line).reverse() };
  };

  const mine: Balance[] = [];
  const others: Balance[] = [];
  for (const l of ledgers(entries, partyOf).values()) {
    if (l.a === mineParty || l.b === mineParty) mine.push(view(l, mineParty));
    else {
      const b = view(l, l.net >= 0 ? l.a : l.b);
      if (b.me.household && b.other.household) others.push(b);
    }
  }
  const bySize = (x: Balance, y: Balance) => Math.abs(y.net) - Math.abs(x.net) || x.other.name.localeCompare(y.other.name);
  return { me: side(mineParty), mine: mine.sort(bySize), others: others.sort(bySize) };
}

/** The balance a link names: "u-abc" is with me, "u-abc~u-def" between two others. */
export async function findBalance(userId: string, slug: string): Promise<{ balance: Balance; mine: boolean } | null> {
  const [x, y] = slug.split("~").map(slugParty);
  if (!x) return null;
  const { mine, others } = await loadBalances(userId);
  if (!y) {
    const balance = mine.find((b) => b.other.party === x);
    return balance ? { balance, mine: true } : null;
  }
  const balance = others.find((b) => pairOf(b.me.party, b.other.party) === pairOf(x, y));
  return balance ? { balance, mine: false } : null;
}

export interface Repayment {
  chargeId: string;
  date: string;
  cents: number;
  description: string;
  from: Side;
  net: number;
}

/** Money that came into this person's own checking accounts lately, that nobody has said anything about yet. */
async function moneyIn(userId: string) {
  const [c, a] = [schema.bankCharges, schema.bankAccounts];
  const rows = await db
    .select({ id: c.id, date: c.date, cents: sql<number>`-${c.amountCents}`, description: c.description, kind: c.kind })
    .from(c)
    .innerJoin(a, eq(a.id, c.accountId))
    .where(
      and(
        // Only ever shown to whoever's account it is, shared or not.
        eq(a.addedById, userId),
        eq(a.kind, "checking"),
        eq(a.onlyRefunds, false),
        inArray(c.kind, ["income", "transfer"]),
        lt(c.amountCents, 0),
        eq(c.ignored, false),
        eq(c.notRepayment, false),
        gt(c.date, sql`current_date - 120`),
        sql`not exists (select 1 from settlements x where x.charge_id = ${c.id})`,
        sql`not exists (select 1 from statement_payments x where x.charge_id = ${c.id})`,
      ),
    );
  return notTheirOwn(userId, rows);
}

/** How many of those look like someone paying back. Skips the balances when no money came in, which is most of the time. */
export async function countRepayments(userId: string): Promise<number> {
  const rows = await moneyIn(userId);
  return rows.length ? (await repaymentGuesses(userId, (await loadBalances(userId)).mine, rows)).length : 0;
}

/** The ones that look like someone paying back, matched to who owes. */
export async function repaymentGuesses(userId: string, mine: Balance[], found?: Awaited<ReturnType<typeof moneyIn>>): Promise<Repayment[]> {
  const owing = mine.filter((b) => b.net > 0);
  if (owing.length === 0) return [];
  const s = schema.settlements;
  const [rows, recorded] = await Promise.all([found ?? moneyIn(userId), db.select({ cents: s.cents, date: s.date }).from(s).where(isNull(s.chargeId))]);
  // Written down by hand already: asking again would count it twice.
  const near = (x: string, y: string) => Math.abs(Date.parse(x) - Date.parse(y)) <= 5 * 86_400_000;
  const incoming = rows.filter((x) => !recorded.some((y) => y.cents === x.cents && near(y.date, x.date)));
  const guesses = guessRepayments(
    incoming,
    owing.map((b) => ({ party: b.other.party, names: [...b.other.members.map((m) => m.name), ...(b.other.plural ? [b.other.name] : [])], net: b.net, open: b.open.filter((l) => l.kind === "receipt" && l.cents > 0) })),
  );
  return guesses.map((x) => {
    const row = incoming.find((y) => y.id === x.chargeId)!;
    const b = owing.find((y) => y.other.party === x.party)!;
    return { chargeId: row.id, date: row.date, cents: row.cents, description: row.description, from: b.other, net: b.net };
  });
}

// ─── Saying who a receipt is for ─────────────────────────────────────────────

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface NewSplit {
  /** The user who paid. Null: nobody said, which is fine as long as they all pay together. */
  paidById: string | null;
  mode: SplitMode;
  people: Share[];
  lines: { id: string; who: Who[] }[];
}

/** Who a receipt is for, as it's said when it's added: evenly between them. */
export interface Bought {
  paidById: string | null;
  forWho: Who[];
  /** Whose part somebody else pays for in the end, and who does. */
  covered?: Record<Who, Who[]>;
  /** Nobody said so: it's only what a receipt starts with (startOf). */
  assumed?: boolean;
}

export function asBought(paidById: string | null, parts: readonly Share[], assumed: boolean): Bought {
  const covered = parts.flatMap((x) => (x.coveredBy ? [[x.who, x.coveredBy] as const] : []));
  return { paidById, forWho: parts.map((x) => x.who), ...(covered.length ? { covered: Object.fromEntries(covered) } : {}), assumed };
}
/** Everyone's part of what someone bought. */
export const boughtParts = (x: Pick<Bought, "forWho" | "covered">): Share[] => x.forWho.map((who) => ({ who, cents: null, ...(x.covered?.[who] ? { coveredBy: x.covered[who] } : {}) }));

/** Who usually covers what this person buys. Nobody, once they pay together, or if that's settled with each card statement. */
export function coverOf(userId: string, people: Map<Who, Person>): Choice | undefined {
  const me = userWho(userId);
  const key = people.get(me)?.byStatement ? null : people.get(me)?.coveredBy;
  const options = pickable(userId, people);
  return key ? covers(choices(options, me), options, me).find((c) => c.key === key) : undefined;
}

/**
 * What a receipt starts with when it isn't simply for whoever adds it: it's
 * for everyone they pay together with, and covered by whoever usually covers
 * their things. Only then does it matter who paid, and that was them.
 */
export function startOf(userId: string, people: Map<Who, Person>): Bought | undefined {
  const me = userWho(userId);
  const options = pickable(userId, people);
  const forWho = startsWith(choices(options, me), me);
  const cover = coverOf(userId, people);
  return cover || forWho.length > 1 ? asBought(cover ? userId : null, partsOf(forWho, options, me, cover?.who), true) : undefined;
}

/** The same, when the people aren't at hand. */
export const startsFor = async (userId: string): Promise<Bought | undefined> => startOf(userId, await loadPeople());

/** Only within the household: a friend's part isn't ours to count, and neither is what a friend pays. */
export function canCover(people: Map<Who, Person>, parts: readonly Share[]): boolean {
  return parts.every((x) => !x.coveredBy || (x.coveredBy.length > 0 && new Set(x.coveredBy).size === x.coveredBy.length && [x.who, ...x.coveredBy].every((w) => people.get(w)?.household) && !x.coveredBy.includes(x.who)));
}

/**
 * Saves who paid and who it's for. For one person with an account that's just
 * the receipt's owner, unless someone else covers it; anything else is kept as
 * shares. The owner of a split receipt is the payer if they're in it (or, if
 * nobody said who that is, who added it), else the first person with an
 * account.
 *
 * `assumed` leaves it open: a return goes on following its purchase, and
 * nobody's card makes someone owe for it.
 */
export async function saveSplit(tx: Tx, receiptId: string, x: NewSplit, opts: { addedById?: string | null; assumed?: boolean } = {}): Promise<void> {
  await tx.delete(rs).where(eq(rs.receiptId, receiptId));
  await tx.delete(ls).where(inArray(ls.lineItemId, tx.select({ id: schema.lineItems.id }).from(schema.lineItems).where(eq(schema.lineItems.receiptId, receiptId))));
  const only = x.people.length === 1 ? x.people[0]! : null;
  const simple = only && !isContact(only.who) && !only.coveredBy;
  const users = x.people.filter((p) => !isContact(p.who)).map((p) => p.who.slice(2));
  const payer = x.paidById ?? opts.addedById ?? null;
  const ownerId = payer && users.includes(payer) ? payer : (users[0] ?? payer);
  await tx
    .update(r)
    .set({ paidById: x.paidById, ...(ownerId ? { ownerId } : {}), splitMode: simple ? null : only ? "even" : x.mode, splitAt: opts.assumed ? null : new Date(), updatedAt: new Date() })
    .where(eq(r.id, receiptId));
  if (simple) return;
  const col = (who: Who) => (isContact(who) ? { contactId: who.slice(2) } : { userId: who.slice(2) });
  await tx.insert(rs).values(x.people.map((p, position) => ({ receiptId, position, cents: !only && x.mode === "amount" ? p.cents : null, coveredBy: p.coveredBy ?? null, ...col(p.who) })));
  if (only || x.mode !== "item") return;
  const lines = x.lines.flatMap((l) => l.who.map((who) => ({ lineItemId: l.id, ...col(who) })));
  if (lines.length) await tx.insert(ls).values(lines);
}

type Unsaid = Pick<typeof r.$inferSelect, "id" | "uploadedById" | "ownerId" | "cardLast4">;

/** Back to how it started, as if nobody ever said who it's for. `alone`: it's private, so it's only for whoever added it, and nobody else covers it. */
export async function startOver(tx: Tx, x: Unsaid, alone: boolean): Promise<void> {
  const by = x.uploadedById ?? x.ownerId;
  if (!by) return;
  const people = await loadPeople(tx);
  const start = (alone ? undefined : startOf(by, people)) ?? { paidById: null, forWho: [userWho(by)] };
  const parts = boughtParts(start);
  const paidById = start.paidById && payerByCard({ by, holder: await cardHolder(x.cardLast4, tx), parts, people: [...people.values()] });
  await saveSplit(tx, x.id, { paidById, mode: "even", people: parts, lines: [] }, { addedById: by, assumed: true });
}

type Started = Pick<typeof r.$inferSelect, "uploadedById" | "ownerId" | "paidById" | "splitAt" | "returnOfId">;

/** Nobody has said who it's for: it's still the way receipts start out for whoever added it. */
export function asStarted(x: Started, split: LoadedSplit | undefined, people: Map<Who, Person>): boolean {
  if (x.splitAt || x.returnOfId || !x.uploadedById) return false;
  const start = startOf(x.uploadedById, people);
  // Without a payer it's between people who pay together. Somebody's card made it something else (a receipt made from a charge).
  if (!start || (!start.paidById && x.paidById)) return false;
  return sameParts(split?.people ?? [{ who: userWho(x.ownerId ?? ""), cents: null }], boughtParts(start));
}

/**
 * Making a receipt private leaves it to whoever added it, if nobody said who
 * it's for: "Parents" was only how it started, and a present stays a secret.
 * Shared again, it's for all of them, unless that would make someone owe: they
 * mustn't be asked to pay for their own present. `back`: it's being undone,
 * so it's exactly what it was. Returns whether anything changed.
 */
export async function followPrivacy(tx: Tx, x: Unsaid & Started, to: "household" | "private", userId: string, back = false): Promise<boolean> {
  if (x.splitAt || x.returnOfId || x.uploadedById !== userId) return false;
  const people = await loadPeople(tx);
  const split = (await loadSplits([x.id], tx)).get(x.id);
  if (to === "private") {
    if (!asStarted(x, split, people)) return false;
  } else {
    const start = startOf(userId, people);
    if (split || x.paidById || x.ownerId !== userId || !start || (start.paidById && !back)) return false;
  }
  await startOver(tx, x, to === "private");
  return true;
}

/**
 * Who paid goes by the card, as long as nobody has said anything and somebody
 * covers it. Whose card it was can turn out later: when it's read, when a
 * better photo shows the number, or when the card gets a name. Nothing changes
 * when a card is taken off the list, or what it paid for would be owed again.
 */
export async function followCards(): Promise<void> {
  const [a, u] = [schema.bankAccounts, schema.user];
  const rows = await db
    .select({ receipt: r, holder: u.id })
    .from(r)
    .innerJoin(a, and(eq(a.visibility, "household"), sql`${r.cardLast4} = any(${a.last4s})`))
    .innerJoin(u, and(eq(u.id, a.holderId), eq(u.disabled, false)))
    .where(and(isNull(r.deletedAt), isNull(r.splitAt), isNull(r.returnOfId), isNotNull(r.splitMode), sql`${u.id} is distinct from ${r.paidById}`));
  if (rows.length === 0) return;
  const [people, splits] = await Promise.all([loadPeople(), loadSplits(rows.map((x) => x.receipt.id))]);
  for (const { receipt: x, holder } of rows) {
    const split = splits.get(x.id);
    if (!split || !asStarted(x, split, people) || !startOf(x.uploadedById!, people)?.paidById) continue;
    const paidById = payerByCard({ by: x.uploadedById!, holder, parts: split.people, people: [...people.values()] });
    if (paidById !== x.paidById) await db.update(r).set({ paidById, updatedAt: new Date() }).where(and(eq(r.id, x.id), isNull(r.splitAt)));
  }
}
