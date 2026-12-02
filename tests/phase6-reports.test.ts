import assert from "node:assert/strict";
import test from "node:test";
import { hasMinimumRole } from "@/lib/auth/permissions";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import type {
  ReportTriggerSource,
  WorkspaceRole,
} from "@/lib/generated/prisma/enums";
import {
  DeterministicReportGenerator,
  type GeneratedReportItemDraft,
  type ReportGenerator,
  type ReportSourceActivity,
} from "@/lib/reports/generator";
import {
  getLocalBusinessDate,
  getLocalBusinessDayUtcBounds,
  isWorkspaceReportDue,
} from "@/lib/reports/timezone";
import {
  createReportService,
  type StoredDailyReport,
  type StoredDailyReportItem,
  type WorkspaceReportConfig,
} from "@/services/report.core";

function createReportHarness(options?: {
  now?: Date;
  generator?: ReportGenerator;
}) {
  let seq = 1;
  let currentNow = options?.now ?? new Date("2026-12-02T18:30:00Z");

  const workspaces: WorkspaceReportConfig[] = [
    {
      id: "ws_ist",
      name: "Kolkata Team",
      slug: "kolkata-team",
      timezone: "Asia/Kolkata", // UTC+05:30
      reportTime: "18:00",
      reportEnabled: true,
    },
    {
      id: "ws_nyc",
      name: "New York Team",
      slug: "new-york-team",
      timezone: "America/New_York", // UTC-05:00 in Dec
      reportTime: "18:00",
      reportEnabled: true,
    },
    {
      id: "ws_paused",
      name: "Paused Team",
      slug: "paused-team",
      timezone: "UTC",
      reportTime: "12:00",
      reportEnabled: false,
    },
  ];

  const memberships: Array<{
    userId: string;
    workspaceId: string;
    role: WorkspaceRole;
  }> = [
    { userId: "usr_member", workspaceId: "ws_ist", role: "MEMBER" },
    { userId: "usr_viewer", workspaceId: "ws_ist", role: "VIEWER" },
    { userId: "usr_nyc_owner", workspaceId: "ws_nyc", role: "OWNER" },
  ];

  let currentUser = {
    id: "usr_member",
    name: "Member",
    email: "member@upnotify.dev",
  };

  const activities: ReportSourceActivity[] = [];
  const reports = new Map<string, StoredDailyReport>();
  const reportItems = new Map<string, StoredDailyReportItem[]>();
  const sentEvents: Array<{ name: string; data: Record<string, unknown> }> = [];

  const service = createReportService({
    now: () => currentNow,
    async requireActiveSession() {
      return {
        sessionId: "ses_1",
        tokenHash: "hash",
        activeWorkspaceId: "ws_ist",
        expiresAt: new Date(Date.now() + 86400 * 1000),
        lastRotatedAt: new Date(),
        lastSeenAt: new Date(),
        user: {
          ...currentUser,
          avatarUrl: null,
          emailVerifiedAt: new Date(),
          createdAt: new Date(),
        },
      };
    },
    async requireWorkspaceAccess(userId, workspaceId, minimumRole) {
      const m = memberships.find(
        (x) => x.userId === userId && x.workspaceId === workspaceId
      );
      if (!m) {
        throw new NotFoundError("Workspace not found or access denied.");
      }
      if (!hasMinimumRole(m.role, minimumRole)) {
        throw new ForbiddenError(`Requires ${minimumRole} role or higher.`);
      }
      return { role: m.role };
    },
    workspaceRepo: {
      async findById(workspaceId) {
        return workspaces.find((w) => w.id === workspaceId) ?? null;
      },
      async listReportEnabled() {
        return workspaces.filter((w) => w.reportEnabled);
      },
      async updateReportSchedule(input) {
        const ws = workspaces.find((w) => w.id === input.workspaceId)!;
        ws.timezone = input.timezone;
        ws.reportTime = input.reportTime;
        ws.reportEnabled = input.reportEnabled;
        return {
          id: ws.id,
          timezone: ws.timezone,
          reportTime: ws.reportTime,
          reportEnabled: ws.reportEnabled,
        };
      },
    },
    activityRepo: {
      async listForReportWindow(workspaceId, windowStart, windowEnd) {
        return activities.filter(
          (a) =>
            a.workspaceId === workspaceId &&
            a.archivedAt === null &&
            a.occurredAt >= windowStart &&
            a.occurredAt < windowEnd
        );
      },
    },
    reportRepo: {
      async findByWorkspaceAndDate(workspaceId, reportDate) {
        for (const r of reports.values()) {
          if (r.workspaceId === workspaceId && r.reportDate === reportDate) {
            return { ...r, items: reportItems.get(r.id) ?? [] };
          }
        }
        return null;
      },
      async findByIdForWorkspace(workspaceId, reportId) {
        const r = reports.get(reportId);
        if (!r || r.workspaceId !== workspaceId) return null;
        return { ...r, items: reportItems.get(r.id) ?? [] };
      },
      async listForWorkspace(workspaceId, limit = 30) {
        return [...reports.values()]
          .filter((r) => r.workspaceId === workspaceId)
          .sort((a, b) => b.reportDate.localeCompare(a.reportDate))
          .slice(0, limit);
      },
      async markGenerating(input: {
        workspaceId: string;
        reportDate: string;
        timezone: string;
        windowStart: Date;
        windowEnd: Date;
        triggerSource: ReportTriggerSource;
        generatorKind: string;
        generatedByUserId: string | null;
      }) {
        for (const r of reports.values()) {
          if (
            r.workspaceId === input.workspaceId &&
            r.reportDate === input.reportDate
          ) {
            r.status = "GENERATING";
            r.triggerSource = input.triggerSource;
            r.generationCount += 1;
            r.errorMessage = null;
            return { id: r.id };
          }
        }

        const id = `rep_${seq++}`;
        const now = new Date();
        const created: StoredDailyReport = {
          id,
          workspaceId: input.workspaceId,
          reportDate: input.reportDate,
          timezone: input.timezone,
          windowStart: input.windowStart,
          windowEnd: input.windowEnd,
          status: "GENERATING",
          triggerSource: input.triggerSource,
          generatorKind: input.generatorKind,
          title: "",
          summary: "",
          markdownBody: "",
          activityCount: 0,
          commitCount: 0,
          manualEntryCount: 0,
          generationCount: 1,
          generatedByUserId: input.generatedByUserId,
          errorMessage: null,
          generatedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        reports.set(id, created);
        return { id };
      },
      async saveGeneratedReport(input: {
        reportId: string;
        workspaceId: string;
        generatorKind: string;
        title: string;
        summary: string;
        markdownBody: string;
        activityCount: number;
        commitCount: number;
        manualEntryCount: number;
        items: GeneratedReportItemDraft[];
      }) {
        const r = reports.get(input.reportId)!;
        r.status = "GENERATED";
        r.generatorKind = input.generatorKind;
        r.title = input.title;
        r.summary = input.summary;
        r.markdownBody = input.markdownBody;
        r.activityCount = input.activityCount;
        r.commitCount = input.commitCount;
        r.manualEntryCount = input.manualEntryCount;
        r.generatedAt = new Date();
        r.errorMessage = null;

        const storedItems: StoredDailyReportItem[] = input.items.map(
          (item, index) => ({
            id: `rit_${seq++}`,
            reportId: r.id,
            workspaceId: input.workspaceId,
            section: item.section,
            sortOrder: index,
            title: item.title,
            description: item.description,
            repositoryFullName: item.repositoryFullName,
            sourceActivityIds: item.sourceActivityIds,
            sourceCommitShas: item.sourceCommitShas,
            sourceUrls: item.sourceUrls,
            activityCount: item.activityCount,
            commitCount: item.commitCount,
            metadata: item.metadata,
          })
        );
        reportItems.set(r.id, storedItems);
        return { ...r, items: storedItems };
      },
      async markFailed(input) {
        for (const r of reports.values()) {
          if (
            r.workspaceId === input.workspaceId &&
            r.reportDate === input.reportDate
          ) {
            r.status = "FAILED";
            r.errorMessage = input.errorMessage;
          }
        }
      },
    },
    generator: options?.generator ?? new DeterministicReportGenerator(),
    async sendEvent(name, data) {
      sentEvents.push({ name, data });
    },
  });

  return {
    service,
    activities,
    reports,
    sentEvents,
    setNow(next: Date) {
      currentNow = next;
    },
    switchActor(id: string) {
      currentUser = { id, name: id, email: `${id}@upnotify.dev` };
    },
  };
}

test("timezone utilities compute accurate local business dates, UTC day bounds, and DST transitions", () => {
  // 2026-12-02 19:00 UTC = 2026-12-03 00:30 IST (next day in Kolkata!) vs 2026-12-02 14:00 EST
  const instant = new Date("2026-12-02T19:00:00.000Z");
  assert.equal(getLocalBusinessDate(instant, "Asia/Kolkata"), "2026-12-03");
  assert.equal(getLocalBusinessDate(instant, "America/New_York"), "2026-12-02");

  const istBounds = getLocalBusinessDayUtcBounds("2026-12-02", "Asia/Kolkata");
  assert.equal(istBounds.startUtc.toISOString(), "2026-12-01T18:30:00.000Z");
  assert.equal(istBounds.endUtc.toISOString(), "2026-12-02T18:30:00.000Z");

  // DST spring-forward in America/New_York (2026-03-08 is a 23-hour local day)
  const dstBounds = getLocalBusinessDayUtcBounds(
    "2026-03-08",
    "America/New_York"
  );
  assert.equal(
    (dstBounds.endUtc.getTime() - dstBounds.startUtc.getTime()) / 3600000,
    23
  );
});

test("scheduler respects each workspace's timezone and reportTime and avoids duplicate dispatches", async () => {
  // At 2026-12-02T13:00:00Z:
  // - Asia/Kolkata is 18:30 local -> DUE (reportTime 18:00)
  // - America/New_York is 08:00 local -> NOT DUE (reportTime 18:00)
  const h = createReportHarness({ now: new Date("2026-12-02T13:00:00Z") });

  const dueIst = isWorkspaceReportDue(new Date("2026-12-02T13:00:00Z"), {
    timezone: "Asia/Kolkata",
    reportTime: "18:00",
    reportEnabled: true,
  });
  assert.equal(dueIst.due, true);
  assert.equal(dueIst.localDate, "2026-12-02");

  const firstDispatch = await h.service.runScheduledDispatch();
  assert.equal(firstDispatch.enqueuedWorkspaces.length, 1);
  assert.equal(firstDispatch.enqueuedWorkspaces[0]!.workspaceId, "ws_ist");
  assert.equal(firstDispatch.enqueuedWorkspaces[0]!.reportDate, "2026-12-02");

  // Execute the queued report for ws_ist
  await h.service.generateDailyReport({
    workspaceId: "ws_ist",
    reportDate: "2026-12-02",
  });

  // Later at 2026-12-02T23:15:00Z:
  // - Asia/Kolkata is 2026-12-03 04:45 (NOT DUE yet for 12-03)
  // - America/New_York is 2026-12-02 18:15 -> DUE for 2026-12-02
  const secondDispatch = await h.service.runScheduledDispatch(
    new Date("2026-12-02T23:15:00Z")
  );
  assert.equal(secondDispatch.enqueuedWorkspaces.length, 1);
  assert.equal(secondDispatch.enqueuedWorkspaces[0]!.workspaceId, "ws_nyc");
  assert.equal(secondDispatch.enqueuedWorkspaces[0]!.reportDate, "2026-12-02");
});

test("empty-day report generates honestly without inventing work", async () => {
  const h = createReportHarness();
  const result = await h.service.generateDailyReport({
    workspaceId: "ws_ist",
    reportDate: "2026-12-02",
  });

  assert.equal(result.created, true);
  assert.equal(result.report.status, "GENERATED");
  assert.equal(result.report.activityCount, 0);
  assert.equal(result.report.commitCount, 0);
  assert.equal(result.report.manualEntryCount, 0);
  assert.equal(result.report.items?.length, 0);
  assert.ok(result.report.summary.includes("No GitHub commits or manual work"));
  assert.ok(result.report.markdownBody.includes("Total activities: 0"));
});

test("duplicate generation is prevented unless regenerate is explicitly requested, and regeneration updates items", async () => {
  const h = createReportHarness();

  h.activities.push(
    {
      id: "act_feat_1",
      workspaceId: "ws_ist",
      repositoryId: "repo_1",
      source: "GITHUB",
      type: "GITHUB_PUSH",
      workDate: "2026-12-02",
      occurredAt: new Date("2026-12-02T09:00:00Z"),
      repositoryFullName: "acme/upnotify",
      branch: "main",
      commitSha: "aaa11110000",
      commitMessage: "feat(reports): add timezone bounds",
      commitUrl: "https://github.com/acme/upnotify/commit/aaa11110000",
      authorName: "Alice",
      authorUsername: "alice",
      changedFileCount: 2,
      additions: 50,
      deletions: 4,
      summaryTitle: "add timezone bounds (acme/upnotify)",
      summaryBody: "alice implemented timezone bounds on main (aaa1111).",
      dedupeGroupKey: "feature:acme/upnotify:main:reports",
      isAutoGeneratedSummary: true,
      archivedAt: null,
    },
    {
      id: "act_feat_2",
      workspaceId: "ws_ist",
      repositoryId: "repo_1",
      source: "GITHUB",
      type: "GITHUB_PUSH",
      workDate: "2026-12-02",
      occurredAt: new Date("2026-12-02T10:00:00Z"),
      repositoryFullName: "acme/upnotify",
      branch: "main",
      commitSha: "bbb22220000",
      commitMessage: "feat(reports): add report items table",
      commitUrl: "https://github.com/acme/upnotify/commit/bbb22220000",
      authorName: "Alice",
      authorUsername: "alice",
      changedFileCount: 1,
      additions: 30,
      deletions: 0,
      summaryTitle: "add report items table (acme/upnotify)",
      summaryBody: "alice added report items table on main (bbb2222).",
      dedupeGroupKey: "feature:acme/upnotify:main:reports",
      isAutoGeneratedSummary: true,
      archivedAt: null,
    },
    {
      id: "act_fix_1",
      workspaceId: "ws_ist",
      repositoryId: "repo_1",
      source: "MANUAL",
      type: "DEBUGGING",
      workDate: "2026-12-02",
      occurredAt: new Date("2026-12-02T11:00:00Z"),
      repositoryFullName: "acme/upnotify",
      branch: null,
      commitSha: null,
      commitMessage: null,
      commitUrl: null,
      authorName: "Member",
      authorUsername: null,
      changedFileCount: 0,
      additions: null,
      deletions: null,
      summaryTitle: "Resolved Inngest cron offset bug",
      summaryBody: "Traced UTC offset calculation across midnight.",
      dedupeGroupKey: null,
      isAutoGeneratedSummary: false,
      archivedAt: null,
    }
  );

  // First generation succeeds
  const first = await h.service.triggerManualReport({
    workspaceId: "ws_ist",
    reportDate: "2026-12-02",
    regenerate: false,
  });
  assert.equal(first.created, true);
  assert.equal(first.skipped, false);
  assert.equal(first.report.activityCount, 3);
  assert.equal(first.report.commitCount, 2);
  assert.equal(first.report.manualEntryCount, 1);
  // Two feature commits grouped into 1 WORK_COMPLETED item + 1 DEBUGGING item = 2 structured items
  assert.equal(first.report.items?.length, 2);
  const workItem = first.report.items?.find(
    (item) => item.section === "WORK_COMPLETED"
  );
  const fixItem = first.report.items?.find(
    (item) => item.section === "FIXES_IMPROVEMENTS"
  );
  assert.ok(workItem);
  assert.ok(fixItem);
  assert.deepEqual(workItem.sourceActivityIds, ["act_feat_2", "act_feat_1"]);
  assert.deepEqual(workItem.sourceCommitShas, ["bbb22220000", "aaa11110000"]);
  assert.deepEqual(fixItem.sourceActivityIds, ["act_fix_1"]);

  // Duplicate attempt without regenerate is skipped cleanly
  const dup = await h.service.triggerManualReport({
    workspaceId: "ws_ist",
    reportDate: "2026-12-02",
    regenerate: false,
  });
  assert.equal(dup.skipped, true);
  assert.equal(dup.duplicate, true);
  assert.equal(dup.report.generationCount, 1);

  // Add a new meeting entry and explicitly regenerate
  h.activities.push({
    id: "act_meet_1",
    workspaceId: "ws_ist",
    repositoryId: null,
    source: "MANUAL",
    type: "MEETING",
    workDate: "2026-12-02",
    occurredAt: new Date("2026-12-02T12:00:00Z"),
    repositoryFullName: null,
    branch: null,
    commitSha: null,
    commitMessage: null,
    commitUrl: null,
    authorName: "Member",
    authorUsername: null,
    changedFileCount: 0,
    additions: null,
    deletions: null,
    summaryTitle: "Sprint review",
    summaryBody: "Demoed daily EOD report preview.",
    dedupeGroupKey: null,
    isAutoGeneratedSummary: false,
    archivedAt: null,
  });

  const regen = await h.service.triggerManualReport({
    workspaceId: "ws_ist",
    reportDate: "2026-12-02",
    regenerate: true,
  });
  assert.equal(regen.skipped, false);
  assert.equal(regen.report.triggerSource, "REGENERATED");
  assert.equal(regen.report.generationCount, 2);
  assert.equal(regen.report.activityCount, 4);
  assert.equal(regen.report.items?.length, 3);
  assert.ok(regen.report.markdownBody.includes("## Work Completed"));
  assert.ok(regen.report.markdownBody.includes("## Fixes & Improvements"));
  assert.ok(regen.report.markdownBody.includes("## Other Updates"));
});

test("report generation records FAILED status on generator errors and enforces workspace/role authorization", async () => {
  const failingGenerator: ReportGenerator = {
    kind: "failing-test",
    async generate() {
      throw new Error("Simulated report generator crash");
    },
  };
  const h = createReportHarness({ generator: failingGenerator });

  await assert.rejects(
    () =>
      h.service.generateDailyReport({
        workspaceId: "ws_ist",
        reportDate: "2026-12-02",
      }),
    /Simulated report generator crash/
  );

  const failedList = await h.service.listReportsForWorkspace("ws_ist");
  assert.equal(failedList.length, 1);
  assert.equal(failedList[0]!.status, "FAILED");
  assert.equal(
    failedList[0]!.errorMessage,
    "Simulated report generator crash"
  );

  // Viewer cannot generate report
  h.switchActor("usr_viewer");
  await assert.rejects(
    () =>
      h.service.triggerManualReport({
        workspaceId: "ws_ist",
        reportDate: "2026-12-02",
        regenerate: true,
      }),
    ForbiddenError
  );

  // Cross-workspace detail access rejected
  h.switchActor("usr_nyc_owner");
  await assert.rejects(
    () => h.service.getReportDetail("ws_ist", failedList[0]!.id),
    NotFoundError
  );
});
