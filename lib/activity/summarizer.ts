export type CommitSignalKind =
  | "wip"
  | "formatting"
  | "typo"
  | "feature"
  | "fix"
  | "refactor"
  | "docs"
  | "test"
  | "chore"
  | "general";

export interface CommitSummaryInput {
  repositoryFullName: string;
  branch: string;
  commitSha: string;
  authorName: string;
  authorUsername?: string | null;
  commitMessage: string;
  changedFiles: {
    added: string[];
    modified: string[];
    removed: string[];
    all: string[];
  };
  additions: number | null;
  deletions: number | null;
}

export interface DeterministicCommitSummary {
  signalKind: CommitSignalKind;
  featureTopic: string | null;
  dedupeGroupKey: string | null;
  summaryTitle: string;
  summaryBody: string;
}

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "the",
  "to",
  "for",
  "of",
  "in",
  "on",
  "with",
  "from",
  "into",
  "add",
  "added",
  "implement",
  "implemented",
  "create",
  "created",
  "build",
  "built",
  "update",
  "updated",
  "support",
  "initial",
  "part",
  "step",
  "phase",
  "more",
  "final",
]);

export function formatWorkDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function formatDailyHeading(
  workDate: string,
  referenceNow: Date = new Date()
): string {
  const todayStr = formatWorkDate(referenceNow);
  const yesterday = new Date(referenceNow.getTime() - 24 * 60 * 60 * 1000);
  const yesterdayStr = formatWorkDate(yesterday);

  const parsed = new Date(`${workDate}T00:00:00.000Z`);
  const formatted = Number.isNaN(parsed.getTime())
    ? workDate
    : new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      }).format(parsed);

  if (workDate === todayStr) return `Today · ${formatted}`;
  if (workDate === yesterdayStr) return `Yesterday · ${formatted}`;
  return formatted;
}

function normalizeSubject(message: string): string {
  const firstLine = message.split(/\r?\n/)[0]?.trim() ?? "";
  return firstLine.replace(/\s+/g, " ");
}

function stripConventionalPrefix(subject: string): {
  type: string | null;
  scope: string | null;
  rest: string;
} {
  const match = subject.match(
    /^(feat|fix|style|refactor|docs|test|chore|ci|build|perf)(?:\(([^)]+)\))?!?:\s*(.+)$/i
  );
  if (!match) {
    return { type: null, scope: null, rest: subject };
  }
  return {
    type: match[1].toLowerCase(),
    scope: match[2]?.trim().toLowerCase() ?? null,
    rest: match[3].trim(),
  };
}

function extractIssueOrPrRef(subject: string): string | null {
  const match = subject.match(/#(\d{1,7})\b/);
  return match ? `issue-${match[1]}` : null;
}

function extractTopicStem(rest: string): string | null {
  const tokens = rest
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));

  if (tokens.length === 0) return null;
  return tokens.slice(0, 2).join("-");
}

