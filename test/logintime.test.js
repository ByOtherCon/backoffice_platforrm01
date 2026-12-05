// Login time: sign-ins and sign-outs are recorded, activity is marked at most once a minute, active minutes per person and day add up
// gaps of 15 minutes or less, the time clock is left out, and only the Super Admin and Sub Admin see the report and the Admin card.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
process.env.PUBLIC_URL = 'https://desk.example.com'; process.env.SECRET_KEY = 'test-secret-key-0123456789';
Object.assign(process.env, { GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret' }); delete process.env.GOOGLE_LOGIN_DOMAIN;
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword, COOKIE } = await import('../server/auth.js');
const gl = await import('../server/googleLogin.js');
const lt = await import('../server/loginTime.js');
const { purgeOld } = await import('../server/compliance.js');

let base, owner, sub, asst, est, ownerId, empCookie;
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const tokenOf = (cookie) => cookie.split('=')[1];
async function call(method, path, body, cookie) {
  const res = await fetch(base + path, { method, redirect: 'manual', headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b, headers: res.headers };
}
const login = async (email) => (await call('POST', '/api/login', { email, password: 'correct horse battery' })).headers.get('set-cookie').split(';')[0];
const day = async (email) => (await q(`SELECT d.minutes_active::float AS minutes, d.sign_ins, d.first_activity, d.last_activity FROM user_activity_days d JOIN app_users u ON u.id=d.user_id WHERE u.email=$1 AND d.day=(now() AT TIME ZONE 'America/New_York')::date`, [email]))[0];
// Moves this person's last marks back in time, as if they had been away that long.
const away = (email, minutes) => q(`WITH u AS (SELECT id FROM app_users WHERE email=$1)
  , a AS (UPDATE sessions SET last_seen_at = last_seen_at - ($2 || ' minutes')::interval WHERE user_id=(SELECT id FROM u) RETURNING 1)
  UPDATE user_presence SET last_active_at = last_active_at - ($2 || ' minutes')::interval WHERE user_id=(SELECT id FROM u)`, [email, String(minutes)]);

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, r] of [['owner@byother.net', 'Super Admin'], ['sub@byother.net', 'Sub Admin'], ['asst@byother.net', 'Exec Assistant'], ['est@byother.net', 'Estimator']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4)', [e, e.split('@')[0].toUpperCase(), r, h]);
  ownerId = (await q(`SELECT id FROM app_users WHERE email='owner@byother.net'`))[0].id;
  const [emp] = await q(`INSERT INTO employees(name,phone) VALUES ('Field Guy','4075550100') RETURNING id`);
  const tok = crypto.randomBytes(24).toString('hex'); await q(`INSERT INTO sessions(token_hash, employee_id, expires_at) VALUES ($1,$2, now() + interval '1 day')`, [sha(tok), emp.id]); empCookie = `${COOKIE}=${tok}`;
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
});
after(async () => { server.close(); await pool.end(); });

test('a password sign-in is recorded with its time and method, and counts as the first activity of the day', async () => {
  owner = await login('owner@byother.net');
  const [si] = await q('SELECT method, signed_in_at, signed_out_at FROM user_sign_ins WHERE user_id=$1', [ownerId]);
  assert.equal(si.method, 'Password'); assert.equal(si.signed_out_at, null); assert.ok(Date.now() - si.signed_in_at < 60000);
  const d = await day('owner@byother.net'); assert.equal(d.sign_ins, 1); assert.equal(d.minutes, 0);
  const [s] = await q('SELECT sign_in_id, last_seen_at FROM sessions WHERE token_hash=$1', [sha(tokenOf(owner))]); assert.ok(s.sign_in_id && s.last_seen_at);
});

test('activity is written at most once a minute per session', async () => {
  const before = (await q('SELECT last_seen_at FROM sessions WHERE token_hash=$1', [sha(tokenOf(owner))]))[0].last_seen_at;
  for (let i = 0; i < 3; i++) assert.equal((await call('GET', '/api/me', null, owner)).status, 200);
  assert.equal((await q('SELECT last_seen_at FROM sessions WHERE token_hash=$1', [sha(tokenOf(owner))]))[0].last_seen_at.getTime(), before.getTime());
  assert.equal(lt.markDue(new Date(Date.now() - 30000)), false); assert.equal(lt.markDue(new Date(Date.now() - 61000)), true); assert.equal(lt.markDue(null), true);
  assert.equal(await lt.markActivity(sha(tokenOf(owner))), false);   // marked under a minute ago: the UPDATE itself skips it too
});

