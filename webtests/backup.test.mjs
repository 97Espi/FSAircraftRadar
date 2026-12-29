import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../docs/js/core.js';
import * as b from '../docs/js/backup.js';

const NAMES = [{ network: 'VATSIM', id: 1234567, name: 'Jane Doe' }, { network: 'IVAO', id: 292006, name: 'Max Muster' }];
const changed = {
  ...c.mergeSettings(null), callsign: 'PAL1', theme: 'dark', viewMode: 'map', referenceMode: 'airport', airportIcao: 'RPLL', maxAircraft: 7,
  maxRangeNm: 45, simbriefId: 'x', autoRefresh: false, autoRefreshSec: 90, autoSimbrief: false, network: 'IVAO', defaultSort: 'Aircraft type',
  keepAwake: false, alertTod: false, todDistanceNm: 75, alertAtcVatsim: false, alertAtcIvao: false, alertEveryAtc: true,
  todSound: { kind: 'tone', toneHz: 900, times: 5 }, atcSound: { kind: 'builtIn', toneHz: 500, times: 0 },
};

test('everything comes back on the web, without what is only for this browser', () => {
  const text = b.createBackup({ ...changed, ivaoNoteHidden: true }, NAMES, 'everything');
  assert.ok(!/ivao(Note|-login)/i.test(text));
  const back = b.parseBackup(text);
  assert.deepEqual(b.applyBackup(back.settings, c.mergeSettings({ ivaoNoteHidden: true, ivaoApiKey: 'old key' })), { ...changed, ivaoNoteHidden: true });
  assert.deepEqual(back.names, NAMES);
  assert.equal(b.parseBackup(b.createBackup(changed, NAMES, 'settings')).names, null);
  assert.equal(b.parseBackup(b.createBackup(changed, NAMES, 'names')).settings, null);
});

test('an Android backup and an older Windows backup fit', () => {
  const android = `{"app":"FSAircraftRadar backup","format":1,"settings":{"callsign":"PAL123","themeMode":"DARK","viewMode":"MAP",
    "referenceMode":"MY_CALLSIGN","airportIcao":"RPLL","maxAircraft":15,"maxRangeNm":80,"autoSimbrief":null,"network":"IVAO","defaultSort":"AIRCRAFT_TYPE",
    "atcSound":{"kind":"FILE","file":"atc-1.mp3","fileTitle":"ding","toneHz":700,"times":0}},"names":[{"network":"IVAO","id":292006,"name":"Max Muster"}]}`;
  const windows = `{"App":"FSAircraftRadar backup","Format":1,"Settings":{"Callsign":"PAL123","Theme":"Dark","View":"Map","MinimizeTo":"Tray","Mode":"Callsign",
    "AirportIcao":"RPLL","MaxAircraft":15,"MaxRangeNm":80,"AutoSimbrief":null,"Network":"Ivao","DefaultSort":"AircraftType","TodSource":"SimOnly",
    "AtcSound":{"Kind":"File","File":"atc-1.mp3","FileTitle":"ding","ToneHz":700,"Times":0}},"Names":[{"Network":"Ivao","Id":292006,"Name":"Max Muster"}]}`;
  const current = c.mergeSettings({ referenceMode: 'airport', autoSimbrief: true, atcSound: { kind: 'tone', toneHz: 440, times: 2 } });
  for (const file of [android, windows]) {
    const back = b.parseBackup(file);
    assert.deepEqual(b.applyBackup(back.settings, current), {
      ...current, callsign: 'PAL123', theme: 'dark', viewMode: 'map', referenceMode: 'callsign', airportIcao: 'RPLL', maxAircraft: 15, maxRangeNm: 80,
      autoSimbrief: null, network: 'IVAO', defaultSort: 'Aircraft type', atcSound: { kind: 'tone', toneHz: 700, times: 0 },
    });
    assert.deepEqual(back.names, [NAMES[1]]);
  }
});

test('what does not fit is skipped, other files are refused', () => {
  const odd = b.parseBackup(`{"app":"FSAircraftRadar backup","format":1,"settings":{"callsign":null,"maxRangeNm":"far","network":"PILOTEDGE",
    "todDistanceNm":33,"ivaoApiKey":"theirs","todSound":7,"minimizeTo":"Tray"},"names":[{"network":"PILOTEDGE","id":1,"name":"X"}]}`);
  assert.deepEqual(b.applyBackup(odd.settings, changed), changed);
  assert.equal(odd.names, null);
  for (const bad of ['hello', 'null', '[]', '{"settings":{}}', '{"app":"FSAircraftRadar backup","format":1}', '{"app":"FSAircraftRadar backup","format":2,"names":[]}']) assert.throws(() => b.parseBackup(bad));
});

test('saved names: rules, and shown first in the lists', () => {
  assert.equal(b.withName([], 'IVAO', '1234567', 'Too long id'), null);
  assert.equal(b.withName([], 'VATSIM', '5', '   '), null);
  const names = b.withName(NAMES, 'VATSIM', ' 1234567 ', ' Jane   Roe ');
  assert.deepEqual(names.map((n) => n.name), ['Jane Roe', 'Max Muster']);
  assert.deepEqual(b.withoutName(names, 'IVAO', 292006).length, 1);

  const ac = (callsign, userId, name) => ({ callsign, userId, name, idLabel: `CID ${userId}`, aircraftType: '', latitude: 14, longitude: 121, altitudeFt: 0, departure: '', arrival: '' });
  const s = { ...c.mergeSettings(null), callsign: 'ME' };
  const feed = [ac('ME', 1, null), ac('A', 1234567, null), ac('B', 9, null), ac('C', 1234567, 'Network Name')];
  const atc = [{ callsign: 'X_TWR', userId: 1234567, name: null, points: [{ lat: 14, lon: 121 }] }];
  const l = c.buildLists(s, feed, atc, null, {}, b.namesOf(names, 'VATSIM'));
  const row = (cs) => l.rows.find((r) => r.aircraft.callsign === cs);
  assert.deepEqual([row('A').displayName, row('A').nameKnown, row('A').nameSaved], ['Jane Roe', true, true]);
  assert.deepEqual([row('B').displayName, row('B').nameSaved], ['CID 9', false]);
  assert.deepEqual([row('C').displayName, row('C').nameSaved], ['Jane Roe', true]);
  assert.deepEqual([l.ownRow.displayName, l.ownRow.nameKnown], ['CID 1', false]);
  const own = (names, saved) => c.buildLists(s, feed, atc, null, names, saved).ownRow;
  assert.deepEqual([own({ 1: 'Nick' }, {}).displayName, own({ 1: 'Nick' }, { 1: 'Mine' }).displayName], ['Nick', 'Mine']);
  assert.equal(c.buildLists({ ...s, referenceMode: 'airport' }, feed, atc, null).ownRow, null);
  assert.deepEqual([l.controllers[0].displayName, l.controllers[0].nameSaved], ['Jane Roe', true]);
});