export function classifyCommitSignal(message: string): {
  signalKind: CommitSignalKind;
  subject: string;
  cleanSubject: string;
  featureTopic: string | null;
} {
  const subject = normalizeSubject(message);
  if (!subject) {
    return {
      signalKind: "general",
      subject: "(no commit message)",
      cleanSubject: "No commit message provided",
      featureTopic: null,
    };
  }

  const conventional = stripConventionalPrefix(subject);
  const lower = subject.toLowerCase();

  // 1. WIP / checkpoint commits
  if (
    /^(wip|work[\s-]in[\s-]progress|temp|tmp|checkpoint|savepoint|draft|stash)\b/i.test(
      subject
    ) ||
    /\[wip\]/i.test(subject)
  ) {
    return {
      signalKind: "wip",
      subject,
      cleanSubject: subject,
      featureTopic: conventional.scope,
    };
  }

  // 2. Typo / spelling fixes
  if (
    /\b(typo|typos|spelling|misspell(?:ed|ing)?|grammar)\b/i.test(lower)
  ) {
    return {
      signalKind: "typo",
      subject,
      cleanSubject: conventional.rest,
      featureTopic: conventional.scope,
    };
  }

  // 3. Formatting / lint / whitespace-only commits
  if (
    conventional.type === "style" ||
    /^(format|formatting|prettier|eslint|lint|linting|whitespace|indent(?:ation)?|semicolons?|sort imports?)\b/i.test(
      conventional.rest
    ) ||
    /\b(run prettier|eslint --fix|format code|formatting only|whitespace only)\b/i.test(
      lower
    )
  ) {
    return {
      signalKind: "formatting",
      subject,
      cleanSubject: conventional.rest,
      featureTopic: conventional.scope,
    };
  }

  // 4. Conventional or semantic feature / fix / docs / test / refactor
  if (conventional.type === "docs" || /^docs?\b/i.test(lower)) {
    return {
      signalKind: "docs",
      subject,
      cleanSubject: conventional.rest,
      featureTopic: conventional.scope ?? extractTopicStem(conventional.rest),
    };
  }

  if (conventional.type === "test" || /^(add|update|fix)?\s*tests?\b/i.test(lower)) {
    return {
      signalKind: "test",
      subject,
      cleanSubject: conventional.rest,
      featureTopic: conventional.scope ?? extractTopicStem(conventional.rest),
    };
  }

  if (
    conventional.type === "fix" ||
    /^(fix|resolve|patch|correct|prevent)\b/i.test(lower)
  ) {
    return {
      signalKind: "fix",
      subject,
      cleanSubject: conventional.rest,
      featureTopic:
        conventional.scope ??
        extractIssueOrPrRef(subject) ??
        extractTopicStem(conventional.rest),
    };
  }

  if (
    conventional.type === "feat" ||
    /^(add|implement|introduce|build|create|support)\b/i.test(lower)
  ) {
    return {
      signalKind: "feature",
      subject,
      cleanSubject: conventional.rest,
      featureTopic:
        conventional.scope ??
        extractIssueOrPrRef(subject) ??
        extractTopicStem(conventional.rest),
    };
  }

  if (conventional.type === "refactor" || conventional.type === "perf") {
    return {
      signalKind: "refactor",
      subject,
      cleanSubject: conventional.rest,
      featureTopic: conventional.scope ?? extractTopicStem(conventional.rest),
    };
  }

  if (
    conventional.type === "chore" ||
    conventional.type === "ci" ||
    conventional.type === "build"
  ) {
    return {
      signalKind: "chore",
      subject,
      cleanSubject: conventional.rest,
      featureTopic: conventional.scope,
    };
  }

  return {
    signalKind: "general",
    subject,
    cleanSubject: subject,
    featureTopic: extractIssueOrPrRef(subject) ?? extractTopicStem(subject),
  };
}

function summarizeFileScope(changedFiles: CommitSummaryInput["changedFiles"]): string {
  const count = changedFiles.all.length;
  if (count === 0) return "no files listed";
  const preview = changedFiles.all.slice(0, 3).join(", ");
  return count > 3
    ? `${count} files (${preview}, +${count - 3} more)`
    : `${count} file${count === 1 ? "" : "s"} (${preview})`;
}

