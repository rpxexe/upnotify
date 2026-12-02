import type { AuthenticatedSession } from "@/lib/auth/session";
import { NotFoundError } from "@/lib/errors";
import type {
  ReportSection,
  ReportStatus,
  ReportTriggerSource,
  WorkspaceRole,
} from "@/lib/generated/prisma/enums";
import { logger } from "@/lib/logger";
import { withObservedOperation } from "@/lib/observability";
import {
  decryptSecret,
  encryptSecret,
  maskSecretTail,
} from "@/lib/security/crypto";
import type {
  GeneratedReportItemDraft,
  ReportGenerator,
  ReportSourceActivity,
} from "@/lib/reports/generator";
import {
  getLocalBusinessDate,
  getLocalBusinessDayUtcBounds,
  isWorkspaceReportDue,
} from "@/lib/reports/timezone";

export interface WorkspaceReportConfig {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  reportTime: string;
  reportEnabled: boolean;
  llmEnabled?: boolean;
  llmProvider?: string | null;
  llmModel?: string | null;
  encryptedLlmApiKey?: string | null;
  llmKeyLast4?: string | null;
}

export interface StoredDailyReportItem {
  id: string;
  reportId: string;
  workspaceId: string;
  section: ReportSection;
  sortOrder: number;
  title: string;
  description: string;
  repositoryFullName: string | null;
  sourceActivityIds: unknown;
  sourceCommitShas: unknown;
  sourceUrls: unknown;
  activityCount: number;
  commitCount: number;
  metadata: unknown;
}

export interface StoredDailyReport {
  id: string;
  workspaceId: string;
  reportDate: string;
  timezone: string;
  windowStart: Date;
  windowEnd: Date;
  status: ReportStatus;
  triggerSource: ReportTriggerSource;
  generatorKind: string;
  generationMetadata?: unknown;
  title: string;
  summary: string;
  markdownBody: string;
  activityCount: number;
  commitCount: number;
  manualEntryCount: number;
  generationCount: number;
  generatedByUserId: string | null;
  errorMessage: string | null;
  generatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  items?: StoredDailyReportItem[];
  generatedByUser?: {
    id: string;
    name: string;
    email: string;
  } | null;
}

export interface ReportServiceDeps {
  requireActiveSession: () => Promise<AuthenticatedSession>;
  requireWorkspaceAccess: (
    userId: string,
    workspaceId: string,
    minimumRole: WorkspaceRole
  ) => Promise<{ role: WorkspaceRole }>;
  workspaceRepo: {
    findById: (workspaceId: string) => Promise<WorkspaceReportConfig | null>;
    listReportEnabled: () => Promise<WorkspaceReportConfig[]>;
    updateReportSchedule?: (input: {
      workspaceId: string;
      timezone: string;
      reportTime: string;
      reportEnabled: boolean;
    }) => Promise<{
      id: string;
      timezone: string;
      reportTime: string;
      reportEnabled: boolean;
    }>;
    updateLlmSettings?: (input: {
      workspaceId: string;
      llmEnabled: boolean;
      llmProvider: string | null;
      llmModel: string | null;
      encryptedLlmApiKey?: string | null;
      llmKeyLast4?: string | null;
    }) => Promise<{
      id: string;
      llmEnabled: boolean;
      llmProvider: string | null;
      llmModel: string | null;
      encryptedLlmApiKey: string | null;
      llmKeyLast4: string | null;
    }>;
  };
  activityRepo: {
    listForReportWindow: (
      workspaceId: string,
      windowStart: Date,
      windowEnd: Date
    ) => Promise<ReportSourceActivity[]>;
  };
  reportRepo: {
    findByWorkspaceAndDate: (
      workspaceId: string,
      reportDate: string
    ) => Promise<StoredDailyReport | null>;
    findByIdForWorkspace: (
      workspaceId: string,
      reportId: string
    ) => Promise<StoredDailyReport | null>;
    listForWorkspace: (
      workspaceId: string,
      limit?: number
    ) => Promise<StoredDailyReport[]>;
    markGenerating: (input: {
      workspaceId: string;
      reportDate: string;
      timezone: string;
      windowStart: Date;
      windowEnd: Date;
      triggerSource: ReportTriggerSource;
      generatorKind: string;
      generatedByUserId: string | null;
    }) => Promise<{ id: string }>;
    saveGeneratedReport: (input: {
      reportId: string;
      workspaceId: string;
      generatorKind: string;
      generationMetadata?: Record<string, unknown>;
      title: string;
      summary: string;
      markdownBody: string;
      activityCount: number;
      commitCount: number;
      manualEntryCount: number;
      items: GeneratedReportItemDraft[];
    }) => Promise<StoredDailyReport>;
    markFailed: (input: {
      workspaceId: string;
      reportDate: string;
      errorMessage: string;
    }) => Promise<unknown>;
  };
  generator: ReportGenerator;
  sendEvent: (name: string, data: Record<string, unknown>) => Promise<unknown>;
  now?: () => Date;
}

