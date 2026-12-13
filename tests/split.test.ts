import { describe, expect, it } from "vitest";
import { type Entry, facing, guessRepayments, ledgers, sinceEven } from "@/lib/split/balances";
import { outsideCents, outsideFraction, shareOut, type SplitInput, shortNames } from "@/lib/split/shares";

const [alex, sam, pat] = ["u:alex", "u:sam", "c:pat"];
const even = (total: number, ...who: string[]): SplitInput => ({ total, payer: alex!, mode: "even", people: who.map((w) => ({ who: w, cents: null })), lines: [] });
const parts = (x: SplitInput) => Object.fromEntries(shareOut(x).parts);
const sum = (x: SplitInput) => [...shareOut(x).parts.values()].reduce((a, b) => a + b, 0);

describe("shares", () => {
  it("splits evenly, and the payer keeps the odd cent", () => {
    expect(parts(even(1000, sam!, pat!, alex!))).toEqual({ [alex!]: 334, [sam!]: 333, [pat!]: 333 });
    expect(parts(even(8000, sam!, pat!))).toEqual({ [sam!]: 4000, [pat!]: 4000 });
    expect(parts(even(-1000, alex!, sam!))).toEqual({ [alex!]: -500, [sam!]: -500 });
  });
  it("uses typed amounts, and says so when they stop adding up", () => {
    const x = (total: number): SplitInput => ({ total, payer: alex!, mode: "amount", people: [{ who: sam!, cents: 3000 }, { who: pat!, cents: 1000 }], lines: [] });
    expect(shareOut(x(4000))).toEqual({ parts: new Map([[sam, 3000], [pat, 1000]]), off: false });
    // The total went up: the rest is the payer's, not a surprise for the others.
    expect(shareOut(x(4500))).toEqual({ parts: new Map([[sam, 3000], [pat, 1000], [alex, 500]]), off: true });
    expect(parts(x(2000))).toEqual({ [sam!]: 1500, [pat!]: 500 });
    expect(shareOut(x(2000)).off).toBe(true);
  });
  it("splits by item, with tax, tip and discounts in proportion", () => {
    const x: SplitInput = {
      total: 5500,
      payer: alex!,
      mode: "item",
      people: [{ who: alex!, cents: null }, { who: sam!, cents: null }],
      lines: [{ cents: 3000, who: [sam!] }, { cents: 1000, who: [alex!] }, { cents: 2000, who: [alex!, sam!] }, { cents: -1000, who: [] }],
    };
    expect(shareOut(x)).toEqual({ parts: new Map([[alex, 1833], [sam, 3667]]), off: false });
    // A new line nobody was given counts as the payer's until someone looks.
    expect(shareOut({ ...x, total: 6500, lines: [...x.lines, { cents: 1000, who: [] }] }).off).toBe(true);
    expect(shareOut({ ...x, lines: [] })).toEqual({ parts: new Map([[alex, 5500], [sam, 0]]), off: true });
  });
  it("always adds up to the cent", () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    const everyone = [alex!, sam!, pat!, "u:d", "c:e"];
    for (let i = 0; i < 2000; i++) {
      const total = rnd(50000) - 5000;
      const people = everyone.slice(0, 1 + rnd(5)).map((who) => ({ who, cents: rnd(9000) }));
      const lines = Array.from({ length: rnd(9) }, () => ({ cents: rnd(4000) - 300, who: people.filter(() => rnd(2)).map((p) => p.who) }));
      for (const mode of ["even", "amount", "item"] as const) expect(sum({ total, payer: everyone[rnd(5)]!, mode, people, lines })).toBe(total);
    }
  });
  it("knows what's for people outside the household", () => {
    expect(outsideCents(even(8000, sam!, pat!), new Set([pat!]))).toBe(4000);
    expect(outsideCents(even(8000, sam!, alex!), new Set())).toBe(0);
    const line = { cents: 900, who: [pat!, sam!, alex!] };
    expect(outsideFraction({ ...even(900, pat!, sam!, alex!), mode: "item", lines: [line] }, new Set([pat!]), line)).toBeCloseTo(1 / 3);
    expect(outsideFraction(even(8000, sam!, pat!), new Set([pat!]), line)).toBe(0.5);
  });
});

