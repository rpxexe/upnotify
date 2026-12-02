import { scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import {
  hash as argon2Hash,
  parseOptions,
  verify as argon2Verify,
  type Options as Argon2Options,
} from "@node-rs/argon2";

const scrypt = promisify(scryptCallback);

// Numeric values match @node-rs/argon2 const enums (Algorithm.Argon2id = 2, Version.V0x13 = 1)
// so isolatedModules builds do not access ambient const enums directly.
const ARGON2ID_ALGORITHM = 2;
const ARGON2_VERSION_0X13 = 1;

export const ARGON2ID_OPTIONS: Argon2Options = {
  algorithm: ARGON2ID_ALGORITHM,
  version: ARGON2_VERSION_0X13,
  memoryCost: 19456, // 19 MiB (OWASP minimum recommended for Argon2id)
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
};

const LEGACY_SCRYPT_PREFIX = "scrypt";
const LEGACY_SCRYPT_KEY_LEN = 64;

export async function hashPassword(password: string): Promise<string> {
  return argon2Hash(password, ARGON2ID_OPTIONS);
}

async function verifyLegacyScrypt(
  password: string,
  storedHash: string
): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== LEGACY_SCRYPT_PREFIX) {
    return false;
  }

  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) {
    return false;
  }

  const expectedBuffer = Buffer.from(hashHex, "hex");
  if (expectedBuffer.length !== LEGACY_SCRYPT_KEY_LEN) {
    return false;
  }

  const derivedBuffer = (await scrypt(
    password,
    salt,
    LEGACY_SCRYPT_KEY_LEN
  )) as Buffer;
  if (derivedBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return timingSafeEqual(derivedBuffer, expectedBuffer);
}

export async function verifyPassword(
  password: string,
  storedHash: string
): Promise<boolean> {
  if (storedHash.startsWith("$argon2")) {
    try {
      return await argon2Verify(storedHash, password);
    } catch {
      return false;
    }
  }

  if (storedHash.startsWith(`${LEGACY_SCRYPT_PREFIX}$`)) {
    return verifyLegacyScrypt(password, storedHash);
  }

  return false;
}

export function needsPasswordRehash(storedHash: string): boolean {
  if (!storedHash.startsWith("$argon2id$")) {
    return true;
  }

  try {
    const parsed = parseOptions(storedHash);
    return (
      parsed.algorithm !== ARGON2ID_ALGORITHM ||
      parsed.memoryCost < (ARGON2ID_OPTIONS.memoryCost ?? 19456) ||
      parsed.timeCost < (ARGON2ID_OPTIONS.timeCost ?? 2) ||
      parsed.parallelism < (ARGON2ID_OPTIONS.parallelism ?? 1)
    );
  } catch {
    return true;
  }
}
