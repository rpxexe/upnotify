import {
  classifyCommitSignal,
  groupDailyActivities,
  type GroupableActivity,
  type ScratchpadGroupEntry,
} from "@/lib/activity/summarizer";
import type { ReportSection } from "@/lib/generated/prisma/enums";

export interface ReportSourceActivity extends GroupableActivity {
  workspaceId: string;
  repositoryId: string | null;
}

export interface ReportGenerationInput {
  workspaceId: string;
  workspaceName: string;
  reportDate: string;
  timezone: string;
  windowStart: Date;
  windowEnd: Date;
  activities: ReportSourceActivity[];
  llmConfig?: {
    enabled: boolean;
    provider?: string | null;
    model?: string | null;
    apiKey?: string | null;
  };
}

export interface GeneratedReportItemDraft {
  section: ReportSection;
  sortOrder: number;
  title: string;
  description: string;
  repositoryFullName: string | null;
  sourceActivityIds: string[];
  sourceCommitShas: string[];
  sourceUrls: string[];
  activityCount: number;
  commitCount: number;
  metadata: Record<string, unknown>;
}

export interface GeneratedReportOutput {
  generatorKind: string;
  generationMetadata?: Record<string, unknown>;
  title: string;
  summary: string;
  markdownBody: string;
  activityCount: number;
  commitCount: number;
  manualEntryCount: number;
  items: GeneratedReportItemDraft[];
}

export interface ReportGenerator {
  readonly kind: string;
  generate(input: ReportGenerationInput): Promise<GeneratedReportOutput>;
}

function classifyEntrySection(
  entry: ScratchpadGroupEntry<ReportSourceActivity>
): ReportSection {
  if (entry.kind === "cluster") {
    if (
      entry.clusterCategory === "formatting" ||
      entry.clusterCategory === "typo"
    ) {
      return "FIXES_IMPROVEMENTS";
    }
    if (entry.clusterCategory === "wip") {
      return "OTHER_UPDATES";
    }
    if (entry.clusterCategory === "feature") {
      return "WORK_COMPLETED";
    }
    const first = entry.items[0];
    if (first?.commitMessage) {
      const sig = classifyCommitSignal(first.commitMessage).signalKind;
      if (sig === "fix" || sig === "typo" || sig === "formatting") {
        return "FIXES_IMPROVEMENTS";
      }
      if (sig === "wip" || sig === "chore") {
        return "OTHER_UPDATES";
      }
    }
    return "WORK_COMPLETED";
  }

  const item = entry.items[0]!;
  if (item.source === "MANUAL") {
    switch (item.type) {
      case "DEBUGGING":
        return "FIXES_IMPROVEMENTS";
      case "MEETING":
        return "OTHER_UPDATES";
      default:
        return "WORK_COMPLETED";
    }
  }

  if (item.commitMessage) {
    const signal = classifyCommitSignal(item.commitMessage).signalKind;
    if (signal === "fix" || signal === "typo" || signal === "formatting") {
      return "FIXES_IMPROVEMENTS";
    }
    if (signal === "wip" || signal === "chore") {
      return "OTHER_UPDATES";
    }
  }

  return "WORK_COMPLETED";
}

function buildEntryTraceability(
  entry: ScratchpadGroupEntry<ReportSourceActivity>
) {
  const sourceActivityIds = entry.items.map((item) => item.id);
  const sourceCommitShas = [
    ...new Set(
      entry.items
        .map((item) => item.commitSha)
        .filter((sha): sha is string => Boolean(sha))
    ),
  ];
  const sourceUrls = [
    ...new Set(
      entry.items
        .map((item) => item.commitUrl)
        .filter((url): url is string => Boolean(url))
    ),
  ];

  const commitCount = entry.items.filter(
    (item) => item.source === "GITHUB"
  ).length;

  return {
    sourceActivityIds,
    sourceCommitShas,
    sourceUrls,
    activityCount: entry.items.length,
    commitCount,
  };
}

