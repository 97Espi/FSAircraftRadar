import XCTest
@testable import FSAircraftRadar

final class GeoTests: XCTestCase {
    func testDistanceLondonToParis() {
        // EGLL to LFPG is about 190 NM.
        let d = Geo.distanceNm(51.4706, -0.4619, 49.0097, 2.5479)
        XCTAssertEqual(d, 189, accuracy: 4)
    }

    func testGreatCircleEnds() {
        let pts = Geo.greatCircle(10, 10, 20, 30, steps: 10)
        XCTAssertEqual(pts.count, 11)
        XCTAssertEqual(pts.first!.lat, 10, accuracy: 1e-6)
        XCTAssertEqual(pts.last!.lon, 30, accuracy: 1e-6)
    }

    func testNormalizers() {
        XCTAssertEqual(normalizeCallsign(" ba 123 "), "BA123")
        XCTAssertEqual(normalizeIcao("egll12"), "EGLL")
    }
}

final class AltitudeTests: XCTestCase {
    func testFiledAltitudes() {
        XCTAssertEqual(parseFiledAltitudeFt("35000"), 35000)
        XCTAssertEqual(parseFiledAltitudeFt("FL350"), 35000)
        XCTAssertEqual(parseFiledAltitudeFt("F350"), 35000)
        XCTAssertEqual(parseFiledAltitudeFt("A050"), 5000)
        XCTAssertEqual(parseFiledAltitudeFt("350"), 35000)
        XCTAssertNil(parseFiledAltitudeFt(""))
        XCTAssertNil(parseFiledAltitudeFt("FL999"))
    }
}

private func ac(_ callsign: String, lat: Double = 0, lon: Double = 0, alt: Int = 0, type: String = "",
                dep: String = "", arr: String = "") -> Aircraft {
    Aircraft(
        callsign: callsign, aircraftType: type, name: nil, userId: 1, idLabel: "CID 1",
        latitude: lat, longitude: lon, altitudeFt: alt, departure: dep, arrival: arr
    )
}

private func row(_ a: Aircraft, _ d: Double?) -> AircraftRow {
    AircraftRow(aircraft: a, distanceNm: d, displayName: a.idLabel, nameKnown: false)
}

final class SortingTests: XCTestCase {
    func testNearestThenSort() {
        let rows = [row(ac("CCC", alt: 100), 30), row(ac("AAA", alt: 300), 10), row(ac("BBB", alt: 200), 20)]
        let out = Sorting.nearestThenSort(rows, limit: 2, option: .altitude)
        XCTAssertEqual(out.map { $0.aircraft.callsign }, ["AAA", "BBB"])
    }

    func testWithinRangeKeepsRowsWithoutDistance() {
        let rows = [row(ac("A"), 10), row(ac("B"), 80), row(ac("C"), nil)]
        XCTAssertEqual(Sorting.withinRange(rows, 50).map { $0.aircraft.callsign }, ["A", "C"])
    }

    func testControllersInRangeUsesNearestSite() {
        let near = Controller(
            callsign: "EGLL_TWR", position: "TWR", frequency: 118.7, userId: 1,
            points: [Coord(lat: 0, lon: 0), Coord(lat: 10, lon: 10)]
        )
        let far = Controller(callsign: "X_CTR", position: "CTR", frequency: nil, userId: 2, points: [Coord(lat: 10, lon: 10)])
        let out = Sorting.controllersInRange([far, near], lat: 0, lon: 0.1, rangeNm: 50)
        XCTAssertEqual(out.map { $0.controller.callsign }, ["EGLL_TWR"])
    }
}

