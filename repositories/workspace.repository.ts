import "server-only";

import { getDb } from "@/lib/db";
import type { WorkspaceRole } from "@/lib/generated/prisma/enums";

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  role: WorkspaceRole;
  memberCount: number;
  createdAt: Date;
}

export const workspaceRepository = {
  async findBySlug(slug: string) {
    const db = getDb();
    return db.workspace.findUnique({
      where: { slug },
    });
  },

  async findById(id: string) {
    const db = getDb();
    return db.workspace.findUnique({
      where: { id },
    });
  },

  async listReportEnabled() {
    const db = getDb();
    return db.workspace.findMany({
      where: { reportEnabled: true },
      select: {
        id: true,
        name: true,
        slug: true,
        timezone: true,
        reportTime: true,
        reportEnabled: true,
      },
    });
  },

  async updateReportSchedule(input: {
    workspaceId: string;
    timezone: string;
    reportTime: string;
    reportEnabled: boolean;
  }) {
    const db = getDb();
    return db.workspace.update({
      where: { id: input.workspaceId },
      data: {
        timezone: input.timezone,
        reportTime: input.reportTime,
        reportEnabled: input.reportEnabled,
      },
      select: {
        id: true,
        timezone: true,
        reportTime: true,
        reportEnabled: true,
      },
    });
  },

  async updateLlmSettings(input: {
    workspaceId: string;
    llmEnabled: boolean;
    llmProvider: string | null;
    llmModel: string | null;
    encryptedLlmApiKey?: string | null;
    llmKeyLast4?: string | null;
  }) {
    const db = getDb();
    return db.workspace.update({
      where: { id: input.workspaceId },
      data: {
        llmEnabled: input.llmEnabled,
        llmProvider: input.llmProvider,
        llmModel: input.llmModel,
        ...(input.encryptedLlmApiKey !== undefined
          ? {
              encryptedLlmApiKey: input.encryptedLlmApiKey,
              llmKeyLast4: input.llmKeyLast4 ?? null,
            }
          : {}),
      },
      select: {
        id: true,
        llmEnabled: true,
        llmProvider: true,
        llmModel: true,
        encryptedLlmApiKey: true,
        llmKeyLast4: true,
      },
    });
  },

  async findMembership(userId: string, workspaceId: string) {
    const db = getDb();
    return db.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId,
        },
      },
      include: {
        workspace: true,
      },
    });
  },

  async listForUser(userId: string): Promise<WorkspaceSummary[]> {
    const db = getDb();
    const memberships = await db.workspaceMember.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      include: {
        workspace: {
          include: {
            _count: {
              select: { members: true },
            },
          },
        },
      },
    });

    return memberships.map((membership) => ({
      id: membership.workspace.id,
      name: membership.workspace.name,
      slug: membership.workspace.slug,
      role: membership.role,
      memberCount: membership.workspace._count.members,
      createdAt: membership.workspace.createdAt,
    }));
  },

  async createForOwner(input: {
    ownerUserId: string;
    name: string;
    slug: string;
  }) {
    const db = getDb();
    return db.workspace.create({
      data: {
        name: input.name,
        slug: input.slug,
        members: {
          create: {
            userId: input.ownerUserId,
            role: "OWNER",
          },
        },
      },
    });
  },

  async updateName(workspaceId: string, name: string) {
    const db = getDb();
    return db.workspace.update({
      where: { id: workspaceId },
      data: { name },
    });
  },

  async listMembers(workspaceId: string) {
    const db = getDb();
    return db.workspaceMember.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "asc" },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            avatarUrl: true,
            emailVerifiedAt: true,
          },
        },
      },
    });
  },

  async addMember(input: {
    workspaceId: string;
    userId: string;
    role: WorkspaceRole;
  }) {
    const db = getDb();
    return db.workspaceMember.create({
      data: {
        workspaceId: input.workspaceId,
        userId: input.userId,
        role: input.role,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            avatarUrl: true,
            emailVerifiedAt: true,
          },
        },
      },
    });
  },

  async updateMemberRole(input: {
    workspaceId: string;
    userId: string;
    role: WorkspaceRole;
  }) {
    const db = getDb();
    return db.workspaceMember.update({
      where: {
        workspaceId_userId: {
          workspaceId: input.workspaceId,
          userId: input.userId,
        },
      },
      data: { role: input.role },
    });
  },

  async removeMember(workspaceId: string, userId: string) {
    const db = getDb();
    return db.workspaceMember.delete({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId,
        },
      },
    });
  },

  async countOwners(workspaceId: string): Promise<number> {
    const db = getDb();
    return db.workspaceMember.count({
      where: {
        workspaceId,
        role: "OWNER",
      },
    });
  },
};
