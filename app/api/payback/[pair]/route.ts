import { handle, jsonError } from "@/lib/api";
import { env } from "@/lib/env";
import { Layout } from "@/lib/exports/pdf-layout";
import { formatDate, money } from "@/lib/format";
import { todayIso } from "@/lib/receipts/extract";
import { assertUser } from "@/lib/session";
import { findBalance } from "@/lib/split";
import { forText, lineTitle, METHODS, owesText } from "@/lib/split/statement";

export const dynamic = "force-dynamic";

/** What's open between two sides, as a PDF to send. */
export const GET = handle(async (_: Request, ctx: { params: Promise<{ pair: string }> }) => {
  const user = await assertUser("viewer");
  const found = await findBalance(user.id, (await ctx.params).pair);
  if (!found) return jsonError(404, "Not found");
  const b = found.balance;
  const today = todayIso(env.timezone);
  const sign = b.net < 0 ? -1 : 1;
  const l = await Layout.create(owesText(b, false), `As of ${formatDate(today)}`);
  l.title(b.net === 0 ? owesText(b, false) : `${owesText(b, false)} ${money(Math.abs(b.net))}`, `As of ${formatDate(today)}`);
  if (b.open.length)
    l.table(
      [
        { header: "Date", width: 2 },
        { header: "What", width: 5 },
        { header: "Whole receipt", width: 2, align: "right" },
        { header: "Share", width: 2, align: "right" },
      ],
      [
        ...[...b.open].reverse().map((x) => [
          formatDate(x.date),
          x.kind === "payment" ? `${lineTitle(x, b, false)} (${METHODS[x.method as keyof typeof METHODS] ?? "Other"})` : [lineTitle(x, b, false), forText(x, false)].filter(Boolean).join(" "),
          x.kind === "receipt" && !x.hidden ? money(x.total) : "",
          money(x.cents * sign),
        ]),
        ["Total", "", "", money(b.net * sign)],
      ],
      { boldLast: true },
    );
  return new Response(new Uint8Array(await l.finish()), {
    headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="paying-back-${today}.pdf"`, "cache-control": "private, no-store" },
  });
});
