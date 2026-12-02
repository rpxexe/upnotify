import { z } from "zod";

export const logLevelSchema = z.enum(["debug", "info", "warn", "error"]);

export const serverEnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  LOG_LEVEL: logLevelSchema.default("info"),

  // Database (Neon PostgreSQL)
  DATABASE_URL: z.string().min(1).optional(),
  DIRECT_URL: z.string().min(1).optional(),

  // Custom authentication
  AUTH_SECRET: z.string().min(32).optional(),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  SESSION_ROTATION_HOURS: z.coerce.number().int().min(1).max(168).default(24),
  EMAIL_VERIFICATION_TTL_HOURS: z.coerce
    .number()
    .int()
    .min(1)
    .max(168)
    .default(24),
  PASSWORD_RESET_TTL_MINUTES: z.coerce
    .number()
    .int()
    .min(5)
    .max(1440)
    .default(60),

  // Inngest
  INNGEST_DEV: z.string().min(1).optional(),
  INNGEST_EVENT_KEY: z.string().min(1).optional(),
  INNGEST_SIGNING_KEY: z.string().min(1).optional(),
  INNGEST_ENV: z.string().min(1).optional(),

  // GitHub Integration & Webhooks
  GITHUB_WEBHOOK_SECRET: z.string().min(16).optional(),
  GITHUB_API_TOKEN: z.string().min(1).optional(),

  // WhatsApp Business Cloud API & Credential Encryption
  CREDENTIAL_ENCRYPTION_KEY: z.string().min(32).optional(),
  WHATSAPP_API_BASE_URL: z
    .string()
    .url()
    .default("https://graph.facebook.com"),
  WHATSAPP_API_VERSION: z.string().min(2).default("v22.0"),
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: z.string().min(8).optional(),
  META_APP_SECRET: z.string().min(16).optional(),

  // Optional LLM Report Enhancement (deterministic generator remains default)
  OPENAI_API_KEY: z.string().min(1).optional(),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  GEMINI_API_KEY: z.string().min(1).optional(),
  OPENROUTER_API_KEY: z.string().min(1).optional(),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(20000),
  LLM_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(200).max(4000).default(1400),

  // Observability (Sentry-ready)
  SENTRY_DSN: z.string().url().optional(),
  SENTRY_ENVIRONMENT: z.string().min(1).optional(),
});

export const publicEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_SENTRY_DSN: z.string().url().optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;
export type PublicEnv = z.infer<typeof publicEnvSchema>;
export type LogLevel = z.infer<typeof logLevelSchema>;
