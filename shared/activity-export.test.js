import assert from "node:assert/strict";
import test from "node:test";
import { createActivityExport, validateActivityExport } from "./activity-contract.js";

const session = {
  id: "session-1",
  schemaVersion: 1,
  platform: "youtube",
  startedAt: 1_798_000_000_000,
  endedAt: 1_798_000_060_000,
  lastActiveAt: 1_798_000_060_000,
  activeMs: 52_500,
  updatedAt: 1_798_000_060_000,
};

const activity = {
  id: "activity-1",
  schemaVersion: 1,
  sessionId: session.id,
  platform: "youtube",
  surface: "shorts",
  contentId: "video_123",
  playbackMs: 12_345,
  startedAt: session.startedAt,
  endedAt: session.endedAt,
  updatedAt: session.endedAt,
};

test("creates a versioned export without runtime data and preserves milliseconds", () => {
  const result = createActivityExport({
    schemaVersion: 1,
    sessions: [session],
    activities: [activity],
    runtime: { tabs: { secret: "not exported" } },
    preferences: { blockShorts: true },
  }, "0.2.0", "2026-12-05T19:00:00.000Z");

  assert.equal(result.ok, true);
  assert.equal(result.payload.application, "Mind Scroll");
  assert.equal(result.payload.schemaVersion, 1);
  assert.equal(result.payload.sessions[0].activeMs, 52_500);
  assert.equal(result.payload.activities[0].playbackMs, 12_345);
  assert.equal("runtime" in result.payload, false);
  assert.equal("preferences" in result.payload, false);
});

test("allows a valid empty export", () => {
  const result = createActivityExport({ schemaVersion: 1, sessions: [], activities: [] }, "0.2.0");
  assert.equal(result.ok, true);
  assert.deepEqual(result.payload.sessions, []);
  assert.deepEqual(result.payload.activities, []);
});

test("rejects malformed, unsupported, duplicate, and unlinked records", () => {
  assert.equal(createActivityExport({ schemaVersion: 1, sessions: [session] }, "0.2.0").ok, false);
  assert.equal(validateActivityExport({ ...createActivityExport({ sessions: [], activities: [] }, "0.2.0").payload, schemaVersion: 2 }).reason, "version");
  assert.equal(createActivityExport({ schemaVersion: 1, sessions: [{ ...session, activeMs: -1 }], activities: [] }, "0.2.0").reason, "session");
  assert.equal(createActivityExport({ schemaVersion: 1, sessions: [session, session], activities: [] }, "0.2.0").reason, "session-id");
  assert.equal(createActivityExport({ schemaVersion: 1, sessions: [session], activities: [{ ...activity, sessionId: "missing" }] }, "0.2.0").reason, "activity");
  assert.equal(createActivityExport({ schemaVersion: 1, sessions: [session], activities: [{ ...activity, playbackMs: -1 }] }, "0.2.0").reason, "activity");
  assert.equal(createActivityExport({ schemaVersion: 1, sessions: [session], activities: [activity, activity] }, "0.2.0").reason, "activity-id");
  assert.equal(createActivityExport({ schemaVersion: 1, sessions: Array(50_001).fill(session), activities: [] }, "0.2.0").reason, "too-many");
});
