import { env } from "@/lib/env";
import { createApiClient } from "./api";
import { createSubscriptionClient, localLoginEnabled } from "./subscription";
import { AiError, type AiClient } from "./types";

export * from "./types";

/**
 * Names that SDKs and Claude Code pick up on their own. Claude Code prefers an
 * API key over the subscription token, so a stray ANTHROPIC_API_KEY would move
 * every call onto API billing without anyone noticing. The app's own key is
 * RECEIPT_ANTHROPIC_API_KEY and is passed explicitly.
 */
export const FORBIDDEN_AMBIENT_VARS = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"] as const;

export function ambientAnthropicCredentials(source: Readonly<Record<string, string | undefined>> = process.env): string[] {
  return FORBIDDEN_AMBIENT_VARS.filter((n) => (source[n] ?? "").trim() !== "");
}

export function assertNoAmbientCredentials(processName: string): void {
  const found = ambientAnthropicCredentials();
  if (found.length) {
    console.error(
      `[${processName}] refusing to start: ${found.join(", ")} is set. Use RECEIPT_ANTHROPIC_API_KEY for the API fallback; ` +
        "an ambient key would silently override the Claude subscription token.",
    );
    process.exit(1);
  }
}

/** The configured client, or null when AI is switched off. Throws NotConfigured when credentials are missing. */
export function getAiClient(): AiClient | null {
  const provider = env.aiProvider;
  if (provider === "off") return null;
  const common = { model: env.aiModel, effort: env.aiEffort, timeoutMs: env.aiTimeoutMs };
  if (provider === "api") {
    const apiKey = env.anthropicApiKey;
    if (!apiKey) throw new AiError("NotConfigured", "AI_PROVIDER=api but RECEIPT_ANTHROPIC_API_KEY is empty.");
    return createApiClient({ apiKey, ...common });
  }
  return createSubscriptionClient(common);
}

export function aiConfigured(): boolean {
  if (env.aiProvider === "off") return false;
  if (env.aiProvider === "api") return Boolean(env.anthropicApiKey);
  return Boolean(env.claudeOauthToken) || localLoginEnabled(process.env);
}