test('gaps of 15 minutes or less are active time; a longer gap is not', async () => {
  await away('owner@byother.net', 10); await call('GET', '/api/me', null, owner);
  let d = await day('owner@byother.net'); assert.ok(Math.abs(d.minutes - 10) < 0.2, `got ${d.minutes}`);
  await away('owner@byother.net', 14.9); await call('GET', '/api/me', null, owner);
  d = await day('owner@byother.net'); assert.ok(Math.abs(d.minutes - 24.9) < 0.2, `got ${d.minutes}`);
  await away('owner@byother.net', 20); await call('GET', '/api/me', null, owner);
  d = await day('owner@byother.net'); assert.ok(Math.abs(d.minutes - 24.9) < 0.2, 'a 20-minute gap adds nothing');
  assert.ok(d.last_activity >= d.first_activity);
});

test('the page\'s own timed requests (the Messages badge) do not count as activity', async () => {
  assert.equal(lt.isBackground('/api/messages/badge?x=1'), true); assert.equal(lt.isBackground('/api/me'), false);
  await away('owner@byother.net', 5); const before = (await day('owner@byother.net')).minutes;
  await call('GET', '/api/messages/badge', null, owner); assert.equal((await day('owner@byother.net')).minutes, before);
  await call('GET', '/api/me', null, owner); assert.ok(Math.abs((await day('owner@byother.net')).minutes - before - 5) < 0.2);
});

test('two sessions of one person (phone and computer) are not counted twice', async () => {
  const second = await login('owner@byother.net'); assert.equal((await day('owner@byother.net')).sign_ins, 2);
  const start = (await day('owner@byother.net')).minutes;
  await away('owner@byother.net', 3); await call('GET', '/api/me', null, owner); await call('GET', '/api/me', null, second);
  const got = (await day('owner@byother.net')).minutes - start; assert.ok(got >= 2.8 && got <= 3.2, `3 minutes of activity counted as ${got}`);
  await call('POST', '/api/logout', null, second);
});

test('the time clock\'s crew sessions are not tracked', async () => {
  assert.equal((await call('GET', '/api/me', null, empCookie)).status, 200);
  assert.equal((await q('SELECT count(*)::int n FROM user_activity_days'))[0].n, 1);
  assert.equal((await q('SELECT last_seen_at FROM sessions WHERE employee_id IS NOT NULL'))[0].last_seen_at, null);
});

test('Sign Out, a switched-off login and an expired session each close the sign-in', async () => {
  sub = await login('sub@byother.net'); asst = await login('asst@byother.net'); est = await login('est@byother.net');
  const t = await login('est@byother.net'); assert.equal((await call('POST', '/api/logout', null, t)).status, 200);
  const ended = async (email) => (await q('SELECT si.ended_how, si.signed_out_at FROM user_sign_ins si JOIN app_users u ON u.id=si.user_id WHERE u.email=$1 ORDER BY si.signed_in_at DESC', [email]));
  assert.equal((await ended('est@byother.net'))[0].ended_how, 'Signed Out');
  const outs = await ended('owner@byother.net'); assert.equal(outs.filter((x) => x.ended_how === 'Signed Out').length, 1);   // the second owner session above
  const tmp = await login('asst@byother.net'); const asstId = (await q(`SELECT id FROM app_users WHERE email='asst@byother.net'`))[0].id;
  await q(`UPDATE sessions SET expires_at = now() - interval '2 days' WHERE token_hash=$1`, [sha(tokenOf(tmp))]); await purgeOld();
  const a = (await ended('asst@byother.net')).find((x) => x.ended_how === 'Expired'); assert.ok(a); assert.ok(a.signed_out_at < new Date(Date.now() - 86400000));   // closed at its expiry time, not when it was cleared
  assert.equal((await call('PUT', `/api/admin/users/${asstId}`, { active: false }, owner)).status, 200);
  assert.ok((await ended('asst@byother.net')).some((x) => x.ended_how === 'Session Ended'));
  assert.equal((await call('PUT', `/api/admin/users/${asstId}`, { active: true }, owner)).status, 200); asst = await login('asst@byother.net');
});

