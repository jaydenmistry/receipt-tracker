import { handle, jsonError } from "@/lib/api";
import { dollars, toCsv } from "@/lib/csv";
import { env } from "@/lib/env";
import { householdPeople } from "@/lib/receipts/queries";
import { assertUser } from "@/lib/session";
import { taxLabel } from "@/lib/taxes";
import { taxEntries } from "@/lib/taxes-data";

export const dynamic = "force-dynamic";

/** Deductible purchases for one year as CSV. */
export const GET = handle(async (request: Request) => {
  const user = await assertUser("viewer");
  const year = Number(new URL(request.url).searchParams.get("year"));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return jsonError(400, "Pick a year.");
  const [entries, people] = await Promise.all([taxEntries(user.id, year), householdPeople()]);
  const name = new Map(people.map((p) => [p.id, p.name]));
  const csv = toCsv(
    ["Date", "Type", "Merchant", "Item", "Amount (USD)", "Whose", "Receipt link"],
    entries.map((e) => [
      e.date,
      taxLabel(e.taxType),
      e.merchant,
      e.what,
      dollars(e.cents),
      e.ownerId ? (name.get(e.ownerId) ?? "") : "",
      `${env.appUrl}/receipts/${e.receiptId}`,
    ]),
  );
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="deductible-${year}.csv"`,
      "cache-control": "private, no-store",
    },
  });
});
