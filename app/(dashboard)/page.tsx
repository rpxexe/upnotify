import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  FileText,
  GitBranch,
  GitCommit,
  MessageSquare,
  PenSquare,
  Plug,
  Workflow,
} from "lucide-react";
import { EmptyWorkspaceState } from "@/components/dashboard/empty-state";
import { EmailVerificationBanner } from "@/components/dashboard/security-sessions-panel";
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
import { authService } from "@/services/auth.service";
import { dashboardService } from "@/services/dashboard.service";
import { getSystemHealth } from "@/services/health.service";

function OverviewSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-28 w-full rounded-xl" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-32 rounded-xl" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    </div>
  );
}

async function OverviewContent() {
  await connection();
  const [auth, health] = await Promise.all([
    authService.getAuthContext(),
    getSystemHealth(),
  ]);

  if (!auth) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-4 rounded-xl border bg-card p-6 sm:flex-row sm:items-center">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">
                Upnotify
              </h1>
              <Badge
                variant={
                  health.status === "healthy"
                    ? "default"
                    : health.status === "degraded"
                      ? "secondary"
                      : "destructive"
                }
              >
                {health.status}
              </Badge>
            </div>
            <p className="max-w-2xl text-sm text-muted-foreground">
              Automated GitHub push ingestion, daily work scratchpad, timezone-aware
              EOD report generation, and WhatsApp Business Cloud delivery for
              multi-tenant engineering teams.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              nativeButton={false}
              render={<Link href="/sign-in" />}
            >
              Sign in
            </Button>
            <Button nativeButton={false} render={<Link href="/sign-up" />}>
              Create workspace
              <ArrowRight className="size-4" />
            </Button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Daily Scratchpad</CardDescription>
              <CardTitle className="text-lg">GitHub + Manual Logs</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Capture commits, meetings, debugging, and deployments in one
              workspace-scoped timeline.
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Scheduled EOD Reports</CardDescription>
              <CardTitle className="text-lg">Timezone Aware</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Deterministic daily updates generated via Inngest cron at each
              workspace&apos;s local cutoff time.
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>WhatsApp Cloud API</CardDescription>
              <CardTitle className="text-lg">Encrypted &amp; Tracked</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              AES-256-GCM credentials, mobile formatting, retry idempotency, and
              Meta webhook status logs.
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Multi-Tenant Security</CardDescription>
              <CardTitle className="text-lg">Server-Verified RBAC</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Argon2id authentication, rotating HTTP-only cookies, and strict
              per-workspace authorization.
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  if (!auth.activeWorkspace) {
    return (
      <div className="space-y-6">
        {!auth.user.emailVerifiedAt && (
          <EmailVerificationBanner
            email={auth.user.email}
            emailVerifiedAt={null}
          />
        )}
        <EmptyWorkspaceState
          title="No active workspace selected"
          description="Create your first workspace or switch into an existing team workspace to view activities, EOD reports, and WhatsApp delivery."
        />
      </div>
    );
  }

  const overview = await dashboardService.getWorkspaceOverview(
    auth.activeWorkspace.id
  );

  return (
    <div className="space-y-6">
      {!auth.user.emailVerifiedAt && (
        <EmailVerificationBanner
          email={auth.user.email}
          emailVerifiedAt={null}
        />
      )}

      <div className="flex flex-col justify-between gap-4 rounded-xl border bg-card p-6 lg:flex-row lg:items-center">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              {overview.workspace.name}
            </h1>
            <Badge variant="outline">{auth.activeWorkspace.role}</Badge>
            <Badge
              variant={overview.schedule.reportEnabled ? "secondary" : "outline"}
            >
              <CalendarClock className="mr-1 size-3" />
              {overview.schedule.reportEnabled
                ? `EOD ${overview.schedule.reportTime} (${overview.schedule.timezone})`
                : "EOD schedule paused"}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Business day <strong>{overview.schedule.businessDate}</strong> · Local
            time <strong>{overview.schedule.localTimeLabel}</strong> ·{" "}
            {overview.schedule.cutoffReachedToday
              ? "Today's cutoff window reached"
              : `Next EOD cutoff at ${overview.schedule.reportTime}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button nativeButton={false} render={<Link href="/activity" />}>
            <PenSquare className="size-4" />
            Log work
          </Button>
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link href="/reports" />}
          >
            <FileText className="size-4" />
            Daily reports
          </Button>
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link href="/integrations" />}
          >
            <Plug className="size-4" />
            Integrations
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription>Today&apos;s Scratchpad</CardDescription>
              <GitCommit className="size-4 text-muted-foreground" />
            </div>
            <CardTitle className="text-2xl">
              {overview.todayStats.totalActivities}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {overview.todayStats.commitCount} commit(s) ·{" "}
            {overview.todayStats.manualEntries} manual log(s)
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription>GitHub Repositories</CardDescription>
              <GitBranch className="size-4 text-muted-foreground" />
            </div>
            <CardTitle className="text-2xl">
              {overview.githubStatus.activeRepoCount}
              <span className="text-sm font-normal text-muted-foreground">
                {" "}
                / {overview.githubStatus.connectedRepoCount}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {overview.githubStatus.processedDeliveryCount} webhook(s) processed ·{" "}
            {overview.githubStatus.failedDeliveryCount} failed
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription>Latest EOD Report</CardDescription>
              <FileText className="size-4 text-muted-foreground" />
            </div>
            <CardTitle className="text-lg">
              {overview.latestReport
                ? overview.latestReport.reportDate
                : "Not generated"}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {overview.latestReport
                ? `${overview.latestReport.activityCount} source items`
                : "No reports generated yet"}
            </span>
            {overview.latestReport && (
              <Badge
                variant={
                  overview.latestReport.status === "GENERATED"
                    ? "default"
                    : overview.latestReport.status === "FAILED"
                      ? "destructive"
                      : "secondary"
                }
              >
                {overview.latestReport.status}
              </Badge>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription>WhatsApp Delivery</CardDescription>
              <MessageSquare className="size-4 text-muted-foreground" />
            </div>
            <CardTitle className="text-lg">
              {overview.whatsappStatus.connection?.isEnabled
                ? overview.whatsappStatus.connection.autoDeliveryEnabled
                  ? "Auto-Send Active"
                  : "Manual Only"
                : "Not Configured"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {overview.whatsappStatus.activeDestinationCount} destination(s) ·{" "}
            {overview.whatsappStatus.sentOrDeliveredCount} sent ·{" "}
            {overview.whatsappStatus.failedDeliveryCount} failed
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="flex items-center justify-between rounded-xl border bg-card px-4 py-3 text-sm">
          <div className="flex items-center gap-2">
            <GitBranch className="size-4 text-muted-foreground" />
            <span>GitHub Webhook Secret</span>
          </div>
          <Badge
            variant={
              overview.githubStatus.webhookSecretConfigured
                ? "default"
                : "secondary"
            }
          >
            {overview.githubStatus.webhookSecretConfigured
              ? "Verified"
              : "Missing Env"}
          </Badge>
        </div>

        <div className="flex items-center justify-between rounded-xl border bg-card px-4 py-3 text-sm">
          <div className="flex items-center gap-2">
            <MessageSquare className="size-4 text-muted-foreground" />
            <span>Meta Cloud Connection</span>
          </div>
          <Badge
            variant={
              overview.whatsappStatus.connection?.isEnabled
                ? "default"
                : "outline"
            }
          >
            {overview.whatsappStatus.connection?.isEnabled
              ? `Token ••••${overview.whatsappStatus.connection.tokenLast4}`
              : "Setup required"}
          </Badge>
        </div>

        <div className="flex items-center justify-between rounded-xl border bg-card px-4 py-3 text-sm">
          <div className="flex items-center gap-2">
            <Workflow className="size-4 text-muted-foreground" />
            <span>Database &amp; Background Jobs</span>
          </div>
          <Badge
            variant={
              health.checks.database.connected ? "default" : "secondary"
            }
          >
            {health.checks.database.connected ? "Operational" : "Check /system"}
          </Badge>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle className="text-base">
                Today&apos;s Activity Timeline
              </CardTitle>
              <CardDescription>
                Latest GitHub pushes and manual work logged on{" "}
                {overview.todayStats.businessDate}.
              </CardDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={<Link href="/activity" />}
            >
              Open scratchpad
            </Button>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {overview.todayActivities.length === 0 ? (
              <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                No work items logged for {overview.todayStats.businessDate} yet.
                Push commits or add a manual scratchpad note to begin today&apos;s
                EOD trail.
              </div>
            ) : (
              overview.todayActivities.map((item) => (
                <Link
                  key={item.id}
                  href={`/activity/${item.id}`}
                  className="flex items-start justify-between gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/40"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={
                          item.source === "GITHUB" ? "secondary" : "default"
                        }
                      >
                        {item.source}
                      </Badge>
                      {item.repositoryFullName && (
                        <Badge
                          variant="outline"
                          className="font-mono text-[11px]"
                        >
                          {item.repositoryFullName}
                        </Badge>
                      )}
                    </div>
                    <p className="truncate font-medium text-foreground">
                      {item.summaryTitle}
                    </p>
                    <p className="line-clamp-1 text-xs text-muted-foreground">
                      {item.summaryBody}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {new Date(item.occurredAt).toLocaleTimeString()}
                  </span>
                </Link>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle className="text-base">
                Recent Reports &amp; Deliveries
              </CardTitle>
              <CardDescription>
                EOD report runs paired with WhatsApp dispatch status.
              </CardDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={<Link href="/reports" />}
            >
              View all reports
            </Button>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {overview.recentReports.length === 0 ? (
              <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                No EOD reports generated for {overview.workspace.name} yet.
              </div>
            ) : (
              overview.recentReports.map((rep) => (
                <Link
                  key={rep.id}
                  href={`/reports/${rep.id}`}
                  className="flex items-center justify-between gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/40"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-medium">
                        {rep.reportDate}
                      </span>
                      <Badge
                        variant={
                          rep.status === "GENERATED"
                            ? "default"
                            : rep.status === "FAILED"
                              ? "destructive"
                              : "secondary"
                        }
                      >
                        {rep.status}
                      </Badge>
                    </div>
                    <p className="truncate text-sm font-medium">{rep.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {rep.activityCount} source items
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {rep.lastDeliveryStatus ? (
                      <Badge variant="outline" className="text-[11px]">
                        <CheckCircle2 className="mr-1 size-3" />
                        WA: {rep.lastDeliveryStatus}
                      </Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        Not sent
                      </span>
                    )}
                    {rep.deliveryCount > 0 && (
                      <span className="text-[11px] text-muted-foreground">
                        {rep.deliveryCount} dispatch(es)
                      </span>
                    )}
                  </div>
                </Link>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function DashboardOverviewPage() {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <OverviewContent />
    </Suspense>
  );
}
