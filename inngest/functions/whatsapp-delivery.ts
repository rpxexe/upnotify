import { NonRetriableError } from "inngest";
import { inngest } from "@/inngest/client";
import {
  reportGeneratedEvent,
  whatsappSendRequestedEvent,
} from "@/inngest/events";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { captureException } from "@/lib/observability";
import { WhatsAppProviderError } from "@/lib/whatsapp/provider";
import { reportDeliveryRepository } from "@/repositories/report-delivery.repository";
import { whatsappService } from "@/services/whatsapp.service";

export const handleReportGeneratedWhatsAppFunction = inngest.createFunction(
  {
    id: "whatsapp-enqueue-report-delivery",
    name: "Enqueue WhatsApp Delivery On Report Generated",
    triggers: [reportGeneratedEvent],
    retries: 2,
    concurrency: {
      limit: 2,
      key: "event.data.workspaceId",
      scope: "fn",
    },
  },
  async ({ event, step }) => {
    const result = await step.run(
      "enqueue-whatsapp-destinations",
      async () => {
        return whatsappService.enqueueAutoDeliveryForReport({
          workspaceId: event.data.workspaceId,
          reportId: event.data.reportId,
        });
      }
    );

    return result;
  }
);

export const sendWhatsAppReportFunction = inngest.createFunction(
  {
    id: "whatsapp-send-report-delivery",
    name: "Send WhatsApp EOD Report Delivery",
    triggers: [whatsappSendRequestedEvent],
    retries: 3,
    concurrency: {
      limit: 2,
      key: "event.data.workspaceId",
      scope: "fn",
    },
    onFailure: async ({ event, error }) => {
      const originalEvent = event.data.event as
        | { data?: { workspaceId?: string; deliveryId?: string } }
        | undefined;
      const deliveryId = originalEvent?.data?.deliveryId;
      const workspaceId = originalEvent?.data?.workspaceId;

      if (deliveryId) {
        const existing = await reportDeliveryRepository
          .findById(deliveryId)
          .catch(() => null);
        if (
          existing &&
          existing.status !== "SENT" &&
          existing.status !== "DELIVERED" &&
          existing.status !== "READ"
        ) {
          await reportDeliveryRepository
            .markFailed(deliveryId, {
              errorCode: "RETRY_EXHAUSTED",
              errorMessage: error.message,
              failedAt: new Date(),
            })
            .catch(() => {});
        }
      }

      captureException(error, {
        workspaceId,
        action: "whatsapp-send-report-delivery.onFailure",
      });
      logger.error("WhatsApp report delivery exhausted retries", {
        workspaceId,
        deliveryId,
        err: error,
      });
    },
  },
  async ({ event, step }) => {
    const result = await step.run("dispatch-whatsapp-cloud-message", async () => {
      try {
        return await whatsappService.deliverMessageById(
          event.data.deliveryId
        );
      } catch (error) {
        if (
          error instanceof NotFoundError ||
          error instanceof ValidationError ||
          (error instanceof WhatsAppProviderError && !error.retriable)
        ) {
          throw new NonRetriableError(error.message, { cause: error });
        }
        throw error;
      }
    });

    return result;
  }
);
