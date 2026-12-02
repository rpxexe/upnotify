import "server-only";

import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getServerEnv, isDatabaseConfigured } from "@/lib/env";
import { ConfigurationError, UnauthorizedError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import {
  generateSessionToken,
  hashSessionToken,
  parseDeviceLabel,
  SESSION_COOKIE_NAME,
  signSessionCookieValue,
  verifySignedSessionCookieValue,
} from "@/lib/auth/session-token";
import { sessionRepository } from "@/repositories/session.repository";

const DEV_FALLBACK_SECRET = "upnotify-dev-only-session-secret-change-in-prod";
let warnedMissingSecret = false;

function getSessionSecret(): string {
  const env = getServerEnv();
  if (env.AUTH_SECRET) {
    return env.AUTH_SECRET;
  }

  if (env.NODE_ENV === "production") {
    throw new ConfigurationError(
      "AUTH_SECRET must be set (minimum 32 characters) in production."
    );
  }

  if (!warnedMissingSecret) {
    warnedMissingSecret = true;
    logger.warn(
      "AUTH_SECRET is not set; using ephemeral development fallback secret"
    );
  }

  return DEV_FALLBACK_SECRET;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  emailVerifiedAt: Date | null;
  createdAt: Date;
}

export interface AuthenticatedSession {
  sessionId: string;
  tokenHash: string;
  activeWorkspaceId: string | null;
  expiresAt: Date;
  lastRotatedAt: Date;
  lastSeenAt: Date;
  user: SessionUser;
}

async function setSignedSessionCookie(
  rawToken: string,
  expiresAt: Date
): Promise<void> {
  const env = getServerEnv();
  const signedCookie = signSessionCookieValue(rawToken, getSessionSecret());
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, signedCookie, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function createUserSession(input: {
  userId: string;
  activeWorkspaceId: string | null;
}): Promise<{ sessionId: string; expiresAt: Date }> {
  const env = getServerEnv();
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(
    Date.now() + env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000
  );

  const headerStore = await headers();
  const forwardedFor = headerStore.get("x-forwarded-for");
  const ipAddress = forwardedFor?.split(",")[0]?.trim() ?? null;
  const userAgent = headerStore.get("user-agent");
  const deviceLabel = parseDeviceLabel(userAgent);

  const created = await sessionRepository.create({
    userId: input.userId,
    tokenHash,
    activeWorkspaceId: input.activeWorkspaceId,
    expiresAt,
    ipAddress,
    userAgent,
    deviceLabel,
  });

  await setSignedSessionCookie(rawToken, expiresAt);

  return { sessionId: created.id, expiresAt };
}

export function shouldRotateSession(session: {
  lastRotatedAt: Date;
}): boolean {
  const env = getServerEnv();
  const rotationMs = env.SESSION_ROTATION_HOURS * 60 * 60 * 1000;
  return Date.now() - session.lastRotatedAt.getTime() >= rotationMs;
}

export async function rotateSessionCookieAndToken(
  sessionId: string
): Promise<Date> {
  const env = getServerEnv();
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(
    Date.now() + env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000
  );

  await sessionRepository.rotate({
    sessionId,
    tokenHash,
    expiresAt,
  });

  await setSignedSessionCookie(rawToken, expiresAt);
  return expiresAt;
}

export const getCurrentSession = cache(
  async (): Promise<AuthenticatedSession | null> => {
    if (!isDatabaseConfigured()) {
      return null;
    }

    const cookieStore = await cookies();
    const rawCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!rawCookie) {
      return null;
    }

    const rawToken = verifySignedSessionCookieValue(
      rawCookie,
      getSessionSecret()
    );
    if (!rawToken) {
      return null;
    }

    const tokenHash = hashSessionToken(rawToken);
    const session = await sessionRepository.findValidByTokenHash(tokenHash);
    if (!session) {
      return null;
    }

    return {
      sessionId: session.id,
      tokenHash: session.tokenHash,
      activeWorkspaceId: session.activeWorkspaceId,
      expiresAt: session.expiresAt,
      lastRotatedAt: session.lastRotatedAt,
      lastSeenAt: session.lastSeenAt,
      user: session.user,
    };
  }
);

export async function getCurrentUser(): Promise<SessionUser | null> {
  const session = await getCurrentSession();
  return session?.user ?? null;
}

export async function requireSession(): Promise<AuthenticatedSession> {
  const session = await getCurrentSession();
  if (!session) {
    throw new UnauthorizedError("Please sign in to continue.");
  }

  if (shouldRotateSession(session)) {
    try {
      const nextExpiry = await rotateSessionCookieAndToken(session.sessionId);
      session.expiresAt = nextExpiry;
      session.lastRotatedAt = new Date();
    } catch {
      // Cookie mutation is unavailable during RSC render; touch lastSeenAt instead.
      await sessionRepository.touchLastSeen(session.sessionId).catch(() => {});
    }
  }

  return session;
}

export async function requireUser(): Promise<SessionUser> {
  const session = await requireSession();
  return session.user;
}

export async function requirePageAuth(
  redirectTo = "/sign-in"
): Promise<AuthenticatedSession> {
  const session = await getCurrentSession();
  if (!session) {
    redirect(redirectTo);
  }
  return session;
}

export async function clearCurrentSession(): Promise<void> {
  const cookieStore = await cookies();
  const rawCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (rawCookie && isDatabaseConfigured()) {
    const rawToken = verifySignedSessionCookieValue(
      rawCookie,
      getSessionSecret()
    );
    if (rawToken) {
      await sessionRepository.revokeByTokenHash(hashSessionToken(rawToken));
    }
  }

  cookieStore.delete(SESSION_COOKIE_NAME);
}
