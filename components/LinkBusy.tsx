"use client";

import { useLinkStatus } from "next/link";

/** Inside a `relative` link: tints it while the page it opens is on its way. Shows only when that takes a moment (globals.css). */
export function LinkBusy() {
  const { pending } = useLinkStatus();
  return pending ? <span aria-hidden className="link-busy" /> : null;
}
