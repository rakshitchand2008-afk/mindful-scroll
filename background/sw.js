import {
  MSG,
  STORAGE_KEY,
  defaultState,
  closeExpiredSession,
  creditInterval,
  normalizeState,
  pruneState,
  buildSnapshot,
  applyTabSignal,
  validateTabSignal
} from "../shared/schema.js";
import { normalizeSyncState, SYNC_STORAGE_KEY } from "../shared/sync-queue.js";
import { reconcileAndProtect, SYNC_ALARM, syncNow } from "./sync.js";

let queue = Promise.resolve();
let memory = null;
let syncTimer = null;

function enqueue(task) {
  const run = queue.then(task, task);
  queue = run.then(() => undefined, () => undefined);
  return run;
}

async function readState(now) {
  if (memory) return memory;
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  memory = normalizeState(stored[STORAGE_KEY], now);
  const closed = closeExpiredSession(memory, now);
  if (closed || !stored[STORAGE_KEY]) await persist(memory, now);
  return memory;
}

async function persist(state, now) {
  state.runtime.lastCheckpointAt = now;
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
  memory = state;
  scheduleSync();
}

function scheduleSync(delay = 5_000) {
  if (syncTimer !== null) return;
  syncTimer = setTimeout(() => {
    syncTimer = null;
    enqueue(() => syncNow()).catch((error) => console.error("Mind Scroll sync task failed", error));
  }, delay);
}

async function pruneKeepingUnSynced(state, now) {
  const { sync, protectedSessionIds } = await reconcileAndProtect(state);
  pruneState(state, now, protectedSessionIds);
  if (sync.deviceToken
    && (Object.keys(sync.pendingSessions).length || Object.keys(sync.pendingActivities).length)) {
    scheduleSync();
  }
}

function senderAllowed(sender) {
  if (!sender || !Number.isInteger(sender.tab?.id) || sender.tab.id < 0) return false;
  if (sender.frameId !== 0) return false;
  const url = sender.url || sender.tab?.url || "";
  return url.startsWith("https://www.youtube.com/");
}

async function handle(message, sender) {
  const now = Date.now();
  const state = await readState(now);

  if (message?.type === MSG.GET_SNAPSHOT) {
    creditInterval(state, now);
    closeExpiredSession(state, now);
    await pruneKeepingUnSynced(state, now);
    await persist(state, now);
    return { ok: true, snapshot: buildSnapshot(state, now) };
  }

  if (message?.type === MSG.SYNC_NOW) {
    return { ok: await syncNow() };
  }

  if (message?.type === MSG.CLEAR_LOCAL_ACTIVITY) {
    if (sender?.id !== chrome.runtime.id || sender.tab) {
      return { ok: false, reason: "sender" };
    }
    const cleared = defaultState(now);
    cleared.preferences = state.preferences;
    await persist(cleared, now);
    const storedSync = await chrome.storage.local.get(SYNC_STORAGE_KEY);
    const sync = normalizeSyncState(storedSync[SYNC_STORAGE_KEY]);
    await chrome.storage.local.set({
      [SYNC_STORAGE_KEY]: {
        ...sync,
        pendingSessions: {},
        pendingActivities: {},
        syncedSessions: {},
        syncedActivities: {},
        status: sync.deviceToken ? "synced" : "not-connected",
        lastError: "",
        retryCount: 0,
        retryAt: 0,
      },
    });
    return { ok: true };
  }

  if (message?.type === MSG.SET_BLOCK_SHORTS) {
    state.preferences.blockShorts = message.enabled === true;
    state.preferences.updatedAt = now;
    await persist(state, now);
    return { ok: true, blockShorts: state.preferences.blockShorts };
  }

  if (message?.type !== MSG.TICK && message?.type !== MSG.PAUSE) {
    return { ok: false, reason: "type" };
  }
  if (!senderAllowed(sender)) return { ok: false, reason: "sender" };

  const senderUrl = sender.url || sender.tab?.url || "";
  const validation = validateTabSignal(message, senderUrl);
  if (!validation.ok) return { ok: false, reason: validation.reason };

  creditInterval(state, now);
  const applied = applyTabSignal(state.runtime, sender.tab.id, message, now);
  const closed = closeExpiredSession(state, now);
  await pruneKeepingUnSynced(state, now);
  await persist(state, now);
  return { ok: true, ignored: applied.ignored, closed, reason: applied.reason || null };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== "string" || !message.type.startsWith("mindful-")) return;
  enqueue(() => handle(message, sender))
    .then((result) => sendResponse(result))
    .catch((error) => sendResponse({ ok: false, reason: String(error?.message || error) }));
  return true;
});

async function checkpoint() {
  const now = Date.now();
  const state = await readState(now);
  closeExpiredSession(state, now);
  await pruneKeepingUnSynced(state, now);
  await persist(state, now);
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "mindful-checkpoint") {
    enqueue(() => checkpoint()).catch((error) => console.error("Mind Scroll checkpoint failed", error));
    return;
  }
  if (alarm.name === SYNC_ALARM) {
    enqueue(() => syncNow()).catch((error) => console.error("Mind Scroll sync alarm failed", error));
  }
});

function ensureAlarm() {
  chrome.alarms.create("mindful-checkpoint", { periodInMinutes: 1 });
  chrome.alarms.create(SYNC_ALARM, { periodInMinutes: 1 });
}

ensureAlarm();
chrome.runtime.onInstalled.addListener(() => ensureAlarm());
chrome.runtime.onStartup.addListener(() => {
  memory = null;
  ensureAlarm();
  enqueue(() => checkpoint()).catch((error) => console.error("Mind Scroll startup checkpoint failed", error));
});
