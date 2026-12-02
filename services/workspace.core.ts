import {
  canAssignRole,
  canManageMembers,
  canModifyMember,
  hasMinimumRole,
} from "@/lib/auth/permissions";
import type { AuthenticatedSession } from "@/lib/auth/session";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import type { WorkspaceRole } from "@/lib/generated/prisma/enums";
import { logger } from "@/lib/logger";
import { withObservedOperation } from "@/lib/observability";
import {
  slugifyWorkspaceName,
  type AddWorkspaceMemberInput,
  type CreateWorkspaceInput,
  type RemoveWorkspaceMemberInput,
  type UpdateWorkspaceInput,
  type UpdateWorkspaceMemberRoleInput,
} from "@/schemas/workspace.schema";
import type { AuthWorkspaceSummary } from "@/services/auth.core";

export interface WorkspaceMemberRecord {
  id: string;
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
  workspace: {
    id: string;
    name: string;
    slug: string;
  };
}

export interface WorkspaceMemberWithUser {
  id: string;
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
  user: {
    id: string;
    name: string;
    email: string;
    avatarUrl: string | null;
    emailVerifiedAt: Date | null;
  };
}

export interface WorkspaceServiceDeps {
  workspaceRepo: {
    findBySlug: (slug: string) => Promise<{ id: string } | null>;
    findMembership: (
      userId: string,
      workspaceId: string
    ) => Promise<WorkspaceMemberRecord | null>;
    listForUser: (userId: string) => Promise<AuthWorkspaceSummary[]>;
    createForOwner: (input: {
      ownerUserId: string;
      name: string;
      slug: string;
    }) => Promise<{ id: string; name: string; slug: string }>;
    updateName: (
      workspaceId: string,
      name: string
    ) => Promise<{ id: string; name: string; slug: string }>;
    listMembers: (workspaceId: string) => Promise<WorkspaceMemberWithUser[]>;
    addMember: (input: {
      workspaceId: string;
      userId: string;
      role: WorkspaceRole;
    }) => Promise<WorkspaceMemberWithUser>;
    updateMemberRole: (input: {
      workspaceId: string;
      userId: string;
      role: WorkspaceRole;
    }) => Promise<{ userId: string; role: WorkspaceRole }>;
    removeMember: (workspaceId: string, userId: string) => Promise<unknown>;
    countOwners: (workspaceId: string) => Promise<number>;
  };
  userRepo: {
    findByEmail: (email: string) => Promise<{ id: string; email: string } | null>;
  };
  sessionRepo: {
    updateActiveWorkspace: (
      sessionId: string,
      activeWorkspaceId: string
    ) => Promise<unknown>;
  };
  requireActiveSession: () => Promise<AuthenticatedSession>;
  sendEvent: (name: string, data: Record<string, unknown>) => Promise<unknown>;
}

