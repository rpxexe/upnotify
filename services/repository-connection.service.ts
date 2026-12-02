import "server-only";

import { requireSession } from "@/lib/auth/session";
import { getServerEnv } from "@/lib/env";
import { activityRepository } from "@/repositories/activity.repository";
import { repositoryConnectionRepository } from "@/repositories/repository-connection.repository";
import { webhookDeliveryRepository } from "@/repositories/webhook-delivery.repository";
import { githubWebhookService } from "@/services/github-webhook.service";
import { createRepositoryConnectionService } from "@/services/repository-connection.core";
import { workspaceService } from "@/services/workspace.service";

export type { TestRepositoryWebhookResult } from "@/services/repository-connection.core";

export const repositoryConnectionService = createRepositoryConnectionService({
  requireActiveSession: requireSession,
  requireWorkspaceAccess: workspaceService.requireWorkspaceAccess,
  getWebhookSecret: () => getServerEnv().GITHUB_WEBHOOK_SECRET,
  repoConnectionRepo: repositoryConnectionRepository,
  activityRepo: activityRepository,
  deliveryRepo: webhookDeliveryRepository,
  ingestWebhook: (rawBody, headers) =>
    githubWebhookService.ingestWebhook(rawBody, headers),
});