test('a Google sign-in is recorded with method Google', async () => {
  gl.setLoginFetch(async (url, init = {}) => { const u = new URL(url); const res = (b) => ({ ok: true, status: 200, json: async () => b }); return u.hostname === 'oauth2.googleapis.com' ? res({ access_token: 'tok' }) : res({ email: 'sub@byother.net', email_verified: true, hd: 'byother.net' }); });
  const s = await fetch(base + '/api/auth/google/start', { redirect: 'manual' }); const state = new URL(s.headers.get('location')).searchParams.get('state');
  const nonce = s.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('bo_oauth='));
  const r = await fetch(`${base}/api/auth/google/callback?code=good&state=${encodeURIComponent(state)}`, { redirect: 'manual', headers: { cookie: nonce } });
  assert.ok(r.headers.getSetCookie().some((c) => c.startsWith('bo_session=')));
  const [si] = await q(`SELECT si.method FROM user_sign_ins si JOIN app_users u ON u.id=si.user_id WHERE u.email='sub@byother.net' ORDER BY si.signed_in_at DESC LIMIT 1`); assert.equal(si.method, 'Google');
  assert.equal((await day('sub@byother.net')).sign_ins, 2);
});

test('report: one row per person and day, times in Eastern, hours kept to four decimals; Super Admin and Sub Admin only', async () => {
  const subId = (await q(`SELECT id FROM app_users WHERE email='sub@byother.net'`))[0].id;
  await q(`INSERT INTO user_activity_days(user_id, day, minutes_active, first_activity, last_activity, sign_ins) VALUES ($1, '2026-07-01', 125, '2026-07-01T12:30:00Z', '2026-07-01T21:05:00Z', 1)`, [subId]);
  await q(`INSERT INTO user_sign_ins(user_id, method, signed_in_at) VALUES ($1, 'Password', '2026-07-01T12:29:00Z')`, [subId]);
  const r = await call('POST', '/api/reports/run', { source: 'login_time' }, owner); assert.equal(r.status, 200);
  const row = r.body.rows.find((x) => x.date === '2026-07-01');
  assert.deepEqual([row.user, row.firstSignIn, row.firstActivity, row.lastActivity, row.activeHours, row.signIns, row.week, row.month, row.thisWeek], ['SUB', '08:29', '08:30', '17:05', 2.0833, 1, '2026-06-29', '2026-07', false]);
  const mine = r.body.rows.find((x) => x.user === 'OWNER'); assert.equal(mine.thisWeek, true); assert.equal(mine.thisMonth, true); assert.ok(mine.activeHours >= 0.5 && mine.activeHours <= 0.6, String(mine.activeHours));
  assert.equal((await call('POST', '/api/reports/run', { source: 'login_time' }, sub)).status, 200);
  for (const c of [asst, est]) { assert.equal((await call('POST', '/api/reports/run', { source: 'login_time' }, c)).status, 403); assert.ok(!(await call('GET', '/api/reports/sources', null, c)).body.sources.some((s) => s.id === 'login_time')); }
});

test('quick reports: active hours by user this week and this month', async () => {
  const { presets } = (await call('GET', '/api/reports/sources', null, owner)).body;
  const week = presets.find((p) => p.name === 'Active hours by user this week'), month = presets.find((p) => p.name === 'Active hours by user this month'); assert.ok(week && month);
  const w = (await call('POST', '/api/reports/run', week, owner)).body; assert.ok(w.rows.some((x) => x.user === 'OWNER')); assert.ok(!w.rows.some((x) => x.user === 'SUB' && x.sum_activeHours >= 2.1));   // July is not this week
  const m = (await call('POST', '/api/reports/run', month, owner)).body; assert.deepEqual(m.columns.map((c) => c.key), ['user', 'count', 'sum_activeHours', 'sum_signIns']);
  assert.ok(!(await call('GET', '/api/reports/sources', null, asst)).body.presets.some((p) => p.source === 'login_time'));
});

test('Admin card: who is signed in now and today\'s active hours; Super Admin and Sub Admin only', async () => {
  const r = await call('GET', '/api/admin/login-time', null, owner); assert.equal(r.status, 200);
  assert.match(r.body.date, /^\d{4}-\d{2}-\d{2}$/);
  const me = r.body.now.find((u) => u.user === 'OWNER'); assert.ok(me); assert.match(me.lastActive, /^\d{2}:\d{2}$/); assert.equal(me.method, 'Password'); assert.match(me.signedIn, /^[A-Z][a-z]{2} \d{1,2}, \d{2}:\d{2}$/);
  const t = r.body.today.find((u) => u.user === 'OWNER'); assert.ok(t.activeHours >= 0.5); assert.equal(t.signIns, 2);
  assert.ok(!r.body.today.some((u) => u.user === 'Field Guy'));
  // someone away for more than 15 minutes is no longer listed as signed in now
  await away('sub@byother.net', 30); assert.ok(!(await call('GET', '/api/admin/login-time', null, owner)).body.now.some((u) => u.user === 'SUB'));
  assert.equal((await call('GET', '/api/admin/login-time', null, sub)).status, 200);   // this request marks SUB active again
  for (const c of [asst, est]) assert.equal((await call('GET', '/api/admin/login-time', null, c)).status, 403);
  assert.equal((await call('GET', '/api/admin/login-time')).status, 401);
});

