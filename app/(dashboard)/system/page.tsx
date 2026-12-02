import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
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
import { requirePageAuth } from "@/lib/auth/session";
import { authService } from "@/services/auth.service";
import {
  getSystemHealth,
  getWorkspaceOperationalDiagnostics,
} from "@/services/health.service";

async function SystemHealthContent() {
  await connection();
  await requirePageAuth("/sign-in?next=/system");
  const [auth, health] = await Promise.all([
    authService.getAuthContext(),
    getSystemHealth(),
  ]);

  const workspaceFailures =
    auth?.activeWorkspace && health.checks.database.connected
      ? await getWorkspaceOperationalDiagnostics(auth.activeWorkspace.id)
      : null;

  const ops = health.checks.operations;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            System Health &amp; Diagnostics
          </h1>
          <p className="text-sm text-muted-foreground">
            Live diagnostics for Neon PostgreSQL, authentication, Inngest,
            Sentry readiness, and background failure queues.
          </p>
        </div>
        <Button
          variant="outline"
          nativeButton={false}
          render={<Link href="/api/health" target="_blank" />}
        >
          Open /api/health
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Neon PostgreSQL</CardTitle>
              <Badge
                variant={
                  health.checks.database.connected
                    ? "default"
                    : health.checks.database.configured
                      ? "destructive"
                      : "secondary"
                }
              >
                {health.checks.database.connected
                  ? "Connected"
                  : health.checks.database.configured
                    ? "Error"
                    : "Unconfigured"}
              </Badge>
            </div>
            <CardDescription>Prisma 7 + Neon serverless adapter</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Configured</span>
              <span>{String(health.checks.database.configured)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Latency</span>
              <span>
                {health.checks.database.latencyMs !== null
                  ? `${health.checks.database.latencyMs}ms`
                  : "—"}
              </span>
            </div>
            {health.checks.database.error && (
              <p className="rounded-md bg-destructive/10 p-2 text-xs text-destructive">
                {health.checks.database.error}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Platform Services</CardTitle>
              <Badge variant="outline">{health.checks.environment.nodeEnv}</Badge>
            </div>
            <CardDescription>
              Runtime environment, Inngest, and Sentry hooks
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Auth secret ready</span>
              <span>{String(health.checks.environment.authConfigured)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Inngest keys set</span>
              <span>{String(health.checks.inngest.configured)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Sentry DSN set</span>
              <span>{String(health.checks.observability.sentryConfigured)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Process uptime</span>
              <span>{health.uptimeSeconds}s</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {ops && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">
                24-Hour Operational Failure Monitor
              </CardTitle>
              <Badge
                variant={ops.totalFailures === 0 ? "default" : "destructive"}
              >
                {ops.totalFailures === 0 ? (
                  <CheckCircle2 className="mr-1 size-3" />
                ) : (
                  <AlertTriangle className="mr-1 size-3" />
                )}
                {ops.totalFailures} failure(s)
              </Badge>
            </div>
            <CardDescription>
              Tracks dead-letter or failed runs across GitHub webhooks, EOD
              report generation, and WhatsApp deliveries.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border p-3 text-sm">
              <p className="text-xs text-muted-foreground">Failed Webhooks</p>
              <p className="mt-1 text-xl font-semibold">{ops.failedWebhooks}</p>
            </div>
            <div className="rounded-lg border p-3 text-sm">
              <p className="text-xs text-muted-foreground">Failed Reports</p>
              <p className="mt-1 text-xl font-semibold">{ops.failedReports}</p>
            </div>
            <div className="rounded-lg border p-3 text-sm">
              <p className="text-xs text-muted-foreground">
                Failed WhatsApp Sends
              </p>
              <p className="mt-1 text-xl font-semibold">
                {ops.failedWhatsAppDeliveries}
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {auth?.activeWorkspace && workspaceFailures && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Workspace Failure Queue — {auth.activeWorkspace.name}
            </CardTitle>
            <CardDescription>
              Recent failed jobs scoped exclusively to your active workspace.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {workspaceFailures.failedWebhooks.length === 0 &&
            workspaceFailures.failedReports.length === 0 &&
            workspaceFailures.failedWhatsAppDeliveries.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No failed webhooks, reports, or WhatsApp deliveries recorded
                for this workspace.
              </p>
            ) : (
              <div className="space-y-3 text-xs">
                {workspaceFailures.failedWebhooks.map((w) => (
                  <div
                    key={w.id}
                    className="rounded-lg border border-destructive/30 bg-destructive/5 p-3"
                  >
                    <p className="font-medium text-destructive">
                      Webhook failure ({w.repositoryFullName ?? "unmapped"}) ·{" "}
                      {w.deliveryId}
                    </p>
                    <p className="mt-1 text-muted-foreground">
                      {w.errorMessage ?? "Processing failed"}
                    </p>
                  </div>
                ))}

                {workspaceFailures.failedReports.map((r) => (
                  <Link
                    key={r.id}
                    href={`/reports/${r.id}`}
                    className="block rounded-lg border border-destructive/30 bg-destructive/5 p-3"
                  >
                    <p className="font-medium text-destructive">
                      Report failure ({r.reportDate})
                    </p>
                    <p className="mt-1 text-muted-foreground">
                      {r.errorMessage ?? "Generation failed"}
                    </p>
                  </Link>
                ))}

                {workspaceFailures.failedWhatsAppDeliveries.map((d) => (
                  <div
                    key={d.id}
                    className="rounded-lg border border-destructive/30 bg-destructive/5 p-3"
                  >
                    <p className="font-medium text-destructive">
                      WhatsApp failure ({d.destinationLabel ?? d.recipientSnapshot})
                      {d.errorCode ? ` [${d.errorCode}]` : ""}
                    </p>
                    <p className="mt-1 text-muted-foreground">
                      {d.errorMessage ?? "Delivery failed"}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function SystemPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full rounded-xl" />}>
      <SystemHealthContent />
    </Suspense>
  );
}
