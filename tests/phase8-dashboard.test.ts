import { createHmac } from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import { hasMinimumRole } from "@/lib/auth/permissions";
import { ForbiddenError } from "@/lib/errors";
import type {
  ActivitySource,
  ActivityType,
  ReportDeliveryStatus,
  ReportStatus,
  WebhookDeliveryStatus,
  WorkspaceRole,
} from "@/lib/generated/prisma/enums";
import {
  DeterministicReportGenerator,
  type ReportSourceActivity,
} from "@/lib/reports/generator";
import {
  createActivityService,
  type ActivityRecord,
} from "@/services/activity.core";
import {
  computeScheduleDisplay,
  createDashboardService,
  filterAndPaginateDeliveries,
  filterAndPaginateReports,
} from "@/services/dashboard.core";
import {
  createGitHubWebhookService,
  type StoredWebhookDelivery,
} from "@/services/github-webhook.core";
import {
  createReportService,
  type StoredDailyReport,
} from "@/services/report.core";
import {
  createWhatsAppService,
  type ReportDeliveryRecord,
  type WhatsAppConnectionRecord,
  type WhatsAppDestinationRecord,
} from "@/services/whatsapp.core";

test("computeScheduleDisplay evaluates local business date and cutoff status accurately", () => {
  const beforeCutoff = computeScheduleDisplay({
    timezone: "Asia/Kolkata",
    reportTime: "18:00",
    reportEnabled: true,
    now: new Date("2026-12-02T11:30:00.000Z"),
  });
  assert.equal(beforeCutoff.businessDate, "2026-12-02");
  assert.equal(beforeCutoff.localTimeLabel, "17:00");
  assert.equal(beforeCutoff.cutoffReachedToday, false);

  const afterCutoff = computeScheduleDisplay({
    timezone: "Asia/Kolkata",
    reportTime: "18:00",
    reportEnabled: true,
    now: new Date("2026-12-02T13:15:00.000Z"),
  });
  assert.equal(afterCutoff.businessDate, "2026-12-02");
  assert.equal(afterCutoff.localTimeLabel, "18:45");
  assert.equal(afterCutoff.cutoffReachedToday, true);
});

