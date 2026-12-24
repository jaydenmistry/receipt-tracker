import { describe, expect, it } from "vitest";
import type { PersonOption } from "@/lib/split";
import { choices, isPicked, justOne, tapChoice } from "@/lib/split/choices";

const p = (who: string, short: string, groupId: string | null = null): PersonOption => ({ who, name: `${short} Vale`, short, color: "#000", household: true, groupId, group: groupId && "Parents" });
const people = [p("u:dad", "Otto", "g1"), p("u:me", "Ivy"), p("u:mom", "Greta", "g1"), p("c:jo", "Jo")];
const all = choices(people, "u:me");
const by = (label: string) => all.find((c) => c.label === label)!;

describe("who it's for", () => {
  it("offers me, then people who pay together, then everyone", () => {
    expect(all.map((c) => c.label)).toEqual(["Me", "Parents", "Otto", "Greta", "Jo"]);
    expect(by("Parents").who).toEqual(["u:dad", "u:mom"]);
  });
  it("leaves out a group that only one of can be picked", () => {
    expect(choices(people.slice(0, 2), "u:me").map((c) => c.label)).toEqual(["Me", "Otto"]);
  });
  it("takes one tap for one choice", () => {
    const picked = tapChoice(["u:me"], by("Parents"), false);
    expect(picked).toEqual(["u:dad", "u:mom"]);
    expect(isPicked(picked, by("Parents"), false)).toBe(true);
    expect(isPicked(picked, by("Otto"), false)).toBe(false);
    expect(tapChoice(picked, by("Greta"), false)).toEqual(["u:mom"]);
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
    expect(justOne(["u:me", "u:mom", "u:dad"], all)).toEqual(["u:me"]);
  });
});
