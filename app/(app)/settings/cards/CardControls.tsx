"use client";

import { ChevronRight, CreditCard, Landmark, Loader2, Plus, X } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { PrivateBadge } from "@/components/Badges";
import { FieldRow, Group, sheetInput } from "@/components/Grouped";
import { Sheet } from "@/components/Sheet";
import { SwitchField } from "@/components/Switch";
import { toast } from "@/components/Toaster";
import { plural } from "@/lib/format";
import { removeUpload } from "../../bank/actions";
import { type AccountInput, type ActionResult, bringIn, removeAccount, saveAccount } from "./actions";

interface Account {
  id: string;
  kind: "card" | "checking";
  name: string;
  last4s: string[];
  holderId: string | null;
  holderName: string | null;
  visibility: "household" | "private";
  mine: boolean;
  charges: number;
  connected: boolean;
  onlyRefunds: boolean;
  uploads: { id: string; added: number; days: string }[];
}
interface Seen {
  last4: string;
  brand: string | null;
  receipts: number;
}
type Open = { account: Account | null; kind: "card" | "checking"; seen: Seen | null };

const dots = (n: string) => `···· ${n}`;

/** The household's cards, and card numbers on receipts that nobody has named yet. */
export function CardControls({ accounts, numbers, people, userId }: { accounts: Account[]; numbers: Seen[]; people: { id: string; name: string }[]; userId: string }) {
  const [sheet, setSheet] = useState<{ key: number; open: boolean; of: Open } | null>(null);
  const show = (of: Open) => setSheet({ key: (sheet?.key ?? 0) + 1, open: true, of });
  const cards = accounts.filter((a) => a.kind === "card");
  const checking = accounts.filter((a) => a.kind === "checking");
  const row = "flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left hover:bg-surface-2 active:bg-surface-2";
  const list = (rows: Account[], Icon: typeof CreditCard) =>
    rows.map((a) => (
      <button key={a.id} type="button" className={row} aria-haspopup="dialog" onClick={() => show({ account: a, kind: a.kind, seen: null })}>
        <Icon size={20} className="shrink-0 text-ink-2" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-body">
            <span className="truncate">{a.name}</span>
            {a.visibility === "private" && <PrivateBadge />}
          </span>
          <span className="block truncate text-footnote text-ink-2">{[a.last4s[0] && dots(a.last4s[0]), a.holderName, a.onlyRefunds ? "only notices refunds" : plural(a.charges, "charge"), a.connected && "connected"].filter(Boolean).join(" · ")}</span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
      </button>
    ));
  const add = (kind: "card" | "checking", label: string) => (
    <button type="button" className="flex min-h-12 w-full items-center gap-3 px-4 text-left text-body text-accent hover:bg-surface-2 active:bg-surface-2" aria-haspopup="dialog" onClick={() => show({ account: null, kind, seen: null })}>
      <Plus size={20} aria-hidden /> {label}
    </button>
  );
  return (
    <>
      <Group title="Cards" id="g-cards" note="Everyone in the household sees a card’s charges.">
        {list(cards, CreditCard)}
        {add("card", "Add a card")}
      </Group>
      {numbers.length > 0 && (
        <Group title="Seen on receipts" id="g-seen" note="Name a card to see it on receipts and match its charges. A phone’s wallet prints a different number than the card.">
          {numbers.map((n) => (
            <button key={n.last4} type="button" className={row} aria-haspopup="dialog" onClick={() => show({ account: null, kind: "card", seen: n })}>
              <span className="min-w-0 flex-1">
                <span className="tnum block text-body">{dots(n.last4)}</span>
                <span className="block truncate text-footnote text-ink-2">{[n.brand, plural(n.receipts, "receipt")].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="shrink-0 text-body text-accent">Name it</span>
            </button>
          ))}
        </Group>
      )}
      <Group title="Checking and savings" id="g-checking" note="Private to whoever added it, unless they share it.">
        {list(checking, Landmark)}
        {add("checking", "Add an account")}
      </Group>
      {sheet && <AccountSheet key={sheet.key} {...sheet.of} cards={cards} open={sheet.open} onClose={() => setSheet((s) => s && { ...s, open: false })} people={people} userId={userId} />}
    </>
  );
}

function AccountSheet({ account, kind, seen, cards, open, onClose, people, userId }: Open & { cards: Account[]; open: boolean; onClose: () => void; people: { id: string; name: string }[]; userId: string }) {
  const id = useId();
  const [name, setName] = useState(account?.name ?? (seen?.brand ? seen.brand : ""));
  const [last4s, setLast4s] = useState(account?.last4s ?? (seen ? [seen.last4] : []));
  const [typing, setTyping] = useState("");
  const [holderId, setHolderId] = useState(account ? (account.holderId ?? "") : userId);
  const [shared, setShared] = useState(account?.visibility === "household");
  const [removing, setRemoving] = useState<"account" | string | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (job: () => Promise<ActionResult>, message: string, close = true) =>
    start(async () => {
      setError(null);
      const r = await job();
      if (!r.ok) return setError(r.error);
      if (close) onClose();
      setRemoving(null);
      toast({ message });
    });
  const input = (x: Partial<AccountInput> = {}): AccountInput => ({
    id: account?.id,
    kind,
    name,
    // A number typed but not added yet still counts.
    last4s: typing.length === 4 ? [...last4s, typing] : last4s,
    holderId: holderId || null,
    shared,
    ...x,
  });
  const addNumber = () => {
    if (typing.length !== 4) return;
    setLast4s((l) => [...new Set([...l, typing])]);
    setTyping("");
  };
  const upload = account?.uploads.find((u) => u.id === removing);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={account ? account.name : seen ? `Card ${dots(seen.last4)}` : kind === "card" ? "New card" : "New account"}
      description={account ? (account.onlyRefunds ? "Only here to notice refunds. Nobody sees what else is on it." : plural(account.charges, "charge")) : undefined}
      footer={
        <button type="submit" form={`${id}-form`} className="btn-primary h-12 w-full text-body" disabled={pending || !name.trim()}>
          {pending && <Loader2 size={16} className="animate-spin" aria-hidden />} Save
        </button>
      }
    >
      <div className="space-y-6">
        {seen && cards.length > 0 && (
          <section>
            <h3 className="px-4 pb-1.5 text-footnote font-semibold text-ink-2">Another number for a card you have?</h3>
            <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
              {cards.map((c) => (
                <button key={c.id} type="button" disabled={pending} className="flex min-h-12 w-full items-center gap-3 px-4 text-left text-body active:bg-line disabled:opacity-60" onClick={() => run(() => saveAccount({ id: c.id, kind: "card", name: c.name, last4s: [...c.last4s, seen.last4], holderId: c.holderId, shared: true }), `Added to ${c.name}`)}>
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  {c.last4s[0] && <span className="tnum shrink-0 text-footnote text-ink-2">{dots(c.last4s[0])}</span>}
                </button>
              ))}
            </div>
          </section>
        )}
        <form
          id={`${id}-form`}
          onSubmit={(e) => {
            e.preventDefault();
            run(() => saveAccount(input()), account ? "Saved" : `Added ${name.trim()}`);
          }}
        >
          {seen && cards.length > 0 && <h3 className="px-4 pb-1.5 text-footnote font-semibold text-ink-2">Or a new card</h3>}
          <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
            <FieldRow label="Name" htmlFor={`${id}-name`}>
              <input id={`${id}-name`} className={sheetInput} placeholder={kind === "card" ? "e.g. Blue Visa" : "e.g. Checking"} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
            </FieldRow>
            {people.length > 1 && (
              <FieldRow label="Whose" htmlFor={`${id}-holder`}>
                <select id={`${id}-holder`} className={`${sheetInput} field`} value={holderId} onChange={(e) => setHolderId(e.target.value)}>
                  <option value="">Nobody’s in particular</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </FieldRow>
            )}
            <div className="space-y-2 px-4 py-2.5">
              <label htmlFor={`${id}-last4`} className="block text-body">
                Last 4 digits
              </label>
              {last4s.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {last4s.map((n) => (
                    <li key={n}>
                      <button type="button" className="pressable hit tnum flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-surface pr-2.5 pl-3.5 text-callout" aria-label={`Remove ${n}`} onClick={() => setLast4s((l) => l.filter((x) => x !== n))}>
                        {n} <X size={14} className="text-ink-2" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex gap-2">
                <input
                  id={`${id}-last4`}
                  className="input tnum bg-surface"
                  inputMode="numeric"
                  placeholder={last4s.length ? "Another number" : "On the card"}
                  value={typing}
                  onChange={(e) => setTyping(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && typing.length === 4) {
                      e.preventDefault();
                      addNumber();
                    }
                  }}
                />
                <button type="button" className="btn-secondary shrink-0" disabled={typing.length !== 4} onClick={addNumber}>
                  Add
                </button>
              </div>
            </div>
            {kind === "checking" && (!account || account.mine) && !account?.onlyRefunds && (
              <SwitchField label="Share with the household" detail="Off: only you see its charges" checked={shared} onChange={setShared} />
            )}
          </div>
        </form>

        {account && account.uploads.length > 0 && (
          <section>
            <h3 className="px-4 pb-1.5 text-footnote font-semibold text-ink-2">Uploads</h3>
            <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-surface-2">
              {account.uploads.map((u) => (
                <li key={u.id} className="flex min-h-12 flex-wrap items-center gap-x-3 px-4 py-1.5">
                  <span className="min-w-0 flex-[1_1_9rem]">
                    <span className="block text-callout">{u.days}</span>
                    <span className="block text-footnote text-ink-2">{plural(u.added, "new charge")}</span>
                  </span>
                  <button type="button" className="hit min-h-11 text-callout text-bad" onClick={() => setRemoving(u.id)}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {account?.onlyRefunds && account.connected && !opening && (
          <button type="button" className="btn-secondary w-full" onClick={() => setOpening(true)}>
            Bring in all its charges
          </button>
        )}
        {account && opening && (
          <div role="alertdialog" aria-label="Bring in all its charges?" className="space-y-3 rounded-2xl bg-surface-2 px-4 py-3">
            <p className="text-callout">{kind === "card" ? "Everyone in the household will see what’s bought with it, from the last 30 days on." : "Its charges from the last 30 days on come in. Only you see them, unless you share it."}</p>
            <div className="flex gap-2">
              <button type="button" className="btn-secondary flex-1" onClick={() => setOpening(false)}>
                Keep it as it is
              </button>
              <button type="button" className="btn-primary flex-1" disabled={pending} onClick={() => run(() => bringIn(account.id), "Its charges come in within a minute or two")}>
                Bring them in
              </button>
            </div>
          </div>
        )}
        {account && (
          <button type="button" className="btn-secondary w-full text-bad" onClick={() => setRemoving("account")}>
            Remove {kind === "card" ? "card" : "account"}
          </button>
        )}
        {account && removing && (
          <div role="alertdialog" aria-label="Remove?" className="space-y-3 rounded-2xl bg-surface-2 px-4 py-3">
            <p className="text-callout">
              {upload ? `Remove the ${plural(upload.added, "charge")} from this upload?` : `Remove ${account.name} and its ${plural(account.charges, "charge")}?`} Receipts stay. This can’t be undone.
            </p>
            <div className="flex gap-2">
              <button type="button" className="btn-secondary flex-1" onClick={() => setRemoving(null)}>
                Keep
              </button>
              <button type="button" className="btn-danger flex-1" disabled={pending} onClick={() => run(() => (upload ? removeUpload(upload.id) : removeAccount(account.id)), "Removed")}>
                Remove
              </button>
            </div>
          </div>
        )}
        {error && (
          <p role="alert" className="rounded-xl bg-bad-soft px-4 py-3 text-callout text-bad">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}
