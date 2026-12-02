import type { ReportSection } from "@/lib/generated/prisma/enums";

const MAX_WHATSAPP_TEXT_LENGTH = 3800;

export interface FormattableReportItem {
  section: ReportSection;
  title: string;
  description: string;
  repositoryFullName: string | null;
  commitCount: number;
  activityCount: number;
}

export interface FormattableDailyReport {
  workspaceName: string;
  reportDate: string;
  timezone: string;
  summary: string;
  activityCount: number;
  commitCount: number;
  manualEntryCount: number;
  generationCount: number;
  items: FormattableReportItem[];
}

const SECTION_HEADINGS: Record<ReportSection, string> = {
  WORK_COMPLETED: "*Work completed*",
  FIXES_IMPROVEMENTS: "*Fixes & improvements*",
  OTHER_UPDATES: "*Other updates*",
};

function compactWhitespace(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

function truncateLine(line: string, maxLength: number): string {
  if (line.length <= maxLength) return line;
  return `${line.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`;
}

function formatBulletItem(item: FormattableReportItem): string {
  const repoTag = item.repositoryFullName ? ` [${item.repositoryFullName}]` : "";
  const title = truncateLine(compactWhitespace(item.title), 140);
  const countNote =
    item.commitCount > 1
      ? ` _(${item.commitCount} commits)_`
      : item.activityCount > 1
        ? ` _(${item.activityCount} entries)_`
        : "";
  const desc = compactWhitespace(item.description);
  const showDesc =
    desc.length > 0 && desc.toLowerCase() !== title.toLowerCase()
      ? `\n  ${truncateLine(desc, 160)}`
      : "";

  return `• ${title}${repoTag}${countNote}${showDesc}`;
}

export function formatDailyReportForWhatsApp(
  report: FormattableDailyReport
): string {
  const lines: string[] = [
    `*${compactWhitespace(report.workspaceName)} · EOD Update*`,
    `Date: ${report.reportDate} (${report.timezone})`,
    "",
    truncateLine(compactWhitespace(report.summary), 320),
  ];

  const sectionOrder: ReportSection[] = [
    "WORK_COMPLETED",
    "FIXES_IMPROVEMENTS",
    "OTHER_UPDATES",
  ];

  for (const section of sectionOrder) {
    const sectionItems = report.items.filter((item) => item.section === section);
    if (sectionItems.length === 0) continue;

    lines.push("", SECTION_HEADINGS[section]);
    const capped = sectionItems.slice(0, 8);
    for (const item of capped) {
      lines.push(formatBulletItem(item));
    }
    if (sectionItems.length > capped.length) {
      lines.push(`• _...and ${sectionItems.length - capped.length} more item(s)_`);
    }
  }

  if (report.items.length === 0) {
    lines.push("", "_No engineering activities or manual entries logged today._");
  }

  const versionNote =
    report.generationCount > 1 ? ` · v${report.generationCount}` : "";
  lines.push(
    "",
    `Totals: ${report.activityCount} activities · ${report.commitCount} commits · ${report.manualEntryCount} manual${versionNote}`
  );

  const assembled = lines.join("\n");
  if (assembled.length <= MAX_WHATSAPP_TEXT_LENGTH) {
    return assembled;
  }

  return `${assembled
    .slice(0, MAX_WHATSAPP_TEXT_LENGTH - 36)
    .trimEnd()}\n\n_[Truncated for mobile length]_`;
}

export function formatWhatsAppTestMessage(input: {
  workspaceName: string;
  destinationLabel: string;
  customMessage?: string;
  sentAt?: Date;
}): string {
  const timestamp = (input.sentAt ?? new Date()).toISOString();
  const body = input.customMessage
    ? compactWhitespace(input.customMessage)
    : "Your WhatsApp Business Cloud API connection for Upnotify EOD reports is verified and active.";

  return [
    `*${compactWhitespace(input.workspaceName)} · Upnotify Verification*`,
    `Destination: ${compactWhitespace(input.destinationLabel)}`,
    "",
    truncateLine(body, 900),
    "",
    `Sent: ${timestamp}`,
  ].join("\n");
}
