import "server-only";

import { getDb } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import type {
  ReportStatus,
  ReportTriggerSource,
} from "@/lib/generated/prisma/enums";
import type { GeneratedReportItemDraft } from "@/lib/reports/generator";

export const dailyReportRepository = {
  async findByWorkspaceAndDate(workspaceId: string, reportDate: string) {
    const db = getDb();
    return db.dailyReport.findUnique({
      where: {
        workspaceId_reportDate: {
          workspaceId,
          reportDate,
        },
      },
      include: {
        items: {
          orderBy: { sortOrder: "asc" },
        },
      },
    });
  },

  async findByIdForWorkspace(workspaceId: string, reportId: string) {
    const db = getDb();
    return db.dailyReport.findFirst({
      where: {
        id: reportId,
        workspaceId,
      },
      include: {
        items: {
          orderBy: { sortOrder: "asc" },
        },
        generatedByUser: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });
  },

  async listForWorkspace(workspaceId: string, limit = 30) {
    const db = getDb();
    return db.dailyReport.findMany({
      where: { workspaceId },
      orderBy: [{ reportDate: "desc" }, { createdAt: "desc" }],
      take: limit,
    });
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
    const db = getDb();
    const existing = await db.dailyReport.findUnique({
      where: {
        workspaceId_reportDate: {
          workspaceId: input.workspaceId,
          reportDate: input.reportDate,
        },
      },
      select: { id: true },
    });

    if (existing) {
      return db.dailyReport.update({
        where: { id: existing.id },
        data: {
          timezone: input.timezone,
          windowStart: input.windowStart,
          windowEnd: input.windowEnd,
          status: "GENERATING" as ReportStatus,
          triggerSource: input.triggerSource,
          generatorKind: input.generatorKind,
          generatedByUserId: input.generatedByUserId,
          generationCount: { increment: 1 },
          errorMessage: null,
        },
      });
    }

    return db.dailyReport.create({
      data: {
        workspaceId: input.workspaceId,
        reportDate: input.reportDate,
        timezone: input.timezone,
        windowStart: input.windowStart,
        windowEnd: input.windowEnd,
        status: "GENERATING" as ReportStatus,
        triggerSource: input.triggerSource,
        generatorKind: input.generatorKind,
        title: `Daily Development Update (${input.reportDate})`,
        summary: "Generating daily report...",
        markdownBody: "",
        generatedByUserId: input.generatedByUserId,
        generationCount: 1,
      },
    });
  },

  async saveGeneratedReport(input: {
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
  }) {
    const db = getDb();
    return db.$transaction(async (tx) => {
      await tx.dailyReportItem.deleteMany({
        where: { reportId: input.reportId },
      });

      if (input.items.length > 0) {
        await tx.dailyReportItem.createMany({
          data: input.items.map((item) => ({
            reportId: input.reportId,
            workspaceId: input.workspaceId,
            section: item.section,
            sortOrder: item.sortOrder,
            title: item.title,
            description: item.description,
            repositoryFullName: item.repositoryFullName,
            sourceActivityIds: item.sourceActivityIds as Prisma.InputJsonValue,
            sourceCommitShas: item.sourceCommitShas as Prisma.InputJsonValue,
            sourceUrls: item.sourceUrls as Prisma.InputJsonValue,
            activityCount: item.activityCount,
            commitCount: item.commitCount,
            metadata: item.metadata as Prisma.InputJsonValue,
          })),
        });
      }

      return tx.dailyReport.update({
        where: { id: input.reportId },
        data: {
          status: "GENERATED",
          generatorKind: input.generatorKind,
          ...(input.generationMetadata
            ? {
                generationMetadata:
                  input.generationMetadata as Prisma.InputJsonValue,
              }
            : {}),
          title: input.title,
          summary: input.summary,
          markdownBody: input.markdownBody,
          activityCount: input.activityCount,
          commitCount: input.commitCount,
          manualEntryCount: input.manualEntryCount,
          generatedAt: new Date(),
          errorMessage: null,
        },
        include: {
          items: {
            orderBy: { sortOrder: "asc" },
          },
        },
      });
    });
  },

  async markFailed(input: {
    workspaceId: string;
    reportDate: string;
    errorMessage: string;
  }) {
    const db = getDb();
    return db.dailyReport.updateMany({
      where: {
        workspaceId: input.workspaceId,
        reportDate: input.reportDate,
      },
      data: {
        status: "FAILED",
        errorMessage: input.errorMessage.slice(0, 1000),
      },
    });
  },
};
