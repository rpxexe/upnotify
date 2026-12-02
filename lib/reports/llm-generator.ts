import {
  buildEodReportPrompts,
  buildStructuredLlmSourcePayload,
  EOD_REPORT_PROMPT_VERSION,
} from "@/lib/llm/prompts";
import {
  LLM_PROVIDER_IDS,
  LlmProviderError,
  type LlmProvider,
  type LlmProviderId,
} from "@/lib/llm/provider";
import { defaultLlmProviders } from "@/lib/llm/providers";
import {
  DEFAULT_MAX_RAW_LLM_CHARS,
  validateAndGroundLlmOutput,
} from "@/lib/llm/safeguards";
import { logger } from "@/lib/logger";
import {
  DeterministicReportGenerator,
  renderDailyReportMarkdown,
  type GeneratedReportOutput,
  type ReportGenerationInput,
  type ReportGenerator,
} from "@/lib/reports/generator";

export interface LlmEnhancedGeneratorOptions {
  providers?: Partial<Record<LlmProviderId, LlmProvider>>;
  fallbackGenerator?: ReportGenerator;
  defaultProviderId?: LlmProviderId;
  timeoutMs?: number;
  maxOutputTokens?: number;
  maxRawChars?: number;
}

function isSupportedProviderId(value: string | null | undefined): value is LlmProviderId {
  return (
    typeof value === "string" &&
    (LLM_PROVIDER_IDS as readonly string[]).includes(value)
  );
}

export class LlmEnhancedReportGenerator implements ReportGenerator {
  readonly kind = "llm-orchestrated";
  private readonly providers: Partial<Record<LlmProviderId, LlmProvider>>;
  private readonly fallbackGenerator: ReportGenerator;
  private readonly defaultProviderId: LlmProviderId;
  private readonly timeoutMs: number;
  private readonly maxOutputTokens: number;
  private readonly maxRawChars: number;

  constructor(options: LlmEnhancedGeneratorOptions = {}) {
    this.providers = options.providers ?? defaultLlmProviders;
    this.fallbackGenerator =
      options.fallbackGenerator ?? new DeterministicReportGenerator();
    this.defaultProviderId = options.defaultProviderId ?? "openai";
    this.timeoutMs =
      options.timeoutMs ??
      (Number(process.env.LLM_TIMEOUT_MS) || 20_000);
    this.maxOutputTokens =
      options.maxOutputTokens ??
      (Number(process.env.LLM_MAX_OUTPUT_TOKENS) || 1_400);
    this.maxRawChars = options.maxRawChars ?? DEFAULT_MAX_RAW_LLM_CHARS;
  }

  private resolveProvider(
    requestedId: string | null | undefined,
    apiKeyOverride?: string | null
  ): LlmProvider | null {
    const preferredId = isSupportedProviderId(requestedId)
      ? requestedId
      : this.defaultProviderId;

    const preferred = this.providers[preferredId];
    if (preferred?.isConfigured(apiKeyOverride ?? undefined)) {
      return preferred;
    }

    // Only auto-select another configured server provider if user didn't pick a specific missing one with custom key
    if (!requestedId) {
      for (const id of LLM_PROVIDER_IDS) {
        const candidate = this.providers[id];
        if (candidate?.isConfigured()) {
          return candidate;
        }
      }
    }

    return preferred ?? null;
  }

  async generate(
    input: ReportGenerationInput
  ): Promise<GeneratedReportOutput> {
    // 1. Core rule: if LLM is disabled or there are zero activities, run deterministic directly
    if (!input.llmConfig?.enabled || input.activities.length === 0) {
      return this.fallbackGenerator.generate(input);
    }

    const requestedProvider = input.llmConfig.provider ?? this.defaultProviderId;
    const provider = this.resolveProvider(
      requestedProvider,
      input.llmConfig.apiKey
    );

    if (!provider || !provider.isConfigured(input.llmConfig.apiKey ?? undefined)) {
      const fallback = await this.fallbackGenerator.generate(input);
      return {
        ...fallback,
        generationMetadata: {
          ...(fallback.generationMetadata ?? {}),
          mode: "deterministic-fallback",
          promptVersion: EOD_REPORT_PROMPT_VERSION,
          requestedProvider,
          fallbackUsed: true,
          fallbackReason: "PROVIDER_NOT_CONFIGURED",
        },
      };
    }

    const startedAt = Date.now();
    try {
      const payload = buildStructuredLlmSourcePayload(input);
      const { promptVersion, systemPrompt, userPrompt } =
        buildEodReportPrompts(payload);

      const completion = await provider.generateStructuredReport({
        systemPrompt,
        userPrompt,
        model: input.llmConfig.model ?? undefined,
        apiKey: input.llmConfig.apiKey ?? undefined,
        timeoutMs: this.timeoutMs,
        maxOutputTokens: this.maxOutputTokens,
      });

      const grounded = validateAndGroundLlmOutput({
        rawText: completion.rawText,
        maxRawChars: this.maxRawChars,
        sourceActivities: input.activities,
      });

      const commitCount = input.activities.filter(
        (a) => a.source === "GITHUB"
      ).length;
      const manualEntryCount = input.activities.filter(
        (a) => a.source === "MANUAL"
      ).length;

      const title = `Daily Development Update — ${input.workspaceName} (${input.reportDate})`;
      const markdownBody = renderDailyReportMarkdown({
        workspaceName: input.workspaceName,
        reportDate: input.reportDate,
        timezone: input.timezone,
        summary: grounded.summary,
        activities: input.activities,
        items: grounded.items,
      });

      const latencyMs = Date.now() - startedAt;

      return {
        generatorKind: `llm:${completion.provider}`,
        generationMetadata: {
          mode: "llm",
          provider: completion.provider,
          model: completion.model,
          promptVersion,
          fallbackUsed: false,
          latencyMs,
          usage: completion.usage ?? null,
          backfilledActivities: grounded.unreferencedActivityCount,
        },
        title,
        summary: grounded.summary,
        markdownBody,
        activityCount: input.activities.length,
        commitCount,
        manualEntryCount,
        items: grounded.items,
      };
    } catch (error) {
      const latencyMs = Date.now() - startedAt;
      const reason =
        error instanceof LlmProviderError ? error.reason : "UNEXPECTED_ERROR";
      const code =
        error instanceof LlmProviderError ? error.code : "LLM_FAILED";
      const message =
        error instanceof Error ? error.message : "Unknown LLM failure";

      logger.warn("LLM report generation failed; falling back to deterministic", {
        workspaceId: input.workspaceId,
        reportDate: input.reportDate,
        provider: provider.id,
        reason,
        code,
        latencyMs,
      });

      const fallback = await this.fallbackGenerator.generate(input);
      return {
        ...fallback,
        generationMetadata: {
          ...(fallback.generationMetadata ?? {}),
          mode: "deterministic-fallback",
          requestedProvider: provider.id,
          requestedModel: input.llmConfig.model ?? provider.defaultModel,
          promptVersion: EOD_REPORT_PROMPT_VERSION,
          fallbackUsed: true,
          fallbackReason: reason,
          fallbackErrorCode: code,
          fallbackErrorMessage: message.slice(0, 300),
          latencyMs,
        },
      };
    }
  }
}

export const defaultLlmReportGenerator = new LlmEnhancedReportGenerator();
