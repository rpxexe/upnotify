import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import {
  GitBranch,
  MessageSquare,
  Plug,
  Settings,
  Webhook,
} from "lucide-react";
import { EmptyWorkspaceState } from "@/components/dashboard/empty-state";
import {
  ConnectedRepositoriesList,
  ConnectRepositoryForm,
  WebhookDeliveriesList,
} from "@/components/dashboard/github-activity-panel";
import { GitHubConnectionPanel } from "@/components/dashboard/github-connection-panel";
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
import { getPublicEnv } from "@/lib/env";
import { authService } from "@/services/auth.service";
import { dashboardService } from "@/services/dashboard.service";
import { repositoryConnectionService } from "@/services/repository-connection.service";

interface IntegrationsSearchParams {
  tab?: string;
}

async function IntegrationsContent({
  searchParams,
}: {
  searchParams: Promise<IntegrationsSearchParams>;
}) {
  await connection();
  await requirePageAuth("/sign-in?next=/integrations");

  const [auth, sp] = await Promise.all([
    authService.getAuthContext(),
    searchParams,
  ]);

  if (!auth?.activeWorkspace) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Integrations</h1>
        <EmptyWorkspaceState
          title="No active workspace selected"
          description="Select or create a workspace to connect GitHub repositories and manage WhatsApp delivery."
        />
      </div>
    );
  }

  const workspace = auth.activeWorkspace;
  const canManage = hasMinimumRole(workspace.role, "ADMIN");
  const appUrl = getPublicEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");

  const [overview, repoActivityOverview] = await Promise.all([
    dashboardService.getWorkspaceOverview(workspace.id),
    repositoryConnectionService.listWorkspaceActivityOverview(workspace.id),
  ]);

  const initialTab =
    sp.tab === "webhooks" || sp.tab === "whatsapp" ? sp.tab : "github";

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Integrations &amp; Delivery Status — {workspace.name}
          </h1>
          <p className="text-sm text-muted-foreground">
            Monitor GitHub repository mappings, webhook verification, and
            WhatsApp Cloud API delivery health.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          nativeButton={false}
          render={<Link href="/settings?tab=whatsapp" />}
        >
          <Settings className="size-4" />
          WhatsApp Credentials
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription>GitHub Repositories</CardDescription>
              <GitBranch className="size-4 text-muted-foreground" />
            </div>
            <CardTitle className="text-xl">
              {overview.githubStatus.activeRepoCount} Active
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {overview.githubStatus.webhookSecretConfigured
              ? "Webhook secret configured · Push events enabled"
              : "Set GITHUB_WEBHOOK_SECRET in server environment"}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription>WhatsApp Cloud API</CardDescription>
              <MessageSquare className="size-4 text-muted-foreground" />
            </div>
            <CardTitle className="text-xl">
              {overview.whatsappStatus.connection?.isEnabled
                ? overview.whatsappStatus.connection.autoDeliveryEnabled
                  ? "Connected · Auto"
                  : "Connected · Manual"
                : "Not Connected"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {overview.whatsappStatus.activeDestinationCount} active destination(s) ·{" "}
            {overview.whatsappStatus.sentOrDeliveredCount} sent
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription>EOD Scheduler Window</CardDescription>
              <Plug className="size-4 text-muted-foreground" />
            </div>
            <CardTitle className="text-xl">
              {overview.schedule.reportEnabled
                ? `${overview.schedule.reportTime} (${overview.schedule.timezone})`
                : "Paused"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Local date {overview.schedule.businessDate} ·{" "}
            {overview.schedule.localTimeLabel}
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue={initialTab} className="space-y-4">
        <TabsList>
          <TabsTrigger value="github">
            GitHub Connection &amp; Repos ({repoActivityOverview.repositories.length})
          </TabsTrigger>
          <TabsTrigger value="webhooks">
            Webhook Audit Log ({repoActivityOverview.deliveries.length})
          </TabsTrigger>
          <TabsTrigger value="whatsapp">
            WhatsApp Delivery History ({overview.whatsappStatus.recentDeliveries.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="github" className="space-y-4">
          <GitHubConnectionPanel
            webhookUrl={`${appUrl}/api/webhooks/github`}
            webhookSecretConfigured={
              overview.githubStatus.webhookSecretConfigured
            }
            activeRepoCount={overview.githubStatus.activeRepoCount}
            connectedRepoCount={overview.githubStatus.connectedRepoCount}
            processedDeliveryCount={
              overview.githubStatus.processedDeliveryCount
            }
            failedDeliveryCount={overview.githubStatus.failedDeliveryCount}
            lastReceivedAt={overview.githubStatus.lastReceivedAt}
            showActivityLink={false}
          />

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Connected GitHub Repositories
              </CardTitle>
              <CardDescription>
                Map GitHub repositories (`owner/repo`) into {workspace.name}.
                Admins and owners can add or disconnect repositories.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {canManage ? (
                <ConnectRepositoryForm
                  workspaceId={workspace.id}
                  disabled={false}
                />
              ) : (
                <p className="text-xs text-muted-foreground">
                  Repository management requires the ADMIN or OWNER workspace
                  role.
                </p>
              )}

              <ConnectedRepositoriesList
                workspaceId={workspace.id}
                repositories={repoActivityOverview.repositories.map((repo) => ({
                  id: repo.id,
                  fullName: repo.fullName,
                  defaultBranch: repo.defaultBranch,
                  externalRepoId: repo.externalRepoId,
                  isActive: repo.isActive,
                }))}
                canManage={canManage}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="webhooks">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Webhook className="size-4" />
                Recent GitHub Webhook Deliveries
              </CardTitle>
              <CardDescription>
                Idempotent delivery audit records keyed by GitHub&apos;s{" "}
                <code>X-GitHub-Delivery</code> header.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <WebhookDeliveriesList
                deliveries={repoActivityOverview.deliveries.map((d) => ({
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

        <TabsContent value="whatsapp" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="text-base">
                  WhatsApp Delivery History &amp; Destinations
                </CardTitle>
                <CardDescription>
                  Status across automatic EOD dispatches and manual test messages.
                </CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={<Link href="/settings?tab=whatsapp" />}
              >
                Configure WhatsApp
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {overview.whatsappStatus.destinations.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {overview.whatsappStatus.destinations.map((dest) => (
                    <Badge
                      key={dest.id}
                      variant={dest.isActive ? "secondary" : "outline"}
                    >
                      {dest.label} ({dest.destinationType})
                    </Badge>
                  ))}
                </div>
              )}

              {overview.whatsappStatus.recentDeliveries.length === 0 ? (
                <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                  No WhatsApp deliveries recorded for {workspace.name} yet.
                </div>
              ) : (
                <div className="space-y-2">
                  {overview.whatsappStatus.recentDeliveries.map((delivery) => (
                    <div
                      key={delivery.id}
                      className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3 text-sm"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant={
                              delivery.status === "FAILED"
                                ? "destructive"
                                : delivery.status === "SKIPPED"
                                  ? "outline"
                                  : "default"
                            }
                          >
                            {delivery.status}
                          </Badge>
                          <Badge variant="outline" className="font-mono text-xs">
                            {delivery.kind}
                          </Badge>
                          <span className="font-medium">
                            {delivery.destinationLabel ??
                              delivery.recipientSnapshot}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Attempts: {delivery.attempts}
                          {delivery.providerMessageId
                            ? ` · ID: ${delivery.providerMessageId}`
                            : ""}
                        </p>
                        {delivery.errorMessage && (
                          <p className="text-xs text-destructive">
                            {delivery.errorMessage}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-col items-end gap-1 text-xs text-muted-foreground">
                        <span>
                          {new Date(delivery.createdAt).toLocaleString()}
                        </span>
                        {delivery.reportId && (
                          <Link
                            href={`/reports/${delivery.reportId}`}
                            className="text-primary underline"
                          >
                            View report
                          </Link>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function IntegrationsPage({
  searchParams,
}: {
  searchParams: Promise<IntegrationsSearchParams>;
}) {
  return (
    <Suspense fallback={<Skeleton className="h-80 w-full rounded-xl" />}>
      <IntegrationsContent searchParams={searchParams} />
    </Suspense>
  );
}
