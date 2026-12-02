import "server-only";

import { getDb } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import type {
  ReportDeliveryKind,
  ReportDeliveryStatus,
} from "@/lib/generated/prisma/enums";
import type { ReportDeliveryRecord } from "@/services/whatsapp.core";

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

const STATUS_RANK: Record<ReportDeliveryStatus, number> = {
  QUEUED: 1,
  SENDING: 2,
  SENT: 3,
  DELIVERED: 4,
  READ: 5,
  FAILED: 3,
  SKIPPED: 1,
};

export const reportDeliveryRepository = {
  async findById(deliveryId: string): Promise<ReportDeliveryRecord | null> {
    return getDb().reportDelivery.findUnique({
      where: { id: deliveryId },
    });
  },

  async findByIdempotencyKey(
    workspaceId: string,
    idempotencyKey: string
  ): Promise<ReportDeliveryRecord | null> {
    return getDb().reportDelivery.findUnique({
      where: {
        workspaceId_idempotencyKey: {
          workspaceId,
          idempotencyKey,
        },
      },
    });
  },

  async findByProviderMessageId(
    providerMessageId: string
  ): Promise<ReportDeliveryRecord | null> {
    return getDb().reportDelivery.findUnique({
      where: { providerMessageId },
    });
  },

  async createOrGetIdempotent(input: {
    workspaceId: string;
    reportId: string | null;
    destinationId: string | null;
    kind: ReportDeliveryKind;
    idempotencyKey: string;
    recipientSnapshot: string;
    destinationLabel: string | null;
    messagePreview: string;
    status?: ReportDeliveryStatus;
  }): Promise<{ delivery: ReportDeliveryRecord; created: boolean }> {
    try {
      const created = await getDb().reportDelivery.create({
        data: {
          workspaceId: input.workspaceId,
          reportId: input.reportId,
          destinationId: input.destinationId,
          channel: "WHATSAPP",
          kind: input.kind,
          status: input.status ?? "QUEUED",
          idempotencyKey: input.idempotencyKey,
          recipientSnapshot: input.recipientSnapshot,
          destinationLabel: input.destinationLabel,
          messagePreview: input.messagePreview,
        },
      });
      return { delivery: created, created: true };
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        const existing = await getDb().reportDelivery.findUnique({
          where: {
            workspaceId_idempotencyKey: {
              workspaceId: input.workspaceId,
              idempotencyKey: input.idempotencyKey,
            },
          },
        });
        if (existing) {
          return { delivery: existing, created: false };
        }
      }
      throw error;
    }
  },

  async markSending(deliveryId: string): Promise<ReportDeliveryRecord> {
    return getDb().reportDelivery.update({
      where: { id: deliveryId },
      data: {
        status: "SENDING",
        attempts: { increment: 1 },
        lastAttemptAt: new Date(),
        errorCode: null,
        errorMessage: null,
      },
    });
  },

  async markSent(
    deliveryId: string,
    input: {
      providerMessageId: string;
      providerResponse: Record<string, unknown>;
      sentAt: Date;
    }
  ): Promise<ReportDeliveryRecord> {
    return getDb().reportDelivery.update({
      where: { id: deliveryId },
      data: {
        status: "SENT",
        providerMessageId: input.providerMessageId,
        providerResponse: input.providerResponse as Prisma.InputJsonValue,
        sentAt: input.sentAt,
        errorCode: null,
        errorMessage: null,
      },
    });
  },

  async markSkipped(
    deliveryId: string,
    reason: string
  ): Promise<ReportDeliveryRecord> {
    return getDb().reportDelivery.update({
      where: { id: deliveryId },
      data: {
        status: "SKIPPED",
        errorMessage: reason.slice(0, 500),
      },
    });
  },

  async markFailed(
    deliveryId: string,
    input: {
      errorCode: string | null;
      errorMessage: string;
      providerResponse?: Record<string, unknown> | null;
      failedAt: Date;
    }
  ): Promise<ReportDeliveryRecord> {
    return getDb().reportDelivery.update({
      where: { id: deliveryId },
      data: {
        status: "FAILED",
        errorCode: input.errorCode,
        errorMessage: input.errorMessage.slice(0, 500),
        ...(input.providerResponse
          ? {
              providerResponse:
                input.providerResponse as Prisma.InputJsonValue,
            }
          : {}),
        failedAt: input.failedAt,
      },
    });
  },

  async applyWebhookStatus(input: {
    providerMessageId: string;
    status: "SENT" | "DELIVERED" | "READ" | "FAILED";
    timestamp: Date;
    errorCode: string | null;
    errorMessage: string | null;
    providerResponse: Record<string, unknown>;
  }): Promise<ReportDeliveryRecord | null> {
    const existing = await getDb().reportDelivery.findUnique({
      where: { providerMessageId: input.providerMessageId },
    });
    if (!existing) {
      return null;
    }

    // Prevent out-of-order SENT regression if DELIVERED or READ was already recorded
    if (
      input.status !== "FAILED" &&
      STATUS_RANK[existing.status] > STATUS_RANK[input.status]
    ) {
      return existing;
    }

    return getDb().reportDelivery.update({
      where: { id: existing.id },
      data: {
        status:
          input.status === "FAILED"
            ? "FAILED"
            : input.status,
        ...(input.status === "SENT" && !existing.sentAt
          ? { sentAt: input.timestamp }
          : {}),
        ...(input.status === "DELIVERED"
          ? {
              deliveredAt: input.timestamp,
              ...(existing.sentAt ? {} : { sentAt: input.timestamp }),
            }
          : {}),
        ...(input.status === "READ"
          ? {
              readAt: input.timestamp,
              ...(existing.deliveredAt ? {} : { deliveredAt: input.timestamp }),
              ...(existing.sentAt ? {} : { sentAt: input.timestamp }),
            }
          : {}),
        ...(input.status === "FAILED"
          ? {
              failedAt: input.timestamp,
              errorCode: input.errorCode,
              errorMessage: input.errorMessage?.slice(0, 500) ?? null,
            }
          : {}),
        providerResponse: input.providerResponse as Prisma.InputJsonValue,
      },
    });
  },

  async listRecentForWorkspace(
    workspaceId: string,
    limit = 20
  ): Promise<ReportDeliveryRecord[]> {
    return getDb().reportDelivery.findMany({
      where: { workspaceId },
      orderBy: [{ createdAt: "desc" }],
      take: limit,
    });
  },

  async listForReport(
    workspaceId: string,
    reportId: string
  ): Promise<ReportDeliveryRecord[]> {
    return getDb().reportDelivery.findMany({
      where: { workspaceId, reportId },
      orderBy: [{ createdAt: "desc" }],
    });
  },
};
