import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Options, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { AiError, type AiClient, type AiRequest, type AiResult } from "./types";

/**
 * Claude through YOUR subscription: the Claude Agent SDK runs the Claude Code
 * binary, authenticated with CLAUDE_CODE_OAUTH_TOKEN (from `claude setup-token`).
 *
 * The subprocess is locked down hard because its input (receipt text, emailed
 * HTML) is untrusted: no built-in tools, no MCP, no settings/skills/plugins/
 * hooks, no session transcript on disk, a throwaway HOME, and an allowlisted
 * environment — so no secret of this app (DATABASE_URL, auth secret, API key)
 * is even visible to it.
 */

export const ENV_ALLOWLIST = ["PATH", "HOME", "CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN"] as const;

export const ENV_HARDENING = {
  CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  DISABLE_AUTOUPDATER: "1",
} as const;

/**
 * Development only: CLAUDE_USE_LOCAL_LOGIN=1 lets `npm run worker` use the
 * developer's own `claude` login instead of a setup-token. Never in production.
 */
export function localLoginEnabled(source: Readonly<Record<string, string | undefined>>): boolean {
  return source.CLAUDE_USE_LOCAL_LOGIN === "1" && source.NODE_ENV !== "production";
}

export function buildSubprocessEnv(source: Readonly<Record<string, string | undefined>>, configDir: string): Record<string, string> {
  if (localLoginEnabled(source)) {
    return { PATH: source.PATH ?? "/usr/local/bin:/usr/bin:/bin", HOME: source.HOME ?? configDir, ...ENV_HARDENING };
  }
  const token = (source.CLAUDE_CODE_OAUTH_TOKEN ?? "").trim();
  if (!token) throw new AiError("NotConfigured", "CLAUDE_CODE_OAUTH_TOKEN is not set. Run `claude setup-token` and add it to the server's .env.");
  return {
    PATH: source.PATH ?? "/usr/local/bin:/usr/bin:/bin",
    HOME: configDir,
    CLAUDE_CONFIG_DIR: configDir,
    CLAUDE_CODE_OAUTH_TOKEN: token,
    ...ENV_HARDENING,
  };
}

const AUTH_ERRORS = new Set(["authentication_failed", "oauth_org_not_allowed", "account_on_hold", "verification_required", "billing_error"]);

export function buildOptions(input: {
  model: string;
  effort: "low" | "medium" | "high";
  system: string;
  cwd: string;
  env: Record<string, string>;
  jsonSchema: Record<string, unknown>;
  abortController: AbortController;
}): Options {
  return {
    model: input.model,
    effort: input.effort,
    systemPrompt: input.system,
    outputFormat: { type: "json_schema", schema: input.jsonSchema },
    verbatimPrompts: true,
    // No built-in tools. StructuredOutput is added by Claude Code itself.
    tools: [],
    allowedTools: [],
    permissionMode: "dontAsk",
    mcpServers: {},
    strictMcpConfig: true,
    skills: [],
    plugins: [],
    agents: {},
    hooks: {},
    settingSources: [],
    persistSession: false,
    // A turn for the StructuredOutput call, and room for a schema-fix retry.
    maxTurns: 4,
    cwd: input.cwd,
    env: input.env,
    abortController: input.abortController,
  };
}

type QueryFn = (params: { prompt: string | AsyncIterable<SDKUserMessage>; options?: Options }) => AsyncIterable<SDKMessage>;

export function createSubscriptionClient(opts: {
  model: string;
  effort: "low" | "medium" | "high";
  timeoutMs: number;
  env?: Readonly<Record<string, string | undefined>>;
  queryImpl?: QueryFn;
}): AiClient {
  const sourceEnv = opts.env ?? process.env;
  return {
    provider: "subscription",
    model: opts.model,
    async run(req: AiRequest): Promise<AiResult> {
      buildSubprocessEnv(sourceEnv, "/nonexistent"); // fail fast before spawning

      const root = await mkdtemp(path.join(tmpdir(), "rt-claude-"));
      const cwd = path.join(root, "cwd");
      const configDir = path.join(root, "config");
      const abortController = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        abortController.abort();
      }, opts.timeoutMs);

      try {
        await mkdir(cwd);
        await mkdir(configDir);
        const options = buildOptions({
          model: opts.model,
          effort: opts.effort,
          system: req.system,
          cwd,
          env: buildSubprocessEnv(sourceEnv, configDir),
          jsonSchema: req.jsonSchema,
          abortController,
        });
        const query: QueryFn = opts.queryImpl ?? ((await import("@anthropic-ai/claude-agent-sdk")).query as unknown as QueryFn);

        // Images go in as content blocks through streaming input.
        async function* prompt(): AsyncGenerator<SDKUserMessage> {
          yield {
            type: "user",
            parent_tool_use_id: null,
            message: {
              role: "user",
              content: [
                ...req.images.map((img) => ({
                  type: "image" as const,
                  source: { type: "base64" as const, media_type: img.mediaType, data: img.data.toString("base64") },
                })),
                { type: "text" as const, text: req.text },
              ],
            },
          } as SDKUserMessage;
        }

        let limit: AiError | null = null;
        for await (const msg of query({ prompt: prompt(), options })) {
          if (msg.type === "rate_limit_event" && msg.rate_limit_info.status === "rejected") {
            const at = msg.rate_limit_info.resetsAt;
            limit = new AiError("UsageLimited", "Claude plan usage limit reached.", typeof at === "number" ? new Date(at * 1000) : null);
          } else if (msg.type === "assistant" && msg.error) {
            if (AUTH_ERRORS.has(msg.error)) throw new AiError("NotAuthenticated", `Claude rejected the subscription token (${msg.error}).`);
            if (msg.error === "rate_limit") limit ??= new AiError("UsageLimited", "Claude plan usage limit reached.");
          } else if (msg.type === "result") {
            if (limit) throw limit;
            if (msg.subtype === "success" && !msg.is_error && msg.structured_output !== undefined) {
              return { output: msg.structured_output, provider: "subscription", model: opts.model };
            }
            const detail = "errors" in msg && Array.isArray(msg.errors) && msg.errors.length ? `: ${msg.errors.join("; ").slice(0, 300)}` : "";
            throw new AiError("BadOutput", `Claude didn't return a valid result (${msg.subtype}${detail}).`);
          }
        }
        if (limit) throw limit;
        throw new AiError("BadOutput", "Claude ended without a result.");
      } catch (err) {
        if (timedOut) throw new AiError("Timeout", `No answer from Claude within ${Math.round(opts.timeoutMs / 1000)}s.`);
        if (err instanceof AiError) throw err;
        throw new AiError("Unavailable", `Claude call failed: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        clearTimeout(timer);
        await rm(root, { recursive: true, force: true });
      }
    },
  };
}
