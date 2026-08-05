//blocking engine- looks for shorts and hides them
function blockShorts() {
    //Grab every single link on webpage
    const links = document.querySelectorAll("a");

    links.forEach(link => {
        //Check if the link contains "/shorts/"
        if (link.href && link.href.includes("/shorts/")) {
            //Find the big box container card that holds that video clip
            const videoBox = link.closest("ytd-rich-item-renderer") || link.closest("ytd-video-renderer") || link.closest("ytd-reel-item-renderer") || link.closest("ytd-grid-video-renderer") || link.closest("ytd-compact-video-renderer") || link.closest("ytd-item-section-renderer");
            if (videoBox) {
                videoBox.style.display = "none"; //Wipe it fro the screen entirely
            }
        } 
    });
}

//Run the blocking engine every 2 seconds to catch new shorts that load dynamically
setInterval(blockShorts, 2000);           

           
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

// run the blocker when page loads
blockShorts();

//Run it continuously as you scroll down the page to catch new shorts that load dynamically
const scrollObserver = new MutationObserver(() => blockShorts());
scrollObserver.observe(document.body, { childList: true, subtree: true });