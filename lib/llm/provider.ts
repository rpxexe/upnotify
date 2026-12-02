export const LLM_PROVIDER_IDS = [
  "openai",
  "anthropic",
  "gemini",
  "openrouter",
] as const;

export type LlmProviderId = (typeof LLM_PROVIDER_IDS)[number];

export type LlmFailureReason =
  | "NOT_CONFIGURED"
  | "TIMEOUT"
  | "RATE_LIMIT"
  | "API_ERROR"
  | "EMPTY_CONTENT"
  | "EXCESSIVE_OUTPUT"
  | "INVALID_OUTPUT";

export class LlmProviderError extends Error {
  readonly code: string;
  readonly reason: LlmFailureReason;
  readonly httpStatus: number;
  readonly retriable: boolean;

  constructor(
    message: string,
    options: {
      code: string;
      reason: LlmFailureReason;
      httpStatus: number;
      retriable: boolean;
      cause?: unknown;
    }
  ) {
    super(message, options.cause ? { cause: options.cause } : undefined);
    this.name = "LlmProviderError";
    this.code = options.code;
    this.reason = options.reason;
    this.httpStatus = options.httpStatus;
    this.retriable = options.retriable;
  }
}

export interface LlmStructuredCompletionRequest {
  systemPrompt: string;
  userPrompt: string;
  model?: string;
  apiKey?: string;
  timeoutMs: number;
  maxOutputTokens: number;
}

export interface LlmTokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

export interface LlmStructuredCompletionResult {
  provider: LlmProviderId;
  model: string;
  rawText: string;
  usage?: LlmTokenUsage;
}

export interface LlmProvider {
  readonly id: LlmProviderId;
  readonly label: string;
  readonly defaultModel: string;
  isConfigured(apiKeyOverride?: string): boolean;
  generateStructuredReport(
    request: LlmStructuredCompletionRequest
  ): Promise<LlmStructuredCompletionResult>;
}
