"use client";

import { FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { FieldRow, sheetInput, Switch } from "@/components/Grouped";
import { Sheet } from "@/components/Sheet";
import { toast } from "@/components/Toaster";
import { type Columns, detectColumns, last4InName, MAX_ROWS, outIsNegative, parseCsv, readCharges, readTable, type Table } from "@/lib/bank/csv";
import type { AccountKind } from "@/lib/bank/describe";
import { formatDate, money, plural } from "@/lib/format";
import { addCharges, countKnown, removeUpload } from "./actions";

interface Account {
  id: string;
  kind: AccountKind;
  name: string;
  last4s: string[];
}
interface Format {
  layout: string;
  columns: Columns;
  negative: boolean;
}

const NEW: Record<string, AccountKind> = { "new-card": "card", "new-checking": "checking" };
const MAX_BYTES = 5 * 1_048_576;

/** The Upload button, its file picker, and the sheet that shows what's in the file before anything is saved. */
export function UploadCharges({ accounts, people, userId, formats }: { accounts: Account[]; people: { id: string; name: string }[]; userId: string; formats: Format[] }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; table: Table; key: number } | null>(null);
  const [open, setOpen] = useState(false);

  async function read(f: File | undefined) {
    if (!f) return;
    const say = (message: string) => toast({ message, tone: "error" });
    if (/\.(pdf|xlsx?|ofx|qfx|qbo)$/i.test(f.name)) return say("That isn’t a CSV file. On the bank’s download page, choose CSV.");
    if (f.size > MAX_BYTES) return say("That file is too big. Download a shorter time, like one year.");
    const table = readTable(parseCsv(await f.text()));
    if (table.rows.length === 0) return say("There are no charges in that file.");
    setFile({ name: f.name, table, key: (file?.key ?? 0) + 1 });
    setOpen(true);
  }

  return (
    <>
      <input ref={input} type="file" accept=".csv,text/csv,text/plain,.txt,.tsv" className="hidden" onChange={(e) => (void read(e.target.files?.[0]), (e.target.value = ""))} />
      <button type="button" className={accounts.length ? "btn-secondary" : "btn-primary h-12"} onClick={() => input.current?.click()}>
        <Upload size={17} aria-hidden /> {accounts.length ? "Upload" : "Upload a CSV"}
      </button>
      {file && <FileSheet key={file.key} name={file.name} table={file.table} open={open} onClose={() => setOpen(false)} accounts={accounts} people={people} userId={userId} formats={formats} />}
    </>
  );
}

