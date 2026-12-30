export const SHORTCUT_NAME = "Add to Receipts";

/** Apple's copy of the Shortcut, made when it was signed (scripts/make-shortcut.ts). iPhones only add shortcuts from there: a link to a file anywhere else fails with "The shortcut URL provided was invalid", signed or not. */
const COPY = "2ba7c8fcdad44e9eac13edb8b2233e32";
/** Opens it in Apple's Shortcuts app, the way the button on Apple's own page does. */
export const INSTALL_LINK = `workflow://shortcuts/${COPY}`;
export const APPLES_PAGE = `https://www.icloud.com/shortcuts/${COPY}`;

/** What someone pastes into their Shortcut: where to send receipts, and after the # their key. Nothing sends that last part along in an address, so it isn't in anyone's logs. */
export const uploadLink = (appUrl: string, key: string) => `${appUrl}/api/shortcut#${key}`;

/** The Shortcut sends its whole link as the bearer token, so it doesn't have to take it apart. */
export function keyFrom(authorization: string | null): string | null {
  const key = /^Bearer\s+(?:\S*#)?([\w-]{40,100})\s*$/i.exec(authorization ?? "")?.[1];
  return key ?? null;
}
