/**
 * Classic content script for https://www.youtube.com/.
 * Manifest V3 cannot load this file as an ES module. Message names and the
 * storage key must match shared/schema.js. This file reports state and hides
 * Shorts shelves. It does not total time and it does not write session storage.
 */
(() => {
  if (globalThis.__MINDFUL_SCROLL__) return;
  globalThis.__MINDFUL_SCROLL__ = true;

  const MSG_TICK = "mindful-tick";
  const MSG_PAUSE = "mindful-pause";
  const STORAGE_KEY = "mindfulScroll";
  const CARD_SELECTOR = [
    "ytd-reel-shelf-renderer",
    "ytd-rich-shelf-renderer",
    "ytd-rich-item-renderer",
    "ytd-grid-video-renderer",
    "ytd-compact-video-renderer",
    "ytd-video-renderer"
  ].join(",");
  const PLAYER_SELECTOR = "ytd-shorts, #movie_player, ytd-player";

  const trackerInstanceId = globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

  let seq = 0;
  let inputThisInterval = false;
  let heartbeat = null;
  let blockShorts = false;
  let observing = false;
  let hideTimer = null;
  let boundVideo = null;
  let videoWaiting = false;

  function runtimeAlive() {
    return Boolean(chrome.runtime?.id);
  }

  function send(type, overrides) {
    if (!runtimeAlive()) return;
    seq += 1;
    const video = readMainVideo();
    const payload = {
      type,
      trackerInstanceId,
      seq,
      sentAt: Date.now(),
      visibility: document.visibilityState === "visible" ? "visible" : "hidden",
      focused: document.hasFocus(),
      pathname: location.pathname,
      search: location.search || "",
      playing: video.playing,
      seeking: video.seeking,
      ad: video.ad,
      inputThisInterval: inputThisInterval === true,
      ...overrides
    };
    if (type === MSG_PAUSE) {
      payload.focused = false;
      payload.inputThisInterval = false;
    }
    inputThisInterval = false;
    try {
      chrome.runtime.sendMessage(payload, () => {
        void chrome.runtime.lastError;
      });
    } catch (_error) {
      // The worker or extension context can disappear during reload.
    }
  }

  function isIgnoredVideo(video) {
    return Boolean(video.closest("ytd-video-preview, ytd-thumbnail"));
  }

  function visibleArea(video) {
    const rect = video.getBoundingClientRect();
    const width = Math.max(0, Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0));
    const height = Math.max(0, Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0));
    return width * height;
  }

  function pickVisibleVideo(videos) {
    let best = null;
    let bestArea = 0;
    for (const video of videos) {
      if (isIgnoredVideo(video)) continue;
      const area = visibleArea(video);
      if (area > bestArea) {
        best = video;
        bestArea = area;
      }
    }
    return best;
  }

  function bindVideo(video) {
    if (!video || video === boundVideo) return;
    boundVideo = video;
    videoWaiting = false;
    const markWaiting = () => {
      videoWaiting = true;
      if (document.visibilityState === "visible") send(MSG_TICK);
    };
    const markPlaying = () => {
      videoWaiting = false;
      if (document.visibilityState === "visible") send(MSG_TICK);
    };
    video.addEventListener("waiting", markWaiting);
    video.addEventListener("playing", markPlaying);
    video.addEventListener("play", markPlaying);
    video.addEventListener("pause", markPlaying);
    video.addEventListener("ended", markPlaying);
    video.addEventListener("seeking", markWaiting);
    video.addEventListener("seeked", markPlaying);
  }

  function readMainVideo() {
    let video = null;
    if (location.pathname.startsWith("/shorts/")) {
      const root = document.querySelector("ytd-shorts");
      video = root ? pickVisibleVideo(root.querySelectorAll("video")) : null;
    } else {
      video = document.querySelector("#movie_player video.html5-main-video")
        || document.querySelector("#movie_player video");
      if (video && isIgnoredVideo(video)) video = null;
    }
    if (!video) return { playing: false, seeking: false, ad: false };
    bindVideo(video);
    const player = document.querySelector("#movie_player");
    const ad = Boolean(player && player.classList.contains("ad-showing") && player.contains(video));
    const playing = !video.paused && !video.ended && !video.seeking && !videoWaiting;
    return { playing, seeking: video.seeking === true, ad };
  }

  function startHeartbeat() {
    if (heartbeat !== null) return;
    heartbeat = window.setInterval(() => {
      if (!runtimeAlive()) {
        stopHeartbeat();
        return;
      }
      if (document.visibilityState !== "visible") return;
      send(MSG_TICK);
    }, 1000);
  }

  function stopHeartbeat() {
    if (heartbeat === null) return;
    window.clearInterval(heartbeat);
    heartbeat = null;
  }

  function onVisibility() {
    if (document.visibilityState === "hidden") {
      stopHeartbeat();
      send(MSG_PAUSE, { visibility: "hidden", focused: false });
      return;
    }
    startHeartbeat();
    send(MSG_TICK);
  }

  function restoreShelves() {
    for (const card of document.querySelectorAll("[data-mindful-hidden='1']")) {
      card.style.display = card.dataset.mindfulDisplay || "";
      delete card.dataset.mindfulHidden;
      delete card.dataset.mindfulDisplay;
    }
  }

  function hideShelves() {
    if (!blockShorts) {
      restoreShelves();
      return;
    }
    for (const link of document.querySelectorAll('a[href*="/shorts/"]')) {
      if (link.closest(PLAYER_SELECTOR)) continue;
      const card = link.closest(CARD_SELECTOR);
      if (!card || card.closest(PLAYER_SELECTOR) || card.dataset.mindfulHidden === "1") continue;
      card.dataset.mindfulHidden = "1";
      card.dataset.mindfulDisplay = card.style.display || "";
      card.style.display = "none";
    }
  }

  const observer = new MutationObserver(() => {
    if (!blockShorts) return;
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(hideShelves, 300);
  });

  function setBlocking(enabled) {
    blockShorts = enabled === true;
    if (blockShorts) {
      hideShelves();
      if (!observing && document.documentElement) {
        observer.observe(document.documentElement, { childList: true, subtree: true });
        observing = true;
      }
      return;
    }
    if (observing) {
      observer.disconnect();
      observing = false;
    }
    window.clearTimeout(hideTimer);
    restoreShelves();
  }

  function readPreference() {
    if (!runtimeAlive()) return;
    chrome.storage.local.get(STORAGE_KEY, (data) => {
      if (chrome.runtime.lastError) return;
      setBlocking(data?.[STORAGE_KEY]?.preferences?.blockShorts === true);
    });
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[STORAGE_KEY]) return;
    setBlocking(changes[STORAGE_KEY].newValue?.preferences?.blockShorts === true);
  });

  window.addEventListener("pointerdown", () => {
    inputThisInterval = true;
  }, true);
  window.addEventListener("keydown", () => {
    inputThisInterval = true;
  }, true);
  window.addEventListener("wheel", () => {
    inputThisInterval = true;
  }, true);
  window.addEventListener("focus", () => {
    if (document.visibilityState !== "visible") return;
    send(MSG_TICK, { focused: true, visibility: "visible" });
  });
  window.addEventListener("blur", () => send(MSG_TICK, { focused: false }));
  window.addEventListener("pagehide", () => {
    stopHeartbeat();
    send(MSG_PAUSE, { visibility: "hidden", focused: false });
  });
  document.addEventListener("visibilitychange", onVisibility);
  document.addEventListener("yt-navigate-finish", () => {
    boundVideo = null;
    videoWaiting = false;
    if (document.visibilityState === "visible") send(MSG_TICK);
  });
  window.addEventListener("popstate", () => {
    if (document.visibilityState === "visible") send(MSG_TICK);
  });

  readPreference();
  if (document.visibilityState === "visible") {
    startHeartbeat();
    send(MSG_TICK);
  } else {
    send(MSG_PAUSE, { visibility: "hidden", focused: false });
  }
})();