final class FeedParsingTests: XCTestCase {
    func testVatsimPilotsAndControllers() throws {
        let json = """
        {"pilots":[{"cid":123,"name":"Jane Pilot","callsign":"BAW1","latitude":51.5,"longitude":-0.1,
          "altitude":12000,"groundspeed":250,"heading":90,
          "flight_plan":{"aircraft_short":"B744","departure":"EGLL","arrival":"KJFK","altitude":"FL350"}},
          {"cid":456,"name":"456","callsign":"NOPLAN","latitude":1,"longitude":1,"altitude":0,"groundspeed":0,"heading":0}],
         "controllers":[{"cid":9,"name":"Bob","callsign":"EGLL_TWR","frequency":"118.700","facility":4},
                        {"cid":10,"name":"Obs","callsign":"X_OBS","frequency":"199.998","facility":0}]}
        """
        let root = try JSONSerialization.jsonObject(with: Data(json.utf8)) as! JSON
        let pilots = VatsimFeed.parse(root)
        XCTAssertEqual(pilots.count, 2)
        XCTAssertEqual(pilots[0].aircraftType, "B744")
        XCTAssertEqual(pilots[0].plannedAltitudeFt, 35000)
        XCTAssertEqual(pilots[0].groundSpeedKt, 250)
        XCTAssertNil(pilots[1].name) // digits-only name
        let positions = ["EGLL_TWR": [Coord(lat: 51.47, lon: -0.46)]]
        let atc = VatsimFeed.parseControllers(root, positions: positions)
        XCTAssertEqual(atc.count, 1)
        XCTAssertEqual(atc[0].position, "TWR")
        XCTAssertEqual(atc[0].frequency ?? 0, 118.7, accuracy: 0.001)
    }

    func testIvaoPilotsAndControllers() throws {
        let json = """
        {"clients":{"pilots":[{"id":77,"userId":292006,"callsign":"IVA1",
           "lastTrack":{"latitude":14.5,"longitude":121.0,"altitude":5000,"heading":180,"groundSpeed":160,"onGround":false},
           "flightPlan":{"aircraftId":"A320","departureId":"RPLL","arrivalId":"RPVM","level":"F340"}}],
         "atcs":[{"id":5,"userId":11,"callsign":"RPLL_TWR","lastTrack":{"latitude":14.5,"longitude":121.0},
           "atcSession":{"position":"TWR","frequency":118.1}}]}}
        """
        let root = try JSONSerialization.jsonObject(with: Data(json.utf8)) as! JSON
        let clients = root.obj("clients")!
        let p = IvaoFeed.parsePilots(clients)
        XCTAssertEqual(p.count, 1)
        XCTAssertEqual(p[0].onGround, false)
        XCTAssertEqual(p[0].plannedAltitudeFt, 34000)
        let c = IvaoFeed.parseControllers(clients)
        XCTAssertEqual(c.first?.sessionId, 5)
    }

    func testIvaoNameCombining() {
        XCTAssertEqual(IvaoFeed.combineNames("Jane Doe", "jane"), "Jane Doe")
        XCTAssertEqual(IvaoFeed.combineNames("Jane Doe", "JD"), "Jane Doe · JD")
        XCTAssertEqual(IvaoFeed.combineNames(nil, "JD"), "JD")
    }

    func testSimbriefCallsignAndPlan() throws {
        let json = """
        {"fetch":{"status":"Success"},"atc":{"callsign":"ba123"},
         "general":{"initial_altitude":"35000"},
         "origin":{"pos_lat":"51.47","pos_long":"-0.46"},
         "destination":{"icao_code":"KJFK","pos_lat":"40.64","pos_long":"-73.78","elevation":"13"},
         "navlog":{"fix":[{"ident":"TOD","pos_lat":"45.0","pos_long":"-50.0"},{"ident":"KJFK","pos_lat":"40.64","pos_long":"-73.78"}]}}
        """
        let data = Data(json.utf8)
        XCTAssertEqual(try SimBrief.parseCallsign(data), "BA123")
        let plan = try XCTUnwrap(SimBrief.parsePlan(data))
        XCTAssertEqual(plan.destination, "KJFK")
        XCTAssertEqual(plan.cruiseAltitudeFt, 35000)
        XCTAssertEqual(plan.todIndex, 1)
        XCTAssertEqual(plan.destElevationFt, 13)
    }

    func testSimbriefError() {
        let data = Data(#"{"fetch":{"status":"Error: Unknown UserID"}}"#.utf8)
        XCTAssertThrowsError(try SimBrief.parseCallsign(data))
    }
}

final class AirportParsingTests: XCTestCase {
    func testOurAirportsCsv() throws {
        let csv = """
        id,ident,type,name,latitude_deg,longitude_deg,elevation_ft,icao_code
        1,EGLL,large_airport,"London, Heathrow",51.4706,-0.4619,83,EGLL
        2,XX-1,closed,Gone,1,1,0,
        3,US-0001,small_airport,Local,40,-100,1200,KABC
        """
        let list = try AirportStore.parseOurAirports(Data(csv.utf8))
        XCTAssertEqual(list.filter { $0.icao == "EGLL" }.count, 1)
        XCTAssertNil(list.first { $0.icao == "XX-1" })
        XCTAssertEqual(list.first { $0.icao == "KABC" }?.elevationFt, 1200)
        XCTAssertEqual(list.first { $0.icao == "EGLL" }?.name, "London, Heathrow")
    }
}

final class TodTests: XCTestCase {
    private let plan = FlightPlan(
        callsign: "BA1", destination: "KJFK", destLat: 40.64, destLon: -73.78, destElevationFt: 0,
        cruiseAltitudeFt: 35000
    )

