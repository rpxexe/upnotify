import {
  LlmProviderError,
  type LlmProvider,
  type LlmProviderId,
  type LlmStructuredCompletionRequest,
  type LlmStructuredCompletionResult,
} from "@/lib/llm/provider";

export interface LlmHttpAdapterOptions {
  apiKey?: string;
  baseUrl?: string;
  defaultModel?: string;
  fetchImpl?: typeof fetch;
}

function classifyHttpError(
  provider: LlmProviderId,
  status: number,
  bodyText: string
): LlmProviderError {
  if (status === 429) {
    return new LlmProviderError(`${provider} API rate limit exceeded (429).`, {
      code: `${provider.toUpperCase()}_RATE_LIMIT`,
      reason: "RATE_LIMIT",
      httpStatus: 429,
      retriable: true,
    });
  }

  const retriable = status >= 500 || status === 408;
  const snippet = bodyText.slice(0, 200).replace(/\s+/g, " ").trim();
  return new LlmProviderError(
    `${provider} API error (HTTP ${status})${snippet ? `: ${snippet}` : ""}`,
    {
      code: `${provider.toUpperCase()}_HTTP_${status}`,
      reason: "API_ERROR",
      httpStatus: status,
      retriable,
    }
  );
}

async function executeJsonFetch(
  provider: LlmProviderId,
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const isTimeout =
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError");
    throw new LlmProviderError(
      isTimeout
        ? `${provider} request timed out after ${timeoutMs}ms.`
        : `${provider} network request failed.`,
      {
        code: isTimeout
          ? `${provider.toUpperCase()}_TIMEOUT`
          : `${provider.toUpperCase()}_NETWORK_ERROR`,
        reason: isTimeout ? "TIMEOUT" : "API_ERROR",
        httpStatus: isTimeout ? 504 : 503,
        retriable: true,
        cause: error,
      }
    );
  }

  const rawBody = await response.text();
  if (!response.ok) {
    throw classifyHttpError(provider, response.status, rawBody);
  }

  try {
    return JSON.parse(rawBody);
  } catch (error) {
    throw new LlmProviderError(`${provider} returned malformed JSON envelope.`, {
      code: `${provider.toUpperCase()}_INVALID_ENVELOPE`,
      reason: "INVALID_OUTPUT",
      httpStatus: 502,
      retriable: true,
      cause: error,
    });
  }
}

