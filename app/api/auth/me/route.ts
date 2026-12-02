import { connection, NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { serializeErrorForClient, UnauthorizedError } from "@/lib/errors";
import { authService } from "@/services/auth.service";

export async function GET() {
  await connection();
  try {
    const auth = await authService.getAuthContext();
    if (!auth) {
      throw new UnauthorizedError("Authentication required");
    }

    return NextResponse.json(
      {
        user: auth.user,
        activeWorkspace: auth.activeWorkspace,
        workspaces: auth.workspaces,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store, max-age=0" },
      }
    );
  } catch (error) {
    unstable_rethrow(error);
    const serialized = serializeErrorForClient(error);
    return NextResponse.json(serialized.body, { status: serialized.status });
  }
}
