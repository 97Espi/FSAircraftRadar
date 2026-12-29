// FS Aircraft Radar (web): the logic, with no browser parts, so it also runs in Node for the tests.
// The rules are the same as in the Android, Windows and iPhone apps: keep them in step.

export const EARTH_RADIUS_NM = 3440.065;

export const DEFAULTS = {
  callsign: '', theme: 'system', viewMode: 'list', referenceMode: 'callsign', airportIcao: '',
  maxAircraft: 30, maxRangeNm: 50, simbriefId: '', autoRefresh: true, autoRefreshSec: 180,
  autoSimbrief: null, network: 'VATSIM', defaultSort: 'Distance', ivaoNoteHidden: false, lastSeenVersion: null,
  keepAwake: true, alertTod: true, todDistanceNm: 30, alertAtcVatsim: true, alertAtcIvao: true, alertEveryAtc: false,
  todSound: { kind: 'builtIn', toneHz: 880, times: 1 },
  atcSound: { kind: 'builtIn', toneHz: 660, times: 1 },
};
export const LIMITS = {
  maxAircraft: 100, rangeMin: 5, rangeMax: 300, rangeStep: 5, refreshMin: 15, refreshMax: 600, refreshStep: 15,
  minTone: 100, maxTone: 8000, todDistances: [10, 20, 30, 50, 75, 100], soundTimes: [1, 2, 3, 5, 10, 0],
};
export const SORTS = ['Distance', 'Callsign', 'Aircraft type', 'Name', 'Altitude', 'Route'];

/** Settings saved by an older version still load: missing fields take their default. */
export function mergeSettings(saved) {
  const s = { ...DEFAULTS, todSound: { ...DEFAULTS.todSound }, atcSound: { ...DEFAULTS.atcSound } };
  if (saved && typeof saved === 'object') {
    for (const k of Object.keys(DEFAULTS)) {
      if (saved[k] === undefined) continue;
      if (k === 'todSound' || k === 'atcSound') s[k] = { ...DEFAULTS[k], ...saved[k] };
      else s[k] = saved[k];
    }
  }
  return s;
}

export const settingsAlertsWanted = (s) => !!s.callsign && (s.alertTod || s.alertAtcVatsim || s.alertAtcIvao);
export const atcAlertOn = (s, network) => (network === 'VATSIM' ? s.alertAtcVatsim : s.alertAtcIvao);
export const autoFetchSimbrief = (s) => (s.autoSimbrief === null || s.autoSimbrief === undefined ? !!s.simbriefId.trim() : s.autoSimbrief);

export const normalizeIcao = (t) => String(t).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
export const normalizeCallsign = (t) => String(t).toUpperCase().replace(/\s+/g, '');

export function formatInterval(sec) {
  const m = Math.floor(sec / 60), s = sec % 60;
  if (m === 0) return `${s} s`;
  if (s === 0) return `${m} min`;
  return `${m} min ${s} s`;
}

export function soundTimesLabel(n) { return n === 0 ? 'Until I stop it' : n === 1 ? '1 time' : `${n} times`; }

// ---------- Geometry ----------

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

/** Great-circle distance in nautical miles (haversine). */
export function distanceNm(lat1, lon1, lat2, lon2) {
  const p1 = rad(lat1), p2 = rad(lat2), dp = rad(lat2 - lat1), dl = rad(lon2 - lon1);
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_RADIUS_NM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Points along the great circle between two positions, steps + 1 of them including both ends. */
export function greatCircle(lat1, lon1, lat2, lon2, steps = 48) {
  const p1 = rad(lat1), p2 = rad(lat2), l1 = rad(lon1), l2 = rad(lon2);
  const d = distanceNm(lat1, lon1, lat2, lon2) / EARTH_RADIUS_NM;
  const sinD = Math.sin(d);
  if (steps < 1 || sinD < 1e-9) return [{ lat: lat1, lon: lon1 }, { lat: lat2, lon: lon2 }];
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps, a = Math.sin((1 - f) * d) / sinD, b = Math.sin(f * d) / sinD;
    const x = a * Math.cos(p1) * Math.cos(l1) + b * Math.cos(p2) * Math.cos(l2);
    const y = a * Math.cos(p1) * Math.sin(l1) + b * Math.cos(p2) * Math.sin(l2);
    const z = a * Math.sin(p1) + b * Math.sin(p2);
    out.push({ lat: deg(Math.atan2(z, Math.hypot(x, y))), lon: deg(Math.atan2(y, x)) });
  }
  return out;
}

