import { groupBy } from "@/lib/group-by";
import type { PersonOption } from "@/lib/split";
import type { Who } from "./shares";

/** Who a receipt can be for, as things to tap. Pure and client-safe. */

/** A person, or people who pay together: "Parents" is one tap. */
export interface Choice {
  key: string;
  label: string;
  who: Who[];
  faces: { name: string; color: string }[];
  /** "Parents owe", "Sam owes". */
  plural: boolean;
}

export const sameWho = (a: readonly Who[], b: readonly Who[]): boolean => a.length === b.length && a.every((w) => b.includes(w));

/** Me first, then people who pay together, then everyone else. */
export function choices(people: readonly PersonOption[], me: Who): Choice[] {
  const one = (p: PersonOption): Choice => ({ key: p.who, label: p.who === me ? "Me" : p.short, who: [p.who], faces: [p], plural: false });
  const together = groupBy(
    people.filter((p) => p.groupId && p.group),
    (p) => p.groupId!,
  );
  return [
    ...people.filter((p) => p.who === me).map(one),
    ...[...together].filter(([, m]) => m.length > 1).map(([id, m]): Choice => ({ key: `g:${id}`, label: m[0]!.group!, who: m.map((p) => p.who), faces: m, plural: true })),
    ...people.filter((p) => p.who !== me).map(one),
  ];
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
