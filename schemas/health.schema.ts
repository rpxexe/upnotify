import { z } from "zod";

export const healthCheckStatusSchema = z.enum([
  "healthy",
  "degraded",
  "unhealthy",
]);

export const healthResponseSchema = z.object({
  status: healthCheckStatusSchema,
  service: z.literal("upnotify"),
  timestamp: z.string(),
  uptimeSeconds: z.number(),
  checks: z.object({
    environment: z.object({
      nodeEnv: z.string(),
      authConfigured: z.boolean(),
    }),
    database: z.object({
      configured: z.boolean(),
      connected: z.boolean(),
      latencyMs: z.number().nullable(),
      error: z.string().optional(),
    }),
    inngest: z.object({
      configured: z.boolean(),
    }),
    observability: z.object({
      sentryConfigured: z.boolean(),
    }),
    operations: z
      .object({
        windowHours: z.number().int(),
        failedWebhooks: z.number().int(),
        failedReports: z.number().int(),
        failedWhatsAppDeliveries: z.number().int(),
        totalFailures: z.number().int(),
      })
      .optional(),
  }),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