/** The point distanceNm away from (lat, lon) along the initial bearing in degrees. */
export function destinationPoint(lat, lon, bearing, distNm) {
  const delta = distNm / EARTH_RADIUS_NM, th = rad(bearing), p1 = rad(lat), l1 = rad(lon);
  const p2 = Math.asin(Math.sin(p1) * Math.cos(delta) + Math.cos(p1) * Math.sin(delta) * Math.cos(th));
  const l2 = l1 + Math.atan2(Math.sin(th) * Math.sin(delta) * Math.cos(p1), Math.cos(delta) - Math.sin(p1) * Math.sin(p2));
  return { lat: deg(p2), lon: ((deg(l2) + 540) % 360) - 180 };
}

/** Reads a filed altitude ("35000", "FL350", "F350", "A050", "S1130" in tens of metres) as feet. */
export function parseFiledAltitudeFt(text) {
  const t = String(text ?? '').trim().toUpperCase();
  const num = (skip) => { const s = t.slice(skip); return /^\d+$/.test(s) ? parseInt(s, 10) : null; };
  let feet = null;
  if (t.startsWith('FL')) { const n = num(2); feet = n === null ? null : n * 100; }
  else if (t.startsWith('F') || t.startsWith('A')) { const n = num(1); feet = n === null ? null : n * 100; }
  else if (t.startsWith('S') || t.startsWith('M')) { const n = num(1); feet = n === null ? null : Math.trunc(n * 10 * 3.28084); }
  else if (/^\d+$/.test(t)) { const n = parseInt(t, 10); feet = n >= 1 && n <= 600 ? n * 100 : n; }
  return feet !== null && feet >= 500 && feet <= 60000 ? feet : null;
}

// ---------- Feeds: parsing ----------

const str = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const dbl = (v) => { if (typeof v === 'number') return v; if (typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v))) return Number(v); return null; };
const int = (v, fb = 0) => { const d = dbl(v); return d !== null && isFinite(d) && Math.abs(d) < 1e15 ? Math.trunc(d) : fb; };
const arr = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

/** Some users have their CID (digits only) as their name. */
export const cleanName = (raw) => (!raw || /^\d+$/.test(raw) ? null : raw);

export function parseVatsimPilots(root) {
  const out = [];
  for (const p of arr(root.pilots)) {
    const lat = dbl(p.latitude), lon = dbl(p.longitude), callsign = str(p.callsign);
    if (lat === null || lon === null || !callsign) continue;
    const plan = p.flight_plan && typeof p.flight_plan === 'object' ? p.flight_plan : null;
    let type = str(plan?.aircraft_short);
    if (!type) type = str(plan?.aircraft).split('/')[0];
    const cid = int(p.cid);
    out.push({
      callsign, aircraftType: type, name: cleanName(str(p.name)), userId: cid, idLabel: `CID ${cid}`,
      latitude: lat, longitude: lon, altitudeFt: int(p.altitude), departure: str(plan?.departure), arrival: str(plan?.arrival),
      sessionId: 0, headingDeg: int(p.heading), groundSpeedKt: dbl(p.groundspeed) === null ? null : Math.trunc(dbl(p.groundspeed)),
      onGround: null, plannedAltitudeFt: parseFiledAltitudeFt(str(plan?.altitude)),
    });
  }
  return out;
}

export function parseTransceivers(list) {
  const out = {};
  for (const entry of Array.isArray(list) ? list : []) {
    if (!entry || typeof entry !== 'object') continue;
    const callsign = str(entry.callsign), points = [];
    for (const t of arr(entry.transceivers)) {
      const lat = dbl(t.latDeg), lon = dbl(t.lonDeg);
      if (lat !== null && lon !== null) points.push({ lat, lon });
    }
    if (callsign && points.length) out[callsign] = points;
  }
  return out;
}

const VATSIM_FACILITY = { 1: 'FSS', 2: 'DEL', 3: 'GND', 4: 'TWR', 5: 'APP', 6: 'CTR' };

