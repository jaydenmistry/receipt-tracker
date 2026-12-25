import { z } from "zod";
import { handle, jsonError, sameOrigin } from "@/lib/api";
import { assertUser } from "@/lib/session";
import { KeptInput, sayKept } from "@/lib/statements";

export const dynamic = "force-dynamic";

const Said = z.array(z.tuple([z.string().uuid(), KeptInput])).min(1).max(5000);

/** What was tapped on a statement and still waiting to be saved when the page was left. Sent as it closes, so nobody sees the answer. */
export const POST = handle(async (request: Request) => {
  if (!sameOrigin(request)) return jsonError(403, "Cross-site request refused.");
  const user = await assertUser("member");
  const said = Said.safeParse(await request.json().catch(() => null));
  if (!said.success) return jsonError(400, "Something in there isn't right.");
  await sayKept(user.id, new Map(said.data));
  return new Response(null, { status: 204 });
});
