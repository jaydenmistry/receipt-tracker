/**
 * The server POSTs to whatever endpoint a browser hands it, so only accept
 * the real push services. Without this a stored endpoint could point the
 * server at an internal address (SSRF).
 */
const PUSH_HOST_SUFFIXES = [
  ".googleapis.com", // Chrome, Edge on Android, Samsung Internet, Opera (FCM)
  ".push.apple.com", // Safari / iOS home-screen apps
  ".mozilla.com", // Firefox
  ".notify.windows.com", // Edge on Windows (WNS)
];

export function isPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOST_SUFFIXES.some((s) => host.endsWith(s));
}