export interface GenerateDailyReportOptions {
  workspaceId: string;
  reportDate?: string;
  regenerate?: boolean;
  triggerSource?: ReportTriggerSource;
  generatedByUserId?: string | null;
}

export function createReportService(deps: ReportServiceDeps) {
  const getNow = () => (deps.now ? deps.now() : new Date());

  async function generateDailyReport(options: GenerateDailyReportOptions): Promise<{
    created: boolean;
    skipped: boolean;
    duplicate: boolean;
    report: StoredDailyReport;
  }> {
    return withObservedOperation(
      "report.daily.generate",
      {
        workspaceId: options.workspaceId,
        action: "generateDailyReport",
      },
      async () => {
        const workspace = await deps.workspaceRepo.findById(
          options.workspaceId
        );
        if (!workspace) {
          throw new NotFoundError(
            `Workspace "${options.workspaceId}" was not found.`
          );
        }

        const now = getNow();
        const reportDate =
          options.reportDate ?? getLocalBusinessDate(now, workspace.timezone);
        const { startUtc, endUtc } = getLocalBusinessDayUtcBounds(
          reportDate,
          workspace.timezone
        );

        const existing = await deps.reportRepo.findByWorkspaceAndDate(
          workspace.id,
          reportDate
        );

        if (
          existing &&
          existing.status === "GENERATED" &&
          !options.regenerate
        ) {
          logger.info("Skipped duplicate EOD report generation", {
            workspaceId: workspace.id,
            reportDate,
            reportId: existing.id,
          });
          return {
            created: false,
            skipped: true,
            duplicate: true,
            report: existing,
          };
        }

        const triggerSource: ReportTriggerSource = existing
          ? options.regenerate
            ? "REGENERATED"
            : (options.triggerSource ?? "SCHEDULED")
          : (options.triggerSource ?? "SCHEDULED");

        const pending = await deps.reportRepo.markGenerating({
          workspaceId: workspace.id,
          reportDate,
          timezone: workspace.timezone,
          windowStart: startUtc,
          windowEnd: endUtc,
          triggerSource,
          generatorKind: deps.generator.kind,
          generatedByUserId: options.generatedByUserId ?? null,
        });

        try {
          const activities = await deps.activityRepo.listForReportWindow(
            workspace.id,
            startUtc,
            endUtc
          );

          let workspaceLlmApiKey: string | null = null;
          if (workspace.llmEnabled && workspace.encryptedLlmApiKey) {
            try {
              workspaceLlmApiKey = decryptSecret(workspace.encryptedLlmApiKey);
            } catch (decryptError) {
              logger.warn("Failed to decrypt workspace LLM API key", {
                workspaceId: workspace.id,
                err: decryptError,
              });
            }
          }

          const generated = await deps.generator.generate({
            workspaceId: workspace.id,
            workspaceName: workspace.name,
            reportDate,
            timezone: workspace.timezone,
            windowStart: startUtc,
            windowEnd: endUtc,
            activities,
            llmConfig: {
              enabled: Boolean(workspace.llmEnabled),
              provider: workspace.llmProvider ?? null,
              model: workspace.llmModel ?? null,
              apiKey: workspaceLlmApiKey,
            },
          });

          const saved = await deps.reportRepo.saveGeneratedReport({
            reportId: pending.id,
            workspaceId: workspace.id,
            generatorKind: generated.generatorKind,
            generationMetadata: generated.generationMetadata,
            title: generated.title,
            summary: generated.summary,
            markdownBody: generated.markdownBody,
            activityCount: generated.activityCount,
            commitCount: generated.commitCount,
            manualEntryCount: generated.manualEntryCount,
            items: generated.items,
          });

          logger.info("Generated daily EOD report", {
            workspaceId: workspace.id,
            reportId: saved.id,
            reportDate,
            timezone: workspace.timezone,
            activityCount: saved.activityCount,
            commitCount: saved.commitCount,
            triggerSource,
          });

          await deps
            .sendEvent("report/generated", {
              workspaceId: workspace.id,
              reportId: saved.id,
              reportDate,
              generationCount: saved.generationCount,
              triggerSource,
              occurredAt: getNow().toISOString(),
            })
            .catch((err) => {
              logger.warn("Failed to dispatch report/generated event", {
                workspaceId: workspace.id,
                reportId: saved.id,
                err,
              });
            });

          return {
            created: !existing,
            skipped: false,
            duplicate: false,
            report: saved,
          };
        } catch (error) {
          const message =
            error instanceof Error
              ? error.message
              : "Report generation failed";
          await deps.reportRepo.markFailed({
            workspaceId: workspace.id,
            reportDate,
            errorMessage: message,
          });
          throw error;
        }
      }
    );
  }

  return {
    generateDailyReport,

    async triggerManualReport(input: {
      workspaceId: string;
      reportDate?: string;
      regenerate: boolean;
    }) {
      const session = await deps.requireActiveSession();
      await deps.requireWorkspaceAccess(
        session.user.id,
        input.workspaceId,
        "MEMBER"
      );

      return generateDailyReport({
        workspaceId: input.workspaceId,
        reportDate: input.reportDate,
        regenerate: input.regenerate,
        triggerSource: input.regenerate ? "REGENERATED" : "MANUAL",
        generatedByUserId: session.user.id,
      });
    },

    async listReportsForWorkspace(
      workspaceId: string,
      limit = 30
    ): Promise<StoredDailyReport[]> {
      const session = await deps.requireActiveSession();
      await deps.requireWorkspaceAccess(session.user.id, workspaceId, "VIEWER");
      return deps.reportRepo.listForWorkspace(workspaceId, limit);
    },

    async getReportDetail(
      workspaceId: string,
      reportId: string
    ): Promise<StoredDailyReport> {
      const session = await deps.requireActiveSession();
      await deps.requireWorkspaceAccess(session.user.id, workspaceId, "VIEWER");

      const report = await deps.reportRepo.findByIdForWorkspace(
        workspaceId,
        reportId
      );
      if (!report) {
        throw new NotFoundError("Daily report not found in this workspace.");
      }

      return report;
    },

    async getWorkspaceSchedule(
      workspaceId: string
    ): Promise<WorkspaceReportConfig> {
      const session = await deps.requireActiveSession();
      await deps.requireWorkspaceAccess(session.user.id, workspaceId, "VIEWER");

      const workspace = await deps.workspaceRepo.findById(workspaceId);
      if (!workspace) {
        throw new NotFoundError("Workspace not found.");
      }
      return workspace;
    },

    async updateWorkspaceSchedule(input: {
      workspaceId: string;
      timezone: string;
      reportTime: string;
      reportEnabled: boolean;
    }) {
      const session = await deps.requireActiveSession();
      await deps.requireWorkspaceAccess(
        session.user.id,
        input.workspaceId,
        "ADMIN"
      );

      if (!deps.workspaceRepo.updateReportSchedule) {
        throw new Error("Report schedule updates are not configured.");
      }

      return deps.workspaceRepo.updateReportSchedule(input);
    },

    async getWorkspaceLlmSettings(workspaceId: string) {
      const session = await deps.requireActiveSession();
      await deps.requireWorkspaceAccess(session.user.id, workspaceId, "VIEWER");

      const workspace = await deps.workspaceRepo.findById(workspaceId);
      if (!workspace) {
        throw new NotFoundError("Workspace not found.");
      }

      return {
        llmEnabled: Boolean(workspace.llmEnabled),
        llmProvider: workspace.llmProvider ?? "openai",
        llmModel: workspace.llmModel ?? "",
        hasCustomApiKey: Boolean(workspace.encryptedLlmApiKey),
        llmKeyLast4: workspace.llmKeyLast4 ?? null,
      };
    },

    async updateWorkspaceLlmSettings(input: {
      workspaceId: string;
      llmEnabled: boolean;
      llmProvider: string;
      llmModel?: string;
      apiKey?: string;
      clearApiKey?: boolean;
    }) {
      const session = await deps.requireActiveSession();
      await deps.requireWorkspaceAccess(
        session.user.id,
        input.workspaceId,
        "ADMIN"
      );

      if (!deps.workspaceRepo.updateLlmSettings) {
        throw new Error("LLM settings updates are not configured.");
      }

      const keyUpdate = input.clearApiKey
        ? { encryptedLlmApiKey: null, llmKeyLast4: null }
        : input.apiKey
          ? {
              encryptedLlmApiKey: encryptSecret(input.apiKey),
              llmKeyLast4: maskSecretTail(input.apiKey),
            }
          : {};

      const updated = await deps.workspaceRepo.updateLlmSettings({
        workspaceId: input.workspaceId,
        llmEnabled: input.llmEnabled,
        llmProvider: input.llmProvider,
        llmModel: input.llmModel ?? null,
        ...keyUpdate,
      });

      return {
        llmEnabled: updated.llmEnabled,
        llmProvider: updated.llmProvider ?? "openai",
        llmModel: updated.llmModel ?? "",
        hasCustomApiKey: Boolean(updated.encryptedLlmApiKey),
        llmKeyLast4: updated.llmKeyLast4 ?? null,
      };
    },

    async runScheduledDispatch(referenceNow?: Date): Promise<{
      evaluatedWorkspaces: number;
      enqueuedWorkspaces: Array<{ workspaceId: string; reportDate: string }>;
      skippedWorkspaces: Array<{
        workspaceId: string;
        reason: "NOT_DUE" | "ALREADY_GENERATED" | "GENERATING";
        reportDate: string;
      }>;
    }> {
      const now = referenceNow ?? getNow();
      const workspaces = await deps.workspaceRepo.listReportEnabled();

      const enqueuedWorkspaces: Array<{
        workspaceId: string;
        reportDate: string;
      }> = [];
      const skippedWorkspaces: Array<{
        workspaceId: string;
        reason: "NOT_DUE" | "ALREADY_GENERATED" | "GENERATING";
        reportDate: string;
      }> = [];

      for (const workspace of workspaces) {
        const dueCheck = isWorkspaceReportDue(now, workspace);
        if (!dueCheck.due) {
          skippedWorkspaces.push({
            workspaceId: workspace.id,
            reason: "NOT_DUE",
            reportDate: dueCheck.localDate,
          });
          continue;
        }

        const existing = await deps.reportRepo.findByWorkspaceAndDate(
          workspace.id,
          dueCheck.localDate
        );
        if (existing?.status === "GENERATED") {
          skippedWorkspaces.push({
            workspaceId: workspace.id,
            reason: "ALREADY_GENERATED",
            reportDate: dueCheck.localDate,
          });
          continue;
        }
        if (existing?.status === "GENERATING") {
          skippedWorkspaces.push({
            workspaceId: workspace.id,
            reason: "GENERATING",
            reportDate: dueCheck.localDate,
          });
          continue;
        }

        await deps.sendEvent("report/daily.generate", {
          workspaceId: workspace.id,
          reportDate: dueCheck.localDate,
          regenerate: false,
          triggerSource: "SCHEDULED",
        });

        enqueuedWorkspaces.push({
          workspaceId: workspace.id,
          reportDate: dueCheck.localDate,
        });
      }

      logger.info("Evaluated scheduled EOD reports", {
        evaluatedCount: workspaces.length,
        enqueuedCount: enqueuedWorkspaces.length,
      });

      return {
        evaluatedWorkspaces: workspaces.length,
        enqueuedWorkspaces,
        skippedWorkspaces,
      };
    },
  };
}
