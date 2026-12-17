import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../docs/js/core.js';

test('distance: Manila to Cebu is about 320 NM', () => {
  const d = c.distanceNm(14.5086, 121.0194, 10.3075, 123.9794);
  assert.ok(d > 300 && d < 340, String(d));
});
test('filed altitude formats', () => {
  assert.equal(c.parseFiledAltitudeFt('FL350'), 35000);
  assert.equal(c.parseFiledAltitudeFt('F350'), 35000);
  assert.equal(c.parseFiledAltitudeFt('A050'), 5000);
  assert.equal(c.parseFiledAltitudeFt('35000'), 35000);
  assert.equal(c.parseFiledAltitudeFt('350'), 35000);
  assert.equal(c.parseFiledAltitudeFt('S1130'), 37073);
  assert.equal(c.parseFiledAltitudeFt('abc'), null);
});
test('normalizers', () => {
  assert.equal(c.normalizeIcao('rp-lL!x9'), 'RPLL');
  assert.equal(c.normalizeCallsign(' pal 123 '), 'PAL123');
});
test('vatsim pilots and controllers', () => {
  const root = {
    pilots: [{ cid: 1, name: '12345', callsign: 'PAL1', latitude: 14, longitude: 121, altitude: 5000, groundspeed: 250.7, heading: 90, flight_plan: { aircraft_short: 'A320', departure: 'RPLL', arrival: 'RPVM', altitude: '350' } }, { callsign: '' }],
    controllers: [{ callsign: 'RPLL_TWR', facility: 4, frequency: '118.100', cid: 7, name: 'Bob' }, { callsign: 'X_ATIS', facility: 0 }, { callsign: 'NO_POS', facility: 5 }],
  };
  const ac = c.parseVatsimPilots(root);
  assert.equal(ac.length, 1);
  assert.equal(ac[0].name, null);
  assert.equal(ac[0].plannedAltitudeFt, 35000);
  assert.equal(ac[0].groundSpeedKt, 250);
  const pos = c.parseTransceivers([{ callsign: 'RPLL_TWR', transceivers: [{ latDeg: 14.5, lonDeg: 121 }] }]);
  const ctrl = c.parseVatsimControllers(root, pos);
  assert.equal(ctrl.length, 1);
  assert.equal(ctrl[0].position, 'TWR');
  assert.equal(ctrl[0].frequency, 118.1);
});
test('vatsim no-frequency placeholder', () => {
  const ctrl = c.parseVatsimControllers({ controllers: [{ callsign: 'A_CTR', facility: 6, frequency: '199.998', cid: 1 }] }, { A_CTR: [{ lat: 1, lon: 1 }] });
  assert.equal(ctrl[0].frequency, null);
});
test('ivao parsing', () => {
  const clients = {
    pilots: [{ id: 9, userId: 55, callsign: 'CEB2', lastTrack: { latitude: 10, longitude: 124, altitude: 100, heading: 10, groundSpeed: 0, onGround: true }, flightPlan: { aircraft: { icaoCode: 'A21N' }, departureId: 'RPVM', arrivalId: 'RPLL', level: 'F340' } }],
    atcs: [{ id: 3, userId: 8, callsign: 'RPLL_APP', lastTrack: { latitude: 14, longitude: 121 }, atcSession: { position: 'app', frequency: 119.3 } }],
  };
  const p = c.parseIvaoPilots(clients)[0];
  assert.equal(p.aircraftType, 'A21N');
  assert.equal(p.onGround, true);
  assert.equal(p.plannedAltitudeFt, 34000);
  const a = c.parseIvaoControllers(clients)[0];
  assert.equal(a.position, 'APP');
});
test('combineNames', () => {
  assert.equal(c.combineNames('Juan Cruz', 'juan'), 'Juan Cruz');
  assert.equal(c.combineNames('Juan', 'Juan Cruz'), 'Juan Cruz');
  assert.equal(c.combineNames('Juan', 'Ace'), 'Juan · Ace');
  assert.equal(c.combineNames(null, 'Ace'), 'Ace');
});
const mk = (callsign, lat, lon, extra = {}) => ({ callsign, aircraftType: '', name: null, userId: 1, idLabel: 'CID 1', latitude: lat, longitude: lon, altitudeFt: 1000, departure: '', arrival: '', sessionId: 0, headingDeg: 0, groundSpeedKt: null, onGround: null, plannedAltitudeFt: null, ...extra });
test('buildLists: nearest first, excludes own, range', () => {
  const s = { ...c.DEFAULTS, callsign: 'ME', maxRangeNm: 50 };
  const feed = [mk('ME', 14, 121), mk('NEAR', 14.1, 121), mk('FAR', 20, 121), mk('MID', 14.4, 121)];
  const r = c.buildLists(s, feed, [], null);
  assert.deepEqual(r.rows.map((x) => x.aircraft.callsign), ['NEAR', 'MID']);
  assert.equal(r.source, 'ownAircraft');
});
test('buildLists: callsign offline gives nothing', () => {
  const r = c.buildLists({ ...c.DEFAULTS, callsign: 'ME' }, [mk('A', 1, 1)], [], null);
  assert.equal(r.rows.length, 0);
});
test('sort by altitude is highest first', () => {
  const rows = [mk('A', 0, 0, { altitudeFt: 1000 }), mk('B', 0, 0, { altitudeFt: 30000 })].map((a) => ({ aircraft: a, distanceNm: 1, displayName: '', nameKnown: false }));
  assert.equal(c.sortRows(rows, 'Altitude')[0].aircraft.callsign, 'B');
});
test('airports csv', () => {
  const csv = 'id,ident,type,name,latitude_deg,longitude_deg,elevation_ft,icao_code\n1,RPLL,large_airport,"Ninoy ""Aquino"", Intl",14.5,121.0,75,RPLL\n2,XX1,closed,Gone,1,1,0,\n3,K12,small_airport,Local,10,20,5,KABC\n';
  const a = c.parseOurAirports(csv);
  assert.equal(a.length, 3);
  assert.equal(a[0].name, 'Ninoy "Aquino", Intl');
  assert.deepEqual(a.map((x) => x.icao), ['RPLL', 'K12', 'KABC']);
  assert.throws(() => c.parseOurAirports('a,b\n1,2\n'));
});
test('simbrief callsign and errors', () => {
  assert.equal(c.parseSimbriefCallsign({ fetch: { status: 'Success' }, atc: { callsign: 'pal123' } }), 'PAL123');
  assert.equal(c.parseSimbriefCallsign({ general: { icao_airline: 'cEB', flight_number: '55' } }), 'CEB55');
  assert.throws(() => c.parseSimbriefCallsign({ fetch: { status: 'Error: Unknown UserID' } }), /Unknown UserID/);
});
test('simbrief plan with TOD fix', () => {
  const root = { fetch: { status: 'Success' }, atc: { callsign: 'PAL1' }, general: { initial_altitude: '35000' }, origin: { pos_lat: '14.5', pos_long: '121' }, destination: { icao_code: 'RPVM', pos_lat: '10.3', pos_long: '123.9', elevation: '80' }, navlog: { fix: [{ ident: 'A', pos_lat: '13', pos_long: '122' }, { ident: 'TOD', pos_lat: '11', pos_long: '123' }, { ident: 'RPVM', pos_lat: '10.3', pos_long: '123.9' }] } };
  const p = c.parseSimbriefPlan(root);
  assert.equal(p.destination, 'RPVM');
  assert.equal(p.todIndex, 2);
  assert.equal(p.cruiseAltitudeFt, 35000);
});
const plan = { callsign: 'X', destination: 'RPVM', destLat: 10, destLon: 124, destElevationFt: 0, cruiseAltitudeFt: 35000, route: [], todIndex: -1 };
test('TOD straight-line estimate: 3 NM per 1000 ft', () => {
  // 35000 ft -> 105 NM before the destination
  const d = c.TodCalculator.distanceToTodNm(10 + 200 / 60, 124, plan, 35000);
  assert.ok(Math.abs(d - (200 - 105)) < 1, String(d));
});
test('TodMonitor: alerts once, silent on ground and when already past TOD', () => {
  const m = new c.TodMonitor();
  const own = (nm) => ({ latitude: 10 + (nm + 105) / 60, longitude: 124, altitudeFt: 35000, groundSpeedKt: 450, onGround: false });
  assert.equal(m.update({ ...own(100), onGround: true }, plan, 30).alert, false);
  assert.equal(m.update(own(100), plan, 30).alert, false);
  assert.equal(m.update(own(40), plan, 30).alert, false);
  assert.equal(m.update(own(29), plan, 30).alert, true);
  assert.equal(m.update(own(20), plan, 30).alert, false);
  const m2 = new c.TodMonitor();
  assert.equal(m2.update(own(-20), plan, 30).alert, false);
});
test('TodMonitor: alerts when it jumps over the window', () => {
  const m = new c.TodMonitor();
  const own = (nm) => ({ latitude: 10 + (nm + 105) / 60, longitude: 124, altitudeFt: 35000, groundSpeedKt: 450, onGround: false });
  m.update(own(60), plan, 30);
  assert.equal(m.update(own(-5), plan, 30).alert, true);
});
test('TOD uses SimBrief route and TOD point', () => {
  const p = { ...plan, route: [{ lat: 0, lon: 0 }, { lat: 0, lon: 3 }, { lat: 0, lon: 6 }], todIndex: 1 };
  // at lon 1.5 (on leg 0): 90 NM to the TOD point at lon 3
  const d = c.TodCalculator.distanceToTodNm(0, 1.5, p, 35000);
  assert.ok(Math.abs(d - 90) < 2, String(d));
});
test('AtcMonitor: first look silent, then announces a new controller', () => {
  const m = new c.AtcMonitor();
  assert.deepEqual(m.update('k', ['A'], false, 0), []);
  assert.deepEqual(m.update('k', ['A', 'B'], false, 60000), []); // someone was already there, and everyNew is off
  assert.deepEqual(m.update('k', ['A', 'B', 'C'], true, 120000), ['C']);
  const m2 = new c.AtcMonitor();
  m2.update('k', [], false, 0);
  assert.deepEqual(m2.update('k', ['A'], false, 60000), ['A']);
});
test('AlertCoordinator: waiting, then ATC announce, with stand-in downloads', async () => {
  let now = 0;
  const snap = (list) => ({ aircraft: [mk('ME', 14, 121)], controllers: list, controllersAvailable: true });
  let ctrl = [];
  const co = new c.AlertCoordinator({
    fetchFeed: async () => snap(ctrl), findAirport: async () => null, fetchSimbriefPlan: async () => null, clock: () => now,
  });
  const s = { ...c.DEFAULTS, callsign: 'ME', alertTod: false, alertAtcIvao: false };
  assert.equal((await co.check(s)).alerts.length, 0);
  now += 60000;
  ctrl = [{ callsign: 'RPLL_TWR', position: 'TWR', frequency: 118.1, userId: 1, points: [{ lat: 14, lon: 121 }], name: null, sessionId: 0 }];
  const r = await co.check(s);
  assert.equal(r.alerts.length, 1);
  assert.equal(r.alerts[0].type, 'atc');
  const gone = new c.AlertCoordinator({ fetchFeed: async () => { throw new Error('x'); }, findAirport: async () => null, fetchSimbriefPlan: async () => null });
  assert.match((await gone.check(s)).status, /could not load/);
});
test('settings merge keeps new defaults', () => {
  const s = c.mergeSettings({ callsign: 'A', todSound: { times: 3 } });
  assert.equal(s.callsign, 'A');
  assert.equal(s.todSound.toneHz, 880);
  assert.equal(s.todSound.times, 3);
  assert.equal(s.maxRangeNm, 50);
});
test('version compare', () => {
  assert.ok(c.isNewer('1.1.0', '1.0.9'));
  assert.ok(!c.isNewer('1.0.0', '1.0.0'));
});
test('listen info', () => {
  assert.match(c.listenInfo('VATSIM', 'X_TWR', 118.1).message, /118\.100/);
  assert.equal(c.listenInfo('IVAO', 'X_TWR', null).url, null);
});

test('parseFlight splits airline and number', async () => {
  const { parseFlight } = await import('../docs/js/core.js');
  assert.deepEqual(parseFlight('baw123'), { airline: 'BAW', number: '123' });
  assert.deepEqual(parseFlight('DLH4TY'), { airline: 'DLH', number: '4TY' });
  assert.equal(parseFlight('N123AB'), null);
  assert.equal(parseFlight('RP-C1234'), null);
});

test('badgeHue is stable and in range', () => {
  assert.equal(c.badgeHue('AAR'), c.badgeHue('AAR'));
  assert.ok(c.badgeHue('CAL') >= 0 && c.badgeHue('CAL') < 360);
  assert.equal(c.badgeHue('AAR'), (((65 * 31 + 65) % 360) * 31 + 82) % 360);
});
