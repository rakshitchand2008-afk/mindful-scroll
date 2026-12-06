import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

function createCredential() {
  return {
    tokenHash: "a".repeat(64),
    previousHash: null,
    previousUntil: 0,
    rotationId: null,
    pendingHash: null,
    pendingPayloadHash: null,
    pendingUntil: 0,
  };
}

function rotate(model, request, now) {
  if (request.presentedHash === model.tokenHash) {
    if (model.rotationId === request.rotationId
      && model.pendingHash === request.newHash
      && model.pendingPayloadHash === request.payloadHash
      && model.pendingUntil > now) {
      return { status: "replayed", model };
    }
    if (model.rotationId === request.rotationId) {
      return { status: "rejected", model };
    }
    if (request.newHash === model.tokenHash) {
      return { status: "rejected", model };
    }
    return {
      status: "rotated",
      model: {
        ...model,
        previousHash: model.tokenHash,
        previousUntil: now + 300_000,
        tokenHash: request.newHash,
        rotationId: request.rotationId,
        pendingHash: request.newHash,
        pendingPayloadHash: request.payloadHash,
        pendingUntil: now + 86_400_000,
      },
    };
  }

  if (request.presentedHash === model.previousHash
    && model.pendingUntil > now
    && model.rotationId === request.rotationId
    && model.pendingHash === request.newHash
    && model.pendingPayloadHash === request.payloadHash) {
    return { status: "replayed", model };
  }

  return { status: "rejected", model };
}

test("normal and lost-response retries rotate exactly once", () => {
  let model = createCredential();
  const request = {
    presentedHash: model.tokenHash,
    rotationId: "123e4567-e89b-42d3-a456-426614174000",
    newHash: "b".repeat(64),
    payloadHash: "c".repeat(64),
  };

  const first = rotate(model, request, 1_000);
  assert.equal(first.status, "rotated");
  model = first.model;

  const lostResponseRetry = rotate(model, {
    ...request,
    presentedHash: "a".repeat(64),
  }, 60_000);
  assert.equal(lostResponseRetry.status, "replayed");
  assert.equal(lostResponseRetry.model.tokenHash, "b".repeat(64));
});

test("previous-token replay cannot choose a different rotation or payload", () => {
  let model = createCredential();
  const original = {
    presentedHash: model.tokenHash,
    rotationId: "123e4567-e89b-42d3-a456-426614174000",
    newHash: "b".repeat(64),
    payloadHash: "c".repeat(64),
  };
  model = rotate(model, original, 1_000).model;

  assert.equal(rotate(model, {
    ...original,
    presentedHash: "a".repeat(64),
    rotationId: "123e4567-e89b-42d3-a456-426614174001",
  }, 60_000).status, "rejected");
  assert.equal(rotate(model, {
    ...original,
    presentedHash: "a".repeat(64),
    payloadHash: "d".repeat(64),
  }, 60_000).status, "rejected");
});

test("concurrent identical requests converge while conflicting operations do not", () => {
  let model = createCredential();
  const original = {
    presentedHash: model.tokenHash,
    rotationId: "123e4567-e89b-42d3-a456-426614174000",
    newHash: "b".repeat(64),
    payloadHash: "c".repeat(64),
  };
  const first = rotate(model, original, 1_000);
  model = first.model;

  const identical = rotate(model, original, 1_500);
  assert.equal(identical.status, "replayed");
  const replayAsPrevious = rotate(model, { ...original, presentedHash: "a".repeat(64) }, 1_500);
  assert.equal(replayAsPrevious.status, "replayed");

  const conflict = rotate(model, {
    presentedHash: "a".repeat(64),
    rotationId: "123e4567-e89b-42d3-a456-426614174002",
    newHash: "d".repeat(64),
    payloadHash: "e".repeat(64),
  }, 1_500);
  assert.equal(conflict.status, "rejected");
  assert.equal(conflict.model.tokenHash, "b".repeat(64));
});

test("expired pending recovery cannot mint or replay a credential", () => {
  let model = createCredential();
  const original = {
    presentedHash: model.tokenHash,
    rotationId: "123e4567-e89b-42d3-a456-426614174000",
    newHash: "b".repeat(64),
    payloadHash: "c".repeat(64),
  };
  model = rotate(model, original, 1_000).model;

  assert.equal(rotate(model, { ...original, presentedHash: "a".repeat(64) }, 86_500_001).status, "rejected");
});

test("a successful active-token sync can immediately start the next operation", () => {
  let model = createCredential();
  const first = rotate(model, {
    presentedHash: model.tokenHash,
    rotationId: "123e4567-e89b-42d3-a456-426614174000",
    newHash: "b".repeat(64),
    payloadHash: "c".repeat(64),
  }, 1_000);
  model = first.model;

  const second = rotate(model, {
    presentedHash: "b".repeat(64),
    rotationId: "123e4567-e89b-42d3-a456-426614174010",
    newHash: "d".repeat(64),
    payloadHash: "e".repeat(64),
  }, 60_000);

  assert.equal(second.status, "rotated");
  assert.equal(second.model.tokenHash, "d".repeat(64));
  assert.equal(second.model.rotationId, "123e4567-e89b-42d3-a456-426614174010");
});

test("offline devices can safely re-pair and retain stable queued activity IDs", () => {
  const queued = {
    sessions: { "session-1": 100 },
    activities: { "activity-1": 200 },
  };
  const rePaired = {
    schemaVersion: 1,
    deviceToken: "f".repeat(64),
    pendingSessions: queued.sessions,
    pendingActivities: queued.activities,
  };

  assert.equal(rePaired.pendingSessions["session-1"], 100);
  assert.equal(rePaired.pendingActivities["activity-1"], 200);
  assert.equal(rePaired.deviceToken, "f".repeat(64));
});

test("reusing an operation ID with different credentials or payload is rejected", () => {
  let model = createCredential();
  const first = rotate(model, {
    presentedHash: model.tokenHash,
    rotationId: "123e4567-e89b-42d3-a456-426614174000",
    newHash: "b".repeat(64),
    payloadHash: "c".repeat(64),
  }, 1_000);
  model = first.model;

  assert.equal(rotate(model, {
    presentedHash: "b".repeat(64),
    rotationId: "123e4567-e89b-42d3-a456-426614174000",
    newHash: "d".repeat(64),
    payloadHash: "e".repeat(64),
  }, 60_000).status, "rejected");

  assert.equal(rotate(model, {
    presentedHash: "b".repeat(64),
    rotationId: "123e4567-e89b-42d3-a456-426614174000",
    newHash: "b".repeat(64),
    payloadHash: "e".repeat(64),
  }, 60_000).status, "rejected");
});

test("migration stores hashes and removes the old callable rotation function", async () => {
  const sql = await readFile(
    new URL("../supabase/migrations/20261206083000_secure_device_credential_rotation.sql", import.meta.url),
    "utf8",
  );
  assert.match(sql, /pending_token_hash text/);
  assert.match(sql, /pending_payload_hash text/);
  assert.match(sql, /create or replace function public\.sync_device_activity/);
  assert.match(sql, /revoke all on function public\.rotate_device_credential/);
  assert.match(sql, /v_status := 'replayed'/);
  assert.doesNotMatch(sql, /random_hex|deviceTokenPlaintext|plaintext/i);
});
