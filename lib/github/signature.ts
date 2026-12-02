import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const SIGNATURE_PREFIX = "sha256=";
const HEX_64_PATTERN = /^[0-9a-f]{64}$/i;

export function signGitHubPayload(
  rawBody: string | Buffer,
  secret: string
): string {
  const digest = createHmac("sha256", secret).update(rawBody).digest("hex");
  return `${SIGNATURE_PREFIX}${digest}`;
}

export function verifyGitHubSignature(
  rawBody: string | Buffer,
  signatureHeader: string | null | undefined,
  secret: string
): boolean {
  if (!signatureHeader || !secret) {
    return false;
  }

  if (!signatureHeader.startsWith(SIGNATURE_PREFIX)) {
    return false;
  }

  const providedHex = signatureHeader.slice(SIGNATURE_PREFIX.length).trim();
  if (!HEX_64_PATTERN.test(providedHex)) {
    return false;
  }

  const expectedHex = createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");

  const providedBuffer = Buffer.from(providedHex.toLowerCase(), "hex");
  const expectedBuffer = Buffer.from(expectedHex.toLowerCase(), "hex");

  if (providedBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return timingSafeEqual(providedBuffer, expectedBuffer);
}

export function hashWebhookPayload(rawBody: string | Buffer): string {
  return createHash("sha256").update(rawBody).digest("hex");
}
