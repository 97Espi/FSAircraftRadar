import Foundation

// The alert rules (TOD, ATC) are the same as in the Android and Windows apps: keep them in step.

/// What is needed to work out where your top of descent is.
struct FlightPlan: Equatable {
    var callsign: String
    var destination: String
    var destLat: Double
    var destLon: Double
    var destElevationFt: Int = 0
    /// Planned cruise altitude in feet, or nil when the plan doesn't say.
    var cruiseAltitudeFt: Int? = nil
    /// SimBrief's route from departure to destination; empty when there is none.
    var route: [Coord] = []
    /// Index of SimBrief's TOD point in `route`, or -1.
    var todIndex: Int = -1
}

/// Your own aircraft, as far as the alerts need it.
struct OwnState {
    var latitude: Double
    var longitude: Double
    var altitudeFt: Int
    var groundSpeedKt: Int? = nil
    var onGround: Bool? = nil
}

enum TodCalculator {
    /// The usual descent rule of thumb: 3 NM of track for every 1,000 ft to lose.
    static let nmPer1000Ft = 3.0
    /// SimBrief's route is ignored when you are further than this from it (diversion, wrong plan).
    private static let maxOffRouteNm = 60.0

    /// NM still to fly to the top of descent; negative once past it. Uses SimBrief's route and TOD point when
    /// the plan has them and you are near the route, else the straight distance to the destination less the
    /// descent from `cruiseFt`.
    static func distanceToTodNm(latitude: Double, longitude: Double, plan: FlightPlan, cruiseFt: Int) -> Double {
        if let along = alongRoute(latitude, longitude, plan) { return along }
        let descent = Double(max(0, cruiseFt - plan.destElevationFt)) / 1000.0 * nmPer1000Ft
        return Geo.distanceNm(latitude, longitude, plan.destLat, plan.destLon) - descent
    }

    private static func alongRoute(_ lat: Double, _ lon: Double, _ plan: FlightPlan) -> Double? {
        let route = plan.route
        guard route.indices.contains(plan.todIndex), route.count >= 2 else { return nil }
        func leg(_ i: Int) -> Double { Geo.distanceNm(route[i].lat, route[i].lon, route[i + 1].lat, route[i + 1].lon) }

        // The leg you are on: the one where going through your position adds the least to its length.
        var best = 0
        var bestExtra = Double.greatestFiniteMagnitude
        var bestToNext = 0.0
        for i in 0..<(route.count - 1) {
            let fromStart = Geo.distanceNm(lat, lon, route[i].lat, route[i].lon)
            let toNext = Geo.distanceNm(lat, lon, route[i + 1].lat, route[i + 1].lon)
            let extra = fromStart + toNext - leg(i)
            if extra < bestExtra {
                best = i
                bestExtra = extra
                bestToNext = toNext
            }
        }
        if bestExtra > 1.0 && offsetNm(lat, lon, route[best], route[best + 1]) > maxOffRouteNm { return nil }

        var remaining = bestToNext
        if best + 1 < route.count - 1 {
            for i in (best + 1)..<(route.count - 1) { remaining += leg(i) }
        }
        var afterTod = 0.0
        for i in plan.todIndex..<(route.count - 1) { afterTod += leg(i) }
        return remaining - afterTod
    }

    /// Distance from a point to a leg, measured at 20 places along it.
    private static func offsetNm(_ lat: Double, _ lon: Double, _ a: Coord, _ b: Coord) -> Double {
        let dLon = (b.lon - a.lon + 540.0).truncatingRemainder(dividingBy: 360.0) - 180.0
        var best = Double.greatestFiniteMagnitude
        for step in 0...20 {
            let t = Double(step) / 20.0
            best = min(best, Geo.distanceNm(lat, lon, a.lat + (b.lat - a.lat) * t, a.lon + dLon * t))
        }
        return best
    }
}

/// Where the TOD alert stands after one look at your aircraft.
struct TodReading {
    /// NM to the top of descent (negative = past it), or nil while on the ground.
    let distanceNm: Double?
    /// True exactly once per flight: sound the alert now.
    let alert: Bool
}

/// Decides when to sound the TOD alert: once per flight, when you come within the chosen distance.
final class TodMonitor {
    private var key: String? = nil
    private var previous: Double? = nil
    private var done = false
    private var highestFt = 0
    private let minAirborneKt = 80

    func reset() {
        key = nil
        previous = nil
        done = false
        highestFt = 0
    }

