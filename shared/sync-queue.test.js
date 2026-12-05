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
