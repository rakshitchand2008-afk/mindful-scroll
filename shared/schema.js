/**
 * Domain rules for Mind Scroll.
 * The service worker imports this module. The content script is a classic
 * script and cannot import it, so message names and the storage key are
 * duplicated there and checked by shared/schema.test.js.
 *
 * Domain records (preferences, sessions, activities) use stable ids and
 * updatedAt so a future sync could upsert them. runtime is device-local
 * bookkeeping and is not a sync payload. This file does not talk to Chrome.
 */

export const STORAGE_KEY = "mindfulScroll";
export const SCHEMA_VERSION = 1;
export const PLATFORM_YOUTUBE = "youtube";
export const SESSION_GAP_MS = 60_000;
export const MAX_CREDIT_GAP_MS = 5_000;
export const STALE_FOCUS_MS = 2_000;
export const MIN_UNIQUE_PLAYBACK_MS = 1_000;
export const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
export const TAB_RECORD_TTL_MS = 120_000;

export const MSG = {
  TICK: "mindful-tick",
  PAUSE: "mindful-pause",
  SET_BLOCK_SHORTS: "mindful-set-block-shorts",
  GET_SNAPSHOT: "mindful-get-snapshot",
  SYNC_NOW: "mindful-sync-now",
  CLEAR_LOCAL_ACTIVITY: "mindful-clear-local-activity"
};

const CONTENT_ID_RE = /^[A-Za-z0-9_-]{1,32}$/;

export function createId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function defaultState(now = Date.now()) {
  return {
    schemaVersion: SCHEMA_VERSION,
    preferences: {
      schemaVersion: SCHEMA_VERSION,
      blockShorts: false,
      sessionGapMs: SESSION_GAP_MS,
      updatedAt: now
    },
    sessions: [],
    activities: [],
    runtime: {
      openSessionId: null,
      tabs: {},
      lastCreditAt: 0,
      lastCheckpointAt: 0
    }
  };
}

export function normalizeState(raw, now = Date.now()) {
  if (!raw || raw.schemaVersion !== SCHEMA_VERSION) return defaultState(now);
  if (!raw.preferences || !Array.isArray(raw.sessions) || !Array.isArray(raw.activities)) {
    return defaultState(now);
  }
  if (!raw.runtime || typeof raw.runtime !== "object") return defaultState(now);
  raw.preferences.schemaVersion = SCHEMA_VERSION;
  raw.preferences.blockShorts = raw.preferences.blockShorts === true;
  raw.preferences.sessionGapMs = SESSION_GAP_MS;
  raw.preferences.updatedAt = Number(raw.preferences.updatedAt) || now;
  raw.runtime.openSessionId = typeof raw.runtime.openSessionId === "string" ? raw.runtime.openSessionId : null;
  raw.runtime.tabs = raw.runtime.tabs && typeof raw.runtime.tabs === "object" ? raw.runtime.tabs : {};
  raw.runtime.lastCreditAt = Number(raw.runtime.lastCreditAt) || 0;
  raw.runtime.lastCheckpointAt = Number(raw.runtime.lastCheckpointAt) || 0;
  return raw;
}

export function classifyYoutube(pathname, search) {
  const path = typeof pathname === "string" ? pathname : "/";
  const shorts = path.match(/^\/shorts\/([A-Za-z0-9_-]{1,32})/);
  if (shorts) {
    return { platform: PLATFORM_YOUTUBE, surface: "shorts", contentId: shorts[1] };
  }
  if (path === "/watch" || path.startsWith("/watch/")) {
    const params = new URLSearchParams(typeof search === "string" ? search : "");
    const id = params.get("v");
    return {
      platform: PLATFORM_YOUTUBE,
      surface: "watch",
      contentId: id && CONTENT_ID_RE.test(id) ? id : null
    };
  }
  return { platform: PLATFORM_YOUTUBE, surface: "other", contentId: null };
}