    func testEstimateWithoutRoute() {
        // 35,000 ft to lose = 105 NM before the airport; 300 NM out, TOD is 195 NM away.
        let start = Geo.destination(lat: 40.64, lon: -73.78, bearing: 270, distanceNm: 300)
        let d = TodCalculator.distanceToTodNm(latitude: start.lat, longitude: start.lon, plan: plan, cruiseFt: 35000)
        XCTAssertEqual(d, 195, accuracy: 2)
    }

    func testAlertOncePerFlight() {
        let monitor = TodMonitor()
        func own(_ nm: Double) -> OwnState {
            let p = Geo.destination(lat: 40.64, lon: -73.78, bearing: 270, distanceNm: nm)
            return OwnState(latitude: p.lat, longitude: p.lon, altitudeFt: 35000, groundSpeedKt: 450, onGround: false)
        }
        XCTAssertFalse(monitor.update(own: own(400), plan: plan, thresholdNm: 30).alert)
        // TOD is at 105 NM out; 30 NM before it = 135 NM out.
        XCTAssertFalse(monitor.update(own: own(150), plan: plan, thresholdNm: 30).alert)
        XCTAssertTrue(monitor.update(own: own(130), plan: plan, thresholdNm: 30).alert)
        XCTAssertFalse(monitor.update(own: own(120), plan: plan, thresholdNm: 30).alert)
    }

    func testQuietOnGround() {
        let monitor = TodMonitor()
        let ground = OwnState(latitude: 40, longitude: -73, altitudeFt: 0, groundSpeedKt: 0, onGround: true)
        let r = monitor.update(own: ground, plan: plan, thresholdNm: 30)
        XCTAssertNil(r.distanceNm)
        XCTAssertFalse(r.alert)
    }
}

final class AtcMonitorTests: XCTestCase {
    func testFirstLookSilentThenNewControllerAnnounced() {
        let m = AtcMonitor()
        XCTAssertEqual(m.update(key: "A|50", inRange: ["TWR"], everyNew: false, nowMs: 0), [])
        // One is already there, so a second one is not announced in the default mode ...
        XCTAssertEqual(m.update(key: "A|50", inRange: ["TWR", "APP"], everyNew: false, nowMs: 60_000), [])
        // ... but is when every new controller counts.
        let e = AtcMonitor()
        _ = e.update(key: "A|50", inRange: ["TWR"], everyNew: true, nowMs: 0)
        XCTAssertEqual(e.update(key: "A|50", inRange: ["TWR", "APP"], everyNew: true, nowMs: 60_000), ["APP"])
    }

    func testAnnouncedWhenNoneBefore() {
        let m = AtcMonitor()
        _ = m.update(key: "A|50", inRange: [], everyNew: false, nowMs: 0)
        XCTAssertEqual(m.update(key: "A|50", inRange: ["TWR"], everyNew: false, nowMs: 60_000), ["TWR"])
        // Still there: not again.
        XCTAssertEqual(m.update(key: "A|50", inRange: ["TWR"], everyNew: false, nowMs: 120_000), [])
    }
}

final class ToneTests: XCTestCase {
    func testWavHeader() {
        let data = ToneMaker.wav(hz: 880)
        XCTAssertEqual(String(decoding: data.prefix(4), as: UTF8.self), "RIFF")
        XCTAssertGreaterThan(data.count, 1000)
    }
}

final class ChangelogTests: XCTestCase {
    func testNewerThan() {
        XCTAssertEqual(Changelog.newerThan(nil, current: "1.1.0").count, 1)
        XCTAssertEqual(Changelog.newerThan("1.1.0", current: "1.1.0").count, 0)
        XCTAssertEqual(Changelog.newerThan("1.0.0", current: "1.1.0").first?.version, "1.1.0")
    }
}
