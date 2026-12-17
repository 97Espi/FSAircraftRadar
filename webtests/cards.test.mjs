import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../docs/js/core.js';

const ac = (departure, arrival, altitudeFt) => ({ departure, arrival, altitudeFt });

test('aircraft card line: route · distance · altitude', () => {
  assert.equal(c.aircraftLine({ aircraft: ac('EGLL', 'LEMD', 34000), distanceNm: 12.43 }, 'en-US'), 'EGLL → LEMD · 12.4 NM · 34,000 ft');
  assert.equal(c.aircraftLine({ aircraft: ac('EGLL', '', 0), distanceNm: null }, 'en-US'), 'EGLL → ???? · — NM · 0 ft');
  assert.equal(c.aircraftLine({ aircraft: ac('', '', 500), distanceNm: 1 }, 'en-US'), '— · 1.0 NM · 500 ft');
});

test('controller card line: frequency · distance', () => {
  assert.equal(c.controllerLine({ controller: { frequency: 118.505 }, distanceNm: 3.1 }), '118.505 MHz · 3.1 NM');
  assert.equal(c.controllerLine({ controller: { frequency: null }, distanceNm: 3.1 }), 'no frequency · 3.1 NM');
});

test('controllers: a bare CID is not a known name', () => {
  const settings = { callsign: '', referenceMode: 'airport', network: 'VATSIM', maxRangeNm: 50, maxAircraft: 10, sort: 'Distance' };
  const airport = { latitude: 0, longitude: 0 };
  const ctl = (callsign, name, userId) => ({ callsign, position: 'TWR', frequency: 118.5, userId, name, points: [{ lat: 0, lon: 0 }] });
  const { controllers } = c.buildLists(settings, [], [ctl('A_TWR', 'Sam Patel', 1), ctl('B_TWR', null, 2)], airport);
  const byCs = Object.fromEntries(controllers.map((r) => [r.controller.callsign, r]));
  assert.equal(byCs.A_TWR.nameKnown, true);
  assert.equal(byCs.B_TWR.nameKnown, false);
  assert.equal(byCs.B_TWR.displayName, 'CID 2');
});
