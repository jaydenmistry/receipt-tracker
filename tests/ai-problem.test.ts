import { describe, expect, it } from "vitest";
import { findProblem, needsAdmin, signInRejected } from "@/lib/ai/problem";
import { AiError } from "@/lib/ai/types";

describe("what went wrong with Claude", () => {
  it("tells a sign-in that has to be fixed from everything that passes", () => {
    expect(findProblem(new AiError("NotAuthenticated", "x"))).toBe("login");
    expect(findProblem(new AiError("NotConfigured", "x"))).toBe("login");
    expect(findProblem(new AiError("UsageLimited", "x"))).toBe("limit");
    for (const kind of ["Timeout", "Refused", "BadOutput", "Unavailable"] as const) {
      expect(findProblem(new AiError(kind, "x"))).toBe("failed");
      expect(needsAdmin(new AiError(kind, "x"))).toBe(false);
    }
    expect(findProblem(new Error("disk full"))).toBe("failed");
    expect(needsAdmin(new Error("disk full"))).toBe(false);
  });

  it("counts a rejected sign-in as a problem until Claude reads something again", () => {
    const rejected = { at: "2026-06-02T10:00:00.000Z", kind: "NotAuthenticated" };
    expect(signInRejected(rejected, null)).toBe(true);
    expect(signInRejected(rejected, "2026-06-01T10:00:00.000Z")).toBe(true);
    expect(signInRejected(rejected, "2026-06-02T10:05:00.000Z")).toBe(false);
    expect(signInRejected(null, null)).toBe(false);
    // No token at all is reported by the worker itself.
    expect(signInRejected({ ...rejected, kind: "NotConfigured" }, null)).toBe(false);
  });
});
