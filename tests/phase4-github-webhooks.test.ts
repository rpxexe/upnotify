import assert from "node:assert/strict";
import test from "node:test";
import { hasMinimumRole } from "@/lib/auth/permissions";
import {
  ConfigurationError,
  ConflictError,
  ExternalServiceError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/errors";
import type { WorkspaceRole } from "@/lib/generated/prisma/enums";
import {
  signGitHubPayload,
  verifyGitHubSignature,
} from "@/lib/github/signature";
import type { UpsertGitHubPushActivityInput } from "@/repositories/activity.repository";
import type { CreateWebhookDeliveryInput } from "@/repositories/webhook-delivery.repository";
import {
  createGitHubWebhookService,
  type CommitLineStats,
  type StoredRepositoryMapping,
  type StoredWebhookDelivery,
} from "@/services/github-webhook.core";
import {
  createRepositoryConnectionService,
  type RepositoryConnectionRecord,
} from "@/services/repository-connection.core";

const TEST_SECRET = "github-webhook-test-secret-at-least-32-chars";

function createPushPayload(overrides: Record<string, unknown> = {}) {
  return {
    ref: "refs/heads/main",
    before: "0000000000000000000000000000000000000000",
    after: "abc1234567890abcdef1234567890abcdef123456",
    created: false,
    deleted: false,
    forced: false,
    compare: "https://github.com/acme/upnotify/compare/000000...abc123",
    repository: {
      id: 987654321,
      name: "upnotify",
      full_name: "acme/upnotify",
      html_url: "https://github.com/acme/upnotify",
      default_branch: "main",
      private: true,
    },
    pusher: {
      name: "octocat",
      email: "octocat@acme.dev",
    },
    sender: {
      login: "octocat",
      id: 1,
    },
    commits: [
      {
        id: "abc1234567890abcdef1234567890abcdef123456",
        message: "feat: add durable webhook ingestion\n\nDetailed body",
        timestamp: "2026-12-02T14:00:00Z",
        url: "https://github.com/acme/upnotify/commit/abc1234567890abcdef1234567890abcdef123456",
        author: {
          name: "Octo Cat",
          email: "octocat@acme.dev",
          username: "octocat",
        },
        added: ["app/api/webhooks/github/route.ts"],
        modified: ["prisma/schema.prisma"],
        removed: [],
        stats: {
          additions: 42,
          deletions: 7,
        },
      },
    ],
    ...overrides,
  };
}

function createWebhookHarness(options?: {
  secret?: string | undefined;
  fetchCommitStats?: (input: {
    repositoryFullName: string;
    commitSha: string;
  }) => Promise<CommitLineStats | null>;
  failActivityCommitSha?: string;
  failSendEvent?: boolean;
}) {
  let seq = 1;
  const mappings: StoredRepositoryMapping[] = [
    {
      id: "repo_1",
      workspaceId: "ws_1",
      fullName: "acme/upnotify",
      externalRepoId: "987654321",
      isActive: true,
    },
  ];
  const deliveries = new Map<string, StoredWebhookDelivery & { errorMessage: string | null; processedAt: Date | null }>();
  const activities = new Map<string, UpsertGitHubPushActivityInput & { id: string }>();
  const sentEvents: Array<{ name: string; data: Record<string, unknown> }> = [];
  let failOnceOnCommit = options?.failActivityCommitSha ?? null;

  const service = createGitHubWebhookService({
    getWebhookSecret: () =>
      options && "secret" in options ? options.secret : TEST_SECRET,
    repoConnectionRepo: {
      async findActiveMapping(input) {
        if (input.externalRepoId) {
          const byId = mappings.find(
            (m) => m.isActive && m.externalRepoId === input.externalRepoId
          );
          if (byId) return byId;
        }
        return (
          mappings.find(
            (m) => m.isActive && m.fullName === input.fullName.toLowerCase()
          ) ?? null
        );
      },
      async findByIdForWorkspace(workspaceId, repositoryId) {
        return (
          mappings.find(
            (m) => m.workspaceId === workspaceId && m.id === repositoryId
          ) ?? null
        );
      },
    },
    deliveryRepo: {
      async findByDeliveryId(deliveryId) {
        return deliveries.get(deliveryId) ?? null;
      },
      async createIdempotent(input: CreateWebhookDeliveryInput) {
        const existing = deliveries.get(input.deliveryId);
        if (existing) {
          return { created: false, delivery: existing };
        }
        const created = {
          id: `del_${seq++}`,
          deliveryId: input.deliveryId,
          eventName: input.eventName,
          status: input.status,
          workspaceId: input.workspaceId ?? null,
          repositoryId: input.repositoryId ?? null,
          repositoryFullName: input.repositoryFullName ?? null,
          headers: input.headers,
          payload: input.payload,
          attempts: 0,
          errorMessage: input.errorMessage ?? null,
          processedAt: input.processedAt ?? null,
        };
        deliveries.set(input.deliveryId, created);
        return { created: true, delivery: created };
      },
      async markProcessing(deliveryId) {
        const d = deliveries.get(deliveryId)!;
        d.status = "PROCESSING";
        d.attempts += 1;
        d.errorMessage = null;
      },
      async markProcessed(deliveryId) {
        const d = deliveries.get(deliveryId)!;
        d.status = "PROCESSED";
        d.processedAt = new Date();
        d.errorMessage = null;
      },
      async markIgnored(deliveryId, reason) {
        const d = deliveries.get(deliveryId)!;
        d.status = "IGNORED";
        d.processedAt = new Date();
        d.errorMessage = reason;
      },
      async markFailed(deliveryId, errorMessage) {
        const d = deliveries.get(deliveryId);
        if (d) {
          d.status = "FAILED";
          d.errorMessage = errorMessage;
        }
      },
    },
    activityRepo: {
      async upsertGitHubPush(input) {
        if (failOnceOnCommit && input.commitSha === failOnceOnCommit) {
          failOnceOnCommit = null;
          throw new Error("Simulated transient DB write failure");
        }
        const key = `${input.workspaceId}:${input.externalEventId}`;
        const existing = activities.get(key);
        const id = existing?.id ?? `act_${seq++}`;
        activities.set(key, { ...input, id });
        return { id };
      },
    },
    async sendEvent(name, data) {
      if (options?.failSendEvent) {
        throw new Error("Inngest unreachable");
      }
      sentEvents.push({ name, data });
    },
    fetchCommitStats: options?.fetchCommitStats,
  });

  return {
    service,
    deliveries,
    activities,
    sentEvents,
    mappings,
  };
}

test("verifyGitHubSignature validates HMAC-SHA256 signatures strictly", () => {
  const rawBody = JSON.stringify({ hello: "world" });
  const sig = signGitHubPayload(rawBody, TEST_SECRET);

  assert.equal(verifyGitHubSignature(rawBody, sig, TEST_SECRET), true);
  assert.equal(
    verifyGitHubSignature(`${rawBody} `, sig, TEST_SECRET),
    false
  );
  assert.equal(verifyGitHubSignature(rawBody, sig, "wrong-secret"), false);
  assert.equal(verifyGitHubSignature(rawBody, "sha1=deadbeef", TEST_SECRET), false);
  assert.equal(verifyGitHubSignature(rawBody, null, TEST_SECRET), false);
});

test("ingestWebhook rejects missing secret, invalid signature, and missing headers", async () => {
  const noSecret = createWebhookHarness({ secret: undefined });
  await assert.rejects(
    () => noSecret.service.ingestWebhook("{}", {}),
    ConfigurationError
  );

  const h = createWebhookHarness();
  const rawBody = JSON.stringify(createPushPayload());

  await assert.rejects(
    () =>
      h.service.ingestWebhook(rawBody, {
        "x-github-event": "push",
        "x-github-delivery": "del-missing-sig",
      }),
    ValidationError
  );

  await assert.rejects(
    () =>
      h.service.ingestWebhook(rawBody, {
        "x-github-event": "push",
        "x-github-delivery": "del-bad-sig",
        "x-hub-signature-256": signGitHubPayload(rawBody, "wrong-secret"),
      }),
    UnauthorizedError
  );
  assert.equal(h.deliveries.size, 0);
  assert.equal(h.sentEvents.length, 0);
});

test("ingestWebhook handles duplicate delivery IDs idempotently without re-dispatching", async () => {
  const h = createWebhookHarness();
  const rawBody = JSON.stringify(createPushPayload());
  const headers = {
    "x-github-event": "push",
    "x-github-delivery": "delivery-uuid-001",
    "x-hub-signature-256": signGitHubPayload(rawBody, TEST_SECRET),
  };

  const first = await h.service.ingestWebhook(rawBody, headers);
  assert.equal(first.accepted, true);
  assert.equal(first.duplicate, false);
  assert.equal(first.status, "RECEIVED");
  assert.equal(h.sentEvents.length, 1);

  const duplicate = await h.service.ingestWebhook(rawBody, headers);
  assert.equal(duplicate.accepted, true);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.reason, "DUPLICATE_DELIVERY");
  assert.equal(h.sentEvents.length, 1);
  assert.equal(h.deliveries.size, 1);
});

