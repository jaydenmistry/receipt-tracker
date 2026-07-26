import { describe, expect, it } from "vitest";
import { merchantKey, tidyMerchantName } from "@/lib/merchants";

describe("merchantKey", () => {
  it("collapses store numbers and suffixes", () => {
    expect(merchantKey("WAL-MART SUPERCENTER #1234")).toBe(merchantKey("Walmart"));
    expect(merchantKey("Trader Joe's #552")).toBe("traderjoes");
    expect(merchantKey("The Home Depot 0123")).toBe("homedepot");
    expect(merchantKey("Costco Wholesale")).toBe("costcowholesale");
    expect(merchantKey("H&M")).toBe("handm");
  });
  it("tidies shouting names", () => {
    expect(tidyMerchantName("TRADER JOE'S #552")).toBe("Trader Joe's");
    expect(tidyMerchantName("Shell")).toBe("Shell");
  });
});
