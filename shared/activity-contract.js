/**
 * Activity-event contract shared by the web app and a future extension sync.
 * The service worker does not import this file. Incoming records are copied
 * field by field so unexpected properties are dropped.
 */

export const PLATFORMS = ["youtube", "web"];
export const CONTENT_TYPES = ["shorts", "long_form", "page"];
export const CATEGORIES = [
  "education",
  "career",
  "technology",
  "entertainment",
  "gaming",
  "lifestyle",
  "news",
  "comedy",
  "vlogs",
  "other"
];
export const EVENT_TYPES = ["content_view", "session_start", "session_end", "scroll"];
export const METHODS = ["rules", "user", "import"];

const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const CONTENT_ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;

function asObject(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  return input;
}

function createId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function cleanText(value, max) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (text.length > max) return null;
  return text;
}

export function validateActivityEvent(input) {
  const raw = asObject(input);
  if (!raw) return { ok: false, reason: "shape" };

  const timestamp = typeof raw.timestamp === "string" ? new Date(raw.timestamp) : null;
  if (!timestamp || Number.isNaN(timestamp.getTime())) return { ok: false, reason: "timestamp" };
  const year = timestamp.getUTCFullYear();
  if (year < 2000 || year > 2100) return { ok: false, reason: "timestamp" };

  if (!PLATFORMS.includes(raw.platform)) return { ok: false, reason: "platform" };
  if (!CONTENT_TYPES.includes(raw.contentType)) return { ok: false, reason: "contentType" };
  if (typeof raw.contentId !== "string" || !CONTENT_ID_RE.test(raw.contentId)) return { ok: false, reason: "contentId" };
  const title = cleanText(raw.title ?? "", 300);
  if (title == null) return { ok: false, reason: "title" };
  const channel = cleanText(raw.channel ?? "", 120);
  if (channel == null) return { ok: false, reason: "channel" };
  if (!CATEGORIES.includes(raw.category)) return { ok: false, reason: "category" };
  if (typeof raw.durationSeconds !== "number" || !Number.isFinite(raw.durationSeconds)) {
    return { ok: false, reason: "durationSeconds" };
  }
  const durationSeconds = Math.round(raw.durationSeconds);
  if (durationSeconds < 0 || durationSeconds > 86400) return { ok: false, reason: "durationSeconds" };
  if (typeof raw.sessionId !== "string" || !ID_RE.test(raw.sessionId)) return { ok: false, reason: "sessionId" };
  if (!EVENT_TYPES.includes(raw.eventType)) return { ok: false, reason: "eventType" };

  let scrollDistancePx = null;
  if (raw.scrollDistancePx != null) {
    if (typeof raw.scrollDistancePx !== "number" || !Number.isFinite(raw.scrollDistancePx)) {
      return { ok: false, reason: "scrollDistancePx" };
    }
    scrollDistancePx = Math.round(raw.scrollDistancePx);
    if (scrollDistancePx < 0 || scrollDistancePx > 50_000_000) return { ok: false, reason: "scrollDistancePx" };
  }

  const classification = cleanClassification(raw.classification);
  if (!classification) return { ok: false, reason: "classification" };

  const id = typeof raw.id === "string" && ID_RE.test(raw.id) ? raw.id : createId();

  return {
    ok: true,
    event: {
      id,
      timestamp: timestamp.toISOString(),
      platform: raw.platform,
      contentType: raw.contentType,
      contentId: raw.contentId,
      title,
      channel,
      category: raw.category,
      durationSeconds,
      sessionId: raw.sessionId,
      eventType: raw.eventType,
      source: "extension",
      classification,
      scrollDistancePx
    }
  };
}

function cleanClassification(value) {
  if (value == null) {
    return {
      confidence: 0.2,
      method: "import",
      explanation: "No classification was supplied with this event. The category field was stored as sent after it matched the allowed list.",
      userCorrected: false
    };
  }
  const raw = asObject(value);
  if (!raw) return null;
  if (typeof raw.confidence !== "number" || raw.confidence < 0 || raw.confidence > 1) return null;
  if (!METHODS.includes(raw.method)) return null;
  const explanation = cleanText(raw.explanation ?? "", 500);
  if (explanation == null || explanation.length === 0) return null;
  return {
    confidence: Math.round(raw.confidence * 100) / 100,
    method: raw.method,
    explanation,
    userCorrected: raw.userCorrected === true
  };
}

function youtubeId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(value);
}

/**
 * Map the extension's local session state into activity events.
 * Titles are not in that state. The label is the surface plus the video id.
 */
export function mapExtensionState(state) {
  const raw = asObject(state);
  if (!raw || !Array.isArray(raw.activities)) return { ok: false, reason: "activities", events: [], skipped: 0 };

  const events = [];
  let skipped = 0;
  for (const activity of raw.activities) {
    const row = asObject(activity);
    if (!row || !youtubeId(row.contentId)) {
      skipped += 1;
      continue;
    }
    if (row.surface !== "shorts" && row.surface !== "watch") {
      skipped += 1;
      continue;
    }
    if (typeof row.playbackMs !== "number" || !Number.isFinite(row.playbackMs) || row.playbackMs < 0) {
      skipped += 1;
      continue;
    }
    if (typeof row.startedAt !== "number" || !Number.isFinite(row.startedAt)) {
      skipped += 1;
      continue;
    }
    if (typeof row.sessionId !== "string" || !ID_RE.test(row.sessionId)) {
      skipped += 1;
      continue;
    }
    const durationSeconds = Math.round(row.playbackMs / 1000);
    if (durationSeconds > 86400) {
      skipped += 1;
      continue;
    }
    const contentType = row.surface === "shorts" ? "shorts" : "long_form";
    const validated = validateActivityEvent({
      id: typeof row.id === "string" ? row.id : undefined,
      timestamp: new Date(row.startedAt).toISOString(),
      platform: "youtube",
      contentType,
      contentId: row.contentId,
      title: contentType === "shorts" ? `Short ${row.contentId}` : `Video ${row.contentId}`,
      channel: "",
      category: "other",
      durationSeconds,
      sessionId: row.sessionId,
      eventType: "content_view",
      classification: {
        confidence: 0.2,
        method: "import",
        explanation: "The extension record has a video id and a playback duration. It does not include a title, so no category rule was applied.",
        userCorrected: false
      }
    });
    if (!validated.ok) {
      skipped += 1;
      continue;
    }
    events.push(validated.event);
  }
  return { ok: true, events, skipped };
}
