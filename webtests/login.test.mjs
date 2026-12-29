import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createLogin, IVAO, nameOf, redirectFor } from '../docs/js/login.js';

const HOME = 'https://97espi.github.io/FSAircraftRadar/';
const ok = (body) => ({ status: 200, ok: true, body });
const tokens = (n) => ok({ access_token: `a${n}`, refresh_token: `r${n}`, expires_in: 1800 });

/** Made-up IVAO and browser storage: no test uses the network. */
function setup() {
  const data = new Map(), posts = [], gets = [];
  const t = {
    data, posts, gets, now: 1e12, onToken: () => tokens(1),
    onGet: (url) => (url === IVAO.me ? ok({ id: 123456, firstName: 'Ann', lastName: 'Example' }) : ok({})),
  };
  let queue = Promise.resolve();
  t.make = () => createLogin({
    storage: { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) },
    get: async (url, headers) => { gets.push([url, headers.Authorization]); return t.onGet(url, headers.Authorization); },
    post: async (url, fields) => { posts.push([url, fields]); return url === IVAO.token ? t.onToken() : ok(null); },
    now: () => t.now,
    lock: (work) => { const r = queue.then(work); queue = r.catch(() => {}); return r; },
  });
  t.logIn = async (login) => {
    const page = new URL(await login.begin(HOME));
    return { page, result: await login.finish(`?code=a%2Fb&state=${page.searchParams.get('state')}`, HOME) };
  };
  return t;
}

test('logging in uses PKCE without a secret and is kept', async () => {
  const t = setup(), login = t.make();
  assert.equal(login.isLoggedIn(), false);
  const { page, result } = await t.logIn(login);
  assert.deepEqual(result, { problem: '' });
  assert.equal(page.origin + page.pathname, IVAO.authorize);
  assert.equal(page.searchParams.get('redirect_uri'), HOME);
  assert.equal(page.searchParams.get('code_challenge_method'), 'S256');
  const sent = t.posts[0][1];
  assert.equal(sent.code, 'a/b');
  assert.ok(!('client_secret' in sent));
  assert.equal(createHash('sha256').update(sent.code_verifier).digest('base64url'), page.searchParams.get('code_challenge'));
  assert.equal(t.make().user().label, 'Ann Example (123456)'); // after opening the page again
});

test('other addresses, wrong answers and refusals do not log in', async () => {
  const t = setup(), login = t.make();
  assert.equal(await login.finish('', HOME), null);
  assert.equal(await login.finish('?utm=1', HOME), null);
  assert.match((await login.finish('?code=c&state=never-asked', HOME)).problem, /Try again/);
  await login.begin(HOME);
  assert.match((await login.finish('?code=c&state=wrong', HOME)).problem, /Try again/);
  const state = new URL(await login.begin(HOME)).searchParams.get('state');
  assert.match((await login.finish(`?error=access_denied&state=${state}`, HOME)).problem, /cancelled/);
  assert.equal(t.posts.length, 0);
  t.onToken = () => ({ status: 400, ok: false, body: null });
  assert.match((await t.logIn(login)).result.problem, /HTTP 400/);
  assert.equal(login.isLoggedIn(), false);
});

test('many requests renew once, and a rejected token is renewed', async () => {
  const t = setup(), login = t.make();
  await t.logIn(login);
  t.now += 29.5 * 60_000;
  t.onToken = () => tokens(2);
  await Promise.all([1, 2, 3, 4, 5].map((i) => login.ask(`${IVAO.api}v2/users/${i}`)));
  assert.equal(t.posts.length, 2);
  assert.equal(t.posts[1][1].refresh_token, 'r1');
  assert.ok(t.gets.slice(1).every(([, b]) => b === 'Bearer a2'));
  t.onToken = () => tokens(3);
  t.onGet = (_, b) => (b === 'Bearer a3' ? ok({}) : { status: 401, ok: false, body: null });
  assert.equal((await login.ask(`${IVAO.api}v2/users/1`)).status, 200);
});

test('only a clear refusal ends the log-in', async () => {
  const t = setup(), login = t.make();
  await t.logIn(login);
  t.now += 3_600_000;
  t.onToken = () => { throw new Error('offline'); };
  await assert.rejects(login.token());
  assert.equal(login.isLoggedIn(), true);
  t.now += 60_000;
  t.onToken = () => ({ status: 400, ok: false, body: { error: 'invalid_grant' } });
  assert.equal(await login.token(), null);
  assert.equal(login.isLoggedIn(), false);
  assert.equal(login.user().ended, true);
});

test('logging out forgets and revokes; the log-in goes to the IVAO API only', async () => {
  const t = setup(), login = t.make();
  await t.logIn(login);
  t.gets.length = 0;
  for (const url of ['https://data.vatsim.net/x', 'https://api.ivao.aero.example.com/x', 'http://api.ivao.aero/x']) await assert.rejects(login.ask(url));
  assert.equal(t.gets.length, 0);
  await login.logOut();
  assert.equal(login.user(), null);
  assert.equal(t.data.size, 0);
  assert.deepEqual(t.posts.filter(([u]) => u === IVAO.revoke).map(([, f]) => f.token), ['r1', 'a1']);
});

test('names and return addresses', () => {
  assert.equal(nameOf({ publicNickname: 'User 123456' }), null);
  assert.equal(nameOf({ firstName: null, publicNickname: 'Sky' }), 'Sky');
  assert.equal(redirectFor('97espi.github.io'), HOME);
});
