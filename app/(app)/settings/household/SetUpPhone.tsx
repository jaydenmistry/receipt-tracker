"use client";

import { Check, CheckCircle2, ChevronRight, Loader2, Send, Smartphone, UserPlus } from "lucide-react";
import { useEffect, useId, useState, useTransition } from "react";
import { Avatar } from "@/components/Badges";
import { FieldRow, sheetInput, Switch } from "@/components/Grouped";
import { Sheet } from "@/components/Sheet";
import { toast } from "@/components/Toaster";
import { phoneCodeState, setUpPhone, type PhoneSetup } from "./actions";

interface Person {
  id: string;
  name: string;
  color: string;
}

/** "4821 9037" */
const spaced = (code: string) => `${code.slice(0, 4)} ${code.slice(4)}`;
const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

/** Gets someone else's phone signed in: pick them, then a QR code or link for their phone and a code to read out. */
export function SetUpPhone({ people }: { people: Person[] }) {
  const [sheet, setSheet] = useState({ key: 0, open: false });
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setSheet((s) => ({ key: s.key + 1, open: true }))} className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-surface-2 active:bg-surface-2">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
          <Smartphone size={19} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-body">Set up a phone</span>
          <span className="block text-footnote text-ink-2">Sign someone in with a code, no password</span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
      </button>
      {sheet.key > 0 && <SetUpSheet key={sheet.key} open={sheet.open} onClose={() => setSheet((s) => ({ ...s, open: false }))} people={people} />}
    </>
  );
}

function SetUpSheet({ open, onClose, people }: { open: boolean; onClose: () => void; people: Person[] }) {
  const id = useId();
  const [who, setWho] = useState<string | "new" | null>(people.length ? null : "new");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [signOutOthers, setSignOutOthers] = useState(false);
  const [setup, setSetup] = useState<PhoneSetup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ready = who === "new" ? name.trim() !== "" && email.trim() !== "" : who !== null;

  const make = (target: { id: string } | { name: string; email: string }, signOut: boolean) =>
    start(async () => {
      setError(null);
      const r = await setUpPhone({ who: target, signOutOthers: signOut });
      if (r.ok) setSetup(r.setup);
      else setError(r.error);
    });

  const row = "flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left";
  const block = "divide-y divide-line overflow-hidden rounded-2xl bg-surface-2";
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={setup ? `Set up ${setup.name.split(" ")[0]}’s phone` : "Whose phone is it?"}
      footer={
        setup ? undefined : (
          <button type="submit" form={`${id}-form`} className="btn-primary h-12 w-full text-body" disabled={!ready || pending}>
            {pending && <Loader2 size={18} className="animate-spin" aria-hidden />} Make a code
          </button>
        )
      }
    >
      {setup ? (
        <Code key={setup.id} setup={setup} onAgain={() => make({ id: setup.userId }, false)} again={pending} onDone={onClose} />
      ) : (
        <form
          id={`${id}-form`}
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) make(who === "new" ? { name, email } : { id: who! }, who !== "new" && signOutOthers);
          }}
        >
          <div role="radiogroup" aria-label="Person" className={block}>
            {people.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={who === p.id} className={row} onClick={() => setWho(p.id)}>
                <Avatar name={p.name} color={p.color} size={32} />
                <span className="min-w-0 flex-1 truncate text-body">{p.name}</span>
                {who === p.id && <Check size={20} className="text-accent" aria-hidden />}
              </button>
            ))}
            <button type="button" role="radio" aria-checked={who === "new"} className={row} onClick={() => setWho("new")}>
              <span className="flex size-8 items-center justify-center rounded-full bg-surface text-accent">
                <UserPlus size={17} aria-hidden />
              </span>
              <span className="flex-1 text-body">Someone new</span>
              {who === "new" && <Check size={20} className="text-accent" aria-hidden />}
            </button>
          </div>
          {who === "new" && (
            <div>
              <div className={block}>
                <FieldRow label="Name" htmlFor={`${id}-name`}>
                  <input id={`${id}-name`} className={sheetInput} maxLength={60} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
                </FieldRow>
                <FieldRow label="Email" htmlFor={`${id}-email`}>
                  <input id={`${id}-email`} type="email" className={sheetInput} autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
                </FieldRow>
              </div>
              <p className="px-4 pt-1.5 text-footnote text-ink-2">They join as a member: they can add and edit receipts. Receipts they forward from this address are filed as theirs.</p>
            </div>
          )}
          {who !== null && who !== "new" && (
            <div className={block}>
              <div className="flex min-h-12 items-center justify-between gap-3 px-4 py-2">
                <label htmlFor={`${id}-others`} className="min-w-0">
                  <span className="block text-body">Sign out their other devices</span>
                  <span className="block text-footnote text-ink-2">For a lost phone. Takes up to five minutes</span>
                </label>
                <Switch id={`${id}-others`} checked={signOutOthers} onChange={setSignOutOthers} />
              </div>
            </div>
          )}
          {error && (
            <p role="alert" className="rounded-xl bg-bad-soft px-4 py-3 text-callout text-bad">
              {error}
            </p>
          )}
        </form>
      )}
    </Sheet>
  );
}

