import * as core from './core.js';
import * as net from './net.js';
import * as audio from './audio.js';
import * as backup from './backup.js';
import { createLogin, redirectFor } from './login.js';
import { VERSION, CHANGELOG } from './version.js';

const L = window.L;
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SETTINGS_KEY = 'fsar-settings-v1';
const NAMES_KEY = 'fsar-names-v1';

// ---------- State ----------
let settings;
try { settings = core.mergeSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY))); } catch { settings = core.mergeSettings(null); }
let savedNames; // [{ network, id, name }]
try { savedNames = backup.readNames(JSON.parse(localStorage.getItem(NAMES_KEY))); } catch { savedNames = []; }
let sortOption = settings.defaultSort;
let subView = 'Aircraft';
// Wide window: list and map side by side. Narrower: one at a time, as chosen with List / Map (the choice is kept).
const splitMq = window.matchMedia('(min-width: 1400px)');
const isSplit = () => splitMq.matches;
const showMap = () => isSplit() || settings.viewMode === 'map';
const mapOpts = { allRoutes: false, showAtc: true };
const st = {
  loading: false, error: null, lastUpdated: null, simbriefBusy: false,
  feed: [], controllerFeed: [], airport: null, lists: { rows: [], controllers: [], source: 'none', reference: null, ownAircraft: null, ownRow: null },
  ivaoNames: {}, failedNames: new Set(), routeAirports: {}, selected: null,
  alertStatus: null, soundPlaying: false,
};
// The optional IVAO log-in: only names on IVAO need it.
const ivao = createLogin({
  storage: { // read each time: a browser that blocks storage must not stop the page
    getItem: (k) => localStorage.getItem(k), setItem: (k, v) => localStorage.setItem(k, v), removeItem: (k) => localStorage.removeItem(k),
  }, get: net.ivaoGet, post: net.ivaoPost,
  lock: (work) => (navigator.locks ? navigator.locks.request('fsar-ivao-login', work) : work()),
});
const IVAO_WHY = `Why log in? IVAO gives the names of its members only to people who are logged in. With your own IVAO account the app shows, for pilots and ATC on IVAO:
  <br>• their nickname, if they set one<br>• their real name, if they share it<br>Without it you see their VID. Everything else works without a log-in, and VATSIM never needs one.
  <br>IVAO's own page asks for your password; this page never sees it. The log-in is kept in this browser only.`;
async function logInToIvao() {
  try { location.assign(await ivao.begin(redirectFor(location.hostname))); } catch (e) { toast(e.message || 'Could not open the log-in.'); }
}
function logOutOfIvao() {
  const done = ivao.logOut(); // forgotten here at once; IVAO is told in the background
  st.ivaoNames = {}; st.failedNames.clear();
  rebuild(false);
  return done;
}
/** Back from IVAO's page: its answer is in the address, and leaves it straight away. */
async function finishIvaoLogIn() {
  const search = location.search;
  if (!/[?&]state=/.test(search)) return;
  history.replaceState(null, '', location.pathname);
  const result = await ivao.finish(search, redirectFor(location.hostname));
  if (!result) return;
  if (!result.problem) setSetting({ ivaoNoteHidden: false }); // so that a log-in that ends later is noticed
  toast(result.problem || `Logged in to IVAO as ${ivao.user().label}.`);
}

let loadSeq = 0, lastAttempt = 0, started = false;

function save() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* storage full or blocked */ } }
function setSetting(patch) { settings = { ...settings, ...patch }; save(); applyTheme(); }
function setNames(names) {
  savedNames = names;
  try { localStorage.setItem(NAMES_KEY, JSON.stringify(names)); } catch { /* storage full or blocked */ }
}
function applyTheme() { document.documentElement.dataset.theme = settings.theme; }

function toast(text, ms = 4000) {
  const t = $('#toast'); t.textContent = text; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, ms);
}

const canLoad = () => (settings.referenceMode === 'callsign' ? !!settings.callsign : settings.airportIcao.length === 4);
const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
const standalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;

