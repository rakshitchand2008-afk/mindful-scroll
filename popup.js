import { MSG, STORAGE_KEY, formatDuration } from "./shared/schema.js";
import { createActivityExport } from "./shared/activity-contract.js";
import { emptySyncState, SYNC_STORAGE_KEY } from "./shared/sync-queue.js";

const status = document.getElementById("status");
const metrics = document.getElementById("metrics");
const dateLabel = document.getElementById("dateLabel");
const activityCaption = document.getElementById("activityCaption");
const active = document.getElementById("active");
const playback = document.getElementById("playback");
const shorts = document.getElementById("shorts");
const watch = document.getElementById("watch");
const counts = document.getElementById("counts");
const videoCounts = document.getElementById("videoCounts");
const sessions = document.getElementById("sessions");
const average = document.getElementById("average");
const playbackTotal = document.getElementById("playbackTotal");
const breakdownEmpty = document.getElementById("breakdownEmpty");
const breakdownContent = document.getElementById("breakdownContent");
const shortsBar = document.getElementById("shortsBar");
const watchBar = document.getElementById("watchBar");
const shortsPercent = document.getElementById("shortsPercent");
const watchPercent = document.getElementById("watchPercent");
const toggle = document.getElementById("blockShorts");
const toggleStatus = document.getElementById("toggleStatus");
const preferenceStatus = document.getElementById("preferenceStatus");
const exportButton = document.getElementById("export");
const exportStatus = document.getElementById("exportStatus");
const settingsToggle = document.getElementById("settingsToggle");
const settingsPanel = document.getElementById("settingsPanel");
const syncBadge = document.getElementById("syncBadge");
const syncDetail = document.getElementById("syncDetail");
const pairingForm = document.getElementById("pairingForm");
const pairingCodeInput = document.getElementById("pairingCode");
const pairingButton = document.getElementById("pairingButton");
const pairingStatus = document.getElementById("pairingStatus");
const dashboardLink = document.getElementById("dashboardLink");
const privacySummary = document.getElementById("privacySummary");
const privacyFooter = document.getElementById("privacyFooter");
const clearLocalActivityButton = document.getElementById("clearLocalActivity");
const clearActivityStatus = document.getElementById("clearActivityStatus");

let snapshotRequestPending = false;
let clearActivityArmedUntil = 0;

function validSnapshot(snapshot) {
  const validMetrics = (value) => value
    && ["activeMs", "shortsPlaybackMs", "watchPlaybackMs"].every((key) =>
      Number.isSafeInteger(value[key]) && value[key] >= 0)
    && Number.isSafeInteger(value.shortsPlaybackMs + value.watchPlaybackMs)
    && ["shortsPlayed", "videosPlayed", "sessions"].every((key) =>
      Number.isSafeInteger(value[key]) && value[key] >= 0)
    && typeof value.blockShorts === "boolean";
  return validMetrics(snapshot)
    && (snapshot.latestRecordedDay == null
      || (validMetrics(snapshot.latestRecordedDay) && /^\d{4}-\d{2}-\d{2}$/.test(snapshot.latestRecordedDay.date)));
}

function hasActivity(snapshot) {
  return snapshot.sessions > 0
    || snapshot.activeMs > 0
    || snapshot.shortsPlaybackMs > 0
    || snapshot.watchPlaybackMs > 0;
}

function displayDate(date) {
  const [year, month, day] = date.split("-").map(Number);
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" })
    .format(new Date(year, month - 1, day));
}