    func update(own: OwnState, plan: FlightPlan, thresholdNm: Int) -> TodReading {
        let flight = "\(plan.callsign)|\(plan.destination)|\(thresholdNm)"
        if flight != key {
            reset()
            key = flight
        }
        let airborne: Bool
        if own.onGround == true {
            airborne = false
        } else if let gs = own.groundSpeedKt {
            airborne = gs >= minAirborneKt
        } else {
            airborne = own.altitudeFt > plan.destElevationFt + 1500
        }
        if !airborne {
            // Back on the ground: ready for the next flight.
            previous = nil
            done = false
            highestFt = 0
            return TodReading(distanceNm: nil, alert: false)
        }
        highestFt = max(highestFt, own.altitudeFt)
        let distance = TodCalculator.distanceToTodNm(
            latitude: own.latitude, longitude: own.longitude, plan: plan, cruiseFt: plan.cruiseAltitudeFt ?? highestFt
        )
        let before = previous
        previous = distance
        let threshold = Double(thresholdNm)
        // Inside the window, or jumped over it between two looks. Already past TOD at the first look: stay quiet.
        let reached = distance <= threshold && (distance > 0 || (before != nil && before! > threshold))
        let alert = reached && !done
        if alert { done = true }
        return TodReading(distanceNm: distance, alert: alert)
    }
}

/// Decides which controllers of one network to announce. A controller is "new" when it comes online inside your
/// range, or you fly into the range of one that was already online. The first look is silent.
final class AtcMonitor {
    private var key: String? = nil
    private var seen: [String: Double] = [:]
    private var lastLook: Double = 0
    private let forgetMs = 5.0 * 60_000
    private let staleMs = 10.0 * 60_000

    func reset() {
        key = nil
        seen.removeAll()
    }

    /// `key` identifies what is being watched (callsign and range); a change starts over silently.
    /// `everyNew` false: announce only when there was no controller in range before.
    func update(key: String, inRange: [String], everyNew: Bool, nowMs: Double) -> [String] {
        let first = key != self.key || nowMs - lastLook > staleMs
        if first {
            seen.removeAll()
            self.key = key
        }
        // Forget only what was missing at looks that really happened, not during a gap without data.
        let previousLook = lastLook
        lastLook = nowMs
        seen = seen.filter { previousLook - $0.value <= forgetMs }
        let noneBefore = seen.isEmpty
        let fresh = inRange.filter { seen[$0] == nil }
        for c in inRange { seen[c] = nowMs }
        return (!first && (everyNew || noneBefore)) ? fresh : []
    }
}

enum Alert {
    case topOfDescent(distanceNm: Double, destination: String)
    case atcOnline(network: Network, controllers: [ControllerRow])
}

struct CheckResult {
    let alerts: [Alert]
    /// One line saying what the alerts see right now.
    let status: String
    /// When to look again.
    let nextSeconds: Int
    /// False when your callsign is on neither network.
    let ownFound: Bool
}

/// One round of alert checking. Downloads only what the switched-on alerts need. The downloads are passed in,
/// so tests run without the web.
final class AlertCoordinator {
    static let fastSeconds = 20
    static let normalSeconds = 60
    static let slowSeconds = 120
    private static let simbriefMs = 15.0 * 60_000

    private let fetchFeed: (Network) async throws -> TrafficSnapshot
    private let findAirport: (String) async throws -> Airport?
    private let fetchSimbriefPlan: (String) async throws -> FlightPlan?
    private let clock: () -> Double

    private let tod = TodMonitor()
    private let atc: [Network: AtcMonitor] = [.vatsim: AtcMonitor(), .ivao: AtcMonitor()]

    private var simbriefPlan: FlightPlan? = nil
    private var simbriefId = ""
    private var simbriefCallsign = ""
    private var simbriefAt = 0.0

    init(
        fetchFeed: @escaping (Network) async throws -> TrafficSnapshot,
        findAirport: @escaping (String) async throws -> Airport?,
        fetchSimbriefPlan: @escaping (String) async throws -> FlightPlan?,
        clock: @escaping () -> Double = { Date().timeIntervalSince1970 * 1000 }
    ) {
        self.fetchFeed = fetchFeed
        self.findAirport = findAirport
        self.fetchSimbriefPlan = fetchSimbriefPlan
        self.clock = clock
    }

    func resetAll() {
        tod.reset()
        atc.values.forEach { $0.reset() }
    }

