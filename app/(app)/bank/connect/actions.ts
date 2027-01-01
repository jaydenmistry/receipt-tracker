"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { PlaidError } from "@/lib/plaid/client";
import { disconnect, setUp, startLink } from "@/lib/plaid/connections";
import { assertUser, AuthError } from "@/lib/session";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const uuid = z.string().uuid();

function fail(err: unknown): { ok: false; error: string } {
  if (err instanceof AuthError) return { ok: false, error: err.message };
  console.error(err);
  if (err instanceof PlaidError && ["INVALID_API_KEYS", "UNAUTHORIZED_ENVIRONMENT", "NOT_SET_UP"].includes(err.code)) return { ok: false, error: "Plaid didn’t accept this app’s keys. Whoever runs the server needs to check them." };
  if (err instanceof PlaidError && /LIMIT|TRIAL|QUOTA/.test(err.code)) return { ok: false, error: "Plaid’s free plan has no connections left." };
  return { ok: false, error: err instanceof PlaidError ? "Plaid isn’t answering right now. Try again in a few minutes." : "That didn’t work. Try again." };
}

/** The address of Plaid's page. `connectionId`: to sign in again at a bank that's here already. `forRefunds`: to have refunds noticed, and nothing else. */
export async function goToBank(connectionId?: string, forRefunds = false): Promise<Result<{ url: string }>> {
  try {
    const user = await assertUser("member");
    return { ok: true, url: await startLink(user.id, connectionId === undefined ? undefined : uuid.parse(connectionId), forRefunds === true) };
  } catch (err) {
    return fail(err);
  }
}

const Setup = z.object({
  id: uuid,
  accounts: z.array(z.object({ id: z.string().max(200), name: z.string().trim().min(1).max(60), shared: z.boolean(), onlyRefunds: z.boolean() })).max(50),
  days: z.union([z.literal(0), z.literal(30), z.literal(90), z.literal(365)]),
  /** They came from Returns. */
  forRefunds: z.boolean(),
});

export async function saveSetup(raw: z.infer<typeof Setup>): Promise<Result> {
  let refunds = false;
  try {
    const user = await assertUser("member");
    const v = Setup.safeParse(raw);
    if (!v.success) return { ok: false, error: "Give each account a name." };
    if (!(await setUp(user.id, v.data.id, v.data.accounts, v.data.days))) return { ok: false, error: "This bank is set up already." };
    // With nothing to see among the charges, back to where they'd see it work.
    refunds = v.data.accounts.length > 0 ? v.data.accounts.every((x) => x.onlyRefunds) : v.data.forRefunds;
  } catch (err) {
    return fail(err);
  }
  redirect(refunds ? "/returns" : "/bank");
}

export async function endConnection(id: string): Promise<Result> {
  try {
    const user = await assertUser("member");
    if (!(await disconnect(user.id, uuid.parse(id)))) return { ok: false, error: "That connection is gone already." };
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
