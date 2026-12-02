import { NextResponse } from "next/server";
import { serializeErrorForClient } from "@/lib/errors";
import {
  getRequestCorrelationId,
  readBoundedRequestBody,
} from "@/lib/http/request";
import { captureException } from "@/lib/observability";
import { githubWebhookService } from "@/services/github-webhook.service";

export async function POST(request: Request) {
  const requestId = getRequestCorrelationId(request.headers);

  try {
    const rawBody = await readBoundedRequestBody(request);
    const result = await githubWebhookService.ingestWebhook(
      rawBody,
      request.headers
    );

    const status = result.duplicate || result.status === "IGNORED" ? 200 : 202;

    return NextResponse.json(result, {
      status,
      headers: {
        "Cache-Control": "no-store, max-age=0",
        "X-Request-Id": requestId,
      },
    });
  } catch (error) {
    captureException(error, {
      requestId,
      action: "POST /api/webhooks/github",
    });
    const serialized = serializeErrorForClient(error);
    return NextResponse.json(serialized.body, {
      status: serialized.status,
      headers: {
        "Cache-Control": "no-store, max-age=0",
        "X-Request-Id": requestId,
      },
    });
  }
}
