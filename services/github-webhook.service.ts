import "server-only";

import { inngest } from "@/inngest/client";
import { getServerEnv } from "@/lib/env";
import { activityRepository } from "@/repositories/activity.repository";
import { repositoryConnectionRepository } from "@/repositories/repository-connection.repository";
import { webhookDeliveryRepository } from "@/repositories/webhook-delivery.repository";
import {
  createGitHubWebhookService,
  type CommitLineStats,
} from "@/services/github-webhook.core";

async function fetchGitHubCommitStats(input: {
  repositoryFullName: string;
  commitSha: string;
}): Promise<CommitLineStats | null> {
  const env = getServerEnv();
  if (!env.GITHUB_API_TOKEN) {
    return null;
  }

  const response = await fetch(
    `https://api.github.com/repos/${input.repositoryFullName}/commits/${input.commitSha}`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${env.GITHUB_API_TOKEN}`,
        "User-Agent": "upnotify-webhook-processor",
      },
      signal: AbortSignal.timeout(5000),
    }
  );

  if (!response.ok) {
    throw new Error(`GitHub API responded with status ${response.status}`);
  }

  const data = (await response.json()) as {
    stats?: { additions?: number; deletions?: number };
  };

  if (
    typeof data.stats?.additions === "number" &&
    typeof data.stats?.deletions === "number"
  ) {
    return {
      additions: data.stats.additions,
      deletions: data.stats.deletions,
    };
  }

  return null;
}

export const githubWebhookService = createGitHubWebhookService({
  getWebhookSecret: () => getServerEnv().GITHUB_WEBHOOK_SECRET,
  repoConnectionRepo: repositoryConnectionRepository,
  deliveryRepo: webhookDeliveryRepository,
  activityRepo: activityRepository,
  sendEvent: (name, data) => inngest.send({ name, data } as never),
  fetchCommitStats: fetchGitHubCommitStats,
});
