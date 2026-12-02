import "server-only";

import { getDb } from "@/lib/db";
import type { User } from "@/lib/generated/prisma/client";

export interface CreateUserWithWorkspaceInput {
  email: string;
  name: string;
  passwordHash: string;
  workspaceName: string;
  workspaceSlug: string;
}

export const userRepository = {
  async findByEmail(email: string): Promise<User | null> {
    const db = getDb();
    return db.user.findUnique({
      where: { email: email.toLowerCase() },
    });
  },

  async findById(id: string): Promise<User | null> {
    const db = getDb();
    return db.user.findUnique({
      where: { id },
    });
  },

  async updatePasswordHash(userId: string, passwordHash: string): Promise<void> {
    const db = getDb();
    await db.user.update({
      where: { id: userId },
      data: { passwordHash },
    });
  },

  async updateName(
    userId: string,
    name: string
  ): Promise<{ id: string; name: string; email: string }> {
    const db = getDb();
    return db.user.update({
      where: { id: userId },
      data: { name },
      select: { id: true, name: true, email: true },
    });
  },

  async createWithDefaultWorkspace(input: CreateUserWithWorkspaceInput) {
    const db = getDb();
    return db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: input.email.toLowerCase(),
          name: input.name,
          passwordHash: input.passwordHash,
        },
      });

      const workspace = await tx.workspace.create({
        data: {
          name: input.workspaceName,
          slug: input.workspaceSlug,
          members: {
            create: {
              userId: user.id,
              role: "OWNER",
            },
          },
        },
      });

      return { user, workspace };
    });
  },
};