// ---------- Layout ----------
function buildShell() {
  $('#app').innerHTML = `
  <header class="top"><h1>FS Aircraft Radar</h1>
    <button class="icon-btn" id="btnAbout" aria-label="About">ⓘ</button>
    <button class="icon-btn" id="btnSettings" aria-label="Settings">⚙</button></header>
  <div id="tip"></div>
  <div id="alertbar"></div>
  <div class="layout">
   <aside class="controls">
    <div class="row"><div class="seg" id="segRef"><button data-v="callsign">Callsign</button><button data-v="airport">Closest Airport</button></div></div>
    <div class="row"><input type="text" id="inRef" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false">
      <button class="ghost" id="btnSimbrief">SimBrief</button></div>
    <div class="row"><div class="seg" id="segNet"><button data-v="VATSIM">VATSIM</button><button data-v="IVAO">IVAO</button></div></div>
    <div id="ivaoNote"></div>
    <div class="slider"><label for="rngMax"><span>Nearest aircraft to show</span><span class="val" id="valMax"></span></label>
      <input type="range" id="rngMax" min="1" max="${core.LIMITS.maxAircraft}" step="1"></div>
    <div class="slider"><label for="rngRange"><span>Maximum range</span><span class="val" id="valRange"></span></label>
      <input type="range" id="rngRange" min="${core.LIMITS.rangeMin}" max="${core.LIMITS.rangeMax}" step="${core.LIMITS.rangeStep}"></div>
    <label class="check"><input type="checkbox" id="chkAuto"><span id="txtAuto"></span></label>
    <div class="box"><h3>Alerts</h3>
      <div class="row"><label class="check grow"><input type="checkbox" id="chkTod"><span>Top of descent</span></label>
        <select id="selTod" aria-label="Alert distance before top of descent">${optionHtml(core.LIMITS.todDistances, settings.todDistanceNm, (v) => `${v} NM`)}</select></div>
      <label class="check"><input type="checkbox" id="chkAtcV"><span>ATC on VATSIM</span></label>
      <label class="check"><input type="checkbox" id="chkAtcI"><span>ATC on IVAO</span></label>
      <label class="check"><input type="checkbox" id="chkEvery"><span>Alert for every new ATC, not only the first</span></label>
      <div class="hint" id="alertStatus"></div></div>
    <div class="row"><select id="selSort" aria-label="Sort by"></select>
      <button class="primary" id="btnScan"></button></div>
    <div class="status" id="status"></div>
   </aside>
   <section class="results">
    <div class="rtabs"><div class="seg" id="segView"><button data-v="list">List</button><button data-v="map">Map</button></div>
      <div class="seg" id="segSub"><button data-v="Aircraft">Aircraft</button><button data-v="ATC">ATC</button></div>
      <div class="opts" id="mapOpts"><label class="check"><input type="checkbox" id="chkRoutes"><span>All routes</span></label>
        <label class="check"><input type="checkbox" id="chkMapAtc"><span>ATC</span></label></div></div>
    <main id="content"></main><div id="mapPane"></div>
   </section>
  </div>`;
  $('#selSort').innerHTML = core.SORTS.map((s) => `<option>${s}</option>`).join('');

  // Quick settings: the same values as in Settings
  const onSlider = (id, key) => {
    $(id).addEventListener('input', (e) => { setSetting({ [key]: Number(e.target.value) }); syncUi(); });
    $(id).addEventListener('change', () => rebuild(false));
  };
  onSlider('#rngMax', 'maxAircraft');
  onSlider('#rngRange', 'maxRangeNm');
  const onCheck = (id, key, alerts) => $(id).addEventListener('change', (e) => { setSetting({ [key]: e.target.checked }); syncUi(); if (alerts) restartAlerts(); });
  onCheck('#chkAuto', 'autoRefresh');
  onCheck('#chkTod', 'alertTod', true);
  onCheck('#chkAtcV', 'alertAtcVatsim', true);
  onCheck('#chkAtcI', 'alertAtcIvao', true);
  onCheck('#chkEvery', 'alertEveryAtc', true);
  $('#selTod').addEventListener('change', (e) => { setSetting({ todDistanceNm: Number(e.target.value) }); restartAlerts(); });
  $('#chkRoutes').addEventListener('change', (e) => { mapOpts.allRoutes = e.target.checked; if (mapOpts.allRoutes) loadAllRoutes(); drawMap(false); });
  $('#chkMapAtc').addEventListener('change', (e) => { mapOpts.showAtc = e.target.checked; drawMap(false); });

  const seg = (id, fn) => $(id).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) fn(b.dataset.v); });
  seg('#segRef', setReferenceMode);
  seg('#segNet', setNetwork);
  seg('#segView', (v) => { setSetting({ viewMode: v }); syncUi(); renderContent(); });
  seg('#segSub', (v) => { subView = v; syncUi(); renderContent(); });
  $('#selSort').addEventListener('change', (e) => { sortOption = e.target.value; rebuild(false); });
  $('#btnScan').addEventListener('click', () => { audio.unlockAudio(); st.lastUpdated ? refresh() : loadWithAutoSimbrief(); });
  $('#btnSimbrief').addEventListener('click', () => fetchCallsignFromSimbrief(false));
  $('#inRef').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.target.blur(); } });
  $('#inRef').addEventListener('change', (e) => {
    if (settings.referenceMode === 'callsign') { setSetting({ callsign: core.normalizeCallsign(e.target.value) }); }
    else setSetting({ airportIcao: core.normalizeIcao(e.target.value) });
    st.lists = { rows: [], controllers: [], source: 'none', reference: null, ownAircraft: null, ownRow: null };
    syncUi();
    if (canLoad()) refresh(); else renderContent();
    restartAlerts();
  });
  $('#btnSettings').addEventListener('click', openSettings);
  $('#btnAbout').addEventListener('click', openAbout);
}

splitMq.addEventListener('change', () => { syncUi(); renderContent(); });

