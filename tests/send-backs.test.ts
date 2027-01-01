import { describe, expect, it } from "vitest";
import { aboutWhich, asks, chargedAgain, keptForReturns, type Known, likelyRefunds, matchRefunds, type OnCard, type Paper, type Progress, quietFrom, refundsFor, reminderDue, sameThing, stageOf, titleOf, type Waiting } from "@/lib/send-backs/logic";

const TODAY = "2027-02-10";
const item = (name: string, printed: string | null = null) => ({ name, printed, quantity: 1 });

const progress = (over: Partial<Progress> = {}): Progress => ({ sendBy: null, droppedOn: null, asksWhich: false, outcome: null, quietUntil: null, contactedOn: null, againChargeId: null, againSettledAt: null, maybeChargeId: null, ...over });

describe("where a return stands", () => {
  it("goes from the slip, to the counter, to the money", () => {
    expect(stageOf(progress())).toBe("to_drop");
    expect(stageOf(progress({ droppedOn: "2027-02-01" }))).toBe("waiting");
    expect(stageOf(progress({ droppedOn: "2027-02-01", outcome: "refunded" }))).toBe("done");
    // The money can come before anyone says it went.
    expect(stageOf(progress({ outcome: "refunded" }))).toBe("done");
  });

  it("asks after two weeks, and is late after thirty days", () => {
    expect(asks(progress({ droppedOn: "2027-01-28" }), TODAY)).toBeNull(); // 13 days
    expect(asks(progress({ droppedOn: "2027-01-27" }), TODAY)).toBe("ask"); // 14
    expect(asks(progress({ droppedOn: "2027-01-12" }), TODAY)).toBe("ask"); // 29
    expect(asks(progress({ droppedOn: "2027-01-11" }), TODAY)).toBe("late"); // 30
  });

  it("is quiet after \u201cnot yet\u201d until it's late, or for a week", () => {
    expect(quietFrom("2027-01-27", TODAY)).toBe("2027-02-26"); // the 30th day
    expect(quietFrom("2027-01-12", TODAY)).toBe("2027-02-17"); // that's tomorrow: a week from now
    expect(quietFrom("2026-12-01", TODAY)).toBe("2027-02-17");
    expect(asks(progress({ droppedOn: "2026-12-01", quietUntil: "2027-02-11" }), TODAY)).toBeNull();
    expect(asks(progress({ droppedOn: "2026-12-01", quietUntil: TODAY }), TODAY)).toBe("late");
  });

  it("says so when the day to send it by has passed, but not once it went", () => {
    expect(asks(progress({ sendBy: TODAY }), TODAY)).toBeNull();
    expect(asks(progress({ sendBy: "2027-02-09" }), TODAY)).toBe("overdue");
    expect(asks(progress({ sendBy: "2027-02-09", droppedOn: "2027-02-08" }), TODAY)).toBeNull();
    expect(asks(progress({ sendBy: "2027-02-09", outcome: "kept" }), TODAY)).toBeNull();
  });

  it("asks which one a drop-off receipt is for before anything else", () => {
    expect(asks(progress({ droppedOn: "2026-12-01", asksWhich: true }), TODAY)).toBe("which");
  });

  it("mentions a second charge until someone says what it was", () => {
    const back = { droppedOn: "2027-01-01", outcome: "refunded", againChargeId: "c" };
    expect(asks(progress(back), TODAY)).toBe("again");
    expect(asks(progress({ ...back, againSettledAt: new Date() }), TODAY)).toBeNull();
  });
});

describe("reminders", () => {
  it("a week and two days before the last day, and once after it", () => {
    const by = (sendBy: string) => reminderDue(progress({ sendBy }), TODAY);
    expect(by("2027-02-18")).toBeNull();
    expect(by("2027-02-17")).toEqual({ stage: "send:7", about: "send", days: 7 });
    expect(by("2027-02-12")).toEqual({ stage: "send:2", about: "send", days: 2 });
    expect(by(TODAY)).toEqual({ stage: "send:2", about: "send", days: 0 });
    expect(by("2027-02-09")).toEqual({ stage: "send:over", about: "overdue", days: -1 });
    expect(reminderDue(progress(), TODAY)).toBeNull();
  });

  it("when a refund is slow, when it's late, and after each \u201cnot yet\u201d", () => {
    expect(reminderDue(progress({ droppedOn: "2027-01-27" }), TODAY)).toMatchObject({ stage: "refund:14", about: "ask", days: 14 });
    expect(reminderDue(progress({ droppedOn: "2027-01-11" }), TODAY)).toMatchObject({ stage: "refund:30", about: "late", days: 30 });
    expect(reminderDue(progress({ droppedOn: "2027-01-01", quietUntil: TODAY }), TODAY)).toMatchObject({ stage: `again:${TODAY}`, about: "late", days: 40 });
    expect(reminderDue(progress({ droppedOn: "2027-01-01", quietUntil: "2027-02-12" }), TODAY)).toBeNull();
    expect(reminderDue(progress({ droppedOn: "2027-01-01", outcome: "refunded" }), TODAY)).toBeNull();
    // Nobody is hurried about a send-by date while it's unclear what it even is.
    expect(reminderDue(progress({ asksWhich: true, sendBy: TODAY }), TODAY)).toBeNull();
  });
});

