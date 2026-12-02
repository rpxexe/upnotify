import { createHmac } from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import { hasMinimumRole } from "@/lib/auth/permissions";
import {
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/errors";
import type {
  ReportDeliveryStatus,
  WhatsAppDestinationType,
  WorkspaceRole,
} from "@/lib/generated/prisma/enums";
import { redactObject } from "@/lib/logger";
import {
  decryptSecret,
  encryptSecret,
  hashVerifyToken,
  maskSecretTail,
} from "@/lib/security/crypto";
import { formatDailyReportForWhatsApp } from "@/lib/whatsapp/formatter";
import { MetaWhatsAppCloudProvider } from "@/lib/whatsapp/meta-cloud-provider";
import {
  WhatsAppProviderError,
  type WhatsAppProvider,
  type WhatsAppSendTextInput,
} from "@/lib/whatsapp/provider";
import type { StoredDailyReport } from "@/services/report.core";
import {
  createWhatsAppService,
  toPublicConnectionDTO,
  type ReportDeliveryRecord,
  type WhatsAppConnectionRecord,
  type WhatsAppDestinationRecord,
} from "@/services/whatsapp.core";

function createWhatsAppHarness(options?: {
  role?: WorkspaceRole;
  provider?: WhatsAppProvider;
  metaAppSecret?: string;
  webhookVerifyToken?: string;
}) {
  let seq = 1;
  let currentRole: WorkspaceRole = options?.role ?? "OWNER";
  const emittedEvents: Array<{ name: string; data: Record<string, unknown> }> =
    [];
  const sentMessages: WhatsAppSendTextInput[] = [];

  const connections = new Map<string, WhatsAppConnectionRecord>();
  const destinations = new Map<string, WhatsAppDestinationRecord>();
  const deliveries = new Map<string, ReportDeliveryRecord>();

  const report: StoredDailyReport = {
    id: "rep_1",
    workspaceId: "ws_1",
    reportDate: "2026-12-02",
    timezone: "Asia/Kolkata",
    windowStart: new Date("2026-12-01T18:30:00.000Z"),
    windowEnd: new Date("2026-12-02T18:30:00.000Z"),
    status: "GENERATED",
    triggerSource: "SCHEDULED",
    generatorKind: "deterministic",
    title: "Daily Development Update · 2026-12-02",
    summary: "2 activities completed across upnotify/core and manual QA.",
    markdownBody: "# Daily Development Update",
    activityCount: 2,
    commitCount: 3,
    manualEntryCount: 1,
    generationCount: 1,
    generatedByUserId: "usr_1",
    errorMessage: null,
    generatedAt: new Date("2026-12-02T13:00:00.000Z"),
    createdAt: new Date("2026-12-02T13:00:00.000Z"),
    updatedAt: new Date("2026-12-02T13:00:00.000Z"),
    items: [
      {
        id: "item_1",
        reportId: "rep_1",
        workspaceId: "ws_1",
        section: "WORK_COMPLETED",
        sortOrder: 0,
        title: "Implemented WhatsApp EOD delivery pipeline",
        description: "Wired report/generated -> whatsapp/send.requested.",
        repositoryFullName: "upnotify/core",
        sourceActivityIds: ["act_1"],
        sourceCommitShas: ["abc1234"],
        sourceUrls: ["https://github.com/upnotify/core/commit/abc1234"],
        activityCount: 1,
        commitCount: 3,
        metadata: null,
      },
      {
        id: "item_2",
        reportId: "rep_1",
        workspaceId: "ws_1",
        section: "OTHER_UPDATES",
        sortOrder: 1,
        title: "Verified webhook signature enforcement",
        description: "Tested X-Hub-Signature-256 verification.",
        repositoryFullName: null,
        sourceActivityIds: ["act_2"],
        sourceCommitShas: [],
        sourceUrls: [],
        activityCount: 1,
        commitCount: 0,
        metadata: null,
      },
    ],
  };

  const mockProvider: WhatsAppProvider = options?.provider ?? {
    id: "mock_meta_cloud",
    async sendTextMessage(input) {
      sentMessages.push(input);
      const id = `wamid.mock.${seq++}`;
      return {
        providerMessageId: id,
        status: "SENT",
        rawResponse: {
          messagingProduct: "whatsapp",
          messageId: id,
        },
      };
    },
  };

  const service = createWhatsAppService({
    requireActiveSession: async () => ({
      sessionId: "sess_1",
      tokenHash: "hash_1",
      expiresAt: new Date(Date.now() + 60_000),
      lastRotatedAt: new Date(),
      lastSeenAt: new Date(),
      activeWorkspaceId: "ws_1",
      user: {
        id: "usr_1",
        email: "owner@upnotify.dev",
        name: "Owner",
        avatarUrl: null,
        emailVerifiedAt: new Date(),
        createdAt: new Date(),
      },
    }),
    requireWorkspaceAccess: async (_userId, _workspaceId, minRole) => {
      if (!hasMinimumRole(currentRole, minRole)) {
        throw new ForbiddenError(`Requires ${minRole}`);
      }
      return { role: currentRole };
    },
    workspaceRepo: {
      findById: async (workspaceId) =>
        workspaceId === "ws_1"
          ? { id: "ws_1", name: "Upnotify Core", slug: "upnotify-core" }
          : null,
    },
    connectionRepo: {
      findByWorkspaceId: async (workspaceId) =>
        connections.get(workspaceId) ?? null,
      upsertConnection: async (input) => {
        const now = new Date("2026-12-02T12:00:00.000Z");
        const existing = connections.get(input.workspaceId);
        const record: WhatsAppConnectionRecord = {
          id: existing?.id ?? "wac_1",
          workspaceId: input.workspaceId,
          provider: "meta_cloud",
          businessAccountId: input.businessAccountId,
          phoneNumberId: input.phoneNumberId,
          displayPhoneNumber: input.displayPhoneNumber,
          encryptedAccessToken: input.encryptedAccessToken,
          tokenLast4: input.tokenLast4,
          webhookVerifyTokenHash: input.webhookVerifyTokenHash,
          isEnabled: input.isEnabled,
          autoDeliveryEnabled: input.autoDeliveryEnabled,
          lastVerifiedAt: existing?.lastVerifiedAt ?? null,
          lastError: null,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        };
        connections.set(input.workspaceId, record);
        return record;
      },
      updateAutoDeliverySettings: async (workspaceId, input) => {
        const existing = connections.get(workspaceId);
        if (!existing) throw new Error("Not found");
        const updated: WhatsAppConnectionRecord = {
          ...existing,
          autoDeliveryEnabled: input.autoDeliveryEnabled,
          isEnabled:
            typeof input.isEnabled === "boolean"
              ? input.isEnabled
              : existing.isEnabled,
          updatedAt: new Date(),
        };
        connections.set(workspaceId, updated);
        return updated;
      },
      markVerified: async (workspaceId, verifiedAt) => {
        const existing = connections.get(workspaceId);
        if (existing) {
          existing.lastVerifiedAt = verifiedAt;
          existing.lastError = null;
        }
      },
      markError: async (workspaceId, errorMessage) => {
        const existing = connections.get(workspaceId);
        if (existing) {
          existing.lastError = errorMessage;
        }
      },
      hasMatchingVerifyTokenHash: async (tokenHash) => {
        for (const conn of connections.values()) {
          if (conn.isEnabled && conn.webhookVerifyTokenHash === tokenHash) {
            return true;
          }
        }
        return false;
      },
      listDestinations: async (workspaceId) =>
        [...destinations.values()].filter((d) => d.workspaceId === workspaceId),
      listActiveDestinations: async (workspaceId) =>
        [...destinations.values()].filter(
          (d) => d.workspaceId === workspaceId && d.isActive
        ),
      findDestinationById: async (workspaceId, destinationId) => {
        const d = destinations.get(destinationId);
        return d && d.workspaceId === workspaceId ? d : null;
      },
      createDestination: async (input) => {
        const id = `wad_${seq++}`;
        const now = new Date("2026-12-02T12:00:00.000Z");
        const record: WhatsAppDestinationRecord = {
          id,
          workspaceId: input.workspaceId,
          label: input.label,
          destinationType: input.destinationType,
          recipientValue: input.recipientValue,
          capabilityNotes: input.capabilityNotes,
          isActive: input.isActive,
          createdAt: now,
          updatedAt: now,
        };
        destinations.set(id, record);
        return record;
      },
      updateDestinationStatus: async (workspaceId, destinationId, isActive) => {
        const d = destinations.get(destinationId);
        if (!d || d.workspaceId !== workspaceId) throw new Error("Not found");
        d.isActive = isActive;
        return d;
      },
      deleteDestination: async (workspaceId, destinationId) => {
        const d = destinations.get(destinationId);
        if (d && d.workspaceId === workspaceId) {
          destinations.delete(destinationId);
        }
      },
    },
    reportRepo: {
      findByIdForWorkspace: async (workspaceId, reportId) =>
        workspaceId === "ws_1" && reportId === report.id ? report : null,
    },
    deliveryRepo: {
      findById: async (deliveryId) => deliveries.get(deliveryId) ?? null,
      findByIdempotencyKey: async (workspaceId, idempotencyKey) => {
        for (const row of deliveries.values()) {
          if (
            row.workspaceId === workspaceId &&
            row.idempotencyKey === idempotencyKey
          ) {
            return row;
          }
        }
        return null;
      },
      createOrGetIdempotent: async (input) => {
        for (const existing of deliveries.values()) {
          if (
            existing.workspaceId === input.workspaceId &&
            existing.idempotencyKey === input.idempotencyKey
          ) {
            return { delivery: existing, created: false };
          }
        }
        const id = `del_${seq++}`;
        const now = new Date();
        const created: ReportDeliveryRecord = {
          id,
          workspaceId: input.workspaceId,
          reportId: input.reportId,
          destinationId: input.destinationId,
          channel: "WHATSAPP",
          kind: input.kind,
          status: input.status ?? "QUEUED",
          idempotencyKey: input.idempotencyKey,
          recipientSnapshot: input.recipientSnapshot,
          destinationLabel: input.destinationLabel,
          messagePreview: input.messagePreview,
          providerMessageId: null,
          attempts: 0,
          lastAttemptAt: null,
          sentAt: null,
          deliveredAt: null,
          readAt: null,
          failedAt: null,
          errorCode: null,
          errorMessage: null,
          providerResponse: null,
          createdAt: now,
          updatedAt: now,
        };
        deliveries.set(id, created);
        return { delivery: created, created: true };
      },
      markSending: async (deliveryId) => {
        const d = deliveries.get(deliveryId)!;
        d.status = "SENDING";
        d.attempts += 1;
        d.lastAttemptAt = new Date();
        return d;
      },
      markSent: async (deliveryId, input) => {
        const d = deliveries.get(deliveryId)!;
        d.status = "SENT";
        d.providerMessageId = input.providerMessageId;
        d.providerResponse = input.providerResponse;
        d.sentAt = input.sentAt;
        d.errorCode = null;
        d.errorMessage = null;
        return d;
      },
      markSkipped: async (deliveryId, reason) => {
        const d = deliveries.get(deliveryId)!;
        d.status = "SKIPPED";
        d.errorMessage = reason;
        return d;
      },
      markFailed: async (deliveryId, input) => {
        const d = deliveries.get(deliveryId)!;
        d.status = "FAILED";
        d.errorCode = input.errorCode;
        d.errorMessage = input.errorMessage;
        d.failedAt = input.failedAt;
        return d;
      },
      applyWebhookStatus: async (input) => {
        const rank: Record<ReportDeliveryStatus, number> = {
          QUEUED: 1,
          SENDING: 2,
          SENT: 3,
          DELIVERED: 4,
          READ: 5,
          FAILED: 3,
          SKIPPED: 1,
        };
        for (const d of deliveries.values()) {
          if (d.providerMessageId === input.providerMessageId) {
            if (
              input.status !== "FAILED" &&
              rank[d.status] > rank[input.status]
            ) {
              return d;
            }
            d.status = input.status;
            if (input.status === "DELIVERED") d.deliveredAt = input.timestamp;
            if (input.status === "READ") d.readAt = input.timestamp;
            if (input.status === "FAILED") {
              d.failedAt = input.timestamp;
              d.errorCode = input.errorCode;
              d.errorMessage = input.errorMessage;
            }
            d.providerResponse = input.providerResponse;
            return d;
          }
        }
        return null;
      },
      listRecentForWorkspace: async (workspaceId) =>
        [...deliveries.values()].filter((d) => d.workspaceId === workspaceId),
      listForReport: async (workspaceId, reportId) =>
        [...deliveries.values()].filter(
          (d) => d.workspaceId === workspaceId && d.reportId === reportId
        ),
    },
    provider: mockProvider,
    sendEvent: async (name, data) => {
      emittedEvents.push({ name, data });
    },
    encryptionSecret: "test-encryption-secret-at-least-32-chars",
    webhookVerifyToken: options?.webhookVerifyToken ?? "env-verify-token-123",
    metaAppSecret: options?.metaAppSecret ?? "meta-app-secret-1234567890",
  });

  return {
    service,
    setRole: (role: WorkspaceRole) => {
      currentRole = role;
    },
    emittedEvents,
    sentMessages,
    connections,
    deliveries,
  };
}

test("encrypts WhatsApp tokens at rest, masks public DTOs, and redacts log fields", () => {
  const secret = "EAAG_super_secret_whatsapp_cloud_token_9876";
  const key = "unit-test-encryption-key-min-32-characters";
  const encrypted = encryptSecret(secret, key);

  assert.ok(encrypted.startsWith("v1:"));
  assert.ok(!encrypted.includes(secret));
  assert.equal(decryptSecret(encrypted, key), secret);
  assert.equal(maskSecretTail(secret), "9876");

  const dto = toPublicConnectionDTO({
    id: "wac_1",
    workspaceId: "ws_1",
    provider: "meta_cloud",
    businessAccountId: "waba_1",
    phoneNumberId: "100200300",
    displayPhoneNumber: "+1 555 010 9988",
    encryptedAccessToken: encrypted,
    tokenLast4: "9876",
    webhookVerifyTokenHash: hashVerifyToken("verify-secret"),
    isEnabled: true,
    autoDeliveryEnabled: true,
    lastVerifiedAt: null,
    lastError: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  assert.equal(dto.hasAccessToken, true);
  assert.equal(dto.tokenLast4, "9876");
  assert.equal("encryptedAccessToken" in dto, false);
  assert.equal("webhookVerifyTokenHash" in dto, false);

  const logged = redactObject({
    workspaceId: "ws_1",
    accessToken: secret,
    nested: { apiKey: "secret-key-val" },
  });
  assert.equal(logged.accessToken, "[REDACTED]");
  assert.deepEqual(logged.nested, { apiKey: "[REDACTED]" });
});

test("formats daily report into mobile-readable WhatsApp message within Cloud API limit", () => {
  const formatted = formatDailyReportForWhatsApp({
    workspaceName: "Upnotify Core",
    reportDate: "2026-12-02",
    timezone: "Asia/Kolkata",
    summary: "Shipped Phase 7 WhatsApp integration and unit tests.",
    activityCount: 4,
    commitCount: 6,
    manualEntryCount: 1,
    generationCount: 2,
    items: [
      {
        section: "WORK_COMPLETED",
        title: "Add Meta Cloud provider",
        description: "Implemented encrypted token storage and formatting.",
        repositoryFullName: "upnotify/core",
        commitCount: 4,
        activityCount: 2,
      },
      {
        section: "FIXES_IMPROVEMENTS",
        title: "Fix retry idempotency key",
        description: "Prevent duplicate WhatsApp sends.",
        repositoryFullName: "upnotify/core",
        commitCount: 2,
        activityCount: 1,
      },
    ],
  });

  assert.ok(formatted.includes("*Upnotify Core · EOD Update*"));
  assert.ok(formatted.includes("*Work completed*"));
  assert.ok(formatted.includes("*Fixes & improvements*"));
  assert.ok(formatted.includes("[upnotify/core]"));
  assert.ok(formatted.includes("Totals: 4 activities · 6 commits · 1 manual · v2"));
  assert.ok(formatted.length <= 3800);
});

test("MetaWhatsAppCloudProvider sends Cloud API payload and classifies transient vs fatal errors", async () => {
  let capturedUrl = "";
  let capturedBody: Record<string, unknown> = {};

  const provider = new MetaWhatsAppCloudProvider({
    baseUrl: "https://graph.facebook.com",
    apiVersion: "v22.0",
    fetchImpl: async (url, init) => {
      capturedUrl = String(url);
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<
        string,
        unknown
      >;
      return new Response(
        JSON.stringify({
          messaging_product: "whatsapp",
          contacts: [{ wa_id: "15551234567" }],
          messages: [{ id: "wamid.HBgLM" }],
        }),
        { status: 200 }
      );
    },
  });

  const sent = await provider.sendTextMessage({
    phoneNumberId: "1234567890",
    accessToken: "EAAG_token_test",
    recipientValue: "+1 (555) 123-4567",
    destinationType: "PHONE_NUMBER",
    body: "Hello EOD",
    idempotencyKey: "auto:rep_1:v1:dest:d1",
  });

  assert.equal(
    capturedUrl,
    "https://graph.facebook.com/v22.0/1234567890/messages"
  );
  assert.equal(capturedBody.to, "15551234567");
  assert.equal(capturedBody.recipient_type, "individual");
  assert.equal(sent.providerMessageId, "wamid.HBgLM");

  // Rate limit 429 must be retriable; 400 invalid parameter must not be retriable
  const rateLimitProvider = new MetaWhatsAppCloudProvider({
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          error: { message: "Rate limit hit", code: 130429 },
        }),
        { status: 429 }
      ),
  });
  await assert.rejects(
    () =>
      rateLimitProvider.sendTextMessage({
        phoneNumberId: "12345",
        accessToken: "EAAG_token_test",
        recipientValue: "+15551234567",
        destinationType: "PHONE_NUMBER",
        body: "Test",
      }),
    (err: unknown) =>
      err instanceof WhatsAppProviderError &&
      err.retriable === true &&
      err.code === "META_130429"
  );

  const fatalProvider = new MetaWhatsAppCloudProvider({
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          error: { message: "Unsupported group destination", code: 100 },
        }),
        { status: 400 }
      ),
  });
  await assert.rejects(
    () =>
      fatalProvider.sendTextMessage({
        phoneNumberId: "12345",
        accessToken: "EAAG_token_test",
        recipientValue: "group-unsupported-id",
        destinationType: "CHANNEL_OR_GROUP" as WhatsAppDestinationType,
        body: "Test",
      }),
    (err: unknown) =>
      err instanceof WhatsAppProviderError && err.retriable === false
  );
});