/** Why an IVAO log-in; only while IVAO is chosen and nobody is logged in. */
function syncIvaoNote() {
  const box = $('#ivaoNote'), u = ivao.user();
  const kind = settings.network !== 'IVAO' || settings.ivaoNoteHidden || (u && !u.ended) ? '' : u ? 'ended' : 'why';
  if (box.dataset.kind === kind) return;
  box.dataset.kind = kind;
  if (!kind) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="box" style="padding-top:10px"><div class="hint">${kind === 'ended' ? 'Your IVAO log-in has ended. Log in again to see names on IVAO.'
    : 'Log in to IVAO to see the names of pilots and ATC. Without it you see their VID; everything else works.'}</div>
    <div class="btns"><button class="ghost" id="btnNoteIn">Log in with IVAO</button><button class="ghost" id="btnNoteHide">Hide</button></div></div>`;
  $('#btnNoteIn').addEventListener('click', logInToIvao);
  $('#btnNoteHide').addEventListener('click', () => { setSetting({ ivaoNoteHidden: true }); syncIvaoNote(); });
}

function syncUi() {
  syncIvaoNote();
  const pressed = (id, v) => document.querySelectorAll(`${id} button`).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
  pressed('#segRef', settings.referenceMode); pressed('#segNet', settings.network); pressed('#segView', settings.viewMode); $('#segView').style.display = isSplit() ? 'none' : ''; pressed('#segSub', subView);
  const inp = $('#inRef'), cs = settings.referenceMode === 'callsign';
  if (document.activeElement !== inp) inp.value = cs ? settings.callsign : settings.airportIcao;
  inp.placeholder = cs ? 'Your callsign (e.g. PAL123)' : 'Airport ICAO code (e.g. RPLL)';
  inp.maxLength = cs ? 12 : 4;
  $('#btnSimbrief').hidden = !cs; $('#btnSimbrief').disabled = st.simbriefBusy;
  $('#btnSimbrief').textContent = st.simbriefBusy ? 'Fetching…' : 'From SimBrief';
  $('#btnScan').disabled = !canLoad() || st.loading;
  $('#btnScan').textContent = st.loading ? 'Loading…' : st.lastUpdated ? 'Refresh' : 'Scan';
  $('#segSub').style.display = isSplit() || settings.viewMode === 'list' ? '' : 'none';
  $('#mapOpts').style.display = showMap() ? '' : 'none';
  $('#chkRoutes').checked = mapOpts.allRoutes; $('#chkMapAtc').checked = mapOpts.showAtc;
  $('#selSort').style.display = (isSplit() || settings.viewMode === 'list') && subView === 'Aircraft' ? '' : 'none';
  $('#selSort').value = sortOption;
  $('#rngMax').value = settings.maxAircraft; $('#valMax').textContent = settings.maxAircraft;
  $('#rngRange').value = settings.maxRangeNm; $('#valRange').textContent = `${settings.maxRangeNm} NM`;
  $('#chkAuto').checked = settings.autoRefresh;
  $('#txtAuto').textContent = `Auto refresh (every ${core.formatInterval(settings.autoRefreshSec)})`;
  $('#chkTod').checked = settings.alertTod; $('#selTod').value = settings.todDistanceNm; $('#selTod').disabled = !settings.alertTod;
  $('#chkAtcV').checked = settings.alertAtcVatsim; $('#chkAtcI').checked = settings.alertAtcIvao;
  $('#chkEvery').checked = settings.alertEveryAtc; $('#chkEvery').disabled = !(settings.alertAtcVatsim || settings.alertAtcIvao);
  $('#alertStatus').textContent = st.alertStatus ?? '';
  $('#alertStatus').style.display = st.alertStatus ? '' : 'none';
  document.querySelector('#segSub button[data-v="ATC"]').textContent = `ATC${st.lists.controllers.length ? ` (${st.lists.controllers.length})` : ''}`;
  document.querySelector('#segSub button[data-v="Aircraft"]').textContent = `Aircraft${st.lists.rows.length ? ` (${st.lists.rows.length})` : ''}`;

  let status = '';
  if (st.loading) status = '<span class="spinner"></span>Loading…';
  if (st.error) status = `<span class="err">${esc(st.error)}</span>`;
  else if (st.lastUpdated && !st.loading) {
    const t = st.lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const ref = st.lists.source === 'ownAircraft' ? 'around your aircraft' : st.lists.source === 'airport' ? `around ${esc(st.airport?.icao)} ${esc(st.airport?.name)}` : '';
    status = `Updated ${t} ${ref}`;
  }
  // Your own aircraft: callsign and name (saved name, else the network's, else the CID/VID)
  const mine = st.lists.ownRow;
  if (mine) status = `<div class="card own"><div class="l1"><span class="sub">You</span>${nameLine(mine.aircraft.callsign, mine)}</div></div>${status}`;
  $('#status').innerHTML = status;

  const bar = $('#alertbar');
  if (st.soundPlaying) {
    bar.innerHTML = `<div class="alertbar"><span>${esc(st.alertStatus ?? 'Alert')}</span><button class="primary" id="btnStop">Stop sound</button></div>`;
    const stop = $('#btnStop'); if (stop) stop.addEventListener('click', () => audio.stop());
  } else bar.innerHTML = '';

  const tip = $('#tip');
  if (isIos && !standalone && !localStorage.getItem('fsar-tip-hidden')) {
    tip.innerHTML = `<div class="tip"><span>Install: tap the Share button in Safari, then “Add to Home Screen”.</span><button class="ghost" id="btnTip">OK</button></div>`;
    $('#btnTip').addEventListener('click', () => { localStorage.setItem('fsar-tip-hidden', '1'); tip.innerHTML = ''; });
  } else tip.innerHTML = '';
}

// ---------- Content ----------
let map = null, layers = null, mapKey = '';

function renderContent() {
  const c = $('#content');
  const split = isSplit(), mapView = settings.viewMode === 'map' && !split;
  const host = split ? $('#mapPane') : c;
  c.classList.toggle('map', mapView);
  // The map moves between its two homes when the window size changes: rebuild it there.
  if (map && map.getContainer().parentElement !== host) { map.remove(); map = null; layers = null; mapKey = ''; }
  if (!split) $('#mapPane').innerHTML = '';
  if (mapView) { renderMap(host); return; }
  if (!split && map) { map.remove(); map = null; layers = null; mapKey = ''; }
  const body = (subView === 'Aircraft' ? aircraftHtml() : atcHtml());
  c.innerHTML = body;
  c.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', onAction));
  if (split) renderMap(host);
}

function emptyText() {
  if (!canLoad()) return settings.referenceMode === 'callsign' ? 'Enter your callsign, then tap Scan.' : 'Enter an airport ICAO code, then tap Scan.';
  if (st.loading && !st.lastUpdated) return '';
  if (!st.lastUpdated) return 'Tap Scan.';
  if (settings.referenceMode === 'callsign' && st.lists.source !== 'ownAircraft') return `${esc(settings.callsign)} is not online on ${settings.network}.`;
  return `Nothing within ${settings.maxRangeNm} NM.`;
}

function aircraftHtml() {
  if (!st.lists.rows.length) return `<div class="empty">${emptyText()}</div>`;
  return st.lists.rows.map((r) => {
    const a = r.aircraft;
    return `<div class="card"><div class="l1">${nameLine(a.callsign, r)}<span class="type">${esc(a.aircraftType || '—')}</span></div>
      <div class="l2"><span class="sub">${esc(core.aircraftLine(r))}</span><button class="ghost small" data-act="use" data-cs="${esc(a.callsign)}" title="Use as my callsign">Use</button></div></div>`;
  }).join('');
}

function atcHtml() {
  if (!st.lists.controllers.length) {
    if (st.lastUpdated && st.lists.reference && !st.controllersAvailable) return '<div class="empty">The controller list could not be loaded.</div>';
    return `<div class="empty">${st.lists.reference ? `No ATC within ${settings.maxRangeNm} NM.` : emptyText()}</div>`;
  }
  return st.lists.controllers.map((r, i) => {
    const c = r.controller;
    return `<div class="card"><div class="l1">${nameLine(c.callsign, r)}<span class="type">${esc(core.positionLabel(c.position))}</span></div>
      <div class="l2"><span class="sub">${esc(core.controllerLine(r))}</span><button class="ghost small" data-act="listen" data-i="${i}">Listen</button></div></div>`;
  }).join('');
}

const BOOKMARK = '<svg class="bm" viewBox="0 0 24 24" role="img" aria-label="Name saved in the app"><path fill="currentColor" d="M6 3h12v18l-6-4.5L6 21z"/></svg>';
/** "BAW123 · Maria Keller" (a bookmark marks a name you saved); a bare CID/VID in grey; only the callsign when nothing is known. */
function nameLine(callsign, { displayName, nameKnown, nameSaved }) {
  const who = displayName ? ` · <span class="${nameKnown ? 'nm' : 'nm id'}">${esc(displayName)}</span>${nameSaved ? BOOKMARK : ''}` : '';
  return `<span class="who">${logoImg(callsign, 'llogo')}<b>${esc(callsign)}</b>${who}</span>`;
}

function onAction(e) {
  const b = e.currentTarget, act = b.dataset.act;
  if (act === 'use') { useAsCallsign(b.dataset.cs); }
  if (act === 'listen') {
    const c = st.lists.controllers[Number(b.dataset.i)]?.controller; if (!c) return;
    const info = core.listenInfo(settings.network, c.callsign, c.frequency);
    if (info.url) window.open(info.url, '_blank', 'noopener');
    sheet('Listen', `<div class="group"><div class="field"><div>${esc(info.message)}</div></div></div>`);
  }
}

// ---------- Map ----------
const planeSvg = (color, rot) => `<svg viewBox="0 0 24 24" style="transform:rotate(${rot}deg)"><path fill="${color}" stroke="#000" stroke-width=".6" d="M12 1.5l1.7 7.3 8.3 4.7v2.2l-8.3-2.4-.5 5 2.3 1.7v1.6L12 20l-3.5 1.6v-1.6l2.3-1.7-.5-5L2 15.7v-2.2l8.3-4.7z"/></svg>`;

// Airline logos (FlightAware's public logo images, by ICAO code) on the map tags and in the list.
// A logo that does not exist is remembered; the callsign shows alone instead.
const logoUrl = (airline) => `https://www.flightaware.com/images/airline_logos/90p/${airline}.png`;
const logoMissing = new Set();
const badge = (airline) => `<span class="abadge" style="background:hsl(${core.badgeHue(airline)} 55% 38%)">${airline}</span>`;
// The airline's logo (transparent background) or, when it has none, a coloured badge with the airline code.
const logoImg = (callsign, cls) => {
  const f = core.parseFlight(callsign);
  if (!f) return '';
  return logoMissing.has(f.airline) ? badge(f.airline) : `<img class="${cls}" src="${logoUrl(f.airline)}" alt="" data-airline="${f.airline}">`;
};
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.dataset.airline) return;
  logoMissing.add(img.dataset.airline);
  img.insertAdjacentHTML('afterend', badge(img.dataset.airline));
  img.remove();
}, true);
// The aircraft's map tag: the logo (or badge) and the flight number; a registration shows as it is.
function flightTag(callsign) {
  const f = core.parseFlight(callsign);
  return `<span class="ftag">${f ? logoImg(callsign, '') : ''}<b>${esc(callsign)}</b></span>`;
}