export function parseVatsimControllers(root, positions) {
  const out = [];
  for (const c of arr(root.controllers)) {
    const position = VATSIM_FACILITY[int(c.facility)];
    if (!position) continue;
    const callsign = str(c.callsign), points = positions[callsign];
    if (!points) continue;
    let frequency = dbl(str(c.frequency));
    // 199.998 is VATSIM's "no frequency" placeholder.
    if (frequency !== null && !(frequency > 0 && frequency < 199.99)) frequency = null;
    out.push({ callsign, position, frequency, userId: int(c.cid), points, name: cleanName(str(c.name)), sessionId: 0 });
  }
  return out;
}

export function parseIvaoPilots(clients) {
  const out = [];
  for (const p of arr(clients.pilots)) {
    const track = p.lastTrack && typeof p.lastTrack === 'object' ? p.lastTrack : null;
    const lat = dbl(track?.latitude), lon = dbl(track?.longitude), callsign = str(p.callsign);
    if (lat === null || lon === null || !callsign) continue;
    const plan = p.flightPlan && typeof p.flightPlan === 'object' ? p.flightPlan : null;
    let type = str(plan?.aircraft?.icaoCode);
    if (!type) type = str(plan?.aircraftId);
    const vid = int(p.userId);
    const gs = dbl(track.groundSpeed);
    out.push({
      callsign, aircraftType: type, name: null, userId: vid, idLabel: `VID ${vid}`, latitude: lat, longitude: lon,
      altitudeFt: int(track.altitude), departure: str(plan?.departureId), arrival: str(plan?.arrivalId),
      sessionId: int(p.id), headingDeg: int(track.heading), groundSpeedKt: gs === null ? null : Math.trunc(gs),
      onGround: typeof track.onGround === 'boolean' ? track.onGround : null,
      plannedAltitudeFt: parseFiledAltitudeFt(str(plan?.level)),
    });
  }
  return out;
}

export function parseIvaoControllers(clients) {
  const out = [];
  for (const a of arr(clients.atcs)) {
    const callsign = str(a.callsign), track = a.lastTrack;
    if (!callsign || !track) continue;
    const lat = dbl(track.latitude), lon = dbl(track.longitude);
    if (lat === null || lon === null) continue;
    const session = a.atcSession && typeof a.atcSession === 'object' ? a.atcSession : null;
    let position = str(session?.position);
    if (!position) position = callsign.split('_').pop();
    let frequency = dbl(session?.frequency);
    if (frequency !== null && frequency <= 0) frequency = null;
    out.push({ callsign, position: position.toUpperCase(), frequency, userId: int(a.userId), points: [{ lat, lon }], name: null, sessionId: int(a.id) });
  }
  return out;
}

/** "Real Name · nickname" when both are known and different; otherwise whichever one exists. */
export function combineNames(realName, nickname) {
  if (!realName) return nickname || null;
  if (!nickname) return realName;
  const real = realName.toLowerCase(), nick = nickname.toLowerCase();
  if (real === nick || real.includes(nick)) return realName;
  if (nick.includes(real)) return nickname;
  return `${realName} · ${nickname}`;
}

export function parseSimbriefCallsign(root) {
  if (!root || typeof root !== 'object') throw new Error('SimBrief returned an unreadable response');
  const status = str(root.fetch?.status);
  if (status && status.toLowerCase() !== 'success') throw new Error(`SimBrief: ${status.startsWith('Error: ') ? status.slice(7) : status}`);
  const atc = str(root.atc?.callsign);
  if (atc) return atc.toUpperCase();
  const built = str(root.general?.icao_airline) + str(root.general?.flight_number);
  if (built) return built.toUpperCase();
  throw new Error('SimBrief has no callsign in your latest flight plan');
}

