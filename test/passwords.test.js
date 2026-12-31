import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
process.env.SECRET_KEY = 'test-secret-key-0123456789';
process.env.PUBLIC_URL = 'https://app.example';
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const bd = await import('../server/bids.js');
let base, sent = [], canSend = true;
const PW = 'correct horse battery';
const gmail = async (url, opts = {}) => {
  if (String(url).includes('oauth2.googleapis.com')) return { ok: true, json: async () => ({ access_token: 'a', expires_in: 3000 }) };
  if (String(url).endsWith('/messages/send')) { sent.push(Buffer.from(JSON.parse(opts.body).raw, 'base64url').toString()); return { ok: true, json: async () => ({}) }; }
  return { ok: true, json: async () => ({}) };
};
async function call(method, path, body, cookie) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b, res };
}
const login = async (email, password = PW) => { const r = await call('POST', '/api/login', { email, password }); return r.status === 200 ? r.res.headers.get('set-cookie').split(';')[0] : null; };
before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword(PW);
  for (const [e, r] of [['owner@x.net', 'Super Admin'], ['est@x.net', 'Estimator']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4)', [e, e.split('@')[0], r, h]);
  bd.setGoogleFetch(gmail);
  process.env.GOOGLE_CLIENT_ID = 'id'; process.env.GOOGLE_CLIENT_SECRET = 'secret';
  await q(`INSERT INTO integrations(name,data) VALUES ('gmail',$1)`, [{ email: 'office@x.net', refresh: bd.seal('r'), canSend }]);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
});
after(async () => { server.close(); await pool.end(); });

test('the owner can edit their own name and phone but not their access level', async () => {
  const owner = await login('owner@x.net'), id = (await q(`SELECT id FROM app_users WHERE email='owner@x.net'`))[0].id;
  const ok = await call('PUT', '/api/admin/users/' + id, { name: 'Benny Jr', title: 'Owner', phone: '407-555-0100' }, owner); assert.equal(ok.status, 200); assert.equal(ok.body.name, 'Benny Jr');
  assert.equal((await call('PUT', '/api/admin/users/' + id, { role: 'Estimator' }, owner)).status, 400);
});

test('changing your own password needs the current one and signs out other devices', async () => {
  const a = await login('est@x.net'), b = await login('est@x.net');
  assert.equal((await call('POST', '/api/me/password', { current: 'wrong wrong wrong', next: 'a brand new password' }, a)).status, 400);
  assert.equal((await call('POST', '/api/me/password', { current: PW, next: 'short' }, a)).status, 400);
  assert.equal((await call('POST', '/api/me/password', { current: PW, next: 'a brand new password' }, a)).status, 200);
  assert.equal((await call('GET', '/api/me', null, a)).status, 200);   // this device stays signed in
  assert.equal((await call('GET', '/api/me', null, b)).status, 401);   // the other one is signed out
  assert.equal(await login('est@x.net'), null); assert.ok(await login('est@x.net', 'a brand new password'));
  await call('POST', '/api/me/password', { current: 'a brand new password', next: PW }, a);
});

test('forgot password sends nothing, makes no link and gives every email the same answer', async () => {
  sent = [];
  const known = await call('POST', '/api/password/forgot', { email: 'EST@x.net' }), unknown = await call('POST', '/api/password/forgot', { email: 'nobody@x.net' }), none = await call('POST', '/api/password/forgot', {});
  assert.equal(known.status, 200); assert.deepEqual(known.body, unknown.body); assert.deepEqual(known.body, none.body);
  assert.equal(known.body.message, 'Password reset links are switched off. Sign in with Google, or ask the owner.');
  assert.equal(sent.length, 0);
  assert.equal((await q(`SELECT count(*)::int n FROM password_resets`))[0].n, 0);
});

test('a reset link made before the change is refused and changes nothing; its record is kept', async () => {
  const id = (await q(`SELECT id FROM app_users WHERE email='est@x.net'`))[0].id, token = 'an-old-link-token', cookie = await login('est@x.net');
  await q(`INSERT INTO password_resets(user_id,token_hash,expires_at) VALUES ($1,$2, now() + interval '50 minutes')`, [id, crypto.createHash('sha256').update(token).digest('hex')]);
  const look = await call('GET', '/api/password/reset/' + token); assert.equal(look.status, 400); assert.match(look.body.error, /switched off/); assert.doesNotMatch(JSON.stringify(look.body), /est@x\.net/);
  const done = await call('POST', '/api/password/reset', { token, password: 'my new reset password' }); assert.equal(done.status, 400); assert.match(done.body.error, /switched off/);
  assert.equal(await login('est@x.net', 'my new reset password'), null); assert.equal((await call('GET', '/api/me', null, cookie)).status, 200);   // password and sessions untouched
  const [r] = await q(`SELECT used_at FROM password_resets`); assert.equal(r.used_at, null);
});