function renderMap(c) {
  if (!map) {
    c.innerHTML = '<div id="map"></div>';
    map = L.map('map', { zoomControl: true, attributionControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
    layers = L.layerGroup().addTo(map);
    map.setView([14.5, 121], 6);
    map.on('popupopen', (ev) => {
      ev.popup.getElement().querySelectorAll('[data-pop]').forEach((b) => b.addEventListener('click', () => {
        if (b.dataset.pop === 'use') { map.closePopup(); useAsCallsign(b.dataset.cs); }
        if (b.dataset.pop === 'route') { st.selected = b.dataset.cs; loadRouteFor(st.lists.rows.find((r) => r.aircraft.callsign === st.selected)?.aircraft); drawMap(false); }
      }));
    });
  }
  drawMap(true);
  setTimeout(() => map && map.invalidateSize(), 50);
}

function routeLine(a, color) {
  const dep = st.routeAirports[a.departure], arr = st.routeAirports[a.arrival];
  if (!dep || !arr) return;
  const pts = core.greatCircle(dep.lat, dep.lon, arr.lat, arr.lon).map((p) => [p.lat, p.lon]);
  L.polyline(pts, { color, weight: 3, opacity: 0.8 }).addTo(layers);
}

function drawMap(fit) {
  if (!map) return;
  layers.clearLayers();
  const ref = st.lists.reference;
  let rangeCircle = null;
  const key = `${settings.callsign}|${settings.airportIcao}|${settings.referenceMode}|${settings.maxRangeNm}`;
  if (ref) {
    rangeCircle = L.circle([ref.lat, ref.lon], { radius: settings.maxRangeNm * 1852, color: '#1b79d1', weight: 1, fillOpacity: 0.04 }).addTo(layers);
    if (st.lists.source === 'airport') L.marker([ref.lat, ref.lon], { icon: L.divIcon({ className: '', html: `<div class="ap-pin">${esc(st.airport?.icao)}</div>` }) }).addTo(layers);
  }
  const own = st.lists.ownAircraft;
  if (own) {
    routeLine(own, '#d32f2f');
    L.marker([own.latitude, own.longitude], { icon: L.divIcon({ className: 'plane', html: planeSvg('#e53935', own.headingDeg), iconSize: [28, 28], iconAnchor: [14, 14] }), zIndexOffset: 1000 })
      .bindPopup(`<b>${esc(own.callsign)}</b> (you)<br>${esc(st.lists.ownRow.displayName)}<br>${esc(own.aircraftType)} · ${esc(core.routeText(own))}`).addTo(layers);
  }
  if (mapOpts.allRoutes) for (const r of st.lists.rows) routeLine(r.aircraft, '#7e9bb8');
  const sel = st.lists.rows.find((r) => r.aircraft.callsign === st.selected);
  if (sel) routeLine(sel.aircraft, '#fb8c00');
  for (const r of st.lists.rows) {
    const a = r.aircraft;
    const color = a.callsign === st.selected ? '#fb8c00' : '#1b79d1';
    const marker = L.marker([a.latitude, a.longitude], { icon: L.divIcon({ className: 'plane', html: planeSvg(color, a.headingDeg) + flightTag(a.callsign), iconSize: [28, 28], iconAnchor: [14, 14] }) });
    marker.bindPopup(`<b>${esc(a.callsign)}</b> ${esc(a.aircraftType)}<br>${esc(core.routeText(a))}<br>${esc(r.displayName)}<br>${a.altitudeFt.toLocaleString()} ft · ${r.distanceNm === null ? '' : r.distanceNm.toFixed(1) + ' NM'}
        <div class="acts"><button data-pop="route" data-cs="${esc(a.callsign)}">Route</button><button data-pop="use" data-cs="${esc(a.callsign)}">Use as callsign</button></div>`).addTo(layers);
  }
  for (const r of mapOpts.showAtc ? st.lists.controllers : []) {
    const c = r.controller, ctr = core.controllerCentre(c);
    L.marker([ctr.lat, ctr.lon], { icon: L.divIcon({ className: '', html: `<div class="atc-pin">${esc(c.callsign)}</div>` }) })
      .bindPopup(`<b>${esc(c.callsign)}</b><br>${esc(core.positionLabel(c.position))}${c.frequency === null ? '' : ` · ${c.frequency.toFixed(3)} MHz`}<br>${esc(r.displayName ?? '')}`).addTo(layers);
  }
  if (fit && rangeCircle && key !== mapKey) {
    mapKey = key;
    map.fitBounds(rangeCircle.getBounds(), { padding: [10, 10] });
  }
}

const routeBusy = new Set();
async function loadRouteFor(a) {
  if (!a) return;
  const codes = [a.departure, a.arrival].map((c) => c.trim().toUpperCase()).filter((c) => c && !st.routeAirports[c] && !routeBusy.has(c));
  for (const code of codes) {
    routeBusy.add(code);
    try { const ap = await net.findAirport(code); if (ap) st.routeAirports[code] = { lat: ap.latitude, lon: ap.longitude }; } catch { /* no route line */ }
    routeBusy.delete(code);
  }
  if (codes.length && showMap()) drawMap(false);
}

/** "All routes": look up the airports of every listed aircraft (each code once). */
async function loadAllRoutes() {
  for (const r of st.lists.rows) await loadRouteFor(r.aircraft);
}

// ---------- Actions ----------
function rebuild(resolveNames) {
  st.lists = core.buildLists({ ...settings, sort: sortOption }, st.feed, st.controllerFeed, st.airport, st.ivaoNames, backup.namesOf(savedNames, settings.network));
  syncUi(); renderContent();
  if (resolveNames && settings.network === 'IVAO') resolveIvaoNames();
  if (st.lists.ownAircraft) loadRouteFor(st.lists.ownAircraft);
  if (mapOpts.allRoutes) loadAllRoutes();
}

function setNetwork(n) {
  if (n === settings.network) return;
  setSetting({ network: n });
  st.feed = []; st.controllerFeed = []; st.lists = { rows: [], controllers: [], source: 'none', reference: null, ownAircraft: null, ownRow: null };
  st.error = null; st.lastUpdated = null; st.selected = null;
  syncUi(); renderContent();
  if (canLoad()) refresh();
  restartAlerts();
}

function setReferenceMode(m) {
  if (m === settings.referenceMode) return;
  loadSeq++; st.loading = false; st.simbriefBusy = false;
  setSetting({ referenceMode: m });
  st.lists = { rows: [], controllers: [], source: 'none', reference: null, ownAircraft: null, ownRow: null };
  st.airport = null; st.error = null; st.lastUpdated = null;
  syncUi(); renderContent();
  loadWithAutoSimbrief();
}

function useAsCallsign(cs) {
  const callsign = core.normalizeCallsign(cs);
  if (!callsign) return;
  loadSeq++; st.simbriefBusy = false;
  setSetting({ callsign, referenceMode: 'callsign' });
  st.airport = null; st.selected = null;
  rebuild(true); toast(`Callsign set to ${callsign}`);
  restartAlerts();
}

function loadWithAutoSimbrief() {
  if (settings.referenceMode === 'callsign' && core.autoFetchSimbrief(settings) && settings.simbriefId.trim()) fetchCallsignFromSimbrief(true);
  else refresh();
}

async function fetchCallsignFromSimbrief(auto) {
  const id = settings.simbriefId.trim();
  if (!id) { if (!auto) toast('Enter your SimBrief username or Pilot ID in Settings first.'); else refresh(); return; }
  st.simbriefBusy = true; syncUi();
  try {
    const cs = await net.fetchSimbriefCallsign(id);
    const changed = cs !== settings.callsign;
    setSetting({ callsign: cs }); st.simbriefBusy = false;
    if (!auto || changed) toast(`Callsign set to ${cs}`);
    syncUi(); refresh(); restartAlerts();
  } catch (e) {
    st.simbriefBusy = false;
    if (!auto) toast(e.message || 'SimBrief failed');
    syncUi(); if (auto) refresh();
  }
}

async function refresh() {
  if (!canLoad()) return;
  const seq = ++loadSeq;
  st.loading = true; st.error = null; lastAttempt = Date.now(); syncUi();
  const s = settings;
  try {
    let found = null;
    if (s.referenceMode === 'airport') {
      found = await net.findAirport(s.airportIcao);
      if (!found) throw new Error(`Unknown airport code ${s.airportIcao}.`);
    }
    const snap = await net.fetchFeed(s.network);
    if (seq !== loadSeq) return;
    st.feed = snap.aircraft; st.controllerFeed = snap.controllers; st.controllersAvailable = snap.controllersAvailable;
    st.airport = found; st.lastUpdated = new Date(); st.loading = false;
    rebuild(true);
  } catch (e) {
    if (seq !== loadSeq) return;
    st.loading = false; st.error = e.message || 'Could not load';
    syncUi();
  }
}

async function resolveIvaoNames() {
  if (!ivao.isLoggedIn()) return; // optional: without it the VIDs are shown
  const wanted = [...[st.lists.ownRow, ...st.lists.rows].filter(Boolean).map((r) => [r.aircraft.userId, r.aircraft.sessionId]), ...st.lists.controllers.map((r) => [r.controller.userId, r.controller.sessionId])];
  const seen = new Set(), todo = [];
  for (const [uid, sid] of wanted) {
    if (!uid || st.ivaoNames[uid] || st.failedNames.has(uid) || seen.has(uid)) continue;
    seen.add(uid); todo.push([uid, sid]);
  }
  if (!todo.length) return;
  try { if (!await ivao.token()) { syncUi(); return; } } catch { return; } // not reached to renew: the next refresh tries again
  let found = false, refused = false;
  for (let i = 0; i < todo.length && !refused && ivao.isLoggedIn(); i += 4) {
    const results = await Promise.all(todo.slice(i, i + 4).map(async ([uid, sid]) => {
      try { return [uid, await net.fetchIvaoName(uid, sid, ivao.ask), false]; }
      catch (e) { return [uid, null, e instanceof net.IvaoAuthError]; }
    }));
    if (!ivao.user()) return; // logged out meanwhile
    for (const [uid, name, rejected] of results) {
      if (rejected) refused = true;
      if (name) { st.ivaoNames[uid] = name; found = true; } else if (!rejected) st.failedNames.add(uid);
    }
  }
  if (found) rebuild(false);
  else if (refused) syncUi();
}

// ---------- Auto refresh ----------
setInterval(() => {
  if (!started || !settings.autoRefresh || !canLoad() || st.loading || document.hidden) return;
  const every = Math.min(Math.max(settings.autoRefreshSec, core.LIMITS.refreshMin), core.LIMITS.refreshMax) * 1000;
  if (Date.now() - lastAttempt >= every) refresh();
}, 2000);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (started && canLoad() && !st.loading && Date.now() - lastAttempt > 10000) refresh();
  updateWakeLock();
});

