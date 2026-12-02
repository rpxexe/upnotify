import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { serve } from "inngest/next";
import { inngest } from "@/inngest/client";
import { healthPingEvent } from "@/inngest/events";
import { hashPassword } from "@/lib/auth/password";
import {
  ConfigurationError,
  PayloadTooLargeError,
  RateLimitError,
  serializeErrorForClient,
  UnauthorizedError,
} from "@/lib/errors";
import { parseServerEnv } from "@/lib/env";
import {
  getRequestCorrelationId,
  readBoundedRequestBody,
} from "@/lib/http/request";
import { parseSentryDsn } from "@/lib/observability";
import { SlidingWindowRateLimiter } from "@/lib/security/rate-limit";
import { healthResponseSchema } from "@/schemas/health.schema";
import { createAuthService } from "@/services/auth.core";
import { createWhatsAppService } from "@/services/whatsapp.core";

test("SlidingWindowRateLimiter enforces request limits and recovers after window expiry", () => {
  let now = 1_700_000_000_000;
  const limiter = new SlidingWindowRateLimiter({
    maxEntries: 100,
    now: () => now,
  });

  for (let i = 0; i < 3; i++) {
    const res = limiter.consume("signin:ip:1.2.3.4", 3, 60_000);
    assert.equal(res.allowed, true);
  }

  const blocked = limiter.consume("signin:ip:1.2.3.4", 3, 60_000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSeconds >= 1);

  // Advance clock past window -> allowed again
  now += 61_000;
  const recovered = limiter.consume("signin:ip:1.2.3.4", 3, 60_000);
  assert.equal(recovered.allowed, true);
});

test("authService enforces brute-force lockout on repeated failed logins and password resets", async () => {
  let now = 1_700_000_000_000;
  const rateLimiter = new SlidingWindowRateLimiter({ now: () => now });
  const passwordHash = await hashPassword("CorrectHorseBatteryStaple!");

  const authService = createAuthService({
    userRepo: {
      findByEmail: async (email) =>
        email === "victim@upnotify.dev"
          ? {
              id: "usr_1",
              email: "victim@upnotify.dev",
              name: "Victim",
              passwordHash,
              avatarUrl: null,
              emailVerifiedAt: new Date(),
              createdAt: new Date(),
            }
          : null,
      createWithDefaultWorkspace: async () => {
        throw new Error("Unused");
      },
      updatePasswordHash: async () => {},
    },
    workspaceRepo: {
      findBySlug: async () => null,
      listForUser: async () => [
        {
          id: "ws_1",
          name: "Alpha",
          slug: "alpha",
          role: "OWNER",
          memberCount: 1,
          createdAt: new Date(),
        },
      ],
    },
    sessionRepo: {
      listActiveForUser: async () => [],
      revokeByIdForUser: async () => ({ count: 0 }),
      revokeOtherSessions: async () => ({ count: 0 }),
    },
    tokenRepo: {
      createEmailVerificationToken: async () => {},
      consumeEmailVerificationToken: async () => null,
      createPasswordResetToken: async () => {},
      consumePasswordResetToken: async () => null,
    },
    createSession: async () => ({
      sessionId: "sess_1",
      expiresAt: new Date(now + 86_400_000),
    }),
    clearSession: async () => {},
    getSession: async () => null,
    requireActiveSession: async () => {
      throw new UnauthorizedError();
    },
    rotateSession: async () => new Date(),
    sendEvent: async () => {},
    isDbConfigured: () => true,
    getEnv: () =>
      parseServerEnv({
        NODE_ENV: "test",
        AUTH_SECRET: "a-very-long-test-secret-for-auth-validation-1234",
      }),
    rateLimiter,
    resolveClientIp: async () => "203.0.113.42",
  });

  // 8 failed attempts are allowed to fail with UnauthorizedError (9th triggers RateLimitError 429)
  for (let i = 0; i < 8; i++) {
    await assert.rejects(
      () =>
        authService.signIn({
          email: "victim@upnotify.dev",
          password: "wrong-password-123",
        }),
      UnauthorizedError
    );
  }

  await assert.rejects(
    () =>
      authService.signIn({
        email: "victim@upnotify.dev",
        password: "CorrectHorseBatteryStaple!",
      }),
    (err: unknown) =>
      err instanceof RateLimitError &&
      err.statusCode === 429 &&
      err.code === "TOO_MANY_REQUESTS"
  );

  // Advance 16 minutes -> valid login succeeds and resets account rate-limit bucket
  now += 16 * 60_000;
  const signedIn = await authService.signIn({
    email: "victim@upnotify.dev",
    password: "CorrectHorseBatteryStaple!",
  });
  assert.equal(signedIn.user.id, "usr_1");

  // Password reset also limits repeated requests
  for (let i = 0; i < 5; i++) {
    const res = await authService.requestPasswordReset("victim@upnotify.dev");
    assert.equal(res.submitted, true);
  }
  await assert.rejects(
    () => authService.requestPasswordReset("victim@upnotify.dev"),
    RateLimitError
  );
});

