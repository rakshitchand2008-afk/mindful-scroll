import assert from "node:assert/strict";
import test from "node:test";
import { mapExtensionState, validateActivityEvent } from "./activity-contract.js";

const valid = {
  timestamp: "2026-08-01T10:00:00.000Z",
  platform: "youtube",
  contentType: "shorts",
  contentId: "abc123",
  title: "A short",
  channel: "Desk",
  category: "education",
  durationSeconds: 45,
  sessionId: "session-1",
  eventType: "content_view",
  source: "demo",
  token: "should-not-pass",
  classification: {
    confidence: 0.5,
    method: "rules",
    explanation: "Matched a configured word.",
    userCorrected: false
  }
};

test("accepts a known event and drops undeclared fields", () => {
  const result = validateActivityEvent(valid);
  assert.equal(result.ok, true);
  assert.equal(result.event.source, "extension");
  assert.equal(result.event.token, undefined);
  assert.equal(Object.hasOwn(result.event, "token"), false);
  assert.equal(result.event.durationSeconds, 45);
});

test("rejects malformed events", () => {
  assert.equal(validateActivityEvent(null).ok, false);
  assert.equal(validateActivityEvent({ ...valid, category: "addiction" }).reason, "category");
  assert.equal(validateActivityEvent({ ...valid, durationSeconds: -1 }).reason, "durationSeconds");
  assert.equal(validateActivityEvent({ ...valid, platform: "tiktok" }).reason, "platform");
  assert.equal(validateActivityEvent([]).reason, "shape");
});

test("maps extension activities without inventing titles from metadata", () => {
  const mapped = mapExtensionState({
    activities: [
      {
        id: "act-1",
        sessionId: "sess-1",
        surface: "shorts",
        contentId: "abcdefghijk",
        playbackMs: 12000,
        startedAt: Date.parse("2026-08-02T12:00:00.000Z")
      },
      { surface: "watch", contentId: "bad id", playbackMs: 1000, startedAt: 1, sessionId: "sess-1" }
    ]
  });
  assert.equal(mapped.ok, true);
  assert.equal(mapped.events.length, 1);
  assert.equal(mapped.skipped, 1);
  assert.equal(mapped.events[0].title, "Short abcdefghijk");
  assert.equal(mapped.events[0].category, "other");
  assert.equal(mapped.events[0].durationSeconds, 12);
  assert.match(mapped.events[0].classification.explanation, /does not include a title/);
});
