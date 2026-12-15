import Foundation
import SwiftUI

struct AppError: LocalizedError {
    let text: String
    init(_ text: String) { self.text = text }
    var errorDescription: String? { text }
}

enum Network: String, CaseIterable, Identifiable, Codable {
    case vatsim = "VATSIM"
    case ivao = "IVAO"
    var id: String { rawValue }
    var label: String { rawValue }
}

enum SortOption: String, CaseIterable, Identifiable, Codable {
    case distance = "Distance"
    case callsign = "Callsign"
    case aircraftType = "Aircraft type"
    case name = "Name"
    case altitude = "Altitude"
    case route = "Route"
    var id: String { rawValue }
    var label: String { rawValue }
}

enum ThemeMode: String, CaseIterable, Identifiable, Codable {
    case system = "Follow phone's theme"
    case light = "Light"
    case dark = "Dark"
    var id: String { rawValue }
    var label: String { rawValue }
    var colorScheme: ColorScheme? {
        switch self {
        case .system: return nil
        case .light: return .light
        case .dark: return .dark
        }
    }
}

enum ReferenceMode: String, CaseIterable, Identifiable, Codable {
    case callsign = "Callsign"
    case airport = "Closest Airport"
    var id: String { rawValue }
    var label: String { rawValue }
}

enum ViewMode: String, CaseIterable, Identifiable, Codable {
    case list = "List"
    case map = "Map"
    var id: String { rawValue }
    var label: String { rawValue }
}

enum ReferenceSource { case ownAircraft, airport, none }

struct Coord: Equatable, Hashable, Codable {
    var lat: Double
    var lon: Double
}

struct Airport {
    let icao: String
    let name: String
    let latitude: Double
    let longitude: Double
    var elevationFt: Int = 0
}

/// Reads a filed altitude ("35000", "FL350", "F350", "A050", "S1130" in tens of metres) as feet.
func parseFiledAltitudeFt(_ text: String) -> Int? {
    let t = text.trimmingCharacters(in: .whitespaces).uppercased()
    func number(_ skip: Int) -> Int? { Int(String(t.dropFirst(skip))) }
    var feet: Int?
    if t.hasPrefix("FL") {
        feet = number(2).map { $0 * 100 }
    } else if t.hasPrefix("F") || t.hasPrefix("A") {
        feet = number(1).map { $0 * 100 }
    } else if t.hasPrefix("S") || t.hasPrefix("M") {
        feet = number(1).map { Int(Double($0 * 10) * 3.28084) }
    } else if let n = Int(t) {
        feet = (1...600).contains(n) ? n * 100 : n
    }
    guard let f = feet, (500...60000).contains(f) else { return nil }
    return f
}

/// How far before your top of descent the TOD alert can sound, in NM.
let todDistancesNm = [10, 20, 30, 50, 75, 100]
let defaultTodDistanceNm = 30
let minToneHz = 100
let maxToneHz = 8000
let defaultTodHz = 880
let defaultAtcHz = 660
/// `AlertSoundSetting.times` value: the sound repeats until you stop it.
let untilStopped = 0
let soundTimesChoices = [1, 2, 3, 5, 10, untilStopped]

func soundTimesLabel(_ times: Int) -> String {
    switch times {
    case untilStopped: return "Until I stop it"
    case 1: return "1 time"
    default: return "\(times) times"
    }
}

enum AlertKind { case topOfDescent, atc }

enum SoundKind: String, CaseIterable, Identifiable, Codable {
    case builtIn = "Built-in"
    case tone = "Tone (Hz)"
    var id: String { rawValue }
    var label: String { rawValue }
}

/// What one alert sounds like, and how often it plays.
struct AlertSoundSetting: Codable, Equatable {
    var kind: SoundKind = .builtIn
    var toneHz: Int = defaultTodHz
    var times: Int = 1

    /// The pitch actually played: the chosen tone, or this alert's built-in pitch.
    func hz(for alert: AlertKind) -> Int {
        if kind == .tone { return min(max(toneHz, minToneHz), maxToneHz) }
        return alert == .topOfDescent ? defaultTodHz : defaultAtcHz
    }
}

