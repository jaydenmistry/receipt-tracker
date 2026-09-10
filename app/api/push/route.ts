import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { handle, jsonError, sameOrigin } from "@/lib/api";
import { db, schema } from "@/lib/db";
import { isPushEndpoint } from "@/lib/notify/endpoints";
import { getVapidKeys } from "@/lib/notify/push";
import { assertUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const B64URL = z.string().min(8).max(256).regex(/^[A-Za-z0-9_-]+=*$/);
const Subscription = z.object({
  endpoint: z.string().max(1024).refine(isPushEndpoint, "Not a push service endpoint."),
  keys: z.object({ p256dh: B64URL, auth: B64URL }),
});
const PostBody = z.object({ subscription: Subscription, replaces: z.string().max(1024).optional() });
const DeleteBody = z.object({ endpoint: z.string().max(1024) });

/** The public key a browser needs to subscribe. */
export const GET = handle(async () => {
  await assertUser("viewer");
  const { publicKey } = await getVapidKeys();
  return Response.json({ publicKey }, { headers: { "cache-control": "no-store" } });
});

/** Save this device's subscription (also used by the service worker when the push service rotates it). */
export const POST = handle(async (request: Request) => {
  if (!sameOrigin(request)) return jsonError(403, "Cross-site request refused.");
  const user = await assertUser("viewer");
  const parsed = PostBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? "Bad subscription.");
  const { subscription: sub, replaces } = parsed.data;
  const userAgent = request.headers.get("user-agent")?.slice(0, 300) ?? null;
  await db
    .insert(schema.pushSubscriptions)
    .values({ userId: user.id, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent })
    // Same browser, now signed in as someone else: it belongs to them now.
    .onConflictDoUpdate({
      target: schema.pushSubscriptions.endpoint,
      set: { userId: user.id, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent, failures: 0 },
    });
  if (replaces && replaces !== sub.endpoint) {
    await db
      .delete(schema.pushSubscriptions)
      .where(and(eq(schema.pushSubscriptions.endpoint, replaces), eq(schema.pushSubscriptions.userId, user.id), ne(schema.pushSubscriptions.endpoint, sub.endpoint)));
  }
  return Response.json({ ok: true }, { status: 201 });
});

export const DELETE = handle(async (request: Request) => {
  if (!sameOrigin(request)) return jsonError(403, "Cross-site request refused.");
  const user = await assertUser("viewer");
  const parsed = DeleteBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "Which device?");
  await db.delete(schema.pushSubscriptions).where(and(eq(schema.pushSubscriptions.endpoint, parsed.data.endpoint), eq(schema.pushSubscriptions.userId, user.id)));
  return Response.json({ ok: true });
});
