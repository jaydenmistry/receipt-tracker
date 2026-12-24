import "server-only";
import { notifySystem } from "@/lib/notify";
import { setSetting } from "@/lib/settings";
import { needsAdmin } from "./problem";

/** Puts a sign-in problem on the System page and tells the admins, once a day. Anything else isn't theirs to fix. */
export async function noteAiError(err: unknown): Promise<void> {
  if (!needsAdmin(err)) return;
  await setSetting("aiLastError", { at: new Date().toISOString(), kind: err.kind, message: err.message.slice(0, 500) });
  await notifySystem(
    `ai-${err.kind}`,
    err.kind === "NotConfigured" ? "Claude isn't set up" : "Claude sign-in needs attention",
    "Receipts are being read with local OCR only until this is fixed. Details are under Settings → System.",
    "/settings/system",
  );
}

export const noteAiSuccess = () => setSetting("aiLastSuccessAt", new Date().toISOString());