function showSnapshot(snapshot) {
  if (!validSnapshot(snapshot)) {
    console.error("[Mind Scroll popup] Invalid snapshot response", {
      keys: snapshot && typeof snapshot === "object" ? Object.keys(snapshot) : []
    });
    showError("Local activity data was not in the expected format.");
    return;
  }

  const todayHasActivity = hasActivity(snapshot);
  const showingHistory = !todayHasActivity
    && snapshot.latestRecordedDay
    && hasActivity(snapshot.latestRecordedDay);
  const data = showingHistory ? snapshot.latestRecordedDay : snapshot;
  const totalPlaybackMs = data.shortsPlaybackMs + data.watchPlaybackMs;
  active.textContent = formatDuration(data.activeMs);
  playback.textContent = formatDuration(totalPlaybackMs);
  shorts.textContent = formatDuration(data.shortsPlaybackMs);
  watch.textContent = formatDuration(data.watchPlaybackMs);
  counts.textContent = String(data.shortsPlayed);
  videoCounts.textContent = String(data.videosPlayed);
  sessions.textContent = String(data.sessions);
  average.textContent = data.sessions
    ? formatDuration(data.activeMs / data.sessions)
    : "—";
  playbackTotal.textContent = totalPlaybackMs > 0 ? formatDuration(totalPlaybackMs) : "—";

  if (totalPlaybackMs > 0) {
    const shortsRatio = data.shortsPlaybackMs / totalPlaybackMs;
    const watchRatio = data.watchPlaybackMs / totalPlaybackMs;
    const shortsShare = Math.round(shortsRatio * 100);
    const watchShare = 100 - shortsShare;
    shortsBar.style.width = `${shortsRatio * 100}%`;
    watchBar.style.width = `${watchRatio * 100}%`;
    shortsPercent.textContent = `${shortsShare}%`;
    watchPercent.textContent = `${watchShare}%`;
    breakdownEmpty.hidden = true;
    breakdownContent.hidden = false;
  } else {
    breakdownEmpty.hidden = false;
    breakdownContent.hidden = true;
  }

  toggle.checked = snapshot.blockShorts;
  toggle.disabled = false;
  toggleStatus.textContent = snapshot.blockShorts ? "On" : "Off";
  if (showingHistory) {
    const historyDate = displayDate(data.date);
    dateLabel.textContent = historyDate;
    activityCaption.textContent = `Based on ${historyDate}’s local records`;
    status.textContent = `No activity recorded today. Showing latest activity from ${historyDate}.`;
  } else {
    dateLabel.textContent = "Today";
    activityCaption.textContent = "Based on today’s local records";
    status.textContent = todayHasActivity
      ? "Recorded locally on this device."
      : "No activity recorded today.";
  }
  metrics.setAttribute("aria-busy", "false");
}

function showError(message) {
  status.textContent = message;
  metrics.setAttribute("aria-busy", "false");
  toggle.disabled = true;
  toggleStatus.textContent = "Unavailable";
}

function showSyncState(sync) {
  const states = {
    "not-connected": "Not connected",
    queued: "Queued",
    syncing: "Syncing",
    synced: "Synced",
    offline: "Offline",
    "authentication-expired": "Reconnect",
    error: "Sync error",
  };
  const state = states[sync?.status] ? sync.status : "not-connected";
  const connected = Boolean(sync.deviceId && sync.deviceToken);
  const needsPairing = state === "authentication-expired";
  syncBadge.textContent = states[state];
  syncBadge.dataset.state = state;
  privacySummary.textContent = needsPairing
    ? "Activity remains local. Pair this extension again to resume syncing."
    : connected
    ? "Activity stays local and syncs to your account when connected."
    : "Activity stays on this device unless sync is enabled.";
  privacyFooter.textContent = needsPairing
    ? "Your local records remain here; this device needs to be paired again."
    : connected
    ? "Activity is stored locally and synced to your account when connected."
    : "Your data stays on your device unless you pair to sync.";
  if (state === "not-connected") {
    syncDetail.textContent = "Pair with your Mind Scroll account to sync local activity. Your records remain on this device.";
  } else if (sync.lastError) {
    syncDetail.textContent = sync.lastError;
  } else if (sync.lastSuccessAt) {
    const date = new Date(sync.lastSuccessAt);
    const pending = Object.keys(sync.pendingSessions || {}).length
      + Object.keys(sync.pendingActivities || {}).length;
    syncDetail.textContent = `Last successful sync ${date.toLocaleString()}.${pending ? ` ${pending} records are queued.` : " Local records are retained."}`;
  } else if (state === "synced") {
    syncDetail.textContent = "Connected. No local activity needs syncing yet.";
  } else {
    syncDetail.textContent = "Connected. Local records are queued and will remain on this device until acknowledged.";
  }
  if (typeof sync.dashboardUrl === "string" && /^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(sync.dashboardUrl)) {
    dashboardLink.href = `${sync.dashboardUrl.replace(/\/+$/, "")}/app/settings/account`;
    dashboardLink.hidden = false;
  } else {
    dashboardLink.hidden = true;
  }
}

clearLocalActivityButton.addEventListener("click", () => {
  if (Date.now() > clearActivityArmedUntil) {
    clearActivityArmedUntil = Date.now() + 8_000;
    clearLocalActivityButton.textContent = "Confirm delete activity";
    clearActivityStatus.textContent = "Click again within 8 seconds to delete local records. Cloud copies are not deleted.";
    window.setTimeout(() => {
      if (Date.now() > clearActivityArmedUntil) {
        clearActivityArmedUntil = 0;
        clearLocalActivityButton.textContent = "Delete activity stored on this device";
      }
    }, 8_100);
    return;
  }
  clearActivityArmedUntil = 0;
  clearLocalActivityButton.disabled = true;
  clearLocalActivityButton.textContent = "Deleting…";
  chrome.runtime.sendMessage({ type: MSG.CLEAR_LOCAL_ACTIVITY }, (response) => {
    const error = chrome.runtime.lastError?.message;
    if (error || response?.ok !== true) {
      clearActivityStatus.textContent = `Could not delete local activity: ${error || response?.reason || "unknown error"}`;
    } else {
      clearActivityStatus.textContent = "Activity stored on this device was deleted. Your synced account copy is unchanged.";
    }
    clearLocalActivityButton.disabled = false;
    clearLocalActivityButton.textContent = "Delete activity stored on this device";
  });
});