// ---------- Alerts (TOD, ATC): they run while the page is open ----------
const coordinator = new core.AlertCoordinator({
  fetchFeed: (n) => net.fetchFeed(n), findAirport: (i) => net.findAirport(i), fetchSimbriefPlan: (id) => net.fetchSimbriefPlan(id),
});
let alertRun = 0;
audio.onPlayingChanged((p) => { st.soundPlaying = p; syncUi(); });

function restartAlerts() {
  alertRun++;
  const run = alertRun;
  coordinator.resetAll();
  updateWakeLock();
  if (!core.settingsAlertsWanted(settings)) { st.alertStatus = null; syncUi(); return; }
  audio.askNotificationPermission();
  (async () => {
    while (run === alertRun) {
      let result;
      try { result = await coordinator.check(settings); } catch { result = { alerts: [], status: 'Alerts: could not check', nextSeconds: 60 }; }
      if (run !== alertRun) return;
      st.alertStatus = result.status; syncUi();
      for (const a of result.alerts) fire(a);
      await new Promise((r) => setTimeout(r, result.nextSeconds * 1000));
    }
  })();
}

function fire(alert) {
  if (alert.type === 'tod') {
    const text = alert.distanceNm > 0 ? `About ${Math.round(alert.distanceNm)} NM to your top of descent (to ${alert.destination}).` : `You are at your top of descent (to ${alert.destination}).`;
    audio.play(settings.todSound, 'tod'); audio.notify('Top of descent', text); toast('Top of descent: ' + text, 10000);
  } else {
    const names = alert.controllers.map((r) => r.controller.callsign + (r.controller.frequency === null ? '' : ` ${r.controller.frequency.toFixed(3)}`)).join(', ');
    audio.play(settings.atcSound, 'atc'); audio.notify(`${alert.network} ATC online`, names); toast(`${alert.network} ATC: ${names}`, 10000);
  }
}

