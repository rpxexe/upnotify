import { PayloadTooLargeError } from "@/lib/errors";

export const DEFAULT_MAX_WEBHOOK_BYTES = 1_048_576; // 1 MiB

export function getRequestCorrelationId(headers: Headers): string {
  const fromHeader = headers.get("x-request-id")?.trim();
  if (fromHeader && fromHeader.length <= 128) {
    return fromHeader;
  }
  return crypto.randomUUID();
}

export async function readBoundedRequestBody(
  request: Request,
  maxBytes = DEFAULT_MAX_WEBHOOK_BYTES
): Promise<string> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      throw new PayloadTooLargeError(
        `Webhook payload exceeds maximum allowed size of ${maxBytes} bytes.`
      );
    }
  }

  const rawBody = await request.text();
  const actualBytes = Buffer.byteLength(rawBody, "utf8");
  if (actualBytes > maxBytes) {
    throw new PayloadTooLargeError(
      `Webhook payload (${actualBytes} bytes) exceeds maximum allowed size of ${maxBytes} bytes.`
    );
  }

  return rawBody;
}