/// One pilot/aircraft as reported by a network feed.
struct Aircraft: Identifiable {
    let callsign: String
    let aircraftType: String
    /// Real pilot name if the feed provides one.
    let name: String?
    /// VATSIM CID or IVAO VID.
    let userId: Int
    /// Fallback label when no name is known, e.g. "CID 123456".
    let idLabel: String
    let latitude: Double
    let longitude: Double
    let altitudeFt: Int
    let departure: String
    let arrival: String
    /// IVAO tracker session id (used to look up the pilot's name); 0 when not applicable.
    var sessionId: Int = 0
    var headingDeg: Int = 0
    var groundSpeedKt: Int? = nil
    /// Only IVAO says; nil otherwise.
    var onGround: Bool? = nil
    /// Cruise altitude filed in the flight plan, in feet.
    var plannedAltitudeFt: Int? = nil

    var id: String { "\(callsign)-\(userId)" }

    var route: String {
        if departure.isEmpty && arrival.isEmpty { return "—" }
        return "\(departure.isEmpty ? "????" : departure) – \(arrival.isEmpty ? "????" : arrival)"
    }
}

struct AircraftRow: Identifiable {
    let aircraft: Aircraft
    let distanceNm: Double?
    let displayName: String
    let nameKnown: Bool
    var id: String { aircraft.id }
}

/// An air traffic controller that is online. `points` are the radio sites / position (at least one).
struct Controller: Identifiable {
    let callsign: String
    /// DEL, GND, TWR, APP, CTR, FSS (IVAO may use others).
    let position: String
    /// MHz, or nil when the feed has no real frequency.
    let frequency: Double?
    let userId: Int
    let points: [Coord]
    var name: String? = nil
    var sessionId: Int = 0

    var id: String { "\(callsign)-\(userId)" }

    /// Centre of the points (longitudes are averaged relative to the first so the date line is safe).
    var centre: Coord {
        let baseLon = points[0].lon
        var sum = 0.0
        for p in points {
            sum += ((p.lon - baseLon + 540.0).truncatingRemainder(dividingBy: 360.0)) - 180.0
        }
        let lon = baseLon + sum / Double(points.count)
        let lat = points.map { $0.lat }.reduce(0, +) / Double(points.count)
        return Coord(lat: lat, lon: (lon + 540.0).truncatingRemainder(dividingBy: 360.0) - 180.0)
    }

    var positionLabel: String {
        switch position {
        case "DEL": return "Delivery"
        case "GND": return "Ground"
        case "TWR": return "Tower"
        case "APP": return "Approach"
        case "DEP": return "Departure"
        case "CTR": return "Centre"
        case "FSS": return "Flight Service"
        default: return position
        }
    }
}

struct ControllerRow: Identifiable {
    let controller: Controller
    let distanceNm: Double?
    var displayName: String?
    var id: String { controller.id }
}

struct TrafficSnapshot {
    let aircraft: [Aircraft]
    let controllers: [Controller]
    /// False when the controllers couldn't be loaded, so an empty list doesn't mean nobody is online.
    var controllersAvailable: Bool = true
}

let maxAircraftLimit = 100
let defaultAircraftCount = 30
let rangeMinNm = 5
let rangeMaxNm = 300
let defaultRangeNm = 50
let rangeStepNm = 5
let minRefreshSec = 15
let maxRefreshSec = 600
let defaultRefreshSec = 180
let refreshStepSec = 15

struct AppSettings: Codable, Equatable {
    var callsign: String = ""
    var themeMode: ThemeMode = .system
    var viewMode: ViewMode = .list
    var referenceMode: ReferenceMode = .callsign
    /// 4-letter ICAO code used in Closest Airport mode.
    var airportIcao: String = ""
    var maxAircraft: Int = defaultAircraftCount
    var maxRangeNm: Int = defaultRangeNm
    var simbriefId: String = ""
    var autoRefresh: Bool = true
    var autoRefreshSec: Int = defaultRefreshSec
    /// The user's own choice for auto-fetching the callsign from SimBrief; nil = never chosen.
    var autoSimbrief: Bool? = nil
    var network: Network = .vatsim
    var defaultSort: SortOption = .distance
    var ivaoApiKey: String = ""
    var lastSeenVersion: String? = nil
    /// Sound an alert `todDistanceNm` before your top of descent.
    var alertTod: Bool = true
    var todDistanceNm: Int = defaultTodDistanceNm
    var alertAtcVatsim: Bool = true
    var alertAtcIvao: Bool = true
    /// false: only when there was no controller in range before. true: for every new controller.
    var alertEveryAtc: Bool = false
    var todSound = AlertSoundSetting(kind: .builtIn, toneHz: defaultTodHz, times: 1)
    var atcSound = AlertSoundSetting(kind: .builtIn, toneHz: defaultAtcHz, times: 1)

