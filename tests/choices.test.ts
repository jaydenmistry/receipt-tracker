import { describe, expect, it } from "vitest";
import type { PersonOption } from "@/lib/split";
import { choices, isPicked, justOne, payTogether, startsWith, tapChoice } from "@/lib/split/choices";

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
