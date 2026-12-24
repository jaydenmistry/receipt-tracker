import "server-only";
import { z } from "zod";
import { env } from "@/lib/env";

/**
 * The few Plaid calls this app makes. Plaid signs people in to their bank on
 * its own pages (Hosted Link), so no bank password and no Plaid script ever
 * reaches this app.
 */

export class PlaidError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(`${code}: ${message}`);
    this.name = "PlaidError";
  }
}

async function call<T>(path: string, body: Record<string, unknown>, shape: z.ZodType<T>): Promise<T> {
  const cfg = env.plaid;
  if (!cfg) throw new PlaidError("NOT_SET_UP", "Plaid keys are missing on the server.");
  let res: Response;
  try {
    res = await fetch(`${cfg.url}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "PLAID-CLIENT-ID": cfg.clientId, "PLAID-SECRET": cfg.secret },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45_000),
      redirect: "error",
      cache: "no-store",
    });
  } catch (err) {
    throw new PlaidError("UNREACHABLE", err instanceof Error ? err.message : String(err));
  }
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    // Plaid's message only: the request holds a token.
    const e = (json ?? {}) as { error_code?: string; error_message?: string };
    throw new PlaidError(e.error_code ?? `HTTP_${res.status}`, (e.error_message ?? "no details").slice(0, 300));
  }
  const parsed = shape.safeParse(json);
  if (!parsed.success) throw new PlaidError("BAD_ANSWER", `${path}: ${parsed.error.issues[0]?.path.join(".")} ${parsed.error.issues[0]?.message}`);
  return parsed.data;
}

const Account = z.object({ account_id: z.string(), name: z.string(), official_name: z.string().nullish(), mask: z.string().nullish(), type: z.string(), subtype: z.string().nullish() });
export type PlaidAccount = z.infer<typeof Account>;

const Transaction = z.object({
  transaction_id: z.string(),
  account_id: z.string(),
  /** Dollars; positive is money out. */
  amount: z.number(),
  iso_currency_code: z.string().nullish(),
  date: z.string(),
  authorized_date: z.string().nullish(),
  name: z.string().nullish(),
  original_description: z.string().nullish(),
  pending: z.boolean(),
  personal_finance_category: z.object({ primary: z.string() }).nullish(),
});
export type PlaidTransaction = z.infer<typeof Transaction>;

/** How far back a bank is asked for. Can't be changed later without connecting again. */
export const DAYS = 365;

export const createLink = (userId: string, redirect: string, accessToken?: string) =>
  call(
    "/link/token/create",
    {
      client_name: "Receipts",
      language: "en",
      country_codes: ["US"],
      user: { client_user_id: userId },
      hosted_link: { completion_redirect_uri: redirect },
      // Signing in again to a bank that's already connected names no products.
      ...(accessToken ? { access_token: accessToken } : { products: ["transactions"], transactions: { days_requested: DAYS } }),
    },
    z.object({ link_token: z.string(), hosted_link_url: z.string() }),
  );

export const getLink = (linkToken: string) =>
  call(
    "/link/token/get",
    { link_token: linkToken },
    z.object({
      link_sessions: z
        .array(
          z.object({
            finished_at: z.string().nullish(),
            results: z.object({ item_add_results: z.array(z.object({ public_token: z.string(), institution: z.object({ institution_id: z.string().nullish(), name: z.string().nullish() }).nullish() })).nullish() }).nullish(),
          }),
        )
        .nullish(),
    }),
  );

export const exchange = (publicToken: string) => call("/item/public_token/exchange", { public_token: publicToken }, z.object({ access_token: z.string(), item_id: z.string() }));

export const getAccounts = (accessToken: string) => call("/accounts/get", { access_token: accessToken }, z.object({ accounts: z.array(Account) }));

export const removeItem = (accessToken: string) => call("/item/remove", { access_token: accessToken }, z.object({}));

export const syncPage = (accessToken: string, cursor: string | null) =>
  call(
    "/transactions/sync",
    { access_token: accessToken, ...(cursor ? { cursor } : {}), count: 500, options: { include_original_description: true } },
    z.object({
      added: z.array(Transaction),
      modified: z.array(Transaction),
      removed: z.array(z.object({ transaction_id: z.string() })),
      next_cursor: z.string(),
      has_more: z.boolean(),
      transactions_update_status: z.string().nullish(),
    }),
  );
