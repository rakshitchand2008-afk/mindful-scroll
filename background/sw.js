import {
  MSG,
  STORAGE_KEY,
  closeExpiredSession,
  creditInterval,
  normalizeState,
  pruneState,
  buildSnapshot,
  applyTabSignal,
  validateTabSignal
} from "../shared/schema.js";

let queue = Promise.resolve();
let memory = null;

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
    pruneState(state, now);
    await persist(state, now);
    return { ok: true, snapshot: buildSnapshot(state, now) };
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
  pruneState(state, now);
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
  pruneState(state, now);
  await persist(state, now);
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== "mindful-checkpoint") return;
  enqueue(() => checkpoint()).catch(() => undefined);
});

function ensureAlarm() {
  chrome.alarms.create("mindful-checkpoint", { periodInMinutes: 1 });
}

ensureAlarm();
chrome.runtime.onInstalled.addListener(() => ensureAlarm());
chrome.runtime.onStartup.addListener(() => {
  memory = null;
  ensureAlarm();
  enqueue(() => checkpoint()).catch(() => undefined);
});
