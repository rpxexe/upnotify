import { inngest } from "@/inngest/client";
import { workspaceCreatedEvent } from "@/inngest/events";
import { logger } from "@/lib/logger";

export const workspaceCreatedFunction = inngest.createFunction(
  {
    id: "workspace-created-provisioner",
    name: "Workspace Created Provisioner",
    triggers: [workspaceCreatedEvent],
    retries: 3,
  },
  async ({ event, step }) => {
    await step.run("audit-workspace-provisioned", async () => {
      logger.info("Workspace provisioned via background workflow", {
        event: event.name,
        workspaceId: event.data.workspaceId,
        workspaceSlug: event.data.workspaceSlug,
        userId: event.data.ownerUserId,
      });
    });

    return {
      workspaceId: event.data.workspaceId,
      initialized: true,
    };
  }
);
