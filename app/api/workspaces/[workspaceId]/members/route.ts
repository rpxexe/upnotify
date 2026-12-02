import { connection, NextResponse, type NextRequest } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import { serializeErrorForClient, ValidationError } from "@/lib/errors";
import { addWorkspaceMemberSchema } from "@/schemas/workspace.schema";
import { workspaceService } from "@/services/workspace.service";

export async function GET(
  _req: NextRequest,
  ctx: RouteContext<"/api/workspaces/[workspaceId]/members">
) {
  await connection();
  try {
    const { workspaceId } = await ctx.params;
    const members = await workspaceService.listMembersForWorkspace(workspaceId);
    return NextResponse.json(
      { members },
      { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    unstable_rethrow(error);
    const serialized = serializeErrorForClient(error);
    return NextResponse.json(serialized.body, { status: serialized.status });
  }
}

export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/workspaces/[workspaceId]/members">
) {
  try {
    const { workspaceId } = await ctx.params;
    const body = await request.json().catch(() => {
      throw new ValidationError("Invalid JSON request body");
    });

    const parsed = addWorkspaceMemberSchema.parse({
      ...(typeof body === "object" && body !== null ? body : {}),
      workspaceId,
    });

    const member = await workspaceService.addMemberByEmail(parsed);
    return NextResponse.json({ member }, { status: 201 });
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