test("enqueues report.generated -> whatsapp/send.requested and prevents duplicate sends on Inngest retries", async () => {
  const harness = createWhatsAppHarness();

  await harness.service.upsertConnection({
    workspaceId: "ws_1",
    phoneNumberId: "10492837465",
    accessToken: "EAAG_live_secret_token_abcd",
    webhookVerifyToken: "custom-ws-verify-token",
    isEnabled: true,
    autoDeliveryEnabled: true,
  });

  const dest = await harness.service.createDestination({
    workspaceId: "ws_1",
    label: "Engineering Lead",
    destinationType: "PHONE_NUMBER",
    recipientValue: "+91 98765 43210",
    isActive: true,
  });

  const firstEnqueue = await harness.service.enqueueAutoDeliveryForReport({
    workspaceId: "ws_1",
    reportId: "rep_1",
  });
  assert.equal(firstEnqueue.enqueued, 1);
  assert.equal(harness.emittedEvents.length, 1);
  assert.equal(harness.emittedEvents[0].name, "whatsapp/send.requested");

  const deliveryId = firstEnqueue.deliveryIds[0];
  const delivered = await harness.service.deliverMessageById(deliveryId);
  assert.equal(delivered.sent, true);
  assert.equal(delivered.status, "SENT");
  assert.equal(harness.sentMessages.length, 1);

  // Simulate Inngest retry of send-whatsapp-report OR re-delivery of report/generated
  const retryDeliver = await harness.service.deliverMessageById(deliveryId);
  assert.equal(retryDeliver.sent, false);
  assert.equal(retryDeliver.duplicate, true);
  assert.equal(harness.sentMessages.length, 1);

  const duplicateEnqueue = await harness.service.enqueueAutoDeliveryForReport({
    workspaceId: "ws_1",
    reportId: "rep_1",
  });
  assert.equal(duplicateEnqueue.enqueued, 0);
  assert.equal(duplicateEnqueue.duplicateSkipped, 1);
  assert.equal(harness.sentMessages.length, 1);

  // Test verification send flow
  const testDelivery = await harness.service.sendTestMessage({
    workspaceId: "ws_1",
    destinationId: dest.id,
    customMessage: "Ping from test suite",
  });
  assert.equal(testDelivery.status, "SENT");
  assert.equal(testDelivery.kind, "TEST_MESSAGE");
  assert.equal(harness.sentMessages.length, 2);
});

