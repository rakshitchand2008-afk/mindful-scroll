# MindfulScroll AI - Research and Engineering Log
**Developer:** Shalini Bhatt

**Project Goal:** Developing an Explainable AI (XAI) ecosystem that protects user cognitive health by identifying attention-manipulation mechanisms in short-form content, generating localized metric scores and intiating real-time behavioral interventions.

  ---

## System Vision and Milestones

### Core Research Objective
To shift digital well-being design from restrictive paradigms(hard blocking) to reflective paradigms (cognitive transparency).System will deconstruct short form media elements as fast editing cuts,sensory rewards and psychological hooks that makes the user prone to doomscrolling.

### Key Target Features
1.**Explainable Deconstruction:** Rather than labeling content, AI explains driving video hook loops(e.g. ., curiosity gaps, extreme visual pacing).

2.**Engagement Design Score:** A mathematical evaluation metric quantifying attention-exploitation tactics.

3.**Reflective intervention:** Smart pop-up prompts that break dopamine loops.

---

## Day-1 (1/08/2026)
Created manifest.json to handle the chrome extension permissions. 
Fixed a bug in content.js where the console printed out\${data.totalWatchTime} as plain text instead of the actual number.  used single quotes instead of backtics(`).After switching to backtics printed corectly at 133 seconds on reload.
## Day-2(2/08/2026)
Editted content.js, shorts at youtube home page are not visible anymore.
## Day-3(5/08/2026)
Fixed the issue where Shorts were still visible in recommendation tab while watching long form content.
## Day-4(17/08/2026)
Stabilized content.js
 Cleaned up duplicate scroll listeners and variables.
 Consolidated beforeunload events into one handler.
 Ensured Shorts-blocking logic wipes out entire video containers, not just links.
Added metric updates (watchTime and scrollDistance) into chrome.storage.local.

Metrics Tracking
 Watch time is now logged per session and accumulated in storage.
 Scroll distance is tracked continuously and saved when leaving the page.
 Each blocked Shorts link adds a “saved time” estimate (currently 60 seconds).

