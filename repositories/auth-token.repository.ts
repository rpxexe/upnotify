import "server-only";

import { getDb } from "@/lib/db";

export const authTokenRepository = {
  async createEmailVerificationToken(input: {
    userId: string;
    email: string;
    tokenHash: string;
    expiresAt: Date;
  }) {
    const db = getDb();
    return db.$transaction(async (tx) => {
      await tx.emailVerificationToken.updateMany({
        where: {
          userId: input.userId,
          consumedAt: null,
        },
        data: {
          consumedAt: new Date(),
        },
      });

      return tx.emailVerificationToken.create({
        data: {
          userId: input.userId,
          email: input.email.toLowerCase(),
          tokenHash: input.tokenHash,
          expiresAt: input.expiresAt,
        },
      });
    });
  },

  async consumeEmailVerificationToken(tokenHash: string) {
    const db = getDb();
    return db.$transaction(async (tx) => {
      const token = await tx.emailVerificationToken.findFirst({
        where: {
          tokenHash,
          consumedAt: null,
          expiresAt: { gt: new Date() },
        },
      });

      if (!token) {
        return null;
      }

      const now = new Date();
      await tx.emailVerificationToken.update({
        where: { id: token.id },
        data: { consumedAt: now },
      });

      const user = await tx.user.update({
        where: { id: token.userId },
        data: { emailVerifiedAt: now },
        select: {
          id: true,
          email: true,
          name: true,
          emailVerifiedAt: true,
        },
      });

      return user;
    });
  },

  async createPasswordResetToken(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
  }) {
    const db = getDb();
    return db.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: {
          userId: input.userId,
          consumedAt: null,
        },
        data: {
          consumedAt: new Date(),
        },
      });

      return tx.passwordResetToken.create({
        data: {
          userId: input.userId,
          tokenHash: input.tokenHash,
          expiresAt: input.expiresAt,
        },
      });
    });
  },

  async consumePasswordResetToken(input: {
    tokenHash: string;
    newPasswordHash: string;
  }) {
    const db = getDb();
    return db.$transaction(async (tx) => {
      const token = await tx.passwordResetToken.findFirst({
        where: {
          tokenHash: input.tokenHash,
          consumedAt: null,
          expiresAt: { gt: new Date() },
        },
      });

      if (!token) {
        return null;
      }

      const now = new Date();
      await tx.passwordResetToken.update({
        where: { id: token.id },
        data: { consumedAt: now },
      });

      await tx.user.update({
        where: { id: token.userId },
        data: { passwordHash: input.newPasswordHash },
      });

      await tx.session.updateMany({
        where: {
          userId: token.userId,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });

      return { userId: token.userId };
    });
  },
};
