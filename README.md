# FS Aircraft Radar: GitHub web version

A web app (a PWA) that lists the closest VATSIM or IVAO aircraft (and ATC) to your sim aircraft or to an airport, as a list or on a map. Same data sources, settings and alert rules as the Android and Windows apps. The old iPhone (SwiftUI) app and its `.ipa` releases were removed on 2026-12-15; this web version is what runs on iPhone.

`docs\` is published with GitHub Pages at <https://97espi.github.io/FSAircraftRadar/> (branch `main`, folder `/docs`). Open it in Safari, tap Share > Add to Home Screen.

- Lists, map, SimBrief, IVAO names (with your own API key typed in Settings), TOD and ATC alerts.
- Alerts only work while the page is open with the screen on (a web page cannot run in the background).
- Saved pilot names, and backup and restore (`docs\js\backup.js`): the backup file is the same as in the Android and Windows apps. The IVAO key is never in it.
- There is no built-in IVAO key: the page is public, so a key in it could be read by anyone.
- Version and changes: `docs\js\version.js` (keep `CACHE` in `docs\sw.js` in step). The page updates itself the next time it is opened.
- Tests: `node --test webtests/*.test.mjs` (no network needed).
