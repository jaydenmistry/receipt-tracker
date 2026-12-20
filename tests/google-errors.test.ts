import { describe, expect, it } from "vitest";
import { googleError } from "@/lib/google-errors";

describe("what a failed Google sign-in says", () => {
  it("knows the common ones, in either case", () => {
    expect(googleError("access_denied")).toMatch(/cancelled/);
    expect(googleError("ACCOUNT_DISABLED")).toMatch(/turned off/);
  });
  it("says nothing without an error, and never repeats what's in the address", () => {
    for (const none of [undefined, "", ["a", "b"]]) expect(googleError(none)).toBeNull();
    for (const odd of ["Call 555-0100", "constructor", "__proto__"]) expect(googleError(odd)).toBe("Google sign-in didn’t work. Try again, or sign in another way.");
  });
});
