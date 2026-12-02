import { inngest } from "@/inngest/client";
import {
  emailVerificationRequestedEvent,
  passwordResetRequestedEvent,
} from "@/inngest/events";
import { logger } from "@/lib/logger";

export const sendEmailVerificationFunction = inngest.createFunction(
  {
    id: "auth-send-email-verification",
    name: "Auth Send Email Verification",
    triggers: [emailVerificationRequestedEvent],
    retries: 3,
    concurrency: {
      limit: 5,
      key: "event.data.userId",
      scope: "fn",
    },
  },
  async ({ event, step }) => {
    await step.run("dispatch-verification-email", async () => {
      // Provider integration point (Resend / Postmark / SES) in delivery phase.
      // Never log raw verificationUrl/token so secrets do not enter log sinks.
      logger.info("Email verification dispatch prepared", {
        event: event.name,
        userId: event.data.userId,
        expiresAt: event.data.expiresAt,
      });

      return {
        queued: true,
        userId: event.data.userId,
      };
    });
  }
);

export const sendPasswordResetFunction = inngest.createFunction(
  {
    id: "auth-send-password-reset",
    name: "Auth Send Password Reset",
    triggers: [passwordResetRequestedEvent],
    retries: 3,
    concurrency: {
      limit: 5,
      key: "event.data.userId",
      scope: "fn",
    },
  },
  async ({ event, step }) => {
    await step.run("dispatch-password-reset-email", async () => {
      // Never log raw resetUrl/token so reset credentials do not enter log sinks.
      logger.info("Password reset dispatch prepared", {
        event: event.name,
        userId: event.data.userId,
        expiresAt: event.data.expiresAt,
      });

      return {
        queued: true,
        userId: event.data.userId,
      };
    });
  }
);