export function summarizeGitHubCommit(
  input: CommitSummaryInput
): DeterministicCommitSummary {
  const { signalKind, cleanSubject, featureTopic } = classifyCommitSignal(
    input.commitMessage
  );

  const actor = input.authorUsername || input.authorName || "Unknown";
  const shortSha = input.commitSha.slice(0, 7);
  const fileSummary = summarizeFileScope(input.changedFiles);
  const lineStatSuffix =
    input.additions !== null && input.deletions !== null
      ? ` (+${input.additions}/-${input.deletions})`
      : "";

  const repoKey = input.repositoryFullName.toLowerCase();
  const branchKey = input.branch.toLowerCase();

  let dedupeGroupKey: string | null = null;
  let summaryTitle = "";
  let summaryBody = "";

  switch (signalKind) {
    case "wip":
      dedupeGroupKey = `wip:${repoKey}:${branchKey}:${actor.toLowerCase()}`;
      summaryTitle = `WIP checkpoint on ${input.branch} in ${input.repositoryFullName}`;
      summaryBody = `${actor} pushed checkpoint ${shortSha} touching ${fileSummary}${lineStatSuffix}. Original: "${cleanSubject}"`;
      break;
    case "formatting":
      dedupeGroupKey = `formatting:${repoKey}:${branchKey}`;
      summaryTitle = `Formatting cleanup in ${input.repositoryFullName} (${input.branch})`;
      summaryBody = `${actor} formatted ${fileSummary}${lineStatSuffix} (${shortSha}). Original: "${cleanSubject}"`;
      break;
    case "typo":
      dedupeGroupKey = `typo:${repoKey}:${branchKey}`;
      summaryTitle = `Typo fix in ${input.repositoryFullName} (${input.branch})`;
      summaryBody = `${actor} corrected text/typos in ${fileSummary}${lineStatSuffix} (${shortSha}): ${cleanSubject}`;
      break;
    case "feature":
      dedupeGroupKey = featureTopic
        ? `feature:${repoKey}:${branchKey}:${featureTopic}`
        : null;
      summaryTitle = `${cleanSubject} (${input.repositoryFullName})`;
      summaryBody = `${actor} implemented changes on ${input.branch} across ${fileSummary}${lineStatSuffix} (${shortSha}).`;
      break;
    case "fix":
      dedupeGroupKey = featureTopic
        ? `fix:${repoKey}:${branchKey}:${featureTopic}`
        : null;
      summaryTitle = `Fix: ${cleanSubject} (${input.repositoryFullName})`;
      summaryBody = `${actor} pushed fix ${shortSha} to ${input.branch} touching ${fileSummary}${lineStatSuffix}.`;
      break;
    default:
      dedupeGroupKey = featureTopic
        ? `${signalKind}:${repoKey}:${branchKey}:${featureTopic}`
        : null;
      summaryTitle = `${cleanSubject} (${input.repositoryFullName})`;
      summaryBody = `${actor} pushed ${shortSha} to ${input.branch} across ${fileSummary}${lineStatSuffix}.`;
      break;
  }

  return {
    signalKind,
    featureTopic,
    dedupeGroupKey,
    summaryTitle,
    summaryBody,
  };
}

export interface GroupableActivity {
  id: string;
  source: "GITHUB" | "MANUAL";
  type: string;
  workDate: string;
  occurredAt: Date;
  repositoryFullName: string | null;
  branch: string | null;
  commitSha: string | null;
  commitMessage: string | null;
  commitUrl: string | null;
  authorName: string | null;
  authorUsername: string | null;
  changedFileCount: number;
  additions: number | null;
  deletions: number | null;
  summaryTitle: string;
  summaryBody: string;
  dedupeGroupKey: string | null;
  isAutoGeneratedSummary: boolean;
  archivedAt: Date | null;
}

export interface ScratchpadGroupEntry<T extends GroupableActivity> {
  kind: "single" | "cluster";
  key: string;
  clusterCategory: "wip" | "formatting" | "typo" | "feature" | "related" | null;
  title: string;
  description: string;
  occurredAt: Date;
  repositoryFullName: string | null;
  branch: string | null;
  items: T[];
}

export interface DailyScratchpadDay<T extends GroupableActivity> {
  workDate: string;
  heading: string;
  totalActivities: number;
  entries: ScratchpadGroupEntry<T>[];
}

function describeCluster<T extends GroupableActivity>(
  dedupeGroupKey: string,
  items: T[]
): {
  clusterCategory: ScratchpadGroupEntry<T>["clusterCategory"];
  title: string;
  description: string;
} {
  const [prefix, , branch, detail] = dedupeGroupKey.split(":");
  const repo = items[0]?.repositoryFullName ?? "repository";
  const totalFiles = items.reduce((acc, item) => acc + item.changedFileCount, 0);
  const shas = items
    .map((item) => item.commitSha?.slice(0, 7))
    .filter(Boolean)
    .join(", ");

  if (prefix === "wip") {
    return {
      clusterCategory: "wip",
      title: `${items.length} WIP checkpoint commits on ${branch ?? "branch"} in ${repo}`,
      description: `Consolidated ${items.length} repeated work-in-progress commits (${shas || "commits"}) touching ${totalFiles} file entry updates. Raw commit messages remain preserved.`,
    };
  }

  if (prefix === "formatting") {
    return {
      clusterCategory: "formatting",
      title: `${items.length} formatting commits in ${repo}`,
      description: `Grouped ${items.length} formatting/style updates on ${branch ?? "branch"} (${shas || "commits"}).`,
    };
  }

  if (prefix === "typo") {
    return {
      clusterCategory: "typo",
      title: `${items.length} typo fixes in ${repo}`,
      description: `Grouped ${items.length} typo corrections on ${branch ?? "branch"} (${shas || "commits"}).`,
    };
  }

  if (prefix === "feature") {
    const topicLabel = detail ? detail.replace(/-/g, " ") : "feature work";
    return {
      clusterCategory: "feature",
      title: `Feature (${topicLabel}): ${items.length} commits in ${repo}`,
      description: items
        .map((item) => item.summaryTitle.replace(` (${repo})`, ""))
        .join(" · "),
    };
  }

  return {
    clusterCategory: "related",
    title: `${items.length} related commits in ${repo}`,
    description: items.map((item) => item.summaryTitle).join(" · "),
  };
}