test("ingestWebhook handles unsupported events, malformed payloads, and unmapped repositories", async () => {
  const h = createWebhookHarness();

  // Unsupported event
  const issueBody = JSON.stringify({ action: "opened", issue: { id: 1 } });
  const unsupported = await h.service.ingestWebhook(issueBody, {
    "x-github-event": "issues",
    "x-github-delivery": "delivery-issues-1",
    "x-hub-signature-256": signGitHubPayload(issueBody, TEST_SECRET),
  });
  assert.equal(unsupported.status, "IGNORED");
  assert.equal(unsupported.reason, "UNSUPPORTED_EVENT");
  assert.equal(h.sentEvents.length, 0);

  // Malformed JSON
  const badJson = "{not-json";
  await assert.rejects(
    () =>
      h.service.ingestWebhook(badJson, {
        "x-github-event": "push",
        "x-github-delivery": "delivery-bad-json",
        "x-hub-signature-256": signGitHubPayload(badJson, TEST_SECRET),
      }),
    ValidationError
  );
  assert.equal(h.deliveries.get("delivery-bad-json")?.status, "FAILED");

  // Unmapped repository
  const unmappedBody = JSON.stringify(
    createPushPayload({
      repository: {
        id: 111222333,
        name: "unknown-repo",
        full_name: "other/unknown-repo",
      },
    })
  );
  const unmapped = await h.service.ingestWebhook(unmappedBody, {
    "x-github-event": "push",
    "x-github-delivery": "delivery-unmapped-1",
    "x-hub-signature-256": signGitHubPayload(unmappedBody, TEST_SECRET),
  });
  assert.equal(unmapped.status, "IGNORED");
  assert.equal(unmapped.reason, "UNMAPPED_REPOSITORY");
  assert.equal(h.sentEvents.length, 0);
});

