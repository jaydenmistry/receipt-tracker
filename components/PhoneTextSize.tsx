"use client";

import { useEffect } from "react";
import { setTextCookie, showTextScale } from "@/lib/client/text-size";
import { fromIos, PHONE } from "@/lib/text-size";

/** Follows an iPhone's text size setting: measures the system's own body text, now and whenever someone comes back from changing it. */
export function PhoneTextSize() {
  useEffect(() => {
    // Only iPhones and iPads: a Mac's system text is smaller for reasons of its own.
    if (!CSS.supports("-webkit-touch-callout", "none")) return;
    const look = () => {
      if (document.visibilityState !== "visible") return;
      const probe = document.createElement("span");
      probe.style.cssText = "font: -apple-system-body; position: absolute; visibility: hidden";
      document.body.append(probe);
      const px = parseFloat(getComputedStyle(probe).fontSize);
      probe.remove();
      if (!px) return;
      setTextCookie(PHONE, fromIos(px));
      showTextScale();
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);
  return null;
}