function updateWakeLock() { audio.keepAwake(settings.keepAwake && core.settingsAlertsWanted(settings) && !document.hidden); }

// ---------- Sheets: Settings, About, Version changes ----------
function sheet(title, html, onClose) {
  const s = $('#sheet');
  s.innerHTML = `<div class="bar"><h2>${esc(title)}</h2><button class="icon-btn" id="sheetClose" aria-label="Close">✕</button></div><div class="body">${html}</div>`;
  s.hidden = false; s.scrollTop = 0;
  const close = () => { s.hidden = true; s.innerHTML = ''; if (onClose) onClose(); };
  $('#sheetClose').addEventListener('click', close);
  return { el: s, close };
}

const optionHtml = (list, cur, label = (x) => x) => list.map((v) => `<option value="${v}"${String(v) === String(cur) ? ' selected' : ''}>${esc(label(v))}</option>`).join('');

function soundFields(prefix, snd, label) {
  return `<div class="field"><label>${label} sound</label>
    <select data-k="${prefix}.kind"><option value="builtIn"${snd.kind === 'builtIn' ? ' selected' : ''}>Built-in</option><option value="tone"${snd.kind === 'tone' ? ' selected' : ''}>Tone (Hz)</option></select></div>
    <div class="field" ${snd.kind === 'tone' ? '' : 'hidden'} data-tone="${prefix}"><label>Tone: <span class="val">${snd.toneHz} Hz</span></label>
      <input type="range" min="${core.LIMITS.minTone}" max="${core.LIMITS.maxTone}" step="10" value="${snd.toneHz}" data-k="${prefix}.toneHz"></div>
    <div class="field"><label>Repeat</label><select data-k="${prefix}.times">${optionHtml(core.LIMITS.soundTimes, snd.times, core.soundTimesLabel)}</select></div>
    <div class="field"><button class="ghost" data-test="${prefix}">Test ${label} sound</button></div>`;
}

function ivaoStatus() {
  const u = ivao.user();
  if (!u) return 'Not logged in.';
  return u.ended ? `The log-in of ${esc(u.label)} has ended.` : `Logged in as ${esc(u.label)}.`;
}

