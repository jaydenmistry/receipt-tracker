import Anthropic from "@anthropic-ai/sdk";
import { AiError, type AiClient, type AiRequest, type AiResult } from "./types";

/**
 * Pay-per-use fallback: the Anthropic API with RECEIPT_ANTHROPIC_API_KEY.
 * Structured output comes back schema-constrained via output_config.format.
 * Server-side refusal fallbacks are on ("default" routing), so a rare policy
 * decline is retried on a fallback model inside the same call.
 */
export function createApiClient(opts: {
  apiKey: string;
  model: string;
  effort: "low" | "medium" | "high";
  timeoutMs: number;
}): AiClient {
  const client = new Anthropic({ apiKey: opts.apiKey, timeout: opts.timeoutMs, maxRetries: 2 });
  return {
    provider: "api",
    model: opts.model,
    async run(req: AiRequest): Promise<AiResult> {
      try {
        const response = await client.beta.messages.create({
          model: opts.model,
          max_tokens: req.maxOutputTokens ?? 16000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          system: req.system,
          output_config: {
            effort: opts.effort,
            format: { type: "json_schema", schema: req.jsonSchema },
          },
          messages: [
            {
              role: "user",
              content: [
                ...req.images.map((img) => ({
                  type: "image" as const,
                  source: { type: "base64" as const, media_type: img.mediaType, data: img.data.toString("base64") },
                })),
                { type: "text" as const, text: req.text },
              ],
            },
          ],
        });
        if (response.stop_reason === "refusal") throw new AiError("Refused", "Claude declined to read this receipt.");
        if (response.stop_reason === "max_tokens") throw new AiError("BadOutput", "Claude's answer was cut off (max_tokens).");
        const text = response.content
          .filter((b): b is Extract<typeof b, { type: "text" }> => b.type === "text")
          .map((b) => b.text)
          .join("");
        let output: unknown;
        try {
          output = JSON.parse(text);
        } catch {
          throw new AiError("BadOutput", "Claude returned something that isn't JSON.");
        }
        return { output, provider: "api", model: response.model };
      } catch (err) {
        if (err instanceof AiError) throw err;
        if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
          throw new AiError("NotAuthenticated", "The Anthropic API key was rejected.");
        }
        if (err instanceof Anthropic.RateLimitError) {
          const retryAfter = Number(err.headers?.get?.("retry-after") ?? NaN);
          throw new AiError("UsageLimited", "Anthropic API rate limit.", Number.isFinite(retryAfter) ? new Date(Date.now() + retryAfter * 1000) : null);
        }
        if (err instanceof Anthropic.BadRequestError) {
          throw new AiError("BadOutput", `The API rejected the request: ${err.message.slice(0, 300)}`);
        }
        if (err instanceof Anthropic.APIConnectionTimeoutError) throw new AiError("Timeout", "The Anthropic API timed out.");
        if (err instanceof Anthropic.APIError) throw new AiError("Unavailable", `Anthropic API error ${err.status ?? ""}: ${err.message.slice(0, 300)}`);
        throw new AiError("Unavailable", err instanceof Error ? err.message : String(err));
      }
    },
  };
}
