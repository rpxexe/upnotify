import assert from "node:assert/strict";
import { randomBytes, scrypt as scryptCallback } from "node:crypto";
import test from "node:test";
import { promisify } from "node:util";
import {
  hashPassword,
  needsPasswordRehash,
  verifyPassword,
} from "@/lib/auth/password";
import {
  canAssignRole,
  canManageMembers,
  canModifyMember,
  hasMinimumRole,
} from "@/lib/auth/permissions";
import {
  generateSessionToken,
  hashSessionToken,
  parseDeviceLabel,
  signSessionCookieValue,
  verifySignedSessionCookieValue,
} from "@/lib/auth/session-token";
import {
  createWorkspaceSchema,
  slugifyWorkspaceName,
} from "@/schemas/workspace.schema";

const scrypt = promisify(scryptCallback);

test("hashPassword produces Argon2id PHC string and verifies securely", async () => {
  const hash = await hashPassword("correct-horse-battery-staple");
  assert.ok(hash.startsWith("$argon2id$"));
  assert.equal(needsPasswordRehash(hash), false);
  assert.equal(
    await verifyPassword("correct-horse-battery-staple", hash),
    true
  );
  assert.equal(await verifyPassword("wrong-password", hash), false);
});

test("verifyPassword supports legacy scrypt hashes and flags them for rehash", async () => {
  const salt = randomBytes(16).toString("hex");
  const derived = (await scrypt("legacy-pass-123", salt, 64)) as Buffer;
  const legacyHash = `scrypt$${salt}$${derived.toString("hex")}`;

  assert.equal(await verifyPassword("legacy-pass-123", legacyHash), true);
  assert.equal(await verifyPassword("wrong", legacyHash), false);
  assert.equal(needsPasswordRehash(legacyHash), true);
});

test("signed session cookie rejects tampering and device label parses user-agent", () => {
  const secret = "test-secret-with-more-than-32-characters-12345";
  const token = generateSessionToken();
  const signed = signSessionCookieValue(token, secret);

  assert.equal(verifySignedSessionCookieValue(signed, secret), token);
  assert.equal(verifySignedSessionCookieValue(`${signed}x`, secret), null);
  assert.equal(
    verifySignedSessionCookieValue(signed, `${secret}-different`),
    null
  );
  assert.equal(hashSessionToken(token).length, 64);

  assert.equal(
    parseDeviceLabel(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36"
    ),
    "Chrome on Windows"
  );
  assert.equal(parseDeviceLabel(null), "Unknown device");
});

test("workspace role hierarchy and permission helpers enforce boundaries", () => {
  assert.equal(hasMinimumRole("OWNER", "ADMIN"), true);
  assert.equal(hasMinimumRole("ADMIN", "MEMBER"), true);
  assert.equal(hasMinimumRole("MEMBER", "ADMIN"), false);
  assert.equal(hasMinimumRole("VIEWER", "MEMBER"), false);

  assert.equal(canManageMembers("OWNER"), true);
  assert.equal(canManageMembers("ADMIN"), true);
  assert.equal(canManageMembers("MEMBER"), false);

  assert.equal(canAssignRole("OWNER", "OWNER"), true);
  assert.equal(canAssignRole("ADMIN", "OWNER"), false);
  assert.equal(canAssignRole("ADMIN", "ADMIN"), false);
  assert.equal(canAssignRole("ADMIN", "MEMBER"), true);

  assert.equal(canModifyMember("ADMIN", "OWNER"), false);
  assert.equal(canModifyMember("ADMIN", "ADMIN"), false);
  assert.equal(canModifyMember("ADMIN", "MEMBER"), true);
});

test("workspace schema and slugify normalize tenant slugs", () => {
  assert.equal(slugifyWorkspaceName("Acme Core Prod!"), "acme-core-prod");
  const parsed = createWorkspaceSchema.parse({
    name: "Acme Core",
    slug: "acme-core",
  });
  assert.equal(parsed.slug, "acme-core");
});
