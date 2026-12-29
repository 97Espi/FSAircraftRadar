// The optional IVAO log-in: only pilots' and controllers' names on IVAO need it. The person logs in on IVAO's own page,
// so this page never sees the password; it gets a token that ends after a while and is renewed when needed. The same
// rules as in the Android (data/IvaoLogin.kt) and Windows (Core/IvaoLogin.cs) versions. No browser parts here except
// what is passed in, so it also runs in Node for the tests.

export const IVAO = {
  // Names this app to IVAO. Public: there is no secret, the page proves itself with PKCE instead.
  clientId: 'a2fc2a01-f16c-4a63-b157-d4d566788f56',
  authorize: 'https://sso.ivao.aero/authorize',
  token: 'https://api.ivao.aero/v2/oauth/token',
  revoke: 'https://api.ivao.aero/v2/oauth/token/revoke',
  me: 'https://api.ivao.aero/v2/users/me',
  api: 'https://api.ivao.aero/',
  scope: 'profile',
};

/** Where IVAO sends the browser back to: both are registered at IVAO, and no other works. */
export const redirectFor = (hostname) => (hostname === 'localhost'
  ? 'http://localhost:47813/auth/callback' // only for trying this page out on a PC
  : 'https://97espi.github.io/FSAircraftRadar/');

const LOGIN_KEY = 'fsar-ivao-login-v1';
const PENDING_KEY = 'fsar-ivao-pending-v1';
const EARLY_MS = 60_000;
const RETRY_MS = 30_000;
const PATIENCE_MS = 10 * 60_000;

const base64Url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = (n) => base64Url(crypto.getRandomValues(new Uint8Array(n)));
const text = (v) => (typeof v === 'string' ? v.trim() : '');

export function nameOf(user) {
  const full = `${text(user?.firstName)} ${text(user?.lastName)}`.trim();
  if (full) return full;
  const nick = text(user?.publicNickname);
  return nick && !/^User \d+$/.test(nick) ? nick : null;
}

/**
 * storage: like localStorage. get(url, headers) and post(url, fields) give { status, ok, body } or throw when IVAO
 * cannot be reached. lock(work): one renewal at a time, also between tabs.
 */
