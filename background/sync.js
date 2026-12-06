import { createActivityExport } from "../shared/activity-contract.js";
import { STORAGE_KEY } from "../shared/schema.js";
import {
  buildSyncBatch,
  emptySyncState,
  normalizeSyncState,
  protectedUnsyncedSessionIds,
  reconcileSyncQueue,
  SYNC_BATCH_SIZE,
  SYNC_STORAGE_KEY
} from "../shared/sync-queue.js";

export const SYNC_ALARM = "mindful-sync";
let syncing = false;

function randomHex(bytes = 32) {
  const value = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(value, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function stablePayloadHash(payload, rotationId) {
  return sha256(JSON.stringify({
    rotationId,
    sessions: payload.sessions,
    activities: payload.activities,
  }));
}

function validEndpoint(sync) {
  try {
    const url = new URL(sync.supabaseUrl);
    return url.protocol === "https:"
      && url.hostname.endsWith(".supabase.co")
      && typeof sync.anonKey === "string"
      && sync.anonKey.length > 0;
  } catch {
    return false;
  }
}

async function loadSyncState() {
  const stored = await chrome.storage.local.get(SYNC_STORAGE_KEY);
  return normalizeSyncState(stored[SYNC_STORAGE_KEY]);
}

export async function reconcileAndProtect(state) {
  const current = await loadSyncState();
  const reconciled = reconcileSyncQueue(state, current);
  const hasPending = Object.keys(reconciled.pendingSessions).length
    || Object.keys(reconciled.pendingActivities).length;
  const next = hasPending && reconciled.deviceToken && reconciled.status === "synced"
    ? { ...reconciled, status: "queued" }
    : reconciled;
  await chrome.storage.local.set({ [SYNC_STORAGE_KEY]: next });
  return { sync: next, protectedSessionIds: protectedUnsyncedSessionIds(state, next) };
}

function updateAck(sync, state, batch, response) {
  const next = {
    ...sync,
    pendingSessions: { ...sync.pendingSessions },
    pendingActivities: { ...sync.pendingActivities },
    syncedSessions: { ...sync.syncedSessions },
    syncedActivities: { ...sync.syncedActivities },
    lastSuccessAt: response.syncedAt,
    lastError: "",
    retryCount: 0,
    retryAt: 0,
    status: "synced",
    rotationId: "",
    nextDeviceToken: "",
    rotationPayloadHash: "",
    rotationSessionIds: [],
    rotationActivityIds: [],
  };
  for (const session of batch.sessions) {
    next.syncedSessions[session.id] = session.updatedAt;
    if (next.pendingSessions[session.id] === session.updatedAt) delete next.pendingSessions[session.id];
  }
  for (const activity of batch.activities) {
    next.syncedActivities[activity.id] = activity.updatedAt;
    if (next.pendingActivities[activity.id] === activity.updatedAt) delete next.pendingActivities[activity.id];
  }
  if (typeof response.deviceToken === "string" && /^[0-9a-f]{64}$/i.test(response.deviceToken)) {
    next.deviceToken = response.deviceToken.toLowerCase();
  }
  return reconcileSyncQueue(state, next);
}

function responseError(payload, status) {
  if (status === 401) {
    const error = new Error(payload?.error === "device_revoked_or_missing"
      ? "This device was revoked. Pair it again to resume syncing."
      : "Device authentication failed. Pair this extension again to resume syncing.");
    error.name = "AuthenticationError";
    return error;
  }
  return new Error(typeof payload?.error === "string" ? payload.error : `Sync request failed (${status}).`);
}

export async function syncNow(now = Date.now()) {
  if (syncing) return false;
  syncing = true;
  let sync;
  try {
    const stored = await chrome.storage.local.get([STORAGE_KEY, SYNC_STORAGE_KEY]);
    sync = normalizeSyncState(stored[SYNC_STORAGE_KEY]);
    if (!sync.deviceToken || !sync.deviceId) {
      await chrome.storage.local.set({ [SYNC_STORAGE_KEY]: { ...sync, status: "not-connected" } });
      return false;
    }
    if (!validEndpoint(sync)) {
      await chrome.storage.local.set({
        [SYNC_STORAGE_KEY]: { ...sync, status: "error", lastError: "Supabase connection settings are invalid." }
      });
      return false;
    }
    if (sync.retryAt > now) {
      chrome.alarms.create(SYNC_ALARM, { when: sync.retryAt });
      return false;
    }

    const activityState = stored[STORAGE_KEY];
    sync = reconcileSyncQueue(activityState, sync);
    let batch;
    if (sync.rotationId && sync.nextDeviceToken
      && (sync.rotationSessionIds.length || sync.rotationActivityIds.length)) {
      const sessionIds = new Set(sync.rotationSessionIds);
      const activityIds = new Set(sync.rotationActivityIds);
      batch = {
        sessions: (Array.isArray(activityState?.sessions) ? activityState.sessions : [])
          .filter((session) => sessionIds.has(session.id)),
        activities: (Array.isArray(activityState?.activities) ? activityState.activities : [])
          .filter((activity) => activityIds.has(activity.id)),
      };
      if (!batch.sessions.length && !batch.activities.length) {
        sync = {
          ...sync,
          rotationId: "",
          nextDeviceToken: "",
          rotationPayloadHash: "",
          rotationSessionIds: [],
          rotationActivityIds: [],
        };
        batch = buildSyncBatch(activityState, sync, SYNC_BATCH_SIZE);
      }
    } else {
      batch = buildSyncBatch(activityState, sync, SYNC_BATCH_SIZE);
    }
    if (!batch.sessions.length && !batch.activities.length) {
      await chrome.storage.local.set({ [SYNC_STORAGE_KEY]: { ...sync, status: "synced", lastError: "" } });
      return true;
    }

    const exported = createActivityExport({
      schemaVersion: 1,
      sessions: batch.sessions,
      activities: batch.activities,
    }, chrome.runtime.getManifest().version);
    if (!exported.ok) {
      const errorState = {
        ...sync,
        status: "error",
        lastError: `Local records could not be validated (${exported.reason}). Nothing was discarded.`,
      };
      await chrome.storage.local.set({ [SYNC_STORAGE_KEY]: errorState });
      return false;
    }

    if (!sync.rotationId || !sync.nextDeviceToken || !sync.rotationPayloadHash) {
      const rotationId = crypto.randomUUID();
      const nextDeviceToken = randomHex();
      const rotationPayloadHash = await stablePayloadHash(exported.payload, rotationId);
      sync = {
        ...sync,
        rotationId,
        nextDeviceToken,
        rotationPayloadHash,
        rotationSessionIds: batch.sessions.map((session) => session.id),
        rotationActivityIds: batch.activities.map((activity) => activity.id),
      };
    }
    const rotationPayloadHash = await stablePayloadHash(exported.payload, sync.rotationId);
    if (rotationPayloadHash !== sync.rotationPayloadHash) {
      await chrome.storage.local.set({
        [SYNC_STORAGE_KEY]: {
          ...sync,
          status: "error",
          lastError: "The pending sync batch changed. Retry after the pending operation is acknowledged.",
        },
      });
      return false;
    }

    await chrome.storage.local.set({ [SYNC_STORAGE_KEY]: { ...sync, status: "syncing", lastError: "" } });
    const response = await fetch(`${sync.supabaseUrl.replace(/\/+$/, "")}/functions/v1/sync`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": sync.anonKey,
        "Authorization": `Bearer ${sync.deviceToken}`,
      },
      body: JSON.stringify({
        ...exported.payload,
        rotationId: sync.rotationId,
        nextDeviceToken: sync.nextDeviceToken,
        payloadHash: sync.rotationPayloadHash,
      }),
    });
    let payload;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    if (!response.ok || payload?.ok !== true) throw responseError(payload, response.status);
    if ((payload.rotationStatus !== "rotated" && payload.rotationStatus !== "replayed")
      || typeof payload.deviceToken !== "string"
      || !/^[0-9a-f]{64}$/i.test(payload.deviceToken)
      || payload.deviceToken.toLowerCase() !== sync.nextDeviceToken) {
      throw new Error("The sync service returned an invalid credential acknowledgement.");
    }
    const latest = (await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY];
    const ack = updateAck(sync, latest, batch, payload);
    await chrome.storage.local.set({ [SYNC_STORAGE_KEY]: ack });
    if (Object.keys(ack.pendingSessions).length || Object.keys(ack.pendingActivities).length) {
      chrome.alarms.create(SYNC_ALARM, { when: Date.now() + 1_000 });
    }
    return true;
  } catch (error) {
    const retryCount = (sync?.retryCount || 0) + 1;
    const retryAt = Date.now() + Math.min(60 * 60_000, 5_000 * (2 ** Math.min(retryCount - 1, 10)));
    const offline = typeof navigator !== "undefined" && navigator.onLine === false
      || error instanceof TypeError;
    const status = error?.name === "AuthenticationError"
      ? "authentication-expired"
      : offline ? "offline" : "error";
    const next = {
      ...(sync || emptySyncState()),
      status,
      lastError: error instanceof Error ? error.message : String(error),
      retryCount,
      retryAt,
    };
    await chrome.storage.local.set({ [SYNC_STORAGE_KEY]: next });
    chrome.alarms.create(SYNC_ALARM, { when: retryAt });
    return false;
  } finally {
    syncing = false;
  }
}