function openSettings() {
  const s = settings;
  const html = `<div class="cols">
  <div class="group"><h3>Lists</h3>
    <div class="field"><label>Aircraft shown: <span class="val" data-val="maxAircraft">${s.maxAircraft}</span></label><input type="range" min="1" max="${core.LIMITS.maxAircraft}" step="1" value="${s.maxAircraft}" data-k="maxAircraft"></div>
    <div class="field"><label>Range: <span class="val" data-val="maxRangeNm">${s.maxRangeNm} NM</span></label><input type="range" min="${core.LIMITS.rangeMin}" max="${core.LIMITS.rangeMax}" step="${core.LIMITS.rangeStep}" value="${s.maxRangeNm}" data-k="maxRangeNm"></div>
    <div class="field"><label>Default sort</label><select data-k="defaultSort">${optionHtml(core.SORTS, s.defaultSort)}</select></div></div>
  <div class="group"><h3>Refresh</h3>
    <div class="field inline"><label>Auto refresh</label><input type="checkbox" data-k="autoRefresh" ${s.autoRefresh ? 'checked' : ''}></div>
    <div class="field"><label>Every: <span class="val" data-val="autoRefreshSec">${core.formatInterval(s.autoRefreshSec)}</span></label><input type="range" min="${core.LIMITS.refreshMin}" max="${core.LIMITS.refreshMax}" step="${core.LIMITS.refreshStep}" value="${s.autoRefreshSec}" data-k="autoRefreshSec"></div></div>
  <div class="group"><h3>SimBrief</h3>
    <div class="field"><label>Username or Pilot ID</label><input type="text" data-k="simbriefId" value="${esc(s.simbriefId)}" autocapitalize="off" autocorrect="off" spellcheck="false"><div class="hint">Used to fetch your callsign and flight plan (for the top-of-descent alert).</div></div>
    <div class="field inline"><label>Fetch callsign at start</label><input type="checkbox" data-k="autoSimbrief" ${core.autoFetchSimbrief(s) ? 'checked' : ''}></div></div>
  <div class="group"><h3>IVAO account (optional)</h3>
    <div class="field"><div>${ivaoStatus()}</div>
      <div class="btns">${ivao.isLoggedIn() ? '' : '<button class="primary" id="btnIvaoIn">Log in with IVAO</button>'}${ivao.user() ? '<button class="ghost" id="btnIvaoOut">Log out</button>' : ''}</div>
      <div class="hint">${IVAO_WHY}</div></div></div>
  <div class="group"><h3>Alerts (while this page is open)</h3>
    <div class="field inline"><label>Top of descent</label><input type="checkbox" data-k="alertTod" ${s.alertTod ? 'checked' : ''}></div>
    <div class="field"><label>Alert distance before TOD</label><select data-k="todDistanceNm">${optionHtml(core.LIMITS.todDistances, s.todDistanceNm, (v) => `${v} NM`)}</select></div>
    <div class="field inline"><label>VATSIM ATC online</label><input type="checkbox" data-k="alertAtcVatsim" ${s.alertAtcVatsim ? 'checked' : ''}></div>
    <div class="field inline"><label>IVAO ATC online</label><input type="checkbox" data-k="alertAtcIvao" ${s.alertAtcIvao ? 'checked' : ''}></div>
    <div class="field inline"><label>Every new controller</label><input type="checkbox" data-k="alertEveryAtc" ${s.alertEveryAtc ? 'checked' : ''}></div>
    <div class="field inline"><label>Keep the screen on</label><input type="checkbox" data-k="keepAwake" ${s.keepAwake ? 'checked' : ''}></div>
    <div class="field"><div class="hint">A web page cannot run with the screen off or the page closed. Keep it open (screen on) while you fly. Alerts need your callsign.</div></div>
    ${soundFields('todSound', s.todSound, 'TOD')}${soundFields('atcSound', s.atcSound, 'ATC')}</div>
  <div class="group"><h3>Appearance</h3>
    <div class="field"><label>Theme</label><select data-k="theme"><option value="system"${s.theme === 'system' ? ' selected' : ''}>Follow phone's theme</option><option value="light"${s.theme === 'light' ? ' selected' : ''}>Light</option><option value="dark"${s.theme === 'dark' ? ' selected' : ''}>Dark</option></select></div></div>
  <div class="group"><h3>Pilot names</h3>
    <div class="field"><button class="ghost" id="btnNames">Saved pilot names (${savedNames.length})</button><div class="hint">Shown before the name the network gives for a pilot or controller.</div></div></div>
  <div class="group"><h3>Backup and restore</h3>
    <div class="field"><div class="btns"><button class="ghost" id="btnBackup">Back up…</button><button class="ghost" id="btnRestore">Restore…</button></div>
      <input type="file" id="fileRestore" hidden>
      <div class="hint">Save your settings and saved names to a file, and put them back later or on another device: the Android, Windows and web versions read each other's backups. Restoring replaces what the app has now; settings this version does not have are skipped. Your IVAO log-in is not included.</div></div></div>
  <div class="group"><h3>About</h3>
    <div class="field"><button class="ghost" id="btnAbout2">About FS Aircraft Radar</button></div></div></div>`;
  const sh = sheet('Settings', html, () => { syncUi(); rebuild(false); restartAlerts(); });
  const el = sh.el;
  const labels = { maxRangeNm: (v) => `${v} NM`, autoRefreshSec: (v) => core.formatInterval(Number(v)) };
  el.querySelectorAll('[data-k]').forEach((inp) => {
    const handler = () => {
      const k = inp.dataset.k;
      let v = inp.type === 'checkbox' ? inp.checked : inp.type === 'range' || inp.tagName === 'SELECT' && /^\d+$/.test(inp.value) ? Number(inp.value) : inp.value;
      if (k === 'simbriefId') v = String(v).trim();
      if (k.includes('.')) {
        const [group, field] = k.split('.');
        setSetting({ [group]: { ...settings[group], [field]: v } });
        if (field === 'kind') { const t = el.querySelector(`[data-tone="${group}"]`); if (t) t.hidden = v !== 'tone'; }
        if (field === 'toneHz') inp.previousElementSibling.querySelector('.val').textContent = `${v} Hz`;
      } else setSetting({ [k]: v });
      if (k === 'maxAircraft' || k === 'maxRangeNm' || k === 'autoRefreshSec') { const out = el.querySelector(`[data-val="${k}"]`); if (out) out.textContent = (labels[k] ?? String)(v); }
      if (k === 'defaultSort') sortOption = v;
    };
    inp.addEventListener(inp.type === 'range' ? 'input' : 'change', handler);
  });
  el.querySelectorAll('[data-test]').forEach((b) => b.addEventListener('click', () => {
    const p = b.dataset.test; audio.play({ ...settings[p], times: 1 }, p === 'todSound' ? 'tod' : 'atc');
  }));
  $('#btnAbout2').addEventListener('click', openAbout);
  $('#btnIvaoIn')?.addEventListener('click', logInToIvao);
  $('#btnIvaoOut')?.addEventListener('click', () => { logOutOfIvao(); openSettings(); });
  $('#btnNames').addEventListener('click', () => openNames());
  $('#btnBackup').addEventListener('click', () => askScope('Back up', 'What do you want to back up?', true, true, saveBackup));
  $('#btnRestore').addEventListener('click', () => $('#fileRestore').click());
  $('#fileRestore').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    e.target.value = ''; // the same file can be chosen again
    let content;
    try { content = backup.parseBackup(await file.text()); } catch (err) { toast(err.message || 'Could not read the file.'); return; }
    askScope('Restore', 'What do you want to restore from this file? It replaces what the app has now.', !!content.settings, !!content.names, (scope) => restoreBackup(content, scope));
  });
}

// ---------- Saved names, backup and restore ----------
/** The sheets opened from Settings go back to it, with the values as they are now. */
const backToSettings = () => { rebuild(false); openSettings(); };

