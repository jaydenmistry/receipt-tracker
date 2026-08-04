import "server-only";
import { env } from "@/lib/env";
import { AuthError } from "@/lib/session";

export function jsonError(status: number, error: string, extra?: Record<string, unknown>): Response {
  return Response.json({ error, ...extra }, { status, headers: { "cache-control": "no-store" } });
}

/**
 * CSRF backstop for state-changing API calls. Session cookies are SameSite=Lax
 * already; this also rejects anything whose Origin isn't the app itself.
 */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("sec-fetch-site") === "same-origin";
  try {
    return new URL(origin).origin === new URL(env.appUrl).origin;
  } catch {
    return false;
  }
}

/** Wrap a handler: auth errors become 401/403 JSON, anything else a logged 500. */
export function handle<Args extends unknown[]>(fn: (...args: Args) => Promise<Response>) {
  return async (...args: Args): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (err) {
      if (err instanceof AuthError) return jsonError(err.status, err.message);
      console.error(err);
      return jsonError(500, "Something went wrong.");
    }
  };
}
