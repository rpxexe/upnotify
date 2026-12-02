import "server-only";

import { getDb } from "@/lib/db";

export const repositoryConnectionRepository = {
  async findActiveMapping(input: {
    externalRepoId?: string;
    fullName: string;
  }) {
    const db = getDb();
    const normalizedFullName = input.fullName.toLowerCase();

    if (input.externalRepoId) {
      const byExternalId = await db.repositoryConnection.findFirst({
        where: {
          provider: "github",
          isActive: true,
          externalRepoId: input.externalRepoId,
        },
        orderBy: { createdAt: "asc" },
      });
      if (byExternalId) {
        return byExternalId;
      }
    }

    return db.repositoryConnection.findFirst({
      where: {
        provider: "github",
        isActive: true,
        fullName: normalizedFullName,
      },
      orderBy: { createdAt: "asc" },
    });
  },

  async findByIdForWorkspace(workspaceId: string, repositoryId: string) {
    const db = getDb();
    return db.repositoryConnection.findFirst({
      where: {
        id: repositoryId,
        workspaceId,
      },
    });
  },

  async listForWorkspace(workspaceId: string) {
    const db = getDb();
    return db.repositoryConnection.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
    });
  },

  async createForWorkspace(input: {
    workspaceId: string;
    fullName: string;
    externalRepoId?: string;
    defaultBranch?: string;
  }) {
    const db = getDb();
    const normalized = input.fullName.trim().toLowerCase();
    const [owner, name] = normalized.split("/");

    return db.repositoryConnection.create({
      data: {
        workspaceId: input.workspaceId,
        provider: "github",
        externalRepoId: input.externalRepoId ?? null,
        owner: owner ?? normalized,
        name: name ?? normalized,
        fullName: normalized,
        defaultBranch: input.defaultBranch ?? "main",
      },
    });
  },

  async deleteForWorkspace(workspaceId: string, repositoryId: string) {
    const db = getDb();
    return db.repositoryConnection.deleteMany({
      where: {
        id: repositoryId,
        workspaceId,
      },
    });
  },
};
