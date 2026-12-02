import type { WorkspaceRole } from "@/lib/generated/prisma/enums";

const ROLE_RANK: Record<WorkspaceRole, number> = {
  VIEWER: 10,
  MEMBER: 20,
  ADMIN: 30,
  OWNER: 40,
};

export function hasMinimumRole(
  actualRole: WorkspaceRole,
  requiredRole: WorkspaceRole
): boolean {
  return ROLE_RANK[actualRole] >= ROLE_RANK[requiredRole];
}

export function canManageMembers(actorRole: WorkspaceRole): boolean {
  return hasMinimumRole(actorRole, "ADMIN");
}

export function canAssignRole(
  actorRole: WorkspaceRole,
  targetRole: WorkspaceRole
): boolean {
  if (actorRole === "OWNER") {
    return true;
  }
  if (actorRole === "ADMIN") {
    return targetRole === "MEMBER" || targetRole === "VIEWER";
  }
  return false;
}

export function canModifyMember(
  actorRole: WorkspaceRole,
  targetCurrentRole: WorkspaceRole
): boolean {
  if (actorRole === "OWNER") {
    return true;
  }
  if (actorRole === "ADMIN") {
    return targetCurrentRole === "MEMBER" || targetCurrentRole === "VIEWER";
  }
  return false;
}

export function getRoleLabel(role: WorkspaceRole): string {
  switch (role) {
    case "OWNER":
      return "Owner";
    case "ADMIN":
      return "Admin";
    case "MEMBER":
      return "Member";
    case "VIEWER":
      return "Viewer";
  }
}
