// Saved pilot names and backup files, with no browser parts, so they also run in Node for the tests.
// The Android, Windows and web apps write the same backup format and read each other's files (also the older
// Windows files, which differ in capitals and in some names): keep the three in step.
import { LIMITS, SORTS, normalizeCallsign, normalizeIcao } from './core.js';

const MARKER = 'FSAircraftRadar backup';
const FORMAT = 1;
export const NETWORKS = ['VATSIM', 'IVAO'];
const MAX_NAME_LENGTH = 60;

// ---------- Saved names: a list of { network, id, name } ----------

/** VATSIM CIDs have up to 7 digits, IVAO VIDs up to 6; null when it is not one. */
export function parseId(network, text) {
  const t = String(text ?? '').trim();
  return new RegExp(`^\\d{1,${network === 'VATSIM' ? 7 : 6}}$`).test(t) && Number(t) > 0 ? Number(t) : null;
}
/** The name without stray spaces, or null if nothing is left. */
export const cleanSavedName = (name) => (typeof name === 'string' ? name.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME_LENGTH).trimEnd() || null : null);

/** The list with the name saved (or changed); null when the ID or the name is not valid. */
export function withName(names, network, idText, name) {
  const id = parseId(network, idText), clean = cleanSavedName(name);
  if (!NETWORKS.includes(network) || id === null || !clean) return null;
  return sortNames([...withoutName(names, network, id), { network, id, name: clean }]);
}
export const withoutName = (names, network, id) => names.filter((n) => n.network !== network || n.id !== id);
const sortNames = (names) => names.sort((a, b) => NETWORKS.indexOf(a.network) - NETWORKS.indexOf(b.network) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id - b.id);

/** Entries that are not valid are skipped; the last one of an ID wins. */
export function readNames(list) {
  const byId = new Map();
  for (const o of Array.isArray(list) ? list : []) {
    const network = NETWORKS.find((n) => plain(n) === word(o, 'network'));
    const id = network ? parseId(network, value(o, 'id')) : null, name = cleanSavedName(value(o, 'name'));
    if (id !== null && name) byId.set(network + id, { network, id, name });
  }
  return sortNames([...byId.values()]);
}

/** { userId: name } of one network, for the lists. */
export const namesOf = (names, network) => Object.fromEntries(names.filter((n) => n.network === network).map((n) => [n.id, n.name]));

// ---------- Reading: any capitals in the keys, undefined for a missing value ----------

function value(o, ...keys) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return undefined;
  for (const key of keys) for (const k of Object.keys(o)) if (k.toLowerCase() === key.toLowerCase()) return o[k];
  return undefined;
}
/** "Aircraft type", "AircraftType" and "AIRCRAFT_TYPE" are the same word. */
const plain = (t) => t.replace(/[^a-z0-9]/gi, '').toLowerCase();
const word = (o, ...keys) => { const v = value(o, ...keys); return typeof v === 'string' ? plain(v) : undefined; };

// ---------- Backup ----------

const soundOut = (s) => ({ kind: s.kind === 'tone' ? 'TONE' : 'DEFAULT', file: '', fileTitle: '', toneHz: s.toneHz, times: s.times });

/** scope: 'everything', 'settings' or 'names'. Your own IVAO API key is never written. */
export function createBackup(s, names, scope) {
  const doc = { app: MARKER, format: FORMAT };
  if (scope !== 'names') {
    doc.settings = {
      callsign: s.callsign, themeMode: s.theme.toUpperCase(), viewMode: s.viewMode.toUpperCase(),
      referenceMode: s.referenceMode === 'airport' ? 'AIRPORT' : 'MY_CALLSIGN', airportIcao: s.airportIcao,
      maxAircraft: s.maxAircraft, maxRangeNm: s.maxRangeNm, simbriefId: s.simbriefId,
      autoRefresh: s.autoRefresh, autoRefreshSec: s.autoRefreshSec, autoSimbrief: s.autoSimbrief ?? null,
      network: s.network, defaultSort: s.defaultSort.toUpperCase().replace(' ', '_'),
      alertTod: s.alertTod, todDistanceNm: s.todDistanceNm, alertAtcVatsim: s.alertAtcVatsim, alertAtcIvao: s.alertAtcIvao,
      alertEveryAtc: s.alertEveryAtc, todSound: soundOut(s.todSound), atcSound: soundOut(s.atcSound),
      keepAwake: s.keepAwake, // only the web version has this; the others skip it
    };
  }
  if (scope !== 'settings') doc.names = names.map(({ network, id, name }) => ({ network, id, name }));
  return JSON.stringify(doc, null, 2);
}

