import { z } from "zod";

export const githubWebhookHeadersSchema = z.object({
  event: z.string().trim().min(1, "Missing X-GitHub-Event header"),
  deliveryId: z.string().trim().min(1, "Missing X-GitHub-Delivery header"),
  signature256: z
    .string()
    .trim()
    .min(1, "Missing X-Hub-Signature-256 header"),
  hookId: z.string().trim().optional(),
  hookInstallationTargetId: z.string().trim().optional(),
  hookInstallationTargetType: z.string().trim().optional(),
});

export const githubCommitAuthorSchema = z.object({
  name: z.string().trim().min(1).default("Unknown Author"),
  email: z.string().email().optional().or(z.literal("")),
  username: z.string().trim().optional(),
});

export const githubPushCommitSchema = z.object({
  id: z.string().trim().min(7),
  tree_id: z.string().optional(),
  distinct: z.boolean().optional(),
  message: z.string().default(""),
  timestamp: z.string().min(1),
  url: z.string().url(),
  author: githubCommitAuthorSchema.default({ name: "Unknown Author" }),
  committer: githubCommitAuthorSchema.optional(),
  added: z.array(z.string()).default([]),
  removed: z.array(z.string()).default([]),
  modified: z.array(z.string()).default([]),
  // Optional inline stats when enriched or forwarded by proxies/tests
  stats: z
    .object({
      additions: z.number().int().nonnegative().optional(),
      deletions: z.number().int().nonnegative().optional(),
    })
    .optional(),
  additions: z.number().int().nonnegative().optional(),
  deletions: z.number().int().nonnegative().optional(),
});

export const githubRepositoryPayloadSchema = z.object({
  id: z.union([z.number(), z.string()]).transform((v) => String(v)),
  name: z.string().trim().min(1),
  full_name: z
    .string()
    .trim()
    .regex(/^[^/\s]+\/[^/\s]+$/, "Invalid repository full_name"),
  html_url: z.string().url().optional(),
  default_branch: z.string().trim().optional(),
  private: z.boolean().optional(),
  owner: z
    .object({
      login: z.string().optional(),
      name: z.string().optional(),
    })
    .optional(),
});

export const githubPushPayloadSchema = z.object({
  ref: z.string().trim().min(1),
  before: z.string().optional(),
  after: z.string().optional(),
  created: z.boolean().optional(),
  deleted: z.boolean().optional(),
  forced: z.boolean().optional(),
  compare: z.string().optional(),
  repository: githubRepositoryPayloadSchema,
  pusher: z
    .object({
      name: z.string().optional(),
      email: z.string().optional(),
    })
    .optional(),
  sender: z
    .object({
      login: z.string().optional(),
      id: z.union([z.number(), z.string()]).optional(),
    })
    .optional(),
  commits: z.array(githubPushCommitSchema).default([]),
  head_commit: githubPushCommitSchema.nullable().optional(),
});

export const connectRepositorySchema = z.object({
  workspaceId: z.string().trim().min(1, "Workspace ID is required"),
  fullName: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9._-]+\/[a-z0-9._-]+$/,
      "Repository must be in owner/repo format"
    ),
  externalRepoId: z.string().trim().optional(),
  defaultBranch: z.string().trim().min(1).default("main"),
});

export const disconnectRepositorySchema = z.object({
  workspaceId: z.string().trim().min(1, "Workspace ID is required"),
  repositoryId: z.string().trim().min(1, "Repository ID is required"),
});

export const testRepositoryWebhookSchema = z.object({
  workspaceId: z.string().trim().min(1, "Workspace ID is required"),
  repositoryId: z.string().trim().min(1, "Repository ID is required"),
});

export function extractBranchFromRef(ref: string): string {
  if (ref.startsWith("refs/heads/")) {
    return ref.slice("refs/heads/".length);
  }
  if (ref.startsWith("refs/tags/")) {
    return ref.slice("refs/tags/".length);
  }
  return ref;
}

export type GitHubWebhookHeaders = z.infer<typeof githubWebhookHeadersSchema>;
export type GitHubPushPayload = z.infer<typeof githubPushPayloadSchema>;
export type GitHubPushCommit = z.infer<typeof githubPushCommitSchema>;
export type ConnectRepositoryInput = z.infer<typeof connectRepositorySchema>;
export type DisconnectRepositoryInput = z.infer<
  typeof disconnectRepositorySchema
>;
export type TestRepositoryWebhookInput = z.infer<
  typeof testRepositoryWebhookSchema
>;
