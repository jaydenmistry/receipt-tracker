import { groupBy } from "@/lib/group-by";
import type { PersonOption } from "@/lib/split";
import type { Who } from "./shares";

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
export function payTogether(people: readonly Pick<PersonOption, "who" | "groupId">[], a: Who, b: Who): boolean {
  const group = (who: Who) => people.find((p) => p.who === who)?.groupId ?? who;
  return group(a) === group(b);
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
