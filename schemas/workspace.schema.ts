import { z } from "zod";

export const workspaceRoleSchema = z.enum(["OWNER", "ADMIN", "MEMBER", "VIEWER"]);

export const workspaceSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "Slug must be at least 2 characters")
  .max(48, "Slug must be at most 48 characters")
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Slug may only contain lowercase letters, numbers, and hyphens"
  );

export const createWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Workspace name must be at least 2 characters")
    .max(60, "Workspace name must be at most 60 characters"),
  slug: workspaceSlugSchema.optional(),
});

export const switchWorkspaceSchema = z.object({
  workspaceId: z.string().trim().min(1, "Workspace ID is required"),
});

export const updateWorkspaceSchema = z.object({
  workspaceId: z.string().trim().min(1, "Workspace ID is required"),
  name: z
    .string()
    .trim()
    .min(2, "Workspace name must be at least 2 characters")
    .max(60, "Workspace name must be at most 60 characters"),
});

export const addWorkspaceMemberSchema = z.object({
  workspaceId: z.string().trim().min(1, "Workspace ID is required"),
  email: z.string().trim().email("Enter a valid email address").toLowerCase(),
  role: workspaceRoleSchema.default("MEMBER"),
});

export const updateWorkspaceMemberRoleSchema = z.object({
  workspaceId: z.string().trim().min(1, "Workspace ID is required"),
  memberUserId: z.string().trim().min(1, "Member user ID is required"),
  role: workspaceRoleSchema,
});

export const removeWorkspaceMemberSchema = z.object({
  workspaceId: z.string().trim().min(1, "Workspace ID is required"),
  memberUserId: z.string().trim().min(1, "Member user ID is required"),
});

export function slugifyWorkspaceName(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

  return base.length >= 2 ? base : "workspace";
}

export type WorkspaceRoleValue = z.infer<typeof workspaceRoleSchema>;
export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;
export type SwitchWorkspaceInput = z.infer<typeof switchWorkspaceSchema>;
export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;
export type AddWorkspaceMemberInput = z.infer<typeof addWorkspaceMemberSchema>;
export type UpdateWorkspaceMemberRoleInput = z.infer<
  typeof updateWorkspaceMemberRoleSchema
>;
export type RemoveWorkspaceMemberInput = z.infer<
  typeof removeWorkspaceMemberSchema
>;
