"use client";

import { CHOSEN, PHONE, textScale } from "@/lib/text-size";

const cookie = (name: string) => document.cookie.split("; ").find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);

/** Kept on this device for a year. Only a number, so the server may read it as is. */
export function setTextCookie(name: typeof CHOSEN | typeof PHONE, size: number): void {
  document.cookie = `${name}=${size}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
}

/** Applies what the cookies say now. The next page comes from the server like this. */
export function showTextScale(): void {
  document.documentElement.style.setProperty("--text-scale", String(textScale(cookie(CHOSEN), cookie(PHONE))));
}
