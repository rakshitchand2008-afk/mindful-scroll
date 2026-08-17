 // Print accumulated watch time when YouTube loads
chrome.storage.local.get({ totalWatchTime: 0 }, (data) => {
  console.log(`[Mindful Scroll] Total Saved Time: ${data.totalWatchTime} seconds.`);
});

let pageStartTime = Date.now();
console.log("[Mindful Scroll] Timer active.");

// Track scroll distance
let scrollDistance = 0;
let lastScrollTop = 0;

window.addEventListener("scroll", () => {
  const currentScrollTop = window.scrollY;
  const delta = Math.abs(currentScrollTop - lastScrollTop);
  if (delta > 0) {
    updateMetrics(0, delta);
    scrollDistance += delta;
    lastScrollTop = currentScrollTop;
  }
});

// Save metrics when leaving the page
window.addEventListener("beforeunload", () => {
  const totalTimeSpentSeconds = Math.round((Date.now() - pageStartTime) / 1000);

  chrome.storage.local.get({ totalWatchTime: 0, totalScroll: 0 }, (data) => {
    chrome.storage.local.set({
      totalWatchTime: data.totalWatchTime + totalTimeSpentSeconds,
      totalScroll: data.totalScroll + scrollDistance
    });
  });
});

// Update metrics helper
function updateMetrics(watchTimeDelta, scrollDelta) {
  chrome.storage.local.get({ totalWatchTime: 0, totalScroll: 0 }, (data) => {
    chrome.storage.local.set({
      totalWatchTime: data.totalWatchTime + watchTimeDelta,
      totalScroll: data.totalScroll + scrollDelta
    });
  });
}

// Shorts blocker
function blockShorts() {
  const links = document.querySelectorAll("a");
  links.forEach(link => {
    if (link.href && link.href.includes("/shorts/")) {
      const videoBox = link.closest("ytd-rich-item-renderer") ||
                       link.closest("ytd-video-renderer") ||
                       link.closest("ytd-reel-item-renderer") ||
                       link.closest("ytd-grid-video-renderer") ||
                       link.closest("ytd-compact-video-renderer") ||
                       link.closest("ytd-item-section-renderer") ||
                       link.closest("ytd-search") ||
                       link.closest("ytd-video-preview");
      if (videoBox) {
        videoBox.style.display = "none";
        updateMetrics(60, 0); // assume each blocked short saves ~60 seconds
      }
    }
  });
}

// Run blocker on load and continuously
blockShorts();
const scrollObserver = new MutationObserver(() => blockShorts());
scrollObserver.observe(document.body, { childList: true, subtree: true });