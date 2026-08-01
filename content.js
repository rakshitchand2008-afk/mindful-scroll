//print the total accumulated watch time directly to the console when youtube loads
chrome.storage.local.get({ totalWatchTime: 0}, (data) => {
    console.log(`[Mindful Scroll] Total Saved Time: ${data.totalWatchTime} seconds.`);
});

let pageStartTime = Date.now();

console.log("[Mindful Scroll] Timer active.");

window.addEventListener("beforeunload", () => {
    const totalTimeSpentSeconds = Math.round((Date.now() - pageStartTime) / 1000);
    
    chrome.storage.local.get({ totalWatchTime: 0 }, (data) => {
        const updatedTime = data.totalWatchTime + totalTimeSpentSeconds;
        chrome.storage.local.set({ totalWatchTime: updatedTime});
    });
});

