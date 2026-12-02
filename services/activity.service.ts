import "server-only";

import { requireSession } from "@/lib/auth/session";
import { activityRepository } from "@/repositories/activity.repository";
import { repositoryConnectionRepository } from "@/repositories/repository-connection.repository";
import { createActivityService } from "@/services/activity.core";
import { workspaceService } from "@/services/workspace.service";

export type { ActivityRecord } from "@/services/activity.core";

export const activityService = createActivityService({
  requireActiveSession: requireSession,
  requireWorkspaceAccess: workspaceService.requireWorkspaceAccess,
  repoConnectionRepo: repositoryConnectionRepository,
  activityRepo: activityRepository,
});
