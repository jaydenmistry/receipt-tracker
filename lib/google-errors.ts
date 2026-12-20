/** Plain words for the `?error=` a Google sign-in comes back with. Never shows text from the address bar itself. */
const MESSAGES: Record<string, string> = {
  access_denied: "Google sign-in was cancelled.",
  signup_disabled: "No account here uses that Google address. Pick another one, or ask a household admin for an invite.",
  invite_only: "No account here uses that Google address. Ask a household admin for an invite.",
  wrong_invite: "That’s not the Google address this invite was sent to. Pick the one shown below.",
  account_disabled: "This account has been turned off. Ask a household admin.",
  account_not_linked: "That Google account isn’t linked yet. Sign in another way, then link it in Settings → Your account.",
  email_does_not_match: "That Google account uses a different email. Pick the one with the same address as your account here.",
  account_already_linked_to_different_user: "That Google account is already linked to someone else here.",
  state_mismatch: "That took too long, or was started in another browser. Try again.",
};

export function googleError(code: string | string[] | undefined): string | null {
  if (typeof code !== "string" || !code) return null;
  const key = code.toLowerCase();
  return Object.hasOwn(MESSAGES, key) ? MESSAGES[key]! : "Google sign-in didn’t work. Try again, or sign in another way.";
}