it("is called by what's in it", () => {
  expect(titleOf({ store: "Amazon", items: [item("Table protector pad")] })).toBe("Table protector pad");
  expect(titleOf({ store: "Amazon", items: [item("Desk lamp"), item("Mug"), item("Rug")] })).toBe("Desk lamp and 2 more");
  expect(titleOf({ store: "Amazon", items: [] })).toBe("Return to Amazon");
  expect(titleOf({ store: null, items: [] })).toBe("Return");
  expect(titleOf({ store: null, items: [], asksWhich: true })).toBe("Drop-off receipt");
});

describe("which return a paper is about", () => {
  const known = (id: string, over: Partial<Known> = {}): Known => ({ id, store: "Amazon", items: [item("Desk lamp")], returnNumber: null, orderNumber: null, trackingNumber: null, droppedOn: null, asksWhich: false, over: false, hasSlip: true, ...over });
  const paper = (kind: Paper["kind"], over: Partial<Paper> = {}): Paper => ({ kind, store: "Amazon", items: [], sendBy: null, place: null, droppedOn: null, returnNumber: null, orderNumber: null, trackingNumber: null, cents: null, ...over });
  const NONE = { sure: [], maybe: [] };

  it("goes by the number, however it's spaced, even when that one is over", () => {
    const list = [known("a", { returnNumber: "100 200 300", over: true }), known("b", { returnNumber: "999" })];
    expect(aboutWhich(paper("slip", { returnNumber: "100-200-300" }), list)).toEqual({ sure: ["a"], maybe: [] });
    expect(aboutWhich(paper("drop_off", { returnNumber: "100200300" }), list)).toEqual({ sure: ["a"], maybe: [] });
    expect(aboutWhich(paper("drop_off", { trackingNumber: "1Z 999" }), [known("c", { trackingNumber: "1Z999" })])).toEqual({ sure: ["c"], maybe: [] });
  });

  it("another number is another return, also of the same thing", () => {
    const list = [known("a", { returnNumber: "111" })];
    expect(aboutWhich(paper("slip", { returnNumber: "222", items: [item("Desk lamp")] }), list)).toEqual(NONE);
    expect(aboutWhich(paper("drop_off", { returnNumber: "222" }), list)).toEqual(NONE);
  });

  it("a slip goes with what was typed in without one", () => {
    expect(aboutWhich(paper("slip", { returnNumber: "1", items: [item("Brass desk lamp")] }), [known("a", { hasSlip: false })])).toEqual({ sure: ["a"], maybe: [] });
    expect(aboutWhich(paper("slip", { items: [item("Brass desk lamp")] }), [known("a")])).toEqual(NONE);
    expect(aboutWhich(paper("slip", { items: [item("Garden hose")] }), [known("a", { hasSlip: false })])).toEqual(NONE);
  });

  it("a drop-off receipt without a number is for the only one that had to go", () => {
    const gone = known("gone", { droppedOn: "2027-01-02" });
    expect(aboutWhich(paper("drop_off"), [known("a", { returnNumber: "111" }), gone])).toEqual({ sure: ["a"], maybe: [] });
    expect(aboutWhich(paper("drop_off"), [known("a"), known("b"), gone])).toEqual({ sure: [], maybe: ["a", "b"] });
    expect(aboutWhich(paper("drop_off"), [gone])).toEqual(NONE);
    expect(aboutWhich(paper("drop_off", { store: "Target" }), [known("a")])).toEqual(NONE);
    // It only says who took it in.
    expect(aboutWhich(paper("drop_off", { store: null }), [known("a")])).toEqual({ sure: ["a"], maybe: [] });
  });

  it("one drop-off receipt can name several", () => {
    const list = [known("a", { items: [item("Desk lamp")] }), known("b", { items: [item("Bath towels", "QUICK DRY BATH TOWELS 4 PK")] }), known("c", { items: [item("Garden hose")] })];
    expect(aboutWhich(paper("drop_off", { items: [item("DESK LAMP BRASS"), item("BATH TOWELS")] }), list)).toEqual({ sure: ["a", "b"], maybe: [] });
    // With the number of only one of them.
    const numbered = [known("a", { returnNumber: "111" }), known("b", { returnNumber: "222", items: [item("Bath towels")] }), known("c", { returnNumber: "333" })];
    expect(aboutWhich(paper("drop_off", { returnNumber: "111", items: [item("DESK LAMP"), item("BATH TOWELS")] }), numbered)).toEqual({ sure: ["a", "b"], maybe: [] });
    // It says what's in it, and that isn't here.
    expect(aboutWhich(paper("drop_off", { items: [item("Running shoes")] }), list)).toEqual(NONE);
  });
});

