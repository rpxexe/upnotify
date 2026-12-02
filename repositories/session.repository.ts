import "server-only";

import { getDb } from "@/lib/db";

export interface CreateSessionInput {
  userId: string;
  tokenHash: string;
  activeWorkspaceId: string | null;
  expiresAt: Date;
  ipAddress?: string | null;
  userAgent?: string | null;
  deviceLabel?: string | null;
}

export const sessionRepository = {
  async create(input: CreateSessionInput) {
    const db = getDb();
    return db.session.create({
      data: {
        userId: input.userId,
        tokenHash: input.tokenHash,
        activeWorkspaceId: input.activeWorkspaceId,
        expiresAt: input.expiresAt,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
        deviceLabel: input.deviceLabel ?? null,
      },
    });
  },

  async findValidByTokenHash(tokenHash: string) {
    const db = getDb();
    return db.session.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            name: true,
            avatarUrl: true,
            emailVerifiedAt: true,
            createdAt: true,
          },
        },
      },
    });
  },

  async rotate(input: {
    sessionId: string;
    tokenHash: string;
    expiresAt: Date;
  }) {
    const db = getDb();
    const now = new Date();
    return db.session.update({
      where: { id: input.sessionId },
      data: {
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        lastRotatedAt: now,
        lastSeenAt: now,
      },
    });
  },

  async touchLastSeen(sessionId: string) {
    const db = getDb();
    return db.session.update({
      where: { id: sessionId },
      data: { lastSeenAt: new Date() },
    });
  },

  async updateActiveWorkspace(sessionId: string, activeWorkspaceId: string) {
    const db = getDb();
    return db.session.update({
      where: { id: sessionId },
      data: { activeWorkspaceId, lastSeenAt: new Date() },
    });
  },

  async listActiveForUser(userId: string) {
    const db = getDb();
    return db.session.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { lastSeenAt: "desc" },
      select: {
        id: true,
        activeWorkspaceId: true,
        expiresAt: true,
        lastSeenAt: true,
        lastRotatedAt: true,
        ipAddress: true,
        deviceLabel: true,
        createdAt: true,
      },
    });
  },

  async revokeByTokenHash(tokenHash: string) {
    const db = getDb();
    return db.session.updateMany({
      where: {
        tokenHash,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });
  },

  async revokeByIdForUser(sessionId: string, userId: string) {
    const db = getDb();
    return db.session.updateMany({
      where: {
        id: sessionId,
        userId,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });
  },

  async revokeOtherSessions(userId: string, currentSessionId: string) {
    const db = getDb();
    return db.session.updateMany({
      where: {
        userId,
        id: { not: currentSessionId },
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });
  },

  async revokeAllForUser(userId: string) {
    const db = getDb();
    return db.session.updateMany({
      where: {
        userId,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });
  },
};
