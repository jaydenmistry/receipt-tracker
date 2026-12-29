/** Where the Shortcut comes from, once it's signed (scripts/make-shortcut.ts). */
export const SHORTCUT_FILE = "/shortcut/add-to-receipts.shortcut";
export const SHORTCUT_NAME = "Add to Receipts";

/** What someone pastes into their Shortcut: where to send receipts, and after the # their key. Nothing sends that last part along in an address, so it isn't in anyone's logs. */
export const uploadLink = (appUrl: string, key: string) => `${appUrl}/api/shortcut#${key}`;

/** The Shortcut sends its whole link as the bearer token, so it doesn't have to take it apart. */
export function keyFrom(authorization: string | null): string | null {
  const key = /^Bearer\s+(?:\S*#)?([\w-]{40,100})\s*$/i.exec(authorization ?? "")?.[1];
  return key ?? null;
}

/** Opens Apple's Shortcuts app and asks to add it there. */
export const installLink = (appUrl: string) => `shortcuts://import-shortcut?url=${encodeURIComponent(appUrl + SHORTCUT_FILE)}&name=${encodeURIComponent(SHORTCUT_NAME)}`;