test('the totals by user add up the real minutes, not hours already rounded per day', async () => {
  const h = await hashPassword('correct horse battery');
  const [pat] = await q(`INSERT INTO app_users(email,name,role,password_hash) VALUES ('pat@byother.net','PAT','Estimator',$1) RETURNING id`, [h]);
  // 7h02m on each of 22 days in March, and a day with 2 minutes: 9286 minutes, 154.77 hours
  for (let i = 1; i <= 22; i++) await q(`INSERT INTO user_activity_days(user_id, day, minutes_active, first_activity, last_activity, sign_ins) VALUES ($1, $2, 422, now(), now(), 1)`, [pat.id, `2026-03-${String(i).padStart(2, '0')}`]);
  await q(`INSERT INTO user_activity_days(user_id, day, minutes_active, first_activity, last_activity, sign_ins) VALUES ($1, '2026-03-28', 2, now(), now(), 1)`, [pat.id]);
  const { presets } = (await call('GET', '/api/reports/sources', null, owner)).body;
  const month = presets.find((p) => p.name === 'Active hours by user this month');
  const cfg = { ...month, filters: [{ col: 'email', op: 'eq', value: 'pat@byother.net' }] };   // the month preset's measures, for March
  const r = (await call('POST', '/api/reports/run', cfg, owner)).body;
  assert.equal(r.rows.length, 1); assert.equal(r.rows[0].sum_activeHours, 154.77); assert.equal(r.totals.sum_activeHours, 154.77);
  const days = (await call('POST', '/api/reports/run', { source: 'login_time', filters: [{ col: 'email', op: 'eq', value: 'pat@byother.net' }] }, owner)).body.rows;
  assert.equal(days.find((d) => d.date === '2026-03-28').activeHours, 0.0333);   // 2 minutes are not dropped
});

test('a sign-in and a sign-out still work when the login time writes fail', async () => {
  const kept = await login('est@byother.net');   // signed in before the failure, so Sign Out has a sign-in row to close
  // New sign-in rows, activity marks, and closing a sign-in on Sign Out all fail (as with a lock timeout or a database error).
  await pool.query(`CREATE FUNCTION lt_fail() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'login time is down'; END $$ LANGUAGE plpgsql;
    CREATE TRIGGER lt_fail_si BEFORE INSERT ON user_sign_ins FOR EACH ROW EXECUTE FUNCTION lt_fail();
    CREATE TRIGGER lt_fail_out BEFORE UPDATE ON user_sign_ins FOR EACH ROW WHEN (NEW.ended_how = 'Signed Out') EXECUTE FUNCTION lt_fail();
    CREATE TRIGGER lt_fail_p BEFORE INSERT OR UPDATE ON user_presence FOR EACH ROW EXECUTE FUNCTION lt_fail();`);
  const err = console.error; const logged = []; console.error = (...a) => logged.push(a.join(' '));
  try {
    const before = (await day('est@byother.net')).sign_ins;
    const res = await call('POST', '/api/login', { email: 'est@byother.net', password: 'correct horse battery' }); assert.equal(res.status, 200);
    const c = res.headers.get('set-cookie').split(';')[0];
    const [s] = await q('SELECT sign_in_id FROM sessions WHERE token_hash=$1', [sha(tokenOf(c))]); assert.equal(s.sign_in_id, null);
    assert.equal((await day('est@byother.net')).sign_ins, before);   // nothing was half written
    assert.equal((await call('GET', '/api/me', null, c)).status, 200);
    for (const x of [c, kept]) {
      assert.equal((await call('POST', '/api/logout', null, x)).status, 200);
      assert.equal((await q('SELECT count(*)::int n FROM sessions WHERE token_hash=$1', [sha(tokenOf(x))]))[0].n, 0);
    }
    assert.ok(logged.filter((l) => l.includes('login time is down')).length >= 3);   // sign-in, activity mark, Sign Out
  } finally {
    console.error = err;
    await pool.query('DROP TRIGGER lt_fail_si ON user_sign_ins; DROP TRIGGER lt_fail_out ON user_sign_ins; DROP TRIGGER lt_fail_p ON user_presence; DROP FUNCTION lt_fail();');
  }
});