/** The destination, cruise altitude and route of the latest OFP, for the TOD alert. Null without a destination. */
export function parseSimbriefPlan(root) {
  const callsign = parseSimbriefCallsign(root);
  const dest = root.destination;
  const destLat = dbl(dest?.pos_lat), destLon = dbl(dest?.pos_long);
  if (destLat === null || destLon === null) return null;
  const icao = str(dest.icao_code).toUpperCase();
  if (!icao) return null;
  let navlog = arr(root.navlog?.fix);
  if (!navlog.length && Array.isArray(root.navlog)) navlog = arr(root.navlog);
  const route = [];
  let todIndex = -1;
  const o = root.origin;
  if (o && dbl(o.pos_lat) !== null && dbl(o.pos_long) !== null) route.push({ lat: dbl(o.pos_lat), lon: dbl(o.pos_long) });
  for (const fix of navlog) {
    const lat = dbl(fix.pos_lat), lon = dbl(fix.pos_long);
    if (lat === null || lon === null) continue;
    if (str(fix.ident).toUpperCase() === 'TOD') todIndex = route.length;
    route.push({ lat, lon });
  }
  // The navlog normally ends at the destination; add it if it doesn't.
  if (route.length) {
    const last = route[route.length - 1];
    if (distanceNm(last.lat, last.lon, destLat, destLon) > 5) route.push({ lat: destLat, lon: destLon });
  } else route.push({ lat: destLat, lon: destLon });
  return {
    callsign, destination: icao, destLat, destLon, destElevationFt: int(dest.elevation),
    cruiseAltitudeFt: parseFiledAltitudeFt(str(root.general?.initial_altitude)),
    route: todIndex >= 0 ? route : [], todIndex,
  };
}

// ---------- Airports (OurAirports airports.csv) ----------

/** Minimal RFC 4180 CSV reader: quoted fields, escaped quotes and newlines inside quotes. */
export function forEachCsvRow(text, onRow) {
  let field = '', row = [], inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false; } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\r') { /* ignore */ }
    else if (c === '\n') { row.push(field); field = ''; onRow(row); row = []; }
    else field += c;
  }
  if (field !== '' || row.length) { row.push(field); onRow(row); }
}

/** Closed airports are skipped. An airport is listed under its ident and, when different, under its icao_code too. */
export function parseOurAirports(text) {
  const out = [];
  let cols = null;
  forEachCsvRow(text, (row) => {
    if (!cols) { cols = {}; row.forEach((n, i) => { cols[n] = i; }); return; }
    const get = (n) => (cols[n] !== undefined && cols[n] < row.length ? row[cols[n]].trim() : '');
    if (get('type') === 'closed') return;
    const lat = Number(get('latitude_deg')), lon = Number(get('longitude_deg'));
    if (get('latitude_deg') === '' || get('longitude_deg') === '' || isNaN(lat) || isNaN(lon)) return;
    const ident = get('ident').toUpperCase();
    if (!ident) return;
    const name = get('name'), elevationFt = Math.trunc(Number(get('elevation_ft')) || 0);
    out.push({ icao: ident, name, latitude: lat, longitude: lon, elevationFt });
    const code = get('icao_code').toUpperCase();
    if (code && code !== ident) out.push({ icao: code, name, latitude: lat, longitude: lon, elevationFt });
  });
  if (!cols || cols.ident === undefined || cols.latitude_deg === undefined) throw new Error('Unexpected airport data format');
  return out;
}

// ---------- Lists ----------

export function controllerCentre(c) {
  const base = c.points[0].lon;
  let sum = 0;
  for (const p of c.points) sum += ((p.lon - base + 540) % 360) - 180;
  const lon = base + sum / c.points.length;
  return { lat: c.points.reduce((a, p) => a + p.lat, 0) / c.points.length, lon: ((lon + 540) % 360) - 180 };
}

const POSITION_LABEL = { DEL: 'Delivery', GND: 'Ground', TWR: 'Tower', APP: 'Approach', DEP: 'Departure', CTR: 'Centre', FSS: 'Flight Service' };
export const positionLabel = (p) => POSITION_LABEL[p] || p;

export const routeText = (a) => (!a.departure && !a.arrival ? '—' : `${a.departure || '????'} – ${a.arrival || '????'}`);

// The second line of the list cards (the same as in the Android and Windows apps).
const SEP = ' · ';
const nmText = (nm) => (nm === null || nm === undefined ? '— NM' : `${nm.toFixed(1)} NM`);
/** "EGLL → LEMD · 12.4 NM · 34,000 ft". */
export const aircraftLine = (r, locale) => {
  const a = r.aircraft;
  const route = !a.departure && !a.arrival ? '—' : `${a.departure || '????'} → ${a.arrival || '????'}`;
  return route + SEP + nmText(r.distanceNm) + SEP + `${a.altitudeFt.toLocaleString(locale)} ft`;
};
/** "118.505 MHz · 3.1 NM". */
export const controllerLine = (r) =>
  (r.controller.frequency === null ? 'no frequency' : `${r.controller.frequency.toFixed(3)} MHz`) + SEP + nmText(r.distanceNm);

