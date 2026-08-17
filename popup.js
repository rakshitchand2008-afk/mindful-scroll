// popup.js
document.addEventListener("DOMContentLoaded", () => {
  chrome.storage.local.get(
    { totalWatchTime: 0, totalScroll: 0 },
    (data) => {
      document.getElementById("watchTime").textContent =
        `${Math.round(data.totalWatchTime / 60)} minutes saved`;
      document.getElementById("scrollDistance").textContent =
        `${data.totalScroll} px scrolled`;
    }
  );
});

