import { randomUUID } from "node:crypto";
import type { AuthenticatedSession } from "@/lib/auth/session";
import {
  ConfigurationError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/errors";
import type {
  ReportDeliveryChannel,
  ReportDeliveryKind,
  ReportDeliveryStatus,
  WhatsAppDestinationType,
  WorkspaceRole,
} from "@/lib/generated/prisma/enums";
import { logger } from "@/lib/logger";
import { withObservedOperation } from "@/lib/observability";
import {
  decryptSecret,
  encryptSecret,
  hashVerifyToken,
  maskSecretTail,
  verifyMetaWebhookSignature,
} from "@/lib/security/crypto";
import {
  formatDailyReportForWhatsApp,
  formatWhatsAppTestMessage,
} from "@/lib/whatsapp/formatter";
import {
  WhatsAppProviderError,
  type WhatsAppProvider,
} from "@/lib/whatsapp/provider";
import type { StoredDailyReport } from "@/services/report.core";

export interface WhatsAppConnectionRecord {
  id: string;
  workspaceId: string;
  provider: string;
  businessAccountId: string | null;
  phoneNumberId: string;
  displayPhoneNumber: string | null;
  encryptedAccessToken: string;
  tokenLast4: string;
  webhookVerifyTokenHash: string | null;
  isEnabled: boolean;
  autoDeliveryEnabled: boolean;
  lastVerifiedAt: Date | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface WhatsAppDestinationRecord {
  id: string;
  workspaceId: string;
  label: string;
  destinationType: WhatsAppDestinationType;
  recipientValue: string;
  capabilityNotes: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface ReportDeliveryRecord {
  id: string;
  workspaceId: string;
  reportId: string | null;
  destinationId: string | null;
  channel: ReportDeliveryChannel;
  kind: ReportDeliveryKind;
  status: ReportDeliveryStatus;
  idempotencyKey: string;
  recipientSnapshot: string;
  destinationLabel: string | null;
  messagePreview: string;
  providerMessageId: string | null;
  attempts: number;
  lastAttemptAt: Date | null;
  sentAt: Date | null;
  deliveredAt: Date | null;
  readAt: Date | null;
  failedAt: Date | null;
  errorCode: string | null;
  errorMessage: string | null;
  providerResponse: unknown;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicWhatsAppConnectionDTO {
  id: string;
  workspaceId: string;
  provider: string;
  businessAccountId: string | null;
  phoneNumberId: string;
  displayPhoneNumber: string | null;
  hasAccessToken: boolean;
  tokenLast4: string;
  hasCustomWebhookVerifyToken: boolean;
  isEnabled: boolean;
  autoDeliveryEnabled: boolean;
  lastVerifiedAt: string | null;
  lastError: string | null;
  updatedAt: string;
}

export interface PublicWhatsAppDestinationDTO {
  id: string;
  workspaceId: string;
  label: string;
  destinationType: WhatsAppDestinationType;
  recipientValue: string;
  capabilityNotes: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface PublicReportDeliveryDTO {
  id: string;
  workspaceId: string;
  reportId: string | null;
  destinationId: string | null;
  channel: ReportDeliveryChannel;
  kind: ReportDeliveryKind;
  status: ReportDeliveryStatus;
  idempotencyKey: string;
  recipientSnapshot: string;
  destinationLabel: string | null;
  messagePreview: string;
  providerMessageId: string | null;
  attempts: number;
  lastAttemptAt: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  failedAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export function toPublicConnectionDTO(
  record: WhatsAppConnectionRecord
): PublicWhatsAppConnectionDTO {
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    provider: record.provider,
    businessAccountId: record.businessAccountId,
    phoneNumberId: record.phoneNumberId,
    displayPhoneNumber: record.displayPhoneNumber,
    hasAccessToken: Boolean(record.encryptedAccessToken),
    tokenLast4: record.tokenLast4,
    hasCustomWebhookVerifyToken: Boolean(record.webhookVerifyTokenHash),
    isEnabled: record.isEnabled,
    autoDeliveryEnabled: record.autoDeliveryEnabled,
    lastVerifiedAt: record.lastVerifiedAt
      ? record.lastVerifiedAt.toISOString()
      : null,
    lastError: record.lastError,
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toPublicDestinationDTO(
  record: WhatsAppDestinationRecord
): PublicWhatsAppDestinationDTO {
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    label: record.label,
    destinationType: record.destinationType,
    recipientValue: record.recipientValue,
    capabilityNotes: record.capabilityNotes,
    isActive: record.isActive,
    createdAt: record.createdAt.toISOString(),
  };
}

export function toPublicDeliveryDTO(
  record: ReportDeliveryRecord
): PublicReportDeliveryDTO {
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    reportId: record.reportId,
    destinationId: record.destinationId,
    channel: record.channel,
    kind: record.kind,
    status: record.status,
    idempotencyKey: record.idempotencyKey,
    recipientSnapshot: record.recipientSnapshot,
    destinationLabel: record.destinationLabel,
    messagePreview: record.messagePreview,
    providerMessageId: record.providerMessageId,
    attempts: record.attempts,
    lastAttemptAt: record.lastAttemptAt
      ? record.lastAttemptAt.toISOString()
      : null,
    sentAt: record.sentAt ? record.sentAt.toISOString() : null,
    deliveredAt: record.deliveredAt ? record.deliveredAt.toISOString() : null,
    readAt: record.readAt ? record.readAt.toISOString() : null,
    failedAt: record.failedAt ? record.failedAt.toISOString() : null,
    errorCode: record.errorCode,
    errorMessage: record.errorMessage,
    createdAt: record.createdAt.toISOString(),
  };
}

export interface WhatsAppServiceDeps {
  requireActiveSession: () => Promise<AuthenticatedSession>;
  requireWorkspaceAccess: (
    userId: string,
    workspaceId: string,
    minimumRole: WorkspaceRole
  ) => Promise<{ role: WorkspaceRole }>;
  workspaceRepo: {
    findById: (
      workspaceId: string
    ) => Promise<{ id: string; name: string; slug: string } | null>;
  };
  connectionRepo: {
    findByWorkspaceId: (
      workspaceId: string
    ) => Promise<WhatsAppConnectionRecord | null>;
    upsertConnection: (input: {
      workspaceId: string;
      phoneNumberId: string;
      businessAccountId: string | null;
      displayPhoneNumber: string | null;
      encryptedAccessToken: string;
      tokenLast4: string;
      webhookVerifyTokenHash: string | null;
      isEnabled: boolean;
      autoDeliveryEnabled: boolean;
    }) => Promise<WhatsAppConnectionRecord>;
    updateAutoDeliverySettings: (
      workspaceId: string,
      input: {
        autoDeliveryEnabled: boolean;
        isEnabled?: boolean;
      }
    ) => Promise<WhatsAppConnectionRecord>;
    markVerified: (workspaceId: string, verifiedAt: Date) => Promise<void>;
    markError: (workspaceId: string, errorMessage: string) => Promise<void>;
    hasMatchingVerifyTokenHash: (tokenHash: string) => Promise<boolean>;
    listDestinations: (
      workspaceId: string
    ) => Promise<WhatsAppDestinationRecord[]>;
    listActiveDestinations: (
      workspaceId: string
    ) => Promise<WhatsAppDestinationRecord[]>;
    findDestinationById: (
      workspaceId: string,
      destinationId: string
    ) => Promise<WhatsAppDestinationRecord | null>;
    createDestination: (input: {
      workspaceId: string;
      label: string;
      destinationType: WhatsAppDestinationType;
      recipientValue: string;
      capabilityNotes: string | null;
      isActive: boolean;
    }) => Promise<WhatsAppDestinationRecord>;
    updateDestinationStatus: (
      workspaceId: string,
      destinationId: string,
      isActive: boolean
    ) => Promise<WhatsAppDestinationRecord>;
    deleteDestination: (
      workspaceId: string,
      destinationId: string
    ) => Promise<void>;
  };
  reportRepo: {
    findByIdForWorkspace: (
      workspaceId: string,
      reportId: string
    ) => Promise<StoredDailyReport | null>;
  };
  deliveryRepo: {
    findById: (deliveryId: string) => Promise<ReportDeliveryRecord | null>;
    findByIdempotencyKey: (
      workspaceId: string,
      idempotencyKey: string
    ) => Promise<ReportDeliveryRecord | null>;
    createOrGetIdempotent: (input: {
      workspaceId: string;
      reportId: string | null;
      destinationId: string | null;
      kind: ReportDeliveryKind;
      idempotencyKey: string;
      recipientSnapshot: string;
      destinationLabel: string | null;
      messagePreview: string;
      status?: ReportDeliveryStatus;
    }) => Promise<{ delivery: ReportDeliveryRecord; created: boolean }>;
    markSending: (deliveryId: string) => Promise<ReportDeliveryRecord>;
    markSent: (
      deliveryId: string,
      input: {
        providerMessageId: string;
        providerResponse: Record<string, unknown>;
        sentAt: Date;
      }
    ) => Promise<ReportDeliveryRecord>;
    markSkipped: (
      deliveryId: string,
      reason: string
    ) => Promise<ReportDeliveryRecord>;
    markFailed: (
      deliveryId: string,
      input: {
        errorCode: string | null;
        errorMessage: string;
        providerResponse?: Record<string, unknown> | null;
        failedAt: Date;
      }
    ) => Promise<ReportDeliveryRecord>;
    applyWebhookStatus: (input: {
      providerMessageId: string;
      status: "SENT" | "DELIVERED" | "READ" | "FAILED";
      timestamp: Date;
      errorCode: string | null;
      errorMessage: string | null;
      providerResponse: Record<string, unknown>;
    }) => Promise<ReportDeliveryRecord | null>;
    listRecentForWorkspace: (
      workspaceId: string,
      limit?: number
    ) => Promise<ReportDeliveryRecord[]>;
    listForReport: (
      workspaceId: string,
      reportId: string
    ) => Promise<ReportDeliveryRecord[]>;
  };
  provider: WhatsAppProvider;
  sendEvent: (name: string, data: Record<string, unknown>) => Promise<unknown>;
  encryptionSecret?: string;
  webhookVerifyToken?: string;
  metaAppSecret?: string;
  now?: () => Date;
}

interface MetaStatusEntry {
  id?: string;
  status?: string;
  timestamp?: string;
  recipient_id?: string;
  errors?: Array<{
    code?: number;
    title?: string;
    message?: string;
  }>;
}

export function createWhatsAppService(deps: WhatsAppServiceDeps) {
  const getNow = () => (deps.now ? deps.now() : new Date());

  async function deliverMessageById(deliveryId: string): Promise<{
    sent: boolean;
    duplicate: boolean;
    skipped: boolean;
    status: ReportDeliveryStatus;
    providerMessageId: string | null;
    errorMessage: string | null;
  }> {
    return withObservedOperation(
      "whatsapp.delivery.send",
      { action: "deliverMessageById" },
      async () => {
        const delivery = await deps.deliveryRepo.findById(deliveryId);
        if (!delivery) {
          throw new NotFoundError("Report delivery record not found");
        }

        // Idempotency guard: never re-send already delivered/sent records or records with providerMessageId
        if (
          delivery.status === "SENT" ||
          delivery.status === "DELIVERED" ||
          delivery.status === "READ" ||
          Boolean(delivery.providerMessageId)
        ) {
          logger.info("Skipping duplicate WhatsApp delivery attempt", {
            workspaceId: delivery.workspaceId,
            deliveryId: delivery.id,
            status: delivery.status,
          });
          return {
            sent: false,
            duplicate: true,
            skipped: false,
            status: delivery.status,
            providerMessageId: delivery.providerMessageId,
            errorMessage: null,
          };
        }

        const connection = await deps.connectionRepo.findByWorkspaceId(
          delivery.workspaceId
        );
        if (!connection || !connection.isEnabled) {
          const reason = !connection
            ? "WhatsApp connection is not configured."
            : "WhatsApp integration is disabled for this workspace.";
          const skipped = await deps.deliveryRepo.markSkipped(
            delivery.id,
            reason
          );
          return {
            sent: false,
            duplicate: false,
            skipped: true,
            status: skipped.status,
            providerMessageId: null,
            errorMessage: reason,
          };
        }

        const destination = delivery.destinationId
          ? await deps.connectionRepo.findDestinationById(
              delivery.workspaceId,
              delivery.destinationId
            )
          : null;

        if (!destination || !destination.isActive) {
          const reason = !destination
            ? "WhatsApp destination no longer exists."
            : "WhatsApp destination is paused.";
          const skipped = await deps.deliveryRepo.markSkipped(
            delivery.id,
            reason
          );
          return {
            sent: false,
            duplicate: false,
            skipped: true,
            status: skipped.status,
            providerMessageId: null,
            errorMessage: reason,
          };
        }

        const accessToken = decryptSecret(
          connection.encryptedAccessToken,
          deps.encryptionSecret
        );

        await deps.deliveryRepo.markSending(delivery.id);

        try {
          const result = await deps.provider.sendTextMessage({
            phoneNumberId: connection.phoneNumberId,
            accessToken,
            recipientValue: destination.recipientValue,
            destinationType: destination.destinationType,
            body: delivery.messagePreview,
            idempotencyKey: delivery.idempotencyKey,
          });

          const sentAt = getNow();
          const saved = await deps.deliveryRepo.markSent(delivery.id, {
            providerMessageId: result.providerMessageId,
            providerResponse: result.rawResponse,
            sentAt,
          });
          await deps.connectionRepo.markVerified(delivery.workspaceId, sentAt);

          logger.info("WhatsApp report message dispatched", {
            workspaceId: delivery.workspaceId,
            deliveryId: delivery.id,
            kind: delivery.kind,
            providerMessageId: result.providerMessageId,
          });

          return {
            sent: true,
            duplicate: false,
            skipped: false,
            status: saved.status,
            providerMessageId: saved.providerMessageId,
            errorMessage: null,
          };
        } catch (error) {
          const errorCode =
            error instanceof WhatsAppProviderError
              ? error.code
              : "DELIVERY_ERROR";
          const errorMessage =
            error instanceof Error
              ? error.message
              : "WhatsApp delivery failed";

          await deps.deliveryRepo.markFailed(delivery.id, {
            errorCode,
            errorMessage,
            failedAt: getNow(),
          });
          await deps.connectionRepo.markError(
            delivery.workspaceId,
            errorMessage
          );

          logger.warn("WhatsApp delivery failed", {
            workspaceId: delivery.workspaceId,
            deliveryId: delivery.id,
            errorCode,
            err: error,
          });

          throw error;
        }
      }
    );
  }

  return {
    deliverMessageById,

    async getWorkspaceConfig(workspaceId: string) {
      const session = await deps.requireActiveSession();
      await deps.requireWorkspaceAccess(
        session.user.id,
        workspaceId,
        "VIEWER"
      );

      const [connection, destinations, recentDeliveries] = await Promise.all([
        deps.connectionRepo.findByWorkspaceId(workspaceId),
        deps.connectionRepo.listDestinations(workspaceId),
        deps.deliveryRepo.listRecentForWorkspace(workspaceId, 20),
      ]);

      return {
        connection: connection ? toPublicConnectionDTO(connection) : null,
        destinations: destinations.map(toPublicDestinationDTO),
        recentDeliveries: recentDeliveries.map(toPublicDeliveryDTO),
      };
    },

    async listReportDeliveries(workspaceId: string, reportId: string) {
      const session = await deps.requireActiveSession();
      await deps.requireWorkspaceAccess(
        session.user.id,
        workspaceId,
        "VIEWER"
      );

      const rows = await deps.deliveryRepo.listForReport(workspaceId, reportId);
      return rows.map(toPublicDeliveryDTO);
    },

    async upsertConnection(input: {
      workspaceId: string;
      phoneNumberId: string;
      businessAccountId?: string;
      displayPhoneNumber?: string;
      accessToken?: string;
      webhookVerifyToken?: string;
      isEnabled: boolean;
      autoDeliveryEnabled: boolean;
    }) {
      const session = await deps.requireActiveSession();
      await deps.requireWorkspaceAccess(
        session.user.id,
        input.workspaceId,
        "ADMIN"
      );

      const existing = await deps.connectionRepo.findByWorkspaceId(
        input.workspaceId
      );

      let encryptedAccessToken: string;
      let tokenLast4: string;

      if (input.accessToken) {
        if (input.accessToken.length < 10) {
          throw new ValidationError(
            "WhatsApp access token must be at least 10 characters."
          );
        }
        encryptedAccessToken = encryptSecret(
          input.accessToken,
          deps.encryptionSecret
        );
        tokenLast4 = maskSecretTail(input.accessToken);
      } else if (existing) {
        encryptedAccessToken = existing.encryptedAccessToken;
        tokenLast4 = existing.tokenLast4;
      } else {
        throw new ValidationError(
          "WhatsApp access token is required for initial setup."
        );
      }

      const webhookVerifyTokenHash = input.webhookVerifyToken
        ? hashVerifyToken(input.webhookVerifyToken)
        : existing?.webhookVerifyTokenHash ?? null;

      const saved = await deps.connectionRepo.upsertConnection({
        workspaceId: input.workspaceId,
        phoneNumberId: input.phoneNumberId,
        businessAccountId: input.businessAccountId ?? null,
        displayPhoneNumber: input.displayPhoneNumber ?? null,
        encryptedAccessToken,
        tokenLast4,
        webhookVerifyTokenHash,
        isEnabled: input.isEnabled,
        autoDeliveryEnabled: input.autoDeliveryEnabled,
      });

      logger.info("Saved WhatsApp connection configuration", {
        workspaceId: input.workspaceId,
        userId: session.user.id,
        isEnabled: saved.isEnabled,
        autoDeliveryEnabled: saved.autoDeliveryEnabled,
      });

      return toPublicConnectionDTO(saved);
    },

    async toggleAutoDelivery(input: {
      workspaceId: string;
      autoDeliveryEnabled: boolean;
      isEnabled?: boolean;
    }) {
      const session = await deps.requireActiveSession();
      await deps.requireWorkspaceAccess(
        session.user.id,
        input.workspaceId,
        "ADMIN"
      );

      const updated = await deps.connectionRepo.updateAutoDeliverySettings(
        input.workspaceId,
        {
          autoDeliveryEnabled: input.autoDeliveryEnabled,
          isEnabled: input.isEnabled,
        }
      );

      return toPublicConnectionDTO(updated);
    },

    async createDestination(input: {
      workspaceId: string;
      label: string;
      destinationType: WhatsAppDestinationType;
      recipientValue: string;
      capabilityNotes?: string;
      isActive: boolean;
    }) {
      const session = await deps.requireActiveSession();
      await deps.requireWorkspaceAccess(
        session.user.id,
        input.workspaceId,
        "ADMIN"
      );

      if (input.destinationType === "PHONE_NUMBER") {
        const digits = input.recipientValue.replace(/[\s\-()+]/g, "");
        if (!/^\d{7,15}$/.test(digits)) {
          throw new ValidationError(
            "Phone number destination must use 7-15 digits in E.164 format (e.g. +15551234567)."
          );
        }
      }

      const created = await deps.connectionRepo.createDestination({
        workspaceId: input.workspaceId,
        label: input.label,
        destinationType: input.destinationType,
        recipientValue: input.recipientValue.trim(),
        capabilityNotes: input.capabilityNotes ?? null,
        isActive: input.isActive,
      });

      return toPublicDestinationDTO(created);
    },

    async toggleDestination(input: {
      workspaceId: string;
      destinationId: string;
      isActive: boolean;
    }) {
      const session = await deps.requireActiveSession();
      await deps.requireWorkspaceAccess(
        session.user.id,
        input.workspaceId,
        "ADMIN"
      );

      const updated = await deps.connectionRepo.updateDestinationStatus(
        input.workspaceId,
        input.destinationId,
        input.isActive
      );
      return toPublicDestinationDTO(updated);
    },

    async deleteDestination(input: {
      workspaceId: string;
      destinationId: string;
    }) {
      const session = await deps.requireActiveSession();
      await deps.requireWorkspaceAccess(
        session.user.id,
        input.workspaceId,
        "ADMIN"
      );

      await deps.connectionRepo.deleteDestination(
        input.workspaceId,
        input.destinationId
      );
    },

    async sendTestMessage(input: {
      workspaceId: string;
      destinationId: string;
      customMessage?: string;
    }) {
      const session = await deps.requireActiveSession();
      await deps.requireWorkspaceAccess(
        session.user.id,
        input.workspaceId,
        "ADMIN"
      );

      const [workspace, connection, destination] = await Promise.all([
        deps.workspaceRepo.findById(input.workspaceId),
        deps.connectionRepo.findByWorkspaceId(input.workspaceId),
        deps.connectionRepo.findDestinationById(
          input.workspaceId,
          input.destinationId
        ),
      ]);

      if (!workspace) {
        throw new NotFoundError("Workspace not found");
      }
      if (!connection || !connection.isEnabled) {
        throw new ValidationError(
          "Save and enable your WhatsApp connection before sending a test message."
        );
      }
      if (!destination || !destination.isActive) {
        throw new ValidationError(
          "Select an active WhatsApp destination for test verification."
        );
      }

      const preview = formatWhatsAppTestMessage({
        workspaceName: workspace.name,
        destinationLabel: destination.label,
        customMessage: input.customMessage,
        sentAt: getNow(),
      });

      const { delivery } = await deps.deliveryRepo.createOrGetIdempotent({
        workspaceId: input.workspaceId,
        reportId: null,
        destinationId: destination.id,
        kind: "TEST_MESSAGE",
        idempotencyKey: `test:${destination.id}:${randomUUID()}`,
        recipientSnapshot: destination.recipientValue,
        destinationLabel: destination.label,
        messagePreview: preview,
      });

      await deliverMessageById(delivery.id);
      const refreshed = await deps.deliveryRepo.findById(delivery.id);
      return toPublicDeliveryDTO(refreshed ?? delivery);
    },

    async enqueueAutoDeliveryForReport(input: {
      workspaceId: string;
      reportId: string;
    }): Promise<{
      enqueued: number;
      duplicateSkipped: number;
      skippedReason: string | null;
      deliveryIds: string[];
    }> {
      const [workspace, connection, report] = await Promise.all([
        deps.workspaceRepo.findById(input.workspaceId),
        deps.connectionRepo.findByWorkspaceId(input.workspaceId),
        deps.reportRepo.findByIdForWorkspace(input.workspaceId, input.reportId),
      ]);

      if (!workspace || !report) {
        return {
          enqueued: 0,
          duplicateSkipped: 0,
          skippedReason: "Workspace or report not found",
          deliveryIds: [],
        };
      }

      if (report.status !== "GENERATED") {
        return {
          enqueued: 0,
          duplicateSkipped: 0,
          skippedReason: `Report status is ${report.status}`,
          deliveryIds: [],
        };
      }

      if (!connection || !connection.isEnabled) {
        return {
          enqueued: 0,
          duplicateSkipped: 0,
          skippedReason: "WhatsApp connection disabled or not configured",
          deliveryIds: [],
        };
      }

      if (!connection.autoDeliveryEnabled) {
        return {
          enqueued: 0,
          duplicateSkipped: 0,
          skippedReason: "Automatic WhatsApp delivery is disabled",
          deliveryIds: [],
        };
      }

      const destinations = await deps.connectionRepo.listActiveDestinations(
        input.workspaceId
      );
      if (destinations.length === 0) {
        return {
          enqueued: 0,
          duplicateSkipped: 0,
          skippedReason: "No active WhatsApp destinations configured",
          deliveryIds: [],
        };
      }

      const messageBody = formatDailyReportForWhatsApp({
        workspaceName: workspace.name,
        reportDate: report.reportDate,
        timezone: report.timezone,
        summary: report.summary,
        activityCount: report.activityCount,
        commitCount: report.commitCount,
        manualEntryCount: report.manualEntryCount,
        generationCount: report.generationCount,
        items: (report.items ?? []).map((item) => ({
          section: item.section,
          title: item.title,
          description: item.description,
          repositoryFullName: item.repositoryFullName,
          commitCount: item.commitCount,
          activityCount: item.activityCount,
        })),
      });

      let enqueued = 0;
      let duplicateSkipped = 0;
      const deliveryIds: string[] = [];

      for (const destination of destinations) {
        const idempotencyKey = `auto:${report.id}:v${report.generationCount}:dest:${destination.id}`;
        const { delivery, created } =
          await deps.deliveryRepo.createOrGetIdempotent({
            workspaceId: workspace.id,
            reportId: report.id,
            destinationId: destination.id,
            kind: "DAILY_REPORT",
            idempotencyKey,
            recipientSnapshot: destination.recipientValue,
            destinationLabel: destination.label,
            messagePreview: messageBody,
          });

        if (!created && delivery.status !== "QUEUED") {
          duplicateSkipped += 1;
          continue;
        }

        await deps.sendEvent("whatsapp/send.requested", {
          workspaceId: workspace.id,
          deliveryId: delivery.id,
          reportId: report.id,
          destinationId: destination.id,
          idempotencyKey,
        });

        enqueued += 1;
        deliveryIds.push(delivery.id);
      }

      return {
        enqueued,
        duplicateSkipped,
        skippedReason: null,
        deliveryIds,
      };
    },

    async requestManualReportDelivery(input: {
      workspaceId: string;
      reportId: string;
      destinationIds?: string[];
    }) {
      const session = await deps.requireActiveSession();
      await deps.requireWorkspaceAccess(
        session.user.id,
        input.workspaceId,
        "MEMBER"
      );

      const [workspace, connection, report, activeDestinations] =
        await Promise.all([
          deps.workspaceRepo.findById(input.workspaceId),
          deps.connectionRepo.findByWorkspaceId(input.workspaceId),
          deps.reportRepo.findByIdForWorkspace(
            input.workspaceId,
            input.reportId
          ),
          deps.connectionRepo.listActiveDestinations(input.workspaceId),
        ]);

      if (!workspace || !report) {
        throw new NotFoundError("Report not found");
      }
      if (report.status !== "GENERATED") {
        throw new ValidationError(
          "Only completed reports can be delivered to WhatsApp."
        );
      }
      if (!connection || !connection.isEnabled) {
        throw new ValidationError(
          "Configure and enable WhatsApp integration in Settings before sending reports."
        );
      }

      const targets =
        input.destinationIds && input.destinationIds.length > 0
          ? activeDestinations.filter((d) =>
              input.destinationIds?.includes(d.id)
            )
          : activeDestinations;

      if (targets.length === 0) {
        throw new ValidationError(
          "No active WhatsApp destinations are configured."
        );
      }

      const messageBody = formatDailyReportForWhatsApp({
        workspaceName: workspace.name,
        reportDate: report.reportDate,
        timezone: report.timezone,
        summary: report.summary,
        activityCount: report.activityCount,
        commitCount: report.commitCount,
        manualEntryCount: report.manualEntryCount,
        generationCount: report.generationCount,
        items: (report.items ?? []).map((item) => ({
          section: item.section,
          title: item.title,
          description: item.description,
          repositoryFullName: item.repositoryFullName,
          commitCount: item.commitCount,
          activityCount: item.activityCount,
        })),
      });

      const deliveries: PublicReportDeliveryDTO[] = [];

      for (const destination of targets) {
        const idempotencyKey = `manual:${report.id}:v${report.generationCount}:dest:${destination.id}:${randomUUID()}`;
        const { delivery } = await deps.deliveryRepo.createOrGetIdempotent({
          workspaceId: workspace.id,
          reportId: report.id,
          destinationId: destination.id,
          kind: "DAILY_REPORT",
          idempotencyKey,
          recipientSnapshot: destination.recipientValue,
          destinationLabel: destination.label,
          messagePreview: messageBody,
        });

        await deps.sendEvent("whatsapp/send.requested", {
          workspaceId: workspace.id,
          deliveryId: delivery.id,
          reportId: report.id,
          destinationId: destination.id,
          idempotencyKey,
        });

        deliveries.push(toPublicDeliveryDTO(delivery));
      }

      return {
        queuedCount: deliveries.length,
        deliveries,
      };
    },

    async verifyWebhookChallenge(input: {
      mode: string | null;
      verifyToken: string | null;
      challenge: string | null;
    }): Promise<string> {
      if (input.mode !== "subscribe" || !input.verifyToken || !input.challenge) {
        throw new ValidationError("Invalid Meta webhook verification parameters.");
      }

      const envToken =
        deps.webhookVerifyToken ?? process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
      if (envToken && input.verifyToken === envToken) {
        return input.challenge;
      }

      const matchedWorkspaceToken =
        await deps.connectionRepo.hasMatchingVerifyTokenHash(
          hashVerifyToken(input.verifyToken)
        );
      if (matchedWorkspaceToken) {
        return input.challenge;
      }

      throw new ForbiddenError("Invalid WhatsApp webhook verify token.");
    },

    async processStatusWebhook(
      rawBody: string,
      signatureHeader: string | null
    ): Promise<{ updatedCount: number; ignoredCount: number }> {
      const appSecret = deps.metaAppSecret ?? process.env.META_APP_SECRET;
      if (!appSecret && process.env.NODE_ENV === "production") {
        throw new ConfigurationError(
          "META_APP_SECRET must be configured in production to verify Meta WhatsApp webhooks."
        );
      }
      if (appSecret) {
        const valid = verifyMetaWebhookSignature(
          rawBody,
          signatureHeader,
          appSecret
        );
        if (!valid) {
          throw new UnauthorizedError(
            "Invalid Meta WhatsApp webhook signature."
          );
        }
      }

      let payload: unknown;
      try {
        payload = JSON.parse(rawBody);
      } catch {
        throw new ValidationError("Malformed JSON in WhatsApp webhook payload.");
      }

      const entries =
        payload &&
        typeof payload === "object" &&
        "entry" in payload &&
        Array.isArray((payload as { entry?: unknown }).entry)
          ? (payload as { entry: unknown[] }).entry
          : [];

      let updatedCount = 0;
      let ignoredCount = 0;

      for (const entry of entries) {
        const changes =
          entry &&
          typeof entry === "object" &&
          "changes" in entry &&
          Array.isArray((entry as { changes?: unknown }).changes)
            ? (entry as { changes: unknown[] }).changes
            : [];

        for (const change of changes) {
          const value =
            change && typeof change === "object" && "value" in change
              ? (change as { value?: { statuses?: MetaStatusEntry[] } }).value
              : undefined;
          const statuses = Array.isArray(value?.statuses)
            ? value.statuses
            : [];

          for (const statusEntry of statuses) {
            const messageId = statusEntry.id;
            const rawStatus = statusEntry.status?.toLowerCase();
            if (!messageId || !rawStatus) {
              ignoredCount += 1;
              continue;
            }

            let mappedStatus: "SENT" | "DELIVERED" | "READ" | "FAILED" | null =
              null;
            if (rawStatus === "sent") mappedStatus = "SENT";
            else if (rawStatus === "delivered") mappedStatus = "DELIVERED";
            else if (rawStatus === "read") mappedStatus = "READ";
            else if (rawStatus === "failed") mappedStatus = "FAILED";

            if (!mappedStatus) {
              ignoredCount += 1;
              continue;
            }

            const epochSeconds = Number(statusEntry.timestamp);
            const timestamp =
              Number.isFinite(epochSeconds) && epochSeconds > 0
                ? new Date(epochSeconds * 1000)
                : getNow();

            const firstErr = statusEntry.errors?.[0];
            const errorCode = firstErr?.code ? String(firstErr.code) : null;
            const errorMessage =
              firstErr?.message ?? firstErr?.title ?? null;

            const updated = await deps.deliveryRepo.applyWebhookStatus({
              providerMessageId: messageId,
              status: mappedStatus,
              timestamp,
              errorCode,
              errorMessage,
              providerResponse: {
                webhookStatus: rawStatus,
                recipientId: statusEntry.recipient_id ?? null,
                errorCode,
              },
            });

            if (updated) {
              updatedCount += 1;
            } else {
              ignoredCount += 1;
            }
          }
        }
      }

      return { updatedCount, ignoredCount };
    },
  };
}