test("respects autoDeliveryEnabled toggle and connection disable state", async () => {
  const harness = createWhatsAppHarness();

  await harness.service.upsertConnection({
    workspaceId: "ws_1",
    phoneNumberId: "10492837465",
    accessToken: "EAAG_live_secret_token_abcd",
    isEnabled: true,
    autoDeliveryEnabled: false,
  });

  await harness.service.createDestination({
    workspaceId: "ws_1",
    label: "Cloud API Recipient",
    destinationType: "CLOUD_RECIPIENT",
    recipientValue: "recipient_waba_xyz",
    isActive: true,
  });

  const skippedAuto = await harness.service.enqueueAutoDeliveryForReport({
    workspaceId: "ws_1",
    reportId: "rep_1",
  });
  assert.equal(skippedAuto.enqueued, 0);
  assert.match(skippedAuto.skippedReason ?? "", /disabled/i);

  // Enable auto delivery -> now enqueues; then disable connection before execution -> SKIPPED cleanly
  await harness.service.toggleAutoDelivery({
    workspaceId: "ws_1",
    autoDeliveryEnabled: true,
  });
  const enqueued = await harness.service.enqueueAutoDeliveryForReport({
    workspaceId: "ws_1",
    reportId: "rep_1",
  });
  assert.equal(enqueued.enqueued, 1);

  await harness.service.toggleAutoDelivery({
    workspaceId: "ws_1",
    autoDeliveryEnabled: true,
    isEnabled: false,
  });
  const result = await harness.service.deliverMessageById(
    enqueued.deliveryIds[0]
  );
  assert.equal(result.skipped, true);
  assert.equal(result.status, "SKIPPED");
  assert.equal(harness.sentMessages.length, 0);
});