test("ingestWebhook marks delivery FAILED when Inngest dispatch fails", async () => {
  const h = createWebhookHarness({ failSendEvent: true });
  const rawBody = JSON.stringify(createPushPayload());

  await assert.rejects(
    () =>
      h.service.ingestWebhook(rawBody, {
        "x-github-event": "push",
        "x-github-delivery": "delivery-inngest-down",
        "x-hub-signature-256": signGitHubPayload(rawBody, TEST_SECRET),
      }),
    ExternalServiceError
  );
  assert.equal(h.deliveries.get("delivery-inngest-down")?.status, "FAILED");
});

test("processPushDelivery persists activity with separated source data and summary, surviving retries and partial failures", async () => {
  const payload = createPushPayload({
    commits: [
      {
        id: "1111111111111111111111111111111111111111",
        message: "feat: first commit",
        timestamp: "2026-12-02T14:00:00Z",
        url: "https://github.com/acme/upnotify/commit/1111111111111111111111111111111111111111",
        author: { name: "Alice", email: "alice@acme.dev", username: "alice" },
        added: ["a.ts"],
        modified: ["b.ts"],
        removed: [],
      },
      {
        id: "2222222222222222222222222222222222222222",
        message: "fix: second commit",
        timestamp: "2026-12-02T14:05:00Z",
        url: "https://github.com/acme/upnotify/commit/2222222222222222222222222222222222222222",
        author: { name: "Bob", email: "bob@acme.dev", username: "bob" },
        added: [],
        modified: ["c.ts"],
        removed: ["old.ts"],
      },
    ],
  });

  const h = createWebhookHarness({
    failActivityCommitSha: "2222222222222222222222222222222222222222",
    async fetchCommitStats({ commitSha }) {
      if (commitSha.startsWith("1111")) {
        throw new Error("GitHub API rate limit");
      }
      return { additions: 15, deletions: 3 };
    },
  });

  const rawBody = JSON.stringify(payload);
  await h.service.ingestWebhook(rawBody, {
    "x-github-event": "push",
    "x-github-delivery": "delivery-multi-1",
    "x-hub-signature-256": signGitHubPayload(rawBody, TEST_SECRET),
  });

  // First attempt fails on commit 2 after persisting commit 1
  await assert.rejects(
    () => h.service.processPushDelivery("delivery-multi-1"),
    /Partial persistence failure/
  );
  assert.equal(h.deliveries.get("delivery-multi-1")?.status, "FAILED");
  assert.equal(h.activities.size, 1);

  // Retry succeeds idempotently without duplicating commit 1
  const retried = await h.service.processPushDelivery("delivery-multi-1");
  assert.equal(retried.status, "PROCESSED");
  assert.equal(retried.activitiesPersisted, 2);
  assert.equal(h.activities.size, 2);

  const act1 = h.activities.get(
    "ws_1:delivery-multi-1:1111111111111111111111111111111111111111"
  )!;
  assert.equal(act1.branch, "main");
  assert.equal(act1.ref, "refs/heads/main");
  assert.equal(act1.changedFileCount, 2);
  assert.equal(act1.additions, null);
  assert.equal(act1.metadata.partialFailure, "GitHub API rate limit");
  assert.ok(act1.summaryTitle.includes("first commit"));
  assert.ok(act1.summaryBody.includes("1111111"));
  assert.equal(act1.commitMessage, "feat: first commit");
  assert.ok("commit" in act1.sourceData);
  assert.ok("repository" in act1.sourceData);

  const act2 = h.activities.get(
    "ws_1:delivery-multi-1:2222222222222222222222222222222222222222"
  )!;
  assert.equal(act2.additions, 15);
  assert.equal(act2.deletions, 3);

  // Re-running an already PROCESSED delivery skips safely
  const skipped = await h.service.processPushDelivery("delivery-multi-1");
  assert.equal(skipped.skipped, true);
});

