import type { AuthenticatedSession } from "@/lib/auth/session";
import { NotFoundError } from "@/lib/errors";
import type {
  ActivitySource,
  ReportDeliveryKind,
  ReportDeliveryStatus,
  ReportStatus,
  ReportTriggerSource,
  WorkspaceRole,
} from "@/lib/generated/prisma/enums";
import type { ReportSourceActivity } from "@/lib/reports/generator";
import {
  getLocalBusinessDate,
  getLocalBusinessDayUtcBounds,
} from "@/lib/reports/timezone";
import type { StoredDailyReport } from "@/services/report.core";
import type {
  PublicReportDeliveryDTO,
  PublicWhatsAppConnectionDTO,
  PublicWhatsAppDestinationDTO,
  ReportDeliveryRecord,
  WhatsAppConnectionRecord,
  WhatsAppDestinationRecord,
} from "@/services/whatsapp.core";
import {
  toPublicConnectionDTO,
  toPublicDeliveryDTO,
  toPublicDestinationDTO,
} from "@/services/whatsapp.core";

export interface ScheduleDisplayInfo {
  businessDate: string;
  localTimeLabel: string;
  timezone: string;
  reportTime: string;
  reportEnabled: boolean;
  cutoffReachedToday: boolean;
}

export function computeScheduleDisplay(input: {
  timezone: string;
  reportTime: string;
  reportEnabled: boolean;
  now?: Date;
}): ScheduleDisplayInfo {
  const now = input.now ?? new Date();
  const businessDate = getLocalBusinessDate(now, input.timezone);

  const timeParts = new Intl.DateTimeFormat("en-GB", {
    timeZone: input.timezone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const hour = Number(timeParts.find((p) => p.type === "hour")?.value ?? "0");
  const minute = Number(
    timeParts.find((p) => p.type === "minute")?.value ?? "0"
  );
  const currentMinutes = hour * 60 + minute;

  const [targetHourStr, targetMinStr] = input.reportTime.split(":");
  const targetMinutes =
    Number(targetHourStr || "18") * 60 + Number(targetMinStr || "0");

  return {
    businessDate,
    localTimeLabel: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
    timezone: input.timezone,
    reportTime: input.reportTime,
    reportEnabled: input.reportEnabled,
    cutoffReachedToday: currentMinutes >= targetMinutes,
  };
}

export interface PaginatedResult<T> {
  items: T[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export function paginateItems<T>(
  items: T[],
  page: number,
  pageSize: number
): PaginatedResult<T> {
  const safeSize = Math.max(1, Math.min(pageSize, 100));
  const totalCount = items.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / safeSize));
  const safePage = Math.max(1, Math.min(page, totalPages));
  const start = (safePage - 1) * safeSize;
  return {
    items: items.slice(start, start + safeSize),
    totalCount,
    page: safePage,
    pageSize: safeSize,
    totalPages,
  };
}

export function filterAndPaginateReports<
  T extends {
    status: ReportStatus;
    reportDate: string;
    title: string;
    summary: string;
  },
>(
  reports: T[],
  options: {
    search?: string;
    status?: ReportStatus | "ALL";
    page?: number;
    pageSize?: number;
  }
): PaginatedResult<T> {
  const query = options.search?.trim().toLowerCase() ?? "";
  const statusFilter = options.status ?? "ALL";

  const filtered = reports.filter((report) => {
    if (statusFilter !== "ALL" && report.status !== statusFilter) {
      return false;
    }
    if (query.length > 0) {
      const hay = `${report.reportDate} ${report.title} ${report.summary}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  return paginateItems(filtered, options.page ?? 1, options.pageSize ?? 10);
}

export function filterAndPaginateDeliveries(
  deliveries: ReportDeliveryRecord[],
  options: {
    status?: ReportDeliveryStatus | "ALL";
    kind?: ReportDeliveryKind | "ALL";
    page?: number;
    pageSize?: number;
  }
): PaginatedResult<PublicReportDeliveryDTO> {
  const statusFilter = options.status ?? "ALL";
  const kindFilter = options.kind ?? "ALL";

  const filtered = deliveries.filter((delivery) => {
    if (statusFilter !== "ALL" && delivery.status !== statusFilter) {
      return false;
    }
    if (kindFilter !== "ALL" && delivery.kind !== kindFilter) {
      return false;
    }
    return true;
  });

  const paged = paginateItems(
    filtered,
    options.page ?? 1,
    options.pageSize ?? 10
  );
  return {
    ...paged,
    items: paged.items.map(toPublicDeliveryDTO),
  };
}

export interface WorkspaceDashboardOverview {
  workspace: {
    id: string;
    name: string;
    slug: string;
    timezone: string;
    reportTime: string;
    reportEnabled: boolean;
  };
  schedule: ScheduleDisplayInfo;
  todayStats: {
    businessDate: string;
    totalActivities: number;
    githubActivities: number;
    manualEntries: number;
    commitCount: number;
  };
  todayActivities: Array<{
    id: string;
    source: ActivitySource;
    type: string;
    summaryTitle: string;
    summaryBody: string;
    repositoryFullName: string | null;
    branch: string | null;
    commitSha: string | null;
    occurredAt: string;
  }>;
  latestReport: {
    id: string;
    reportDate: string;
    status: ReportStatus;
    triggerSource: ReportTriggerSource;
    title: string;
    summary: string;
    activityCount: number;
    commitCount: number;
    manualEntryCount: number;
    generationCount: number;
    generatedAt: string | null;
  } | null;
  recentReports: Array<{
    id: string;
    reportDate: string;
    status: ReportStatus;
    title: string;
    activityCount: number;
    deliveryCount: number;
    lastDeliveryStatus: ReportDeliveryStatus | null;
  }>;
  githubStatus: {
    webhookSecretConfigured: boolean;
    connectedRepoCount: number;
    activeRepoCount: number;
    recentDeliveryCount: number;
    processedDeliveryCount: number;
    failedDeliveryCount: number;
    lastReceivedAt: string | null;
    repositories: Array<{
      id: string;
      fullName: string;
      defaultBranch: string;
      isActive: boolean;
    }>;
  };
  whatsappStatus: {
    configured: boolean;
    connection: PublicWhatsAppConnectionDTO | null;
    destinations: PublicWhatsAppDestinationDTO[];
    activeDestinationCount: number;
    recentDeliveries: PublicReportDeliveryDTO[];
    sentOrDeliveredCount: number;
    failedDeliveryCount: number;
  };
}

export interface DashboardServiceDeps {
  requireActiveSession: () => Promise<AuthenticatedSession>;
  requireWorkspaceAccess: (
    userId: string,
    workspaceId: string,
    minimumRole: WorkspaceRole
  ) => Promise<{ role: WorkspaceRole }>;
  workspaceRepo: {
    findById: (workspaceId: string) => Promise<{
      id: string;
      name: string;
      slug: string;
      timezone: string;
      reportTime: string;
      reportEnabled: boolean;
    } | null>;
  };
  activityRepo: {
    listForReportWindow: (
      workspaceId: string,
      windowStart: Date,
      windowEnd: Date
    ) => Promise<ReportSourceActivity[]>;
  };
  repositoryRepo: {
    listForWorkspace: (workspaceId: string) => Promise<
      Array<{
        id: string;
        fullName: string;
        defaultBranch: string;
        isActive: boolean;
      }>
    >;
  };
  webhookDeliveryRepo: {
    listForWorkspace: (
      workspaceId: string,
      limit?: number
    ) => Promise<
      Array<{
        id: string;
        status: string;
        receivedAt: Date;
      }>
    >;
  };
  reportRepo: {
    listForWorkspace: (
      workspaceId: string,
      limit?: number
    ) => Promise<StoredDailyReport[]>;
  };
  whatsappRepo: {
    findByWorkspaceId: (
      workspaceId: string
    ) => Promise<WhatsAppConnectionRecord | null>;
    listDestinations: (
      workspaceId: string
    ) => Promise<WhatsAppDestinationRecord[]>;
  };
  deliveryRepo: {
    listRecentForWorkspace: (
      workspaceId: string,
      limit?: number
    ) => Promise<ReportDeliveryRecord[]>;
  };
  githubWebhookConfigured: boolean;
  now?: () => Date;
}

export function createDashboardService(deps: DashboardServiceDeps) {
  const getNow = () => (deps.now ? deps.now() : new Date());

  return {
    async getWorkspaceOverview(
      workspaceId: string
    ): Promise<WorkspaceDashboardOverview> {
      const session = await deps.requireActiveSession();
      await deps.requireWorkspaceAccess(
        session.user.id,
        workspaceId,
        "VIEWER"
      );

      const workspace = await deps.workspaceRepo.findById(workspaceId);
      if (!workspace) {
        throw new NotFoundError("Workspace not found");
      }

      const now = getNow();
      const schedule = computeScheduleDisplay({
        timezone: workspace.timezone,
        reportTime: workspace.reportTime,
        reportEnabled: workspace.reportEnabled,
        now,
      });

      const { startUtc, endUtc } = getLocalBusinessDayUtcBounds(
        schedule.businessDate,
        workspace.timezone
      );

      const [
        todayWindowActivities,
        repositories,
        webhookDeliveries,
        reports,
        waConnection,
        waDestinations,
        waDeliveries,
      ] = await Promise.all([
        deps.activityRepo.listForReportWindow(workspaceId, startUtc, endUtc),
        deps.repositoryRepo.listForWorkspace(workspaceId),
        deps.webhookDeliveryRepo.listForWorkspace(workspaceId, 25),
        deps.reportRepo.listForWorkspace(workspaceId, 10),
        deps.whatsappRepo.findByWorkspaceId(workspaceId),
        deps.whatsappRepo.listDestinations(workspaceId),
        deps.deliveryRepo.listRecentForWorkspace(workspaceId, 25),
      ]);

      const githubActivities = todayWindowActivities.filter(
        (a) => a.source === "GITHUB"
      );
      const manualEntries = todayWindowActivities.filter(
        (a) => a.source === "MANUAL"
      );

      const deliveriesByReport = new Map<string, ReportDeliveryRecord[]>();
      for (const delivery of waDeliveries) {
        if (!delivery.reportId) continue;
        const list = deliveriesByReport.get(delivery.reportId) ?? [];
        list.push(delivery);
        deliveriesByReport.set(delivery.reportId, list);
      }

      const latest = reports[0] ?? null;

      return {
        workspace,
        schedule,
        todayStats: {
          businessDate: schedule.businessDate,
          totalActivities: todayWindowActivities.length,
          githubActivities: githubActivities.length,
          manualEntries: manualEntries.length,
          commitCount: githubActivities.length,
        },
        todayActivities: [...todayWindowActivities]
          .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
          .slice(0, 8)
          .map((item) => ({
            id: item.id,
            source: item.source,
            type: item.type,
            summaryTitle: item.summaryTitle,
            summaryBody: item.summaryBody,
            repositoryFullName: item.repositoryFullName,
            branch: item.branch,
            commitSha: item.commitSha,
            occurredAt: item.occurredAt.toISOString(),
          })),
        latestReport: latest
          ? {
              id: latest.id,
              reportDate: latest.reportDate,
              status: latest.status,
              triggerSource: latest.triggerSource,
              title: latest.title,
              summary: latest.summary,
              activityCount: latest.activityCount,
              commitCount: latest.commitCount,
              manualEntryCount: latest.manualEntryCount,
              generationCount: latest.generationCount,
              generatedAt: latest.generatedAt
                ? latest.generatedAt.toISOString()
                : null,
            }
          : null,
        recentReports: reports.slice(0, 5).map((r) => {
          const reps = deliveriesByReport.get(r.id) ?? [];
          return {
            id: r.id,
            reportDate: r.reportDate,
            status: r.status,
            title: r.title,
            activityCount: r.activityCount,
            deliveryCount: reps.length,
            lastDeliveryStatus: reps[0]?.status ?? null,
          };
        }),
        githubStatus: {
          webhookSecretConfigured: deps.githubWebhookConfigured,
          connectedRepoCount: repositories.length,
          activeRepoCount: repositories.filter((r) => r.isActive).length,
          recentDeliveryCount: webhookDeliveries.length,
          processedDeliveryCount: webhookDeliveries.filter(
            (d) => d.status === "PROCESSED"
          ).length,
          failedDeliveryCount: webhookDeliveries.filter(
            (d) => d.status === "FAILED"
          ).length,
          lastReceivedAt: webhookDeliveries[0]?.receivedAt
            ? webhookDeliveries[0].receivedAt.toISOString()
            : null,
          repositories: repositories.slice(0, 6).map((r) => ({
            id: r.id,
            fullName: r.fullName,
            defaultBranch: r.defaultBranch,
            isActive: r.isActive,
          })),
        },
        whatsappStatus: {
          configured: Boolean(waConnection),
          connection: waConnection ? toPublicConnectionDTO(waConnection) : null,
          destinations: waDestinations.map(toPublicDestinationDTO),
          activeDestinationCount: waDestinations.filter((d) => d.isActive)
            .length,
          recentDeliveries: waDeliveries.slice(0, 8).map(toPublicDeliveryDTO),
          sentOrDeliveredCount: waDeliveries.filter(
            (d) =>
              d.status === "SENT" ||
              d.status === "DELIVERED" ||
              d.status === "READ"
          ).length,
          failedDeliveryCount: waDeliveries.filter(
            (d) => d.status === "FAILED"
          ).length,
        },
      };
    },
  };
}