test("filterAndPaginateReports and filterAndPaginateDeliveries support search, status filters, and page bounds", () => {
  const reports = Array.from({ length: 15 }, (_, idx) => ({
    id: `rep_${idx + 1}`,
    reportDate: `2026-11-${String(idx + 10).padStart(2, "0")}`,
    status: (idx % 5 === 0 ? "FAILED" : "GENERATED") as ReportStatus,
    title: idx % 5 === 0 ? "Failed Report" : "Daily Development Update",
    summary: idx === 12 ? "Shipped WhatsApp pipeline" : "Routine sprint work",
  }));

  const page1 = filterAndPaginateReports(reports, { page: 1, pageSize: 10 });
  assert.equal(page1.totalCount, 15);
  assert.equal(page1.totalPages, 2);
  assert.equal(page1.items.length, 10);

  const failedOnly = filterAndPaginateReports(reports, {
    status: "FAILED",
    page: 1,
    pageSize: 10,
  });
  assert.equal(failedOnly.totalCount, 3);
  assert.ok(failedOnly.items.every((r) => r.status === "FAILED"));

  const searched = filterAndPaginateReports(reports, {
    search: "WhatsApp",
    page: 1,
    pageSize: 10,
  });
  assert.equal(searched.totalCount, 1);
  assert.equal(searched.items[0]?.id, "rep_13");

  const deliveries: ReportDeliveryRecord[] = [
    {
      id: "del_1",
      workspaceId: "ws_1",
      reportId: "rep_1",
      destinationId: "dest_1",
      channel: "WHATSAPP",
      kind: "DAILY_REPORT",
      status: "DELIVERED",
      idempotencyKey: "k1",
      recipientSnapshot: "+15551112222",
      destinationLabel: "Eng Lead",
      messagePreview: "hello",
      providerMessageId: "wamid.1",
      attempts: 1,
      lastAttemptAt: new Date(),
      sentAt: new Date(),
      deliveredAt: new Date(),
      readAt: null,
      failedAt: null,
      errorCode: null,
      errorMessage: null,
      providerResponse: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: "del_2",
      workspaceId: "ws_1",
      reportId: "rep_1",
      destinationId: "dest_1",
      channel: "WHATSAPP",
      kind: "TEST_MESSAGE",
      status: "FAILED",
      idempotencyKey: "k2",
      recipientSnapshot: "+15551112222",
      destinationLabel: "Eng Lead",
      messagePreview: "test",
      providerMessageId: null,
      attempts: 1,
      lastAttemptAt: new Date(),
      sentAt: null,
      deliveredAt: null,
      readAt: null,
      failedAt: new Date(),
      errorCode: "META_130429",
      errorMessage: "Rate limit",
      providerResponse: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  const failedDeliveries = filterAndPaginateDeliveries(deliveries, {
    status: "FAILED",
    page: 1,
    pageSize: 5,
  });
  assert.equal(failedDeliveries.totalCount, 1);
  assert.equal(failedDeliveries.items[0]?.id, "del_2");
});

test("end-to-end SaaS journey: GitHub push + manual scratchpad -> EOD report -> WhatsApp delivery -> webhook DELIVERED -> scoped dashboard overview", async () => {
  let seq = 1;
  const fixedNow = new Date("2026-12-02T13:15:00.000Z");
  const webhookSecret = "phase8_webhook_secret_123456";
  const metaSecret = "phase8_meta_secret_123456";

  const workspaces = [
    {
      id: "ws_alpha",
      name: "Alpha Engineering",
      slug: "alpha-eng",
      timezone: "Asia/Kolkata",
      reportTime: "18:00",
      reportEnabled: true,
    },
    {
      id: "ws_beta",
      name: "Beta Isolation Tenant",
      slug: "beta-tenant",
      timezone: "UTC",
      reportTime: "18:00",
      reportEnabled: true,
    },
  ];

  const memberships = new Map<string, WorkspaceRole>([["usr_1:ws_alpha", "OWNER"]]);

  const repositories = [
    {
      id: "repo_1",
      workspaceId: "ws_alpha",
      provider: "github",
      fullName: "alpha/core",
      externalRepoId: "9001",
      defaultBranch: "main",
      isActive: true,
    },
  ];

  const webhookDeliveries: Array<
    StoredWebhookDelivery & { receivedAt: Date }
  > = [];

  const activities: ActivityRecord[] = [];
  const reports: StoredDailyReport[] = [];
  const waConnections = new Map<string, WhatsAppConnectionRecord>();
  const waDestinations: WhatsAppDestinationRecord[] = [];
  const waDeliveries: ReportDeliveryRecord[] = [];
  const events: Array<{ name: string; data: Record<string, unknown> }> = [];

  const sessionObj = {
    sessionId: "sess_alpha",
    tokenHash: "th_1",
    expiresAt: new Date(Date.now() + 60_000),
    lastRotatedAt: fixedNow,
    lastSeenAt: fixedNow,
    activeWorkspaceId: "ws_alpha",
    user: {
      id: "usr_1",
      email: "lead@alpha.dev",
      name: "Alpha Lead",
      avatarUrl: null,
      emailVerifiedAt: fixedNow,
      createdAt: fixedNow,
    },
  };

  const requireActiveSession = async () => sessionObj;
  const requireWorkspaceAccess = async (
    userId: string,
    workspaceId: string,
    minRole: WorkspaceRole
  ) => {
    const role = memberships.get(`${userId}:${workspaceId}`);
    if (!role || !hasMinimumRole(role, minRole)) {
      throw new ForbiddenError("No workspace access");
    }
    return { role };
  };

  // 1. GitHub webhook ingestion (async push processing)
  const webhookService = createGitHubWebhookService({
    getWebhookSecret: () => webhookSecret,
    deliveryRepo: {
      findByDeliveryId: async (deliveryId) =>
        webhookDeliveries.find((d) => d.deliveryId === deliveryId) ?? null,
      createIdempotent: async (input) => {
        const created: StoredWebhookDelivery & { receivedAt: Date } = {
          id: `whd_${seq++}`,
          deliveryId: input.deliveryId,
          eventName: input.eventName,
          status: input.status,
          workspaceId: input.workspaceId ?? null,
          repositoryId: input.repositoryId ?? null,
          repositoryFullName: input.repositoryFullName ?? null,
          headers: input.headers,
          payload: input.payload,
          attempts: 0,
          receivedAt: fixedNow,
        };
        webhookDeliveries.push(created);
        return { created: true, delivery: created };
      },
      markProcessing: async (deliveryId) => {
        const d = webhookDeliveries.find((x) => x.deliveryId === deliveryId);
        if (d) d.status = "PROCESSING" as WebhookDeliveryStatus;
      },
      markProcessed: async (deliveryId) => {
        const d = webhookDeliveries.find((x) => x.deliveryId === deliveryId);
        if (d) d.status = "PROCESSED" as WebhookDeliveryStatus;
      },
      markIgnored: async (deliveryId) => {
        const d = webhookDeliveries.find((x) => x.deliveryId === deliveryId);
        if (d) d.status = "IGNORED" as WebhookDeliveryStatus;
      },
      markFailed: async (deliveryId) => {
        const d = webhookDeliveries.find((x) => x.deliveryId === deliveryId);
        if (d) d.status = "FAILED" as WebhookDeliveryStatus;
      },
    },
    repoConnectionRepo: {
      findActiveMapping: async (input) =>
        repositories.find(
          (r) =>
            r.isActive &&
            (r.externalRepoId === input.externalRepoId ||
              r.fullName === input.fullName.toLowerCase())
        ) ?? null,
      findByIdForWorkspace: async (wsId, repoId) =>
        repositories.find((r) => r.workspaceId === wsId && r.id === repoId) ??
        null,
    },
    activityRepo: {
      upsertGitHubPush: async (input) => {
        const created: ActivityRecord = {
          id: `act_${seq++}`,
          workspaceId: input.workspaceId,
          repositoryId: input.repositoryId,
          webhookDeliveryId: input.webhookDeliveryId,
          createdByUserId: null,
          source: "GITHUB" as ActivitySource,
          type: "GITHUB_PUSH" as ActivityType,
          externalEventId: input.externalEventId,
          repositoryFullName: input.repositoryFullName,
          ref: input.ref,
          branch: input.branch,
          commitSha: input.commitSha,
          authorName: input.authorName,
          authorEmail: input.authorEmail,
          authorUsername: input.authorUsername,
          commitMessage: input.commitMessage,
          commitUrl: input.commitUrl,
          commitTimestamp: input.commitTimestamp,
          occurredAt: input.occurredAt,
          workDate: input.workDate,
          changedFiles: input.changedFiles,
          changedFileCount: input.changedFileCount,
          additions: input.additions,
          deletions: input.deletions,
          sourceData: input.sourceData,
          summaryTitle: input.summaryTitle,
          summaryBody: input.summaryBody,
          dedupeGroupKey: input.dedupeGroupKey,
          isAutoGeneratedSummary: true,
          editedAt: null,
          archivedAt: null,
          metadata: input.metadata,
          createdAt: fixedNow,
          updatedAt: fixedNow,
        };
        activities.push(created);
        return { id: created.id };
      },
    },
    sendEvent: async (name, data) => {
      events.push({ name, data });
    },
  });

  const pushPayload = JSON.stringify({
    ref: "refs/heads/main",
    repository: {
      id: 9001,
      name: "core",
      full_name: "alpha/core",
      default_branch: "main",
    },
    sender: { login: "alphalead" },
    commits: [
      {
        id: "1111222233334444",
        message: "feat: build dashboard analytics endpoints",
        timestamp: "2026-12-02T10:00:00Z",
        url: "https://github.com/alpha/core/commit/1111222233334444",
        author: { name: "Alpha Lead", email: "lead@alpha.dev" },
        added: ["services/dashboard.core.ts"],
        modified: ["app/(dashboard)/page.tsx"],
        removed: [],
      },
    ],
  });
  const ghSig = `sha256=${createHmac("sha256", webhookSecret).update(pushPayload).digest("hex")}`;
  const ingested = await webhookService.ingestWebhook(
    pushPayload,
    new Headers({
      "x-github-event": "push",
      "x-github-delivery": "deliv_phase8_1",
      "x-hub-signature-256": ghSig,
    })
  );
  assert.equal(ingested.accepted, true);
  await webhookService.processPushDelivery("deliv_phase8_1");

  // 2. Manual scratchpad entry creation
  const activityService = createActivityService({
    requireActiveSession,
    requireWorkspaceAccess,
    repoConnectionRepo: {
      findByIdForWorkspace: async (wsId, repoId) =>
        repositories.find((r) => r.workspaceId === wsId && r.id === repoId) ??
        null,
    },
    activityRepo: {
      createManual: async (input) => {
        const created: ActivityRecord = {
          id: `act_${seq++}`,
          workspaceId: input.workspaceId,
          repositoryId: input.repositoryId,
          webhookDeliveryId: null,
          createdByUserId: input.createdByUserId,
          source: "MANUAL",
          type: input.type,
          externalEventId: null,
          repositoryFullName: input.repositoryFullName,
          ref: null,
          branch: null,
          commitSha: null,
          authorName: input.authorName,
          authorEmail: null,
          authorUsername: null,
          commitMessage: null,
          commitUrl: null,
          commitTimestamp: null,
          occurredAt: input.occurredAt,
          workDate: input.workDate,
          changedFiles: null,
          changedFileCount: 0,
          additions: null,
          deletions: null,
          sourceData: input.sourceData,
          summaryTitle: input.summaryTitle,
          summaryBody: input.summaryBody,
          dedupeGroupKey: null,
          isAutoGeneratedSummary: false,
          editedAt: null,
          archivedAt: null,
          metadata: input.metadata ?? null,
          createdAt: fixedNow,
          updatedAt: fixedNow,
        };
        activities.push(created);
        return created;
      },
      findByIdForWorkspace: async (wsId, id) =>
        activities.find((a) => a.workspaceId === wsId && a.id === id) ?? null,
      listForWorkspace: async (wsId) =>
        activities.filter((a) => a.workspaceId === wsId),
      updateForWorkspace: async () => activities[0]!,
      setArchivedForWorkspace: async () => activities[0]!,
      deleteById: async () => {},
    },
  });

  await activityService.createManualActivity({
    workspaceId: "ws_alpha",
    type: "DEPLOYMENT",
    summaryTitle: "Deployed Phase 8 preview to Vercel staging",
    summaryBody: "Verified Overview, Scratchpad, Integrations, Reports, and Settings.",
    occurredAt: "2026-12-02T12:30:00.000Z",
  });

  // 3. Generate EOD report
  const reportService = createReportService({
    requireActiveSession,
    requireWorkspaceAccess,
    workspaceRepo: {
      findById: async (id) => workspaces.find((w) => w.id === id) ?? null,
      listReportEnabled: async () => workspaces.filter((w) => w.reportEnabled),
    },
    activityRepo: {
      listForReportWindow: async (wsId, start, end): Promise<ReportSourceActivity[]> =>
        activities.filter(
          (a) =>
            a.workspaceId === wsId &&
            !a.archivedAt &&
            a.occurredAt >= start &&
            a.occurredAt <= end
        ),
    },
    reportRepo: {
      findByWorkspaceAndDate: async (wsId, reportDate) =>
        reports.find(
          (r) => r.workspaceId === wsId && r.reportDate === reportDate
        ) ?? null,
      findByIdForWorkspace: async (wsId, repId) =>
        reports.find((r) => r.workspaceId === wsId && r.id === repId) ?? null,
      listForWorkspace: async (wsId) =>
        reports.filter((r) => r.workspaceId === wsId),
      markGenerating: async (input) => {
        const rep: StoredDailyReport = {
          id: `rep_${seq++}`,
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
          createdAt: fixedNow,
          updatedAt: fixedNow,
          items: [],
        };
        reports.push(rep);
        return { id: rep.id };
      },
      saveGeneratedReport: async (input) => {
        const rep = reports.find((r) => r.id === input.reportId)!;
        rep.status = "GENERATED";
        rep.title = input.title;
        rep.summary = input.summary;
        rep.markdownBody = input.markdownBody;
        rep.activityCount = input.activityCount;
        rep.commitCount = input.commitCount;
        rep.manualEntryCount = input.manualEntryCount;
        rep.generatedAt = fixedNow;
        rep.items = input.items.map((item, idx) => ({
          id: `ritem_${seq++}`,
          reportId: rep.id,
          workspaceId: rep.workspaceId,
          section: item.section,
          sortOrder: idx,
          title: item.title,
          description: item.description,
          repositoryFullName: item.repositoryFullName,
          sourceActivityIds: item.sourceActivityIds,
          sourceCommitShas: item.sourceCommitShas,
          sourceUrls: item.sourceUrls,
          activityCount: item.activityCount,
          commitCount: item.commitCount,
          metadata: null,
        }));
        return rep;
      },
      markFailed: async () => null,
    },
    generator: new DeterministicReportGenerator(),
    sendEvent: async (name, data) => {
      events.push({ name, data });
    },
    now: () => fixedNow,
  });

  const generated = await reportService.triggerManualReport({
    workspaceId: "ws_alpha",
    reportDate: "2026-12-02",
    regenerate: false,
  });
  assert.equal(generated.report.activityCount, 2);
  assert.equal(generated.report.commitCount, 1);
  assert.equal(generated.report.manualEntryCount, 1);

  // 4. WhatsApp config + auto delivery + webhook DELIVERED
  const whatsappService = createWhatsAppService({
    requireActiveSession,
    requireWorkspaceAccess,
    workspaceRepo: {
      findById: async (id) => workspaces.find((w) => w.id === id) ?? null,
    },
    connectionRepo: {
      findByWorkspaceId: async (wsId) => waConnections.get(wsId) ?? null,
      upsertConnection: async (input) => {
        const record: WhatsAppConnectionRecord = {
          id: "wac_1",
          workspaceId: input.workspaceId,
          provider: "meta_cloud",
          businessAccountId: input.businessAccountId,
          phoneNumberId: input.phoneNumberId,
          displayPhoneNumber: input.displayPhoneNumber,
          encryptedAccessToken: input.encryptedAccessToken,
          tokenLast4: input.tokenLast4,
          webhookVerifyTokenHash: input.webhookVerifyTokenHash,
          isEnabled: input.isEnabled,
          autoDeliveryEnabled: input.autoDeliveryEnabled,
          lastVerifiedAt: null,
          lastError: null,
          createdAt: fixedNow,
          updatedAt: fixedNow,
        };
        waConnections.set(input.workspaceId, record);
        return record;
      },
      updateAutoDeliverySettings: async (wsId, input) => {
        const conn = waConnections.get(wsId)!;
        conn.autoDeliveryEnabled = input.autoDeliveryEnabled;
        return conn;
      },
      markVerified: async (wsId, at) => {
        const conn = waConnections.get(wsId)!;
        conn.lastVerifiedAt = at;
      },
      markError: async () => {},
      hasMatchingVerifyTokenHash: async () => false,
      listDestinations: async (wsId) =>
        waDestinations.filter((d) => d.workspaceId === wsId),
      listActiveDestinations: async (wsId) =>
        waDestinations.filter((d) => d.workspaceId === wsId && d.isActive),
      findDestinationById: async (wsId, destId) =>
        waDestinations.find((d) => d.workspaceId === wsId && d.id === destId) ??
        null,
      createDestination: async (input) => {
        const d: WhatsAppDestinationRecord = {
          id: `wad_${seq++}`,
          workspaceId: input.workspaceId,
          label: input.label,
          destinationType: input.destinationType,
          recipientValue: input.recipientValue,
          capabilityNotes: input.capabilityNotes,
          isActive: input.isActive,
          createdAt: fixedNow,
          updatedAt: fixedNow,
        };
        waDestinations.push(d);
        return d;
      },
      updateDestinationStatus: async () => {
        throw new Error("Unused");
      },
      deleteDestination: async () => {},
    },
    reportRepo: {
      findByIdForWorkspace: async (wsId, repId) =>
        reports.find((r) => r.workspaceId === wsId && r.id === repId) ?? null,
    },
    deliveryRepo: {
      findById: async (id) => waDeliveries.find((d) => d.id === id) ?? null,
      findByIdempotencyKey: async (wsId, key) =>
        waDeliveries.find(
          (d) => d.workspaceId === wsId && d.idempotencyKey === key
        ) ?? null,
      createOrGetIdempotent: async (input) => {
        const existing = waDeliveries.find(
          (d) =>
            d.workspaceId === input.workspaceId &&
            d.idempotencyKey === input.idempotencyKey
        );
        if (existing) return { delivery: existing, created: false };
        const rec: ReportDeliveryRecord = {
          id: `del_${seq++}`,
          workspaceId: input.workspaceId,
          reportId: input.reportId,
          destinationId: input.destinationId,
          channel: "WHATSAPP",
          kind: input.kind,
          status: "QUEUED",
          idempotencyKey: input.idempotencyKey,
          recipientSnapshot: input.recipientSnapshot,
          destinationLabel: input.destinationLabel,
          messagePreview: input.messagePreview,
          providerMessageId: null,
          attempts: 0,
          lastAttemptAt: null,
          sentAt: null,
          deliveredAt: null,
          readAt: null,
          failedAt: null,
          errorCode: null,
          errorMessage: null,
          providerResponse: null,
          createdAt: fixedNow,
          updatedAt: fixedNow,
        };
        waDeliveries.push(rec);
        return { delivery: rec, created: true };
      },
      markSending: async (id) => {
        const d = waDeliveries.find((x) => x.id === id)!;
        d.status = "SENDING";
        d.attempts += 1;
        return d;
      },
      markSent: async (id, input) => {
        const d = waDeliveries.find((x) => x.id === id)!;
        d.status = "SENT";
        d.providerMessageId = input.providerMessageId;
        d.sentAt = input.sentAt;
        return d;
      },
      markSkipped: async (id) => waDeliveries.find((x) => x.id === id)!,
      markFailed: async (id) => waDeliveries.find((x) => x.id === id)!,
      applyWebhookStatus: async (input) => {
        const d = waDeliveries.find(
          (x) => x.providerMessageId === input.providerMessageId
        );
        if (!d) return null;
        d.status = input.status as ReportDeliveryStatus;
        if (input.status === "DELIVERED") d.deliveredAt = input.timestamp;
        return d;
      },
      listRecentForWorkspace: async (wsId) =>
        waDeliveries.filter((d) => d.workspaceId === wsId),
      listForReport: async (wsId, repId) =>
        waDeliveries.filter(
          (d) => d.workspaceId === wsId && d.reportId === repId
        ),
    },
    provider: {
      id: "mock",
      sendTextMessage: async () => ({
        providerMessageId: "wamid.e2e.1",
        status: "SENT",
        rawResponse: { ok: true },
      }),
    },
    sendEvent: async (name, data) => {
      events.push({ name, data });
    },
    metaAppSecret: metaSecret,
  });

  await whatsappService.upsertConnection({
    workspaceId: "ws_alpha",
    phoneNumberId: "100200300",
    accessToken: "EAAG_phase8_token_xyz1",
    isEnabled: true,
    autoDeliveryEnabled: true,
  });
  await whatsappService.createDestination({
    workspaceId: "ws_alpha",
    label: "Team Lead",
    destinationType: "PHONE_NUMBER",
    recipientValue: "+919876543210",
    isActive: true,
  });

  const enqueued = await whatsappService.enqueueAutoDeliveryForReport({
    workspaceId: "ws_alpha",
    reportId: generated.report.id,
  });
  await whatsappService.deliverMessageById(enqueued.deliveryIds[0]);

  const statusBody = JSON.stringify({
    entry: [
      {
        changes: [
          {
            value: {
              statuses: [
                {
                  id: "wamid.e2e.1",
                  status: "delivered",
                  timestamp: "1764681300",
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const waSig = `sha256=${createHmac("sha256", metaSecret).update(statusBody).digest("hex")}`;
  await whatsappService.processStatusWebhook(statusBody, waSig);

  // 5. Dashboard overview reflects all metrics & blocks cross-tenant access
  const dashboardService = createDashboardService({
    requireActiveSession,
    requireWorkspaceAccess,
    workspaceRepo: {
      findById: async (id) => workspaces.find((w) => w.id === id) ?? null,
    },
    activityRepo: {
      listForReportWindow: async (wsId, start, end): Promise<ReportSourceActivity[]> =>
        activities.filter(
          (a) =>
            a.workspaceId === wsId &&
            !a.archivedAt &&
            a.occurredAt >= start &&
            a.occurredAt <= end
        ),
    },
    repositoryRepo: {
      listForWorkspace: async (wsId) =>
        repositories.filter((r) => r.workspaceId === wsId),
    },
    webhookDeliveryRepo: {
      listForWorkspace: async (wsId) =>
        webhookDeliveries.filter((d) => d.workspaceId === wsId),
    },
    reportRepo: {
      listForWorkspace: async (wsId) =>
        reports.filter((r) => r.workspaceId === wsId),
    },
    whatsappRepo: {
      findByWorkspaceId: async (wsId) => waConnections.get(wsId) ?? null,
      listDestinations: async (wsId) =>
        waDestinations.filter((d) => d.workspaceId === wsId),
    },
    deliveryRepo: {
      listRecentForWorkspace: async (wsId) =>
        waDeliveries.filter((d) => d.workspaceId === wsId),
    },
    githubWebhookConfigured: true,
    now: () => fixedNow,
  });

  const overview = await dashboardService.getWorkspaceOverview("ws_alpha");
  assert.equal(overview.todayStats.totalActivities, 2);
  assert.equal(overview.todayStats.githubActivities, 1);
  assert.equal(overview.todayStats.manualEntries, 1);
  assert.equal(overview.githubStatus.activeRepoCount, 1);
  assert.equal(overview.githubStatus.processedDeliveryCount, 1);
  assert.equal(overview.latestReport?.status, "GENERATED");
  assert.equal(overview.recentReports[0]?.lastDeliveryStatus, "DELIVERED");
  assert.equal(overview.whatsappStatus.sentOrDeliveredCount, 1);

  await assert.rejects(
    () => dashboardService.getWorkspaceOverview("ws_beta"),
    ForbiddenError
  );
});