function formatBullet(item: GeneratedReportItemDraft): string {
  const repoPrefix = item.repositoryFullName
    ? `[${item.repositoryFullName}] `
    : "";
  const refs =
    item.sourceCommitShas.length > 0
      ? ` (${item.sourceCommitShas.map((s) => s.slice(0, 7)).join(", ")})`
      : "";
  return `- **${repoPrefix}${item.title}**${refs}: ${item.description}`;
}

export function renderDailyReportMarkdown(params: {
  workspaceName: string;
  reportDate: string;
  timezone: string;
  summary: string;
  activities: ReportSourceActivity[];
  items: GeneratedReportItemDraft[];
}): string {
  const { workspaceName, reportDate, timezone, summary, activities, items } =
    params;
  const commitCount = activities.filter((a) => a.source === "GITHUB").length;
  const manualEntryCount = activities.filter(
    (a) => a.source === "MANUAL"
  ).length;

  const workCompleted = items.filter((i) => i.section === "WORK_COMPLETED");
  const fixesImprovements = items.filter(
    (i) => i.section === "FIXES_IMPROVEMENTS"
  );
  const otherUpdates = items.filter((i) => i.section === "OTHER_UPDATES");

  const repoSet = [
    ...new Set(
      activities
        .map((a) => a.repositoryFullName)
        .filter((name): name is string => Boolean(name))
    ),
  ];

  const repoContextLines: string[] = [];
  for (const repoName of repoSet) {
    const repoActivities = activities.filter(
      (a) => a.repositoryFullName === repoName
    );
    const repoCommits = repoActivities.filter(
      (a) => a.source === "GITHUB"
    ).length;
    const repoManual = repoActivities.filter(
      (a) => a.source === "MANUAL"
    ).length;
    repoContextLines.push(
      `- \`${repoName}\`: ${repoCommits} commit(s), ${repoManual} manual note(s)`
    );
  }
  const nonRepoManual = activities.filter((a) => !a.repositoryFullName).length;
  if (nonRepoManual > 0) {
    repoContextLines.push(
      `- Non-repository work: ${nonRepoManual} manual entr${nonRepoManual === 1 ? "y" : "ies"}`
    );
  }

  const markdownSections: string[] = [
    `# Daily Development Update`,
    ``,
    `**Workspace:** ${workspaceName}  `,
    `**Business Date:** ${reportDate} (${timezone})`,
    ``,
    `## Summary`,
    summary,
    ``,
    `## Activity & Commit Count`,
    `- Total source activities: ${activities.length}`,
    `- GitHub commits: ${commitCount}`,
    `- Manual work entries: ${manualEntryCount}`,
    `- Consolidated report items: ${items.length}`,
    ``,
    `## Work Completed`,
    ...(workCompleted.length > 0
      ? workCompleted.map(formatBullet)
      : [`- No completed feature or general work items recorded.`]),
    ``,
    `## Fixes & Improvements`,
    ...(fixesImprovements.length > 0
      ? fixesImprovements.map(formatBullet)
      : [`- No fixes or improvements recorded.`]),
  ];

  if (otherUpdates.length > 0) {
    markdownSections.push(
      ``,
      `## Other Updates`,
      ...otherUpdates.map(formatBullet)
    );
  }

  markdownSections.push(
    ``,
    `## Repository & Activity Context`,
    ...(repoContextLines.length > 0
      ? repoContextLines
      : [`- No repository context recorded.`])
  );

  return markdownSections.join("\n");
}

export class DeterministicReportGenerator implements ReportGenerator {
  readonly kind = "deterministic";

