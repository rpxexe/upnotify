import {
  formatWorkDate,
  summarizeGitHubCommit,
} from "@/lib/activity/summarizer";
import {
  ConfigurationError,
  ExternalServiceError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/errors";
import {
  hashWebhookPayload,
  verifyGitHubSignature,
} from "@/lib/github/signature";
import type { WebhookDeliveryStatus } from "@/lib/generated/prisma/enums";
import { logger } from "@/lib/logger";
import { withObservedOperation } from "@/lib/observability";
import {
  extractBranchFromRef,
  githubPushPayloadSchema,
  githubWebhookHeadersSchema,
  type GitHubPushCommit,
  type GitHubPushPayload,
} from "@/schemas/github.schema";
import type { UpsertGitHubPushActivityInput } from "@/repositories/activity.repository";
import type { CreateWebhookDeliveryInput } from "@/repositories/webhook-delivery.repository";

export interface StoredRepositoryMapping {
  id: string;
  workspaceId: string;
  fullName: string;
  externalRepoId: string | null;
  isActive: boolean;
}

export interface StoredWebhookDelivery {
  id: string;
  deliveryId: string;
  eventName: string;
  status: WebhookDeliveryStatus;
  workspaceId: string | null;
  repositoryId: string | null;
  repositoryFullName: string | null;
  headers: unknown;
  payload: unknown;
  attempts: number;
}

export interface CommitLineStats {
  additions: number;
  deletions: number;
}

export interface GitHubWebhookServiceDeps {
  getWebhookSecret: () => string | undefined;
  repoConnectionRepo: {
    findActiveMapping: (input: {
      externalRepoId?: string;
      fullName: string;
    }) => Promise<StoredRepositoryMapping | null>;
    findByIdForWorkspace: (
      workspaceId: string,
      repositoryId: string
    ) => Promise<StoredRepositoryMapping | null>;
  };
  deliveryRepo: {
    findByDeliveryId: (
      deliveryId: string
    ) => Promise<StoredWebhookDelivery | null>;
    createIdempotent: (
      input: CreateWebhookDeliveryInput
    ) => Promise<{ created: boolean; delivery: StoredWebhookDelivery }>;
    markProcessing: (deliveryId: string) => Promise<unknown>;
    markProcessed: (deliveryId: string) => Promise<unknown>;
    markIgnored: (deliveryId: string, reason: string) => Promise<unknown>;
    markFailed: (deliveryId: string, errorMessage: string) => Promise<unknown>;
  };
  activityRepo: {
    upsertGitHubPush: (
      input: UpsertGitHubPushActivityInput
    ) => Promise<{ id: string }>;
  };
  sendEvent: (name: string, data: Record<string, unknown>) => Promise<unknown>;
  fetchCommitStats?: (input: {
    repositoryFullName: string;
    commitSha: string;
  }) => Promise<CommitLineStats | null>;
}

export interface IngestWebhookResult {
  accepted: boolean;
  duplicate: boolean;
  deliveryId: string;
  event: string;
  status: WebhookDeliveryStatus;
  reason?: string;
}

function getHeader(
  headers: Headers | Record<string, string | undefined>,
  name: string
): string | undefined {
  if (headers instanceof Headers) {
    return headers.get(name) ?? undefined;
  }
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) {
      return value;
    }
  }
  return undefined;
}

function buildSafeHeadersSnapshot(
  headers: Headers | Record<string, string | undefined>
): Record<string, string> {
  const keys = [
    "x-github-event",
    "x-github-delivery",
    "x-github-hook-id",
    "x-github-hook-installation-target-id",
    "x-github-hook-installation-target-type",
    "user-agent",
    "content-type",
  ];
  const snapshot: Record<string, string> = {};
  for (const key of keys) {
    const val = getHeader(headers, key);
    if (val) snapshot[key] = val;
  }
  return snapshot;
}

function buildChangedFiles(commit: GitHubPushCommit) {
  const added = [...new Set(commit.added)];
  const modified = [...new Set(commit.modified)];
  const removed = [...new Set(commit.removed)];
  const all = [...new Set([...added, ...modified, ...removed])];

  return {
    added,
    modified,
    removed,
    all,
  };
}

