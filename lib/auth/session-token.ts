import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE_NAME = "upnotify_session";
const TOKEN_BYTES = 32;

export function generateSessionToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function generateOpaqueToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

export function hashOpaqueToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function signSessionCookieValue(token: string, secret: string): string {
  const signature = createHmac("sha256", secret)
    .update(token)
    .digest("base64url");
  return `${token}.${signature}`;
}

export function verifySignedSessionCookieValue(
  rawCookieValue: string,
  secret: string
): string | null {
  const separatorIndex = rawCookieValue.indexOf(".");
  if (separatorIndex <= 0) {
    return null;
  }

  const token = rawCookieValue.slice(0, separatorIndex);
  const providedSig = rawCookieValue.slice(separatorIndex + 1);
  if (!token || !providedSig) {
    return null;
  }

  const expectedSig = createHmac("sha256", secret)
    .update(token)
    .digest("base64url");

  const providedBuffer = Buffer.from(providedSig, "utf8");
  const expectedBuffer = Buffer.from(expectedSig, "utf8");

  if (providedBuffer.length !== expectedBuffer.length) {
    return null;
  }

  return timingSafeEqual(providedBuffer, expectedBuffer) ? token : null;
}

export function parseDeviceLabel(userAgent: string | null | undefined): string {
  if (!userAgent) {
    return "Unknown device";
  }

  let browser = "Browser";
  if (/Edg\//i.test(userAgent)) {
    browser = "Edge";
  } else if (/Chrome\//i.test(userAgent) && !/Chromium/i.test(userAgent)) {
    browser = "Chrome";
  } else if (/Firefox\//i.test(userAgent)) {
    browser = "Firefox";
  } else if (/Safari\//i.test(userAgent) && !/Chrome\//i.test(userAgent)) {
    browser = "Safari";
  } else if (/curl\//i.test(userAgent)) {
    browser = "cURL";
  }

  let os = "Unknown OS";
  if (/Windows/i.test(userAgent)) {
    os = "Windows";
  } else if (/iPhone|iPad|iOS/i.test(userAgent)) {
    os = "iOS";
  } else if (/Mac OS X|Macintosh/i.test(userAgent)) {
    os = "macOS";
  } else if (/Android/i.test(userAgent)) {
    os = "Android";
  } else if (/Linux/i.test(userAgent)) {
    os = "Linux";
  }

  return `${browser} on ${os}`;
}
