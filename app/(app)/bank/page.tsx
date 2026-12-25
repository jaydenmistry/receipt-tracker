import { Building2, CreditCard, HandCoins } from "lucide-react";
import Link from "next/link";
import { Group, NavRow } from "@/components/Grouped";
import { PageBody, PageHeader } from "@/components/PageHeader";
import { chargeCounts, listAccounts, listCharges, unchargedWhere, type View } from "@/lib/bank";
import type { Columns } from "@/lib/bank/csv";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { listConnections, waitingLinks } from "@/lib/plaid/connections";
import { categoryOptions } from "@/lib/receipts/queries";
import { todayIso } from "@/lib/receipts/extract";
import { requireUser } from "@/lib/session";
import { countRepayments, peopleToPick } from "@/lib/split";
import { isContact, whoId } from "@/lib/split/shares";
import { ConnectButton } from "./connect/ConnectButton";
import { ChargeList } from "./ChargeList";
import { UploadCharges } from "./UploadCharges";

export const metadata = { title: "Bank charges" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

const TABS: { view: View; label: string }[] = [
  { view: "missing", label: "No receipt" },
  { view: "check", label: "Check" },
  { view: "matched", label: "Matched" },
];
const EMPTY: Record<View, string> = {
  missing: "Every charge has a receipt.",
  check: "Nothing to check.",
  matched: "No charges matched to a receipt yet.",
  aside: "Payments, transfers, fees and charges you ignore show up here.",
};
const STEP = 100;

export default async function BankPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const editable = user.role !== "viewer";
  const live = editable && env.plaid !== null;
  const [accounts, banks, waiting] = await Promise.all([listAccounts(user.id), live ? listConnections(user.id) : [], live ? waitingLinks(user.id) : 0]);
  const account = accounts.find((a) => a.id === one(sp.account))?.id ?? null;
  const asked = one(sp.view);
  const view: View = asked === "aside" ? "aside" : (TABS.find((t) => t.view === asked)?.view ?? "missing");
  const limit = Math.min(2000, Math.max(STEP, Number(one(sp.n)) || STEP));
  const [counts, list, uncharged, people, categories, formats, paidBack] = await Promise.all([
    chargeCounts(user.id, account),
    listCharges(user.id, view, { account, limit: limit + 1 }),
    db.$count(schema.receipts, unchargedWhere(user.id)),
    peopleToPick(user.id),
    editable ? categoryOptions() : [],
    editable ? db.select().from(schema.csvFormats) : [],
    editable ? countRepayments(user.id) : 0,
  ]);
  const href = (patch: { view?: View; account?: string | null; n?: number }) => {
    const q = new URLSearchParams();
    const v = patch.view ?? view;
    const acc = patch.account === undefined ? account : patch.account;
    if (v !== "missing") q.set("view", v);
    if (acc) q.set("account", acc);
    if (patch.n) q.set("n", String(patch.n));
    return q.size ? `/bank?${q}` : "/bank";
  };
  const upload = editable && (
    <UploadCharges
      accounts={accounts.map((a) => ({ id: a.id, kind: a.kind, name: a.name, last4s: a.last4s }))}
      people={people.filter((p) => !isContact(p.who)).map((p) => ({ id: whoId(p.who), name: p.name }))}
      userId={user.id}
      formats={formats.map((f) => ({ layout: f.layout, columns: f.columns as Columns, negative: f.negative }))}
    />
  );

  // Half done: accounts not picked yet, or the phone never came back from the bank's page.
  const unfinished = banks.some((b) => b.status === "setup") || waiting > 0;
  const attention = (
    <>
      {unfinished && (
        <Group>
          <NavRow href="/bank/connect?back=1" icon={Building2} label="Finish connecting your bank" />
        </Group>
      )}
      {banks.some((b) => b.newCards > 0) && (
        <Group>
          {banks
            .filter((b) => b.newCards > 0)
            .map((b) => (
              <NavRow key={b.id} href="/bank/connect" icon={CreditCard} label={b.newCards > 1 ? `${b.newCards} new cards at ${b.bank}` : `A new card at ${b.bank}`} detail="Bring in its charges?" />
            ))}
        </Group>
      )}
      {banks
        .filter((b) => b.status === "login")
        .map((b) => (
          <div key={b.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-warn-soft px-4 py-3 text-callout text-warn">
            <p className="min-w-0 flex-[1_1_12rem]">{b.bank} wants you to sign in again. Until then, no new charges come in from there.</p>
            <ConnectButton again={b.id} label="Sign in" className="btn-secondary shrink-0" />
          </div>
        ))}
    </>
  );

  if (accounts.length === 0)
    return (
      <>
        <PageHeader title="Bank charges" back={{ href: "/more", label: "More" }} />
        <PageBody narrow className="space-y-4">
          {attention}
          <div className="card flex flex-col items-center gap-4 px-6 py-12 text-center">
            <div className="flex size-16 items-center justify-center rounded-3xl bg-accent-soft text-accent">
              <CreditCard size={30} aria-hidden />
            </div>
            <div>
              <h2 className="text-title">Find charges with no receipt</h2>
              <p className="mt-1 text-callout text-ink-2">
                {live ? "Connect your bank and charges come in by themselves, or add a CSV file from its website. Each charge is matched to its receipt, and you see what’s missing." : editable ? "On your bank’s website, download a card’s activity as a CSV file and add it here. Each charge is matched to its receipt, and you see what’s missing." : "Nobody has added a card’s charges yet."}
              </p>
            </div>
            {live && (
              <Link href="/bank/connect" className="btn-primary h-12">
                <Building2 size={18} aria-hidden /> Connect a bank
              </Link>
            )}
            {upload}
            {editable && <p className="text-footnote text-ink-3">A CSV file is read on this device. Only the charges are saved.</p>}
          </div>
        </PageBody>
      </>
    );

  return (
    <>
      <PageHeader title="Bank charges" back={{ href: "/more", label: "More" }} actions={upload} />
      <PageBody narrow className="space-y-4">
        {attention}
        {paidBack > 0 && (
          <Group>
            <NavRow href="/payback" icon={HandCoins} label={paidBack === 1 ? "Is this someone paying you back?" : `${paidBack} payments may be people paying you back`} />
          </Group>
        )}
        {accounts.length > 1 && (
          <nav aria-label="Card or account" className="-mx-4 flex gap-2 overflow-x-auto px-4 py-0.5 sm:mx-0 sm:px-0">
            {[{ id: null, name: "All" }, ...accounts].map((a) => (
              <Link key={a.id ?? "all"} href={href({ account: a.id })} aria-current={a.id === account ? "true" : undefined} className={`pressable hit flex min-h-9 shrink-0 items-center rounded-full border px-3.5 text-callout whitespace-nowrap ${a.id === account ? "border-accent bg-accent-soft text-ink" : "border-line bg-surface text-ink-2"}`}>
                {a.name}
              </Link>
            ))}
          </nav>
        )}
        {view !== "aside" ? (
          <nav aria-label="Show" className="flex gap-1 rounded-xl bg-surface-2 p-1">
            {TABS.map((t) => (
              <Link key={t.view} href={href({ view: t.view })} aria-current={t.view === view ? "page" : undefined} className={`hit flex min-h-9 flex-auto flex-wrap items-center justify-center gap-x-1.5 rounded-lg px-1.5 text-center text-callout font-medium ${t.view === view ? "bg-surface shadow-[var(--shadow-card)]" : "text-ink-2"}`}>
                {t.label} <span className="tnum font-normal text-ink-2">{counts[t.view]}</span>
              </Link>
            ))}
          </nav>
        ) : (
          <div className="flex items-baseline justify-between gap-3 px-1">
            <h2 className="text-headline">Set aside</h2>
            <Link href={href({ view: "missing" })} className="hit text-callout font-medium text-accent">
              Done
            </Link>
          </div>
        )}

        {list.length === 0 ? (
          <p className="card px-4 py-10 text-center text-ink-2">{EMPTY[view]}</p>
        ) : (
          <ChargeList key={`${view}-${account}`} view={view} charges={list.slice(0, limit)} editable={editable} showAccount={accounts.length > 1 && !account} year={todayIso(env.timezone).slice(0, 4)} categories={categories.map((c) => ({ id: c.id, name: c.name, depth: c.depth }))} people={people} me={user.id} />
        )}
        {list.length > limit && (
          <Link href={href({ n: limit + STEP })} scroll={false} className="btn-secondary w-full">
            Show more
          </Link>
        )}

        {view === "missing" && (counts.aside > 0 || uncharged > 0 || editable) && (
          <Group>
            {uncharged > 0 && <NavRow href="/bank/receipts" label="Receipts with no charge" detail="Paid by card, but not on its statement" value={uncharged} />}
            {counts.aside > 0 && <NavRow href={href({ view: "aside" })} label="Set aside" detail="Payments, transfers, fees and ignored" value={counts.aside} />}
            {live && <NavRow href={banks.length ? "/settings/cards" : "/bank/connect"} label={banks.length ? "Connected banks" : "Connect a bank"} detail={banks.length ? banks.map((b) => b.bank).join(", ") : "Charges come in by themselves"} />}
            {editable && <NavRow href="/settings/cards" label="Cards and accounts" detail="Names, numbers and past uploads" />}
          </Group>
        )}
      </PageBody>
    </>
  );
}