test("testRepositoryWebhook signs a ping payload, ingests it into webhook deliveries, and enforces RBAC and repo state", async () => {
  const fixedNow = new Date("2026-12-02T14:00:00Z");
  const repos: RepositoryConnectionRecord[] = [
    {
      id: "repo_active",
      workspaceId: "ws_1",
      provider: "github",
      externalRepoId: "987654321",
      owner: "acme",
      name: "upnotify",
      fullName: "acme/upnotify",
      defaultBranch: "main",
      isActive: true,
      createdAt: fixedNow,
      updatedAt: fixedNow,
    },
    {
      id: "repo_inactive",
      workspaceId: "ws_1",
      provider: "github",
      externalRepoId: null,
      owner: "acme",
      name: "archived-repo",
      fullName: "acme/archived-repo",
      defaultBranch: "main",
      isActive: false,
      createdAt: fixedNow,
      updatedAt: fixedNow,
    },
    {
      id: "repo_other_ws",
      workspaceId: "ws_2",
      provider: "github",
      externalRepoId: null,
      owner: "acme",
      name: "upnotify",
      fullName: "acme/upnotify",
      defaultBranch: "main",
      isActive: true,
      createdAt: new Date("2026-12-02T15:00:00Z"),
      updatedAt: new Date("2026-12-02T15:00:00Z"),
    },
  ];

  let currentRole: WorkspaceRole = "ADMIN";
  let secret: string | undefined = TEST_SECRET;
  const deliveries = new Map<
    string,
    StoredWebhookDelivery & { errorMessage: string | null; processedAt: Date | null }
  >();
  let seq = 1;
  const webhookService = createGitHubWebhookService({
    getWebhookSecret: () => secret,
    repoConnectionRepo: {
      async findActiveMapping(input) {
        if (input.externalRepoId) {
          const byId = repos.find(
            (r) => r.isActive && r.externalRepoId === input.externalRepoId
          );
          if (byId) return byId;
        }
        return (
          repos.find(
            (r) => r.isActive && r.fullName === input.fullName.toLowerCase()
          ) ?? null
        );
      },
      async findByIdForWorkspace(workspaceId, repositoryId) {
        return (
          repos.find(
            (r) => r.workspaceId === workspaceId && r.id === repositoryId
          ) ?? null
        );
      },
    },
    deliveryRepo: {
      async findByDeliveryId(deliveryId) {
        return deliveries.get(deliveryId) ?? null;
      },
      async createIdempotent(input) {
        const created = {
          id: `del_${seq++}`,
          deliveryId: input.deliveryId,
          eventName: input.eventName,
          status: input.status,
          workspaceId: input.workspaceId ?? null,
          repositoryId: input.repositoryId ?? null,
          repositoryFullName: input.repositoryFullName ?? null,
          headers: input.headers,
          payload: input.payload,
          attempts: 0,
          errorMessage: input.errorMessage ?? null,
          processedAt: input.processedAt ?? null,
        };
        deliveries.set(input.deliveryId, created);
        return { created: true, delivery: created };
      },
      async markProcessing() {},
      async markProcessed() {},
      async markIgnored() {},
      async markFailed() {},
    },
    activityRepo: {
      async upsertGitHubPush() {
        return { id: "act_unused" };
      },
    },
    sendEvent: async () => {},
  });

  const repoService = createRepositoryConnectionService({
    requireActiveSession: async () => ({
      sessionId: "sess_1",
      tokenHash: "hash_1",
      expiresAt: new Date(Date.now() + 60_000),
      lastRotatedAt: fixedNow,
      lastSeenAt: fixedNow,
      activeWorkspaceId: "ws_1",
      user: {
        id: "usr_1",
        email: "admin@acme.dev",
        name: "Admin User",
        avatarUrl: null,
        emailVerifiedAt: fixedNow,
        createdAt: fixedNow,
      },
    }),
    requireWorkspaceAccess: async (_userId, _workspaceId, minimumRole) => {
      if (!hasMinimumRole(currentRole, minimumRole)) {
        throw new ForbiddenError("Insufficient role");
      }
      return { role: currentRole };
    },
    getWebhookSecret: () => secret,
    repoConnectionRepo: {
      listForWorkspace: async (wsId) =>
        repos.filter((r) => r.workspaceId === wsId),
      findByIdForWorkspace: async (wsId, repoId) =>
        repos.find((r) => r.workspaceId === wsId && r.id === repoId) ?? null,
      createForWorkspace: async () => {
        throw new Error("unused");
      },
      deleteForWorkspace: async () => ({ count: 0 }),
    },
    activityRepo: {
      listForWorkspace: async () => [],
    },
    deliveryRepo: {
      listForWorkspace: async (wsId) =>
        [...deliveries.values()].filter((d) => d.workspaceId === wsId),
      findByDeliveryId: async (deliveryId) =>
        deliveries.get(deliveryId) ?? null,
    },
    ingestWebhook: (rawBody, headers) =>
      webhookService.ingestWebhook(rawBody, headers),
  });

  // 1. Happy path for active repo
  const tested = await repoService.testRepositoryWebhook({
    workspaceId: "ws_1",
    repositoryId: "repo_active",
  });
  assert.equal(tested.repositoryId, "repo_active");
  assert.equal(tested.repositoryFullName, "acme/upnotify");
  assert.equal(tested.event, "ping");
  assert.equal(tested.status, "IGNORED");
  assert.equal(tested.reason, "PING_ACKNOWLEDGED");
  assert.ok(tested.deliveryId.startsWith("test-ping-"));

  const recorded = deliveries.get(tested.deliveryId);
  assert.ok(recorded);
  assert.equal(recorded.workspaceId, "ws_1");
  assert.equal(recorded.repositoryId, "repo_active");

  // 2. Rejects MEMBER role
  currentRole = "MEMBER";
  await assert.rejects(
    () =>
      repoService.testRepositoryWebhook({
        workspaceId: "ws_1",
        repositoryId: "repo_active",
      }),
    ForbiddenError
  );
  currentRole = "ADMIN";

  // 3. Rejects missing or cross-workspace repository
  await assert.rejects(
    () =>
      repoService.testRepositoryWebhook({
        workspaceId: "ws_1",
        repositoryId: "repo_missing",
      }),
    NotFoundError
  );

  // 4. Rejects inactive repository
  await assert.rejects(
    () =>
      repoService.testRepositoryWebhook({
        workspaceId: "ws_1",
        repositoryId: "repo_inactive",
      }),
    ValidationError
  );

  // 5. Rejects missing webhook secret
  secret = undefined;
  await assert.rejects(
    () =>
      repoService.testRepositoryWebhook({
        workspaceId: "ws_1",
        repositoryId: "repo_active",
      }),
    ConfigurationError
  );
  secret = TEST_SECRET;

  // 6. Detects when an older active mapping in another workspace captures the ping
  await assert.rejects(
    () =>
      repoService.testRepositoryWebhook({
        workspaceId: "ws_2",
        repositoryId: "repo_other_ws",
      }),
    ConflictError
  );
});