export function createLogin({ storage, get, post, now = Date.now, lock = (work) => work() }) {
  let renewalFailedAt = null;
  let memory = null; // when the browser keeps nothing (private window), the log-in lasts until the page closes

  const read = (key) => { try { return JSON.parse(storage.getItem(key)); } catch { return null; } };
  const write = (key, value) => { try { storage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
  const remove = (key) => { try { storage.removeItem(key); } catch { /* blocked */ } };
  const saved = () => { const s = read(LOGIN_KEY); return s && s.access ? s : memory; };
  const keep = (login) => { renewalFailedAt = null; memory = write(LOGIN_KEY, login) ? null : login; };
  const bearer = (token) => ({ Authorization: `Bearer ${token}` });

  const tokens = (body, before) => {
    if (!text(body?.access_token)) return null;
    return {
      access: body.access_token, refresh: text(body.refresh_token) || before?.refresh || '',
      expires: now() + (Number(body.expires_in) > 0 ? Number(body.expires_in) : 600) * 1000,
      vid: before?.vid ?? 0, name: before?.name ?? null, ended: false,
    };
  };

  /** Who is logged in (or was, when the log-in ended): { label, ended }, or null. */
  function user() {
    const s = saved();
    return s ? { vid: s.vid, label: s.name ? `${s.name} (${s.vid})` : `VID ${s.vid}`, ended: !!s.ended } : null;
  }
  const isLoggedIn = () => { const u = user(); return !!u && !u.ended; };

  /** The address of IVAO's page to go to. */
  async function begin(redirect) {
    const state = random(32), verifier = random(48);
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    if (!write(PENDING_KEY, { state, verifier, at: now() })) throw new Error('This browser keeps no data for this page, which the log-in needs (a private window?).');
    return `${IVAO.authorize}?${new URLSearchParams({
      response_type: 'code', client_id: IVAO.clientId, redirect_uri: redirect, scope: IVAO.scope, state,
      code_challenge: base64Url(new Uint8Array(hash)), code_challenge_method: 'S256',
    })}`;
  }

  /** The page was opened with [search]. Null when that is no answer from IVAO; else { problem }, '' when logged in. */
  async function finish(search, redirect) {
    const q = new URLSearchParams(search);
    if (!q.has('state') || !(q.has('code') || q.has('error'))) return null;
    const pending = read(PENDING_KEY);
    remove(PENDING_KEY);
    if (!pending || pending.state !== q.get('state') || now() - pending.at > PATIENCE_MS) return { problem: 'That log-in was not finished in time. Try again.' };
    if (q.get('error')) {
      return { problem: q.get('error') === 'access_denied' ? "The log-in was cancelled on IVAO's page." : `IVAO refused the log-in: ${q.get('error_description') || q.get('error')}` };
    }
    try {
      const r = await post(IVAO.token, {
        grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirect, client_id: IVAO.clientId, code_verifier: pending.verifier,
      });
      const login = r.ok ? tokens(r.body, null) : null;
      if (!login) return { problem: `IVAO refused the log-in (HTTP ${r.status}).` };
      const me = await get(IVAO.me, bearer(login.access));
      if (!me.ok || !Number(me.body?.id)) return { problem: `IVAO did not say who logged in (HTTP ${me.status}).` };
      keep({ ...login, vid: Number(me.body.id), name: nameOf(me.body) });
      return { problem: '' };
    } catch {
      return { problem: 'Could not log in: IVAO could not be reached.' };
    }
  }

  const usable = (s, rejected) => s.access !== rejected && now() < s.expires - EARLY_MS;

  /** The token to ask IVAO with, renewed when needed. Null without a log-in. Throws when IVAO cannot be reached to renew it. */
  async function token(rejected = null) {
    const first = saved();
    if (!first || first.ended) return null;
    if (usable(first, rejected)) return first.access;
    return lock(async () => {
      const s = saved(); // another request or tab may have renewed it meanwhile
      if (!s || s.ended) return null;
      if (usable(s, rejected)) return s.access;
      const end = () => { keep({ ...s, ended: true }); return null; };
      if (!s.refresh) return end();
      const failed = () => { renewalFailedAt = now(); return new Error('IVAO could not be reached to renew your log-in'); };
      if (renewalFailedAt !== null && now() - renewalFailedAt < RETRY_MS) throw new Error('IVAO could not be reached to renew your log-in');
      let r;
      try { r = await post(IVAO.token, { grant_type: 'refresh_token', refresh_token: s.refresh, client_id: IVAO.clientId }); } catch { throw failed(); }
      if (!saved()) return null; // logged out meanwhile
      if (r.status === 400 || r.status === 401) return end();
      const next = r.ok ? tokens(r.body, s) : null;
      if (!next) throw failed();
      keep(next);
      return next.access;
    });
  }

  /** Asks IVAO's API with the log-in, which goes to that API and to nobody else. */
  async function ask(url) {
    if (!url.startsWith(IVAO.api)) throw new Error("not IVAO's API");
    const t = await token();
    if (!t) return { status: 401, ok: false, body: null };
    const r = await get(url, bearer(t));
    if (r.status !== 401) return r;
    const renewed = await token(t);
    return renewed ? get(url, bearer(renewed)) : r;
  }

  /** Forgets the log-in here, then tells IVAO to end it. */
  async function logOut() {
    const old = saved();
    memory = null;
    remove(LOGIN_KEY);
    if (!old) return;
    for (const [t, kind] of [[old.refresh, 'refresh_token'], [old.access, 'access_token']]) {
      if (!t) continue;
      try { await post(IVAO.revoke, { token: t, token_type_hint: kind, client_id: IVAO.clientId }); } catch { /* ends by itself at IVAO */ }
    }
  }

  return { user, isLoggedIn, begin, finish, token, ask, logOut };
}
