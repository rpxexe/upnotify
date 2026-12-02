import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { EmptyWorkspaceState } from "@/components/dashboard/empty-state";
import {
  ConnectedRepositoriesList,
  ConnectRepositoryForm,
  WebhookDeliveriesList,
} from "@/components/dashboard/github-activity-panel";
import {
  DailyScratchpadFeed,
  ManualActivityComposer,
  ScratchpadFiltersBar,
} from "@/components/dashboard/scratchpad-workspace";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { hasMinimumRole } from "@/lib/auth/permissions";
import { requirePageAuth } from "@/lib/auth/session";
import { listActivitiesFilterSchema } from "@/schemas/activity.schema";
import { activityService } from "@/services/activity.service";
import { authService } from "@/services/auth.service";
import { computeScheduleDisplay } from "@/services/dashboard.core";
import { reportService } from "@/services/report.service";
import { repositoryConnectionService } from "@/services/repository-connection.service";

interface ActivitySearchParams {
  q?: string;
  source?: string;
  type?: string;
  repo?: string;
  archived?: string;
  grouped?: string;
  tab?: string;
  page?: string;
}

async function ActivityContent({
  searchParams,
}: {
  searchParams: Promise<ActivitySearchParams>;
}) {
  await connection();
  await requirePageAuth("/sign-in?next=/activity");

  const [auth, sp] = await Promise.all([
    authService.getAuthContext(),
    searchParams,
  ]);

  if (!auth?.activeWorkspace) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">
          Work Scratchpad
        </h1>
        <EmptyWorkspaceState
          title="No active workspace selected"
          description="Select or create a workspace to manage daily work entries and GitHub activities."
        />
      </div>
    );
  }

  const workspace = auth.activeWorkspace;
  const canManageRepos = hasMinimumRole(workspace.role, "ADMIN");
  const canEditActivities = hasMinimumRole(workspace.role, "MEMBER");

  const filters = listActivitiesFilterSchema.parse({
    workspaceId: workspace.id,
    search: sp.q ?? "",
    source: sp.source ?? "ALL",
    type: sp.type ?? "ALL",
    repositoryId: sp.repo ?? "ALL",
    includeArchived: sp.archived === "true",
    groupByCluster: sp.grouped !== "false",
  });

  const [scratchpad, overview, schedule] = await Promise.all([
    activityService.listScratchpad(filters),
    repositoryConnectionService.listWorkspaceActivityOverview(workspace.id),
    reportService.getWorkspaceSchedule(workspace.id),
  ]);

  const scheduleDisplay = computeScheduleDisplay({
    timezone: schedule.timezone,
    reportTime: schedule.reportTime,
    reportEnabled: schedule.reportEnabled,
  });

  const initialTab =
    sp.tab === "repositories" || sp.tab === "deliveries"
      ? sp.tab
      : "scratchpad";

  const repoOptions = overview.repositories.map((repo) => ({
    id: repo.id,
    fullName: repo.fullName,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Daily Work Scratchpad — {workspace.name}
          </h1>
          <p className="text-sm text-muted-foreground">
            Today is <strong>{scheduleDisplay.businessDate}</strong> ({scheduleDisplay.timezone} · local{" "}
            {scheduleDisplay.localTimeLabel}). EOD report cutoff is{" "}
            {scheduleDisplay.reportTime}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">Today: {scheduleDisplay.businessDate}</Badge>
          <Button
            variant="outline"
            size="sm"
            nativeButton={false}
            render={<Link href="/reports" />}
          >
            EOD Reports
          </Button>
        </div>
      </div>

      <Tabs defaultValue={initialTab} className="space-y-4">
        <TabsList>
          <TabsTrigger value="scratchpad">
            Scratchpad ({scratchpad.items.length})
          </TabsTrigger>
          <TabsTrigger value="repositories">
            Repositories ({overview.repositories.length})
          </TabsTrigger>
          <TabsTrigger value="deliveries">
            Webhook Deliveries ({overview.deliveries.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="scratchpad" className="space-y-4">
          <ManualActivityComposer
            workspaceId={workspace.id}
            repositories={repoOptions}
            canEdit={canEditActivities}
          />

          <ScratchpadFiltersBar
            repositories={repoOptions}
            initialFilters={{
              search: filters.search,
              source: filters.source,
              type: filters.type,
              repositoryId: filters.repositoryId,
              includeArchived: filters.includeArchived,
              groupByCluster: filters.groupByCluster,
            }}
          />

          <DailyScratchpadFeed
            workspaceId={workspace.id}
            canEdit={canEditActivities}
            days={scratchpad.days.map((day) => ({
              workDate: day.workDate,
              heading: day.heading,
              totalActivities: day.totalActivities,
              entries: day.entries.map((entry) => ({
                kind: entry.kind,
                key: entry.key,
                clusterCategory: entry.clusterCategory,
                title: entry.title,
                description: entry.description,
                occurredAt: entry.occurredAt.toISOString(),
                repositoryFullName: entry.repositoryFullName,
                branch: entry.branch,
                items: entry.items.map((item) => ({
                  id: item.id,
                  source: item.source,
                  type: item.type,
                  repositoryId: item.repositoryId,
                  repositoryFullName: item.repositoryFullName,
                  branch: item.branch,
                  commitSha: item.commitSha,
                  commitMessage: item.commitMessage,
                  commitUrl: item.commitUrl,
                  authorName: item.authorName,
                  authorUsername: item.authorUsername,
                  occurredAt: item.occurredAt.toISOString(),
                  workDate: item.workDate,
                  changedFileCount: item.changedFileCount,
                  additions: item.additions,
                  deletions: item.deletions,
                  summaryTitle: item.summaryTitle,
                  summaryBody: item.summaryBody,
                  isAutoGeneratedSummary: item.isAutoGeneratedSummary,
                  editedAt: item.editedAt ? item.editedAt.toISOString() : null,
                  archivedAt: item.archivedAt
                    ? item.archivedAt.toISOString()
                    : null,
                })),
              })),
            }))}
          />
        </TabsContent>

        <TabsContent value="repositories">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Connected Repositories
              </CardTitle>
              <CardDescription>
                Incoming GitHub push events to{" "}
                <code className="font-mono">/api/webhooks/github</code> are
                routed to the matching workspace.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {canManageRepos && (
                <ConnectRepositoryForm
                  workspaceId={workspace.id}
                  disabled={!canManageRepos}
                />
              )}
              <ConnectedRepositoriesList
                workspaceId={workspace.id}
                repositories={overview.repositories.map((repo) => ({
                  id: repo.id,
                  fullName: repo.fullName,
                  defaultBranch: repo.defaultBranch,
                  externalRepoId: repo.externalRepoId,
                  isActive: repo.isActive,
                }))}
                canManage={canManageRepos}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="deliveries">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Webhook Delivery Audit Log
              </CardTitle>
              <CardDescription>
                Durable idempotency records keyed by GitHub delivery ID.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <WebhookDeliveriesList
                deliveries={overview.deliveries.map((d) => ({
                  id: d.id,
                  deliveryId: d.deliveryId,
                  eventName: d.eventName,
                  status: d.status,
                  repositoryFullName: d.repositoryFullName,
                  attempts: d.attempts,
                  errorMessage: d.errorMessage,
                  receivedAt: d.receivedAt.toISOString(),
                }))}
              />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function ActivityPage({
  searchParams,
}: {
  searchParams: Promise<ActivitySearchParams>;
}) {
  return (
    <Suspense fallback={<Skeleton className="h-72 w-full rounded-xl" />}>
      <ActivityContent searchParams={searchParams} />
    </Suspense>
  );
}