it("knows a thing by its long name and its short one", () => {
  expect(sameThing([item("Table protector pad", "ACME Heavy Duty Table Protector Pad with Flannel Backing 90 x 54")], [item("HEAVY DUTY TABLE PROTECTOR")])).toBe(true);
  expect(sameThing([item("Table lamp")], [item("Table protector pad")])).toBe(false);
  expect(sameThing([item("Mug")], [item("Mug")])).toBe(true);
  expect(sameThing([], [item("Mug")])).toBe(false);
});

describe("finding the money", () => {
  const sent = (id: string, over: Partial<Waiting> = {}): Waiting => ({ id, store: "Amazon", expectedCents: 2000, droppedOn: "2027-01-10", addedOn: "2027-01-05", addedById: "me", not: [], ...over });
  const card = (id: string, cents: number, date: string, over: Partial<OnCard> = {}): OnCard => ({ id, description: "AMZN MKTP US*2B4", store: null, cents, date, shared: true, ownerId: "me", ...over });
  const found = (w: Waiting[], c: OnCard[]) => Object.fromEntries([...matchRefunds(w, c)].map(([id, list]) => [id, list.map((x) => x.id)]));

  it("the same store and amount, once it went", () => {
    expect(found([sent("a")], [card("r", 2000, "2027-01-12")])).toEqual({ a: ["r"] });
    expect(found([sent("a")], [card("r", 2000, "2027-01-09")])).toEqual({ a: ["r"] }); // a bank's day early
    expect(found([sent("a")], [card("r", 2000, "2027-01-08")])).toEqual({});
    expect(found([sent("a")], [card("r", 1999, "2027-01-12")])).toEqual({});
    expect(found([sent("a")], [card("r", 2000, "2027-01-12", { description: "TARGET.COM" })])).toEqual({});
    // Nobody said it went, but the money is there.
    expect(found([sent("a", { droppedOn: null })], [card("r", 2000, "2027-01-06")])).toEqual({ a: ["r"] });
    expect(found([sent("a", { expectedCents: null })], [card("r", 2000, "2027-01-12")])).toEqual({});
    // Somebody said that one was for something else.
    expect(found([sent("a", { not: ["r"] })], [card("r", 2000, "2027-01-12")])).toEqual({});
  });

  it("knows a store by the name its wording stands for", () => {
    expect(found([sent("a", { store: "Lark Outfitters" })], [card("r", 2000, "2027-01-12", { description: "LKO ONLINE 88", store: "Lark Outfitters" })])).toEqual({ a: ["r"] });
  });

  it("one refund settles one return, the one that went first", () => {
    const two = [sent("later", { droppedOn: "2027-01-11" }), sent("first")];
    expect(found(two, [card("r", 2000, "2027-01-12")])).toEqual({ first: ["r"] });
    expect(found(two, [card("r", 2000, "2027-01-12"), card("s", 2000, "2027-01-15")])).toEqual({ first: ["r"], later: ["s"] });
  });

  it("adds up a few, but never takes a part from the return it's all of", () => {
    expect(found([sent("a", { expectedCents: 5000 })], [card("r", 2000, "2027-01-12"), card("s", 3000, "2027-01-13")])).toEqual({ a: ["r", "s"] });
    expect(found([sent("a", { expectedCents: 5000 }), sent("b", { droppedOn: "2027-01-11" })], [card("r", 2000, "2027-01-12"), card("s", 3000, "2027-01-13")])).toEqual({ b: ["r"] });
  });

  it("leaves a private account alone, except for its owner's returns", () => {
    const theirs = card("r", 2000, "2027-01-12", { shared: false, ownerId: "them" });
    expect(found([sent("a")], [theirs])).toEqual({});
    expect(refundsFor(sent("a"), [theirs])).toEqual([]);
    expect(found([sent("a", { addedById: "them" })], [theirs])).toEqual({ a: ["r"] });
  });

  it("asks about one that may be it, when nobody said how much", () => {
    const maybe = (w: Waiting[], c: OnCard[]) => Object.fromEntries([...likelyRefunds(w, c)].map(([id, x]) => [id, x.id]));
    const unknown = { expectedCents: null };
    expect(maybe([sent("a", unknown)], [card("r", 1234, "2027-01-12")])).toEqual({ a: "r" });
    // Less than it should be is worth asking about, much less or more isn't.
    expect(maybe([sent("a")], [card("r", 1700, "2027-01-12")])).toEqual({ a: "r" });
    expect(maybe([sent("a")], [card("r", 900, "2027-01-12"), card("s", 2100, "2027-01-12")])).toEqual({});
    // It has to have gone first, and each refund is offered once, to what went first.
    expect(maybe([sent("a", { ...unknown, droppedOn: null })], [card("r", 1234, "2027-01-12")])).toEqual({});
    expect(maybe([sent("later", { ...unknown, droppedOn: "2027-01-11" }), sent("first", unknown)], [card("r", 1234, "2027-01-12")])).toEqual({ first: "r" });
    expect(maybe([sent("later", { ...unknown, droppedOn: "2027-01-11" }), sent("first", { ...unknown, not: ["r"] })], [card("r", 1234, "2027-01-12")])).toEqual({ later: "r" });
    // There's a receipt for it, or it's on an account nobody else may hear about.
    expect(maybe([sent("a", unknown)], [card("r", 1234, "2027-01-12", { explained: true }), card("s", 1234, "2027-01-12", { shared: false })])).toEqual({});
  });

  it("notices when they charge it again", () => {
    const back = { store: "Amazon", refundedCents: 2000, refundedOn: "2027-01-12", chargeId: null, addedById: "me" };
    const bought = card("p", 2000, "2026-12-20");
    expect(chargedAgain(back, [bought, card("x", 2000, "2027-02-01")])?.id).toBe("x");
    expect(chargedAgain(back, [bought, card("x", 2100, "2027-02-01")])).toBeNull();
    expect(chargedAgain(back, [bought, card("x", 2000, "2027-04-01")])).toBeNull();
    // A subscription costs the same every month.
    expect(chargedAgain(back, [bought, card("q", 2000, "2027-01-02"), card("x", 2000, "2027-02-01")])).toBeNull();
    // They said which charge it was, so that one doesn't count as one more.
    expect(chargedAgain({ ...back, chargeId: "p" }, [bought, card("x", 2000, "2027-02-01")])?.id).toBe("x");
    expect(chargedAgain({ ...back, chargeId: "p" }, [bought, card("q", 2000, "2027-01-02"), card("x", 2000, "2027-02-01")])).toBeNull();
  });
});

