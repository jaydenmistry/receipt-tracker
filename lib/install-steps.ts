/** How to put a website on the Home Screen, by browser. Menus are worded as the browsers word them. */

export type Browser = "ios-safari" | "ios-other" | "samsung" | "android" | "in-app" | "desktop";

export function browserFrom(ua: string): Browser {
  const ios = /iPhone|iPad|iPod/.test(ua);
  // Opened inside another app (Facebook, Instagram, a mail app): those can't add anything to the Home Screen.
  if (/FBAN|FBAV|Instagram|Line\/|; wv\)/.test(ua) || (ios && !/Safari\//.test(ua))) return "in-app";
  if (ios) return /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua) ? "ios-other" : "ios-safari";
  if (/SamsungBrowser/.test(ua)) return "samsung";
  if (/Android/.test(ua)) return "android";
  return "desktop";
}

export type StepIcon = "dots" | "dots-vertical" | "share" | "menu" | "add" | "check" | "compass";
export interface Step {
  icon: StepIcon;
  text: string;
  /** For phones where it looks different. */
  hint?: string;
}

const CONFIRM: Step = { icon: "check", text: "Tap Add" };

export const INSTALL_STEPS: Record<Exclude<Browser, "desktop">, Step[]> = {
  "ios-safari": [
    { icon: "dots", text: "Tap the three dots at the bottom, then Share", hint: "On an older iPhone, tap the Share button: a square with an arrow" },
    { icon: "add", text: "Scroll down and tap Add to Home Screen", hint: "Don’t see it? Tap View More" },
    { ...CONFIRM, hint: "Leave Open as Web App on" },
  ],
  "ios-other": [
    { icon: "share", text: "Tap the Share button, next to the address" },
    { icon: "add", text: "Scroll down and tap Add to Home Screen" },
    { ...CONFIRM, hint: "Leave Open as Web App on" },
  ],
  samsung: [
    { icon: "menu", text: "Tap the three lines at the bottom right" },
    { icon: "add", text: "Tap Add page to, then Home screen" },
    { ...CONFIRM, text: "Tap Add, or Install if it offers that" },
  ],
  android: [
    { icon: "dots-vertical", text: "Tap the three dots at the top right" },
    { icon: "add", text: "Tap Add to Home screen", hint: "It may say Install app" },
    { ...CONFIRM, text: "Tap Install" },
  ],
  "in-app": [
    { icon: "dots", text: "This page opened inside another app. Tap its menu" },
    { icon: "compass", text: "Tap Open in browser", hint: "On iPhone: Open in Safari" },
  ],
};
