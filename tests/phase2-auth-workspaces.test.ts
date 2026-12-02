import assert from "node:assert/strict";
import test from "node:test";
import { hashOpaqueToken } from "@/lib/auth/session-token";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/errors";
import { parseServerEnv } from "@/lib/env";
import type { WorkspaceRole } from "@/lib/generated/prisma/enums";
import { createAuthService } from "@/services/auth.core";
import { createWorkspaceService } from "@/services/workspace.core";

interface StoredUser {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  avatarUrl: string | null;
  emailVerifiedAt: Date | null;
  createdAt: Date;
}

interface StoredWorkspace {
  id: string;
  name: string;
  slug: string;
  createdAt: Date;
}

interface StoredMember {
  id: string;
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
}

interface StoredSession {
  id: string;
  userId: string;
  tokenHash: string;
  activeWorkspaceId: string | null;
  expiresAt: Date;
  lastSeenAt: Date;
  lastRotatedAt: Date;
  revokedAt: Date | null;
  ipAddress: string | null;
  deviceLabel: string | null;
  createdAt: Date;
}

interface StoredToken {
  id: string;
  userId: string;
  email?: string;
  tokenHash: string;
  expiresAt: Date;
  consumedAt: Date | null;
}

function createInMemoryHarness() {
  let seq = 1;
  const nextId = (prefix: string) => `${prefix}_${seq++}`;

  const users = new Map<string, StoredUser>();
  const workspaces = new Map<string, StoredWorkspace>();
  const members: StoredMember[] = [];
  const sessions = new Map<string, StoredSession>();
  const verificationTokens: StoredToken[] = [];
  const resetTokens: StoredToken[] = [];
  const events: Array<{ name: string; data: Record<string, unknown> }> = [];

  let activeCookieSessionId: string | null = null;

  const env = parseServerEnv({
    NODE_ENV: "development",
    APP_URL: "http://localhost:3000",
    AUTH_SECRET: "test-auth-secret-minimum-32-characters-long",
    DATABASE_URL: "postgresql://localhost/test",
  });

  const userRepo = {
    async findByEmail(email: string) {
      const lower = email.toLowerCase();
      for (const user of users.values()) {
        if (user.email === lower) return user;
      }
      return null;
    },
    async createWithDefaultWorkspace(input: {
      email: string;
      name: string;
      passwordHash: string;
      workspaceName: string;
      workspaceSlug: string;
    }) {
      const userId = nextId("usr");
      const user: StoredUser = {
        id: userId,
        email: input.email.toLowerCase(),
        name: input.name,
        passwordHash: input.passwordHash,
        avatarUrl: null,
        emailVerifiedAt: null,
        createdAt: new Date(),
      };
      users.set(userId, user);

      const wsId = nextId("ws");
      const workspace: StoredWorkspace = {
        id: wsId,
        name: input.workspaceName,
        slug: input.workspaceSlug,
        createdAt: new Date(),
      };
      workspaces.set(wsId, workspace);
      members.push({
        id: nextId("mem"),
        workspaceId: wsId,
        userId,
        role: "OWNER",
      });

      return {
        user: { id: user.id, email: user.email, name: user.name },
        workspace: {
          id: workspace.id,
          name: workspace.name,
          slug: workspace.slug,
        },
      };
    },
    async updatePasswordHash(userId: string, passwordHash: string) {
      const user = users.get(userId);
      if (user) user.passwordHash = passwordHash;
    },
  };

  const workspaceRepo = {
    async findBySlug(slug: string) {
      for (const ws of workspaces.values()) {
        if (ws.slug === slug) return { id: ws.id };
      }
      return null;
    },
    async findMembership(userId: string, workspaceId: string) {
      const membership = members.find(
        (m) => m.userId === userId && m.workspaceId === workspaceId
      );
      if (!membership) return null;
      const ws = workspaces.get(workspaceId)!;
      return {
        ...membership,
        workspace: { id: ws.id, name: ws.name, slug: ws.slug },
      };
    },
    async listForUser(userId: string) {
      return members
        .filter((m) => m.userId === userId)
        .map((m) => {
          const ws = workspaces.get(m.workspaceId)!;
          const memberCount = members.filter(
            (x) => x.workspaceId === ws.id
          ).length;
          return {
            id: ws.id,
            name: ws.name,
            slug: ws.slug,
            role: m.role,
            memberCount,
            createdAt: ws.createdAt,
          };
        });
    },
    async createForOwner(input: {
      ownerUserId: string;
      name: string;
      slug: string;
    }) {
      const wsId = nextId("ws");
      const ws: StoredWorkspace = {
        id: wsId,
        name: input.name,
        slug: input.slug,
        createdAt: new Date(),
      };
      workspaces.set(wsId, ws);
      members.push({
        id: nextId("mem"),
        workspaceId: wsId,
        userId: input.ownerUserId,
        role: "OWNER",
      });
      return { id: ws.id, name: ws.name, slug: ws.slug };
    },
    async updateName(workspaceId: string, name: string) {
      const ws = workspaces.get(workspaceId)!;
      ws.name = name;
      return { id: ws.id, name: ws.name, slug: ws.slug };
    },
    async listMembers(workspaceId: string) {
      return members
        .filter((m) => m.workspaceId === workspaceId)
        .map((m) => {
          const user = users.get(m.userId)!;
          return {
            id: m.id,
            workspaceId: m.workspaceId,
            userId: m.userId,
            role: m.role,
            user: {
              id: user.id,
              name: user.name,
              email: user.email,
              avatarUrl: user.avatarUrl,
              emailVerifiedAt: user.emailVerifiedAt,
            },
          };
        });
    },
    async addMember(input: {
      workspaceId: string;
      userId: string;
      role: WorkspaceRole;
    }) {
      const member: StoredMember = {
        id: nextId("mem"),
        workspaceId: input.workspaceId,
        userId: input.userId,
        role: input.role,
      };
      members.push(member);
      const user = users.get(input.userId)!;
      return {
        id: member.id,
        workspaceId: member.workspaceId,
        userId: member.userId,
        role: member.role,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          avatarUrl: user.avatarUrl,
          emailVerifiedAt: user.emailVerifiedAt,
        },
      };
    },
    async updateMemberRole(input: {
      workspaceId: string;
      userId: string;
      role: WorkspaceRole;
    }) {
      const member = members.find(
        (m) => m.workspaceId === input.workspaceId && m.userId === input.userId
      )!;
      member.role = input.role;
      return { userId: member.userId, role: member.role };
    },
    async removeMember(workspaceId: string, userId: string) {
      const idx = members.findIndex(
        (m) => m.workspaceId === workspaceId && m.userId === userId
      );
      if (idx >= 0) members.splice(idx, 1);
      return { removed: true };
    },
    async countOwners(workspaceId: string) {
      return members.filter(
        (m) => m.workspaceId === workspaceId && m.role === "OWNER"
      ).length;
    },
  };

  const sessionRepo = {
    async updateActiveWorkspace(sessionId: string, activeWorkspaceId: string) {
      const s = sessions.get(sessionId);
      if (s) s.activeWorkspaceId = activeWorkspaceId;
    },
    async listActiveForUser(userId: string) {
      return [...sessions.values()].filter(
        (s) =>
          s.userId === userId &&
          s.revokedAt === null &&
          s.expiresAt > new Date()
      );
    },
    async revokeByIdForUser(sessionId: string, userId: string) {
      const s = sessions.get(sessionId);
      if (!s || s.userId !== userId || s.revokedAt !== null) {
        return { count: 0 };
      }
      s.revokedAt = new Date();
      return { count: 1 };
    },
    async revokeOtherSessions(userId: string, currentSessionId: string) {
      let count = 0;
      for (const s of sessions.values()) {
        if (
          s.userId === userId &&
          s.id !== currentSessionId &&
          s.revokedAt === null
        ) {
          s.revokedAt = new Date();
          count += 1;
        }
      }
      return { count };
    },
  };

  const tokenRepo = {
    async createEmailVerificationToken(input: {
      userId: string;
      email: string;
      tokenHash: string;
      expiresAt: Date;
    }) {
      verificationTokens.push({
        id: nextId("evt"),
        userId: input.userId,
        email: input.email,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        consumedAt: null,
      });
    },
    async consumeEmailVerificationToken(tokenHash: string) {
      const token = verificationTokens.find(
        (t) =>
          t.tokenHash === tokenHash &&
          t.consumedAt === null &&
          t.expiresAt > new Date()
      );
      if (!token) return null;
      token.consumedAt = new Date();
      const user = users.get(token.userId)!;
      user.emailVerifiedAt = new Date();
      return {
        id: user.id,
        email: user.email,
        name: user.name,
        emailVerifiedAt: user.emailVerifiedAt,
      };
    },
    async createPasswordResetToken(input: {
      userId: string;
      tokenHash: string;
      expiresAt: Date;
    }) {
      resetTokens.push({
        id: nextId("prt"),
        userId: input.userId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        consumedAt: null,
      });
    },
    async consumePasswordResetToken(input: {
      tokenHash: string;
      newPasswordHash: string;
    }) {
      const token = resetTokens.find(
        (t) =>
          t.tokenHash === input.tokenHash &&
          t.consumedAt === null &&
          t.expiresAt > new Date()
      );
      if (!token) return null;
      token.consumedAt = new Date();
      const user = users.get(token.userId)!;
      user.passwordHash = input.newPasswordHash;
      for (const s of sessions.values()) {
        if (s.userId === user.id && s.revokedAt === null) {
          s.revokedAt = new Date();
        }
      }
      return { userId: user.id };
    },
  };

  async function getSession() {
    if (!activeCookieSessionId) return null;
    const s = sessions.get(activeCookieSessionId);
    if (!s || s.revokedAt !== null || s.expiresAt <= new Date()) {
      return null;
    }
    const user = users.get(s.userId)!;
    return {
      sessionId: s.id,
      tokenHash: s.tokenHash,
      activeWorkspaceId: s.activeWorkspaceId,
      expiresAt: s.expiresAt,
      lastRotatedAt: s.lastRotatedAt,
      lastSeenAt: s.lastSeenAt,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
        emailVerifiedAt: user.emailVerifiedAt,
        createdAt: user.createdAt,
      },
    };
  }

  async function requireActiveSession() {
    const s = await getSession();
    if (!s) {
      throw new UnauthorizedError("Please sign in to continue.");
    }
    return s;
  }

  const authService = createAuthService({
    userRepo,
    workspaceRepo,
    sessionRepo,
    tokenRepo,
    async createSession(input) {
      const id = nextId("ses");
      const now = new Date();
      const expiresAt = new Date(Date.now() + 14 * 86400 * 1000);
      sessions.set(id, {
        id,
        userId: input.userId,
        tokenHash: hashOpaqueToken(id),
        activeWorkspaceId: input.activeWorkspaceId,
        expiresAt,
        lastSeenAt: now,
        lastRotatedAt: now,
        revokedAt: null,
        ipAddress: "127.0.0.1",
        deviceLabel: "Chrome on Windows",
        createdAt: now,
      });
      activeCookieSessionId = id;
      return { sessionId: id, expiresAt };
    },
    async clearSession() {
      if (activeCookieSessionId) {
        const s = sessions.get(activeCookieSessionId);
        if (s) s.revokedAt = new Date();
      }
      activeCookieSessionId = null;
    },
    getSession,
    requireActiveSession,
    async rotateSession(sessionId) {
      const s = sessions.get(sessionId)!;
      s.tokenHash = hashOpaqueToken(`${sessionId}-${Date.now()}`);
      s.lastRotatedAt = new Date();
      s.expiresAt = new Date(Date.now() + 14 * 86400 * 1000);
      return s.expiresAt;
    },
    async sendEvent(name, data) {
      events.push({ name, data });
    },
    isDbConfigured: () => true,
    getEnv: () => env,
  });

  const workspaceService = createWorkspaceService({
    workspaceRepo,
    userRepo,
    sessionRepo,
    requireActiveSession,
    async sendEvent(name, data) {
      events.push({ name, data });
    },
  });

  return {
    authService,
    workspaceService,
    users,
    sessions,
    events,
    setActiveSession: (sessionId: string | null) => {
      activeCookieSessionId = sessionId;
    },
    getActiveSessionId: () => activeCookieSessionId,
  };
}

