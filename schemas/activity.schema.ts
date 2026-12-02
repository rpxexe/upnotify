import { z } from "zod";

export const activitySourceSchema = z.enum(["GITHUB", "MANUAL"]);

export const manualActivityTypeSchema = z.enum([
  "MEETING",
  "TESTING",
  "DEBUGGING",
  "DOCUMENTATION",
  "DEPLOYMENT",
  "GENERAL_WORK",
]);

export const activityTypeSchema = z.enum([
  "GITHUB_PUSH",
  "MEETING",
  "TESTING",
  "DEBUGGING",
  "DOCUMENTATION",
  "DEPLOYMENT",
  "GENERAL_WORK",
]);

export const createManualActivitySchema = z.object({
  workspaceId: z.string().trim().min(1, "Workspace ID is required"),
  type: manualActivityTypeSchema.default("GENERAL_WORK"),
  summaryTitle: z
    .string()
    .trim()
    .min(2, "Title must be at least 2 characters")
    .max(160, "Title must be at most 160 characters"),
  summaryBody: z
    .string()
    .trim()
    .min(1, "Details are required")
    .max(4000, "Details must be at most 4000 characters"),
  occurredAt: z.string().trim().optional(),
  repositoryId: z.string().trim().optional().nullable(),
  notes: z.string().trim().max(2000).optional(),
});

export const updateActivitySchema = z.object({
  workspaceId: z.string().trim().min(1, "Workspace ID is required"),
  activityId: z.string().trim().min(1, "Activity ID is required"),
  summaryTitle: z
    .string()
    .trim()
    .min(2, "Title must be at least 2 characters")
    .max(160, "Title must be at most 160 characters"),
  summaryBody: z
    .string()
    .trim()
    .min(1, "Details are required")
    .max(4000, "Details must be at most 4000 characters"),
  type: manualActivityTypeSchema.optional(),
  occurredAt: z.string().trim().optional(),
  repositoryId: z.string().trim().optional().nullable(),
});

export const archiveActivitySchema = z.object({
  workspaceId: z.string().trim().min(1, "Workspace ID is required"),
  activityId: z.string().trim().min(1, "Activity ID is required"),
  archived: z.boolean(),
});

export const deleteActivitySchema = z.object({
  workspaceId: z.string().trim().min(1, "Workspace ID is required"),
  activityId: z.string().trim().min(1, "Activity ID is required"),
});

export const listActivitiesFilterSchema = z.object({
  workspaceId: z.string().trim().min(1, "Workspace ID is required"),
  source: z.enum(["ALL", "GITHUB", "MANUAL"]).default("ALL"),
  type: z
    .enum([
      "ALL",
      "GITHUB_PUSH",
      "MEETING",
      "TESTING",
      "DEBUGGING",
      "DOCUMENTATION",
      "DEPLOYMENT",
      "GENERAL_WORK",
    ])
    .default("ALL"),
  repositoryId: z.string().trim().default("ALL"),
  includeArchived: z.boolean().default(false),
  search: z.string().trim().max(120).default(""),
  dateFrom: z.string().trim().optional(),
  dateTo: z.string().trim().optional(),
  groupByCluster: z.boolean().default(true),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export type ActivitySourceValue = z.infer<typeof activitySourceSchema>;
export type ManualActivityTypeValue = z.infer<typeof manualActivityTypeSchema>;
export type ActivityTypeValue = z.infer<typeof activityTypeSchema>;
export type CreateManualActivityInput = z.infer<
  typeof createManualActivitySchema
>;
export type UpdateActivityInput = z.infer<typeof updateActivitySchema>;
export type ArchiveActivityInput = z.infer<typeof archiveActivitySchema>;
export type DeleteActivityInput = z.infer<typeof deleteActivitySchema>;
export type ListActivitiesFilterInput = z.infer<
  typeof listActivitiesFilterSchema
>;