chrome.storage.local.get(SYNC_STORAGE_KEY, (stored) => {
  if (chrome.runtime.lastError) {
    syncBadge.textContent = "Unavailable";
    syncDetail.textContent = "Could not read the local sync status.";
    console.error("[Mind Scroll popup] Sync status read failed", chrome.runtime.lastError.message);
    return;
  }
  showSyncState(stored?.[SYNC_STORAGE_KEY] || emptySyncState());
});

function decodePairingCode(raw) {
  const text = raw.trim();
  if (!text.startsWith("MS1:") || text.length > 4096) throw new Error("Paste the pairing code generated in your signed-in dashboard.")
  let value;
  try {
    const encoded = text.slice(4).replaceAll("-", "+").replaceAll("_", "/");
    const binary = atob(encoded + "=".repeat((4 - encoded.length % 4) % 4));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("That pairing code is invalid. Generate a new code in your dashboard.")
  }
  if (!value || value.version !== 1 || typeof value.code !== "string"
    || !/^[0-9a-f]{64}$/i.test(value.code)
    || typeof value.expiresAt !== "string" || Date.parse(value.expiresAt) <= Date.now()
    || typeof value.supabaseUrl !== "string" || typeof value.anonKey !== "string"
    || value.anonKey.length < 20 || value.anonKey.length > 2048
    || typeof value.deviceName !== "string" || value.deviceName.length > 80
    || typeof value.dashboardUrl !== "string") {
    throw new Error("That pairing code is expired or incomplete. Generate a new code in your dashboard.")
  }
  const supabaseUrl = new URL(value.supabaseUrl);
  if (supabaseUrl.protocol !== "https:" || !supabaseUrl.hostname.endsWith(".supabase.co")
    || supabaseUrl.pathname !== "/" || supabaseUrl.search || supabaseUrl.hash) {
    throw new Error("This pairing code does not contain a supported secure Supabase URL.")
  }
  const dashboardUrl = new URL(value.dashboardUrl);
  if (dashboardUrl.protocol !== "https:"
    && !(dashboardUrl.protocol === "http:" && ["localhost", "127.0.0.1"].includes(dashboardUrl.hostname))) {
    throw new Error("The dashboard link must use HTTPS, except for localhost development.")
  }
  return { ...value, supabaseUrl: supabaseUrl.origin, dashboardUrl: dashboardUrl.origin };
}

pairingForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  pairingButton.disabled = true;
  pairingStatus.textContent = "Checking the pairing code…";
  try {
    const pairing = decodePairingCode(pairingCodeInput.value);
    const granted = await new Promise((resolve) => {
      chrome.permissions.request({ origins: [`${pairing.supabaseUrl}/*`] }, resolve);
    });
    if (chrome.runtime.lastError) throw new Error(chrome.runtime.lastError.message);
    if (!granted) throw new Error("Allow access to the displayed Supabase project origin to connect this device.");

    pairingStatus.textContent = "Pairing this extension securely…";
    const response = await fetch(`${pairing.supabaseUrl}/functions/v1/pairing`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "apikey": pairing.anonKey },
      body: JSON.stringify({
        action: "redeem",
        code: pairing.code,
        deviceName: pairing.deviceName,
        extensionVersion: chrome.runtime.getManifest().version,
      }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.ok !== true) {
      throw new Error(result?.error === "invalid_expired_or_used_code"
        ? "That pairing code is invalid, expired, or already used. Generate a new one."
        : "The pairing service could not connect this extension. Try again.")
    }
    if (typeof result.deviceId !== "string" || !/^[0-9a-f-]{36}$/i.test(result.deviceId)
      || typeof result.deviceToken !== "string" || !/^[0-9a-f]{64}$/i.test(result.deviceToken)) {
      throw new Error("The pairing service returned an invalid device response.")
    }

    const sync = {
      ...emptySyncState(),
      supabaseUrl: pairing.supabaseUrl,
      anonKey: pairing.anonKey,
      dashboardUrl: pairing.dashboardUrl,
      deviceId: result.deviceId,
      deviceToken: result.deviceToken.toLowerCase(),
      status: "queued",
    };
    await chrome.storage.local.set({ [SYNC_STORAGE_KEY]: sync });
    pairingCodeInput.value = "";
    pairingStatus.textContent = "Connected. Your local activity will now sync automatically.";
    showSyncState(sync);
    chrome.runtime.sendMessage({ type: MSG.SYNC_NOW }, () => {
      void chrome.runtime.lastError;
    });
  } catch (error) {
    pairingStatus.textContent = error instanceof Error ? error.message : String(error);
  } finally {
    pairingButton.disabled = false;
  }
});

