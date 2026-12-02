import "server-only";

import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { inngest } from "@/inngest/client";
import {
  clearCurrentSession,
  createUserSession,
  getCurrentSession,
  requireSession,
  rotateSessionCookieAndToken,
} from "@/lib/auth/session";
import { getServerEnv, isDatabaseConfigured } from "@/lib/env";
import { getSharedAuthRateLimiter } from "@/lib/security/rate-limit";
import { authTokenRepository } from "@/repositories/auth-token.repository";
import { sessionRepository } from "@/repositories/session.repository";
import { userRepository } from "@/repositories/user.repository";
import { workspaceRepository } from "@/repositories/workspace.repository";
import { createAuthService } from "@/services/auth.core";

export type { AuthContext } from "@/services/auth.core";

export const authService = createAuthService({
  userRepo: userRepository,
  workspaceRepo: workspaceRepository,
  sessionRepo: sessionRepository,
  tokenRepo: authTokenRepository,
  createSession: createUserSession,
  clearSession: clearCurrentSession,
  getSession: getCurrentSession,
  requireActiveSession: requireSession,
  rotateSession: rotateSessionCookieAndToken,
  sendEvent: (name, data) => inngest.send({ name, data } as never),
  isDbConfigured: isDatabaseConfigured,
  getEnv: getServerEnv,
  rethrowFrameworkError: unstable_rethrow,
  rateLimiter: getSharedAuthRateLimiter(),
  resolveClientIp: async () => {
    try {
      const h = await headers();
      const forwarded = h.get("x-forwarded-for");
      return (
        forwarded?.split(",")[0]?.trim() ?? h.get("x-real-ip")?.trim() ?? null
      );
    } catch {
      return null;
    }
  },
});
