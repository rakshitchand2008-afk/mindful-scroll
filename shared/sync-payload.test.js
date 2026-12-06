import assert from "node:assert/strict";
import test from "node:test";
import { toSyncSqlPayload } from "./sync-payload.js";

test("maps exported camelCase records to SQL snake_case fields", () => {
  const payload = {
    sessions: [{
      id: "session-1",
      startedAt: 1798000000000,
      endedAt: 1798000060000,
      lastActiveAt: 1798000060000,
      activeMs: 60000,
      updatedAt: 1798000060000,
    }],
    activities: [{
      id: "activity-1",
      sessionId: "session-1",
      surface: "shorts",
      contentId: "video_123",
      playbackMs: 12345,
      startedAt: 1798000000000,
      endedAt: 1798000060000,
      updatedAt: 1798000060000,
    }],
  };

  assert.deepEqual(toSyncSqlPayload(payload), {
    sessions: [{
      id: "session-1",
      started_at: 1798000000000,
      ended_at: 1798000060000,
      last_active_at: 1798000060000,
      active_ms: 60000,
      updated_at: 1798000060000,
    }],
    activities: [{
      id: "activity-1",
      session_id: "session-1",
      surface: "shorts",
      content_id: "video_123",
      playback_ms: 12345,
      started_at: 1798000000000,
      ended_at: 1798000060000,
      updated_at: 1798000060000,
    }],
  });
});

test("malformed payload shape is not turned into records", () => {
  assert.deepEqual(toSyncSqlPayload({ sessions: null, activities: [] }), {
    sessions: [],
    activities: [],
  });
});
