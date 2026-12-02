import {
  hashPassword,
  needsPasswordRehash,
  verifyPassword,
} from "@/lib/auth/password";
import type { AuthenticatedSession } from "@/lib/auth/session";
import {
  generateOpaqueToken,
  hashOpaqueToken,
} from "@/lib/auth/session-token";
import type { getServerEnv } from "@/lib/env";
import {
  ConflictError,
  NotFoundError,
  RateLimitError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/errors";
import { logger } from "@/lib/logger";
import { captureException, withObservedOperation } from "@/lib/observability";
import type { RateLimiter } from "@/lib/security/rate-limit";
import type { WorkspaceRole } from "@/lib/generated/prisma/enums";
import type { SignInInput, SignUpInput } from "@/schemas/auth.schema";
import { slugifyWorkspaceName } from "@/schemas/workspace.schema";

export interface AuthWorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  role: WorkspaceRole;
  memberCount: number;
  createdAt: Date;
}

export interface AuthContext {
  user: {
    id: string;
    email: string;
    name: string;
    avatarUrl: string | null;
    emailVerifiedAt: Date | null;
  };
  sessionId: string;
  workspaces: AuthWorkspaceSummary[];
  activeWorkspace: AuthWorkspaceSummary | null;
}

export interface AuthServiceDeps {
  userRepo: {
    findByEmail: (email: string) => Promise<{
      id: string;
      email: string;
      name: string;
      passwordHash: string;
      avatarUrl: string | null;
      emailVerifiedAt: Date | null;
      createdAt: Date;
    } | null>;
    createWithDefaultWorkspace: (input: {
      email: string;
      name: string;
      passwordHash: string;
      workspaceName: string;
      workspaceSlug: string;
    }) => Promise<{
      user: { id: string; email: string; name: string };
      workspace: { id: string; name: string; slug: string };
    }>;
    updatePasswordHash: (userId: string, passwordHash: string) => Promise<void>;
    updateName?: (
      userId: string,
      name: string
    ) => Promise<{ id: string; name: string; email: string }>;
  };
  workspaceRepo: {
    findBySlug: (slug: string) => Promise<{ id: string } | null>;
    listForUser: (userId: string) => Promise<AuthWorkspaceSummary[]>;
  };
  sessionRepo: {
    listActiveForUser: (userId: string) => Promise<
      Array<{
        id: string;
        activeWorkspaceId: string | null;
        expiresAt: Date;
        lastSeenAt: Date;
        lastRotatedAt: Date;
        ipAddress: string | null;
        deviceLabel: string | null;
        createdAt: Date;
      }>
    >;
    revokeByIdForUser: (
      sessionId: string,
      userId: string
    ) => Promise<{ count: number }>;
    revokeOtherSessions: (
      userId: string,
      currentSessionId: string
    ) => Promise<{ count: number }>;
  };
  tokenRepo: {
    createEmailVerificationToken: (input: {
      userId: string;
      email: string;
      tokenHash: string;
      expiresAt: Date;
    }) => Promise<unknown>;
    consumeEmailVerificationToken: (tokenHash: string) => Promise<{
      id: string;
      email: string;
      name: string;
      emailVerifiedAt: Date | null;
    } | null>;
    createPasswordResetToken: (input: {
      userId: string;
      tokenHash: string;
      expiresAt: Date;
    }) => Promise<unknown>;
    consumePasswordResetToken: (input: {
      tokenHash: string;
      newPasswordHash: string;
    }) => Promise<{ userId: string } | null>;
  };
  createSession: (input: {
    userId: string;
    activeWorkspaceId: string | null;
  }) => Promise<{ sessionId: string; expiresAt: Date }>;
  clearSession: () => Promise<void>;
  getSession: () => Promise<AuthenticatedSession | null>;
  requireActiveSession: () => Promise<AuthenticatedSession>;
  rotateSession: (sessionId: string) => Promise<Date>;
  sendEvent: (name: string, data: Record<string, unknown>) => Promise<unknown>;
  isDbConfigured: () => boolean;
  getEnv: typeof getServerEnv;
  rethrowFrameworkError?: (error: unknown) => void;
  rateLimiter?: RateLimiter;
  resolveClientIp?: () => Promise<string | null>;
}