export function createWorkspaceService(deps: WorkspaceServiceDeps) {
  async function requireWorkspaceAccess(
    userId: string,
    workspaceId: string,
    minimumRole: WorkspaceRole = "VIEWER"
  ) {
    const membership = await deps.workspaceRepo.findMembership(
      userId,
      workspaceId
    );

    if (!membership) {
      throw new NotFoundError("Workspace not found or access denied.");
    }

    if (!hasMinimumRole(membership.role, minimumRole)) {
      throw new ForbiddenError(
        `Requires ${minimumRole} role or higher in this workspace.`
      );
    }

    return membership;
  }

  return {
    requireWorkspaceAccess,

    async listForCurrentUser(): Promise<AuthWorkspaceSummary[]> {
      const session = await deps.requireActiveSession();
      return deps.workspaceRepo.listForUser(session.user.id);
    },

    async createWorkspace(input: CreateWorkspaceInput) {
      const session = await deps.requireActiveSession();

      return withObservedOperation(
        "workspace.create",
        { userId: session.user.id, action: "createWorkspace" },
        async () => {
          const slug = input.slug ?? slugifyWorkspaceName(input.name);
          const existing = await deps.workspaceRepo.findBySlug(slug);
          if (existing) {
            throw new ConflictError(
              `Workspace slug "${slug}" is already taken.`
            );
          }

          const workspace = await deps.workspaceRepo.createForOwner({
            ownerUserId: session.user.id,
            name: input.name,
            slug,
          });

          await deps.sessionRepo.updateActiveWorkspace(
            session.sessionId,
            workspace.id
          );

          try {
            await deps.sendEvent("workspace/created", {
              workspaceId: workspace.id,
              workspaceSlug: workspace.slug,
              workspaceName: workspace.name,
              ownerUserId: session.user.id,
            });
          } catch (error) {
            logger.warn("Failed to dispatch workspace/created event", {
              workspaceId: workspace.id,
              userId: session.user.id,
              err: error,
            });
          }

          logger.info("Workspace created", {
            workspaceId: workspace.id,
            userId: session.user.id,
          });

          return workspace;
        }
      );
    },

    async switchActiveWorkspace(workspaceId: string) {
      const session = await deps.requireActiveSession();

      return withObservedOperation(
        "workspace.switch",
        {
          userId: session.user.id,
          workspaceId,
          action: "switchWorkspace",
        },
        async () => {
          const membership = await requireWorkspaceAccess(
            session.user.id,
            workspaceId,
            "VIEWER"
          );

          await deps.sessionRepo.updateActiveWorkspace(
            session.sessionId,
            membership.workspaceId
          );

          return {
            workspaceId: membership.workspace.id,
            workspaceName: membership.workspace.name,
            workspaceSlug: membership.workspace.slug,
            role: membership.role,
          };
        }
      );
    },

    async updateWorkspace(input: UpdateWorkspaceInput) {
      const session = await deps.requireActiveSession();

      return withObservedOperation(
        "workspace.update",
        {
          userId: session.user.id,
          workspaceId: input.workspaceId,
          action: "updateWorkspace",
        },
        async () => {
          await requireWorkspaceAccess(
            session.user.id,
            input.workspaceId,
            "ADMIN"
          );

          return deps.workspaceRepo.updateName(input.workspaceId, input.name);
        }
      );
    },

    async listMembersForWorkspace(workspaceId: string) {
      const session = await deps.requireActiveSession();
      await requireWorkspaceAccess(session.user.id, workspaceId, "VIEWER");
      return deps.workspaceRepo.listMembers(workspaceId);
    },

    async addMemberByEmail(input: AddWorkspaceMemberInput) {
      const session = await deps.requireActiveSession();

      return withObservedOperation(
        "workspace.addMember",
        {
          userId: session.user.id,
          workspaceId: input.workspaceId,
          action: "addMember",
        },
        async () => {
          const actorMembership = await requireWorkspaceAccess(
            session.user.id,
            input.workspaceId,
            "ADMIN"
          );

          if (!canManageMembers(actorMembership.role)) {
            throw new ForbiddenError(
              "Only workspace owners or admins can add members."
            );
          }

          if (!canAssignRole(actorMembership.role, input.role)) {
            throw new ForbiddenError(
              `A ${actorMembership.role} cannot assign the ${input.role} role.`
            );
          }

          const targetUser = await deps.userRepo.findByEmail(input.email);
          if (!targetUser) {
            throw new NotFoundError(
              "No registered user found with that email address."
            );
          }

          const existingMembership = await deps.workspaceRepo.findMembership(
            targetUser.id,
            input.workspaceId
          );
          if (existingMembership) {
            throw new ConflictError(
              "User is already a member of this workspace."
            );
          }

          return deps.workspaceRepo.addMember({
            workspaceId: input.workspaceId,
            userId: targetUser.id,
            role: input.role,
          });
        }
      );
    },

    async updateMemberRole(input: UpdateWorkspaceMemberRoleInput) {
      const session = await deps.requireActiveSession();

      return withObservedOperation(
        "workspace.updateMemberRole",
        {
          userId: session.user.id,
          workspaceId: input.workspaceId,
          action: "updateMemberRole",
        },
        async () => {
          const actorMembership = await requireWorkspaceAccess(
            session.user.id,
            input.workspaceId,
            "ADMIN"
          );

          const targetMembership = await deps.workspaceRepo.findMembership(
            input.memberUserId,
            input.workspaceId
          );
          if (!targetMembership) {
            throw new NotFoundError("Workspace member not found.");
          }

          if (!canModifyMember(actorMembership.role, targetMembership.role)) {
            throw new ForbiddenError(
              `A ${actorMembership.role} cannot modify a ${targetMembership.role}.`
            );
          }

          if (!canAssignRole(actorMembership.role, input.role)) {
            throw new ForbiddenError(
              `A ${actorMembership.role} cannot assign the ${input.role} role.`
            );
          }

          if (targetMembership.role === "OWNER" && input.role !== "OWNER") {
            const ownerCount = await deps.workspaceRepo.countOwners(
              input.workspaceId
            );
            if (ownerCount <= 1) {
              throw new ValidationError(
                "Workspace must retain at least one OWNER."
              );
            }
          }

          return deps.workspaceRepo.updateMemberRole({
            workspaceId: input.workspaceId,
            userId: input.memberUserId,
            role: input.role,
          });
        }
      );
    },

    async removeMember(input: RemoveWorkspaceMemberInput) {
      const session = await deps.requireActiveSession();

      return withObservedOperation(
        "workspace.removeMember",
        {
          userId: session.user.id,
          workspaceId: input.workspaceId,
          action: "removeMember",
        },
        async () => {
          const actorMembership = await requireWorkspaceAccess(
            session.user.id,
            input.workspaceId,
            "VIEWER"
          );

          const targetMembership = await deps.workspaceRepo.findMembership(
            input.memberUserId,
            input.workspaceId
          );
          if (!targetMembership) {
            throw new NotFoundError("Workspace member not found.");
          }

          const isSelfRemoval = input.memberUserId === session.user.id;
          if (!isSelfRemoval) {
            if (!canManageMembers(actorMembership.role)) {
              throw new ForbiddenError(
                "Only workspace owners or admins can remove members."
              );
            }
            if (!canModifyMember(actorMembership.role, targetMembership.role)) {
              throw new ForbiddenError(
                `A ${actorMembership.role} cannot remove a ${targetMembership.role}.`
              );
            }
          }

          if (targetMembership.role === "OWNER") {
            const ownerCount = await deps.workspaceRepo.countOwners(
              input.workspaceId
            );
            if (ownerCount <= 1) {
              throw new ValidationError(
                "Cannot remove the last OWNER of a workspace."
              );
            }
          }

          return deps.workspaceRepo.removeMember(
            input.workspaceId,
            input.memberUserId
          );
        }
      );
    },
  };
}
