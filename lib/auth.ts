import { betterAuth, type BetterAuthPlugin } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthEndpoint, formCsrfMiddleware, getIP } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { nextCookies } from "better-auth/next-js";
import { passkey } from "@better-auth/passkey";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { deviceName } from "@/lib/device";
import { env } from "@/lib/env";
import { INVITE_COOKIE, findLiveInviteByToken, normalizeEmail, readCookie } from "@/lib/invites";
import { notifySystem } from "@/lib/notify";
import { pickUserColor } from "@/lib/people";
import { redeemPhoneCode } from "@/lib/phone-codes";

/**
 * Invite-only authentication.
 *
 * Sign-up is technically enabled (Better Auth needs it to create users from the
 * invite page and from a first Google sign-in), but EVERY user creation passes
 * through `databaseHooks.user.create.before`, which refuses it unless the
 * request carries the `rt_invite` cookie for a live invite addressed to that
 * exact email. The cookie is set by /invite/[token] after it validates the token,
 * so knowing someone's email is not enough: you need the link.
 */

/** Signs a phone in with a code an admin made for it. The limits are in lib/phone-codes.ts. */
const phoneCodeSignIn = () =>
  ({
    id: "phone-code",
    endpoints: {
      signInPhoneCode: createAuthEndpoint("/sign-in/phone-code", { method: "POST", body: z.object({ code: z.string().max(40) }), requireHeaders: true, use: [formCsrfMiddleware] }, async (ctx) => {
        const r = await redeemPhoneCode(ctx.body.code, getIP(ctx.headers, ctx.context.options) ?? "unknown", deviceName(ctx.headers.get("user-agent")));
        if (!r.ok) {
          if (r.cancelled > 0) await notifySystem("phone-codes", "Setup codes cancelled", "Too many wrong codes were typed, so every open phone setup code was cancelled. Make a new one if you still need it.", "/settings/system");
          throw new APIError(r.reason === "wait" ? "TOO_MANY_REQUESTS" : "UNAUTHORIZED", { message: r.reason === "wait" ? "Too many wrong codes. Wait 15 minutes, then try again." : "That code didn’t work. Check it, or ask for a new one." });
        }
        const user = await ctx.context.internalAdapter.findUserById(r.userId);
        // The session hook below still refuses a disabled account.
        const session = user && (await ctx.context.internalAdapter.createSession(user.id));
        if (!session) throw new APIError("INTERNAL_SERVER_ERROR", { message: "Couldn’t sign in. Ask for a new code." });
        await setSessionCookie(ctx, { session, user });
        return ctx.json({ ok: true });
      }),
    },
  }) satisfies BetterAuthPlugin;

function buildAuth() {
  const appUrl = env.appUrl;
  const google = env.google;
  const host = new URL(appUrl).hostname;

  return betterAuth({
    appName: "Receipts",
    baseURL: appUrl,
    secret: env.authSecret,
    trustedOrigins: [appUrl],
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        passkey: schema.passkey,
      },
    }),
    telemetry: { enabled: false },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      maxPasswordLength: 256,
      autoSignIn: true,
    },
    socialProviders: google
      ? {
          google: {
            clientId: google.clientId,
            clientSecret: google.clientSecret,
            // An unknown Google account is never auto-registered; the invite
            // page passes requestSignUp, and the hook below still checks it.
            disableImplicitSignUp: true,
            prompt: "select_account",
          },
        }
      : undefined,
    account: {
      accountLinking: {
        enabled: true,
        // A Google sign-in attaches to the existing account with the same address,
        // as long as Google has verified it and ours is marked verified (below).
      },
    },
    // A Google sign-in that can't be matched to the attempt that started it.
    onAPIError: { errorURL: `${appUrl}/login` },
    user: {
      additionalFields: {
        role: { type: "string", required: false, input: false, defaultValue: "member" },
        color: { type: "string", required: false, input: false, defaultValue: "#0f766e" },
        disabled: { type: "boolean", required: false, input: false, defaultValue: false },
      },
    },
    session: {
      // Family phones: stay signed in for a year since the app was last opened, refreshed daily while used.
      // A lost one is cut off by an admin (Settings → People) or from Your account.
      expiresIn: 60 * 60 * 24 * 365,
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    rateLimit: {
      enabled: env.isProduction,
      window: 60,
      max: 120,
      customRules: {
        "/sign-in/email": { window: 300, max: 10 },
        "/sign-up/email": { window: 3600, max: 10 },
        "/sign-in/phone-code": { window: 60, max: 10 },
        "/passkey/*": { window: 60, max: 30 },
      },
    },
    advanced: {
      // Cloudflare overwrites CF-Connecting-IP; Traefik sets X-Real-Ip. The app is
      // reachable only through Traefik (traefik_net), so clients can't spoof these
      // from the internet.
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip", "x-real-ip"] },
      useSecureCookies: appUrl.startsWith("https://"),
      cookiePrefix: "rt",
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            const email = normalizeEmail(user.email);
            const token = readCookie(ctx?.headers?.get("cookie"), INVITE_COOKIE);
            const invite = token ? await findLiveInviteByToken(token) : null;
            if (!invite) {
              throw new APIError("FORBIDDEN", {
                code: "invite_only",
                message: "This app is invite-only. Ask a household admin for an invite link.",
              });
            }
            if (invite.email !== email) {
              throw new APIError("FORBIDDEN", {
                code: "wrong_invite",
                message: `This invite is for ${invite.email}. Sign up with that address.`,
              });
            }
            return {
              // An admin gave this person the link for this address. There's no other email check, and without one Google can't be linked.
              data: { ...user, email, emailVerified: true, role: invite.role, color: await pickUserColor(), disabled: false },
            };
          },
          after: async (user, ctx) => {
            const token = readCookie(ctx?.headers?.get("cookie"), INVITE_COOKIE);
            const invite = token ? await findLiveInviteByToken(token) : null;
            if (invite) {
              await db
                .update(schema.invites)
                .set({ acceptedAt: new Date(), acceptedUserId: user.id })
                .where(eq(schema.invites.id, invite.id));
            }
            await db.insert(schema.notificationPrefs).values({ userId: user.id }).onConflictDoNothing();
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const [u] = await db
              .select({ disabled: schema.user.disabled })
              .from(schema.user)
              .where(eq(schema.user.id, session.userId))
              .limit(1);
            if (!u || u.disabled) {
              throw new APIError("FORBIDDEN", { code: "account_disabled", message: "This account has been disabled." });
            }
          },
        },
      },
    },
    plugins: [
      passkey({
        rpID: host,
        rpName: "Receipts",
        origin: appUrl,
        authenticatorSelection: { residentKey: "preferred", userVerification: "preferred" },
      }),
      phoneCodeSignIn(),
      // Must be last: lets server actions set auth cookies.
      nextCookies(),
    ],
  });
}

export type Auth = ReturnType<typeof buildAuth>;

const globalForAuth = globalThis as unknown as { __receiptAuth?: Auth };

/** Built on first use so `next build` doesn't need runtime secrets. */
export function getAuth(): Auth {
  globalForAuth.__receiptAuth ??= buildAuth();
  return globalForAuth.__receiptAuth;
}
