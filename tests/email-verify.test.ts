import { describe, expect, it } from "vitest";
import { senderVerified, type HeaderLine } from "@/lib/email/verify";

const ar = (value: string): HeaderLine => ({ key: "authentication-results", line: `Authentication-Results: ${value}` });
const other = (key: string, value: string): HeaderLine => ({ key, line: `${key}: ${value}` });

const GMAIL_PASS = ar(
  "mx.google.com;\r\n       dkim=pass header.i=@gmail.com header.s=20230601 header.b=abc;\r\n       spf=pass (google.com: domain of sam@gmail.com designates 1.2.3.4 as permitted sender) smtp.mailfrom=sam@gmail.com;\r\n       dmarc=pass (p=NONE sp=QUARANTINE dis=NONE) header.from=gmail.com",
);

describe("senderVerified", () => {
  it("accepts a Gmail message whose DMARC passed for the From domain", () => {
    expect(senderVerified([other("received", "by x"), GMAIL_PASS], "sam@gmail.com")).toBe(true);
  });

  it("accepts an aligned DKIM pass without DMARC", () => {
    expect(senderVerified([ar("mx.google.com; dkim=pass header.i=@mail.example.com header.s=s1; spf=neutral")], "me@mail.example.com")).toBe(true);
    expect(senderVerified([ar("mx.google.com; dkim=pass header.d=example.com")], "me@mail.example.com")).toBe(true);
  });

  it("rejects a different From domain than the one that authenticated", () => {
    expect(senderVerified([GMAIL_PASS], "jay@example.com")).toBe(false);
    expect(senderVerified([ar("mx.google.com; dkim=pass header.i=@evil-example.com")], "jay@example.com")).toBe(false);
  });

  it("rejects failures and missing results", () => {
    expect(senderVerified([ar("mx.google.com; dkim=fail header.i=@gmail.com; spf=softfail; dmarc=fail header.from=gmail.com")], "sam@gmail.com")).toBe(false);
    expect(senderVerified([ar("mx.google.com; spf=pass smtp.mailfrom=sam@gmail.com")], "sam@gmail.com")).toBe(false);
    expect(senderVerified([other("subject", "hi")], "sam@gmail.com")).toBe(false);
  });

  it("only trusts the topmost header, from the receiving server", () => {
    // A forger's own header sits below Gmail's real verdict.
    const forged = ar("mx.google.com; dmarc=pass header.from=gmail.com");
    const realFail = ar("mx.google.com; dmarc=fail header.from=gmail.com");
    expect(senderVerified([realFail, forged], "sam@gmail.com")).toBe(false);
    // Topmost header from some other server: not trusted at all.
    expect(senderVerified([ar("evil.example; dmarc=pass header.from=gmail.com"), GMAIL_PASS], "sam@gmail.com")).toBe(false);
  });
});
