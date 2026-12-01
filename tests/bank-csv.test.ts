import { describe, expect, it } from "vitest";
import { detectColumns, fingerprints, last4InName, outIsNegative, parseAmount, parseCsv, parseDate, readCharges, readTable } from "@/lib/bank/csv";
import type { AccountKind } from "@/lib/bank/describe";

/** Reads a file the way the upload sheet does. Every file here is made up. */
function read(text: string, account: AccountKind = "card") {
  const t = readTable(parseCsv(text));
  const c = detectColumns(t);
  if (!c) return null;
  return { columns: c, ...readCharges(t, c, account, outIsNegative(t, c, account)) };
}
const brief = (r: ReturnType<typeof read>) => r!.rows.map((x) => [x.date, x.description, x.cents, x.kind]);

describe("cells", () => {
  it("handles quotes, commas, blank lines and Windows line ends", () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","say ""hi"""\r\n\r\n"two\nlines",3')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
      ["two\nlines", "3"],
    ]);
    expect(parseCsv("Date;Amount\n1;2")[0]).toEqual(["Date", "Amount"]);
  });
  it("reads amounts however they're written", () => {
    expect(["$1,234.50", "(12.00)", "-3", "12.00-", "12.00 CR", "+5.1", ".99", "−4.00"].map(parseAmount)).toEqual([123450, -1200, -300, -1200, -1200, 510, 99, -400]);
    expect(["", "n/a", "12 apples"].map(parseAmount)).toEqual([null, null, null]);
  });
  it("reads dates in the usual orders", () => {
    expect(["12/19/2026", "2026-12-19", "12/9/26", "Dec 19, 2026", "19-Dec-2026", "2026-12-19T10:00:00Z", "20261219"].map((d) => parseDate(d))).toEqual(["2026-12-19", "2026-12-19", "2026-12-09", "2026-12-19", "2026-12-19", "2026-12-19", "2026-12-19"]);
    expect(parseDate("19/12/2026")).toBeNull();
    expect(parseDate("19/12/2026", true)).toBe("2026-12-19");
    expect(parseDate("02/30/2026")).toBeNull();
  });
});

describe("files from different banks", () => {
  it("purchases as minus, with a type column", () => {
    const r = read(`Transaction Date,Post Date,Description,Category,Type,Amount,Memo
12/18/2026,12/19/2026,KROGER #420,Groceries,Sale,-54.12,
12/17/2026,12/18/2026,TST* CORNER CAFE,Food & Drink,Sale,-18.40,
12/15/2026,12/15/2026,Payment Thank You-Mobile,,Payment,400.00,
12/14/2026,12/15/2026,TARGET 00012345,Shopping,Return,21.99,`);
    expect(r!.columns.bought).toBe(true);
    expect(brief(r)).toEqual([
      ["2026-12-18", "KROGER #420", 5412, "purchase"],
      ["2026-12-17", "TST* CORNER CAFE", 1840, "purchase"],
      ["2026-12-15", "Payment Thank You-Mobile", -40000, "transfer"],
      ["2026-12-14", "TARGET", -2199, "refund"],
    ]);
  });
  it("purchases as plus", () => {
    const r = read(`Trans. Date,Post Date,Description,Amount,Category
12/18/2026,12/18/2026,"SHELL OIL 5744 ATLANTA GA",41.07,Gasoline
12/12/2026,12/12/2026,INTERNET PAYMENT - THANK YOU,-250.00,Payments and Credits`);
    expect(brief(r)).toEqual([
      ["2026-12-18", "SHELL OIL 5744 ATLANTA GA", 4107, "purchase"],
      ["2026-12-12", "INTERNET PAYMENT - THANK YOU", -25000, "transfer"],
    ]);
  });
  it("money out and in apart, with a card number and pending lines", () => {
    const r = read(`Status,Date,Description,Debit,Credit,Card No.
Pending,12/20/2026,SOMETHING PENDING,9.00,,1111
Cleared,12/18/2026,COFFEE SHOP,4.50,,1111
Cleared,12/18/2026,AUTOPAY PAYMENT,,-120.00,1111`);
    expect(r!.pending).toBe(1);
    expect(r!.rows.map((x) => [x.cents, x.kind, x.last4])).toEqual([
      [450, "purchase", "1111"],
      [-12000, "transfer", "1111"],
    ]);
  });
  it("checking, with DEBIT or CREDIT in a column called Details", () => {
    const r = read(
      `Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #
DEBIT,12/18/2026,"Zelle payment to Pat Doe 12345678901",-50.00,QUICKPAY_DEBIT,100.00,,
CREDIT,12/17/2026,"Zelle payment from Lee Roe 98765432100",40.00,QUICKPAY_CREDIT,150.00,,
DEBIT,12/16/2026,"KROGER #420 ATLANTA GA 12/15",-32.10,DEBIT_CARD,110.00,,
DEBIT,12/15/2026,"CHASE CREDIT CRD AUTOPAY PPD ID: 4760039224",-900.00,ACH_DEBIT,142.10,,`,
      "checking",
    );
    expect(brief(r)).toEqual([
      ["2026-12-18", "Zelle payment to Pat Doe", 5000, "transfer"],
      ["2026-12-17", "Zelle payment from Lee Roe", -4000, "income"],
      ["2026-12-16", "KROGER #420 ATLANTA GA 12/15", 3210, "purchase"],
      ["2026-12-15", "CHASE CREDIT CRD AUTOPAY PPD ID:", 90000, "transfer"],
    ]);
  });
  it("a summary above the column names", () => {
    const r = read(
      `Description,,Summary Amt.
Beginning balance as of 12/01/2026,,"1,000.00"
Total credits,,"200.00"

Date,Description,Amount,Running Bal.
12/01/2026,Beginning balance as of 12/01/2026,,"1,000.00"
12/02/2026,"CORNER CAFE 12/01 PURCHASE ATLANTA GA","-12.00","988.00"`,
      "checking",
    );
    expect(r!.unread).toBe(1);
    expect(r!.rows.map((x) => x.cents)).toEqual([1200]);
  });
  it("no column names at all", () => {
    const r = read(`"12/18/2026","-54.12","*","","KROGER 420 ATLANTA GA"
"12/17/2026","-6.25","*","","CORNER CAFE ATLANTA GA"
"12/16/2026","300.00","*","","ONLINE PAYMENT THANK YOU"`);
    expect(r!.rows.map((x) => [x.cents, x.kind])).toEqual([
      [5412, "purchase"],
      [625, "purchase"],
      [-30000, "transfer"],
    ]);
  });
  it("all amounts plus, told apart by the type", () => {
    const r = read(
      `Account Number,Transaction Description,Transaction Date,Transaction Type,Transaction Amount,Balance
9911,Debit Card Purchase - CORNER CAFE,12/18/26,Debit,12.00,88.00
9911,Deposit from PAYROLL,12/15/26,Credit,100.00,100.00`,
      "checking",
    );
    expect(r!.rows.map((x) => [x.cents, x.kind])).toEqual([
      [1200, "purchase"],
      [-10000, "income"],
    ]);
  });
  it("says so when it can't tell", () => {
    expect(read("When,What,How much\n12/18/2026,CAFE,4.00")).toBeNull();
    expect(read("hello\nworld")).toBeNull();
  });
});

describe("uploading twice", () => {
  const row = (date: string, description: string, cents: number) => ({ date, description, cents, last4: null });
  it("marks the same charge the same, and keeps two real ones", () => {
    const a = fingerprints([row("2026-12-18", "Cafe #1", 450), row("2026-12-18", "Cafe #1", 450), row("2026-12-19", "Cafe #1", 450)]);
    expect(new Set(a).size).toBe(3);
    const b = fingerprints([row("2026-12-19", "CAFE  1", 450), row("2026-12-18", "Cafe #1", 450)]);
    expect(a).toEqual(expect.arrayContaining(b));
  });
  it("finds the card in a file's name", () => {
    expect(last4InName("Chase4417_Activity20261201_20261222.CSV")).toBe("4417");
    expect(last4InName("activity-1004.csv")).toBe("1004");
    expect(last4InName("Statement 2026.csv")).toBeNull();
    expect(last4InName("export.csv")).toBeNull();
  });
});
