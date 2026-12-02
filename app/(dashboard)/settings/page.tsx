import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { EmptyWorkspaceState } from "@/components/dashboard/empty-state";
import { GitHubConnectionPanel } from "@/components/dashboard/github-connection-panel";
import { LlmSettingsForm } from "@/components/dashboard/llm-settings-form";
import { ProfileSettingsForm } from "@/components/dashboard/profile-settings-form";
import { ReportScheduleForm } from "@/components/dashboard/report-schedule-form";
import {
  EmailVerificationBanner,
  RenameWorkspaceForm,
  SecuritySessionsPanel,
} from "@/components/dashboard/security-sessions-panel";
import { WhatsAppSettingsPanel } from "@/components/dashboard/whatsapp-settings-panel";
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
import { getPublicEnv } from "@/lib/env";
import { requirePageAuth } from "@/lib/auth/session";
import { authService } from "@/services/auth.service";
import { dashboardService } from "@/services/dashboard.service";
import { reportService } from "@/services/report.service";
import { whatsappService } from "@/services/whatsapp.service";

const ROLE_MATRIX = [
  {
    role: "OWNER",
    description:
      "Full tenant ownership, workspace deletion/renaming, and full member role administration.",
  },
  {
    role: "ADMIN",
    description:
      "Manage workspace settings, GitHub/WhatsApp integrations, and add/update/remove MEMBER and VIEWER roles.",
  },
  {
    role: "MEMBER",
    description:
      "Create/edit work scratchpad entries, generate EOD reports, and trigger report deliveries.",
  },
  {
    role: "VIEWER",
    description:
      "Read-only access to workspace dashboards, activities, reports, delivery logs, and health metrics.",
  },
] as const;

const VALID_TABS = new Set([
  "general",
  "github",
  "whatsapp",
  "security",
  "roles",
]);

