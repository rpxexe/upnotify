import "server-only";

import { inngest } from "@/inngest/client";
import { requireSession } from "@/lib/auth/session";
import { defaultLlmReportGenerator } from "@/lib/reports/llm-generator";
import { activityRepository } from "@/repositories/activity.repository";
import { dailyReportRepository } from "@/repositories/daily-report.repository";
import { workspaceRepository } from "@/repositories/workspace.repository";
import { createReportService } from "@/services/report.core";
import { workspaceService } from "@/services/workspace.service";

export type {
  StoredDailyReport,
  StoredDailyReportItem,
} from "@/services/report.core";

export const reportService = createReportService({
  requireActiveSession: requireSession,
  requireWorkspaceAccess: workspaceService.requireWorkspaceAccess,
  workspaceRepo: workspaceRepository,
  activityRepo: activityRepository,
  reportRepo: dailyReportRepository,
  generator: defaultLlmReportGenerator,
  sendEvent: (name, data) => inngest.send({ name, data } as never),
});
