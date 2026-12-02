import { randomUUID } from "node:crypto";
import type { AuthenticatedSession } from "@/lib/auth/session";
import {
  ConfigurationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import type {
  WebhookDeliveryStatus,
  WorkspaceRole,
} from "@/lib/generated/prisma/enums";
import { signGitHubPayload } from "@/lib/github/signature";
import { logger } from "@/lib/logger";
import { withObservedOperation } from "@/lib/observability";
import type {
  ConnectRepositoryInput,
  TestRepositoryWebhookInput,
} from "@/schemas/github.schema";
import type { IngestWebhookResult } from "@/services/github-webhook.core";

export interface RepositoryConnectionRecord {
  id: string;
  workspaceId: string;
  provider: string;
  externalRepoId: string | null;
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface RepositoryConnectionServiceDeps<
  TActivity = unknown,
  TDelivery extends { workspaceId: string | null } = {
    workspaceId: string | null;
  },
> {
  requireActiveSession: () => Promise<AuthenticatedSession>;
  requireWorkspaceAccess: (
    userId: string,
    workspaceId: string,
    minimumRole: WorkspaceRole
  ) => Promise<{ role: WorkspaceRole }>;
  getWebhookSecret: () => string | undefined;
  repoConnectionRepo: {
    listForWorkspace: (
      workspaceId: string
    ) => Promise<RepositoryConnectionRecord[]>;
    findByIdForWorkspace: (
      workspaceId: string,
      repositoryId: string
    ) => Promise<RepositoryConnectionRecord | null>;
    createForWorkspace: (input: {
      workspaceId: string;
      fullName: string;
      externalRepoId?: string;
      defaultBranch?: string;
    }) => Promise<RepositoryConnectionRecord>;
    deleteForWorkspace: (
      workspaceId: string,
      repositoryId: string
    ) => Promise<{ count: number }>;
  };
  activityRepo: {
    listForWorkspace: (
      workspaceId: string,
      options: { limit: number }
    ) => Promise<TActivity[]>;
  };
  deliveryRepo: {
    listForWorkspace: (
      workspaceId: string,
      limit: number
    ) => Promise<TDelivery[]>;
    findByDeliveryId: (deliveryId: string) => Promise<TDelivery | null>;
  };
  ingestWebhook: (
    rawBody: string,
    headers: Headers | Record<string, string | undefined>
  ) => Promise<IngestWebhookResult>;
}

export interface TestRepositoryWebhookResult {
  deliveryId: string;
  repositoryId: string;
  repositoryFullName: string;
  event: string;
  status: WebhookDeliveryStatus;
  reason?: string;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

export function createRepositoryConnectionService<
  TActivity,
  TDelivery extends { workspaceId: string | null },
>(deps: RepositoryConnectionServiceDeps<TActivity, TDelivery>) {
  return {
    async listWorkspaceActivityOverview(workspaceId: string) {
      const session = await deps.requireActiveSession();
      await deps.requireWorkspaceAccess(
        session.user.id,
        workspaceId,
        "VIEWER"
      );

      const [repositories, activities, deliveries] = await Promise.all([
        deps.repoConnectionRepo.listForWorkspace(workspaceId),
        deps.activityRepo.listForWorkspace(workspaceId, { limit: 25 }),
        deps.deliveryRepo.listForWorkspace(workspaceId, 20),
      ]);

      return { repositories, activities, deliveries };
    },

    async connectRepository(input: ConnectRepositoryInput) {
      const session = await deps.requireActiveSession();
      await deps.requireWorkspaceAccess(
        session.user.id,
        input.workspaceId,
        "ADMIN"
      );

      try {
        return await deps.repoConnectionRepo.createForWorkspace({
          workspaceId: input.workspaceId,
          fullName: input.fullName,
          externalRepoId: input.externalRepoId,
          defaultBranch: input.defaultBranch,
        });
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new ConflictError(
            `Repository "${input.fullName}" is already connected to this workspace.`
          );
        }
        throw error;
      }
    },

    async disconnectRepository(workspaceId: string, repositoryId: string) {
      const session = await deps.requireActiveSession();
      await deps.requireWorkspaceAccess(
        session.user.id,
        workspaceId,
        "ADMIN"
      );

      const deleted = await deps.repoConnectionRepo.deleteForWorkspace(
        workspaceId,
        repositoryId
      );
      if (deleted.count === 0) {
        throw new NotFoundError("Repository connection not found.");
      }
      return { disconnected: true };
    },

    async testRepositoryWebhook(
      input: TestRepositoryWebhookInput
    ): Promise<TestRepositoryWebhookResult> {
      const session = await deps.requireActiveSession();

      return withObservedOperation(
        "github.webhook.test",
        {
          userId: session.user.id,
          workspaceId: input.workspaceId,
          repositoryId: input.repositoryId,
          action: "testRepositoryWebhook",
        },
        async () => {
          await deps.requireWorkspaceAccess(
            session.user.id,
            input.workspaceId,
            "ADMIN"
          );

          const repo = await deps.repoConnectionRepo.findByIdForWorkspace(
            input.workspaceId,
            input.repositoryId
          );
          if (!repo) {
            throw new NotFoundError("Repository connection not found.");
          }

          if (!repo.isActive) {
            throw new ValidationError(
              `Repository "${repo.fullName}" is inactive and cannot receive webhooks.`
            );
          }

          const secret = deps.getWebhookSecret();
          if (!secret) {
            throw new ConfigurationError(
              "GITHUB_WEBHOOK_SECRET is not configured."
            );
          }

          const deliveryId = `test-ping-${randomUUID()}`;
          const parsedExternalId = repo.externalRepoId
            ? Number(repo.externalRepoId)
            : NaN;
          const repoIdValue = repo.externalRepoId
            ? Number.isFinite(parsedExternalId)
              ? parsedExternalId
              : repo.externalRepoId
            : undefined;

          const payload = {
            zen: "Keep it logically awesome.",
            hook_id: 0,
            hook: {
              type: "Repository",
              id: 0,
              name: "web",
              active: true,
              events: ["push"],
              config: {
                content_type: "json",
              },
            },
            repository: {
              ...(repoIdValue !== undefined ? { id: repoIdValue } : {}),
              name: repo.name,
              full_name: repo.fullName,
              default_branch: repo.defaultBranch,
            },
            sender: {
              login: session.user.email,
            },
          };

          const rawBody = JSON.stringify(payload);
          const signature256 = signGitHubPayload(rawBody, secret);

          const result = await deps.ingestWebhook(rawBody, {
            "x-github-event": "ping",
            "x-github-delivery": deliveryId,
            "x-hub-signature-256": signature256,
            "content-type": "application/json",
            "user-agent": "Upnotify-Webhook-Test/1.0",
          });

          const storedDelivery = await deps.deliveryRepo.findByDeliveryId(
            result.deliveryId
          );
          if (
            storedDelivery?.workspaceId &&
            storedDelivery.workspaceId !== input.workspaceId
          ) {
            throw new ConflictError(
              `Webhook ping was verified, but "${repo.fullName}" is currently mapped to an older active connection in another workspace.`
            );
          }

          logger.info("Sent synthetic GitHub ping webhook test", {
            workspaceId: input.workspaceId,
            repositoryId: repo.id,
            repositoryFullName: repo.fullName,
            deliveryId: result.deliveryId,
          });

          return {
            deliveryId: result.deliveryId,
            repositoryId: repo.id,
            repositoryFullName: repo.fullName,
            event: result.event,
            status: result.status,
            reason: result.reason,
          };
        }
      );
    },
  };
}
