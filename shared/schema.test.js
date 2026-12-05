import assert from "node:assert/strict";
import test from "node:test";
import { buildSnapshot, defaultState } from "./schema.js";

function session(id, startedAt, activeMs) {
  return {
    id,
    startedAt,
    activeMs,
    endedAt: startedAt + 60_000
  };
}

function activity(id, sessionId, startedAt, surface, playbackMs) {
  return { id, sessionId, startedAt, surface, playbackMs, contentId: id };
}

test("snapshot keeps today's metrics and exposes the latest historical day", () => {
  const now = new Date(2026, 11, 5, 12).getTime();
  const yesterday = new Date(2026, 11, 4, 12).getTime();
  const state = defaultState(now);
  state.sessions = [
    session("yesterday", yesterday, 45_000),
    session("today", now, 30_000)
  ];
  state.activities = [
    activity("old-short", "yesterday", yesterday, "shorts", 12_345),
    activity("today-video", "today", now, "watch", 8_000)
  ];

  const snapshot = buildSnapshot(state, now);
  assert.equal(snapshot.activeMs, 30_000);
  assert.equal(snapshot.watchPlaybackMs, 8_000);
  assert.equal(snapshot.date, "2026-12-05");
  assert.equal(snapshot.latestRecordedDay.date, "2026-12-05");

  const yesterdaySnapshot = buildSnapshot(state, new Date(2026, 11, 6, 12).getTime());
  assert.equal(yesterdaySnapshot.activeMs, 0);
  assert.equal(yesterdaySnapshot.latestRecordedDay.date, "2026-12-05");
});

test("snapshot returns historical metrics when no sessions were recorded today", () => {
  const now = new Date(2026, 11, 5, 12).getTime();
  const yesterday = new Date(2026, 11, 4, 12).getTime();
  const state = defaultState(now);
  state.sessions = [session("yesterday", yesterday, 45_000)];
  state.activities = [
    activity("old-short", "yesterday", yesterday, "shorts", 12_345),
    activity("old-video", "yesterday", yesterday, "watch", 30_000)
  ];

  const snapshot = buildSnapshot(state, now);
  assert.equal(snapshot.activeMs, 0);
  assert.equal(snapshot.sessions, 0);
  assert.equal(snapshot.latestRecordedDay.date, "2026-12-04");
  assert.equal(snapshot.latestRecordedDay.activeMs, 45_000);
  assert.equal(snapshot.latestRecordedDay.shortsPlaybackMs, 12_345);
  assert.equal(snapshot.latestRecordedDay.watchPlaybackMs, 30_000);
  assert.equal(snapshot.latestRecordedDay.shortsPlayed, 1);
  assert.equal(snapshot.latestRecordedDay.videosPlayed, 1);
  assert.equal(snapshot.latestRecordedDay.sessions, 1);
});

test("snapshot represents empty storage without inventing a historical day", () => {
  const now = new Date(2026, 11, 5, 12).getTime();
  const snapshot = buildSnapshot(defaultState(now), now);
  assert.equal(snapshot.activeMs, 0);
  assert.equal(snapshot.latestRecordedDay, null);
});
