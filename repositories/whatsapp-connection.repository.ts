import "server-only";

import { getDb } from "@/lib/db";
import { ConflictError, NotFoundError } from "@/lib/errors";
import type { WhatsAppDestinationType } from "@/lib/generated/prisma/enums";
import type {
  WhatsAppConnectionRecord,
  WhatsAppDestinationRecord,
} from "@/services/whatsapp.core";

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

export const whatsappConnectionRepository = {
  async findByWorkspaceId(
    workspaceId: string
  ): Promise<WhatsAppConnectionRecord | null> {
    return getDb().whatsAppConnection.findUnique({
      where: { workspaceId },
    });
  },

  async upsertConnection(input: {
    workspaceId: string;
    phoneNumberId: string;
    businessAccountId: string | null;
    displayPhoneNumber: string | null;
    encryptedAccessToken: string;
    tokenLast4: string;
    webhookVerifyTokenHash: string | null;
    isEnabled: boolean;
    autoDeliveryEnabled: boolean;
  }): Promise<WhatsAppConnectionRecord> {
    return getDb().whatsAppConnection.upsert({
      where: { workspaceId: input.workspaceId },
      create: {
        workspaceId: input.workspaceId,
        provider: "meta_cloud",
        phoneNumberId: input.phoneNumberId,
        businessAccountId: input.businessAccountId,
        displayPhoneNumber: input.displayPhoneNumber,
        encryptedAccessToken: input.encryptedAccessToken,
        tokenLast4: input.tokenLast4,
        webhookVerifyTokenHash: input.webhookVerifyTokenHash,
        isEnabled: input.isEnabled,
        autoDeliveryEnabled: input.autoDeliveryEnabled,
      },
      update: {
        phoneNumberId: input.phoneNumberId,
        businessAccountId: input.businessAccountId,
        displayPhoneNumber: input.displayPhoneNumber,
        encryptedAccessToken: input.encryptedAccessToken,
        tokenLast4: input.tokenLast4,
        ...(input.webhookVerifyTokenHash !== null
          ? { webhookVerifyTokenHash: input.webhookVerifyTokenHash }
          : {}),
        isEnabled: input.isEnabled,
        autoDeliveryEnabled: input.autoDeliveryEnabled,
        lastError: null,
      },
    });
  },

  async updateAutoDeliverySettings(
    workspaceId: string,
    input: {
      autoDeliveryEnabled: boolean;
      isEnabled?: boolean;
    }
  ): Promise<WhatsAppConnectionRecord> {
    const existing = await getDb().whatsAppConnection.findUnique({
      where: { workspaceId },
    });
    if (!existing) {
      throw new NotFoundError(
        "Configure a WhatsApp connection before toggling delivery settings."
      );
    }

    return getDb().whatsAppConnection.update({
      where: { workspaceId },
      data: {
        autoDeliveryEnabled: input.autoDeliveryEnabled,
        ...(typeof input.isEnabled === "boolean"
          ? { isEnabled: input.isEnabled }
          : {}),
      },
    });
  },

  async markVerified(workspaceId: string, verifiedAt: Date): Promise<void> {
    await getDb().whatsAppConnection.update({
      where: { workspaceId },
      data: {
        lastVerifiedAt: verifiedAt,
        lastError: null,
      },
    });
  },

  async markError(workspaceId: string, errorMessage: string): Promise<void> {
    await getDb().whatsAppConnection.update({
      where: { workspaceId },
      data: {
        lastError: errorMessage.slice(0, 500),
      },
    });
  },

  async hasMatchingVerifyTokenHash(tokenHash: string): Promise<boolean> {
    const match = await getDb().whatsAppConnection.findFirst({
      where: {
        webhookVerifyTokenHash: tokenHash,
        isEnabled: true,
      },
      select: { id: true },
    });
    return Boolean(match);
  },

  async listDestinations(
    workspaceId: string
  ): Promise<WhatsAppDestinationRecord[]> {
    return getDb().whatsAppDestination.findMany({
      where: { workspaceId },
      orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
    });
  },

  async listActiveDestinations(
    workspaceId: string
  ): Promise<WhatsAppDestinationRecord[]> {
    return getDb().whatsAppDestination.findMany({
      where: { workspaceId, isActive: true },
      orderBy: [{ createdAt: "asc" }],
    });
  },

  async findDestinationById(
    workspaceId: string,
    destinationId: string
  ): Promise<WhatsAppDestinationRecord | null> {
    return getDb().whatsAppDestination.findFirst({
      where: { id: destinationId, workspaceId },
    });
  },

  async createDestination(input: {
    workspaceId: string;
    label: string;
    destinationType: WhatsAppDestinationType;
    recipientValue: string;
    capabilityNotes: string | null;
    isActive: boolean;
  }): Promise<WhatsAppDestinationRecord> {
    try {
      return await getDb().whatsAppDestination.create({
        data: {
          workspaceId: input.workspaceId,
          label: input.label,
          destinationType: input.destinationType,
          recipientValue: input.recipientValue,
          capabilityNotes: input.capabilityNotes,
          isActive: input.isActive,
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictError(
          "This WhatsApp recipient identifier is already registered for the workspace."
        );
      }
      throw error;
    }
  },

  async updateDestinationStatus(
    workspaceId: string,
    destinationId: string,
    isActive: boolean
  ): Promise<WhatsAppDestinationRecord> {
    const existing = await getDb().whatsAppDestination.findFirst({
      where: { id: destinationId, workspaceId },
    });
    if (!existing) {
      throw new NotFoundError("WhatsApp destination not found");
    }

    return getDb().whatsAppDestination.update({
      where: { id: destinationId },
      data: { isActive },
    });
  },

  async deleteDestination(
    workspaceId: string,
    destinationId: string
  ): Promise<void> {
    const deleted = await getDb().whatsAppDestination.deleteMany({
      where: { id: destinationId, workspaceId },
    });
    if (deleted.count === 0) {
      throw new NotFoundError("WhatsApp destination not found");
    }
  },
};
