import { connection, NextResponse, type NextRequest } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import { serializeErrorForClient, ValidationError } from "@/lib/errors";
import { connectRepositorySchema } from "@/schemas/github.schema";
import { repositoryConnectionService } from "@/services/repository-connection.service";

export async function GET(
  _req: NextRequest,
  ctx: RouteContext<"/api/workspaces/[workspaceId]/repositories">
) {
  await connection();
  try {
    const { workspaceId } = await ctx.params;
    const overview =
      await repositoryConnectionService.listWorkspaceActivityOverview(
        workspaceId
      );
    return NextResponse.json(
      { repositories: overview.repositories },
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
  ctx: RouteContext<"/api/workspaces/[workspaceId]/repositories">
) {
  try {
    const { workspaceId } = await ctx.params;
    const body = await request.json().catch(() => {
      throw new ValidationError("Invalid JSON request body");
    });

    const parsed = connectRepositorySchema.parse({
      ...(typeof body === "object" && body !== null ? body : {}),
      workspaceId,
    });

    const repository =
      await repositoryConnectionService.connectRepository(parsed);
    return NextResponse.json({ repository }, { status: 201 });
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
