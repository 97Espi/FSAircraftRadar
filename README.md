# FS Aircraft Radar: GitHub web version

A web app (a PWA) that lists the closest VATSIM or IVAO aircraft (and ATC) to your sim aircraft or to an airport, as a list or on a map. Same data sources, settings and alert rules as the Android and Windows apps. The old iPhone (SwiftUI) app and its `.ipa` releases were removed on 2026-12-15; this web version is what runs on iPhone.

`docs\` is published with GitHub Pages at <https://97espi.github.io/FSAircraftRadar/> (branch `main`, folder `/docs`). Open it in Safari, tap Share > Add to Home Screen.

- Lists, map, SimBrief, IVAO names (with your own IVAO log-in, optional), TOD and ATC alerts.
- Alerts only work while the page is open with the screen on (a web page cannot run in the background).
- Saved pilot names, and backup and restore (`docs\js\backup.js`): the backup file is the same as in the Android and Windows apps. The IVAO log-in is never in it.
- IVAO log-in (`docs\js\login.js`): PKCE without a secret; the client ID in it is public. IVAO sends the browser back to the Pages address above, which is registered there. The log-in is kept in this browser's storage for the page, which any other page under `97espi.github.io` could read too: publish only trusted pages there. There is no API key: the page is public.
- To try the log-in on a PC, serve `docs` at `http://localhost:47813` and send `/auth/callback?...` on to `/?...`.
- Version and changes: `docs\js\version.js` (keep `CACHE` in `docs\sw.js` in step). The page updates itself the next time it is opened.
- Tests: `node --test webtests/*.test.mjs` (no network needed).
