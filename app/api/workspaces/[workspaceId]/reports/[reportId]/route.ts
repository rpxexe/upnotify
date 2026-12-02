import { connection, NextResponse, type NextRequest } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { serializeErrorForClient } from "@/lib/errors";
import { reportService } from "@/services/report.service";

export async function GET(
  _req: NextRequest,
  ctx: RouteContext<"/api/workspaces/[workspaceId]/reports/[reportId]">
) {
  await connection();
  try {
    const { workspaceId, reportId } = await ctx.params;
    const report = await reportService.getReportDetail(workspaceId, reportId);
    return NextResponse.json(
      { report },
      { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    unstable_rethrow(error);
    const serialized = serializeErrorForClient(error);
    return NextResponse.json(serialized.body, { status: serialized.status });
  }
}
