import { connection, NextResponse, type NextRequest } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import { serializeErrorForClient, ValidationError } from "@/lib/errors";
import {
  createManualActivitySchema,
  listActivitiesFilterSchema,
} from "@/schemas/activity.schema";
import { activityService } from "@/services/activity.service";

export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/workspaces/[workspaceId]/activities">
) {
  await connection();
  try {
    const { workspaceId } = await ctx.params;
    const sp = request.nextUrl.searchParams;

    const parsed = listActivitiesFilterSchema.parse({
      workspaceId,
      source: sp.get("source") ?? undefined,
      type: sp.get("type") ?? undefined,
      repositoryId: sp.get("repositoryId") ?? undefined,
      includeArchived: sp.get("includeArchived") === "true",
      search: sp.get("search") ?? undefined,
      dateFrom: sp.get("dateFrom") ?? undefined,
      dateTo: sp.get("dateTo") ?? undefined,
      groupByCluster: sp.get("groupByCluster") !== "false",
      limit: sp.get("limit") ?? undefined,
    });

    const result = await activityService.listScratchpad(parsed);
    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ZodError) {
      const serialized = serializeErrorForClient(
        new ValidationError(error.issues[0]?.message ?? "Invalid filters")
      );
      return NextResponse.json(serialized.body, { status: serialized.status });
    }
    const serialized = serializeErrorForClient(error);
    return NextResponse.json(serialized.body, { status: serialized.status });
  }
}

export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/workspaces/[workspaceId]/activities">
) {
  try {
    const { workspaceId } = await ctx.params;
    const body = await request.json().catch(() => {
      throw new ValidationError("Invalid JSON request body");
    });

    const parsed = createManualActivitySchema.parse({
      ...(typeof body === "object" && body !== null ? body : {}),
      workspaceId,
    });

    const activity = await activityService.createManualActivity(parsed);
    return NextResponse.json({ activity }, { status: 201 });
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
