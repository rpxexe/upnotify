import { connection, NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import { serializeErrorForClient, ValidationError } from "@/lib/errors";
import { createWorkspaceSchema } from "@/schemas/workspace.schema";
import { workspaceService } from "@/services/workspace.service";

export async function GET() {
  await connection();
  try {
    const workspaces = await workspaceService.listForCurrentUser();
    return NextResponse.json(
      { workspaces },
      { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    unstable_rethrow(error);
    const serialized = serializeErrorForClient(error);
    return NextResponse.json(serialized.body, { status: serialized.status });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => {
      throw new ValidationError("Invalid JSON request body");
    });
    const parsed = createWorkspaceSchema.parse(body);
    const workspace = await workspaceService.createWorkspace(parsed);

    return NextResponse.json({ workspace }, { status: 201 });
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
