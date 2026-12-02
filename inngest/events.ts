import { eventType } from "inngest";
import { z } from "zod";

export const healthPingEvent = eventType("app/health.ping", {
  schema: z.object({
    requestedBy: z.string().optional(),
    reason: z.string().optional(),
    requestedAt: z.string().optional(),
  }),
});

export const userRegisteredEvent = eventType("auth/user.registered", {
  schema: z.object({
    userId: z.string(),
    email: z.string().email(),
    workspaceId: z.string(),
    workspaceSlug: z.string(),
  }),
});

export const emailVerificationRequestedEvent = eventType(
  "auth/email.verification.requested",
  {
    schema: z.object({
      userId: z.string(),
      email: z.string().email(),
      verificationUrl: z.string().url(),
      expiresAt: z.string(),
    }),
  }
);

export const passwordResetRequestedEvent = eventType(
  "auth/password.reset.requested",
  {
    schema: z.object({
      userId: z.string(),
      email: z.string().email(),
      resetUrl: z.string().url(),
      expiresAt: z.string(),
    }),
  }
);

export const workspaceCreatedEvent = eventType("workspace/created", {
  schema: z.object({
    workspaceId: z.string(),
    workspaceSlug: z.string(),
    workspaceName: z.string(),
    ownerUserId: z.string(),
  }),
});

export const githubPushReceivedEvent = eventType("github/push.received", {
  schema: z.object({
    deliveryId: z.string(),
    workspaceId: z.string(),
    repositoryId: z.string(),
  }),
});

export const dailyReportGenerateEvent = eventType("report/daily.generate", {
  schema: z.object({
    workspaceId: z.string(),
    reportDate: z.string().optional(),
    regenerate: z.boolean(),
    triggerSource: z.enum(["SCHEDULED", "MANUAL", "REGENERATED"]),
    generatedByUserId: z.string().optional(),
  }),
});

export const reportGeneratedEvent = eventType("report/generated", {
  schema: z.object({
    workspaceId: z.string(),
    reportId: z.string(),
    reportDate: z.string(),
    generationCount: z.number().int(),
    triggerSource: z.enum(["SCHEDULED", "MANUAL", "REGENERATED"]),
    occurredAt: z.string(),
  }),
});

export const whatsappSendRequestedEvent = eventType(
  "whatsapp/send.requested",
  {
    schema: z.object({
      workspaceId: z.string(),
      deliveryId: z.string(),
      reportId: z.string(),
      destinationId: z.string(),
      idempotencyKey: z.string(),
    }),
  }
);