let at = 0;
const bought = (paidBy: string, forWho: string, cents: number, id = `r${++at}`): Entry => ({ id, kind: "receipt", at: ++at, date: "2026-12-10", paidBy, forWho, cents });
const paid = (paidBy: string, forWho: string, cents: number): Entry => ({ id: `p${++at}`, kind: "payment", at: ++at, date: "2026-12-12", paidBy, forWho, cents });
const [mom, dad] = ["u:mom", "u:dad"];
const together = (who: string) => (who === mom || who === dad ? "g:parents" : who);

describe("balances", () => {
  it("nets two people, and never goes through a third", () => {
    const l = ledgers([bought(alex!, sam!, 5000), bought(sam!, alex!, 2000), bought(sam!, mom!, 700)], (w) => w);
    expect(facing(l.get("u:alex~u:sam")!, alex!)).toMatchObject({ other: sam, net: 3000 });
    expect(facing(l.get("u:alex~u:sam")!, sam!)).toMatchObject({ other: alex, net: -3000 });
    expect(facing(l.get("u:mom~u:sam")!, sam!).net).toBe(700);
    expect(l.has("u:alex~u:mom")).toBe(false);
  });
  it("keeps one balance for people who pay together", () => {
    const l = ledgers([bought(alex!, mom!, 1000, "same"), bought(alex!, dad!, 500, "same"), bought(mom!, dad!, 900), paid(dad!, alex!, 1500)], together);
    expect(l.size).toBe(1);
    const x = facing([...l.values()][0]!, alex!);
    expect(x).toMatchObject({ other: "g:parents", net: 0 });
    expect(x.lines.map((y) => y.cents)).toEqual([1500, -1500]);
  });
  it("a friend's share is never the others' to pay back", () => {
    const { parts: p } = shareOut(even(8000, mom!, pat!));
    const l = ledgers([...p].map(([who, cents]) => bought(alex!, who, cents, "dinner")), together);
    expect(facing(l.get("g:parents~u:alex")!, alex!).net).toBe(4000);
    expect(facing(l.get("c:pat~u:alex")!, alex!).net).toBe(4000);
  });
  it("starts the open list after the last time they were even", () => {
    const l = facing([...ledgers([bought(alex!, sam!, 5000), paid(sam!, alex!, 5000), bought(alex!, sam!, 1200), paid(sam!, alex!, 200)], (w) => w).values()][0]!, alex!);
    expect(l.net).toBe(1000);
    expect(sinceEven(l.lines).open.map((x) => x.cents)).toEqual([1200, -200]);
    expect(sinceEven(l.lines).settled).toHaveLength(2);
  });
});

describe("repayments on a bank account", () => {
  const owes = (party: string, name: string, net: number, open = [net]) => ({ party, names: [name], net, open: open.map((cents) => ({ cents, date: "2026-12-10" })) });
  const zelle = (description: string, cents: number, date = "2026-12-15") => ({ id: description, date, cents, description });
  it("goes by name first, then by amount", () => {
    const people = [owes("c:pat", "Pat Lee", 4000), owes("g:p", "Dana Rivera", 9000, [4000, 5000])];
    expect(guessRepayments([zelle("Zelle payment from PAT LEE", 2500)], people)).toEqual([{ chargeId: "Zelle payment from PAT LEE", party: "c:pat" }]);
    expect(guessRepayments([zelle("Zelle payment from DANA RIVERA", 4000)], people)[0]?.party).toBe("g:p");
    expect(guessRepayments([zelle("Zelle payment", 9000)], people)[0]?.party).toBe("g:p");
  });
  it("doesn't guess between two, at pay, or before anything was owed", () => {
    const people = [owes("c:pat", "Pat Lee", 4000), owes("g:p", "Dana Rivera", 9000, [4000, 5000])];
    expect(guessRepayments([zelle("ACME PAYROLL", 4000)], people)).toEqual([]);
    expect(guessRepayments([zelle("Zelle payment from PAT LEE", 4000, "2026-12-01")], people)).toEqual([]);
    expect(guessRepayments([zelle("Zelle payment", 4000)], [people[0]!, owes("c:x", "Jo Kim", 4000)])).toEqual([]);
    expect(guessRepayments([zelle("Zelle payment", 1234)], people)).toEqual([]);
  });
});

it("two people with the same first name are never called the same", () => {
  expect(shortNames(["Sam Rivera", "Alex Admin", "sam Field", "Jo"])).toEqual(["Sam Rivera", "Alex", "sam Field", "Jo"]);
});
