/**
 * The manifest's share target. Normally the service worker answers this
 * POST itself (public/sw.js) and the server never sees it; this only runs
 * when the worker isn't installed yet. Never reads the body: a cross-site
 * form can't use it to upload anything.
 */
function to(location: string) {
  // Relative on purpose: behind the proxy request.url carries the internal host.
  return new Response(null, { status: 303, headers: { location, "cache-control": "no-store" } });
}

export function POST() {
  return to("/scan?shared=failed");
}

export function GET() {
  return to("/scan");
}