    func check(_ settings: AppSettings) async -> CheckResult {
        let callsign = settings.callsign
        let watched = Network.allCases.filter { settings.atcAlert($0) }
        for n in Network.allCases where !watched.contains(n) { atc[n]?.reset() }
        if !settings.alertTod { tod.reset() }

        var feeds: [Network: TrafficSnapshot] = [:]
        var failed: [Network] = []
        func load(_ network: Network) async {
            if feeds[network] != nil || failed.contains(network) { return }
            do { feeds[network] = try await fetchFeed(network) } catch { failed.append(network) }
        }
        for n in watched { await load(n) }

        func find(_ network: Network) -> Aircraft? {
            feeds[network]?.aircraft.first { $0.callsign.caseInsensitiveCompare(callsign) == .orderedSame }
        }
        // Your aircraft: the network selected on the main page first.
        let order = [settings.network] + Network.allCases.filter { $0 != settings.network }
        var own: Aircraft? = nil
        for n in order {
            own = find(n)
            if own != nil { break }
        }
        if own == nil {
            for n in order where feeds[n] == nil {
                await load(n)
                own = find(n)
                if own != nil { break }
            }
        }

        let failedText = failed.isEmpty ? "" : " (no data from \(failed.map { $0.label }.joined(separator: ", ")))"
        guard let me = own else {
            let status = feeds.isEmpty
                ? "Alerts: could not load the network data"
                : "Alerts: waiting for \(callsign) to be online\(failedText)"
            return CheckResult(
                alerts: [], status: status,
                nextSeconds: feeds.isEmpty ? Self.normalSeconds : Self.slowSeconds, ownFound: false
            )
        }

        var alerts: [Alert] = []
        var notes: [String] = []
        var next = watched.isEmpty ? Self.slowSeconds : Self.normalSeconds

        if settings.alertTod {
            if let plan = await planFor(settings, own: me) {
                let state = OwnState(
                    latitude: me.latitude, longitude: me.longitude, altitudeFt: me.altitudeFt,
                    groundSpeedKt: me.groundSpeedKt, onGround: me.onGround
                )
                let reading = tod.update(own: state, plan: plan, thresholdNm: settings.todDistanceNm)
                if let distance = reading.distanceNm {
                    notes.append(distance > 0 ? "TOD in \(Int(distance.rounded())) NM" : "past TOD")
                    if reading.alert { alerts.append(.topOfDescent(distanceNm: distance, destination: plan.destination)) }
                    if distance > Double(settings.todDistanceNm) {
                        // Look more often as the alert distance gets close.
                        let speed = Double(max(me.groundSpeedKt ?? 450, 100))
                        let seconds = Int((distance - Double(settings.todDistanceNm)) / speed * 3600)
                        next = min(max(seconds, Self.fastSeconds), next)
                    }
                } else {
                    notes.append("TOD: waiting for take-off")
                }
            } else {
                tod.reset()
                notes.append("TOD: no destination known")
            }
        }

        for network in watched {
            guard let feed = feeds[network], feed.controllersAvailable else { continue }
            let inRange = Sorting.controllersInRange(
                feed.controllers, lat: me.latitude, lon: me.longitude, rangeNm: settings.maxRangeNm
            )
            let announce = atc[network]!.update(
                key: "\(callsign)|\(settings.maxRangeNm)",
                inRange: inRange.map { $0.controller.callsign },
                everyNew: settings.alertEveryAtc,
                nowMs: clock()
            )
            if !announce.isEmpty {
                alerts.append(.atcOnline(
                    network: network, controllers: inRange.filter { announce.contains($0.controller.callsign) }
                ))
            }
            notes.append("\(network.label) ATC: \(inRange.count)")
        }

        let status = "Alerts: " + (notes.isEmpty ? "on" : notes.joined(separator: " • ")) + failedText
        return CheckResult(alerts: alerts, status: status, nextSeconds: next, ownFound: true)
    }

    /// SimBrief's plan when it is for this callsign (and for the destination you filed on the network),
    /// otherwise the destination and altitude of your network flight plan.
    private func planFor(_ settings: AppSettings, own: Aircraft) async -> FlightPlan? {
        let filed = own.arrival.trimmingCharacters(in: .whitespaces).uppercased()
        if let briefed = await simbriefFor(settings),
           briefed.callsign.caseInsensitiveCompare(settings.callsign) == .orderedSame,
           filed.isEmpty || filed == briefed.destination {
            return briefed
        }
        guard filed.count == 4, let airport = (try? await findAirport(filed)) ?? nil else { return nil }
        return FlightPlan(
            callsign: settings.callsign, destination: filed, destLat: airport.latitude, destLon: airport.longitude,
            destElevationFt: airport.elevationFt, cruiseAltitudeFt: own.plannedAltitudeFt
        )
    }

    private func simbriefFor(_ settings: AppSettings) async -> FlightPlan? {
        let id = settings.simbriefId.trimmingCharacters(in: .whitespaces)
        if id.isEmpty { return nil }
        let now = clock()
        if id != simbriefId || settings.callsign != simbriefCallsign || now - simbriefAt > Self.simbriefMs {
            if id != simbriefId || settings.callsign != simbriefCallsign { simbriefPlan = nil }
            simbriefId = id
            simbriefCallsign = settings.callsign
            simbriefAt = now
            // On a failure keep the plan we had; try again later.
            if let plan = try? await fetchSimbriefPlan(id) { simbriefPlan = plan }
        }
        return simbriefPlan
    }
}