/** What to do with their phone, and the code with its time left. Notices when it's been used. */
function Code({ setup, onAgain, again, onDone }: { setup: PhoneSetup; onAgain: () => void; again: boolean; onDone: () => void }) {
  const [left, setLeft] = useState(() => Math.max(0, setup.expiresAt - Date.now()));
  const [state, setState] = useState<"live" | "used" | "over">("live");
  const first = setup.name.split(" ")[0];
  const over = state === "over" || left === 0;

  useEffect(() => {
    if (state !== "live") return;
    const tick = setInterval(() => setLeft(Math.max(0, setup.expiresAt - Date.now())), 1000);
    const ask = setInterval(() => void phoneCodeState(setup.id).then(setState, () => {}), 3000);
    return () => {
      clearInterval(tick);
      clearInterval(ask);
    };
  }, [state, setup]);

  async function send() {
    try {
      if (navigator.share) return await navigator.share({ text: "Open this on your phone to set up Receipts:", url: setup.link });
      await navigator.clipboard.writeText(setup.link);
      toast({ message: "Link copied" });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) toast({ message: "Couldn’t share it.", tone: "error" });
    }
  }

  if (state === "used")
    return (
      <div className="flex flex-col items-center gap-3 py-8 text-center" role="status">
        <CheckCircle2 size={44} className="text-good" aria-hidden />
        <p className="text-headline">{first} is signed in</p>
        <button type="button" className="btn-secondary mt-2" onClick={onDone}>
          Done
        </button>
      </div>
    );

  return (
    <ol className="space-y-6">
      <li>
        <h3 className="text-body font-semibold">1. Scan this with {first}’s camera</h3>
        <img src={setup.qr} alt={`QR code for ${setup.link}`} width={176} height={176} className="mx-auto mt-3 rounded-2xl bg-white p-1 ring-1 ring-line" />
        <button type="button" className="btn-secondary mt-3 w-full" onClick={send}>
          <Send size={16} aria-hidden /> Not together? Send the link
        </button>
      </li>
      <li>
        <h3 className="text-body font-semibold">2. Follow the steps on their phone</h3>
        <p className="mt-0.5 text-callout text-ink-2">They put Receipts on the Home Screen and open it from there.</p>
      </li>
      <li>
        <h3 className="text-body font-semibold">3. Type this code when it asks</h3>
        {over ? (
          <div className="mt-3 rounded-2xl bg-surface-2 px-4 py-5 text-center">
            <p className="text-callout text-ink-2">This code has run out.</p>
            <button type="button" className="btn-primary mt-3" onClick={onAgain} disabled={again}>
              {again && <Loader2 size={16} className="animate-spin" aria-hidden />} New code
            </button>
          </div>
        ) : (
          <div className="mt-3 rounded-2xl bg-surface-2 px-4 py-5 text-center">
            <p className="tnum text-[min(2.5rem,12vw)] leading-none font-semibold tracking-[0.02em] whitespace-nowrap select-all">{spaced(setup.code)}</p>
            <p className="tnum mt-2 text-footnote text-ink-2">Works once, for {clock(left)} more</p>
          </div>
        )}
      </li>
    </ol>
  );
}
