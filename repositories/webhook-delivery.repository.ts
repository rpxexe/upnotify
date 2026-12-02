import "server-only";

import { getDb } from "@/lib/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { WebhookDeliveryStatus } from "@/lib/generated/prisma/enums";

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

export interface CreateWebhookDeliveryInput {
  deliveryId: string;
  eventName: string;
  action?: string | null;
  signature256?: string | null;
  status: WebhookDeliveryStatus;
  workspaceId?: string | null;
  repositoryId?: string | null;
  repositoryFullName?: string | null;
  payloadHash: string;
  headers: Record<string, unknown>;
  payload: Record<string, unknown>;
  errorMessage?: string | null;
  processedAt?: Date | null;
}

export const webhookDeliveryRepository = {
  async findByDeliveryId(deliveryId: string) {
    const db = getDb();
    return db.webhookDelivery.findUnique({
      where: { deliveryId },
    });
  },

  async createIdempotent(input: CreateWebhookDeliveryInput) {
    const db = getDb();
    try {
      const delivery = await db.webhookDelivery.create({
        data: {
          provider: "github",
          deliveryId: input.deliveryId,
          eventName: input.eventName,
          action: input.action ?? null,
          signature256: input.signature256 ?? null,
          status: input.status,
          workspaceId: input.workspaceId ?? null,
          repositoryId: input.repositoryId ?? null,
          repositoryFullName: input.repositoryFullName ?? null,
          payloadHash: input.payloadHash,
          headers: input.headers as Prisma.InputJsonValue,
          payload: input.payload as Prisma.InputJsonValue,
          errorMessage: input.errorMessage ?? null,
          processedAt: input.processedAt ?? null,
        },
      });
      return { created: true as const, delivery };
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        const existing = await db.webhookDelivery.findUnique({
          where: { deliveryId: input.deliveryId },
        });
        if (existing) {
          return { created: false as const, delivery: existing };
        }
      }
      throw error;
    }
  },

  async markProcessing(deliveryId: string) {
    const db = getDb();
    return db.webhookDelivery.update({
      where: { deliveryId },
      data: {
        status: "PROCESSING",
        attempts: { increment: 1 },
        errorMessage: null,
      },
    });
  },

  async markProcessed(deliveryId: string) {
    const db = getDb();
    return db.webhookDelivery.update({
      where: { deliveryId },
      data: {
        status: "PROCESSED",
        processedAt: new Date(),
        errorMessage: null,
      },
    });
  },

  async markIgnored(deliveryId: string, reason: string) {
    const db = getDb();
    return db.webhookDelivery.update({
      where: { deliveryId },
      data: {
        status: "IGNORED",
        processedAt: new Date(),
        errorMessage: reason,
      },
    });
  },

  async markFailed(deliveryId: string, errorMessage: string) {
    const db = getDb();
    return db.webhookDelivery.updateMany({
      where: { deliveryId },
      data: {
        status: "FAILED",
        errorMessage: errorMessage.slice(0, 1000),
      },
    });
  },

  async listForWorkspace(workspaceId: string, limit = 20) {
    const db = getDb();
    return db.webhookDelivery.findMany({
      where: { workspaceId },
      orderBy: { receivedAt: "desc" },
      take: limit,
    });
  },
};