function openNames(edit = null) {
  const rows = savedNames.map((n, i) => `<div class="field nrow"><div class="nm"><div>${esc(n.name)}</div><div class="hint">${n.network} ${n.network === 'VATSIM' ? 'CID' : 'VID'} ${n.id}</div></div>
    <button class="ghost small" data-edit="${i}">Edit</button><button class="ghost small" data-del="${i}">Remove</button></div>`).join('');
  sheet('Pilot names', `<div class="group"><h3>${edit ? 'Change a name' : 'Add a name'}</h3>
      <div class="field"><label for="nmNet">Network</label><select id="nmNet">${optionHtml(backup.NETWORKS, edit?.network ?? settings.network)}</select></div>
      <div class="field"><label for="nmId">CID or VID</label><input type="text" id="nmId" inputmode="numeric" maxlength="7" autocomplete="off" value="${edit?.id ?? ''}"></div>
      <div class="field"><label for="nmName">Name</label><input type="text" id="nmName" maxlength="60" autocomplete="off" value="${esc(edit?.name)}"></div>
      <div class="field"><button class="primary" id="nmSave">Save name</button></div></div>
    <div class="group"><h3>Saved names (${savedNames.length})</h3>${rows || '<div class="field"><div class="hint">None yet.</div></div>'}</div>`, backToSettings);
  $('#nmSave').addEventListener('click', () => {
    const network = $('#nmNet').value, id = $('#nmId').value;
    const next = backup.withName(savedNames, network, id, $('#nmName').value);
    if (!next) { toast(backup.parseId(network, id) === null ? `Enter ${network === 'VATSIM' ? 'a VATSIM CID (up to 7 digits)' : 'an IVAO VID (up to 6 digits)'}.` : 'Enter a name.'); return; }
    // A changed ID moves the name instead of leaving a second one behind.
    const moved = edit && (edit.network !== network || edit.id !== backup.parseId(network, id));
    setNames(moved ? backup.withoutName(next, edit.network, edit.id) : next);
    toast('Name saved.'); openNames();
  });
  document.querySelectorAll('#sheet [data-edit]').forEach((b) => b.addEventListener('click', () => openNames(savedNames[Number(b.dataset.edit)])));
  document.querySelectorAll('#sheet [data-del]').forEach((b) => b.addEventListener('click', () => {
    const n = savedNames[Number(b.dataset.del)];
    setNames(backup.withoutName(savedNames, n.network, n.id)); toast(`Removed ${n.name}.`); openNames();
  }));
}

/** Asks which part to back up or restore; a part the file lacks can't be chosen. */
function askScope(title, question, hasSettings, hasNames, onChosen) {
  const options = [['everything', 'All settings, with the saved names', hasSettings && hasNames], ['settings', 'All settings only', hasSettings], ['names', 'All saved names only', hasNames]];
  const first = options.find((o) => o[2])[0];
  sheet(title, `<div class="group"><div class="field">${esc(question)}</div>
    ${options.map(([v, label, on]) => `<div class="field"><label class="check"><input type="radio" name="scope" value="${v}"${v === first ? ' checked' : ''}${on ? '' : ' disabled'}><span${on ? '' : ' class="hint"'}>${label}</span></label></div>`).join('')}
    <div class="field"><button class="primary" id="btnScope">${esc(title)}</button></div></div>`, backToSettings);
  $('#btnScope').addEventListener('click', () => onChosen(document.querySelector('#sheet [name="scope"]:checked').value));
}

async function saveBackup(scope) {
  const d = new Date(), two = (n) => String(n).padStart(2, '0');
  const name = `FSAircraftRadar-${scope}-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.fsarbackup.json`;
  const file = new File([backup.createBackup(settings, savedNames, scope)], name, { type: 'application/json' });
  // On an iPhone the Share sheet offers "Save to Files", also from the Home Screen, where a download may not.
  if (isIos && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); backToSettings(); return; }
    catch (e) { if (e.name === 'AbortError') return; /* otherwise: try the download */ }
  }
  const url = URL.createObjectURL(file), a = document.createElement('a');
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  backToSettings(); toast(`Backup saved as ${name}`);
}

function restoreBackup(content, scope) {
  if (scope !== 'settings' && content.names) setNames(content.names);
  if (scope !== 'names' && content.settings) {
    loadSeq++; // a load still running is for the old settings
    settings = backup.applyBackup(content.settings, settings); save(); applyTheme();
    sortOption = settings.defaultSort;
    Object.assign(st, { loading: false, simbriefBusy: false, error: null, lastUpdated: null, feed: [], controllerFeed: [], airport: null, selected: null });
    backToSettings();
    loadWithAutoSimbrief(); restartAlerts();
  } else backToSettings();
  toast({ everything: 'Restored the settings and the saved names.', settings: 'Restored the settings.', names: 'Restored the saved names.' }[scope]);
}

function openAbout() {
  const html = `<div class="group"><div class="field"><div style="font-size:20px;font-weight:700">FS Aircraft Radar</div>
    <div>Version ${VERSION}</div><div class="hint">Created by 97Espi</div></div>
    <div class="field"><div class="hint">The closest VATSIM or IVAO aircraft and ATC to your sim aircraft or an airport.</div></div>
    <div class="field" id="updField"><div class="hint">Checking for a newer version…</div></div>
    <div class="field"><button class="ghost" id="btnChanges">Version changes</button></div></div>`;
  const sh = sheet('About', html);
  $('#btnChanges').addEventListener('click', () => openChanges(CHANGELOG));
  checkForUpdate().then((r) => {
    const f = $('#updField'); if (!f || sh.el.hidden) return;
    if (r.state === 'newer') { f.innerHTML = `<div>Version ${esc(r.latest)} is available.</div><button class="primary" id="btnReload">Update now</button>`; $('#btnReload').addEventListener('click', reloadLatest); }
    else if (r.state === 'same') f.innerHTML = '<div class="hint">You have the latest version.</div>';
    else f.innerHTML = '<div class="hint">Could not check for updates.</div>';
  });
}

function openChanges(entries) {
  sheet('Version changes', `<div class="group ver">${entries.map((e) => `<h4>v${esc(e.version)} · ${esc(e.date)}</h4><ul class="log">${e.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>`).join('')}</div>`);
}

/** The web app updates itself on the next open; this just looks at the published version file. */
async function checkForUpdate() {
  try {
    const r = await fetch(`js/version.js?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return { state: 'error' };
    const m = /VERSION\s*=\s*'(\d+\.\d+\.\d+)'/.exec(await r.text());
    if (!m) return { state: 'error' };
    return core.isNewer(m[1], VERSION) ? { state: 'newer', latest: m[1] } : { state: 'same', latest: m[1] };
  } catch { return { state: 'error' }; }
}

async function reloadLatest() {
  try {
    const regs = await navigator.serviceWorker?.getRegistrations();
    for (const r of regs ?? []) await r.unregister();
    for (const k of await caches.keys()) await caches.delete(k);
  } catch { /* reload anyway */ }
  location.reload();
}

// ---------- Start ----------
applyTheme();
buildShell();
syncUi();
renderContent();

if (settings.lastSeenVersion !== VERSION) {
  const entries = CHANGELOG.filter((e) => settings.lastSeenVersion === null ? e.version === VERSION : core.isNewer(e.version, settings.lastSeenVersion));
  setSetting({ lastSeenVersion: VERSION });
  if (entries.length && settings.callsign === '') { /* first run: no pop-up, About has the list */ }
  else if (entries.length) openChanges(entries);
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

finishIvaoLogIn().catch(() => {}).then(() => {
  started = true;
  loadWithAutoSimbrief();
  restartAlerts();
});
