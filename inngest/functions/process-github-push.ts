import { NonRetriableError } from "inngest";
import { inngest } from "@/inngest/client";
import { githubPushReceivedEvent } from "@/inngest/events";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { captureException } from "@/lib/observability";
import { webhookDeliveryRepository } from "@/repositories/webhook-delivery.repository";
import { githubWebhookService } from "@/services/github-webhook.service";

export const processGitHubPushFunction = inngest.createFunction(
  {
    id: "process-github-push",
    name: "Process GitHub Push",
    triggers: [githubPushReceivedEvent],
    retries: 4,
    concurrency: {
      limit: 3,
      key: "event.data.workspaceId",
      scope: "fn",
    },
    onFailure: async ({ event, error }) => {
      const originalEvent = event.data.event as
        | { data?: { deliveryId?: string; workspaceId?: string } }
        | undefined;
      const deliveryId = originalEvent?.data?.deliveryId;
      const workspaceId = originalEvent?.data?.workspaceId;
      if (deliveryId) {
        await webhookDeliveryRepository
          .markFailed(deliveryId, error.message)
          .catch(() => {});
      }

      captureException(error, {
        workspaceId,
        action: "process-github-push.onFailure",
      });
      logger.error("GitHub push processing exhausted retries", {
        deliveryId,
        workspaceId,
        err: error,
      });
    },
  },
  async ({ event, step }) => {
    const result = await step.run("persist-github-push-activity", async () => {
      try {
        return await githubWebhookService.processPushDelivery(
          event.data.deliveryId
        );
      } catch (error) {
        if (error instanceof NotFoundError || error instanceof ValidationError) {
          throw new NonRetriableError(error.message, { cause: error });
        }
        throw error;
      }
    });

    return result;
  }
);
