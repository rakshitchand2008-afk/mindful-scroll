export const SYNC_STORAGE_KEY = "mindfulScrollSync";
export const SYNC_BATCH_SIZE = 200;

export function emptySyncState() {
  return {
    schemaVersion: 1,
    supabaseUrl: "",
    anonKey: "",
    dashboardUrl: "",
    deviceId: "",
    deviceToken: "",
    status: "not-connected",
    lastSuccessAt: null,
    lastError: "",
    retryCount: 0,
    retryAt: 0,
    rotationId: "",
    nextDeviceToken: "",
    rotationPayloadHash: "",
    rotationSessionIds: [],
    rotationActivityIds: [],
    pendingSessions: {},
    pendingActivities: {},
    syncedSessions: {},
    syncedActivities: {},
  };
}

function validVersionMap(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([id, updatedAt]) =>
    /^[A-Za-z0-9_-]{1,80}$/.test(id) && Number.isSafeInteger(updatedAt) && updatedAt >= 0));
}

export function normalizeSyncState(current) {
  if (!current || typeof current !== "object" || current.schemaVersion !== 1) return emptySyncState();
  const empty = emptySyncState();
  const status = ["not-connected", "queued", "syncing", "synced", "offline", "authentication-expired", "error"]
    .includes(current.status) ? current.status : "not-connected";
  return {
    ...empty,
    supabaseUrl: typeof current.supabaseUrl === "string" ? current.supabaseUrl : "",
    anonKey: typeof current.anonKey === "string" ? current.anonKey : "",
    dashboardUrl: typeof current.dashboardUrl === "string" ? current.dashboardUrl : "",
    deviceId: typeof current.deviceId === "string" ? current.deviceId : "",
    deviceToken: typeof current.deviceToken === "string" && /^[0-9a-f]{64}$/i.test(current.deviceToken)
      ? current.deviceToken.toLowerCase()
      : "",
    status,
    lastSuccessAt: typeof current.lastSuccessAt === "string" ? current.lastSuccessAt : null,
    lastError: typeof current.lastError === "string" ? current.lastError.slice(0, 500) : "",
    retryCount: Number.isSafeInteger(current.retryCount) && current.retryCount >= 0 ? current.retryCount : 0,
    retryAt: Number.isSafeInteger(current.retryAt) && current.retryAt >= 0 ? current.retryAt : 0,
    rotationId: typeof current.rotationId === "string"
      && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(current.rotationId)
      ? current.rotationId.toLowerCase() : "",
    nextDeviceToken: typeof current.nextDeviceToken === "string"
      && /^[0-9a-f]{64}$/i.test(current.nextDeviceToken)
      ? current.nextDeviceToken.toLowerCase() : "",
    rotationPayloadHash: typeof current.rotationPayloadHash === "string"
      && /^[0-9a-f]{64}$/i.test(current.rotationPayloadHash)
      ? current.rotationPayloadHash.toLowerCase() : "",
    rotationSessionIds: Array.isArray(current.rotationSessionIds)
      ? [...new Set(current.rotationSessionIds.filter(validId))] : [],
    rotationActivityIds: Array.isArray(current.rotationActivityIds)
      ? [...new Set(current.rotationActivityIds.filter(validId))] : [],
    pendingSessions: validVersionMap(current.pendingSessions),
    pendingActivities: validVersionMap(current.pendingActivities),
    syncedSessions: validVersionMap(current.syncedSessions),
    syncedActivities: validVersionMap(current.syncedActivities),
  };
}

function validId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(value);
}

function validUpdatedAt(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function reconcileSyncQueue(state, current) {
  const sync = normalizeSyncState(current);
  const pendingSessions = { ...sync.pendingSessions };
  const pendingActivities = { ...sync.pendingActivities };

  for (const session of Array.isArray(state?.sessions) ? state.sessions : []) {
    if (!session || !validId(session.id) || !validUpdatedAt(session.updatedAt)) continue;
    if (sync.syncedSessions?.[session.id] !== session.updatedAt) {
      pendingSessions[session.id] = session.updatedAt;
    }
  }
  for (const activity of Array.isArray(state?.activities) ? state.activities : []) {
    if (!activity || !validId(activity.id) || !validUpdatedAt(activity.updatedAt)) continue;
    if (sync.syncedActivities?.[activity.id] !== activity.updatedAt) {
      pendingActivities[activity.id] = activity.updatedAt;
    }
  }

  return { ...sync, pendingSessions, pendingActivities };
}

function takePending(rows, pending, limit) {
  return Object.entries(pending)
    .filter(([id, updatedAt]) => rows.some((row) => row.id === id && row.updatedAt === updatedAt))
    .sort((left, right) => left[1] - right[1] || left[0].localeCompare(right[0]))
    .slice(0, limit)
    .map(([id]) => id);
}

export function buildSyncBatch(state, sync, limit = SYNC_BATCH_SIZE) {
  const sessions = Array.isArray(state?.sessions) ? state.sessions : [];
  const activities = Array.isArray(state?.activities) ? state.activities : [];
  const selectedActivityIds = takePending(activities, sync.pendingActivities, limit);
  const selectedSessionIds = new Set(takePending(sessions, sync.pendingSessions, limit));
  for (const activity of activities) {
    if (selectedActivityIds.includes(activity.id)) selectedSessionIds.add(activity.sessionId);
  }
  const batchSessions = sessions.filter((session) => selectedSessionIds.has(session.id));
  const batchActivities = activities.filter((activity) => selectedActivityIds.includes(activity.id));
  return { sessions: batchSessions, activities: batchActivities };
}

export function protectedUnsyncedSessionIds(state, sync) {
  const protectedIds = new Set(Object.keys(sync.pendingSessions || {}));
  const pendingActivityIds = new Set(Object.keys(sync.pendingActivities || {}));
  for (const activity of Array.isArray(state?.activities) ? state.activities : []) {
    if (pendingActivityIds.has(activity.id)) protectedIds.add(activity.sessionId);
  }
  return protectedIds;
}