    init() {}

    /// The key typed in Settings, else the one built into the app (empty in a build without one).
    var effectiveIvaoKey: String {
        let typed = ivaoApiKey.trimmingCharacters(in: .whitespaces)
        return typed.isEmpty ? BuiltInKeys.ivaoApiKey : typed
    }

    func atcAlert(_ network: Network) -> Bool { network == .vatsim ? alertAtcVatsim : alertAtcIvao }

    /// The alerts need your callsign and at least one switch on.
    var alertsWanted: Bool { !callsign.isEmpty && (alertTod || alertAtcVatsim || alertAtcIvao) }

    // Tolerant decoding: settings saved by an older version still load when new fields are added.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let d = AppSettings()
        callsign = try c.decodeIfPresent(String.self, forKey: .callsign) ?? d.callsign
        themeMode = try c.decodeIfPresent(ThemeMode.self, forKey: .themeMode) ?? d.themeMode
        viewMode = try c.decodeIfPresent(ViewMode.self, forKey: .viewMode) ?? d.viewMode
        referenceMode = try c.decodeIfPresent(ReferenceMode.self, forKey: .referenceMode) ?? d.referenceMode
        airportIcao = try c.decodeIfPresent(String.self, forKey: .airportIcao) ?? d.airportIcao
        maxAircraft = try c.decodeIfPresent(Int.self, forKey: .maxAircraft) ?? d.maxAircraft
        maxRangeNm = try c.decodeIfPresent(Int.self, forKey: .maxRangeNm) ?? d.maxRangeNm
        simbriefId = try c.decodeIfPresent(String.self, forKey: .simbriefId) ?? d.simbriefId
        autoRefresh = try c.decodeIfPresent(Bool.self, forKey: .autoRefresh) ?? d.autoRefresh
        autoRefreshSec = try c.decodeIfPresent(Int.self, forKey: .autoRefreshSec) ?? d.autoRefreshSec
        autoSimbrief = try c.decodeIfPresent(Bool.self, forKey: .autoSimbrief)
        network = try c.decodeIfPresent(Network.self, forKey: .network) ?? d.network
        defaultSort = try c.decodeIfPresent(SortOption.self, forKey: .defaultSort) ?? d.defaultSort
        ivaoApiKey = try c.decodeIfPresent(String.self, forKey: .ivaoApiKey) ?? d.ivaoApiKey
        lastSeenVersion = try c.decodeIfPresent(String.self, forKey: .lastSeenVersion)
        alertTod = try c.decodeIfPresent(Bool.self, forKey: .alertTod) ?? d.alertTod
        todDistanceNm = try c.decodeIfPresent(Int.self, forKey: .todDistanceNm) ?? d.todDistanceNm
        alertAtcVatsim = try c.decodeIfPresent(Bool.self, forKey: .alertAtcVatsim) ?? d.alertAtcVatsim
        alertAtcIvao = try c.decodeIfPresent(Bool.self, forKey: .alertAtcIvao) ?? d.alertAtcIvao
        alertEveryAtc = try c.decodeIfPresent(Bool.self, forKey: .alertEveryAtc) ?? d.alertEveryAtc
        todSound = try c.decodeIfPresent(AlertSoundSetting.self, forKey: .todSound) ?? d.todSound
        atcSound = try c.decodeIfPresent(AlertSoundSetting.self, forKey: .atcSound) ?? d.atcSound
    }

    /// On until the user decides: exactly when a SimBrief username / Pilot ID is filled in.
    var autoFetchSimbrief: Bool { autoSimbrief ?? !simbriefId.isEmpty }
}

/// Airport ICAO codes are up to 4 upper-case letters/digits.
func normalizeIcao(_ input: String) -> String {
    String(input.uppercased().filter { $0.isLetter || $0.isNumber }.prefix(4))
}

/// Callsigns are upper case with no spaces.
func normalizeCallsign(_ input: String) -> String {
    input.uppercased().filter { !$0.isWhitespace }
}

func formatInterval(_ seconds: Int) -> String {
    let m = seconds / 60
    let s = seconds % 60
    if m == 0 { return "\(s) s" }
    if s == 0 { return "\(m) min" }
    return "\(m) min \(s) s"
}