async function SettingsContent({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  await connection();
  await requirePageAuth("/sign-in?next=/settings");

  const [auth, sessions, sp] = await Promise.all([
    authService.getAuthContext(),
    authService.listActiveSessionsForCurrentUser(),
    searchParams,
  ]);

  if (!auth) {
    return null;
  }

  const [schedule, llmSettings, whatsappConfig, overview] = auth.activeWorkspace
    ? await Promise.all([
        reportService.getWorkspaceSchedule(auth.activeWorkspace.id),
        reportService.getWorkspaceLlmSettings(auth.activeWorkspace.id),
        whatsappService.getWorkspaceConfig(auth.activeWorkspace.id),
        dashboardService.getWorkspaceOverview(auth.activeWorkspace.id),
      ])
    : [null, null, null, null];

  const appUrl = getPublicEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");
  const whatsappWebhookUrl = `${appUrl}/api/webhooks/whatsapp`;
  const githubWebhookUrl = `${appUrl}/api/webhooks/github`;

  const canManageWorkspace =
    auth.activeWorkspace?.role === "OWNER" ||
    auth.activeWorkspace?.role === "ADMIN";

  const requestedTab =
    sp.tab === "account" || sp.tab === "workspace"
      ? "general"
      : (sp.tab ?? "general");
  const initialTab = VALID_TABS.has(requestedTab) ? requestedTab : "general";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Manage your profile, workspace schedule, GitHub &amp; WhatsApp
          integrations, sessions, and role permissions.
        </p>
      </div>

      <Tabs defaultValue={initialTab} className="space-y-4">
        <TabsList className="flex-wrap">
          <TabsTrigger value="general">Account &amp; Workspace</TabsTrigger>
          <TabsTrigger value="github">GitHub</TabsTrigger>
          <TabsTrigger value="whatsapp">WhatsApp Delivery</TabsTrigger>
          <TabsTrigger value="security">Security &amp; Sessions</TabsTrigger>
          <TabsTrigger value="roles">Roles &amp; Access</TabsTrigger>
        </TabsList>

        <TabsContent value="general" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Profile &amp; Account</CardTitle>
              <CardDescription>
                Update your display name and review email verification status.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <EmailVerificationBanner
                email={auth.user.email}
                emailVerifiedAt={
                  auth.user.emailVerifiedAt
                    ? auth.user.emailVerifiedAt.toISOString()
                    : null
                }
              />
              <ProfileSettingsForm
                initialName={auth.user.name}
                email={auth.user.email}
              />
            </CardContent>
          </Card>

          {auth.activeWorkspace ? (
            <>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Workspace Profile</CardTitle>
                  <CardDescription>
                    Owners and admins can rename the active workspace.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <RenameWorkspaceForm
                    workspaceId={auth.activeWorkspace.id}
                    initialName={auth.activeWorkspace.name}
                    disabled={!canManageWorkspace}
                  />
                </CardContent>
              </Card>

              {schedule && (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">
                      EOD Report Schedule
                    </CardTitle>
                    <CardDescription>
                      Configure the local timezone and cutoff time used by the
                      Inngest daily report scheduler.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <ReportScheduleForm
                      workspaceId={auth.activeWorkspace.id}
                      initialTimezone={schedule.timezone}
                      initialReportTime={schedule.reportTime}
                      initialReportEnabled={schedule.reportEnabled}
                      disabled={!canManageWorkspace}
                    />
                  </CardContent>
                </Card>
              )}

              {llmSettings && (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">
                      Optional AI Report Enhancement
                    </CardTitle>
                    <CardDescription>
                      Choose an optional LLM provider (OpenAI, Anthropic,
                      Gemini, OpenRouter) to polish summaries with deterministic
                      fallback protection.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <LlmSettingsForm
                      workspaceId={auth.activeWorkspace.id}
                      initialEnabled={llmSettings.llmEnabled}
                      initialProvider={llmSettings.llmProvider}
                      initialModel={llmSettings.llmModel}
                      hasCustomApiKey={llmSettings.hasCustomApiKey}
                      llmKeyLast4={llmSettings.llmKeyLast4}
                      disabled={!canManageWorkspace}
                    />
                  </CardContent>
                </Card>
              )}
            </>
          ) : (
            <EmptyWorkspaceState
              title="No active workspace"
              description="Select or create a workspace to configure workspace name and EOD report schedules."
            />
          )}
        </TabsContent>

        <TabsContent value="github">
          {auth.activeWorkspace && overview ? (
            <GitHubConnectionPanel
              webhookUrl={githubWebhookUrl}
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
            />
          ) : (
            <EmptyWorkspaceState
              title="No active workspace"
              description="Select or create a workspace to inspect GitHub webhook settings."
            />
          )}
        </TabsContent>

        <TabsContent value="whatsapp">
          {auth.activeWorkspace && whatsappConfig ? (
            <WhatsAppSettingsPanel
              workspaceId={auth.activeWorkspace.id}
              initialConnection={whatsappConfig.connection}
              initialDestinations={whatsappConfig.destinations}
              initialDeliveries={whatsappConfig.recentDeliveries}
              canManage={canManageWorkspace}
              webhookUrl={whatsappWebhookUrl}
            />
          ) : (
            <EmptyWorkspaceState
              title="No active workspace"
              description="Select or create a workspace to configure WhatsApp Business Cloud delivery."
            />
          )}
        </TabsContent>

        <TabsContent value="security">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Active Sessions &amp; Devices
              </CardTitle>
              <CardDescription>
                Rotate your current session token or revoke individual devices.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <SecuritySessionsPanel
                sessions={sessions.map((item) => ({
                  id: item.id,
                  isCurrent: item.isCurrent,
                  deviceLabel: item.deviceLabel,
                  ipAddress: item.ipAddress,
                  lastSeenAt: item.lastSeenAt.toISOString(),
                  lastRotatedAt: item.lastRotatedAt.toISOString(),
                  expiresAt: item.expiresAt.toISOString(),
                }))}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="roles" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="text-base">
                  Workspace Role Matrix
                </CardTitle>
                <CardDescription>
                  Enforced server-side via WorkspaceMember records and
                  authorization guards.
                </CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={<Link href="/workspaces" />}
              >
                Manage Members
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {ROLE_MATRIX.map((item) => (
                <div
                  key={item.role}
                  className="flex flex-col justify-between gap-2 rounded-lg border p-3 sm:flex-row sm:items-center"
                >
                  <p className="text-sm text-muted-foreground">
                    {item.description}
                  </p>
                  <Badge variant="outline" className="w-fit font-mono">
                    {item.role}
                  </Badge>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  return (
    <Suspense fallback={<Skeleton className="h-72 w-full rounded-xl" />}>
      <SettingsContent searchParams={searchParams} />
    </Suspense>
  );
}
