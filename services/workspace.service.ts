import "server-only";

import { inngest } from "@/inngest/client";
import { requireSession } from "@/lib/auth/session";
import { sessionRepository } from "@/repositories/session.repository";
import { userRepository } from "@/repositories/user.repository";
import { workspaceRepository } from "@/repositories/workspace.repository";
import { createWorkspaceService } from "@/services/workspace.core";

export const workspaceService = createWorkspaceService({
  workspaceRepo: workspaceRepository,
  userRepo: userRepository,
  sessionRepo: sessionRepository,
  requireActiveSession: requireSession,
  sendEvent: (name, data) => inngest.send({ name, data } as never),
});
