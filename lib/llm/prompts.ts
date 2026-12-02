import type { ReportGenerationInput } from "@/lib/reports/generator";

export const EOD_REPORT_PROMPT_VERSION = "eod-report-v1.0";

const MAX_ACTIVITIES_IN_PROMPT = 100;

export interface StructuredLlmSourceActivity {
  id: string;
  source: "GITHUB" | "MANUAL";
  type: string;
  repositoryFullName: string | null;
  branch: string | null;
  commitSha: string | null;
  commitMessageHeadline: string | null;
  summaryTitle: string;
  summaryBody: string;
  occurredAt: string;
}

export interface StructuredLlmSourcePayload {
  workspaceName: string;
  reportDate: string;
  timezone: string;
  totalActivities: number;
  activities: StructuredLlmSourceActivity[];
}

function truncateText(value: string, maxChars: number): string {
  const clean = value.replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(0, maxChars - 3)).trimEnd()}...`;
}

export function buildStructuredLlmSourcePayload(
  input: ReportGenerationInput
): StructuredLlmSourcePayload {
  const capped = input.activities.slice(0, MAX_ACTIVITIES_IN_PROMPT);

  return {
    workspaceName: truncateText(input.workspaceName, 80),
    reportDate: input.reportDate,
    timezone: input.timezone,
    totalActivities: input.activities.length,
    activities: capped.map((activity) => ({
      id: activity.id,
      source: activity.source,
      type: activity.type,
      repositoryFullName: activity.repositoryFullName,
      branch: activity.branch,
      commitSha: activity.commitSha ? activity.commitSha.slice(0, 12) : null,
      commitMessageHeadline: activity.commitMessage
        ? truncateText(activity.commitMessage.split(/\r?\n/)[0] ?? "", 140)
        : null,
      summaryTitle: truncateText(activity.summaryTitle, 140),
      summaryBody: truncateText(activity.summaryBody, 240),
      occurredAt: activity.occurredAt.toISOString(),
    })),
  };
}

export function buildEodReportPrompts(payload: StructuredLlmSourcePayload): {
  promptVersion: string;
  systemPrompt: string;
  userPrompt: string;
} {
  const systemPrompt = [
    `You are an engineering report formatter running prompt version ${EOD_REPORT_PROMPT_VERSION}.`,
    "Your ONLY task is to synthesize concise, accurate EOD development report items strictly from the provided JSON source activities.",
    "STRICT FACTUALITY RULES:",
    "1. NEVER invent work, metrics, commits, repositories, or accomplishments not explicitly present in the input activities.",
    "2. Group closely related or repetitive activities (e.g., typo fixes, WIP commits, formatting updates) concisely while keeping traceability.",
    "3. Every output item MUST list the exact `sourceActivityIds` from the input array that support it. Never fabricate IDs.",
    "4. Classify each item into `WORK_COMPLETED`, `FIXES_IMPROVEMENTS`, or `OTHER_UPDATES`.",
    "5. Output ONLY valid JSON matching this exact schema (no prose outside JSON):",
    '{"summary": string, "items": [{"section": "WORK_COMPLETED" | "FIXES_IMPROVEMENTS" | "OTHER_UPDATES", "title": string, "description": string, "sourceActivityIds": string[]}]}',
  ].join("\n");

  const userPrompt = [
    `Generate a factual EOD report for "${payload.workspaceName}" on business date ${payload.reportDate} (${payload.timezone}).`,
    "Source activities JSON:",
    JSON.stringify(payload),
  ].join("\n\n");

  return {
    promptVersion: EOD_REPORT_PROMPT_VERSION,
    systemPrompt,
    userPrompt,
  };
}