export function validateTabSignal(message, senderUrl) {
  if (!message || typeof message !== "object") return { ok: false, reason: "shape" };
  if (message.type !== MSG.TICK && message.type !== MSG.PAUSE) return { ok: false, reason: "type" };
  if (typeof message.trackerInstanceId !== "string" || message.trackerInstanceId.length < 8 || message.trackerInstanceId.length > 80) {
    return { ok: false, reason: "instance" };
  }
  if (!Number.isInteger(message.seq) || message.seq < 1 || message.seq > 1e15) {
    return { ok: false, reason: "seq" };
  }
  if (message.visibility !== "visible" && message.visibility !== "hidden") {
    return { ok: false, reason: "visibility" };
  }
  if (typeof message.focused !== "boolean") return { ok: false, reason: "focus" };
  if (typeof message.sentAt !== "number" || !Number.isFinite(message.sentAt)) {
    return { ok: false, reason: "sentAt" };
  }
  if (typeof message.pathname !== "string" || !message.pathname.startsWith("/") || message.pathname.length > 200) {
    return { ok: false, reason: "pathname" };
  }
  if (typeof message.search !== "string" || message.search.length > 200) {
    return { ok: false, reason: "search" };
  }
  if (typeof message.playing !== "boolean" || typeof message.seeking !== "boolean" || typeof message.ad !== "boolean") {
    return { ok: false, reason: "playback" };
  }
  if (typeof message.inputThisInterval !== "boolean") return { ok: false, reason: "input" };
  if (typeof senderUrl !== "string" || !senderUrl.startsWith("https://www.youtube.com/")) {
    return { ok: false, reason: "url" };
  }
  return { ok: true };
}

function otherFocusWinner(tabs, exceptId) {
  let winnerId = null;
  let winnerAt = -Infinity;
  for (const [id, tab] of Object.entries(tabs)) {
    if (id === exceptId) continue;
    if (tab.visibility === "visible" && tab.focused && tab.focusClaimAt > winnerAt) {
      winnerAt = tab.focusClaimAt;
      winnerId = id;
    }
  }
  return { winnerId, winnerAt };
}

/**
 * Apply one tab's signal. A message never changes another tab's record,
 * except when this tab wins a fresh focus claim and the others lose focus.
 * A pause, a hidden signal, or a stale focus claim cannot dethrone the
 * current winner.
 */
export function applyTabSignal(runtime, tabId, message, receivedAt) {
  if (!Number.isInteger(tabId) || tabId < 0) return { ignored: true, reason: "tab" };
  if (message.sentAt > receivedAt + STALE_FOCUS_MS) return { ignored: true, reason: "future" };

  const key = String(tabId);
  const tabs = runtime.tabs;
  const prev = tabs[key];

  if (prev && prev.trackerInstanceId !== message.trackerInstanceId && message.sentAt < prev.sentAt) {
    return { ignored: true, reason: "stale-instance" };
  }
  if (prev && prev.trackerInstanceId === message.trackerInstanceId && message.seq <= prev.seq) {
    return { ignored: true, reason: "stale-seq" };
  }

  const isPause = message.type === MSG.PAUSE;
  const record = {
    trackerInstanceId: message.trackerInstanceId,
    seq: message.seq,
    visibility: isPause ? "hidden" : message.visibility,
    focused: false,
    focusClaimAt: prev?.focusClaimAt || 0,
    sentAt: message.sentAt,
    playing: message.playing === true,
    seeking: message.seeking === true,
    ad: message.ad === true,
    inputThisInterval: isPause ? false : message.inputThisInterval === true,
    content: classifyYoutube(message.pathname, message.search)
  };

  let focusChanged = false;
  const wantsFocus = !isPause && message.visibility === "visible" && message.focused === true;
  const { winnerAt } = otherFocusWinner(tabs, key);
  const claimIsFresh = receivedAt - message.sentAt <= STALE_FOCUS_MS;

  if (wantsFocus && claimIsFresh && message.sentAt > winnerAt) {
    for (const [id, tab] of Object.entries(tabs)) {
      if (id !== key && tab.focused) {
        tab.focused = false;
        focusChanged = true;
      }
    }
    record.focused = true;
    record.focusClaimAt = message.sentAt;
    focusChanged = focusChanged || prev?.focused !== true;
  } else if (wantsFocus) {
    const stillWinner = prev?.focused === true && prev.focusClaimAt >= winnerAt && prev.visibility === "visible";
    record.focused = stillWinner;
    record.focusClaimAt = prev?.focusClaimAt || 0;
  } else {
    record.focused = false;
    if (prev?.focused) focusChanged = true;
  }

  tabs[key] = record;
  return { ignored: false, focusChanged };
}

