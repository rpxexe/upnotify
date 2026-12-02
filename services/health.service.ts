import "server-only";

import {
  getServerEnv,
  isAuthConfigured,
  isInngestConfigured,
  isSentryConfigured,
} from "@/lib/env";
import {
  pingDatabase,
  queryOperationalFailureCounts,
  queryWorkspaceFailureDiagnostics,
  type WorkspaceFailureDiagnostics,
} from "@/repositories/health.repository";
import type { HealthResponse } from "@/schemas/health.schema";

export async function getSystemHealth(): Promise<HealthResponse> {
  const env = getServerEnv();
  const [dbProbe, operations] = await Promise.all([
    pingDatabase(),
    queryOperationalFailureCounts(24),
  ]);

  let status: HealthResponse["status"] = "healthy";
  if (dbProbe.configured && !dbProbe.connected) {
    status = "unhealthy";
  } else if (!dbProbe.configured || !isAuthConfigured()) {
    status = "degraded";
  }

  return {
    status,
    service: "upnotify",
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    checks: {
      environment: {
        nodeEnv: env.NODE_ENV,
        authConfigured: isAuthConfigured(),
      },
      database: dbProbe,
      inngest: {
        configured: isInngestConfigured(),
      },
      observability: {
        sentryConfigured: isSentryConfigured(),
      },
      operations,
    },
  };
}

export async function getWorkspaceOperationalDiagnostics(
  workspaceId: string
): Promise<WorkspaceFailureDiagnostics> {
  return queryWorkspaceFailureDiagnostics(workspaceId);
}
