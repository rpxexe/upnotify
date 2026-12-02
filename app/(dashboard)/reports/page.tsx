import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { EmptyWorkspaceState } from "@/components/dashboard/empty-state";
import {
  GenerateReportForm,
  ReportHistoryList,
} from "@/components/dashboard/reports-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { hasMinimumRole } from "@/lib/auth/permissions";
import { requirePageAuth } from "@/lib/auth/session";
import type { ReportStatus } from "@/lib/generated/prisma/enums";
import { authService } from "@/services/auth.service";
import {
  computeScheduleDisplay,
  filterAndPaginateReports,
} from "@/services/dashboard.core";
import { reportService } from "@/services/report.service";

interface ReportsSearchParams {
  q?: string;
  status?: string;
  page?: string;
}

const VALID_REPORT_STATUSES = new Set<string>([
  "ALL",
  "GENERATED",
  "FAILED",
  "GENERATING",
  "PENDING",
]);

async function ReportsContent({
  searchParams,
}: {
  searchParams: Promise<ReportsSearchParams>;
}) {
  await connection();
  await requirePageAuth("/sign-in?next=/reports");

  const [auth, sp] = await Promise.all([
    authService.getAuthContext(),
    searchParams,
  ]);

  if (!auth?.activeWorkspace) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">EOD Reports</h1>
        <EmptyWorkspaceState
          title="No active workspace selected"
          description="Select or create a workspace to view or generate daily EOD reports."
        />
      </div>
    );
  }

  const workspace = auth.activeWorkspace;
  const canGenerate = hasMinimumRole(workspace.role, "MEMBER");

  const [schedule, allReports] = await Promise.all([
    reportService.getWorkspaceSchedule(workspace.id),
    reportService.listReportsForWorkspace(workspace.id, 100),
  ]);

  const scheduleDisplay = computeScheduleDisplay({
    timezone: schedule.timezone,
    reportTime: schedule.reportTime,
    reportEnabled: schedule.reportEnabled,
  });

  const statusFilter = VALID_REPORT_STATUSES.has(sp.status ?? "")
    ? ((sp.status as ReportStatus | "ALL") ?? "ALL")
    : "ALL";
  const pageNumber = Math.max(1, Number(sp.page ?? "1") || 1);
  const searchQuery = sp.q ?? "";

  const paginated = filterAndPaginateReports(allReports, {
    search: searchQuery,
    status: statusFilter,
    page: pageNumber,
    pageSize: 10,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            EOD Reports — {workspace.name}
          </h1>
          <p className="text-sm text-muted-foreground">
            Business day <strong>{scheduleDisplay.businessDate}</strong> · Local{" "}
            {scheduleDisplay.localTimeLabel} ({schedule.timezone})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={schedule.reportEnabled ? "secondary" : "outline"}>
            {schedule.reportEnabled
              ? `Daily at ${schedule.reportTime} (${schedule.timezone})`
              : "Schedule paused"}
          </Badge>
          <Button
            variant="outline"
            size="sm"
            nativeButton={false}
            render={<Link href="/settings?tab=general" />}
          >
            Configure schedule
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Generate or Regenerate Report
          </CardTitle>
          <CardDescription>
            Duplicate generation for the same workspace business date is skipped
            unless regeneration is explicitly selected.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <GenerateReportForm
            workspaceId={workspace.id}
            defaultDate={scheduleDisplay.businessDate}
            timezone={schedule.timezone}
            canGenerate={canGenerate}
          />
        </CardContent>
      </Card>

      <div className="space-y-3">
        <ReportHistoryList
          initialSearch={searchQuery}
          initialStatus={statusFilter}
          page={paginated.page}
          totalPages={paginated.totalPages}
          totalCount={paginated.totalCount}
          reports={paginated.items.map((r) => ({
            id: r.id,
            reportDate: r.reportDate,
            timezone: r.timezone,
            status: r.status,
            triggerSource: r.triggerSource,
            generatorKind: r.generatorKind,
            title: r.title,
            summary: r.summary,
            activityCount: r.activityCount,
            commitCount: r.commitCount,
            manualEntryCount: r.manualEntryCount,
            generationCount: r.generationCount,
            errorMessage: r.errorMessage,
            generatedAt: r.generatedAt ? r.generatedAt.toISOString() : null,
          }))}
        />
      </div>
    </div>
  );
}

export default function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<ReportsSearchParams>;
}) {
  return (
    <Suspense fallback={<Skeleton className="h-72 w-full rounded-xl" />}>
      <ReportsContent searchParams={searchParams} />
    </Suspense>
  );
}