function refreshSnapshot() {
  if (snapshotRequestPending) return;
  snapshotRequestPending = true;
  try {
    chrome.runtime.sendMessage({ type: MSG.GET_SNAPSHOT }, (response) => {
      snapshotRequestPending = false;
      if (chrome.runtime.lastError) {
        console.error("[Mind Scroll popup] Snapshot message failed", chrome.runtime.lastError.message);
        showError(`Could not read local activity: ${chrome.runtime.lastError.message}`);
        return;
      }
      if (!response?.ok) {
        console.error("[Mind Scroll popup] Snapshot request rejected", response?.reason || "unknown");
        showError(`Could not read local activity${response?.reason ? ` (${response.reason})` : ""}.`);
        return;
      }
      showSnapshot(response.snapshot);
    });
  } catch (error) {
    snapshotRequestPending = false;
    console.error("[Mind Scroll popup] Snapshot request threw", error);
    showError(`Could not read local activity: ${error instanceof Error ? error.message : String(error)}`);
  }
}

refreshSnapshot();
const refreshTimer = window.setInterval(refreshSnapshot, 5_000);
window.addEventListener("unload", () => window.clearInterval(refreshTimer), { once: true });

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes[STORAGE_KEY]) {
    const preference = changes[STORAGE_KEY].newValue?.preferences?.blockShorts;
    if (typeof preference === "boolean" && document.activeElement !== toggle) {
      toggle.checked = preference;
      toggleStatus.textContent = preference ? "On" : "Off";
    }
  }
  if (changes[SYNC_STORAGE_KEY]) showSyncState(changes[SYNC_STORAGE_KEY].newValue || emptySyncState());
});

window.addEventListener("online", () => {
  chrome.runtime.sendMessage({ type: MSG.SYNC_NOW }, () => {
    void chrome.runtime.lastError;
  });
});

toggle.addEventListener("change", () => {
  const enabled = toggle.checked;
  toggle.disabled = true;
  preferenceStatus.textContent = "";
  chrome.runtime.sendMessage({ type: MSG.SET_BLOCK_SHORTS, enabled }, (response) => {
    if (chrome.runtime.lastError || !response?.ok) {
      toggle.checked = !enabled;
      toggleStatus.textContent = !enabled ? "On" : "Off";
      preferenceStatus.textContent = chrome.runtime.lastError
        ? `Could not save this preference: ${chrome.runtime.lastError.message}`
        : "Could not save this preference on this device.";
      toggle.disabled = false;
      return;
    }
    toggle.checked = response.blockShorts === true;
    toggleStatus.textContent = toggle.checked ? "On" : "Off";
    toggle.disabled = false;
    preferenceStatus.textContent = toggle.checked
      ? "Supported Shorts recommendations are now hidden."
      : "Shorts recommendations are visible again.";
  });
});

settingsToggle.addEventListener("click", () => {
  const expanded = settingsToggle.getAttribute("aria-expanded") === "true";
  settingsToggle.setAttribute("aria-expanded", String(!expanded));
  settingsPanel.hidden = expanded;
});

function localDateStamp(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

exportButton.addEventListener("click", () => {
  exportButton.disabled = true;
  exportStatus.textContent = "Preparing your local activity export…";
  chrome.storage.local.get(STORAGE_KEY, (stored) => {
    if (chrome.runtime.lastError) {
      exportButton.disabled = false;
      exportStatus.textContent = `Could not read local activity: ${chrome.runtime.lastError.message}`;
      return;
    }

    const state = stored?.[STORAGE_KEY] || { schemaVersion: 1, sessions: [], activities: [] };
    const result = createActivityExport(state, chrome.runtime.getManifest().version);
    if (!result.ok) {
      exportButton.disabled = false;
      exportStatus.textContent = `Export could not be validated (${result.reason}). No file was created.`;
      return;
    }

    let objectUrl;
    try {
      const contents = JSON.stringify(result.payload, null, 2);
      objectUrl = URL.createObjectURL(new Blob([contents], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `mind-scroll-export-${localDateStamp(new Date())}.json`;
      link.click();
      exportStatus.textContent = result.payload.sessions.length || result.payload.activities.length
        ? `Exported ${result.payload.sessions.length} sessions and ${result.payload.activities.length} activity records.`
        : "No activity has been recorded yet. An empty export file was downloaded.";
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (error) {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      exportStatus.textContent = `Could not create the export file: ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      exportButton.disabled = false;
    }
  });
});
