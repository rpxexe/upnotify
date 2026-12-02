import { z } from "zod";
import { isValidIanaTimeZone } from "@/lib/reports/timezone";

export const reportDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Report date must be in YYYY-MM-DD format");

export const reportTimeSchema = z
  .string()
  .trim()
  .regex(
    /^([01]\d|2[0-3]):[0-5]\d$/,
    "Report time must be in 24-hour HH:mm format"
  );

export const timezoneSchema = z
  .string()
  .trim()
  .min(1, "Timezone is required")
  .refine(isValidIanaTimeZone, "Invalid IANA timezone identifier");

export const updateWorkspaceReportScheduleSchema = z.object({
  workspaceId: z.string().trim().min(1, "Workspace ID is required"),
  timezone: timezoneSchema,
  reportTime: reportTimeSchema,
  reportEnabled: z.boolean(),
});

export const generateReportSchema = z.object({
  workspaceId: z.string().trim().min(1, "Workspace ID is required"),
  reportDate: reportDateSchema.optional(),
  regenerate: z.boolean().default(false),
});

export const llmProviderIdSchema = z.enum([
  "openai",
  "anthropic",
  "gemini",
  "openrouter",
]);

export const updateWorkspaceLlmSettingsSchema = z.object({
  workspaceId: z.string().trim().min(1, "Workspace ID is required"),
  llmEnabled: z.boolean(),
  llmProvider: llmProviderIdSchema.default("openai"),
  llmModel: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
  apiKey: z
    .string()
    .trim()
    .max(512)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
  clearApiKey: z.boolean().default(false),
});

export type UpdateWorkspaceReportScheduleInput = z.infer<
  typeof updateWorkspaceReportScheduleSchema
>;
export type GenerateReportInput = z.infer<typeof generateReportSchema>;
export type UpdateWorkspaceLlmSettingsInput = z.infer<
  typeof updateWorkspaceLlmSettingsSchema
>;
