import { MSG, formatDuration } from "./shared/schema.js";

const status = document.getElementById("status");
const active = document.getElementById("active");
const shorts = document.getElementById("shorts");
const watch = document.getElementById("watch");
const counts = document.getElementById("counts");
const sessions = document.getElementById("sessions");
const toggle = document.getElementById("blockShorts");

function showSnapshot(snapshot) {
  active.textContent = `Active on YouTube: ${formatDuration(snapshot.activeMs)}`;
  shorts.textContent = `Shorts playing: ${formatDuration(snapshot.shortsPlaybackMs)}`;
  watch.textContent = `Videos playing: ${formatDuration(snapshot.watchPlaybackMs)}`;
  counts.textContent = `Shorts played: ${snapshot.shortsPlayed}. Videos played: ${snapshot.videosPlayed}.`;
  sessions.textContent = `Sessions: ${snapshot.sessions}`;
  toggle.checked = snapshot.blockShorts === true;
  status.textContent = "Today, on this device.";
}

function showError() {
  status.textContent = "Could not read local stats.";
}

chrome.runtime.sendMessage({ type: MSG.GET_SNAPSHOT }, (response) => {
  if (chrome.runtime.lastError || !response?.ok) {
    showError();
    return;
  }
  showSnapshot(response.snapshot);
});

toggle.addEventListener("change", () => {
  const enabled = toggle.checked;
  chrome.runtime.sendMessage({ type: MSG.SET_BLOCK_SHORTS, enabled }, (response) => {
    if (chrome.runtime.lastError || !response?.ok) {
      toggle.checked = !enabled;
      status.textContent = "Could not save this preference on this device.";
    }
  });
});