function FileSheet({ name, table, open, onClose, accounts, people, userId, formats }: { name: string; table: Table; open: boolean; onClose: () => void; accounts: Account[]; people: { id: string; name: string }[]; userId: string; formats: Format[] }) {
  const id = useId();
  const saved = formats.find((f) => f.layout === table.layout);
  const digits = last4InName(name);
  // Not copied into state: what was remembered may arrive just after the file is opened.
  const [picked, setPicked] = useState<Columns | null>(null);
  const detected = useMemo(() => detectColumns(table), [table]);
  const columns = picked ?? saved?.columns ?? detected;
  const [picking, setPicking] = useState(false);
  const [account, setAccount] = useState(() => {
    if (accounts.length === 0) return "new-card";
    const cardColumn = columns?.card ?? null;
    const inFile = cardColumn !== null ? (table.rows[0]?.[cardColumn] ?? "").replace(/\D/g, "").slice(-4) : null;
    return accounts.find((a) => a.last4s.some((n) => n === digits || n === inFile))?.id ?? "";
  });
  const [label, setLabel] = useState("");
  const [last4, setLast4] = useState(digits ?? "");
  const [holderId, setHolderId] = useState(userId);
  const [flipped, setFlipped] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const kind: AccountKind = NEW[account] ?? accounts.find((a) => a.id === account)?.kind ?? "card";
  const isNew = account in NEW;
  const read = useMemo(() => {
    if (!columns) return null;
    // What was right for this bank last time, or what the file itself says.
    const negative = (saved ? saved.negative : outIsNegative(table, columns, kind)) !== flipped;
    return { ...readCharges(table, columns, kind, negative), negative };
  }, [table, columns, kind, flipped, saved]);
  const [count, setCount] = useState<{ account: string; read: typeof read; n: number } | null>(null);
  const rows = read?.rows.slice(0, MAX_ROWS) ?? [];
  const dates = rows.map((r) => r.date).sort();
  const receipts = rows.filter((r) => r.kind === "purchase" || r.kind === "refund");
  const aside = rows.length - receipts.length;
  const known = count && count.account === account && count.read === read ? count.n : 0;
  const fresh = rows.length - known;

  // How many are here already, asked again whenever the account or the reading changes.
  useEffect(() => {
    if (!open || !read || read.rows.length === 0 || !account || account in NEW) return;
    let live = true;
    void countKnown(account, read.rows.slice(0, MAX_ROWS)).then((r) => live && r.ok && setCount({ account, read, n: r.known }));
    return () => {
      live = false;
    };
  }, [open, account, read]);

  const save = () =>
    start(async () => {
      if (!read || !columns) return;
      setError(null);
      const r = await addCharges({
        account: isNew ? { kind, name: label.trim(), last4: /^\d{4}$/.test(last4) ? last4 : null, holderId } : account,
        rows,
        format: { layout: table.layout, columns, negative: read.negative },
      });
      if (!r.ok) return setError(r.error);
      onClose();
      const { importId } = r;
      const parts = [`${plural(r.added, "charge")} added`, r.matched ? `${r.matched} matched` : null, r.check ? `${r.check} to check` : null].filter(Boolean);
      toast({ message: r.added ? parts.join(", ") : "Nothing new in that file", action: importId ? { label: "Undo", run: async () => void (await removeUpload(importId)) } : undefined });
    });

  const ready = rows.length > 0 && account !== "" && (!isNew || label.trim() !== "") && fresh > 0;

  if (picking || !columns)
    return (
      <Sheet open={open} onClose={onClose} title="Which column is which?" description="This bank’s file is new to the app. It’ll remember what you pick.">
        <ColumnPicker
          table={table}
          initial={columns}
          onDone={(c) => {
            setPicked(c);
            setPicking(false);
          }}
        />
      </Sheet>
    );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={rows.length ? plural(rows.length, "charge") : "Nothing to read"}
      description={dates.length ? `${formatDate(dates[0])} to ${formatDate(dates.at(-1))}` : name}
      footer={
        <button type="button" className="btn-primary h-12 w-full text-body" disabled={pending || !ready} onClick={save}>
          {pending && <Loader2 size={16} className="animate-spin" aria-hidden />} {fresh > 0 || rows.length === 0 ? `Add ${plural(Math.max(0, fresh), "charge")}` : "Already added"}
        </button>
      }
    >
      <div className="space-y-5">
        <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
          <FieldRow label="Card" htmlFor={`${id}-account`}>
            <select
              id={`${id}-account`}
              className={`${sheetInput} field`}
              value={account}
              onChange={(e) => setAccount(e.target.value)}
            >
              <option value="" disabled>
                Choose
              </option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.last4s[0] ? ` ···· ${a.last4s[0]}` : ""}
                </option>
              ))}
              <option value="new-card">New card…</option>
              <option value="new-checking">New checking account…</option>
            </select>
          </FieldRow>
          {isNew && (
            <>
              <FieldRow label="Name" htmlFor={`${id}-name`}>
                <input id={`${id}-name`} className={sheetInput} placeholder={kind === "card" ? "e.g. Blue Visa" : "e.g. Checking"} maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} />
              </FieldRow>
              <FieldRow label="Last 4 digits" htmlFor={`${id}-last4`}>
                <input id={`${id}-last4`} className={`${sheetInput} tnum`} inputMode="numeric" placeholder="Optional" value={last4} onChange={(e) => setLast4(e.target.value.replace(/\D/g, "").slice(0, 4))} />
              </FieldRow>
              {people.length > 1 && (
                <FieldRow label="Whose" htmlFor={`${id}-holder`}>
                  <select id={`${id}-holder`} className={`${sheetInput} field`} value={holderId} onChange={(e) => setHolderId(e.target.value)}>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </FieldRow>
              )}
            </>
          )}
        </div>
        {isNew && <p className="-mt-3 px-4 text-footnote text-ink-2">{kind === "card" ? "Everyone in the household sees a card’s charges." : "Only you see a checking account’s charges, unless you share it later in Settings."}</p>}

        {rows.length > 0 && (
          <section aria-labelledby={`${id}-first`}>
            <h3 id={`${id}-first`} className="px-4 pb-1.5 text-footnote font-semibold text-ink-2">
              The first few
            </h3>
            <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
              {rows.slice(0, 4).map((r, i) => (
                <li key={i} className="flex min-h-12 flex-wrap items-center gap-x-3 px-4 py-2">
                  <span className="min-w-0 flex-[1_1_7rem]">
                    <span className="block truncate text-callout">{r.description}</span>
                    <span className="block text-footnote text-ink-2">{formatDate(r.date)}</span>
                  </span>
                  <span className="tnum text-callout">
                    {money(Math.abs(r.cents))} <span className="text-ink-2">{r.cents > 0 ? "spent" : "back"}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="px-4 pt-1.5 text-footnote text-ink-2" aria-live="polite">
              {[
                known > 0 && `${known} already here`,
                aside > 0 && `${plural(aside, "payment, transfer or fee", "payments, transfers or fees")} set aside`,
                read!.pending > 0 && `${read!.pending} still pending, left out`,
                read!.unread > 0 && `${plural(read!.unread, "line")} without a date or amount, left out`,
                read!.rows.length > MAX_ROWS && `only the first ${MAX_ROWS} fit in one upload`,
              ]
                .filter(Boolean)
                .join(" · ") || "All of them are purchases."}
            </p>
          </section>
        )}

        <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
          {columns.amount !== null && (
            <div className="flex min-h-12 items-center justify-between gap-3 px-4 py-2">
              <label htmlFor={`${id}-flip`} className="min-w-0">
                <span className="block text-body">Swap spent and back</span>
                <span className="block text-footnote text-ink-2">If purchases above say “back”</span>
              </label>
              <Switch id={`${id}-flip`} checked={flipped} onChange={setFlipped} />
            </div>
          )}
          <button type="button" className="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left text-body active:bg-line" onClick={() => setPicking(true)}>
            <FileSpreadsheet size={18} className="shrink-0 text-accent" aria-hidden /> Something’s in the wrong place
          </button>
        </div>
        {error && (
          <p role="alert" className="rounded-xl bg-bad-soft px-4 py-3 text-callout text-bad">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}

/** Naming the columns by hand, with the file's first rows to go by. */
function ColumnPicker({ table, initial, onDone }: { table: Table; initial: Columns | null; onDone: (c: Columns) => void }) {
  const id = useId();
  const width = Math.max(...table.rows.slice(0, 20).map((r) => r.length), table.header?.length ?? 0);
  const [date, setDate] = useState<number | null>(initial?.date ?? null);
  const [description, setDescription] = useState<number | null>(initial?.description ?? null);
  const [out, setOut] = useState<number | null>(initial?.amount ?? initial?.debit ?? null);
  const [back, setBack] = useState<number | null>(initial?.credit ?? null);
  const nameOf = (i: number) => table.header?.[i] || `Column ${i + 1}`;
  const example = (i: number) => table.rows.find((r) => r[i])?.[i]?.slice(0, 24) ?? "";
  const field = (label: string, key: string, value: number | null, set: (v: number | null) => void, none?: string) => (
    <FieldRow label={label} htmlFor={`${id}-${key}`}>
      <select id={`${id}-${key}`} className={`${sheetInput} field`} value={value ?? ""} onChange={(e) => set(e.target.value === "" ? null : Number(e.target.value))}>
        <option value="">{none ?? "Choose"}</option>
        {Array.from({ length: width }, (_, i) => (
          <option key={i} value={i}>
            {nameOf(i)}
            {example(i) && ` (${example(i)})`}
          </option>
        ))}
      </select>
    </FieldRow>
  );
  const ready = date !== null && description !== null && out !== null && new Set([date, description, out]).size === 3;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        const split = back !== null && back !== out;
        onDone({ date, description, amount: split ? null : out, debit: split ? out : null, credit: split ? back : null, type: initial?.type ?? null, card: initial?.card ?? null, status: initial?.status ?? null, bought: initial?.date === date ? initial.bought : false });
      }}
    >
      <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
        {field("Date", "date", date, setDate)}
        {field("Description", "description", description, setDescription)}
        {field("Amount", "amount", out, setOut)}
        {field("Money back", "back", back, setBack, "Same column")}
      </div>
      <button type="submit" className="btn-primary h-12 w-full text-body" disabled={!ready}>
        Continue
      </button>
    </form>
  );
}
