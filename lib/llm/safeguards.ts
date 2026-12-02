import { z } from "zod";
import { LlmProviderError } from "@/lib/llm/provider";
import type {
  GeneratedReportItemDraft,
  ReportSourceActivity,
} from "@/lib/reports/generator";

export const DEFAULT_MAX_RAW_LLM_CHARS = 24_000;

export const llmReportItemSchema = z.object({
  section: z.enum([
    "WORK_COMPLETED",
    "FIXES_IMPROVEMENTS",
    "OTHER_UPDATES",
  ]),
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().min(2).max(500),
  sourceActivityIds: z.array(z.string().trim().min(1)).min(1).max(100),
});

export const llmReportOutputSchema = z.object({
  summary: z.string().trim().min(10).max(700),
  items: z.array(llmReportItemSchema).min(1).max(30),
});

export type ParsedLlmReportOutput = z.infer<typeof llmReportOutputSchema>;

export function extractJsonText(rawText: string): string {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch && fencedMatch[1]) {
    return fencedMatch[1].trim();
  }
  return trimmed;
}

export function validateAndGroundLlmOutput(input: {
  rawText: string;
  maxRawChars?: number;
  sourceActivities: ReportSourceActivity[];
}): {
  summary: string;
  items: GeneratedReportItemDraft[];
  unreferencedActivityCount: number;
} {
  const maxChars = input.maxRawChars ?? DEFAULT_MAX_RAW_LLM_CHARS;
  const trimmed = input.rawText.trim();

  if (trimmed.length === 0) {
    throw new LlmProviderError("LLM returned empty content.", {
      code: "LLM_EMPTY_CONTENT",
      reason: "EMPTY_CONTENT",
      httpStatus: 502,
      retriable: true,
    });
  }

  if (trimmed.length > maxChars) {
    throw new LlmProviderError(
      `LLM output (${trimmed.length} chars) exceeded safety limit (${maxChars}).`,
      {
        code: "LLM_EXCESSIVE_OUTPUT",
        reason: "EXCESSIVE_OUTPUT",
        httpStatus: 502,
        retriable: false,
      }
    );
  }

  const jsonCandidate = extractJsonText(trimmed);
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(jsonCandidate);
  } catch (error) {
    throw new LlmProviderError("LLM response was not valid JSON.", {
      code: "LLM_INVALID_JSON",
      reason: "INVALID_OUTPUT",
      httpStatus: 502,
      retriable: true,
      cause: error,
    });
  }

  const validated = llmReportOutputSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new LlmProviderError(
      `LLM structured response failed validation: ${validated.error.issues[0]?.message ?? "schema mismatch"}`,
      {
        code: "LLM_SCHEMA_VALIDATION_FAILED",
        reason: "INVALID_OUTPUT",
        httpStatus: 502,
        retriable: true,
      }
    );
  }

  const activityById = new Map(
    input.sourceActivities.map((activity) => [activity.id, activity])
  );

  const referencedIds = new Set<string>();
  const groundedItems: GeneratedReportItemDraft[] = [];

  validated.data.items.forEach((rawItem, idx) => {
    const dedupedIds = [...new Set(rawItem.sourceActivityIds)];

    // Strict hallucination guard: every cited ID must exist in workspace source activities
    const unknownIds = dedupedIds.filter((id) => !activityById.has(id));
    if (unknownIds.length > 0) {
      throw new LlmProviderError(
        `LLM cited unknown or unsupported sourceActivityIds: ${unknownIds.join(", ")}`,
        {
          code: "LLM_HALLUCINATED_ACTIVITY_ID",
          reason: "INVALID_OUTPUT",
          httpStatus: 502,
          retriable: false,
        }
      );
    }

    const matched = dedupedIds
      .map((id) => activityById.get(id)!)
      .filter(Boolean);

    for (const m of matched) {
      referencedIds.add(m.id);
    }

    const repoNames = [
      ...new Set(
        matched
          .map((m) => m.repositoryFullName)
          .filter((name): name is string => Boolean(name))
      ),
    ];

    const sourceCommitShas = [
      ...new Set(
        matched
          .map((m) => m.commitSha)
          .filter((sha): sha is string => Boolean(sha))
      ),
    ];

    const sourceUrls = [
      ...new Set(
        matched
          .map((m) => m.commitUrl)
          .filter((url): url is string => Boolean(url))
      ),
    ];

    const commitCount = matched.filter((m) => m.source === "GITHUB").length;

    groundedItems.push({
      section: rawItem.section,
      sortOrder: idx,
      title: rawItem.title,
      description: rawItem.description,
      repositoryFullName: repoNames.length === 1 ? repoNames[0]! : repoNames[0] ?? null,
      sourceActivityIds: dedupedIds,
      sourceCommitShas,
      sourceUrls,
      activityCount: matched.length,
      commitCount,
      metadata: {
        entryKind: matched.length > 1 ? "llm-grouped" : "llm-single",
        repositories: repoNames,
      },
    });
  });

  if (referencedIds.size === 0 && input.sourceActivities.length > 0) {
    throw new LlmProviderError(
      "LLM output referenced zero valid source activities.",
      {
        code: "LLM_MISSING_TRACEABILITY",
        reason: "INVALID_OUTPUT",
        httpStatus: 502,
        retriable: false,
      }
    );
  }

  // Ensure complete traceability: if any source activities were omitted on large batches, surface count cleanly
  const unreferenced = input.sourceActivities.filter(
    (act) => !referencedIds.has(act.id)
  );
  if (unreferenced.length > 0) {
    // Ground unreferenced items deterministically so zero factual activities are silently dropped
    let nextSort = groundedItems.length;
    for (const act of unreferenced) {
      groundedItems.push({
        section:
          act.source === "MANUAL" && act.type === "MEETING"
            ? "OTHER_UPDATES"
            : act.source === "MANUAL" && act.type === "DEBUGGING"
              ? "FIXES_IMPROVEMENTS"
              : "WORK_COMPLETED",
        sortOrder: nextSort++,
        title: act.summaryTitle,
        description: act.summaryBody,
        repositoryFullName: act.repositoryFullName,
        sourceActivityIds: [act.id],
        sourceCommitShas: act.commitSha ? [act.commitSha] : [],
        sourceUrls: act.commitUrl ? [act.commitUrl] : [],
        activityCount: 1,
        commitCount: act.source === "GITHUB" ? 1 : 0,
        metadata: {
          entryKind: "grounded-backfill",
        },
      });
    }
  }

  return {
    summary: validated.data.summary,
    items: groundedItems,
    unreferencedActivityCount: unreferenced.length,
  };
}