test("registration creates user with Argon2id hash, OWNER workspace, session, and verification token", async () => {
  const h = createInMemoryHarness();
  const result = await h.authService.signUp({
    name: "Alice Owner",
    email: "alice@upnotify.dev",
    password: "super-secure-password-123",
    workspaceName: "Alice Org",
  });

  assert.equal(result.user.email, "alice@upnotify.dev");
  assert.equal(result.workspace.slug, "alice-org");
  assert.ok(result.verificationPreviewPath?.startsWith("/verify-email?token="));

  const storedUser = await h.users.get(result.user.id)!;
  assert.ok(storedUser.passwordHash.startsWith("$argon2id$"));

  const ctx = await h.authService.getAuthContext();
  assert.ok(ctx);
  assert.equal(ctx.activeWorkspace?.id, result.workspace.id);
  assert.equal(ctx.activeWorkspace?.role, "OWNER");
});

test("duplicate email registration is rejected with ConflictError", async () => {
  const h = createInMemoryHarness();
  await h.authService.signUp({
    name: "Alice",
    email: "dup@upnotify.dev",
    password: "password-1234",
    workspaceName: "Org One",
  });

  await assert.rejects(
    () =>
      h.authService.signUp({
        name: "Alice Two",
        email: "DUP@upnotify.dev",
        password: "password-5678",
        workspaceName: "Org Two",
      }),
    ConflictError
  );
});

