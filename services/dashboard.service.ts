import "server-only";

import { requireSession } from "@/lib/auth/session";
import { getServerEnv } from "@/lib/env";
import { activityRepository } from "@/repositories/activity.repository";
import { dailyReportRepository } from "@/repositories/daily-report.repository";
import { reportDeliveryRepository } from "@/repositories/report-delivery.repository";
import { repositoryConnectionRepository } from "@/repositories/repository-connection.repository";
import { webhookDeliveryRepository } from "@/repositories/webhook-delivery.repository";
import { whatsappConnectionRepository } from "@/repositories/whatsapp-connection.repository";
import { workspaceRepository } from "@/repositories/workspace.repository";
import { createDashboardService } from "@/services/dashboard.core";
import { workspaceService } from "@/services/workspace.service";

export type {
  PaginatedResult,
  ScheduleDisplayInfo,
  WorkspaceDashboardOverview,
} from "@/services/dashboard.core";
export {
  computeScheduleDisplay,
  filterAndPaginateDeliveries,
  filterAndPaginateReports,
  paginateItems,
} from "@/services/dashboard.core";

export const dashboardService = createDashboardService({
  requireActiveSession: requireSession,
  requireWorkspaceAccess: workspaceService.requireWorkspaceAccess,
  workspaceRepo: workspaceRepository,
  activityRepo: activityRepository,
  repositoryRepo: repositoryConnectionRepository,
  webhookDeliveryRepo: webhookDeliveryRepository,
  reportRepo: dailyReportRepository,
  whatsappRepo: whatsappConnectionRepository,
  deliveryRepo: reportDeliveryRepository,
  githubWebhookConfigured: Boolean(getServerEnv().GITHUB_WEBHOOK_SECRET),
});