export function withinRange(rows, rangeNm) {
  return rows.filter((r) => r.distanceNm === null || r.distanceNm <= rangeNm);
}

/** Controllers with at least one site within range, nearest first. */
export function controllersInRange(controllers, lat, lon, rangeNm) {
  const rows = [];
  for (const c of controllers) {
    let best = Infinity;
    for (const p of c.points) best = Math.min(best, distanceNm(lat, lon, p.lat, p.lon));
    if (best <= rangeNm) rows.push({ controller: c, distanceNm: best, displayName: null });
  }
  rows.sort((a, b) => (a.distanceNm !== b.distanceNm ? a.distanceNm - b.distanceNm : a.controller.callsign < b.controller.callsign ? -1 : 1));
  return rows;
}

const cmp = (x, y) => (x < y ? -1 : y < x ? 1 : 0);
function compareRows(a, b, option) {
  const A = a.aircraft, B = b.aircraft;
  switch (option) {
    case 'Distance': return cmp(a.distanceNm ?? Infinity, b.distanceNm ?? Infinity);
    case 'Callsign': return cmp(A.callsign.toUpperCase(), B.callsign.toUpperCase());
    case 'Aircraft type': return cmp(A.aircraftType ? 0 : 1, B.aircraftType ? 0 : 1) || cmp(A.aircraftType.toUpperCase(), B.aircraftType.toUpperCase());
    case 'Name': return cmp(a.nameKnown ? 0 : 1, b.nameKnown ? 0 : 1) || cmp(a.displayName.toUpperCase(), b.displayName.toUpperCase());
    case 'Altitude': return cmp(B.altitudeFt, A.altitudeFt);
    case 'Route': return cmp(A.departure ? 0 : 1, B.departure ? 0 : 1) || cmp(A.departure, B.departure) || cmp(A.arrival, B.arrival);
    default: return 0;
  }
}

/** Ascending, except Altitude (highest first). Falls back to Callsign when no distances are known. */
export function sortRows(rows, option) {
  const effective = option === 'Distance' && rows.every((r) => r.distanceNm === null) ? 'Callsign' : option;
  return [...rows].sort((a, b) => compareRows(a, b, effective) || cmp(a.aircraft.callsign.toUpperCase(), b.aircraft.callsign.toUpperCase()));
}

/** Keeps the nearest `limit` rows, then orders them by `option`. */
export function nearestThenSort(rows, limit, option) {
  return sortRows(sortRows(rows, 'Distance').slice(0, Math.max(limit, 0)), option);
}

/**
 * Builds the aircraft and controller lists from a feed. `names` maps IVAO user id -> name, `saved` maps user id -> the name
 * saved in the app for this network. The order is: the saved name, then the network's (public name or nickname), then the CID/VID.
 */