export function focusedVisibleTab(runtime) {
  let winnerId = null;
  let winnerAt = -Infinity;
  for (const [id, tab] of Object.entries(runtime.tabs)) {
    if (tab.visibility === "visible" && tab.focused && tab.focusClaimAt >= winnerAt) {
      winnerAt = tab.focusClaimAt;
      winnerId = id;
    }
  }
  if (!winnerId) return null;
  for (const [id, tab] of Object.entries(runtime.tabs)) {
    if (id !== winnerId && tab.focused) tab.focused = false;
  }
  return runtime.tabs[winnerId];
}

export function startOfLocalDay(timestamp) {
  const date = new Date(timestamp);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function endOfLocalDay(timestamp) {
  const date = new Date(timestamp);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
}

function openSession(state) {
  if (!state.runtime.openSessionId) return null;
  return state.sessions.find((session) => session.id === state.runtime.openSessionId && session.endedAt == null) || null;
}

function endActivities(state, sessionId, endedAt, now) {
  for (const activity of state.activities) {
    if (activity.sessionId === sessionId && activity.endedAt == null) {
      activity.endedAt = endedAt;
      activity.updatedAt = now;
    }
  }
}

function closeOpenSession(state, endedAt, now) {
  const session = openSession(state);
  if (!session) {
    state.runtime.openSessionId = null;
    return false;
  }
  session.endedAt = endedAt;
  session.updatedAt = now;
  endActivities(state, session.id, endedAt, now);
  state.runtime.openSessionId = null;
  return true;
}

function ensureOpenSession(state, startedAt) {
  const existing = openSession(state);
  if (existing) return existing;
  const session = {
    id: createId(),
    schemaVersion: SCHEMA_VERSION,
    platform: PLATFORM_YOUTUBE,
    startedAt,
    endedAt: null,
    lastActiveAt: startedAt,
    activeMs: 0,
    updatedAt: startedAt
  };
  state.sessions.push(session);
  state.runtime.openSessionId = session.id;
  return session;
}

function qualifying(tab) {
  return tab.playing === true || tab.inputThisInterval === true;
}

function playbackKind(tab) {
  if (!tab.playing || tab.seeking || tab.ad) return null;
  const content = tab.content;
  if (!content || content.platform !== PLATFORM_YOUTUBE) return null;
  if ((content.surface !== "shorts" && content.surface !== "watch") || !content.contentId) return null;
  return content;
}

function addPlayback(state, session, content, from, to) {
  let activity = state.activities.find((item) =>
    item.sessionId === session.id &&
    item.endedAt == null &&
    item.platform === PLATFORM_YOUTUBE &&
    item.surface === content.surface &&
    item.contentId === content.contentId
  );
  if (!activity) {
    activity = {
      id: createId(),
      schemaVersion: SCHEMA_VERSION,
      sessionId: session.id,
      platform: PLATFORM_YOUTUBE,
      surface: content.surface,
      contentId: content.contentId,
      playbackMs: 0,
      startedAt: from,
      endedAt: null,
      updatedAt: to
    };
    state.activities.push(activity);
  }
  activity.playbackMs += to - from;
  activity.updatedAt = to;
}

function applySlice(state, tab, from, to) {
  const elapsed = to - from;
  if (elapsed <= 0 || !qualifying(tab)) return;
  const session = ensureOpenSession(state, from);
  session.activeMs += elapsed;
  session.lastActiveAt = to;
  session.updatedAt = to;
  const content = playbackKind(tab);
  if (content) addPlayback(state, session, content, from, to);
}

/**
 * Credit the gap since the last stored tick. The caller applies the new
 * message after this, so the gap uses the focus winner that was already true.
 * Gaps longer than five seconds credit nothing.
 */
export function creditInterval(state, now) {
  const runtime = state.runtime;
  if (!runtime.lastCreditAt) {
    runtime.lastCreditAt = now;
    return { creditedMs: 0 };
  }
  const from = runtime.lastCreditAt;
  const elapsed = now - from;
  if (elapsed <= 0) return { creditedMs: 0 };
  if (elapsed > MAX_CREDIT_GAP_MS) {
    runtime.lastCreditAt = now;
    return { creditedMs: 0, skippedGap: elapsed };
  }

  const tab = focusedVisibleTab(runtime);
  const boundary = endOfLocalDay(from);
  if (tab && now > boundary && from < boundary) {
    if (qualifying(tab)) applySlice(state, tab, from, boundary);
    const session = openSession(state);
    if (session && session.startedAt < boundary) {
      closeOpenSession(state, qualifying(tab) ? boundary : session.lastActiveAt, now);
    }
    if (qualifying(tab)) applySlice(state, tab, boundary, now);
  } else if (tab) {
    applySlice(state, tab, from, now);
  }
  runtime.lastCreditAt = now;
  return { creditedMs: tab && qualifying(tab) ? elapsed : 0 };
}

export function closeExpiredSession(state, now) {
  const session = openSession(state);
  if (!session) return false;
  const gap = state.preferences.sessionGapMs || SESSION_GAP_MS;
  if (now - session.lastActiveAt < gap) return false;
  return closeOpenSession(state, session.lastActiveAt, now);
}

export function pruneState(state, now, protectedSessionIds = new Set()) {
  const cutoff = now - RETENTION_MS;
  const removed = new Set();
  state.sessions = state.sessions.filter((session) => {
    if (session.endedAt != null && session.endedAt < cutoff && !protectedSessionIds.has(session.id)) {
      removed.add(session.id);
      return false;
    }
    return true;
  });
  if (removed.size) {
    state.activities = state.activities.filter((activity) => !removed.has(activity.sessionId));
  }
  for (const [id, tab] of Object.entries(state.runtime.tabs)) {
    if (!tab.focused && now - (tab.sentAt || 0) > TAB_RECORD_TTL_MS) delete state.runtime.tabs[id];
  }
}

function summarizeDay(state, sessions, dayStart) {
  const dayEnd = endOfLocalDay(dayStart);
  const daySessions = sessions.filter((session) => session.startedAt >= dayStart && session.startedAt < dayEnd);
  const sessionIds = new Set(daySessions.map((session) => session.id));
  const activities = state.activities.filter((activity) => sessionIds.has(activity.sessionId));
  const shorts = activities.filter((activity) => activity.surface === "shorts");
  const watch = activities.filter((activity) => activity.surface === "watch");
  const unique = (rows) => new Set(rows.filter((row) => row.playbackMs >= MIN_UNIQUE_PLAYBACK_MS).map((row) => row.contentId)).size;
  return {
    activeMs: daySessions.reduce((total, session) => total + session.activeMs, 0),
    shortsPlaybackMs: shorts.reduce((total, activity) => total + activity.playbackMs, 0),
    watchPlaybackMs: watch.reduce((total, activity) => total + activity.playbackMs, 0),
    shortsPlayed: unique(shorts),
    videosPlayed: unique(watch),
    sessions: daySessions.length,
    blockShorts: state.preferences.blockShorts === true
  };
}

function localDateKey(timestamp) {
  const date = new Date(timestamp);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function buildSnapshot(state, now) {
  const sessions = state.sessions;
  const todayStart = startOfLocalDay(now);
  const latestSession = sessions.reduce((latest, session) =>
    !latest || session.startedAt > latest.startedAt ? session : latest, null);
  const latestStart = latestSession ? startOfLocalDay(latestSession.startedAt) : null;
  const today = summarizeDay(state, sessions, todayStart);

  return {
    ...today,
    date: localDateKey(now),
    latestRecordedDay: latestStart === null ? null : {
      date: localDateKey(latestStart),
      ...summarizeDay(state, sessions, latestStart)
    }
  };
}

export function formatDuration(milliseconds) {
  const total = Math.max(0, Math.floor(Number(milliseconds) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}