  async generate(
    input: ReportGenerationInput
  ): Promise<GeneratedReportOutput> {
    const title = `Daily Development Update — ${input.workspaceName} (${input.reportDate})`;
    const activities = input.activities;
    const commitCount = activities.filter((a) => a.source === "GITHUB").length;
    const manualEntryCount = activities.filter(
      (a) => a.source === "MANUAL"
    ).length;

    if (activities.length === 0) {
      const emptySummary = `No GitHub commits or manual work entries were recorded for ${input.workspaceName} on ${input.reportDate} (${input.timezone}).`;
      const markdownBody = [
        `# Daily Development Update`,
        ``,
        `**Workspace:** ${input.workspaceName}  `,
        `**Business Date:** ${input.reportDate} (${input.timezone})`,
        ``,
        `## Summary`,
        emptySummary,
        ``,
        `## Activity & Commit Count`,
        `- Total activities: 0`,
        `- GitHub commits: 0`,
        `- Manual entries: 0`,
        ``,
        `## Work Completed`,
        `- No completed work items recorded.`,
        ``,
        `## Fixes & Improvements`,
        `- No fixes or improvements recorded.`,
        ``,
        `## Repository & Activity Context`,
        `- No repository or manual activity occurred during ${input.windowStart.toISOString()} to ${input.windowEnd.toISOString()}.`,
      ].join("\n");

      return {
        generatorKind: this.kind,
        generationMetadata: {
          mode: "deterministic",
          emptyDay: true,
          fallbackUsed: false,
        },
        title,
        summary: emptySummary,
        markdownBody,
        activityCount: 0,
        commitCount: 0,
        manualEntryCount: 0,
        items: [],
      };
    }

    // Group & deduplicate repetitive/related activities on that local business date
    const normalizedForGrouping: ReportSourceActivity[] = activities.map(
      (item) => ({
        ...item,
        workDate: input.reportDate,
      })
    );

    const groupedDays = groupDailyActivities(normalizedForGrouping, {
      enableClusterGrouping: true,
    });
    const entries = groupedDays[0]?.entries ?? [];

    const items: GeneratedReportItemDraft[] = [];
    let sortOrder = 0;

    for (const entry of entries) {
      const section = classifyEntrySection(entry);
      const trace = buildEntryTraceability(entry);
      items.push({
        section,
        sortOrder: sortOrder++,
        title: entry.title,
        description: entry.description,
        repositoryFullName: entry.repositoryFullName,
        sourceActivityIds: trace.sourceActivityIds,
        sourceCommitShas: trace.sourceCommitShas,
        sourceUrls: trace.sourceUrls,
        activityCount: trace.activityCount,
        commitCount: trace.commitCount,
        metadata: {
          entryKind: entry.kind,
          clusterCategory: entry.clusterCategory,
        },
      });
    }

    const repoSet = [
      ...new Set(
        activities
          .map((a) => a.repositoryFullName)
          .filter((name): name is string => Boolean(name))
      ),
    ];

    const repoPart =
      repoSet.length > 0
        ? ` across ${repoSet.length} repositor${repoSet.length === 1 ? "y" : "ies"} (${repoSet.join(", ")})`
        : "";
    const summary = `Recorded ${activities.length} total activit${activities.length === 1 ? "y" : "ies"} (${commitCount} GitHub commit${commitCount === 1 ? "" : "s"}, ${manualEntryCount} manual entr${manualEntryCount === 1 ? "y" : "ies"})${repoPart}, consolidated into ${items.length} structured report item${items.length === 1 ? "" : "s"}.`;

    const markdownBody = renderDailyReportMarkdown({
      workspaceName: input.workspaceName,
      reportDate: input.reportDate,
      timezone: input.timezone,
      summary,
      activities,
      items,
    });

    return {
      generatorKind: this.kind,
      generationMetadata: {
        mode: "deterministic",
        fallbackUsed: false,
      },
      title,
      summary,
      markdownBody,
      activityCount: activities.length,
      commitCount,
      manualEntryCount,
      items,
    };
  }
}

export const defaultReportGenerator = new DeterministicReportGenerator();