export function buildLists(settings, feed, controllerFeed, airport, names = {}, saved = {}) {
  const own = settings.callsign;
  const same = (c) => c.toLowerCase() === own.toLowerCase();
  const ownAircraft = own ? feed.find((a) => same(a.callsign)) ?? null : null;
  let reference = null, source = 'none';
  if (settings.referenceMode === 'airport') {
    if (airport) { reference = { lat: airport.latitude, lon: airport.longitude }; source = 'airport'; }
  } else if (ownAircraft) { reference = { lat: ownAircraft.latitude, lon: ownAircraft.longitude }; source = 'ownAircraft'; }

  const candidates = settings.referenceMode === 'callsign' && !reference ? [] : feed;
  const rowOf = (ac) => {
    const savedName = saved[ac.userId] ?? null, resolved = savedName ?? ac.name ?? names[ac.userId] ?? null;
    return {
      aircraft: ac, distanceNm: reference ? distanceNm(reference.lat, reference.lon, ac.latitude, ac.longitude) : null,
      displayName: resolved ?? ac.idLabel, nameKnown: resolved !== null, nameSaved: savedName !== null,
    };
  };
  const built = candidates.filter((ac) => !(ownAircraft && same(ac.callsign))).map(rowOf);
  const rows = nearestThenSort(withinRange(built, settings.maxRangeNm), settings.maxAircraft, settings.sort ?? settings.defaultSort);

  let controllers = [];
  if (reference) {
    const ivao = settings.network === 'IVAO', prefix = ivao ? 'VID' : 'CID';
    controllers = controllersInRange(controllerFeed, reference.lat, reference.lon, settings.maxRangeNm);
    for (const row of controllers) {
      const c = row.controller;
      row.nameSaved = !!saved[c.userId];
      let name = row.nameSaved ? saved[c.userId] : c.name;
      if (!name && ivao) name = names[c.userId] ?? null;
      row.nameKnown = !!name;
      if (!name && c.userId) name = `${prefix} ${c.userId}`;
      row.displayName = name;
    }
  }
  const isOwn = source === 'ownAircraft';
  return { rows, controllers, source, reference, ownAircraft: isOwn ? ownAircraft : null, ownRow: isOwn ? rowOf(ownAircraft) : null };
}

export function listenInfo(network, callsign, frequency) {
  const freq = frequency === null || frequency === undefined ? null : frequency.toFixed(3);
  if (network === 'VATSIM') {
    return { url: 'https://listen.vatsim.net', frequencyText: freq, message: `VATSIM Listen opens in your browser (VATSIM login needed). Pick ${callsign}${freq ? ` (${freq} MHz)` : ''} there.` };
  }
  return { url: null, frequencyText: freq, message: `IVAO has no web listener. Tune ${callsign} on ${freq ? `${freq} MHz` : 'its frequency'} in Altitude or Aurora (receive-only is enough).` };
}

/** True when `a` is a newer version than `b` ("1.2.0" > "1.1.9"). */
export function isNewer(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d !== 0) return d > 0; }
  return false;
}

// ---------- Alerts ----------

export const TodCalculator = {
  nmPer1000Ft: 3.0,
  maxOffRouteNm: 60,

  /** NM still to fly to the top of descent; negative once past it. */
  distanceToTodNm(lat, lon, plan, cruiseFt) {
    const along = this.alongRoute(lat, lon, plan);
    if (along !== null) return along;
    const descent = (Math.max(0, cruiseFt - plan.destElevationFt) / 1000) * this.nmPer1000Ft;
    return distanceNm(lat, lon, plan.destLat, plan.destLon) - descent;
  },

  alongRoute(lat, lon, plan) {
    const route = plan.route || [];
    if (!(plan.todIndex >= 0 && plan.todIndex < route.length) || route.length < 2) return null;
    const leg = (i) => distanceNm(route[i].lat, route[i].lon, route[i + 1].lat, route[i + 1].lon);
    let best = 0, bestExtra = Infinity, bestToNext = 0;
    for (let i = 0; i < route.length - 1; i++) {
      const fromStart = distanceNm(lat, lon, route[i].lat, route[i].lon);
      const toNext = distanceNm(lat, lon, route[i + 1].lat, route[i + 1].lon);
      const extra = fromStart + toNext - leg(i);
      if (extra < bestExtra) { best = i; bestExtra = extra; bestToNext = toNext; }
    }
    if (bestExtra > 1.0 && this.offsetNm(lat, lon, route[best], route[best + 1]) > this.maxOffRouteNm) return null;
    let remaining = bestToNext;
    for (let i = best + 1; i < route.length - 1; i++) remaining += leg(i);
    let afterTod = 0;
    for (let i = plan.todIndex; i < route.length - 1; i++) afterTod += leg(i);
    return remaining - afterTod;
  },

  /** Distance from a point to a leg, measured at 20 places along it. */
  offsetNm(lat, lon, a, b) {
    const dLon = ((b.lon - a.lon + 540) % 360) - 180;
    let best = Infinity;
    for (let step = 0; step <= 20; step++) {
      const t = step / 20;
      best = Math.min(best, distanceNm(lat, lon, a.lat + (b.lat - a.lat) * t, a.lon + dLon * t));
    }
    return best;
  },
};