async function generateUniqueWorkspaceSlug(
  name: string,
  workspaceRepo: AuthServiceDeps["workspaceRepo"]
): Promise<string> {
  const baseSlug = slugifyWorkspaceName(name);
  const existing = await workspaceRepo.findBySlug(baseSlug);
  if (!existing) {
    return baseSlug;
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const suffix = Math.random().toString(36).slice(2, 6);
    const candidate = `${baseSlug}-${suffix}`;
    const conflict = await workspaceRepo.findBySlug(candidate);
    if (!conflict) {
      return candidate;
    }
  }

  return `${baseSlug}-${Date.now().toString(36)}`;
}

export function createAuthService(deps: AuthServiceDeps) {
  async function enforceRateLimit(
    key: string,
    limit: number,
    windowMs: number,
    message: string
  ): Promise<void> {
    if (!deps.rateLimiter) {
      return;
    }
    const check = await deps.rateLimiter.consume(key, limit, windowMs);
    if (!check.allowed) {
      logger.warn("Auth rate limit exceeded", {
        action: key.split(":")[0],
        retryAfterSeconds: check.retryAfterSeconds,
      });
      throw new RateLimitError(message, check.retryAfterSeconds);
    }
  }

  async function getClientIp(): Promise<string> {
    if (!deps.resolveClientIp) {
      return "unknown";
    }
    try {
      return (await deps.resolveClientIp()) || "unknown";
    } catch {
      return "unknown";
    }
  }

  async function issueEmailVerificationForUser(user: {
    id: string;
    email: string;
  }) {
    const env = deps.getEnv();
    const rawToken = generateOpaqueToken();
    const tokenHash = hashOpaqueToken(rawToken);
    const expiresAt = new Date(
      Date.now() + env.EMAIL_VERIFICATION_TTL_HOURS * 60 * 60 * 1000
    );

    await deps.tokenRepo.createEmailVerificationToken({
      userId: user.id,
      email: user.email,
      tokenHash,
      expiresAt,
    });

    const verificationUrl = new URL("/verify-email", env.APP_URL);
    verificationUrl.searchParams.set("token", rawToken);

    try {
      await deps.sendEvent("auth/email.verification.requested", {
        userId: user.id,
        email: user.email,
        verificationUrl: verificationUrl.toString(),
        expiresAt: expiresAt.toISOString(),
      });
    } catch (error) {
      logger.warn("Failed to dispatch auth/email.verification.requested event", {
        userId: user.id,
        err: error,
      });
    }

    return {
      expiresAt,
      devPreviewPath:
        env.NODE_ENV !== "production"
          ? `${verificationUrl.pathname}${verificationUrl.search}`
          : undefined,
    };
  }

  return {
    async signUp(input: SignUpInput) {
      return withObservedOperation(
        "auth.signUp",
        { action: "signUp" },
        async () => {
          const clientIp = await getClientIp();
          await enforceRateLimit(
            `signup:ip:${clientIp}`,
            10,
            60 * 60 * 1000,
            "Too many account registrations from this network. Please try again later."
          );

          const existingUser = await deps.userRepo.findByEmail(input.email);
          if (existingUser) {
            throw new ConflictError("An account with this email already exists.");
          }

          const passwordHash = await hashPassword(input.password);
          const workspaceSlug = await generateUniqueWorkspaceSlug(
            input.workspaceName,
            deps.workspaceRepo
          );

          const { user, workspace } =
            await deps.userRepo.createWithDefaultWorkspace({
              email: input.email,
              name: input.name,
              passwordHash,
              workspaceName: input.workspaceName,
              workspaceSlug,
            });

          await deps.createSession({
            userId: user.id,
            activeWorkspaceId: workspace.id,
          });

          const verification = await issueEmailVerificationForUser({
            id: user.id,
            email: user.email,
          });

          try {
            await deps.sendEvent("auth/user.registered", {
              userId: user.id,
              email: user.email,
              workspaceId: workspace.id,
              workspaceSlug: workspace.slug,
            });
          } catch (error) {
            logger.warn("Failed to dispatch auth/user.registered event", {
              userId: user.id,
              workspaceId: workspace.id,
              err: error,
            });
          }

          logger.info("User signed up and default workspace created", {
            userId: user.id,
            workspaceId: workspace.id,
          });

          return {
            user: {
              id: user.id,
              email: user.email,
              name: user.name,
            },
            workspace: {
              id: workspace.id,
              name: workspace.name,
              slug: workspace.slug,
            },
            verificationPreviewPath: verification.devPreviewPath,
          };
        }
      );
    },

    async signIn(input: SignInInput) {
      return withObservedOperation(
        "auth.signIn",
        { action: "signIn" },
        async () => {
          const clientIp = await getClientIp();
          const emailKey = `signin:email:${input.email.toLowerCase()}`;
          await enforceRateLimit(
            `signin:ip:${clientIp}`,
            25,
            15 * 60 * 1000,
            "Too many login attempts from this network. Please wait before trying again."
          );
          await enforceRateLimit(
            emailKey,
            8,
            15 * 60 * 1000,
            "Too many failed login attempts for this account. Please wait 15 minutes before trying again."
          );

          const user = await deps.userRepo.findByEmail(input.email);
          if (!user) {
            throw new UnauthorizedError("Invalid email or password.");
          }

          const isValid = await verifyPassword(
            input.password,
            user.passwordHash
          );
          if (!isValid) {
            throw new UnauthorizedError("Invalid email or password.");
          }

          if (deps.rateLimiter) {
            await deps.rateLimiter.reset(emailKey);
          }

          if (needsPasswordRehash(user.passwordHash)) {
            const upgradedHash = await hashPassword(input.password);
            await deps.userRepo.updatePasswordHash(user.id, upgradedHash);
          }

          const workspaces = await deps.workspaceRepo.listForUser(user.id);
          const defaultWorkspaceId = workspaces[0]?.id ?? null;

          await deps.createSession({
            userId: user.id,
            activeWorkspaceId: defaultWorkspaceId,
          });

          logger.info("User signed in", {
            userId: user.id,
            workspaceId: defaultWorkspaceId ?? undefined,
          });

          return {
            user: {
              id: user.id,
              email: user.email,
              name: user.name,
            },
            activeWorkspaceId: defaultWorkspaceId,
          };
        }
      );
    },

    async signOut(): Promise<void> {
      await deps.clearSession();
    },

    async requestEmailVerificationForCurrentUser() {
      const session = await deps.requireActiveSession();
      if (session.user.emailVerifiedAt) {
        return {
          alreadyVerified: true,
          expiresAt: null,
          devPreviewPath: undefined,
        };
      }

      const issued = await issueEmailVerificationForUser({
        id: session.user.id,
        email: session.user.email,
      });

      return {
        alreadyVerified: false,
        expiresAt: issued.expiresAt,
        devPreviewPath: issued.devPreviewPath,
      };
    },

    async verifyEmail(rawToken: string) {
      return withObservedOperation(
        "auth.verifyEmail",
        { action: "verifyEmail" },
        async () => {
          const clientIp = await getClientIp();
          await enforceRateLimit(
            `verify:ip:${clientIp}`,
            20,
            15 * 60 * 1000,
            "Too many verification attempts. Please try again later."
          );

          const tokenHash = hashOpaqueToken(rawToken);
          const verifiedUser =
            await deps.tokenRepo.consumeEmailVerificationToken(tokenHash);
          if (!verifiedUser) {
            throw new ValidationError(
              "Verification link is invalid or has expired."
            );
          }

          logger.info("User email verified", { userId: verifiedUser.id });
          return verifiedUser;
        }
      );
    },

    async requestPasswordReset(email: string) {
      return withObservedOperation(
        "auth.requestPasswordReset",
        { action: "requestPasswordReset" },
        async () => {
          const clientIp = await getClientIp();
          await enforceRateLimit(
            `pwdreset:ip:${clientIp}`,
            15,
            30 * 60 * 1000,
            "Too many password reset requests. Please try again later."
          );
          await enforceRateLimit(
            `pwdreset:email:${email.toLowerCase()}`,
            5,
            30 * 60 * 1000,
            "Too many password reset requests for this account. Please try again later."
          );

          const env = deps.getEnv();
          const user = await deps.userRepo.findByEmail(email);

          if (!user) {
            return {
              submitted: true,
              devPreviewPath: undefined,
            };
          }

          const rawToken = generateOpaqueToken();
          const tokenHash = hashOpaqueToken(rawToken);
          const expiresAt = new Date(
            Date.now() + env.PASSWORD_RESET_TTL_MINUTES * 60 * 1000
          );

          await deps.tokenRepo.createPasswordResetToken({
            userId: user.id,
            tokenHash,
            expiresAt,
          });

          const resetUrl = new URL("/reset-password", env.APP_URL);
          resetUrl.searchParams.set("token", rawToken);

          try {
            await deps.sendEvent("auth/password.reset.requested", {
              userId: user.id,
              email: user.email,
              resetUrl: resetUrl.toString(),
              expiresAt: expiresAt.toISOString(),
            });
          } catch (error) {
            logger.warn(
              "Failed to dispatch auth/password.reset.requested event",
              {
                userId: user.id,
                err: error,
              }
            );
          }

          logger.info("Password reset token issued", { userId: user.id });

          return {
            submitted: true,
            devPreviewPath:
              env.NODE_ENV !== "production"
                ? `${resetUrl.pathname}${resetUrl.search}`
                : undefined,
          };
        }
      );
    },

    async resetPassword(rawToken: string, newPassword: string) {
      return withObservedOperation(
        "auth.resetPassword",
        { action: "resetPassword" },
        async () => {
          const tokenHash = hashOpaqueToken(rawToken);
          const newPasswordHash = await hashPassword(newPassword);

          const result = await deps.tokenRepo.consumePasswordResetToken({
            tokenHash,
            newPasswordHash,
          });

          if (!result) {
            throw new ValidationError(
              "Password reset link is invalid or has expired."
            );
          }

          logger.info("User password reset and existing sessions revoked", {
            userId: result.userId,
          });

          return { reset: true, userId: result.userId };
        }
      );
    },

    async listActiveSessionsForCurrentUser() {
      const session = await deps.requireActiveSession();
      const sessions = await deps.sessionRepo.listActiveForUser(
        session.user.id
      );

      return sessions.map((item) => ({
        ...item,
        isCurrent: item.id === session.sessionId,
      }));
    },

    async revokeSessionForCurrentUser(targetSessionId: string) {
      const session = await deps.requireActiveSession();
      const updated = await deps.sessionRepo.revokeByIdForUser(
        targetSessionId,
        session.user.id
      );

      if (updated.count === 0) {
        throw new NotFoundError("Active session not found.");
      }

      if (targetSessionId === session.sessionId) {
        await deps.clearSession();
      }

      return { revokedCurrent: targetSessionId === session.sessionId };
    },

    async revokeOtherSessionsForCurrentUser() {
      const session = await deps.requireActiveSession();
      const updated = await deps.sessionRepo.revokeOtherSessions(
        session.user.id,
        session.sessionId
      );
      return { revokedCount: updated.count };
    },

    async rotateCurrentSession() {
      const session = await deps.requireActiveSession();
      const expiresAt = await deps.rotateSession(session.sessionId);
      return { expiresAt };
    },

    async updateProfileForCurrentUser(input: { name: string }) {
      const session = await deps.requireActiveSession();
      if (!deps.userRepo.updateName) {
        throw new Error("User profile update repository is not configured");
      }
      const updated = await deps.userRepo.updateName(
        session.user.id,
        input.name.trim()
      );
      logger.info("User updated profile name", {
        userId: session.user.id,
      });
      return updated;
    },

    async getAuthContext(): Promise<AuthContext | null> {
      if (!deps.isDbConfigured()) {
        return null;
      }

      try {
        const session = await deps.getSession();
        if (!session) {
          return null;
        }

        const workspaces = await deps.workspaceRepo.listForUser(
          session.user.id
        );
        const activeWorkspace =
          workspaces.find((ws) => ws.id === session.activeWorkspaceId) ??
          workspaces[0] ??
          null;

        return {
          user: {
            id: session.user.id,
            email: session.user.email,
            name: session.user.name,
            avatarUrl: session.user.avatarUrl,
            emailVerifiedAt: session.user.emailVerifiedAt,
          },
          sessionId: session.sessionId,
          workspaces,
          activeWorkspace,
        };
      } catch (error) {
        deps.rethrowFrameworkError?.(error);
        captureException(error, { action: "getAuthContext" });
        return null;
      }
    },
  };
}
