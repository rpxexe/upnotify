import { cron, NonRetriableError } from "inngest";
import { inngest } from "@/inngest/client";
import { dailyReportGenerateEvent } from "@/inngest/events";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { captureException } from "@/lib/observability";
import { dailyReportRepository } from "@/repositories/daily-report.repository";
import { reportService } from "@/services/report.service";

export const scheduleDailyReportsFunction = inngest.createFunction(
  {
    id: "schedule-daily-eod-reports",
    name: "Schedule Daily EOD Reports",
    triggers: [cron("*/15 * * * *")],
    retries: 2,
    concurrency: {
      limit: 1,
    },
  },
  async ({ step }) => {
    const dispatchResult = await step.run(
      "evaluate-workspace-report-schedules",
      async () => {
        return reportService.runScheduledDispatch();
      }
    );

    return dispatchResult;
  }
);

export const generateDailyReportFunction = inngest.createFunction(
  {
    id: "generate-daily-eod-report",
    name: "Generate Daily EOD Report",
    triggers: [dailyReportGenerateEvent],
    retries: 3,
    concurrency: {
      limit: 1,
      key: "event.data.workspaceId",
      scope: "fn",
    },
    onFailure: async ({ event, error }) => {
      const originalEvent = event.data.event as
        | { data?: { workspaceId?: string; reportDate?: string } }
        | undefined;
      const workspaceId = originalEvent?.data?.workspaceId;
      const reportDate = originalEvent?.data?.reportDate;

      if (workspaceId && reportDate) {
        await dailyReportRepository
          .markFailed({
            workspaceId,
            reportDate,
            errorMessage: error.message,
          })
          .catch(() => {});
      }

      captureException(error, {
        workspaceId,
        action: "generate-daily-eod-report.onFailure",
      });
      logger.error("Daily EOD report generation exhausted retries", {
        workspaceId,
        reportDate,
        err: error,
      });
    },
  },
  async ({ event, step }) => {
    const result = await step.run("execute-eod-report-pipeline", async () => {
      try {
        return await reportService.generateDailyReport({
          workspaceId: event.data.workspaceId,
          reportDate: event.data.reportDate,
          regenerate: event.data.regenerate,
          triggerSource: event.data.triggerSource,
          generatedByUserId: event.data.generatedByUserId ?? null,
        });
      } catch (error) {
        if (error instanceof NotFoundError || error instanceof ValidationError) {
          throw new NonRetriableError(error.message, { cause: error });
        }
        throw error;
      }
    });

    return {
      reportId: result.report.id,
      reportDate: result.report.reportDate,
      status: result.report.status,
      skipped: result.skipped,
    };
  }
);
