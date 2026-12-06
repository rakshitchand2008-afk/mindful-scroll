import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSyncBatch,
  emptySyncState,
  normalizeSyncState,
  protectedUnsyncedSessionIds,
  reconcileSyncQueue,
} from "./sync-queue.js";

const session = { id: "session-1", updatedAt: 20, endedAt: null };
const activity = { id: "activity-1", sessionId: session.id, updatedAt: 30 };

test("queue reconciliation persists only records newer than their acknowledged versions", () => {
  const state = {
    sessions: [session, { id: "synced", updatedAt: 10 }],
    activities: [activity],
  };
  const current = {
    ...emptySyncState(),
    syncedSessions: { synced: 10 },
    syncedActivities: { "activity-1": 29 },
  };

  const next = reconcileSyncQueue(state, current);
  assert.deepEqual(next.pendingSessions, { "session-1": 20 });
  assert.deepEqual(next.pendingActivities, { "activity-1": 30 });
});

test("sync batches include each activity's parent session and protect unsynced data", () => {
  const state = { sessions: [session], activities: [activity] };
  const sync = reconcileSyncQueue(state, emptySyncState());
  const batch = buildSyncBatch(state, sync);

  assert.deepEqual(batch.sessions, [session]);
  assert.deepEqual(batch.activities, [activity]);
  assert.deepEqual([...protectedUnsyncedSessionIds(state, sync)], ["session-1"]);
});

test("malformed sync metadata is normalized without retaining invalid queue entries", () => {
  const state = normalizeSyncState({
    schemaVersion: 1,
    deviceToken: "not-a-token",
    pendingSessions: { valid: 20, invalid: "20" },
    syncedActivities: null,
  });

  assert.equal(state.deviceToken, "");
  assert.deepEqual(state.pendingSessions, { valid: 20 });
  assert.deepEqual(state.syncedActivities, {});
});

test("a browser restart preserves a pending rotation operation", () => {
  const state = normalizeSyncState({
    ...emptySyncState(),
    deviceToken: "a".repeat(64),
    status: "syncing",
    rotationId: "123e4567-e89b-42d3-a456-426614174000",
    nextDeviceToken: "b".repeat(64),
    rotationPayloadHash: "c".repeat(64),
    rotationSessionIds: ["session-1"],
    rotationActivityIds: ["activity-1"],
  });

  assert.equal(state.rotationId, "123e4567-e89b-42d3-a456-426614174000");
  assert.equal(state.nextDeviceToken, "b".repeat(64));
  assert.equal(state.rotationPayloadHash, "c".repeat(64));
  assert.deepEqual(state.rotationSessionIds, ["session-1"]);
  assert.deepEqual(state.rotationActivityIds, ["activity-1"]);
});

test("malformed pending rotation fields are discarded", () => {
  const state = normalizeSyncState({
    ...emptySyncState(),
    rotationId: "not-a-uuid",
    nextDeviceToken: "not-a-token",
    rotationPayloadHash: "not-a-hash",
    rotationSessionIds: ["ok", null],
  });

  assert.equal(state.rotationId, "");
  assert.equal(state.nextDeviceToken, "");
  assert.equal(state.rotationPayloadHash, "");
  assert.deepEqual(state.rotationSessionIds, ["ok"]);
});
