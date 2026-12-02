import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ReportDetailPanel } from "@/components/dashboard/reports-panel";
import { Skeleton } from "@/components/ui/skeleton";
import { hasMinimumRole } from "@/lib/auth/permissions";
import { requirePageAuth } from "@/lib/auth/session";
import { NotFoundError } from "@/lib/errors";
import { authService } from "@/services/auth.service";
import { reportService } from "@/services/report.service";
import { whatsappService } from "@/services/whatsapp.service";

async function ReportDetailContent({
  params,
}: {
  params: Promise<{ reportId: string }>;
}) {
  await connection();
  const [{ reportId }, , auth] = await Promise.all([
    params,
    requirePageAuth("/sign-in?next=/reports"),
    authService.getAuthContext(),
  ]);

  if (!auth?.activeWorkspace) {
    notFound();
  }

  let report;
  let deliveries;
  try {
    [report, deliveries] = await Promise.all([
      reportService.getReportDetail(auth.activeWorkspace.id, reportId),
      whatsappService.listReportDeliveries(auth.activeWorkspace.id, reportId),
    ]);
  } catch (error) {
    if (error instanceof NotFoundError) {
      notFound();
    }
    throw error;
  }

  const canRegenerate = hasMinimumRole(auth.activeWorkspace.role, "MEMBER");

  return (
    <ReportDetailPanel
      canRegenerate={canRegenerate}
      report={{
        id: report.id,
        workspaceId: report.workspaceId,
        reportDate: report.reportDate,
        timezone: report.timezone,
        windowStart: report.windowStart.toISOString(),
        windowEnd: report.windowEnd.toISOString(),
        status: report.status,
        triggerSource: report.triggerSource,
        generatorKind: report.generatorKind,
        generationMetadata:
          report.generationMetadata &&
          typeof report.generationMetadata === "object" &&
          !Array.isArray(report.generationMetadata)
            ? (report.generationMetadata as Record<string, unknown>)
            : null,
        title: report.title,
        summary: report.summary,
        markdownBody: report.markdownBody,
        activityCount: report.activityCount,
        commitCount: report.commitCount,
        manualEntryCount: report.manualEntryCount,
        generationCount: report.generationCount,
        errorMessage: report.errorMessage,
        generatedAt: report.generatedAt
          ? report.generatedAt.toISOString()
          : null,
        items: (report.items ?? []).map((item) => ({
          id: item.id,
          section: item.section,
          sortOrder: item.sortOrder,
          title: item.title,
          description: item.description,
          repositoryFullName: item.repositoryFullName,
          sourceActivityIds: Array.isArray(item.sourceActivityIds)
            ? (item.sourceActivityIds as string[])
            : [],
          sourceCommitShas: Array.isArray(item.sourceCommitShas)
            ? (item.sourceCommitShas as string[])
            : [],
          sourceUrls: Array.isArray(item.sourceUrls)
            ? (item.sourceUrls as string[])
            : [],
          activityCount: item.activityCount,
          commitCount: item.commitCount,
        })),
        deliveries,
      }}
    />
  );
}

export default function ReportDetailPage({
  params,
}: {
  params: Promise<{ reportId: string }>;
}) {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
      <ReportDetailContent params={params} />
    </Suspense>
  );
}
