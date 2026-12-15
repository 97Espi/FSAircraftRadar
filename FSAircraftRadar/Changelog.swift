import Foundation

struct ChangelogEntry: Identifiable {
    let version: String
    let date: String
    let changes: [String]
    var id: String { version }
}

/// Version history shown in the app. Newest first. Keep in step with version.txt.
enum Changelog {
    static let entries: [ChangelogEntry] = [
        ChangelogEntry(
            version: "1.1.1", date: "2026-12-15",
            changes: [
                "Update check and \"Update now\": the app looks in the download folder at start and whenever Settings is opened. \"Update now\" downloads the new version, checks that it is signed by the developer, then opens the share sheet so you can install it with AltStore (iOS does not let an app install itself).",
                "The IVAO API key is built in, so pilot and controller names work without typing a key. A key typed in Settings is used instead.",
            ]
        ),
        ChangelogEntry(
            version: "1.1.0", date: "2026-12-15",
            changes: [
                "Rebuilt on the current Android app (v1.7.0): the same alerts, sounds and own-route map.",
                "Alerts for your callsign: top of descent (10 to 100 NM before it) and a different sound when a VATSIM or IVAO controller comes into range, with switches on the main page and in Settings. On iPhone they only work while the app is open on screen.",
                "Alert sounds: the built-in tone or a pitch (hertz) you choose, played 1, 2, 3, 5 or 10 times or until you stop it, set separately for TOD and ATC.",
                "The map always shows the route of your own aircraft in red: solid from your departure airport, dashed on to your arrival.",
                "Not on iPhone yet: your own sound file, aircraft-type shapes on the map, \"All routes\" and background alerts.",
            ]
        ),
        ChangelogEntry(
            version: "1.0.0", date: "2026-11-18",
            changes: [
                "First iPhone release. It follows the Android app (v1.4.0): the nearest VATSIM or IVAO aircraft to your callsign or to an airport, as a list or on a map.",
                "Callsign can be typed or fetched from SimBrief (auto-fetch is a setting), with auto refresh every 3 minutes (15 s to 10 min) while the app is on screen.",
                "Active ATC (with controller names), a Listen helper, the networks' web maps, and an optional IVAO API key for names.",
                "The map uses Apple Maps. Tapping an aircraft shows its route (this downloads the airport list once, about 12 MB). The \"All routes\" view is not in the iPhone app yet.",
            ]
        ),
    ]

    private static func key(_ version: String) -> Int {
        let p = version.split(separator: ".").map { Int($0) ?? 0 }
        func at(_ i: Int) -> Int { i < p.count ? p[i] : 0 }
        return at(0) * 1_000_000 + at(1) * 1_000 + at(2)
    }

    /// Entries to show on start: everything newer than `lastSeen` up to `current`. On a fresh install
    /// only the latest entry is shown.
    static func newerThan(_ lastSeen: String?, current: String) -> [ChangelogEntry] {
        let upToCurrent = entries.filter { key($0.version) <= key(current) }
        guard let lastSeen = lastSeen else { return Array(upToCurrent.prefix(1)) }
        return upToCurrent.filter { key($0.version) > key(lastSeen) }
    }
}
