export type AiErrorKind =
  | "NotConfigured" // no token / key
  | "NotAuthenticated" // token rejected or expired
  | "UsageLimited" // subscription limit or API rate limit
  | "Timeout"
  | "Refused" // model declined
  | "BadOutput" // no valid structured output
  | "Unavailable"; // network / overloaded / anything else transient

export class AiError extends Error {
  constructor(
    readonly kind: AiErrorKind,
    message: string,
    /** For UsageLimited: when the limit resets, if known. */
    readonly resetsAt: Date | null = null,
  ) {
    super(message);
    this.name = "AiError";
  }
}

export interface AiImage {
  data: Buffer;
  mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
}

export interface AiRequest {
  system: string;
  /** Images first (as Claude reads best), then the text. */
  images: AiImage[];
  text: string;
  /** JSON Schema (draft-07) for the subscription path. */
  jsonSchema: Record<string, unknown>;
  maxOutputTokens?: number;
}

export interface AiResult {
  output: unknown;
  provider: "subscription" | "api";
  model: string;
}

export interface AiClient {
  readonly provider: "subscription" | "api";
  readonly model: string;
  run(req: AiRequest): Promise<AiResult>;
}
