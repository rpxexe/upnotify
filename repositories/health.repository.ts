import "server-only";

import { getDb } from "@/lib/db";
import { isDatabaseConfigured } from "@/lib/env";

export interface DatabaseProbeResult {
  configured: boolean;
  connected: boolean;
  latencyMs: number | null;
  error?: string;
}

export interface OperationalFailureCounts {
  windowHours: number;
  failedWebhooks: number;
  failedReports: number;
  failedWhatsAppDeliveries: number;
  totalFailures: number;
}

export interface WorkspaceFailureDiagnostics {
  failedWebhooks: Array<{
    id: string;
    deliveryId: string;
    repositoryFullName: string | null;
    errorMessage: string | null;
    receivedAt: Date;
  }>;
  failedReports: Array<{
    id: string;
    reportDate: string;
    errorMessage: string | null;
    updatedAt: Date;
  }>;
  failedWhatsAppDeliveries: Array<{
    id: string;
    destinationLabel: string | null;
    recipientSnapshot: string;
    errorCode: string | null;
    errorMessage: string | null;
    updatedAt: Date;
  }>;
}

export async function pingDatabase(): Promise<DatabaseProbeResult> {
  if (!isDatabaseConfigured()) {
    return {
      configured: false,
      connected: false,
      latencyMs: null,
    };
  }

  const startedAt = performance.now();
  try {
    const db = getDb();
    await db.$queryRaw`SELECT 1`;
    return {
      configured: true,
      connected: true,
      latencyMs: Math.round(performance.now() - startedAt),
    };
  } catch (error) {
    return {
      configured: true,
      connected: false,
      latencyMs: Math.round(performance.now() - startedAt),
      error: error instanceof Error ? error.message : "Database ping failed",
    };
  }
}

export async function queryOperationalFailureCounts(
  windowHours = 24
): Promise<OperationalFailureCounts> {
  if (!isDatabaseConfigured()) {
    return {
      windowHours,
      failedWebhooks: 0,
      failedReports: 0,
      failedWhatsAppDeliveries: 0,
      totalFailures: 0,
    };
  }

  const since = new Date(Date.now() - windowHours * 60 * 60 * 1000);
  try {
    const db = getDb();
    const [failedWebhooks, failedReports, failedWhatsAppDeliveries] =
      await Promise.all([
        db.webhookDelivery.count({
          where: { status: "FAILED", receivedAt: { gte: since } },
        }),
        db.dailyReport.count({
          where: { status: "FAILED", updatedAt: { gte: since } },
        }),
        db.reportDelivery.count({
          where: { status: "FAILED", createdAt: { gte: since } },
        }),
      ]);

    return {
      windowHours,
      failedWebhooks,
      failedReports,
      failedWhatsAppDeliveries,
      totalFailures:
        failedWebhooks + failedReports + failedWhatsAppDeliveries,
    };
  } catch {
    return {
      windowHours,
      failedWebhooks: 0,
      failedReports: 0,
      failedWhatsAppDeliveries: 0,
      totalFailures: 0,
    };
  }
}

export async function queryWorkspaceFailureDiagnostics(
  workspaceId: string
): Promise<WorkspaceFailureDiagnostics> {
  if (!isDatabaseConfigured()) {
    return {
      failedWebhooks: [],
      failedReports: [],
      failedWhatsAppDeliveries: [],
    };
  }

  const db = getDb();
  const [failedWebhooks, failedReports, failedWhatsAppDeliveries] =
    await Promise.all([
      db.webhookDelivery.findMany({
        where: { workspaceId, status: "FAILED" },
        orderBy: { receivedAt: "desc" },
        take: 10,
        select: {
          id: true,
          deliveryId: true,
          repositoryFullName: true,
          errorMessage: true,
          receivedAt: true,
        },
      }),
      db.dailyReport.findMany({
        where: { workspaceId, status: "FAILED" },
        orderBy: { updatedAt: "desc" },
        take: 10,
        select: {
          id: true,
          reportDate: true,
          errorMessage: true,
          updatedAt: true,
        },
      }),
      db.reportDelivery.findMany({
        where: { workspaceId, status: "FAILED" },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          destinationLabel: true,
          recipientSnapshot: true,
          errorCode: true,
          errorMessage: true,
          updatedAt: true,
        },
      }),
    ]);

  return {
    failedWebhooks,
    failedReports,
    failedWhatsAppDeliveries,
  };
}