/** Decides when to sound the TOD alert: once per flight, when you come within the chosen distance. */
export class TodMonitor {
  constructor() { this.reset(); }
  reset() { this.key = null; this.previous = null; this.done = false; this.highestFt = 0; }

  update(own, plan, thresholdNm) {
    const flight = `${plan.callsign}|${plan.destination}|${thresholdNm}`;
    if (flight !== this.key) { this.reset(); this.key = flight; }
    let airborne;
    if (own.onGround === true) airborne = false;
    else if (own.groundSpeedKt !== null && own.groundSpeedKt !== undefined) airborne = own.groundSpeedKt >= 80;
    else airborne = own.altitudeFt > plan.destElevationFt + 1500;
    if (!airborne) { this.previous = null; this.done = false; this.highestFt = 0; return { distanceNm: null, alert: false }; }
    this.highestFt = Math.max(this.highestFt, own.altitudeFt);
    const distance = TodCalculator.distanceToTodNm(own.latitude, own.longitude, plan, plan.cruiseAltitudeFt ?? this.highestFt);
    const before = this.previous;
    this.previous = distance;
    // Inside the window, or jumped over it between two looks. Already past TOD at the first look: stay quiet.
    const reached = distance <= thresholdNm && (distance > 0 || (before !== null && before > thresholdNm));
    const alert = reached && !this.done;
    if (alert) this.done = true;
    return { distanceNm: distance, alert };
  }
}

/** Decides which controllers of one network to announce. The first look is silent. */
export class AtcMonitor {
  constructor() { this.key = null; this.seen = new Map(); this.lastLook = 0; }
  reset() { this.key = null; this.seen.clear(); }

  update(key, inRange, everyNew, nowMs) {
    const first = key !== this.key || nowMs - this.lastLook > 10 * 60000;
    if (first) { this.seen.clear(); this.key = key; }
    const previousLook = this.lastLook;
    this.lastLook = nowMs;
    for (const [k, v] of [...this.seen]) if (previousLook - v > 5 * 60000) this.seen.delete(k);
    const noneBefore = this.seen.size === 0;
    const fresh = inRange.filter((c) => !this.seen.has(c));
    for (const c of inRange) this.seen.set(c, nowMs);
    return !first && (everyNew || noneBefore) ? fresh : [];
  }
}

/** One round of alert checking. The downloads are passed in, so tests run without the web. */
export class AlertCoordinator {
  static FAST = 20; static NORMAL = 60; static SLOW = 120;

  constructor({ fetchFeed, findAirport, fetchSimbriefPlan, clock = () => Date.now() }) {
    Object.assign(this, { fetchFeed, findAirport, fetchSimbriefPlan, clock });
    this.tod = new TodMonitor();
    this.atc = { VATSIM: new AtcMonitor(), IVAO: new AtcMonitor() };
    this.simbriefPlan = null; this.simbriefId = ''; this.simbriefCallsign = ''; this.simbriefAt = 0;
  }

  resetAll() { this.tod.reset(); Object.values(this.atc).forEach((m) => m.reset()); }

