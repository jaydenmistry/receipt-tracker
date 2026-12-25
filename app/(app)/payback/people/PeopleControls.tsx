"use client";

import { Check, ChevronRight, Loader2, Plus } from "lucide-react";
import { useId, useOptimistic, useState, useTransition } from "react";
import { Avatar } from "@/components/Badges";
import { fieldInput, FieldRow, Group, sheetInput } from "@/components/Grouped";
import { Sheet } from "@/components/Sheet";
import { SwitchField } from "@/components/Switch";
import { toast } from "@/components/Toaster";
import type { PersonOption } from "@/lib/split";
import { type Choice, nameOf } from "@/lib/split/choices";
import type { Who } from "@/lib/split/shares";
import { addContact, archiveContact, linkContact, removeGroup, type Result, saveContact, saveGroup, setCoveredBy } from "../actions";

interface PayGroup {
  id: string;
  name: string;
  members: PersonOption[];
}
type Open = { kind: "person"; person: PersonOption | null } | { kind: "group"; group: PayGroup | null };

export function PeopleControls({ editable, contacts, users, groups }: { editable: boolean; contacts: PersonOption[]; users: PersonOption[]; groups: PayGroup[] }) {
  const [sheet, setSheet] = useState<{ key: number; open: boolean; of: Open } | null>(null);
  const show = (of: Open) => setSheet({ key: (sheet?.key ?? 0) + 1, open: true, of });
  const close = () => setSheet((s) => s && { ...s, open: false });
  const row = "flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left enabled:hover:bg-surface-2 enabled:active:bg-surface-2";
  const add = (label: string, of: Open) =>
    editable && (
      <button type="button" className="flex min-h-12 w-full items-center gap-3 px-4 text-left text-body text-accent hover:bg-surface-2 active:bg-surface-2" aria-haspopup="dialog" onClick={() => show(of)}>
        <Plus size={20} aria-hidden /> {label}
      </button>
    );
  return (
    <>
      <Group title="Without an account" id="g-contacts" note="A friend’s share never counts in the household’s spending, and only you see what a friend owes you.">
        {contacts.length === 0 && !editable && <p className="px-4 py-3 text-body text-ink-2">Nobody yet</p>}
        {contacts.map((p) => (
          <button key={p.who} type="button" disabled={!editable} className={row} aria-haspopup="dialog" onClick={() => show({ kind: "person", person: p })}>
            <Avatar name={p.name} color={p.color} size={32} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body">{p.name}</span>
              <span className="block text-footnote text-ink-2">{p.household ? "Part of the household" : "Friend"}</span>
            </span>
            {editable && <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />}
          </button>
        ))}
        {add("Add someone", { kind: "person", person: null })}
      </Group>
      <Group title="Pay together" id="g-groups" note="People who share one balance, like a couple. They don’t owe each other.">
        {groups.length === 0 && !editable && <p className="px-4 py-3 text-body text-ink-2">Nobody yet</p>}
        {groups.map((g) => (
          <button key={g.id} type="button" disabled={!editable} className={row} aria-haspopup="dialog" onClick={() => show({ kind: "group", group: g })}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body">{g.name}</span>
              <span className="block truncate text-footnote text-ink-2">{g.members.map((p) => p.name).join(", ")}</span>
            </span>
            {editable && <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />}
          </button>
        ))}
        {add("Add people who pay together", { kind: "group", group: null })}
      </Group>
      {sheet?.of.kind === "person" && <PersonSheet key={sheet.key} open={sheet.open} onClose={close} person={sheet.of.person} users={users} />}
      {sheet?.of.kind === "group" && <GroupSheet key={sheet.key} open={sheet.open} onClose={close} group={sheet.of.group} people={[...users, ...contacts.filter((c) => c.household)]} />}
    </>
  );
}

/** Who usually pays for this person's own things, saved as soon as it's picked. */
export function CoverSetting({ value, options }: { value: string | null; options: Choice[] }) {
  const id = useId();
  const [, start] = useTransition();
  const [shown, setShown] = useOptimistic(value);
  const by = options.find((c) => c.key === shown);
  const pick = (key: string | null) =>
    start(async () => {
      setShown(key);
      const r = await setCoveredBy(key);
      if (!r.ok) toast({ message: r.error, tone: "error" });
    });
  return (
    <Group
      title="What you buy for yourself"
      id="g-cover"
      note={by ? `Your receipts start out covered by ${by.label}. What you paid for, they owe you, and it counts as their spending. You can turn it off on each receipt.` : "Does someone usually pay for your things? Pick them, and your receipts start out that way."}
    >
      <FieldRow label="Covered by" htmlFor={id}>
        <select id={id} className={`${fieldInput} field`} value={shown ?? ""} onChange={(e) => pick(e.target.value || null)}>
          <option value="">Nobody</option>
          {options.map((c) => (
            <option key={c.key} value={c.key}>
              {nameOf(c)}
            </option>
          ))}
        </select>
      </FieldRow>
    </Group>
  );
}

/** Runs an action: an error stays in the sheet, success closes it. */
function useRun(done: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (job: () => Promise<Result>, after?: () => void) =>
    start(async () => {
      setError(null);
      const r = await job();
      if (!r.ok) return setError(r.error);
      done();
      after?.();
    });
  const message = error && (
    <p role="alert" className="mt-4 rounded-xl bg-bad-soft px-4 py-3 text-callout text-bad">
      {error}
    </p>
  );
  return { run, pending, message };
}

const block = "divide-y divide-line overflow-hidden rounded-2xl bg-surface-2";

