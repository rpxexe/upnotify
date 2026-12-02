import { isSentryConfigured } from "@/lib/env";
import { toAppError } from "@/lib/errors";
import { logger, redactObject, type LogContext } from "@/lib/logger";

export interface ObservabilityContext extends LogContext {
  tags?: Record<string, string>;
}

export interface ParsedSentryDsn {
  envelopeUrl: string;
  publicKey: string;
  projectId: string;
}

export function parseSentryDsn(rawDsn: string | undefined): ParsedSentryDsn | null {
  if (!rawDsn) return null;
  try {
    const parsed = new URL(rawDsn);
    const publicKey = parsed.username;
    const projectId = parsed.pathname.replace(/^\/+|\/+$/g, "");
    if (!publicKey || !projectId || !parsed.host) {
      return null;
    }
    return {
      envelopeUrl: `${parsed.protocol}//${parsed.host}/api/${projectId}/envelope/`,
      publicKey,
      projectId,
    };
  } catch {
    return null;
  }
}

async function forwardErrorToSentryEnvelope(
  dsn: ParsedSentryDsn,
  normalizedError: ReturnType<typeof toAppError>,
  context: ObservabilityContext
): Promise<void> {
  const eventId = crypto.randomUUID().replace(/-/g, "");
  const sentAt = new Date().toISOString();
  const safeContext = redactObject(context as Record<string, unknown>);

  const envelopeHeader = JSON.stringify({
    event_id: eventId,
    sent_at: sentAt,
    dsn: dsn.envelopeUrl,
  });
  const itemHeader = JSON.stringify({ type: "event" });
  const eventBody = JSON.stringify({
    event_id: eventId,
    timestamp: sentAt,
    platform: "node",
    level: normalizedError.statusCode >= 500 ? "error" : "warning",
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV,
    server_name: "upnotify",
    exception: {
      values: [
        {
          type: normalizedError.name,
          value: normalizedError.message,
        },
      ],
    },
    tags: {
      errorCode: normalizedError.code,
      ...(context.tags ?? {}),
      ...(context.requestId ? { requestId: context.requestId } : {}),
    },
    extra: safeContext,
  });

  const body = `${envelopeHeader}\n${itemHeader}\n${eventBody}\n`;

  await fetch(dsn.envelopeUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-sentry-envelope",
      "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${dsn.publicKey}, sentry_client=upnotify/1.0`,
    },
    body,
    signal: AbortSignal.timeout(3_000),
  });
}

/**
 * Sentry-ready error capture hook.
 * Emits redacted structured error logs with correlation IDs and forwards
 * non-operational or 5xx exceptions to Sentry's Envelope API when `SENTRY_DSN` is set.
 */
export function captureException(
  error: unknown,
  context: ObservabilityContext = {}
): void {
  const normalized = toAppError(error);
  const sentryConfigured = isSentryConfigured();

  logger.error(normalized.message, {
    ...context,
    errorName: normalized.name,
    errorCode: normalized.code,
    statusCode: normalized.statusCode,
    isOperational: normalized.isOperational,
    sentryReady: sentryConfigured,
    err: error instanceof Error ? error : normalized,
  });

  const shouldReportToSentry =
    sentryConfigured &&
    process.env.NODE_ENV !== "test" &&
    (!normalized.isOperational || normalized.statusCode >= 500);

  if (shouldReportToSentry) {
    const parsedDsn = parseSentryDsn(process.env.SENTRY_DSN);
    if (parsedDsn) {
      void forwardErrorToSentryEnvelope(parsedDsn, normalized, context).catch(
        () => {}
      );
    }
  }
}

export function captureMessage(
  message: string,
  level: "info" | "warn" | "error" = "info",
  context: ObservabilityContext = {}
): void {
  logger[level](message, {
    ...context,
    sentryReady: isSentryConfigured(),
  });
}

export async function withObservedOperation<T>(
  operationName: string,
  context: ObservabilityContext,
  fn: () => Promise<T>
): Promise<T> {
  const startedAt = Date.now();
  try {
    const result = await fn();
    logger.debug(`Completed ${operationName}`, {
      ...context,
      operation: operationName,
      durationMs: Date.now() - startedAt,
    });
    return result;
  } catch (error) {
    captureException(error, {
      ...context,
      operation: operationName,
      durationMs: Date.now() - startedAt,
    });
    throw error;
  }
}
