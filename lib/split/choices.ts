import { groupBy } from "@/lib/group-by";
import type { PersonOption } from "@/lib/split";
import { payersFor, type Share, userWho, type Who } from "./shares";

/** Who a receipt can be for, as things to tap. Pure and client-safe. */

/** A person, people who pay together ("Parents" is one tap), or the whole household. */
export interface Choice {
  key: string;
  kind: "one" | "together" | "everyone";
  label: string;
  who: Who[];
  faces: { name: string; color: string }[];
}

export const sameWho = (a: readonly Who[], b: readonly Who[]): boolean => a.length === b.length && a.every((w) => b.includes(w));

/** Me first, then people who pay together, then everyone at once, then everyone else. */
export function choices(people: readonly PersonOption[], me: Who): Choice[] {
  const one = (p: PersonOption): Choice => ({ key: p.who, kind: "one", label: p.who === me ? "Me" : p.short, who: [p.who], faces: [p] });
  const groups = [
    ...groupBy(
      people.filter((p) => p.groupId && p.group),
      (p) => p.groupId!,
    ),
  ].filter(([, m]) => m.length > 1);
  const home = people.filter((p) => p.household);
  // With two there's nobody left out by picking the other one, and a group can be the whole household already.
  const everyone = home.length > 2 && !groups.some(([, m]) => m.length === home.length);
  return [
    ...people.filter((p) => p.who === me).map(one),
    ...groups.map(([id, m]): Choice => ({ key: `g:${id}`, kind: "together", label: m[0]!.group!, who: m.map((p) => p.who), faces: m })),
    ...(everyone ? [{ key: "everyone", kind: "everyone" as const, label: "Everyone", who: home.map((p) => p.who), faces: home }] : []),
    ...people.filter((p) => p.who !== me).map(one),
  ];
}

/** Who a receipt starts out for, before anyone says: people who pay together buy things for each other. */
export const startsWith = (all: readonly Choice[], me: Who): Who[] => all.find((c) => c.kind === "together" && c.who.includes(me))?.who ?? [me];

/** Whether these two share a balance, so nothing they buy for each other is ever owed. */
export function payTogether(people: People, a: Who, b: Who): boolean {
  const group = (who: Who) => people.find((p) => p.who === who)?.groupId ?? who;
  return group(a) === group(b);
}

type People = readonly Pick<PersonOption, "who" | "groupId">[];

/** Who could cover someone's things: people in the household they'd otherwise owe. */
export const covers = (all: readonly Choice[], people: readonly PersonOption[], me: Who): Choice[] =>
  all.filter((c) => c.kind !== "everyone" && c.who.every((w) => people.find((p) => p.who === w)?.household && !payTogether(people, w, me)));

/** Some of the people a receipt is for, and who could pay for their part in the end. */
export interface Cover {
  of: Who[];
  by: Who[];
}

/** Everyone's part of something, in equal parts, with some of them covered or not. */
export const evenParts = (forWho: readonly Who[], cover?: Cover | false) => forWho.map((who) => ({ who, cents: null, ...(cover && cover.of.includes(who) ? { coveredBy: cover.by } : {}) }));

/** The same when `by` covers what's for whoever added it and the people they pay together with. The others pay for their own. */
export const partsOf = (forWho: readonly Who[], people: People, me: Who, by: Who[] = []): Share[] => evenParts(forWho, by.length > 0 && { of: forWho.filter((w) => payTogether(people, w, me)), by });

/** Who could cover what on a receipt: whoever does already (`saved`), and `usual` for me and the people I pay together with. */
export function coversOn(forWho: readonly Who[], people: People, me: Who, usual: readonly Who[] | null, saved: readonly Share[] = []): Cover[] {
  const out: Cover[] = [];
  for (const who of forWho) {
    const by = saved.find((x) => x.who === who)?.coveredBy ?? (usual && payTogether(people, who, me) ? [...usual] : null);
    if (!by) continue;
    const same = out.find((c) => sameWho(c.by, by) && payTogether(people, c.of[0]!, who));
    if (same) same.of.push(who);
    else out.push({ of: [who], by });
  }
  return out;
}

/** Where there's room for it: someone's whole name. */
export const nameOf = (c: Choice): string => (c.kind === "one" && c.label !== "Me" ? c.faces[0]!.name : c.label);

/** What to call some people at once: "Me", "Parents", "Otto and Greta". */
export function called(all: readonly Choice[], who: readonly Who[], name = (c: Choice) => c.label): string {
  const c = all.find((x) => sameWho(x.who, who));
  return c ? name(c) : new Intl.ListFormat("en-US").format(who.map((w) => all.find((x) => x.key === w)?.label ?? "Someone"));
}

/** "Parents cover it", or in a split "Greta covers my part". */
export function coverText(c: Cover, all: readonly Choice[], me: Who, whole: boolean): string {
  const by = c.by.includes(me) ? (c.by.length > 1 ? "We" : "I") : called(all, c.by);
  const of = called(all, c.of);
  const part = whole ? "it" : c.of.includes(me) ? `${c.of.length > 1 ? "our" : "my"} part` : `${of}${of.endsWith("s") ? "’" : "’s"} part`;
  return `${by} ${c.by.length > 1 || c.by.includes(me) ? "cover" : "covers"} ${part}`;
}

/** "Parents will owe you $42.00", about someone who'd owe all of it, or everyone their share. */
export const willOwe = (who: string, everyone: boolean, payer: string, amount: string): string =>
  everyone ? `The others will owe ${payer} their share.` : `${who === "Me" ? "You’ll" : `${who} will`} owe ${payer} ${amount}.`;

export const sameParts = (a: readonly Share[], b: readonly Share[]): boolean =>
  a.length === b.length && a.every((x) => b.some((y) => y.who === x.who && sameWho(x.coveredBy ?? [], y.coveredBy ?? [])));

/** Whether anyone would owe `payer` for it. */
export const someoneOwes = (parts: readonly Share[], people: People, payer: Who): boolean => parts.some((x) => payersFor(parts, x.who).some((w) => !payTogether(people, w, payer)));

/**
 * Who paid for something nobody has said anything about: whoever added it
 * (`by`), unless the card on it is someone else's. Then it was them if they'd
 * only be paying for themselves. Otherwise it's left open: a card alone
 * mustn't make anyone owe its holder.
 */
export function payerByCard(x: { by: string; holder: string | null; parts: readonly Share[]; people: People }): string | null {
  if (!x.holder || x.holder === x.by) return x.by;
  return someoneOwes(x.parts, x.people, userWho(x.holder)) ? null : x.holder;
}

export const isPicked = (picked: readonly Who[], c: Choice, splitting: boolean): boolean => (splitting ? c.who.every((w) => picked.includes(w)) : sameWho(c.who, picked));

/** Who's picked after tapping a choice. Someone always is. */
export function tapChoice(picked: readonly Who[], c: Choice, splitting: boolean): Who[] {
  if (!splitting) return c.who;
  if (!c.who.every((w) => picked.includes(w))) return [...picked, ...c.who.filter((w) => !picked.includes(w))];
  const rest = picked.filter((w) => !c.who.includes(w));
  return rest.length ? rest : [...picked];
}

/** Back from splitting to a single choice. People who pay together stay together. */
export const justOne = (picked: readonly Who[], all: readonly Choice[]): Who[] => all.find((c) => sameWho(c.who, picked))?.who ?? picked.slice(0, 1);
