import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyAll, dbFiles } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { bootstrapOwner, recoverOwner } = await import('../server/bootstrap.js');
let base;
before(async () => { await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`; });
after(async () => { server.close(); await pool.end(); });
test('migrations run once each; running again changes nothing', async () => {
  const first = await applyAll(pool); assert.equal(first.length, dbFiles().length);
  assert.deepEqual(await applyAll(pool), []);
  assert.equal((await q('SELECT count(*)::int n FROM schema_migrations'))[0].n, dbFiles().length);
});
test('health check works without signing in and reveals nothing', async () => {
  const r = await fetch(base + '/api/health'); assert.equal(r.status, 200); assert.deepEqual(await r.json(), { ok: true });
});
test('first start creates the owner once; it never overwrites an existing login', async () => {
  assert.equal((await bootstrapOwner({})).created, false);
  assert.equal((await bootstrapOwner({ ADMIN_EMAIL: 'owner@byother.net', ADMIN_PASSWORD: 'short' })).created, false);
  const r = await bootstrapOwner({ ADMIN_EMAIL: ' Owner@ByOther.net ', ADMIN_PASSWORD: 'a long enough password' }); assert.deepEqual(r, { created: true, email: 'owner@byother.net' });
  const u = (await q('SELECT email, role, password_hash FROM app_users'))[0]; assert.deepEqual([u.email, u.role], ['owner@byother.net', 'Super Admin']); assert.ok(u.password_hash.startsWith('scrypt$'));
  assert.equal((await q('SELECT count(*)::int n FROM trades'))[0].n, 7);
  assert.deepEqual(await bootstrapOwner({ ADMIN_EMAIL: 'evil@x.com', ADMIN_PASSWORD: 'another long password' }), { created: false, reason: 'users exist' });
  const login = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'owner@byother.net', password: 'a long enough password' }) }); assert.equal(login.status, 200);
});
test('OWNER_NEW_PASSWORD sets the owner password once per value and never logs or stores the value', async () => {
  const signIn = (password) => fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'owner@byother.net', password }) });
  const me = (r) => fetch(base + '/api/me', { headers: { cookie: r.headers.get('set-cookie').split(';')[0] } }).then((x) => x.status);
  assert.deepEqual(await recoverOwner({}), { done: false });   // not set: nothing happens, nothing is logged
  const short = await recoverOwner({ OWNER_NEW_PASSWORD: 'too short' }); assert.equal(short.done, false); assert.match(short.log, /shorter than 10/); assert.equal((await signIn('too short')).status, 401);
  const open = await signIn('a long enough password'); assert.equal(await me(open), 200);
  for (let i = 0; i < 5; i++) await signIn('wrong guess number ' + i); assert.equal((await signIn('a long enough password')).status, 429);   // locked out
  const r = await recoverOwner({ OWNER_NEW_PASSWORD: 'the way back in 2026' }); assert.equal(r.done, true); assert.equal(r.email, 'owner@byother.net');
  assert.match(r.log, /owner@byother\.net/); assert.match(r.log, /Remove OWNER_NEW_PASSWORD/); assert.doesNotMatch(r.log, /way back in/);
  assert.equal(await me(open), 401);   // every device signed out
  const back = await signIn('the way back in 2026'); assert.equal(back.status, 200);   // the lock is cleared too
  assert.equal((await q(`SELECT count(*)::int n FROM notifications n JOIN app_users u ON u.id=n.user_id WHERE u.role='Super Admin' AND n.kind='security'`))[0].n, 1);
  assert.doesNotMatch(JSON.stringify(await q(`SELECT value FROM app_settings WHERE key='owner_recovery'`)), /way back in/);   // a fingerprint, never the value
  // The variable is still there at the next start: only a reminder. The owner stays signed in and a password chosen since is kept.
  const { hashPassword } = await import('../server/auth.js'); await q(`UPDATE app_users SET password_hash=$1 WHERE role='Super Admin'`, [await hashPassword('chosen by the owner since')]);
  const again = await recoverOwner({ OWNER_NEW_PASSWORD: 'the way back in 2026' }); assert.equal(again.done, false); assert.match(again.log, /already used/); assert.match(again.log, /Remove OWNER_NEW_PASSWORD/);
  assert.equal(await me(back), 200); assert.equal((await signIn('the way back in 2026')).status, 401); assert.equal((await signIn('chosen by the owner since')).status, 200);
  assert.equal((await q(`SELECT count(*)::int n FROM notifications WHERE kind='security'`))[0].n, 1);
  // A different value works, once.
  assert.equal((await recoverOwner({ OWNER_NEW_PASSWORD: 'a second way back in' })).done, true); assert.equal((await signIn('a second way back in')).status, 200);
  await q(`UPDATE app_users SET password_hash=$1 WHERE role='Super Admin'`, [await hashPassword('a long enough password')]);   // later tests sign in with the first one
});
