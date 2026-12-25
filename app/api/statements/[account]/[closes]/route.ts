import { handle, jsonError } from "@/lib/api";
import { buildStatementPdf, statementFile } from "@/lib/exports/statement";
import { assertUser } from "@/lib/session";
import { findStatement, toPayBack } from "@/lib/statements";

export const dynamic = "force-dynamic";

/** What's left to pay back on a card statement, as a PDF. Only for whoever's card it is. `?total=`: what's on their screen, which it has to match. */
export const GET = handle(async (request: Request, ctx: { params: Promise<{ account: string; closes: string }> }) => {
  const user = await assertUser("viewer");
  const { account, closes } = await ctx.params;
  const found = await findStatement(user.id, account, closes);
  if (!found) return jsonError(404, "Not found");
  const { card, statement } = found;
  const total = new URL(request.url).searchParams.get("total");
  if (total !== null && Number(total) !== toPayBack(statement)) return jsonError(409, "This statement changed.");
  const pdf = await buildStatementPdf({ card: card.name, opens: statement.opens, closes, lines: statement.lines });
  return new Response(new Uint8Array(pdf), {
    headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${statementFile(card.name, closes)}"`, "cache-control": "private, no-store" },
  });
});