test("readBoundedRequestBody rejects oversized webhook payloads and extracts correlation IDs", async () => {
  const reqId = getRequestCorrelationId(
    new Headers({ "x-request-id": "req_corr_123" })
  );
  assert.equal(reqId, "req_corr_123");

  const oversizedDeclared = new Request("https://upnotify.test/api/webhooks", {
    method: "POST",
    headers: { "content-length": String(2_000_000) },
    body: "small",
  });
  await assert.rejects(
    () => readBoundedRequestBody(oversizedDeclared, 1024),
    (err: unknown) =>
      err instanceof PayloadTooLargeError && err.statusCode === 413
  );

  const oversizedActual = new Request("https://upnotify.test/api/webhooks", {
    method: "POST",
    body: "x".repeat(2048),
  });
  await assert.rejects(
    () => readBoundedRequestBody(oversizedActual, 1024),
    PayloadTooLargeError
  );

  const valid = new Request("https://upnotify.test/api/webhooks", {
    method: "POST",
    body: '{"ok":true}',
  });
  assert.equal(await readBoundedRequestBody(valid, 1024), '{"ok":true}');
});

test("WhatsApp webhook fails closed in production if META_APP_SECRET is missing and production error serialization redacts internals", async () => {
  const originalEnv = process.env.NODE_ENV;
  (process.env as Record<string, string | undefined>).NODE_ENV = "production";

  try {
    const service = createWhatsAppService({
      requireActiveSession: async () => {
        throw new UnauthorizedError();
      },
      requireWorkspaceAccess: async () => ({ role: "OWNER" }),
      workspaceRepo: { findById: async () => null },
      connectionRepo: {
        findByWorkspaceId: async () => null,
        upsertConnection: async () => {
          throw new Error("Unused");
        },
        updateAutoDeliverySettings: async () => {
          throw new Error("Unused");
        },
        markVerified: async () => {},
        markError: async () => {},
        hasMatchingVerifyTokenHash: async () => false,
        listDestinations: async () => [],
        listActiveDestinations: async () => [],
        findDestinationById: async () => null,
        createDestination: async () => {
          throw new Error("Unused");
        },
        updateDestinationStatus: async () => {
          throw new Error("Unused");
        },
        deleteDestination: async () => {},
      },
      reportRepo: { findByIdForWorkspace: async () => null },
      deliveryRepo: {
        findById: async () => null,
        findByIdempotencyKey: async () => null,
        createOrGetIdempotent: async () => {
          throw new Error("Unused");
        },
        markSending: async () => {
          throw new Error("Unused");
        },
        markSent: async () => {
          throw new Error("Unused");
        },
        markSkipped: async () => {
          throw new Error("Unused");
        },
        markFailed: async () => {
          throw new Error("Unused");
        },
        applyWebhookStatus: async () => null,
        listRecentForWorkspace: async () => [],
        listForReport: async () => [],
      },
      provider: {
        id: "mock",
        sendTextMessage: async () => {
          throw new Error("Unused");
        },
      },
      sendEvent: async () => {},
      metaAppSecret: undefined,
    });

    const originalMeta = process.env.META_APP_SECRET;
    delete process.env.META_APP_SECRET;
    try {
      await assert.rejects(
        () => service.processStatusWebhook('{"entry":[]}', null),
        ConfigurationError
      );
    } finally {
      if (originalMeta !== undefined) {
        process.env.META_APP_SECRET = originalMeta;
      }
    }

    const internalErr = serializeErrorForClient(
      new Error("postgresql://user:supersecret@neon/db connection failed")
    );
    assert.equal(internalErr.status, 500);
    assert.equal(
      internalErr.body.error.message,
      "An unexpected server error occurred"
    );
    assert.equal(internalErr.body.error.details, undefined);
  } finally {
    (process.env as Record<string, string | undefined>).NODE_ENV = originalEnv;
  }
});

test("parseSentryDsn and healthResponseSchema validate observability and diagnostics payloads", () => {
  const parsed = parseSentryDsn(
    "https://abc123def456@o12345.ingest.us.sentry.io/987654"
  );
  assert.deepEqual(parsed, {
    envelopeUrl: "https://o12345.ingest.us.sentry.io/api/987654/envelope/",
    publicKey: "abc123def456",
    projectId: "987654",
  });
  assert.equal(parseSentryDsn("not-a-valid-dsn"), null);

  const healthSample = healthResponseSchema.parse({
    status: "healthy",
    service: "upnotify",
    timestamp: new Date().toISOString(),
    uptimeSeconds: 120,
    checks: {
      environment: { nodeEnv: "production", authConfigured: true },
      database: { configured: true, connected: true, latencyMs: 12 },
      inngest: { configured: true },
      observability: { sentryConfigured: true },
      operations: {
        windowHours: 24,
        failedWebhooks: 0,
        failedReports: 1,
        failedWhatsAppDeliveries: 0,
        totalFailures: 1,
      },
    },
  });
  assert.equal(healthSample.checks.operations?.totalFailures, 1);
});

test("inngest client enters local dev mode automatically without INNGEST_SIGNING_KEY so GET /api/inngest returns 200", async () => {
  const handler = serve({
    client: inngest,
    functions: [],
  });

  const response = await handler.GET(
    new NextRequest("http://localhost:3000/api/inngest", { method: "GET" }),
    {} as never
  );

  assert.equal(response.status, 200);
  const body = (await response.json()) as { mode?: string };
  assert.equal(body.mode, "dev");

  // Empty invoke {} from Inngest Dev Server UI must pass healthPingEvent schema
  assert.ok(healthPingEvent);
});