test("verifies Meta webhook challenges, HMAC signatures, and updates delivery statuses monotonically", async () => {
  const appSecret = "meta-app-secret-for-webhook-test";
  const harness = createWhatsAppHarness({
    metaAppSecret: appSecret,
    webhookVerifyToken: "global-verify-token-999",
  });

  await harness.service.upsertConnection({
    workspaceId: "ws_1",
    phoneNumberId: "10492837465",
    accessToken: "EAAG_live_secret_token_abcd",
    webhookVerifyToken: "workspace-verify-token-777",
    isEnabled: true,
    autoDeliveryEnabled: true,
  });
  await harness.service.createDestination({
    workspaceId: "ws_1",
    label: "Ops Phone",
    destinationType: "PHONE_NUMBER",
    recipientValue: "+15559876543",
    isActive: true,
  });

  // Challenge verification accepts both global & workspace verify tokens, rejects invalid
  assert.equal(
    await harness.service.verifyWebhookChallenge({
      mode: "subscribe",
      verifyToken: "global-verify-token-999",
      challenge: "123456",
    }),
    "123456"
  );
  assert.equal(
    await harness.service.verifyWebhookChallenge({
      mode: "subscribe",
      verifyToken: "workspace-verify-token-777",
      challenge: "654321",
    }),
    "654321"
  );
  await assert.rejects(
    () =>
      harness.service.verifyWebhookChallenge({
        mode: "subscribe",
        verifyToken: "wrong-token",
        challenge: "111",
      }),
    ForbiddenError
  );

  // Dispatch report first so we have providerMessageId = wamid.mock.2
  const queued = await harness.service.enqueueAutoDeliveryForReport({
    workspaceId: "ws_1",
    reportId: "rep_1",
  });
  const deliveryId = queued.deliveryIds[0];
  const sent = await harness.service.deliverMessageById(deliveryId);
  const wamid = sent.providerMessageId!;

  const makePayload = (status: string, ts = "1764684000") =>
    JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              value: {
                statuses: [
                  {
                    id: wamid,
                    status,
                    timestamp: ts,
                    recipient_id: "15559876543",
                  },
                ],
              },
            },
          ],
        },
      ],
    });

  // Invalid HMAC signature must be rejected
  const deliveredRaw = makePayload("delivered");
  await assert.rejects(
    () =>
      harness.service.processStatusWebhook(
        deliveredRaw,
        "sha256=0000000000000000000000000000000000000000000000000000000000000000"
      ),
    UnauthorizedError
  );

  const sigDelivered = `sha256=${createHmac("sha256", appSecret)
    .update(deliveredRaw)
    .digest("hex")}`;
  const deliveredUpdate = await harness.service.processStatusWebhook(
    deliveredRaw,
    sigDelivered
  );
  assert.equal(deliveredUpdate.updatedCount, 1);
  assert.equal(harness.deliveries.get(deliveryId)?.status, "DELIVERED");

  // Out-of-order "sent" webhook must not downgrade DELIVERED
  const sentRaw = makePayload("sent");
  const sigSent = `sha256=${createHmac("sha256", appSecret)
    .update(sentRaw)
    .digest("hex")}`;
  await harness.service.processStatusWebhook(sentRaw, sigSent);
  assert.equal(harness.deliveries.get(deliveryId)?.status, "DELIVERED");

  // Upgrade to READ
  const readRaw = makePayload("read");
  const sigRead = `sha256=${createHmac("sha256", appSecret)
    .update(readRaw)
    .digest("hex")}`;
  await harness.service.processStatusWebhook(readRaw, sigRead);
  assert.equal(harness.deliveries.get(deliveryId)?.status, "READ");
});