it("keeps only refunds from a card that's there to notice them", () => {
  const owed = [{ store: "Amazon", refundedCents: null, refundedOn: null }, { store: "Amazon", refundedCents: 2000, refundedOn: "2027-01-12" }];
  const row = (cents: number, over: { kind?: string; description?: string; date?: string } = {}) => ({ cents, kind: cents < 0 ? "refund" : "purchase", description: "AMZN MKTP US*2B4", date: "2027-01-20", ...over });
  expect(keptForReturns(row(-1500), owed)).toBe(true);
  expect(keptForReturns(row(-1500, { description: "TARGET.COM" }), owed)).toBe(true); // that one may be added tomorrow
  // What they buy is nobody's business, unless it takes a refund back.
  expect(keptForReturns(row(5000), owed)).toBe(false);
  expect(keptForReturns(row(2000, { description: "TARGET.COM" }), owed)).toBe(false);
  expect(keptForReturns(row(2000), owed)).toBe(true);
  expect(keptForReturns(row(2000, { date: "2027-01-10" }), owed)).toBe(false);
  // Paying the card's bill, and a friend's money.
  expect(keptForReturns(row(-40000, { kind: "transfer", description: "Payment Thank You" }), owed)).toBe(false);
  expect(keptForReturns(row(-2500, { kind: "income", description: "ZELLE FROM PAT" }), owed)).toBe(false);
  // A checking account calls a refund income. Wages from the same company aren't one.
  expect(keptForReturns(row(-1500, { kind: "income", description: "AMAZON.COM CREDIT" }), owed)).toBe(true);
  expect(keptForReturns(row(-250000, { kind: "income", description: "AMAZON.COM PAYROLL" }), owed)).toBe(false);
});

it("asks about money that came in before asking whether it's late", () => {
  expect(asks(progress({ droppedOn: "2026-12-01", maybeChargeId: "c" }), TODAY)).toBe("found");
  expect(asks(progress({ droppedOn: "2026-12-01", maybeChargeId: "c", outcome: "refunded" }), TODAY)).toBeNull();
});
