import assert from "node:assert/strict";
import test from "node:test";
import { parsePublicEnv, parseServerEnv } from "@/lib/env";
import {
  ConflictError,
  serializeErrorForClient,
  toAppError,
  ValidationError,
} from "@/lib/errors";
import { redactObject } from "@/lib/logger";

test("parseServerEnv applies defaults and validates fields", () => {
  const env = parseServerEnv({
    NODE_ENV: "development",
    DATABASE_URL: "postgresql://user:pass@localhost:5432/upnotify",
    AUTH_SECRET: "a-very-secure-secret-with-at-least-32-characters",
  });

  assert.equal(env.APP_URL, "http://localhost:3000");
  assert.equal(env.LOG_LEVEL, "info");
  assert.equal(env.SESSION_TTL_DAYS, 14);
});

test("parseServerEnv rejects short AUTH_SECRET", () => {
  assert.throws(
    () =>
      parseServerEnv({
        AUTH_SECRET: "too-short",
      }),
    /Invalid server environment configuration/
  );
});

test("parsePublicEnv validates URLs and applies defaults", () => {
  const pub = parsePublicEnv({});
  assert.equal(pub.NEXT_PUBLIC_APP_URL, "http://localhost:3000");
});

test("error serialization preserves operational error metadata", () => {
  const err = new ConflictError("Workspace slug already exists");
  const serialized = serializeErrorForClient(err);
  assert.equal(serialized.status, 409);
  assert.equal(serialized.body.error.code, "CONFLICT");
  assert.equal(serialized.body.error.message, "Workspace slug already exists");

  const validation = new ValidationError("Bad payload", { field: "slug" });
  assert.equal(toAppError(validation).statusCode, 400);
});

test("redactObject masks sensitive keys recursively", () => {
  const redacted = redactObject({
    workspaceId: "ws_123",
    password: "super-secret-password",
    nested: {
      token: "tok_abc",
      ok: true,
    },
  });

  assert.equal(redacted.workspaceId, "ws_123");
  assert.equal(redacted.password, "[REDACTED]");
  assert.deepEqual(redacted.nested, {
    token: "[REDACTED]",
    ok: true,
  });
});
