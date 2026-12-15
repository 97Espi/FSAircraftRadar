# FS Aircraft Radar for iPhone

SwiftUI (iOS 17+) version of the Android app: lists the closest VATSIM or IVAO aircraft (and ATC) to your sim aircraft or to an airport, as a list or on a map (Apple Maps). Same data sources and settings as the Android app (v1.7.0), including the TOD and ATC alerts, alert sounds and the own-route line on the map.

## Build
There is no Mac here, so the app is built in the cloud: `.github/workflows/build-ios.yml` runs on a GitHub macOS runner (XcodeGen builds the Xcode project from `project.yml`, `xcodebuild` makes an **unsigned** `.ipa`, then the unit tests run on a simulator). The `.ipa` is attached to a GitHub release. The version lives in `version.txt` (and the first entry of `Changelog.swift`).

## Install on an iPhone
The `.ipa` is unsigned. Sign and install it with [Sideloadly](https://sideloadly.io) or AltStore using your Apple ID (a free Apple ID works, but the app must be re-signed every 7 days).

## Limits on iPhone
- Alerts only work while the app is open (iOS does not let it keep checking with the screen off).
- No own sound file, no aircraft-type shapes, no "All routes".

## Update check and Update now (since 1.1.1)
The app reads the shared Google Drive folder at start and whenever Settings is opened (no setting turns it off). "Update now" downloads `FSAircraftRadar-vX.Y.Z.ipa` and its `.sig`, installs nothing unless the signature checks out against the public key in `UpdateSignature.swift`, then opens the share sheet: iOS does not let an app install itself, so you choose AltStore (or Files, for Sideloadly).

## IVAO key
The key is a repository secret (`IVAO_API_KEY`), written into `BuiltInKeys.swift` only on the build machine; it is never in the source. Because the `.ipa` contains it, the build does not publish it on the public releases page (it is a workflow artifact kept for one day).

## Web version (no signing, no Sideloadly)

`docs\` is a web app (a PWA) that does the same job in Safari. It is published with GitHub Pages at
<https://jasielespinosa.github.io/FSAircraftRadar-iOS/>. Open it in Safari, tap Share > Add to Home Screen.

- Lists, map, SimBrief, IVAO names (with your own API key typed in Settings), TOD and ATC alerts.
- Alerts only work while the page is open with the screen on (a web page cannot run in the background).
- There is no built-in IVAO key: the page is public, so a key in it could be read by anyone.
- Version and changes: `docs\js\version.js`. The page updates itself the next time it is opened.
- Tests: `node --test webtests/*.test.mjs` (no network needed).
