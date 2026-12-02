"use server";

import { revalidatePath } from "next/cache";
import {
  actionFailureFromError,
  actionSuccess,
  type ActionResult,
} from "@/actions/types";
import {
  generateReportSchema,
  updateWorkspaceLlmSettingsSchema,
  updateWorkspaceReportScheduleSchema,
} from "@/schemas/report.schema";
import { reportService } from "@/services/report.service";

export async function generateDailyReportAction(
  input: unknown
): Promise<
  ActionResult<{
    reportId: string;
    reportDate: string;
    skipped: boolean;
    duplicate: boolean;
  }>
> {
  try {
    const parsed = generateReportSchema.parse(input);
    const result = await reportService.triggerManualReport(parsed);
    revalidatePath("/reports");
    revalidatePath(`/reports/${result.report.id}`);
    return actionSuccess({
      reportId: result.report.id,
      reportDate: result.report.reportDate,
      skipped: result.skipped,
      duplicate: result.duplicate,
    });
  } catch (error) {
    return actionFailureFromError(error, {
      action: "generateDailyReportAction",
    });
  }
}

export async function updateWorkspaceReportScheduleAction(
  input: unknown
): Promise<
  ActionResult<{
    timezone: string;
    reportTime: string;
    reportEnabled: boolean;
  }>
> {
  try {
    const parsed = updateWorkspaceReportScheduleSchema.parse(input);
    const updated = await reportService.updateWorkspaceSchedule(parsed);
    revalidatePath("/settings");
    revalidatePath("/reports");
    return actionSuccess({
      timezone: updated.timezone,
      reportTime: updated.reportTime,
      reportEnabled: updated.reportEnabled,
    });
  } catch (error) {
    return actionFailureFromError(error, {
      action: "updateWorkspaceReportScheduleAction",
    });
  }
}

export async function updateWorkspaceLlmSettingsAction(
  input: unknown
): Promise<
  ActionResult<{
    llmEnabled: boolean;
    llmProvider: string;
    llmModel: string;
    hasCustomApiKey: boolean;
    llmKeyLast4: string | null;
  }>
> {
  try {
    const parsed = updateWorkspaceLlmSettingsSchema.parse(input);
    const updated = await reportService.updateWorkspaceLlmSettings(parsed);
    revalidatePath("/settings");
    revalidatePath("/reports");
    return actionSuccess(updated);
  } catch (error) {
    return actionFailureFromError(error, {
      action: "updateWorkspaceLlmSettingsAction",
    });
  }
}
