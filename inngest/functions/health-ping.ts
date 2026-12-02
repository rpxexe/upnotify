import { inngest } from "@/inngest/client";
import { healthPingEvent } from "@/inngest/events";
import { logger } from "@/lib/logger";

export const healthPingFunction = inngest.createFunction(
  {
    id: "app-health-ping",
    name: "App Health Ping",
    triggers: [healthPingEvent],
    retries: 2,
  },
  async ({ event, step }) => {
    const result = await step.run("record-health-ping", async () => {
      const reason = event.data.reason ?? "manual-dev-ping";
      const requestedAt = event.data.requestedAt ?? new Date().toISOString();

      logger.info("Processed Inngest health ping", {
        event: event.name,
        reason,
        requestedBy: event.data.requestedBy,
        requestedAt,
      });

      return {
        acknowledgedAt: new Date().toISOString(),
        reason,
        requestedAt,
      };
    });

    return result;
  }
);