function PersonSheet({ open, onClose, person, users }: { open: boolean; onClose: () => void; person: PersonOption | null; users: PersonOption[] }) {
  const id = useId();
  const [name, setName] = useState(person?.name ?? "");
  const [household, setHousehold] = useState(person?.household ?? false);
  const [account, setAccount] = useState<string | null>(null); // the account being joined, once asked
  const { run, pending, message } = useRun(onClose);
  const ref = person?.who.slice(2) ?? "";
  const linking = account !== null && person !== null;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={linking ? `Which account is ${person.name}’s?` : (person?.name ?? "Add someone")}
      description={linking ? "Every receipt and payment in their name moves to the account. This can’t be undone." : undefined}
      footer={
        linking ? (
          <div className="flex gap-2">
            <button type="button" className="btn-secondary flex-1" onClick={() => setAccount(null)}>
              Back
            </button>
            <button type="button" className="btn-primary flex-1" disabled={!account || pending} onClick={() => run(() => linkContact(ref, account!.slice(2)), () => toast({ message: "Moved to their account" }))}>
              {pending && <Loader2 size={16} className="animate-spin" aria-hidden />} Move
            </button>
          </div>
        ) : (
          <button type="submit" form={`${id}-form`} className="btn-primary h-12 w-full text-body" disabled={pending || !name.trim()}>
            {pending && <Loader2 size={16} className="animate-spin" aria-hidden />} {person ? "Save" : "Add"}
          </button>
        )
      }
    >
      {linking ? (
        <div role="radiogroup" aria-label="Account" className={block}>
          {users.map((u) => (
            <button key={u.who} type="button" role="radio" aria-checked={account === u.who} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left" onClick={() => setAccount(u.who)}>
              <Avatar name={u.name} color={u.color} size={32} />
              <span className="min-w-0 flex-1 truncate text-body">{u.name}</span>
              {account === u.who && <Check size={20} className="text-accent" aria-hidden />}
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <form
            id={`${id}-form`}
            className={block}
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) run(() => (person ? saveContact(ref, { name, household }) : addContact({ name, household })));
            }}
          >
            <FieldRow label="Name" htmlFor={`${id}-name`}>
              <input id={`${id}-name`} className={sheetInput} maxLength={60} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
            </FieldRow>
            <SwitchField label="Part of the household" detail={household ? "Their share counts in your spending" : "Their share doesn’t count in your spending"} checked={household} onChange={setHousehold} />
          </form>
          {person && (
            <div className={block}>
              <button type="button" className="flex min-h-12 w-full items-center gap-3 px-4 text-left text-body" onClick={() => setAccount("")}>
                <span className="flex-1">They have an account now</span>
                <ChevronRight size={18} className="text-ink-3" aria-hidden />
              </button>
              <button type="button" className="flex min-h-12 w-full items-center px-4 text-left text-body text-bad" disabled={pending} onClick={() => run(() => archiveContact(ref, true), () => toast({ message: `${person.name} removed`, action: { label: "Undo", run: () => void archiveContact(ref, false) } }))}>
                Remove
              </button>
            </div>
          )}
        </div>
      )}
      {message}
    </Sheet>
  );
}

function GroupSheet({ open, onClose, group, people }: { open: boolean; onClose: () => void; group: PayGroup | null; people: PersonOption[] }) {
  const id = useId();
  const [name, setName] = useState(group?.name ?? "");
  const [members, setMembers] = useState<Who[]>(group?.members.map((p) => p.who) ?? []);
  const { run, pending, message } = useRun(onClose);
  // Someone removed or in another group can't be picked, but whoever is in this one stays.
  const shown = [...people.filter((p) => !p.groupId || p.groupId === group?.id), ...(group?.members.filter((m) => !people.some((p) => p.who === m.who)) ?? [])];
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={group?.name ?? "Pay together"}
      description="What anyone here owes, or is owed, goes on one balance."
      footer={
        <button type="submit" form={`${id}-form`} className="btn-primary h-12 w-full text-body" disabled={pending || !name.trim() || members.length < 2}>
          {pending && <Loader2 size={16} className="animate-spin" aria-hidden />} Save
        </button>
      }
    >
      <form
        id={`${id}-form`}
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && members.length > 1) run(() => saveGroup({ id: group?.id ?? null, name, members }));
        }}
      >
        <div className={block}>
          <FieldRow label="Name" htmlFor={`${id}-name`}>
            <input id={`${id}-name`} className={sheetInput} maxLength={60} autoComplete="off" placeholder="Parents" value={name} onChange={(e) => setName(e.target.value)} />
          </FieldRow>
        </div>
        <div role="group" aria-label="Who" className={block}>
          {shown.map((p) => {
            const on = members.includes(p.who);
            return (
              <button key={p.who} type="button" aria-pressed={on} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left" onClick={() => setMembers((l) => (on ? l.filter((w) => w !== p.who) : [...l, p.who]))}>
                <Avatar name={p.name} color={p.color} size={32} />
                <span className="min-w-0 flex-1 truncate text-body">{p.name}</span>
                {on && <Check size={20} className="text-accent" aria-hidden />}
              </button>
            );
          })}
        </div>
        {group && (
          <div className={block}>
            <button type="button" className="flex min-h-12 w-full items-center px-4 text-left text-body text-bad" disabled={pending} onClick={() => run(() => removeGroup(group.id), () => toast({ message: "They have their own balances again" }))}>
              Stop paying together
            </button>
          </div>
        )}
      </form>
      {message}
    </Sheet>
  );
}
