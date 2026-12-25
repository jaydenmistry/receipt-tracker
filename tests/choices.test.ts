import { describe, expect, it } from "vitest";
import type { PersonOption } from "@/lib/split";
import { called, choices, covers, coversOn, coverText, evenParts, isPicked, justOne, partsOf, payerByCard, payTogether, sameParts, someoneOwes, startsWith, tapChoice, willOwe } from "@/lib/split/choices";

const p = (who: string, short: string, groupId: string | null = null, household = true): PersonOption => ({ who, name: `${short} Vale`, short, color: "#000", household, groupId, group: groupId && "Parents" });
const people = [p("u:dad", "Otto", "g1"), p("u:me", "Ivy"), p("u:mom", "Greta", "g1"), p("c:jo", "Jo", null, false)];
const all = choices(people, "u:me");
const by = (label: string) => all.find((c) => c.label === label)!;

describe("who it's for", () => {
  it("offers me, then people who pay together, then everyone at once, then each of them", () => {
    expect(all.map((c) => c.label)).toEqual(["Me", "Parents", "Everyone", "Otto", "Greta", "Jo"]);
    expect(by("Parents").who).toEqual(["u:dad", "u:mom"]);
    // The household, relatives without an account included, but not a friend.
    expect(by("Everyone").who).toEqual(["u:dad", "u:me", "u:mom"]);
  });
  it("leaves out a group that only one of can be picked, and an everyone that says nothing new", () => {
    expect(choices(people.slice(0, 2), "u:me").map((c) => c.label)).toEqual(["Me", "Otto"]);
    expect(choices([p("u:dad", "Otto", "g1"), p("u:mom", "Greta", "g1"), p("u:me", "Ivy", "g1")], "u:me").map((c) => c.label)).toEqual(["Me", "Parents", "Otto", "Greta"]);
  });
  it("starts out for me, or for everyone I pay together with", () => {
    expect(startsWith(all, "u:me")).toEqual(["u:me"]);
    expect(startsWith(choices(people, "u:mom"), "u:mom")).toEqual(["u:dad", "u:mom"]);
    // Nobody there to share it with yet.
    expect(startsWith(choices(people.slice(0, 2), "u:dad"), "u:dad")).toEqual(["u:dad"]);
  });
  it("knows who never owes whom", () => {
    expect(payTogether(people, "u:dad", "u:mom")).toBe(true);
    expect(payTogether(people, "u:me", "u:me")).toBe(true);
    expect(payTogether(people, "u:me", "u:mom")).toBe(false);
    expect(payTogether(people, "u:me", "c:jo")).toBe(false);
  });
  it("takes one tap for one choice", () => {
    const picked = tapChoice(["u:me"], by("Parents"), false);
    expect(picked).toEqual(["u:dad", "u:mom"]);
    expect(isPicked(picked, by("Parents"), false)).toBe(true);
    expect(isPicked(picked, by("Otto"), false)).toBe(false);
    expect(tapChoice(picked, by("Greta"), false)).toEqual(["u:mom"]);
    expect(isPicked(tapChoice(picked, by("Everyone"), false), by("Parents"), false)).toBe(false);
  });
  it("adds and takes away when splitting, down to one", () => {
    let picked = tapChoice(["u:me"], by("Parents"), true);
    expect(picked).toEqual(["u:me", "u:dad", "u:mom"]);
    expect(isPicked(picked, by("Otto"), true)).toBe(true);
    picked = tapChoice(picked, by("Otto"), true);
    expect(isPicked(picked, by("Parents"), true)).toBe(false);
    picked = tapChoice(tapChoice(picked, by("Me"), true), by("Greta"), true);
    expect(picked).toEqual(["u:mom"]);
  });
  it("goes back to one choice", () => {
    expect(justOne(["u:mom", "u:dad"], all)).toEqual(["u:dad", "u:mom"]);
    expect(justOne(["u:me", "u:mom", "u:dad"], all)).toEqual(["u:dad", "u:me", "u:mom"]);
    expect(justOne(["u:me", "u:mom"], all)).toEqual(["u:me"]);
  });
});