/**
 * Groups activities by day (`workDate`) and non-destructively folds repetitive
 * or single-feature GitHub commits sharing a `dedupeGroupKey` on the same day.
 * Every raw activity record stays intact inside `entry.items`.
 */
export function groupDailyActivities<T extends GroupableActivity>(
  activities: T[],
  options: { enableClusterGrouping?: boolean; referenceNow?: Date } = {}
): DailyScratchpadDay<T>[] {
  const enableGrouping = options.enableClusterGrouping ?? true;
  const daysMap = new Map<string, T[]>();

  const sorted = [...activities].sort(
    (a, b) => b.occurredAt.getTime() - a.occurredAt.getTime()
  );

  for (const item of sorted) {
    const bucket = daysMap.get(item.workDate) ?? [];
    bucket.push(item);
    daysMap.set(item.workDate, bucket);
  }

  const orderedDates = [...daysMap.keys()].sort((a, b) => b.localeCompare(a));

  return orderedDates.map((workDate) => {
    const dayItems = daysMap.get(workDate)!;
    const entries: ScratchpadGroupEntry<T>[] = [];

    if (!enableGrouping) {
      for (const item of dayItems) {
        entries.push({
          kind: "single",
          key: item.id,
          clusterCategory: null,
          title: item.summaryTitle,
          description: item.summaryBody,
          occurredAt: item.occurredAt,
          repositoryFullName: item.repositoryFullName,
          branch: item.branch,
          items: [item],
        });
      }
      return {
        workDate,
        heading: formatDailyHeading(workDate, options.referenceNow),
        totalActivities: dayItems.length,
        entries,
      };
    }

    // Group eligible auto-summarized GitHub activities by dedupeGroupKey
    const groupBuckets = new Map<string, T[]>();
    for (const item of dayItems) {
      if (
        item.source === "GITHUB" &&
        item.dedupeGroupKey &&
        item.isAutoGeneratedSummary
      ) {
        const list = groupBuckets.get(item.dedupeGroupKey) ?? [];
        list.push(item);
        groupBuckets.set(item.dedupeGroupKey, list);
      }
    }

    const emittedGroupKeys = new Set<string>();
    for (const item of dayItems) {
      const key =
        item.source === "GITHUB" &&
        item.dedupeGroupKey &&
        item.isAutoGeneratedSummary
          ? item.dedupeGroupKey
          : null;

      if (key && (groupBuckets.get(key)?.length ?? 0) > 1) {
        if (emittedGroupKeys.has(key)) {
          continue;
        }
        emittedGroupKeys.add(key);
        const clusterItems = groupBuckets.get(key)!;
        const meta = describeCluster(key, clusterItems);
        entries.push({
          kind: "cluster",
          key: `${workDate}:${key}`,
          clusterCategory: meta.clusterCategory,
          title: meta.title,
          description: meta.description,
          occurredAt: clusterItems[0].occurredAt,
          repositoryFullName: clusterItems[0].repositoryFullName,
          branch: clusterItems[0].branch,
          items: clusterItems,
        });
      } else {
        entries.push({
          kind: "single",
          key: item.id,
          clusterCategory: null,
          title: item.summaryTitle,
          description: item.summaryBody,
          occurredAt: item.occurredAt,
          repositoryFullName: item.repositoryFullName,
          branch: item.branch,
          items: [item],
        });
      }
    }

    return {
      workDate,
      heading: formatDailyHeading(workDate, options.referenceNow),
      totalActivities: dayItems.length,
      entries,
    };
  });
}