  async check(settings) {
    const callsign = settings.callsign;
    const networks = ['VATSIM', 'IVAO'];
    const watched = networks.filter((n) => atcAlertOn(settings, n));
    for (const n of networks) if (!watched.includes(n)) this.atc[n].reset();
    if (!settings.alertTod) this.tod.reset();

    const feeds = {}, failed = [];
    const load = async (n) => {
      if (feeds[n] || failed.includes(n)) return;
      try { feeds[n] = await this.fetchFeed(n); } catch { failed.push(n); }
    };
    for (const n of watched) await load(n);

    const find = (n) => feeds[n]?.aircraft.find((a) => a.callsign.toLowerCase() === callsign.toLowerCase()) ?? null;
    const order = [settings.network, ...networks.filter((n) => n !== settings.network)];
    let own = null;
    for (const n of order) { own = find(n); if (own) break; }
    if (!own) for (const n of order) { if (feeds[n]) continue; await load(n); own = find(n); if (own) break; }

    const failedText = failed.length ? ` (no data from ${failed.join(', ')})` : '';
    if (!own) {
      const none = Object.keys(feeds).length === 0;
      return { alerts: [], status: none ? 'Alerts: could not load the network data' : `Alerts: waiting for ${callsign} to be online${failedText}`, nextSeconds: none ? AlertCoordinator.NORMAL : AlertCoordinator.SLOW, ownFound: false };
    }

    const alerts = [], notes = [];
    let next = watched.length ? AlertCoordinator.NORMAL : AlertCoordinator.SLOW;

    if (settings.alertTod) {
      const plan = await this.planFor(settings, own);
      if (plan) {
        const reading = this.tod.update({ latitude: own.latitude, longitude: own.longitude, altitudeFt: own.altitudeFt, groundSpeedKt: own.groundSpeedKt, onGround: own.onGround }, plan, settings.todDistanceNm);
        if (reading.distanceNm !== null) {
          notes.push(reading.distanceNm > 0 ? `TOD in ${Math.round(reading.distanceNm)} NM` : 'past TOD');
          if (reading.alert) alerts.push({ type: 'tod', distanceNm: reading.distanceNm, destination: plan.destination });
          if (reading.distanceNm > settings.todDistanceNm) {
            // Look more often as the alert distance gets close.
            const speed = Math.max(own.groundSpeedKt ?? 450, 100);
            const seconds = Math.trunc(((reading.distanceNm - settings.todDistanceNm) / speed) * 3600);
            next = Math.min(Math.max(seconds, AlertCoordinator.FAST), next);
          }
        } else notes.push('TOD: waiting for take-off');
      } else { this.tod.reset(); notes.push('TOD: no destination known'); }
    }

    for (const network of watched) {
      const feed = feeds[network];
      if (!feed || !feed.controllersAvailable) continue;
      const inRange = controllersInRange(feed.controllers, own.latitude, own.longitude, settings.maxRangeNm);
      const announce = this.atc[network].update(`${callsign}|${settings.maxRangeNm}`, inRange.map((r) => r.controller.callsign), settings.alertEveryAtc, this.clock());
      if (announce.length) alerts.push({ type: 'atc', network, controllers: inRange.filter((r) => announce.includes(r.controller.callsign)) });
      notes.push(`${network} ATC: ${inRange.length}`);
    }
    return { alerts, status: `Alerts: ${notes.length ? notes.join(' • ') : 'on'}${failedText}`, nextSeconds: next, ownFound: true };
  }

  /** SimBrief's plan when it is for this callsign (and the destination you filed), else your network flight plan. */
  async planFor(settings, own) {
    const filed = own.arrival.trim().toUpperCase();
    const briefed = await this.simbriefFor(settings);
    if (briefed && briefed.callsign.toLowerCase() === settings.callsign.toLowerCase() && (!filed || filed === briefed.destination)) return briefed;
    if (filed.length !== 4) return null;
    let airport = null;
    try { airport = await this.findAirport(filed); } catch { airport = null; }
    if (!airport) return null;
    return { callsign: settings.callsign, destination: filed, destLat: airport.latitude, destLon: airport.longitude, destElevationFt: airport.elevationFt, cruiseAltitudeFt: own.plannedAltitudeFt, route: [], todIndex: -1 };
  }

  async simbriefFor(settings) {
    const id = settings.simbriefId.trim();
    if (!id) return null;
    const now = this.clock();
    if (id !== this.simbriefId || settings.callsign !== this.simbriefCallsign || now - this.simbriefAt > 15 * 60000) {
      if (id !== this.simbriefId || settings.callsign !== this.simbriefCallsign) this.simbriefPlan = null;
      this.simbriefId = id; this.simbriefCallsign = settings.callsign; this.simbriefAt = now;
      // On a failure keep the plan we had; try again later.
      try { const plan = await this.fetchSimbriefPlan(id); if (plan) this.simbriefPlan = plan; } catch { /* keep */ }
    }
    return this.simbriefPlan;
  }
}

/** "BAW123" gives { airline: 'BAW', number: '123' }; registrations and other callsigns give null. */
export function parseFlight(callsign) {
  const m = /^([A-Z]{3})(\d{1,4}[A-Z]{0,2})$/.exec(String(callsign).trim().toUpperCase());
  return m ? { airline: m[1], number: m[2] } : null;
}

/** The hue (0-359) of the badge shown when an airline has no logo; same rule as the Android and Windows apps. */
export const badgeHue = (airline) => [...airline].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 0);
