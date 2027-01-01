import { PLAID_PORT } from "./env.mjs";
import { createServer } from "node:http";

/** Stands in for Plaid: the calls this app makes, and a sign-in page with two buttons. */
export interface FakeTransaction {
  transaction_id: string;
  account_id: string;
  amount: number;
  date: string;
  original_description: string;
  pending?: boolean;
  primary?: string;
}

type Page = { added?: FakeTransaction[]; modified?: FakeTransaction[]; removed?: string[] };

export async function fakePlaid(port = PLAID_PORT) {
  const links = new Map<string, { back: string; outcome: "open" | "connected" | "left"; again: boolean }>();
  const state = {
    accounts: [] as Record<string, unknown>[],
    /** One answer per sync; a cursor is how many have been handed out. */
    pages: [] as Page[],
    /** Error codes for the next calls to a path. */
    failing: {} as Record<string, string[]>,
    removed: [] as string[],
    signIns: 0,
  };
  const full = (t: FakeTransaction) => ({ name: t.original_description, iso_currency_code: "USD", authorized_date: null, ...t, pending: t.pending ?? false, personal_finance_category: t.primary ? { primary: t.primary } : null });
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, `http://127.0.0.1:${port}`);
    const json = (body: unknown, status = 200) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.method === "GET") {
      const link = links.get(url.searchParams.get("t") ?? "");
      if (!link) return res.writeHead(404).end();
      if (url.pathname === "/go") {
        link.outcome = url.searchParams.get("do") === "yes" ? "connected" : "left";
        return res.writeHead(302, { location: link.back }).end();
      }
      const t = url.searchParams.get("t");
      return res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><link rel="icon" href="data:,"><h1>Pretend Bank</h1><a href="/go?do=yes&t=${t}">Allow</a> <a href="/go?do=no&t=${t}">Leave</a>`);
    }
    let text = "";
    for await (const chunk of req) text += chunk;
    const body = JSON.parse(text || "{}");
    if (req.headers["plaid-client-id"] !== "e2e-client" || req.headers["plaid-secret"] !== "e2e-secret") return json({ error_code: "INVALID_API_KEYS" }, 400);
    const error = state.failing[url.pathname]?.shift();
    if (error) return json({ error_code: error, error_message: "made to fail" }, 400);
    switch (url.pathname) {
      case "/link/token/create": {
        const t = `link-${++state.signIns}`;
        links.set(t, { back: body.hosted_link.completion_redirect_uri, outcome: "open", again: Boolean(body.access_token) });
        return json({ link_token: t, hosted_link_url: `http://127.0.0.1:${port}/link?t=${t}` });
      }
      case "/link/token/get": {
        const link = links.get(body.link_token)!;
        if (link.outcome === "open") return json({ link_sessions: [] });
        const results = link.outcome === "connected" && !link.again ? { item_add_results: [{ public_token: `public-${body.link_token}`, institution: { institution_id: "ins_1", name: "Pretend Bank" } }] } : null;
        return json({ link_sessions: [{ finished_at: new Date().toISOString(), results }] });
      }
      case "/item/public_token/exchange":
        return json({ access_token: `access-${body.public_token}`, item_id: `item-${body.public_token}` });
      case "/accounts/get":
        return json({ accounts: state.accounts });
      case "/item/remove":
        state.removed.push(body.access_token);
        return json({});
      case "/transactions/sync": {
        const at = Number(body.cursor ?? 0);
        const page = state.pages[at];
        return json({
          added: (page?.added ?? []).map(full),
          modified: (page?.modified ?? []).map(full),
          removed: (page?.removed ?? []).map((transaction_id) => ({ transaction_id })),
          next_cursor: String(Math.min(at + 1, state.pages.length)),
          has_more: at + 1 < state.pages.length,
          transactions_update_status: "HISTORICAL_UPDATE_COMPLETE",
        });
      }
    }
    return json({ error_code: "UNKNOWN_PATH" }, 404);
  });
  await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
  return {
    state,
    /** Allowed at the bank, but the phone never followed the way back. */
    allow: () => void ([...links.values()].at(-1)!.outcome = "connected"),
    close: () => new Promise((done) => server.close(done)),
  };
}