test("enforces workspace role permissions on WhatsApp settings vs report sending", async () => {
  const harness = createWhatsAppHarness({ role: "VIEWER" });

  await assert.rejects(
    () =>
      harness.service.upsertConnection({
        workspaceId: "ws_1",
        phoneNumberId: "10492837465",
        accessToken: "EAAG_token_test_1234",
        isEnabled: true,
        autoDeliveryEnabled: true,
      }),
    ForbiddenError
  );

  harness.setRole("MEMBER");
  await assert.rejects(
    () =>
      harness.service.createDestination({
        workspaceId: "ws_1",
        label: "Test",
        destinationType: "PHONE_NUMBER",
        recipientValue: "+15551112222",
        isActive: true,
      }),
    ForbiddenError
  );

  harness.setRole("ADMIN");
  const dest = await harness.service.createDestination({
    workspaceId: "ws_1",
    label: "Ops Phone",
    destinationType: "PHONE_NUMBER",
    recipientValue: "+15551112222",
    isActive: true,
  });
  assert.equal(dest.label, "Ops Phone");

  // Missing token on initial connection throws ValidationError
  await assert.rejects(
    () =>
      harness.service.upsertConnection({
        workspaceId: "ws_1",
        phoneNumberId: "10492837465",
        isEnabled: true,
        autoDeliveryEnabled: true,
      }),
    ValidationError
  );
});
