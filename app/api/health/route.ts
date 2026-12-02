import { unstable_rethrow } from "next/navigation";
import { connection, NextResponse } from "next/server";
import { serializeErrorForClient } from "@/lib/errors";
import { captureException } from "@/lib/observability";
import { getSystemHealth } from "@/services/health.service";

export async function GET() {
  await connection();
  try {
    const health = await getSystemHealth();
    const statusCode = health.status === "unhealthy" ? 503 : 200;

    return NextResponse.json(health, {
      status: statusCode,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (error) {
    unstable_rethrow(error);
    captureException(error, { action: "GET /api/health" });
    const serialized = serializeErrorForClient(error);
    return NextResponse.json(serialized.body, {
      status: serialized.status,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  }
}