export function createGitHubWebhookService(deps: GitHubWebhookServiceDeps) {
  return {
    async ingestWebhook(
      rawBody: string,
      rawHeaders: Headers | Record<string, string | undefined>
    ): Promise<IngestWebhookResult> {
      return withObservedOperation(
        "github.webhook.ingest",
        { action: "ingestGitHubWebhook" },
        async () => {
          const secret = deps.getWebhookSecret();
          if (!secret) {
            throw new ConfigurationError(
              "GITHUB_WEBHOOK_SECRET is not configured."
            );
          }

          const headerParse = githubWebhookHeadersSchema.safeParse({
            event: getHeader(rawHeaders, "x-github-event"),
            deliveryId: getHeader(rawHeaders, "x-github-delivery"),
            signature256: getHeader(rawHeaders, "x-hub-signature-256"),
            hookId: getHeader(rawHeaders, "x-github-hook-id"),
            hookInstallationTargetId: getHeader(
              rawHeaders,
              "x-github-hook-installation-target-id"
            ),
            hookInstallationTargetType: getHeader(
              rawHeaders,
              "x-github-hook-installation-target-type"
            ),
          });

          if (!headerParse.success) {
            throw new ValidationError(
              headerParse.error.issues[0]?.message ??
                "Invalid GitHub webhook headers"
            );
          }

          const headers = headerParse.data;
          const signatureValid = verifyGitHubSignature(
            rawBody,
            headers.signature256,
            secret
          );

          if (!signatureValid) {
            throw new UnauthorizedError("Invalid GitHub webhook signature.");
          }

          const payloadHash = hashWebhookPayload(rawBody);
          const safeHeaders = buildSafeHeadersSnapshot(rawHeaders);

          // Idempotency fast-path: ignore duplicate X-GitHub-Delivery before parsing/dispatching
          const existing = await deps.deliveryRepo.findByDeliveryId(
            headers.deliveryId
          );
          if (existing) {
            logger.info("Duplicate GitHub webhook delivery ignored", {
              event: headers.event,
              deliveryId: headers.deliveryId,
              status: existing.status,
            });
            return {
              accepted: true,
              duplicate: true,
              deliveryId: headers.deliveryId,
              event: existing.eventName,
              status: existing.status,
              reason: "DUPLICATE_DELIVERY",
            };
          }

          let parsedJson: unknown;
          try {
            parsedJson = JSON.parse(rawBody);
          } catch {
            await deps.deliveryRepo.createIdempotent({
              deliveryId: headers.deliveryId,
              eventName: headers.event,
              signature256: headers.signature256,
              status: "FAILED",
              payloadHash,
              headers: safeHeaders,
              payload: { malformed: true, payloadHash },
              errorMessage: "Malformed JSON payload",
            });
            throw new ValidationError("Malformed JSON webhook payload.");
          }

          const payloadObj =
            typeof parsedJson === "object" && parsedJson !== null
              ? (parsedJson as Record<string, unknown>)
              : {};
          const action =
            typeof payloadObj.action === "string" ? payloadObj.action : null;

          const rawRepo =
            typeof payloadObj.repository === "object" &&
            payloadObj.repository !== null
              ? (payloadObj.repository as Record<string, unknown>)
              : null;
          const rawRepoFullName =
            typeof rawRepo?.full_name === "string"
              ? rawRepo.full_name.trim().toLowerCase()
              : null;
          const rawRepoExternalId =
            typeof rawRepo?.id === "number" || typeof rawRepo?.id === "string"
              ? String(rawRepo.id)
              : undefined;

          // Handle GitHub ping event
          if (headers.event === "ping") {
            const pingMapping =
              rawRepoFullName || rawRepoExternalId
                ? await deps.repoConnectionRepo.findActiveMapping({
                    externalRepoId: rawRepoExternalId,
                    fullName: rawRepoFullName ?? "",
                  })
                : null;

            const created = await deps.deliveryRepo.createIdempotent({
              deliveryId: headers.deliveryId,
              eventName: headers.event,
              action,
              signature256: headers.signature256,
              status: "IGNORED",
              workspaceId: pingMapping?.workspaceId ?? null,
              repositoryId: pingMapping?.id ?? null,
              repositoryFullName:
                pingMapping?.fullName ?? rawRepoFullName ?? null,
              payloadHash,
              headers: safeHeaders,
              payload: payloadObj,
              errorMessage: "GitHub ping event acknowledged",
              processedAt: new Date(),
            });

            return {
              accepted: true,
              duplicate: !created.created,
              deliveryId: headers.deliveryId,
              event: headers.event,
              status: created.delivery.status,
              reason: "PING_ACKNOWLEDGED",
            };
          }

          // Unsupported event types are durably logged and acknowledged cleanly
          if (headers.event !== "push") {
            const eventMapping =
              rawRepoFullName || rawRepoExternalId
                ? await deps.repoConnectionRepo.findActiveMapping({
                    externalRepoId: rawRepoExternalId,
                    fullName: rawRepoFullName ?? "",
                  })
                : null;

            const created = await deps.deliveryRepo.createIdempotent({
              deliveryId: headers.deliveryId,
              eventName: headers.event,
              action,
              signature256: headers.signature256,
              status: "IGNORED",
              workspaceId: eventMapping?.workspaceId ?? null,
              repositoryId: eventMapping?.id ?? null,
              repositoryFullName:
                eventMapping?.fullName ?? rawRepoFullName ?? null,
              payloadHash,
              headers: safeHeaders,
              payload: payloadObj,
              errorMessage: `Unsupported GitHub event: ${headers.event}`,
              processedAt: new Date(),
            });

            return {
              accepted: true,
              duplicate: !created.created,
              deliveryId: headers.deliveryId,
              event: headers.event,
              status: created.delivery.status,
              reason: "UNSUPPORTED_EVENT",
            };
          }

          const pushParse = githubPushPayloadSchema.safeParse(parsedJson);
          if (!pushParse.success) {
            const message =
              pushParse.error.issues[0]?.message ??
              "Malformed GitHub push payload";
            await deps.deliveryRepo.createIdempotent({
              deliveryId: headers.deliveryId,
              eventName: headers.event,
              action,
              signature256: headers.signature256,
              status: "FAILED",
              payloadHash,
              headers: safeHeaders,
              payload: payloadObj,
              errorMessage: `Malformed push payload: ${message}`,
            });
            throw new ValidationError(`Malformed push payload: ${message}`);
          }

          const pushPayload = pushParse.data;
          const repoFullName = pushPayload.repository.full_name.toLowerCase();
          const mapping = await deps.repoConnectionRepo.findActiveMapping({
            externalRepoId: pushPayload.repository.id,
            fullName: repoFullName,
          });

          if (!mapping) {
            const created = await deps.deliveryRepo.createIdempotent({
              deliveryId: headers.deliveryId,
              eventName: headers.event,
              action,
              signature256: headers.signature256,
              status: "IGNORED",
              repositoryFullName: repoFullName,
              payloadHash,
              headers: safeHeaders,
              payload: payloadObj,
              errorMessage: `No workspace repository mapping found for ${repoFullName}`,
              processedAt: new Date(),
            });

            logger.warn("GitHub webhook received for unmapped repository", {
              deliveryId: headers.deliveryId,
              repositoryFullName: repoFullName,
            });

            return {
              accepted: true,
              duplicate: !created.created,
              deliveryId: headers.deliveryId,
              event: headers.event,
              status: created.delivery.status,
              reason: "UNMAPPED_REPOSITORY",
            };
          }

          const created = await deps.deliveryRepo.createIdempotent({
            deliveryId: headers.deliveryId,
            eventName: headers.event,
            action,
            signature256: headers.signature256,
            status: "RECEIVED",
            workspaceId: mapping.workspaceId,
            repositoryId: mapping.id,
            repositoryFullName: mapping.fullName,
            payloadHash,
            headers: safeHeaders,
            payload: payloadObj,
          });

          if (!created.created) {
            return {
              accepted: true,
              duplicate: true,
              deliveryId: headers.deliveryId,
              event: headers.event,
              status: created.delivery.status,
              reason: "DUPLICATE_DELIVERY",
            };
          }

          try {
            await deps.sendEvent("github/push.received", {
              deliveryId: headers.deliveryId,
              workspaceId: mapping.workspaceId,
              repositoryId: mapping.id,
            });
          } catch (error) {
            const message =
              error instanceof Error
                ? error.message
                : "Failed to enqueue Inngest push job";
            await deps.deliveryRepo.markFailed(headers.deliveryId, message);
            throw new ExternalServiceError(
              "Failed to dispatch GitHub push processing job.",
              error
            );
          }

          logger.info("GitHub push webhook accepted and queued", {
            deliveryId: headers.deliveryId,
            workspaceId: mapping.workspaceId,
            repositoryFullName: mapping.fullName,
          });

          return {
            accepted: true,
            duplicate: false,
            deliveryId: headers.deliveryId,
            event: headers.event,
            status: "RECEIVED",
          };
        }
      );
    },

    async processPushDelivery(deliveryId: string): Promise<{
      deliveryId: string;
      status: WebhookDeliveryStatus;
      activitiesPersisted: number;
      partialStatFailures: number;
      skipped?: boolean;
    }> {
      return withObservedOperation(
        "github.push.process",
        { action: "processGitHubPush", deliveryId },
        async () => {
          const delivery = await deps.deliveryRepo.findByDeliveryId(deliveryId);
          if (!delivery) {
            throw new NotFoundError(
              `WebhookDelivery "${deliveryId}" was not found.`
            );
          }

          if (delivery.status === "PROCESSED") {
            return {
              deliveryId,
              status: "PROCESSED",
              activitiesPersisted: 0,
              partialStatFailures: 0,
              skipped: true,
            };
          }

          await deps.deliveryRepo.markProcessing(deliveryId);

          const parsed = githubPushPayloadSchema.safeParse(delivery.payload);
          if (!parsed.success) {
            const message =
              parsed.error.issues[0]?.message ?? "Malformed stored push payload";
            await deps.deliveryRepo.markFailed(deliveryId, message);
            throw new ValidationError(message);
          }

          const pushPayload: GitHubPushPayload = parsed.data;
          const repoFullName = pushPayload.repository.full_name.toLowerCase();

          const mapping =
            delivery.workspaceId && delivery.repositoryId
              ? await deps.repoConnectionRepo.findByIdForWorkspace(
                  delivery.workspaceId,
                  delivery.repositoryId
                )
              : await deps.repoConnectionRepo.findActiveMapping({
                  externalRepoId: pushPayload.repository.id,
                  fullName: repoFullName,
                });

          if (!mapping || !mapping.isActive) {
            await deps.deliveryRepo.markIgnored(
              deliveryId,
              `Repository mapping missing or inactive for ${repoFullName}`
            );
            return {
              deliveryId,
              status: "IGNORED",
              activitiesPersisted: 0,
              partialStatFailures: 0,
            };
          }

          const commits: GitHubPushCommit[] =
            pushPayload.commits.length > 0
              ? pushPayload.commits
              : pushPayload.head_commit
                ? [pushPayload.head_commit]
                : [];

          if (commits.length === 0) {
            await deps.deliveryRepo.markIgnored(
              deliveryId,
              pushPayload.deleted
                ? "Branch deletion event contains no commits"
                : "Push event contains no commits"
            );
            return {
              deliveryId,
              status: "IGNORED",
              activitiesPersisted: 0,
              partialStatFailures: 0,
            };
          }

          const branch = extractBranchFromRef(pushPayload.ref);
          let persistedCount = 0;
          let partialStatFailures = 0;
          const persistenceFailures: Array<{ commitSha: string; error: string }> =
            [];

          for (const commit of commits) {
            const changedFiles = buildChangedFiles(commit);
            let additions: number | null =
              commit.additions ?? commit.stats?.additions ?? null;
            let deletions: number | null =
              commit.deletions ?? commit.stats?.deletions ?? null;
            let statsError: string | null = null;

            if (
              (additions === null || deletions === null) &&
              deps.fetchCommitStats
            ) {
              try {
                const stats = await deps.fetchCommitStats({
                  repositoryFullName: mapping.fullName,
                  commitSha: commit.id,
                });
                if (stats) {
                  additions = stats.additions;
                  deletions = stats.deletions;
                }
              } catch (error) {
                partialStatFailures += 1;
                statsError =
                  error instanceof Error
                    ? error.message
                    : "Commit stats fetch failed";
                logger.warn("Partial failure fetching commit line stats", {
                  deliveryId,
                  commitSha: commit.id,
                  repositoryFullName: mapping.fullName,
                  err: error,
                });
              }
            }

            const summary = summarizeGitHubCommit({
              repositoryFullName: mapping.fullName,
              branch,
              commitSha: commit.id,
              authorName: commit.author.name,
              authorUsername: commit.author.username ?? null,
              commitMessage: commit.message,
              changedFiles,
              additions,
              deletions,
            });

            const parsedDate = new Date(commit.timestamp);
            const commitTimestamp = Number.isNaN(parsedDate.getTime())
              ? new Date()
              : parsedDate;
            const workDate = formatWorkDate(commitTimestamp);

            // Preserve original GitHub source data separately from generated human-readable summaries
            const sourceData: Record<string, unknown> = {
              event: delivery.eventName,
              deliveryId: delivery.deliveryId,
              ref: pushPayload.ref,
              before: pushPayload.before ?? null,
              after: pushPayload.after ?? null,
              compare: pushPayload.compare ?? null,
              forced: Boolean(pushPayload.forced),
              created: Boolean(pushPayload.created),
              deleted: Boolean(pushPayload.deleted),
              repository: pushPayload.repository,
              pusher: pushPayload.pusher ?? null,
              sender: pushPayload.sender ?? null,
              commit,
            };

            const metadata: Record<string, unknown> = {
              deliveryId: delivery.deliveryId,
              headers: delivery.headers,
              statsEnriched: additions !== null && deletions !== null,
              ...(statsError ? { partialFailure: statsError } : {}),
            };

            try {
              await deps.activityRepo.upsertGitHubPush({
                workspaceId: mapping.workspaceId,
                repositoryId: mapping.id,
                webhookDeliveryId: delivery.id,
                externalEventId: `${delivery.deliveryId}:${commit.id}`,
                repositoryFullName: mapping.fullName,
                ref: pushPayload.ref,
                branch,
                commitSha: commit.id,
                authorName: commit.author.name,
                authorEmail: commit.author.email || null,
                authorUsername: commit.author.username ?? null,
                commitMessage: commit.message,
                commitUrl: commit.url,
                commitTimestamp,
                occurredAt: commitTimestamp,
                workDate,
                changedFiles,
                changedFileCount: changedFiles.all.length,
                additions,
                deletions,
                sourceData,
                summaryTitle: summary.summaryTitle,
                summaryBody: summary.summaryBody,
                dedupeGroupKey: summary.dedupeGroupKey,
                metadata,
              });
              persistedCount += 1;
            } catch (error) {
              const message =
                error instanceof Error ? error.message : "Persistence error";
              persistenceFailures.push({ commitSha: commit.id, error: message });
            }
          }

          if (persistenceFailures.length > 0) {
            const summaryError = `Partial persistence failure: ${persistenceFailures.length}/${commits.length} commit(s) failed (${persistenceFailures[0]?.commitSha}: ${persistenceFailures[0]?.error})`;
            await deps.deliveryRepo.markFailed(deliveryId, summaryError);
            throw new Error(summaryError);
          }

          await deps.deliveryRepo.markProcessed(deliveryId);

          logger.info("Processed GitHub push delivery", {
            deliveryId,
            workspaceId: mapping.workspaceId,
            repositoryFullName: mapping.fullName,
            activitiesPersisted: persistedCount,
            partialStatFailures,
          });

          return {
            deliveryId,
            status: "PROCESSED",
            activitiesPersisted: persistedCount,
            partialStatFailures,
          };
        }
      );
    },
  };
}