test("invalid login rejects unknown email and wrong password", async () => {
  const h = createInMemoryHarness();
  await h.authService.signUp({
    name: "Bob",
    email: "bob@upnotify.dev",
    password: "correct-password-99",
    workspaceName: "Bob Org",
  });
  await h.authService.signOut();

  await assert.rejects(
    () =>
      h.authService.signIn({
        email: "nobody@upnotify.dev",
        password: "correct-password-99",
      }),
    UnauthorizedError
  );

  await assert.rejects(
    () =>
      h.authService.signIn({
        email: "bob@upnotify.dev",
        password: "wrong-password-99",
      }),
    UnauthorizedError
  );
});

test("authenticated session, rotation, email verification, password reset, and logout", async () => {
  const h = createInMemoryHarness();
  const signup = await h.authService.signUp({
    name: "Carol",
    email: "carol@upnotify.dev",
    password: "initial-password-123",
    workspaceName: "Carol Org",
  });

  const firstSessionId = h.getActiveSessionId()!;
  const beforeRotateHash = h.sessions.get(firstSessionId)!.tokenHash;
  await h.authService.rotateCurrentSession();
  const afterRotateHash = h.sessions.get(firstSessionId)!.tokenHash;
  assert.notEqual(beforeRotateHash, afterRotateHash);

  // Email verification flow
  const verifyToken = new URL(
    signup.verificationPreviewPath!,
    "http://localhost:3000"
  ).searchParams.get("token")!;
  const verified = await h.authService.verifyEmail(verifyToken);
  assert.ok(verified.emailVerifiedAt);

  // Logout revokes session and clears auth context
  await h.authService.signOut();
  assert.equal(await h.authService.getAuthContext(), null);

  // Password reset revokes all active sessions
  await h.authService.signIn({
    email: "carol@upnotify.dev",
    password: "initial-password-123",
  });
  const sessionBeforeReset = h.getActiveSessionId()!;

  const resetReq = await h.authService.requestPasswordReset(
    "carol@upnotify.dev"
  );
  const resetToken = new URL(
    resetReq.devPreviewPath!,
    "http://localhost:3000"
  ).searchParams.get("token")!;
  await h.authService.resetPassword(resetToken, "new-argon2id-password-456");

  assert.ok(h.sessions.get(sessionBeforeReset)!.revokedAt !== null);
  assert.equal(await h.authService.getAuthContext(), null);

  // Old password fails, new password succeeds
  await assert.rejects(
    () =>
      h.authService.signIn({
        email: "carol@upnotify.dev",
        password: "initial-password-123",
      }),
    UnauthorizedError
  );
  await h.authService.signIn({
    email: "carol@upnotify.dev",
    password: "new-argon2id-password-456",
  });
  assert.ok(await h.authService.getAuthContext());
});

