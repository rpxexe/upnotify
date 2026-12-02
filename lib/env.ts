import {
  publicEnvSchema,
  serverEnvSchema,
  type PublicEnv,
  type ServerEnv,
} from "@/schemas/env.schema";

function emptyToUndefined(value: string | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function parseServerEnv(
  source: Record<string, string | undefined> = process.env
): ServerEnv {
  const normalized = {
    NODE_ENV: emptyToUndefined(source.NODE_ENV),
    APP_URL: emptyToUndefined(source.APP_URL),
    LOG_LEVEL: emptyToUndefined(source.LOG_LEVEL),
    DATABASE_URL: emptyToUndefined(source.DATABASE_URL),
    DIRECT_URL: emptyToUndefined(source.DIRECT_URL),
    AUTH_SECRET: emptyToUndefined(source.AUTH_SECRET),
    SESSION_TTL_DAYS: emptyToUndefined(source.SESSION_TTL_DAYS),
    SESSION_ROTATION_HOURS: emptyToUndefined(source.SESSION_ROTATION_HOURS),
    EMAIL_VERIFICATION_TTL_HOURS: emptyToUndefined(
      source.EMAIL_VERIFICATION_TTL_HOURS
    ),
    PASSWORD_RESET_TTL_MINUTES: emptyToUndefined(
      source.PASSWORD_RESET_TTL_MINUTES
    ),
    INNGEST_DEV: emptyToUndefined(source.INNGEST_DEV),
    INNGEST_EVENT_KEY: emptyToUndefined(source.INNGEST_EVENT_KEY),
    INNGEST_SIGNING_KEY: emptyToUndefined(source.INNGEST_SIGNING_KEY),
    INNGEST_ENV: emptyToUndefined(source.INNGEST_ENV),
    GITHUB_WEBHOOK_SECRET: emptyToUndefined(source.GITHUB_WEBHOOK_SECRET),
    GITHUB_API_TOKEN: emptyToUndefined(source.GITHUB_API_TOKEN),
    CREDENTIAL_ENCRYPTION_KEY: emptyToUndefined(
      source.CREDENTIAL_ENCRYPTION_KEY
    ),
    WHATSAPP_API_BASE_URL: emptyToUndefined(source.WHATSAPP_API_BASE_URL),
    WHATSAPP_API_VERSION: emptyToUndefined(source.WHATSAPP_API_VERSION),
    WHATSAPP_WEBHOOK_VERIFY_TOKEN: emptyToUndefined(
      source.WHATSAPP_WEBHOOK_VERIFY_TOKEN
    ),
    META_APP_SECRET: emptyToUndefined(source.META_APP_SECRET),
    OPENAI_API_KEY: emptyToUndefined(source.OPENAI_API_KEY),
    ANTHROPIC_API_KEY: emptyToUndefined(source.ANTHROPIC_API_KEY),
    GEMINI_API_KEY: emptyToUndefined(source.GEMINI_API_KEY),
    OPENROUTER_API_KEY: emptyToUndefined(source.OPENROUTER_API_KEY),
    LLM_TIMEOUT_MS: emptyToUndefined(source.LLM_TIMEOUT_MS),
    LLM_MAX_OUTPUT_TOKENS: emptyToUndefined(source.LLM_MAX_OUTPUT_TOKENS),
    SENTRY_DSN: emptyToUndefined(source.SENTRY_DSN),
    SENTRY_ENVIRONMENT: emptyToUndefined(source.SENTRY_ENVIRONMENT),
  };

  const result = serverEnvSchema.safeParse(normalized);
  if (!result.success) {
    const formatted = result.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid server environment configuration: ${formatted}`);
  }

  return result.data;
}

export function parsePublicEnv(
  source: Record<string, string | undefined> = process.env
): PublicEnv {
  const normalized = {
    NEXT_PUBLIC_APP_URL: emptyToUndefined(source.NEXT_PUBLIC_APP_URL),
    NEXT_PUBLIC_SENTRY_DSN: emptyToUndefined(source.NEXT_PUBLIC_SENTRY_DSN),
  };

  const result = publicEnvSchema.safeParse(normalized);
  if (!result.success) {
    const formatted = result.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid public environment configuration: ${formatted}`);
  }

  return result.data;
}

let cachedServerEnv: ServerEnv | null = null;
let cachedPublicEnv: PublicEnv | null = null;

export function getServerEnv(): ServerEnv {
  if (typeof window !== "undefined") {
    throw new Error("getServerEnv() cannot be called from client code.");
  }
  if (!cachedServerEnv) {
    cachedServerEnv = parseServerEnv(process.env);
  }
  return cachedServerEnv;
}

export function getPublicEnv(): PublicEnv {
  if (!cachedPublicEnv) {
    cachedPublicEnv = parsePublicEnv({
      NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
      NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
    });
  }
  return cachedPublicEnv;
}

export function resetEnvCacheForTesting(): void {
  cachedServerEnv = null;
  cachedPublicEnv = null;
}

export function isDatabaseConfigured(): boolean {
  return Boolean(getServerEnv().DATABASE_URL);
}

export function isAuthConfigured(): boolean {
  const env = getServerEnv();
  return Boolean(env.AUTH_SECRET) || env.NODE_ENV !== "production";
}

export function isInngestConfigured(): boolean {
  const env = getServerEnv();
  return Boolean(env.INNGEST_EVENT_KEY || env.INNGEST_SIGNING_KEY);
}

export function isSentryConfigured(): boolean {
  const server = getServerEnv();
  const pub = getPublicEnv();
  return Boolean(server.SENTRY_DSN || pub.NEXT_PUBLIC_SENTRY_DSN);
}
