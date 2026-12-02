import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

const CIPHER_ALGORITHM = "aes-256-gcm";
const CIPHER_VERSION = "v1";
const HKDF_SALT = Buffer.from("upnotify-credential-encryption-v1", "utf8");
const HKDF_INFO = Buffer.from("workspace-secret-aes-256-gcm", "utf8");

function resolveMasterSecret(explicitSecret?: string): string {
  const candidate =
    explicitSecret?.trim() ||
    process.env.CREDENTIAL_ENCRYPTION_KEY?.trim() ||
    process.env.AUTH_SECRET?.trim();

  if (candidate && candidate.length >= 16) {
    return candidate;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "CREDENTIAL_ENCRYPTION_KEY or AUTH_SECRET must be configured in production to encrypt credentials."
    );
  }

  // Deterministic development/test fallback so local environments without .env still function
  return "upnotify-local-dev-credential-secret-fallback";
}

function deriveEncryptionKey(explicitSecret?: string): Buffer {
  const master = resolveMasterSecret(explicitSecret);
  const derived = hkdfSync(
    "sha256",
    Buffer.from(master, "utf8"),
    HKDF_SALT,
    HKDF_INFO,
    32
  );
  return Buffer.from(derived);
}

export function encryptSecret(
  plaintext: string,
  explicitSecret?: string
): string {
  if (!plaintext || plaintext.trim().length === 0) {
    throw new Error("Cannot encrypt an empty secret");
  }

  const key = deriveEncryptionKey(explicitSecret);
  const iv = randomBytes(12);
  const cipher = createCipheriv(CIPHER_ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return [
    CIPHER_VERSION,
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(":");
}

export function decryptSecret(
  payload: string,
  explicitSecret?: string
): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== CIPHER_VERSION) {
    throw new Error("Invalid encrypted credential format");
  }

  const [, ivB64, tagB64, cipherB64] = parts;
  const key = deriveEncryptionKey(explicitSecret);
  const iv = Buffer.from(ivB64, "base64url");
  const tag = Buffer.from(tagB64, "base64url");
  const encrypted = Buffer.from(cipherB64, "base64url");

  const decipher = createDecipheriv(CIPHER_ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function maskSecretTail(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length <= 4) {
    return "****";
  }
  return trimmed.slice(-4);
}

export function hashVerifyToken(token: string): string {
  return createHash("sha256").update(token.trim(), "utf8").digest("hex");
}

export function verifyMetaWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  appSecret: string | undefined
): boolean {
  if (!appSecret || !signatureHeader) {
    return false;
  }

  const expectedPrefix = "sha256=";
  if (!signatureHeader.startsWith(expectedPrefix)) {
    return false;
  }

  const providedHex = signatureHeader.slice(expectedPrefix.length).trim();
  if (!/^[a-fA-F0-9]{64}$/.test(providedHex)) {
    return false;
  }

  const expectedHex = createHmac("sha256", appSecret)
    .update(rawBody, "utf8")
    .digest("hex");

  const providedBuf = Buffer.from(providedHex, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return timingSafeEqual(providedBuf, expectedBuf);
}
