import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { API_CSP, SW_CSP, buildPageCsp } from "@/lib/security-headers";

/**
 * Runs before every request (Node runtime):
 *  1. Per-request CSP nonce for pages; strict CSPs for API and the service worker.
 *  2. Optimistic sign-in gate: no session cookie → /login. Real authorization
 *     happens in every page/route via lib/session.ts; this only saves a render.
 */

const PUBLIC_PAGES = ["/login", "/invite", "/setup", "/offline", "/manifest.webmanifest"];

function isPublicPage(path: string): boolean {
  return PUBLIC_PAGES.some((p) => path === p || path.startsWith(`${p}/`));
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const dev = process.env.NODE_ENV === "development";

  if (pathname === "/sw.js") {
    const res = NextResponse.next();
    res.headers.set("Content-Security-Policy", SW_CSP);
    res.headers.set("Cache-Control", "no-cache");
    return res;
  }

  if (pathname.startsWith("/api/")) {
    const res = NextResponse.next();
    res.headers.set("Content-Security-Policy", API_CSP);
    return res;
  }

  const hasSession = getSessionCookie(request, { cookiePrefix: "rt" }) !== null;
  if (!hasSession && !isPublicPage(pathname) && pathname !== "/share-target") {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    // Opened from the Home Screen icon: sign-in asks for a code first.
    url.search = pathname === "/" ? (request.nextUrl.searchParams.get("source") === "pwa" ? "?source=pwa" : "") : `?next=${encodeURIComponent(pathname + request.nextUrl.search)}`;
    const res = NextResponse.redirect(url);
    // No body, but scanners grade the first response they see: give it a CSP too.
    res.headers.set("Content-Security-Policy", API_CSP);
    return res;
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = buildPageCsp(nonce, { dev });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set("Content-Security-Policy", csp);
  return res;
}

export const config = {
  matcher: [
    {
      source: "/((?!_next/static|_next/image|icons/|fonts/|shortcut/|favicon.ico|apple-icon.png|icon.png).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
