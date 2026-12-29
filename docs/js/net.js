// Downloads (browser only). The parsing is in core.js.
import * as core from './core.js';

async function getJson(url, headers = {}, { allowError = false } = {}) {
  const r = await fetch(url, { headers, cache: 'no-store' });
  let body = null;
  try { body = await r.json(); } catch { body = null; }
  if (!r.ok && !allowError) { const e = new Error(`HTTP ${r.status}`); e.status = r.status; throw e; }
  return { status: r.status, ok: r.ok, body };
}

export async function fetchVatsim() {
  let root;
  try { root = (await getJson('https://data.vatsim.net/v3/vatsim-data.json')).body; }
  catch (e) { throw new Error(e.status ? `VATSIM returned ${e.message}` : 'Could not reach VATSIM'); }
  if (!root || typeof root !== 'object') throw new Error('VATSIM returned unreadable data');
  const aircraft = core.parseVatsimPilots(root);
  // Controller positions are only in a second feed; without it there are just no controllers.
  let controllers = [], available = false;
  try {
    const t = await getJson('https://data.vatsim.net/v3/transceivers-data.json');
    controllers = core.parseVatsimControllers(root, core.parseTransceivers(t.body));
    available = true;
  } catch { /* leave empty */ }
  return { aircraft, controllers, controllersAvailable: available };
}

export async function fetchIvao() {
  let root;
  try { root = (await getJson('https://api.ivao.aero/v2/tracker/whazzup')).body; }
  catch (e) { throw new Error(e.status ? `IVAO returned ${e.message}` : 'Could not reach IVAO'); }
  const clients = root && root.clients;
  if (!clients || typeof clients !== 'object') throw new Error('IVAO returned unreadable data');
  return { aircraft: core.parseIvaoPilots(clients), controllers: core.parseIvaoControllers(clients), controllersAvailable: true };
}

export const fetchFeed = (network) => (network === 'VATSIM' ? fetchVatsim() : fetchIvao());

export class IvaoAuthError extends Error {}

/** For the log-in (login.js): any HTTP answer comes back as { status, ok, body }; it throws only when IVAO is not reached. */
export const ivaoGet = (url, headers) => getJson(url, headers, { allowError: true });
export async function ivaoPost(url, fields) {
  const r = await fetch(url, { method: 'POST', body: new URLSearchParams(fields), cache: 'no-store', referrerPolicy: 'no-referrer' });
  let body = null;
  try { body = await r.json(); } catch { body = null; }
  return { status: r.status, ok: r.ok, body };
}

/**
 * Best-effort name lookup with the IVAO log-in (`ask` from login.js). Throws IvaoAuthError if the log-in is not
 * accepted; a refusal for one member (403) only means there is no name to show.
 */
export async function fetchIvaoName(userId, sessionId, ask) {
  let realName = null;
  const full = (o) => { if (!o) return null; const t = `${o.firstName ?? ''} ${o.lastName ?? ''}`.trim(); return t || null; };
  if (sessionId) {
    const s = await ask(`https://api.ivao.aero/v2/tracker/sessions/${sessionId}`);
    if (s.status === 401) throw new IvaoAuthError();
    if (s.ok && s.body) realName = full(s.body.user);
  }
  const u = await ask(`https://api.ivao.aero/v2/users/${userId}`);
  if (u.status === 401) throw new IvaoAuthError();
  let nickname = null;
  if (u.ok && u.body) {
    if (!realName) realName = full(u.body);
    const nick = typeof u.body.publicNickname === 'string' ? u.body.publicNickname.trim() : '';
    if (nick && !/^User \d+$/.test(nick)) nickname = nick;
  }
  return core.combineNames(realName, nickname);
}

async function simbriefRoot(userIdOrName) {
  const key = /^\d+$/.test(userIdOrName) ? 'userid' : 'username';
  // Unknown users get HTTP 400 with a JSON body describing the error, so parse before checking the code.
  const r = await getJson(`https://www.simbrief.com/api/xml.fetcher.php?${key}=${encodeURIComponent(userIdOrName)}&json=v2`, {}, { allowError: true });
  if (!r.body) throw new Error(`SimBrief returned HTTP ${r.status} with no data`);
  return r.body;
}
export const fetchSimbriefCallsign = async (id) => core.parseSimbriefCallsign(await simbriefRoot(id));
export const fetchSimbriefPlan = async (id) => core.parseSimbriefPlan(await simbriefRoot(id));

// ---------- Airports: downloaded once (about 12 MB), kept on the phone in a compact form ----------

const DB = 'fsar', STORE = 'kv', KEY = 'airports-v2';
const idb = () => new Promise((resolve, reject) => {
  const req = indexedDB.open(DB, 1);
  req.onupgradeneeded = () => req.result.createObjectStore(STORE);
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
const idbGet = async (k) => { const db = await idb(); return new Promise((res, rej) => { const r = db.transaction(STORE).objectStore(STORE).get(k); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); };
const idbPut = async (k, v) => { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); };

let airportIndex = null, airportLoading = null;

function readCompact(text) {
  const map = new Map();
  for (const line of text.split('\n')) {
    const p = line.split('\t');
    if (p.length < 4) continue;
    const lat = Number(p[1]), lon = Number(p[2]);
    if (isNaN(lat) || isNaN(lon) || map.has(p[0])) continue;
    map.set(p[0], { icao: p[0], name: p[4] ?? '', latitude: lat, longitude: lon, elevationFt: parseInt(p[3], 10) || 0 });
  }
  return map;
}

async function loadAirports() {
  let text = null;
  try { text = await idbGet(KEY); } catch { text = null; }
  if (!text) {
    let csv;
    try {
      const r = await fetch('https://davidmegginson.github.io/ourairports-data/airports.csv');
      if (!r.ok) throw new Error(`Airport data download failed (HTTP ${r.status})`);
      csv = await r.text();
    } catch (e) { throw new Error(e.message?.startsWith('Airport') ? e.message : 'Could not download the airport list'); }
    const list = core.parseOurAirports(csv);
    text = list.map((a) => `${a.icao}\t${a.latitude}\t${a.longitude}\t${a.elevationFt}\t${a.name.replace(/[\t\r\n]+/g, ' ')}`).join('\n');
    try { await idbPut(KEY, text); } catch { /* still usable this time */ }
  }
  const map = readCompact(text);
  if (!map.size) throw new Error('Airport data was empty, try again');
  return map;
}

/** Null if the code is unknown. Downloads the airport list the first time. */
export async function findAirport(icao) {
  if (!airportIndex) {
    airportLoading = airportLoading || loadAirports().finally(() => { airportLoading = null; });
    airportIndex = await airportLoading;
  }
  return airportIndex.get(String(icao).trim().toUpperCase()) ?? null;
}
