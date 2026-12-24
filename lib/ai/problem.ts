import { AiError } from "./types";

/** Nothing works until an admin puts it right. Every other failure passes by itself. */
export const needsAdmin = (err: unknown): err is AiError => err instanceof AiError && (err.kind === "NotAuthenticated" || err.kind === "NotConfigured");

/** Claude turned the server's sign-in down, and hasn't read anything since. */
export function signInRejected(last: { at: string; kind: string } | null, lastSuccess: string | null): boolean {
  return last?.kind === "NotAuthenticated" && (!lastSuccess || Date.parse(last.at) > Date.parse(lastSuccess));
}

/** Why the receipts in a photo weren't found, for the screen where they're outlined. */
export function findProblem(err: unknown): "login" | "limit" | "failed" {
  if (needsAdmin(err)) return "login";
  return err instanceof AiError && err.kind === "UsageLimited" ? "limit" : "failed";
}
