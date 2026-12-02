import { NextResponse } from "next/server";
import { serializeErrorForClient } from "@/lib/errors";
import {
  getRequestCorrelationId,
  readBoundedRequestBody,
} from "@/lib/http/request";
import { captureException } from "@/lib/observability";
import { whatsappService } from "@/services/whatsapp.service";

export async function GET(request: Request) {
  const requestId = getRequestCorrelationId(request.headers);

  try {
    const url = new URL(request.url);
    const challenge = await whatsappService.verifyWebhookChallenge({
      mode: url.searchParams.get("hub.mode"),
      verifyToken: url.searchParams.get("hub.verify_token"),
      challenge: url.searchParams.get("hub.challenge"),
    });

    return new Response(challenge, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store, max-age=0",
        "X-Request-Id": requestId,
      },
    });
  } catch (error) {
    captureException(error, {
      requestId,
      action: "GET /api/webhooks/whatsapp",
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

export async function POST(request: Request) {
  const requestId = getRequestCorrelationId(request.headers);

  try {
    const rawBody = await readBoundedRequestBody(request);
    const signature = request.headers.get("x-hub-signature-256");
    const result = await whatsappService.processStatusWebhook(
      rawBody,
      signature
    );

    return NextResponse.json(
      { ok: true, ...result },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, max-age=0",
          "X-Request-Id": requestId,
        },
      }
    );
  } catch (error) {
    captureException(error, {
      requestId,
      action: "POST /api/webhooks/whatsapp",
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
