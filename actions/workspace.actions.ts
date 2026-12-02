"use server";

import { revalidatePath } from "next/cache";
import {
  actionFailureFromError,
  actionSuccess,
  type ActionResult,
} from "@/actions/types";
import type { WorkspaceRole } from "@/lib/generated/prisma/enums";
import {
  addWorkspaceMemberSchema,
  createWorkspaceSchema,
  removeWorkspaceMemberSchema,
  switchWorkspaceSchema,
  updateWorkspaceMemberRoleSchema,
  updateWorkspaceSchema,
} from "@/schemas/workspace.schema";
import { workspaceService } from "@/services/workspace.service";

export async function createWorkspaceAction(
  input: unknown
): Promise<ActionResult<{ id: string; name: string; slug: string }>> {
  try {
    const parsed = createWorkspaceSchema.parse(input);
    const workspace = await workspaceService.createWorkspace(parsed);
    revalidatePath("/", "layout");
    return actionSuccess({
      id: workspace.id,
      name: workspace.name,
      slug: workspace.slug,
    });
  } catch (error) {
    return actionFailureFromError(error, { action: "createWorkspaceAction" });
  }
}

export async function switchWorkspaceAction(
  input: unknown
): Promise<
  ActionResult<{
    workspaceId: string;
    workspaceName: string;
    workspaceSlug: string;
  }>
> {
  try {
    const parsed = switchWorkspaceSchema.parse(input);
    const result = await workspaceService.switchActiveWorkspace(
      parsed.workspaceId
    );
    revalidatePath("/", "layout");
    return actionSuccess({
      workspaceId: result.workspaceId,
      workspaceName: result.workspaceName,
      workspaceSlug: result.workspaceSlug,
    });
  } catch (error) {
    return actionFailureFromError(error, { action: "switchWorkspaceAction" });
  }
}

export async function updateWorkspaceAction(
  input: unknown
): Promise<ActionResult<{ id: string; name: string }>> {
  try {
    const parsed = updateWorkspaceSchema.parse(input);
    const workspace = await workspaceService.updateWorkspace(parsed);
    revalidatePath("/", "layout");
    return actionSuccess({
      id: workspace.id,
      name: workspace.name,
    });
  } catch (error) {
    return actionFailureFromError(error, { action: "updateWorkspaceAction" });
  }
}

export async function addWorkspaceMemberAction(
  input: unknown
): Promise<ActionResult<{ userId: string; role: WorkspaceRole }>> {
  try {
    const parsed = addWorkspaceMemberSchema.parse(input);
    const member = await workspaceService.addMemberByEmail(parsed);
    revalidatePath("/workspaces");
    revalidatePath("/settings");
    return actionSuccess({
      userId: member.userId,
      role: member.role,
    });
  } catch (error) {
    return actionFailureFromError(error, { action: "addWorkspaceMemberAction" });
  }
}

export async function updateWorkspaceMemberRoleAction(
  input: unknown
): Promise<ActionResult<{ userId: string; role: WorkspaceRole }>> {
  try {
    const parsed = updateWorkspaceMemberRoleSchema.parse(input);
    const updated = await workspaceService.updateMemberRole(parsed);
    revalidatePath("/workspaces");
    revalidatePath("/settings");
    return actionSuccess({
      userId: updated.userId,
      role: updated.role,
    });
  } catch (error) {
    return actionFailureFromError(error, {
      action: "updateWorkspaceMemberRoleAction",
    });
  }
}

export async function removeWorkspaceMemberAction(
  input: unknown
): Promise<ActionResult<{ removedUserId: string }>> {
  try {
    const parsed = removeWorkspaceMemberSchema.parse(input);
    await workspaceService.removeMember(parsed);
    revalidatePath("/", "layout");
    return actionSuccess({ removedUserId: parsed.memberUserId });
  } catch (error) {
    return actionFailureFromError(error, {
      action: "removeWorkspaceMemberAction",
    });
  }
}