test("unauthorized cross-tenant workspace access is rejected even when client supplies workspaceId", async () => {
  const h = createInMemoryHarness();
  const alice = await h.authService.signUp({
    name: "Alice",
    email: "alice-tenant@upnotify.dev",
    password: "password-1234",
    workspaceName: "Alice Secret Tenant",
  });
  await h.authService.signOut();

  await h.authService.signUp({
    name: "Mallory",
    email: "mallory@upnotify.dev",
    password: "password-1234",
    workspaceName: "Mallory Tenant",
  });

  // Mallory attempts to access or switch to Alice's workspaceId directly
  await assert.rejects(
    () => h.workspaceService.switchActiveWorkspace(alice.workspace.id),
    NotFoundError
  );
  await assert.rejects(
    () => h.workspaceService.listMembersForWorkspace(alice.workspace.id),
    NotFoundError
  );
  await assert.rejects(
    () =>
      h.workspaceService.updateWorkspace({
        workspaceId: alice.workspace.id,
        name: "Hacked Name",
      }),
    NotFoundError
  );
});

test("workspace role restrictions enforce OWNER, ADMIN, MEMBER, and VIEWER boundaries", async () => {
  const h = createInMemoryHarness();

  // Register teammate accounts first
  const memberUser = await h.authService.signUp({
    name: "Member User",
    email: "member@upnotify.dev",
    password: "password-1234",
    workspaceName: "Member Personal",
  });
  await h.authService.signOut();

  const adminUser = await h.authService.signUp({
    name: "Admin User",
    email: "admin@upnotify.dev",
    password: "password-1234",
    workspaceName: "Admin Personal",
  });
  await h.authService.signOut();

  // Owner creates shared workspace and invites Admin + Member
  const owner = await h.authService.signUp({
    name: "Owner User",
    email: "owner@upnotify.dev",
    password: "password-1234",
    workspaceName: "Shared Corp",
  });

  await h.workspaceService.addMemberByEmail({
    workspaceId: owner.workspace.id,
    email: "admin@upnotify.dev",
    role: "ADMIN",
  });
  await h.workspaceService.addMemberByEmail({
    workspaceId: owner.workspace.id,
    email: "member@upnotify.dev",
    role: "MEMBER",
  });

  // Owner cannot demote or remove the last OWNER
  await assert.rejects(
    () =>
      h.workspaceService.updateMemberRole({
        workspaceId: owner.workspace.id,
        memberUserId: owner.user.id,
        role: "ADMIN",
      }),
    ValidationError
  );
  await assert.rejects(
    () =>
      h.workspaceService.removeMember({
        workspaceId: owner.workspace.id,
        memberUserId: owner.user.id,
      }),
    ValidationError
  );

  // Switch to Member session: Member cannot rename workspace or add/modify members
  await h.authService.signOut();
  await h.authService.signIn({
    email: "member@upnotify.dev",
    password: "password-1234",
  });

  await assert.rejects(
    () =>
      h.workspaceService.updateWorkspace({
        workspaceId: owner.workspace.id,
        name: "Member Rename Attempt",
      }),
    ForbiddenError
  );
  await assert.rejects(
    () =>
      h.workspaceService.addMemberByEmail({
        workspaceId: owner.workspace.id,
        email: "someone@upnotify.dev",
        role: "VIEWER",
      }),
    ForbiddenError
  );

  // Switch to Admin session: Admin can rename workspace and promote Member -> Viewer,
  // but CANNOT promote anyone to OWNER or modify/remove the OWNER
  await h.authService.signOut();
  await h.authService.signIn({
    email: "admin@upnotify.dev",
    password: "password-1234",
  });

  const renamed = await h.workspaceService.updateWorkspace({
    workspaceId: owner.workspace.id,
    name: "Shared Corp Updated",
  });
  assert.equal(renamed.name, "Shared Corp Updated");

  await h.workspaceService.updateMemberRole({
    workspaceId: owner.workspace.id,
    memberUserId: memberUser.user.id,
    role: "VIEWER",
  });

  await assert.rejects(
    () =>
      h.workspaceService.updateMemberRole({
        workspaceId: owner.workspace.id,
        memberUserId: memberUser.user.id,
        role: "OWNER",
      }),
    ForbiddenError
  );
  await assert.rejects(
    () =>
      h.workspaceService.removeMember({
        workspaceId: owner.workspace.id,
        memberUserId: owner.user.id,
      }),
    ForbiddenError
  );

  // Verify Admin's userId is unused warning-free
  assert.ok(adminUser.user.id);
});