/** { settings, names }: either is null when the file lacks it. Settings are as written: applyBackup picks what fits. */
export function parseBackup(text) {
  let doc;
  try { doc = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch { doc = null; }
  if (value(doc, 'app') !== MARKER) throw new Error('This is not a backup file of this app.');
  if (value(doc, 'format') !== FORMAT) throw new Error('This backup was made by a newer version of the app.');
  const s = value(doc, 'settings'), list = value(doc, 'names');
  const settings = s && typeof s === 'object' && !Array.isArray(s) ? s : null;
  let names = Array.isArray(list) ? readNames(list) : null;
  if (names && !names.length && list.length) names = null; // nothing usable: the saved names are not wiped for it
  if (!settings && !names) throw new Error('This backup holds no settings and no saved names.');
  return { settings, names };
}

/** `current` with the settings of a backup that this app can use; everything else stays as it is, the IVAO key too. */
export function applyBackup(restored, current) {
  const next = { ...current };
  const take = (key, v) => { if (v !== undefined) next[key] = v; };
  const text = (key) => { const v = value(restored, key); return typeof v === 'string' ? v : undefined; };
  const bool = (key) => { const v = value(restored, key); return typeof v === 'boolean' ? v : undefined; };
  const int = (o, key, min, max) => { const v = value(o, key); return typeof v === 'number' ? Math.min(Math.max(Math.trunc(v), min), max) : undefined; };
  const oneOf = (list, w) => (w === undefined ? undefined : list.find((x) => plain(x) === w));
  const sound = (key) => {
    const o = value(restored, key), cur = current[key];
    if (!o || typeof o !== 'object') return undefined;
    const times = value(o, 'times');
    // A sound file ("file") can't be played here: the sound chosen here is kept.
    const kind = { default: 'builtIn', builtin: 'builtIn', tone: 'tone' }[word(o, 'kind')] ?? cur.kind;
    return { ...cur, kind, toneHz: int(o, 'toneHz', LIMITS.minTone, LIMITS.maxTone) ?? cur.toneHz, times: LIMITS.soundTimes.includes(times) ? times : cur.times };
  };

  const callsign = text('callsign'), icao = text('airportIcao');
  take('callsign', callsign === undefined ? undefined : normalizeCallsign(callsign));
  take('airportIcao', icao === undefined ? undefined : normalizeIcao(icao));
  take('simbriefId', text('simbriefId')?.trim());
  take('theme', oneOf(['system', 'light', 'dark'], word(restored, 'themeMode', 'theme')));
  take('viewMode', oneOf(['list', 'map'], word(restored, 'viewMode', 'view')));
  take('referenceMode', { mycallsign: 'callsign', callsign: 'callsign', airport: 'airport' }[word(restored, 'referenceMode', 'mode')]);
  take('network', oneOf(NETWORKS, word(restored, 'network')));
  take('defaultSort', oneOf(SORTS, word(restored, 'defaultSort')));
  take('maxAircraft', int(restored, 'maxAircraft', 1, LIMITS.maxAircraft));
  take('maxRangeNm', int(restored, 'maxRangeNm', LIMITS.rangeMin, LIMITS.rangeMax));
  take('autoRefreshSec', int(restored, 'autoRefreshSec', LIMITS.refreshMin, LIMITS.refreshMax));
  const tod = value(restored, 'todDistanceNm');
  take('todDistanceNm', LIMITS.todDistances.includes(tod) ? tod : undefined);
  for (const key of ['autoRefresh', 'alertTod', 'alertAtcVatsim', 'alertAtcIvao', 'alertEveryAtc', 'keepAwake']) take(key, bool(key));
  // null in the file: never chosen there, so it follows the SimBrief ID.
  take('autoSimbrief', value(restored, 'autoSimbrief') === null ? null : bool('autoSimbrief'));
  take('todSound', sound('todSound'));
  take('atcSound', sound('atcSound'));
  return next;
}
