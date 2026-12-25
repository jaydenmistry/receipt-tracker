/*
 * Receipts service worker (plain JS, served as-is with its own CSP from proxy.ts):
 *  - push notifications, and opening the right page when one is tapped
 *  - the share target: photos/PDFs shared from another app are kept here
 *    briefly and handed to /scan, so the person still picks owner/privacy
 *  - offline: the Scan page (its last copy) and Next's immutable static files
 *    are kept so receipts can be captured with no signal and queued on the
 *    phone; any other page falls back to /offline. Signing out clears the
 *    cached Scan page.
 *  - what a statement page still had to save when it was closed
 */

const VERSION = "v2";
const OFFLINE_CACHE = `rt-offline-${VERSION}`;
const SHARE_CACHE = "rt-share";
const PAGE_CACHE = "rt-pages";
const STATIC_CACHE = "rt-static";
const STATIC_LIMIT = 400;
const KEEP = [OFFLINE_CACHE, SHARE_CACHE, PAGE_CACHE, STATIC_CACHE];
const OFFLINE_URL = "/offline";
const MAX_SHARED_FILES = 20;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(OFFLINE_CACHE);
        const page = await fetch(new Request(OFFLINE_URL, { cache: "reload", credentials: "omit" }));
        if (page.ok) await keepPage(cache, OFFLINE_URL, page);
      } catch {
        // Installing while offline: the fallback page is optional.
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (!KEEP.includes(key)) await caches.delete(key);
      }
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.method === "POST" && url.pathname === "/share-target") {
    event.respondWith(receiveShare(request));
    return;
  }

  // Sent by a page as it closes. Left to the browser, it can go down with the page.
  if (request.method === "POST" && url.pathname === "/api/statements/keep") {
    event.respondWith(fetch(request));
    return;
  }

  if (request.method === "GET" && url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request));
    return;
  }

  if (request.mode === "navigate" && request.method === "GET") {
    event.respondWith(
      (async () => {
        try {
          const res = (await event.preloadResponse) || (await fetch(request));
          if (url.pathname === "/scan" && res.ok && !res.redirected) {
            const copy = res.clone();
            event.waitUntil(caches.open(PAGE_CACHE).then((c) => c.put("/scan", copy)));
          }
          return res;
        } catch {
          if (url.pathname === "/scan") {
            const scan = await caches.match("/scan", { cacheName: PAGE_CACHE });
            if (scan) return scan;
          }
          return (await caches.match(OFFLINE_URL, { cacheName: OFFLINE_CACHE })) || Response.error();
        }
      })(),
    );
  }
});

// Hashed build files never change, so the first copy is good forever.
async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const hit = await caches.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) {
    await cache.put(request, res.clone());
    const keys = await cache.keys();
    // Oldest first: drop what earlier deploys left behind.
    for (const key of keys.slice(0, Math.max(0, keys.length - STATIC_LIMIT))) await cache.delete(key);
  }
  return res;
}

// A page with every script and style it names. With some of them missing it
// would start up offline and then break, which is worse than plain HTML.
async function keepPage(cache, url, res) {
  const html = await res.clone().text();
  const files = new Set((html.match(/static\/[\w./~-]+\.(?:js|css)/g) || []).map((f) => `/_next/${f}`));
  await Promise.all([...files].map((f) => cache.match(f).then((hit) => hit || cache.add(f))));
  await cache.put(url, res);
}

async function receiveShare(request) {
  try {
    const form = await request.formData();
    const files = form.getAll("files").filter((f) => typeof f === "object" && f && f.size > 0).slice(0, MAX_SHARED_FILES);
    const cache = await caches.open(SHARE_CACHE);
    for (const key of await cache.keys()) await cache.delete(key);
    const stamp = Date.now();
    await Promise.all(
      files.map((f, i) =>
        cache.put(
          `/shared/${stamp}-${i}`,
          new Response(f, {
            headers: {
              "content-type": f.type || "application/octet-stream",
              "x-file-name": encodeURIComponent(f.name || `shared-${i + 1}`),
            },
          }),
        ),
      ),
    );
    return Response.redirect(files.length ? "/scan?shared=1" : "/scan?shared=none", 303);
  } catch {
    return Response.redirect("/scan?shared=failed", 303);
  }
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Receipts", body: event.data ? event.data.text() : "" };
  }
  const url = typeof data.url === "string" && data.url.startsWith("/") && !data.url.startsWith("//") ? data.url : "/";
  event.waitUntil(
    self.registration.showNotification(data.title || "Receipts", {
      body: data.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      tag: data.tag || undefined,
      renotify: Boolean(data.tag),
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((c) => new URL(c.url).origin === self.location.origin);
      if (open) {
        await open.focus();
        if ("navigate" in open) await open.navigate(target).catch(() => {});
        return;
      }
      await self.clients.openWindow(target);
    })(),
  );
});

// The push service rotated this device's subscription: resubscribe and tell the server.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const key = event.oldSubscription && event.oldSubscription.options && event.oldSubscription.options.applicationServerKey;
      if (!key) return;
      const sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await fetch("/api/push", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subscription: sub.toJSON(), replaces: event.oldSubscription.endpoint }),
      });
    })(),
  );
});
