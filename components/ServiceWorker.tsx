"use client";

import { useEffect } from "react";

/** Registers /sw.js (push, share target, offline page). Renders nothing. */
export function ServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch((err) => {
      console.warn("service worker registration failed", err);
    });
  }, []);
  return null;
}