export class OpenAILlmProvider implements LlmProvider {
  readonly id = "openai" as const;
  readonly label = "OpenAI";
  readonly defaultModel: string;
  private readonly envApiKey?: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: LlmHttpAdapterOptions = {}) {
    this.envApiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
    this.baseUrl = (options.baseUrl ?? "https://api.openai.com/v1").replace(
      /\/+$/,
      ""
    );
    this.defaultModel = options.defaultModel ?? "gpt-4o-mini";
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  isConfigured(apiKeyOverride?: string): boolean {
    return Boolean((apiKeyOverride ?? this.envApiKey)?.trim());
  }

  async generateStructuredReport(
    request: LlmStructuredCompletionRequest
  ): Promise<LlmStructuredCompletionResult> {
    const apiKey = (request.apiKey ?? this.envApiKey)?.trim();
    if (!apiKey) {
      throw new LlmProviderError("OpenAI API key is not configured.", {
        code: "OPENAI_NOT_CONFIGURED",
        reason: "NOT_CONFIGURED",
        httpStatus: 400,
        retriable: false,
      });
    }

    const model = request.model?.trim() || this.defaultModel;
    const envelope = (await executeJsonFetch(
      this.id,
      this.fetchImpl,
      `${this.baseUrl}/chat/completions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          max_tokens: request.maxOutputTokens,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: request.systemPrompt },
            { role: "user", content: request.userPrompt },
          ],
        }),
      },
      request.timeoutMs
    )) as {
      choices?: Array<{ message?: { content?: string | null } }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
    };

    const content = envelope?.choices?.[0]?.message?.content ?? "";
    if (!content.trim()) {
      throw new LlmProviderError("OpenAI returned empty message content.", {
        code: "OPENAI_EMPTY_CONTENT",
        reason: "EMPTY_CONTENT",
        httpStatus: 502,
        retriable: true,
      });
    }

    return {
      provider: this.id,
      model,
      rawText: content,
      usage: envelope.usage
        ? {
            inputTokens: envelope.usage.prompt_tokens,
            outputTokens: envelope.usage.completion_tokens,
            totalTokens: envelope.usage.total_tokens,
          }
        : undefined,
    };
  }
}

export class AnthropicLlmProvider implements LlmProvider {
  readonly id = "anthropic" as const;
  readonly label = "Anthropic";
  readonly defaultModel: string;
  private readonly envApiKey?: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: LlmHttpAdapterOptions = {}) {
    this.envApiKey = options.apiKey ?? process.env.ANTHROPIC_API_KEY;
    this.baseUrl = (options.baseUrl ?? "https://api.anthropic.com/v1").replace(
      /\/+$/,
      ""
    );
    this.defaultModel = options.defaultModel ?? "claude-3-5-haiku-latest";
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  isConfigured(apiKeyOverride?: string): boolean {
    return Boolean((apiKeyOverride ?? this.envApiKey)?.trim());
  }

  async generateStructuredReport(
    request: LlmStructuredCompletionRequest
  ): Promise<LlmStructuredCompletionResult> {
    const apiKey = (request.apiKey ?? this.envApiKey)?.trim();
    if (!apiKey) {
      throw new LlmProviderError("Anthropic API key is not configured.", {
        code: "ANTHROPIC_NOT_CONFIGURED",
        reason: "NOT_CONFIGURED",
        httpStatus: 400,
        retriable: false,
      });
    }

    const model = request.model?.trim() || this.defaultModel;
    const envelope = (await executeJsonFetch(
      this.id,
      this.fetchImpl,
      `${this.baseUrl}/messages`,
      {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          max_tokens: request.maxOutputTokens,
          system: request.systemPrompt,
          messages: [{ role: "user", content: request.userPrompt }],
        }),
      },
      request.timeoutMs
    )) as {
      content?: Array<{ type?: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };

    const text =
      envelope?.content
        ?.filter((block) => block.type === "text" && typeof block.text === "string")
        .map((block) => block.text)
        .join("\n") ?? "";

    if (!text.trim()) {
      throw new LlmProviderError("Anthropic returned empty content.", {
        code: "ANTHROPIC_EMPTY_CONTENT",
        reason: "EMPTY_CONTENT",
        httpStatus: 502,
        retriable: true,
      });
    }

    return {
      provider: this.id,
      model,
      rawText: text,
      usage: envelope.usage
        ? {
            inputTokens: envelope.usage.input_tokens,
            outputTokens: envelope.usage.output_tokens,
            totalTokens:
              (envelope.usage.input_tokens ?? 0) +
              (envelope.usage.output_tokens ?? 0),
          }
        : undefined,
    };
  }
}

export class GeminiLlmProvider implements LlmProvider {
  readonly id = "gemini" as const;
  readonly label = "Google Gemini";
  readonly defaultModel: string;
  private readonly envApiKey?: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: LlmHttpAdapterOptions = {}) {
    this.envApiKey = options.apiKey ?? process.env.GEMINI_API_KEY;
    this.baseUrl = (
      options.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta"
    ).replace(/\/+$/, "");
    this.defaultModel = options.defaultModel ?? "gemini-2.5-flash";
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  isConfigured(apiKeyOverride?: string): boolean {
    return Boolean((apiKeyOverride ?? this.envApiKey)?.trim());
  }

  async generateStructuredReport(
    request: LlmStructuredCompletionRequest
  ): Promise<LlmStructuredCompletionResult> {
    const apiKey = (request.apiKey ?? this.envApiKey)?.trim();
    if (!apiKey) {
      throw new LlmProviderError("Gemini API key is not configured.", {
        code: "GEMINI_NOT_CONFIGURED",
        reason: "NOT_CONFIGURED",
        httpStatus: 400,
        retriable: false,
      });
    }

    const model = request.model?.trim() || this.defaultModel;
    const endpoint = `${this.baseUrl}/models/${encodeURIComponent(model)}:generateContent`;

    const envelope = (await executeJsonFetch(
      this.id,
      this.fetchImpl,
      endpoint,
      {
        method: "POST",
        headers: {
          "x-goog-api-key": apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: request.systemPrompt }],
          },
          contents: [
            {
              role: "user",
              parts: [{ text: request.userPrompt }],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: request.maxOutputTokens,
            responseMimeType: "application/json",
          },
        }),
      },
      request.timeoutMs
    )) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
      };
    };

    const text =
      envelope?.candidates?.[0]?.content?.parts
        ?.map((part) => part.text ?? "")
        .join("\n") ?? "";

    if (!text.trim()) {
      throw new LlmProviderError("Gemini returned empty content.", {
        code: "GEMINI_EMPTY_CONTENT",
        reason: "EMPTY_CONTENT",
        httpStatus: 502,
        retriable: true,
      });
    }

    return {
      provider: this.id,
      model,
      rawText: text,
      usage: envelope.usageMetadata
        ? {
            inputTokens: envelope.usageMetadata.promptTokenCount,
            outputTokens: envelope.usageMetadata.candidatesTokenCount,
            totalTokens: envelope.usageMetadata.totalTokenCount,
          }
        : undefined,
    };
  }
}

export class OpenRouterLlmProvider implements LlmProvider {
  readonly id = "openrouter" as const;
  readonly label = "OpenRouter";
  readonly defaultModel: string;
  private readonly envApiKey?: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: LlmHttpAdapterOptions = {}) {
    this.envApiKey = options.apiKey ?? process.env.OPENROUTER_API_KEY;
    this.baseUrl = (
      options.baseUrl ?? "https://openrouter.ai/api/v1"
    ).replace(/\/+$/, "");
    this.defaultModel = options.defaultModel ?? "openai/gpt-4o-mini";
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  isConfigured(apiKeyOverride?: string): boolean {
    return Boolean((apiKeyOverride ?? this.envApiKey)?.trim());
  }

  async generateStructuredReport(
    request: LlmStructuredCompletionRequest
  ): Promise<LlmStructuredCompletionResult> {
    const apiKey = (request.apiKey ?? this.envApiKey)?.trim();
    if (!apiKey) {
      throw new LlmProviderError("OpenRouter API key is not configured.", {
        code: "OPENROUTER_NOT_CONFIGURED",
        reason: "NOT_CONFIGURED",
        httpStatus: 400,
        retriable: false,
      });
    }

    const model = request.model?.trim() || this.defaultModel;
    const envelope = (await executeJsonFetch(
      this.id,
      this.fetchImpl,
      `${this.baseUrl}/chat/completions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "X-Title": "Upnotify",
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          max_tokens: request.maxOutputTokens,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: request.systemPrompt },
            { role: "user", content: request.userPrompt },
          ],
        }),
      },
      request.timeoutMs
    )) as {
      choices?: Array<{ message?: { content?: string | null } }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
    };

    const content = envelope?.choices?.[0]?.message?.content ?? "";
    if (!content.trim()) {
      throw new LlmProviderError("OpenRouter returned empty content.", {
        code: "OPENROUTER_EMPTY_CONTENT",
        reason: "EMPTY_CONTENT",
        httpStatus: 502,
        retriable: true,
      });
    }

    return {
      provider: this.id,
      model,
      rawText: content,
      usage: envelope.usage
        ? {
            inputTokens: envelope.usage.prompt_tokens,
            outputTokens: envelope.usage.completion_tokens,
            totalTokens: envelope.usage.total_tokens,
          }
        : undefined,
    };
  }
}

export function createLlmProviderRegistry(options?: {
  fetchImpl?: typeof fetch;
}): Record<LlmProviderId, LlmProvider> {
  return {
    openai: new OpenAILlmProvider({ fetchImpl: options?.fetchImpl }),
    anthropic: new AnthropicLlmProvider({ fetchImpl: options?.fetchImpl }),
    gemini: new GeminiLlmProvider({ fetchImpl: options?.fetchImpl }),
    openrouter: new OpenRouterLlmProvider({ fetchImpl: options?.fetchImpl }),
  };
}

export const defaultLlmProviders = createLlmProviderRegistry();