describe("who covers whose things", () => {
  const parents = ["u:dad", "u:mom"];
  const mine = partsOf(["u:me"], people, "u:me", parents);

  it("can be anyone in the household who'd otherwise be owed for it", () => {
    expect(covers(all, people, "u:me").map((c) => c.label)).toEqual(["Parents", "Otto", "Greta"]);
    // Not the person they pay together with, and not a friend.
    expect(covers(choices(people, "u:mom"), people, "u:mom").map((c) => c.label)).toEqual(["Ivy"]);
  });
  it("is about my part, whoever else is in on it", () => {
    expect(partsOf(["u:me", "c:jo"], people, "u:me", parents)).toEqual([{ who: "u:me", cents: null, coveredBy: parents }, { who: "c:jo", cents: null }]);
    // Bought for them: nothing of mine to cover.
    expect(partsOf(parents, people, "u:me", parents)).toEqual(evenParts(parents));
    // The other way round it's for both of them.
    expect(partsOf(parents, people, "u:mom", ["u:me"]).every((x) => x.coveredBy?.[0] === "u:me")).toBe(true);
    expect(sameParts(mine, partsOf(["u:me"], people, "u:me", [...parents].reverse()))).toBe(true);
    expect(sameParts(mine, evenParts(["u:me"]))).toBe(false);
  });
  it("means someone owes me, though it's only for me", () => {
    expect(someoneOwes(mine, people, "u:me")).toBe(true);
    expect(someoneOwes(mine, people, "u:mom")).toBe(false);
    expect(someoneOwes(evenParts(["u:me"]), people, "u:me")).toBe(false);
  });
  it("offers what's on the receipt before what's usual", () => {
    expect(coversOn(["u:me", "c:jo"], people, "u:me", parents)).toEqual([{ of: ["u:me"], by: parents }]);
    expect(coversOn(["u:me"], people, "u:me", parents, [{ who: "u:me", cents: null, coveredBy: ["u:mom"] }])).toEqual([{ of: ["u:me"], by: ["u:mom"] }]);
    // Someone else looking at it sees whose part it is.
    expect(coversOn(["u:me"], people, "u:mom", null, mine)).toEqual([{ of: ["u:me"], by: parents }]);
    expect(coversOn(parents, people, "u:me", parents)).toEqual([]);
    expect(coversOn(parents, people, "u:mom", ["u:me"])).toEqual([{ of: parents, by: ["u:me"] }]);
  });
  it("is said in words", () => {
    const say = (of: string[], by: string[], me: string, whole: boolean) => coverText({ of, by }, choices(people, me), me, whole);
    expect(say(["u:me"], parents, "u:me", true)).toBe("Parents cover it");
    expect(say(["u:me"], ["u:mom"], "u:me", false)).toBe("Greta covers my part");
    expect(say(["u:me"], parents, "u:mom", false)).toBe("We cover Ivy’s part");
    expect(say(parents, ["u:me"], "u:mom", false)).toBe("Ivy covers our part");
    expect(say(parents, ["u:me"], "u:me", false)).toBe("I cover Parents’ part");
    // A group that's gone goes by its people.
    expect(called(choices([p("u:dad", "Otto"), p("u:mom", "Greta")], "u:me"), parents)).toBe("Otto and Greta");
    expect([willOwe("Parents", false, "you", "$5.00"), willOwe("Me", false, "Otto", "$5.00"), willOwe("Everyone", true, "you", "$5.00")]).toEqual(["Parents will owe you $5.00.", "You’ll owe Otto $5.00.", "The others will owe you their share."]);
  });
  it("asks the card who paid, but never lets it make anyone owe by itself", () => {
    const paid = (holder: string | null, parts = mine) => payerByCard({ by: "me", holder, parts, people });
    expect(paid(null)).toBe("me"); // cash, or a card nobody named
    expect(paid("me")).toBe("me");
    expect(paid("dad")).toBe("dad"); // theirs already, so nobody owes
    expect(paid("sis")).toBeNull();
    expect(paid("dad", partsOf(["u:me", "c:jo"], people, "u:me", parents))).toBeNull(); // Jo would owe him
  });
});