test('Password Resets lists every reset ever asked for, for the owner only', async () => {
  const owner = await login('owner@x.net'), est = await login('est@x.net');
  assert.equal((await call('GET', '/api/admin/password-resets')).status, 401); assert.equal((await call('GET', '/api/admin/password-resets', null, est)).status, 403);
  await q(`INSERT INTO password_resets(user_id,token_hash,expires_at,used_at,created_at) SELECT id,'used-one', now() - interval '9 days', now() - interval '10 days' + interval '5 minutes', now() - interval '10 days' FROM app_users WHERE email='owner@x.net'`);
  const r = await call('GET', '/api/admin/password-resets', null, owner); assert.equal(r.status, 200); assert.equal(r.body.length, 2);
  assert.deepEqual(r.body.map((x) => [x.email, !!x.usedAt]), [['est@x.net', false], ['owner@x.net', true]]);   // newest first
  assert.deepEqual(Object.keys(r.body[0]).sort(), ['askedAt', 'email', 'id', 'name', 'usedAt']);   // never the link's fingerprint
  for (const m of ['POST', 'PUT', 'DELETE']) assert.equal((await call(m, '/api/admin/password-resets', m === 'DELETE' ? null : {}, owner)).status, 404);   // read-only
  assert.equal((await q(`SELECT count(*)::int n FROM password_resets`))[0].n, 2);
});

test('the owner sets a password for someone: they are signed out, a lock is cleared and they get an alert', async () => {
  const owner = await login('owner@x.net'), a = await login('est@x.net'), id = (await q(`SELECT id FROM app_users WHERE email='est@x.net'`))[0].id;
  for (let i = 0; i < 5; i++) await login('est@x.net', 'a wrong password ' + i);
  assert.equal((await call('POST', '/api/login', { email: 'est@x.net', password: PW })).status, 429);   // locked after five wrong tries
  await q(`DELETE FROM notifications WHERE user_id=$1`, [id]);
  assert.equal((await call('PUT', '/api/admin/users/' + id, { password: 'short' }, owner)).status, 400);
  assert.equal((await call('PUT', '/api/admin/users/' + id, { password: 'set by the owner 1' }, owner)).status, 200);
  assert.equal((await call('GET', '/api/me', null, a)).status, 401);   // signed out everywhere
  assert.equal((await call('GET', '/api/me', null, owner)).status, 200);
  const b = await login('est@x.net', 'set by the owner 1'); assert.ok(b);   // the lock is gone
  const n = await q(`SELECT kind, title, body FROM notifications WHERE user_id=$1`, [id]); assert.equal(n.length, 1);
  assert.deepEqual([n[0].kind, n[0].body], ['security', 'Your password was set by the owner. If you did not expect this, tell the owner.']);
  assert.equal(sent.length, 0);   // in the app only: nothing goes through the shared mailbox
  await call('PUT', '/api/admin/users/' + id, { password: PW }, owner);
});

test('the owner sets their own password twice-typed and stays signed in on this device only', async () => {
  const here = await login('owner@x.net'), other = await login('owner@x.net'), id = (await q(`SELECT id FROM app_users WHERE email='owner@x.net'`))[0].id;
  assert.equal((await call('PUT', '/api/admin/users/' + id, { password: 'the owner new password' }, here)).status, 400);   // typed once
  assert.equal((await call('PUT', '/api/admin/users/' + id, { password: 'the owner new password', passwordAgain: 'the owner new passwerd' }, here)).status, 400);
  assert.ok(await login('owner@x.net'));   // nothing changed yet
  assert.equal((await call('PUT', '/api/admin/users/' + id, { password: 'the owner new password', passwordAgain: 'the owner new password' }, here)).status, 200);
  assert.equal((await call('GET', '/api/me', null, here)).status, 200); assert.equal((await call('GET', '/api/me', null, other)).status, 401);
  assert.equal(await login('owner@x.net'), null); assert.ok(await login('owner@x.net', 'the owner new password'));
  await call('PUT', '/api/admin/users/' + id, { password: PW, passwordAgain: PW }, here);
});

test('with Google sign-in on, Add User takes an optional password; blank stores one nobody knows', async () => {
  const owner = await login('owner@x.net'); assert.equal((await call('GET', '/api/auth/options')).body.google, true);
  assert.equal((await call('POST', '/api/admin/users', { email: 'outside@elsewhere.test', name: 'Outside Helper', role: 'Estimator', password: 'typed by the owner' }, owner)).status, 200);
  assert.ok(await login('outside@elsewhere.test', 'typed by the owner'));
  assert.equal((await call('POST', '/api/admin/users', { email: 'outside2@elsewhere.test', name: 'Other Helper', role: 'Estimator', password: 'short' }, owner)).status, 400);
  assert.equal((await call('POST', '/api/admin/users', { email: 'google@x.net', name: 'Google Person', role: 'Estimator', password: '' }, owner)).status, 200);
  assert.equal(await login('google@x.net', ''), null);
});
