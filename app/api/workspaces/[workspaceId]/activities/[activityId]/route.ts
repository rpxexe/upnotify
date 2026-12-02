import { connection, NextResponse, type NextRequest } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import { serializeErrorForClient, ValidationError } from "@/lib/errors";
import {
  archiveActivitySchema,
  updateActivitySchema,
} from "@/schemas/activity.schema";
import { activityService } from "@/services/activity.service";

export async function GET(
  _req: NextRequest,
  ctx: RouteContext<"/api/workspaces/[workspaceId]/activities/[activityId]">
) {
  await connection();
  try {
    const { workspaceId, activityId } = await ctx.params;
    const activity = await activityService.getActivityDetail(
      workspaceId,
      activityId
    );
    return NextResponse.json(
      { activity },
      { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    unstable_rethrow(error);
    const serialized = serializeErrorForClient(error);
    return NextResponse.json(serialized.body, { status: serialized.status });
  }
}

export async function PATCH(
  request: NextRequest,
  ctx: RouteContext<"/api/workspaces/[workspaceId]/activities/[activityId]">
) {
  try {
    const { workspaceId, activityId } = await ctx.params;
    const body = await request.json().catch(() => {
      throw new ValidationError("Invalid JSON request body");
    });

    const payload =
      typeof body === "object" && body !== null
        ? (body as Record<string, unknown>)
        : {};

    if (typeof payload.archived === "boolean" && !("summaryTitle" in payload)) {
      const parsed = archiveActivitySchema.parse({
        workspaceId,
        activityId,
        archived: payload.archived,
      });
      const activity = await activityService.archiveActivity(parsed);
      return NextResponse.json({ activity }, { status: 200 });
    }

    const parsed = updateActivitySchema.parse({
      ...payload,
      workspaceId,
      activityId,
    });
    const activity = await activityService.updateActivity(parsed);
    return NextResponse.json({ activity }, { status: 200 });
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ZodError) {
      const serialized = serializeErrorForClient(
        new ValidationError(error.issues[0]?.message ?? "Invalid input")
      );
      return NextResponse.json(serialized.body, { status: serialized.status });
    }
    const serialized = serializeErrorForClient(error);
    return NextResponse.json(serialized.body, { status: serialized.status });
  }
}

export async function DELETE(
  _req: NextRequest,
  ctx: RouteContext<"/api/workspaces/[workspaceId]/activities/[activityId]">
) {
  try {
    const { workspaceId, activityId } = await ctx.params;
    const result = await activityService.deleteActivity({
      workspaceId,
      activityId,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    unstable_rethrow(error);
    const serialized = serializeErrorForClient(error);
    return NextResponse.json(serialized.body, { status: serialized.status });
  }
}
