"use server";

import { revalidatePath } from "next/cache";
import {
  actionFailureFromError,
  actionSuccess,
  type ActionResult,
} from "@/actions/types";
import {
  archiveActivitySchema,
  createManualActivitySchema,
  deleteActivitySchema,
  updateActivitySchema,
} from "@/schemas/activity.schema";
import { activityService } from "@/services/activity.service";

export async function createManualActivityAction(
  input: unknown
): Promise<ActionResult<{ id: string }>> {
  try {
    const parsed = createManualActivitySchema.parse(input);
    const created = await activityService.createManualActivity(parsed);
    revalidatePath("/activity");
    return actionSuccess({ id: created.id });
  } catch (error) {
    return actionFailureFromError(error, {
      action: "createManualActivityAction",
    });
  }
}

export async function updateActivityAction(
  input: unknown
): Promise<ActionResult<{ id: string }>> {
  try {
    const parsed = updateActivitySchema.parse(input);
    const updated = await activityService.updateActivity(parsed);
    revalidatePath("/activity");
    revalidatePath(`/activity/${updated.id}`);
    return actionSuccess({ id: updated.id });
  } catch (error) {
    return actionFailureFromError(error, { action: "updateActivityAction" });
  }
}

export async function archiveActivityAction(
  input: unknown
): Promise<ActionResult<{ id: string; archived: boolean }>> {
  try {
    const parsed = archiveActivitySchema.parse(input);
    const updated = await activityService.archiveActivity(parsed);
    revalidatePath("/activity");
    revalidatePath(`/activity/${updated.id}`);
    return actionSuccess({
      id: updated.id,
      archived: Boolean(updated.archivedAt),
    });
  } catch (error) {
    return actionFailureFromError(error, { action: "archiveActivityAction" });
  }
}

export async function deleteActivityAction(
  input: unknown
): Promise<ActionResult<{ activityId: string }>> {
  try {
    const parsed = deleteActivitySchema.parse(input);
    const result = await activityService.deleteActivity(parsed);
    revalidatePath("/activity");
    return actionSuccess({ activityId: result.activityId });
  } catch (error) {
    return actionFailureFromError(error, { action: "deleteActivityAction" });
  }
}
