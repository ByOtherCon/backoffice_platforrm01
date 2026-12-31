import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const { todayEastern, shift } = await import('../src/lib/estimating.ts');

let base, owner, office, pm, pid, demo, dry, e1, e2, e1c, far;
before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, r] of [['owner@x.net', 'Super Admin'], ['office@x.net', 'Exec Assistant'], ['pm@x.net', 'Project Manager']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$1,$2,$3)', [e, r, h]);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
});
after(async () => { server.close(); await pool.end(); });
async function call(method, path, body, cookie) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); return { status: res.status, body: t ? JSON.parse(t) : null, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}
const login = async (email) => (await call('POST', '/api/login', { email, password: 'correct horse battery' })).cookie;
const clockLogin = async (id, pin, newPin) => call('POST', '/api/clock/login', { employeeId: id, pin, ...(newPin === undefined ? {} : { newPin }) });

test('setup: project with trades, two employees with PINs', async () => {
  office = await login('office@x.net'); pm = await login('pm@x.net'); owner = await login('owner@x.net');
  const t1 = (await call('POST', '/api/admin/trades', { name: 'Demolition' }, office)).body.id, t2 = (await call('POST', '/api/admin/trades', { name: 'Drywall' }, office)).body.id;
  const gc = (await call('POST', '/api/admin/gcs', { name: 'GC' }, office)).body.id;
  pid = (await call('POST', '/api/projects', { name: 'Site A', gcId: gc, client: 'C', address: 'A', trades: [{ tradeId: t1, amount: 50000 }, { tradeId: t2, amount: 50000 }] }, office)).body.id;
  const p = (await call('GET', `/api/projects/${pid}`, null, office)).body; demo = p.trades.find((t) => t.name === 'Demolition').id; dry = p.trades.find((t) => t.name === 'Drywall').id;
  e1 = (await call('POST', '/api/admin/employees', { name: 'Alex', hourly_rate: 20 }, owner)).body;
  e2 = (await call('POST', '/api/admin/employees', { name: 'Blake', hourly_rate: 25 }, owner)).body;
  assert.equal(e1.has_pin, false); assert.equal(e1.pin_default, false); assert.equal(e1.pin_starter, false); assert.equal(e1.pin_hash, undefined);   // no phone number on file: no PIN is given (0000 never is)
  assert.deepEqual((await call('GET', '/api/clock/roster')).body, []);   // and the name is not on the Time Clock list
  assert.equal((await call('PUT', `/api/admin/employees/${e1.id}/pin`, { pin: '12' }, office)).status, 400);
  assert.equal((await call('PUT', `/api/admin/employees/${e1.id}/pin`, { pin: '9153' }, pm)).status, 403);
  for (const weak of ['0000', '1111', '777777', '1234', '4321', '0123', '123456', '7890', '0987']) assert.match((await call('PUT', `/api/admin/employees/${e1.id}/pin`, { pin: weak }, office)).body.error, /different starter PIN/);
  assert.match((await call('PUT', `/api/admin/employees/${e1.id}/pin`, { default: true }, office)).body.error, /no phone number on file/);
  assert.equal((await call('PUT', `/api/admin/employees/${e1.id}/pin`, { pin: '9153' }, office)).status, 200);
  assert.equal((await call('PUT', `/api/admin/employees/${e2.id}/pin`, { pin: '6274' }, office)).status, 200);
  const st = (await call('GET', '/api/admin/employees', null, office)).body.find((e) => e.name === 'Alex'); assert.equal(st.pin_starter, true); assert.equal(st.pin_default, false);
  // A PIN from the office is a starter: it gives no sign-in and no cookie, only the way to Choose Your PIN.
  const first = await clockLogin(e1.id, '9153'); assert.equal(first.status, 409); assert.equal(first.body.choosePin, true); assert.equal(first.cookie, ''); assert.match(first.body.error, /Close the Time Clock and open it again/);   // the text a page left open from before shows
  // A refused PIN says why and is not a wrong try: far more than 5 of them and the starter still works.
  for (const no of ['12', '123456789', 'abcd', '0000', '5555', '1234', '8765', '7890', '9153']) assert.equal((await clockLogin(e1.id, '9153', no)).status, 400);
  assert.match((await clockLogin(e1.id, '9153', '2222')).body.error, /not one digit repeated, not digits in a row like 1234, not the end of your phone number, and not the starter PIN you just used/);
  assert.equal((await clockLogin(e1.id, '9153', 4821)).status, 400); assert.equal((await clockLogin(e1.id, '9153', ['4821'])).status, 400);   // read as text only
  assert.equal((await clockLogin(e1.id, '0001', '4821')).status, 401);   // a wrong starter chooses nothing
  const second = await clockLogin(e1.id, '9153', '4821'); assert.equal(second.status, 200); assert.ok(second.cookie); assert.equal((await call('GET', '/api/clock/home', null, second.cookie)).status, 200);
  assert.equal((await clockLogin(e1.id, '9153')).status, 401); assert.equal((await clockLogin(e1.id, '9153', '6655')).status, 401);   // the starter stops working
  const own = (await call('GET', '/api/admin/employees', null, office)).body.find((e) => e.name === 'Alex'); assert.equal(own.pin_starter, false); assert.equal(own.pin_default, false); assert.equal(own.has_pin, true);
  // A new PIN sent with a PIN that is already the person's own changes nothing: the sign-in page is not a Change My PIN.
  assert.equal((await clockLogin(e1.id, '4821', '3907')).status, 200); assert.equal((await clockLogin(e1.id, '3907')).status, 401); assert.equal((await clockLogin(e1.id, '4821')).status, 200);
  assert.equal((await clockLogin(e2.id, '6274', '7733')).status, 200);
  const list = (await call('GET', '/api/admin/employees', null, office)).body;
  assert.ok(list.every((e) => e.pin_hash === undefined) && list.find((e) => e.name === 'Alex').has_pin === true);
  assert.deepEqual((await call('GET', '/api/clock/roster')).body.map((e) => e.name), ['Alex', 'Blake']);
});

test('starter PINs: two phones choosing together leave one winner, the old 0000 works once more, a reset makes the person choose again and ends open sign-ins', async () => {
  const mk = async (b) => (await call('POST', '/api/admin/employees', b, owner)).body, row = async (id) => (await q('SELECT pin_hash IS NOT NULL AS has_pin, pin_starter, pin_default, pin_failed FROM employees WHERE id=$1', [id]))[0];
  // Phone on file: the starter is its last 4 digits. Her own PIN cannot be the end of her phone number.
  const cam = await mk({ name: 'Cam', phone: '(555) 010-4477' }); assert.equal(cam.has_pin, true); assert.equal(cam.pin_starter, true); assert.equal(cam.pin_default, true);
  assert.equal((await clockLogin(cam.id, '4477')).status, 409);
  for (const no of ['4477', '0104477', '104477']) assert.equal((await clockLogin(cam.id, '4477', no)).status, 400);
  assert.equal((await row(cam.id)).pin_failed, 0);
  const both = await Promise.all([clockLogin(cam.id, '4477', '5082'), clockLogin(cam.id, '4477', '6193')]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 401]);   // one wins; the other is told the PIN is not right
  const won = both[0].status === 200 ? '5082' : '6193', lost = won === '5082' ? '6193' : '5082';
  assert.equal((await clockLogin(cam.id, won)).status, 200); assert.equal((await clockLogin(cam.id, lost)).status, 401);
  // A phone whose last 4 are a refused PIN, or with fewer than 4 digits, gives no starter.
  for (const [name, phone] of [['Dee', '555-010-1111'], ['Eli', '555-010-3456'], ['Fay', '12']]) { const e = await mk({ name, phone }); assert.equal(e.has_pin, false, name); assert.equal(e.pin_starter, false); }
  assert.ok(!(await call('GET', '/api/clock/roster')).body.some((e) => ['Dee', 'Eli', 'Fay'].includes(e.name)));
  // A person on the automatic 0000 from before this change (automatic flag on, no phone): 0000 still works, only to choose.
  const { hashPassword } = await import('../server/auth.js');
  const gus = await mk({ name: 'Gus' }); await q('UPDATE employees SET pin_hash=$2, pin_default=true, pin_starter=true WHERE id=$1', [gus.id, await hashPassword('0000')]);
  assert.equal((await clockLogin(gus.id, '0000')).status, 409);
  assert.equal((await call('PUT', `/api/admin/employees/${gus.id}`, { hourly_rate: 31, phone: '' }, owner)).status, 200);   // an ordinary Edit save never takes the PIN away
  assert.deepEqual(await row(gus.id), { has_pin: true, pin_starter: true, pin_default: true, pin_failed: 0 }); assert.equal((await clockLogin(gus.id, '0000')).status, 409);
  assert.equal((await call('PUT', `/api/admin/employees/${gus.id}`, { phone: '555-010-2468' }, office)).status, 200);   // adding a phone moves the starter to its last 4
  assert.equal((await clockLogin(gus.id, '0000')).status, 401); assert.equal((await clockLogin(gus.id, '2468')).status, 409);
  assert.equal((await call('PUT', `/api/admin/employees/${gus.id}`, { phone: '' }, office)).status, 200);   // taking the phone off keeps the starter in use, no longer marked as following a phone
  assert.deepEqual(await row(gus.id), { has_pin: true, pin_starter: true, pin_default: false, pin_failed: 0 }); assert.equal((await clockLogin(gus.id, '2468')).status, 409);
  await q('UPDATE employees SET pin_hash=$2, pin_default=true, pin_starter=true WHERE id=$1', [gus.id, await hashPassword('0000')]);
  const g = await clockLogin(gus.id, '0000', '3719'); assert.equal(g.status, 200); assert.equal((await clockLogin(gus.id, '0000')).status, 401);   // used once, never again
  // The automatic flag alone (a person added by the program from before this change, during an update) still counts as a starter.
  await q('UPDATE employees SET pin_hash=$2, pin_default=true, pin_starter=false WHERE id=$1', [cam.id, await hashPassword('4477')]);
  assert.equal((await clockLogin(cam.id, '4477')).status, 409); const camC = await clockLogin(cam.id, '4477', '5082'); assert.equal(camC.status, 200); assert.deepEqual(await row(cam.id), { has_pin: true, pin_starter: false, pin_default: false, pin_failed: 0 });
  // A PIN the office typed before this change (neither flag) signs in directly and is not asked to choose.
  const hal = await mk({ name: 'Hal' }); await q('UPDATE employees SET pin_hash=$2 WHERE id=$1', [hal.id, await hashPassword('1234')]); assert.equal((await clockLogin(hal.id, '1234')).status, 200);
  // Reset PIN: a starter again, the person must choose again, and their open Time Clock sign-ins end. An ordinary Edit save signs nobody out.
  assert.equal((await call('GET', '/api/clock/home', null, camC.cookie)).status, 200);
  assert.equal((await call('PUT', `/api/admin/employees/${cam.id}`, { hourly_rate: 22, phone: '(555) 010-4477' }, owner)).status, 200); assert.equal((await call('GET', '/api/clock/home', null, camC.cookie)).status, 200); assert.equal((await clockLogin(cam.id, '5082')).status, 200);
  assert.equal((await call('PUT', `/api/admin/employees/${cam.id}/pin`, { pin: '8306' }, office)).status, 200);
  assert.equal((await call('GET', '/api/clock/home', null, camC.cookie)).status, 401); assert.equal((await clockLogin(cam.id, '5082')).status, 401);
  assert.equal((await clockLogin(cam.id, '8306')).status, 409); assert.equal((await clockLogin(cam.id, '8306', '8306')).status, 400);   // not the starter just used
  const again = await clockLogin(cam.id, '8306', '5082'); assert.equal(again.status, 200);
  assert.equal((await call('PUT', `/api/admin/employees/${cam.id}/pin`, { default: true }, office)).status, 200); assert.equal((await call('GET', '/api/clock/home', null, again.cookie)).status, 401); assert.equal((await clockLogin(cam.id, '4477')).status, 409);
  await q(`UPDATE employees SET active=false WHERE name IN ('Cam','Dee','Eli','Fay','Gus','Hal')`);   // off the lists the later tests read
});

test('PIN sign-in: wrong PIN rejected, 5 misses lock the employee, a field session cannot reach office data', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await clockLogin(e2.id, '0000')).status, 401);
  assert.equal((await clockLogin(e2.id, '7733')).status, 429);
  assert.equal((await clockLogin('not-an-id', '1234')).status, 401);
  const r = await clockLogin(e1.id, '4821'); assert.equal(r.status, 200); e1c = r.cookie;
  assert.equal((await call('GET', '/api/projects', null, e1c)).status, 403);
  assert.equal((await call('GET', '/api/dashboard', null, e1c)).status, 403);
  assert.equal((await call('GET', '/api/time/entries', null, e1c)).status, 403);
  assert.equal((await call('GET', '/api/clock/home')).status, 401);
  assert.equal((await call('GET', '/api/clock/home', null, office)).status, 401); // office login is not a clock session
  await q('UPDATE employees SET pin_failed=0, pin_locked_until=NULL WHERE id=$1', [e2.id]);
});

test('clock home lists active projects with their trades from the project outline', async () => {
  const h = (await call('GET', '/api/clock/home', null, e1c)).body;
  assert.equal(h.open, null); assert.equal(h.projects.length, 1);
  assert.deepEqual(h.projects[0].trades.map((t) => t.name).sort(), ['Demolition', 'Drywall']);
});

test('clock in needs an active project and a trade on that project; one open shift at a time; geofence enforced', async () => {
  assert.equal((await call('POST', '/api/clock/in', { projectId: '00000000-0000-0000-0000-000000000000' }, e1c)).status, 400);
  assert.equal((await call('POST', '/api/clock/in', { projectId: pid, projectTradeId: '00000000-0000-0000-0000-000000000000' }, e1c)).status, 400);
  await q(`UPDATE projects SET lat=28.5383, lng=-81.3792, geofence_required=true, geofence_miles=1 WHERE id=$1`, [pid]);
  assert.equal((await call('POST', '/api/clock/in', { projectId: pid, projectTradeId: demo }, e1c)).status, 403);                       // no location
  assert.equal((await call('POST', '/api/clock/in', { projectId: pid, projectTradeId: demo, gps: { lat: 28.7, lng: -81.3 } }, e1c)).status, 403); // ~11 miles away
  const ok = await call('POST', '/api/clock/in', { projectId: pid, projectTradeId: demo, gps: { lat: 28.5390, lng: -81.3800, accuracy: 12 } }, e1c);
  assert.equal(ok.status, 200);
  assert.equal((await call('POST', '/api/clock/in', { projectId: pid, projectTradeId: demo, gps: { lat: 28.5390, lng: -81.3800 } }, e1c)).status, 409);
  const act = (await call('GET', '/api/time/active', null, office)).body;
  assert.deepEqual([act.length, act[0].employee, act[0].project, act[0].trade], [1, 'Alex', 'Site A', 'Demolition']);
  assert.equal((await call('GET', '/api/time/active', null, e1c)).status, 403);
});

test('clock out: trade hours must add up; labor posts to the project trades automatically', async () => {
  await q(`UPDATE time_entries SET clock_in = now() - interval '8 hours 30 minutes' WHERE status='open'`);
  assert.equal((await call('POST', '/api/clock/out', { lines: [{ projectTradeId: demo, hours: 5 }, { projectTradeId: dry, hours: 3 }] }, e1c)).status, 400); // 8.0 of 8.5
  assert.equal((await call('POST', '/api/clock/out', { lines: [{ projectTradeId: '00000000-0000-0000-0000-000000000000', hours: 8.5 }] }, e1c)).status, 400);
  const out = await call('POST', '/api/clock/out', { lines: [{ projectTradeId: demo, hours: 5.5 }, { projectTradeId: dry, hours: 3 }], notes: 'done' }, e1c);
  assert.equal(out.status, 200); assert.equal(out.body.totalHours, 8.5);
  assert.equal((await call('POST', '/api/clock/out', {}, e1c)).status, 409);
  const costs = (await call('GET', `/api/projects/${pid}/costs`, null, owner)).body.labor;
  assert.deepEqual(costs.map((l) => [l.trade, l.employee, l.hours, l.pay]), [['Demolition', 'Alex', 5.5, 110], ['Drywall', 'Alex', 3, 60]]);
  const p = (await call('GET', `/api/projects/${pid}`, null, office)).body;
  assert.equal(p.trades.find((t) => t.name === 'Demolition').laborCost, 110); assert.equal(p.totals.laborCost, 170);
  assert.equal((await call('GET', '/api/time/active', null, office)).body.length, 0);
});

test('weekly overtime: hours past 40 cost 1.5x, shared across the week, and follow the entries when edited', async () => {
  // Alex already has 8.5h on today's week; use a clean past week for exact numbers
  const day = (d) => `2026-09-0${d}`; // Mon 7 Sep 2026 is day 7 -> use 7,8,9,10 plus 11
  for (const d of ['2026-09-07', '2026-09-08', '2026-09-09', '2026-09-10', '2026-09-11']) {
    // an old week is past what an employee can add themselves, so the office adds these days
    const r = await call('POST', '/api/time/entries', { employeeId: e1.id, date: d, projectId: pid, projectTradeId: demo, hours: 9 }, office); assert.equal(r.status, 200);
  }
  const wk = (await call('GET', `/api/projects/${pid}/costs`, null, owner)).body.labor.find((l) => l.trade === 'Demolition');
  // this week's 5.5h*20=110 plus 45h in the past week: 40*20 + 5*30 = 950
  assert.equal(wk.pay, 110 + 950); assert.equal(wk.hours, 5.5 + 45);
  // office shortens one day: 36h -> no overtime at all
  const entries = (await call('GET', '/api/time/entries?from=2026-09-07&to=2026-09-11', null, office)).body;
  assert.equal(entries.length, 5); assert.ok(entries.every((e) => e.method === 'Manual'));
  const one = entries[0];
  assert.equal((await call('PUT', `/api/time/entries/${one.id}`, { totalHours: 4, lines: [{ projectTradeId: demo, hours: 3 }] }, office)).status, 400); // lines must match
  assert.equal((await call('PUT', `/api/time/entries/${one.id}`, { totalHours: 4, lines: [{ projectTradeId: demo, hours: 4 }] }, office)).status, 200);
  const after = (await call('GET', `/api/projects/${pid}/costs`, null, owner)).body.labor.find((l) => l.trade === 'Demolition');
  assert.equal(after.hours, 5.5 + 40); assert.equal(after.pay, 110 + 40 * 20);
  assert.equal((await call('DELETE', `/api/time/entries/${one.id}`, null, office)).status, 200);
  const gone = (await call('GET', `/api/projects/${pid}/costs`, null, owner)).body.labor.find((l) => l.trade === 'Demolition');
  assert.equal(gone.hours, 5.5 + 36); assert.equal(gone.pay, 110 + 36 * 20);
  assert.equal((await call('PUT', `/api/time/entries/${one.id}`, { notes: 'x' }, office)).status, 404);
});

test('manual entries cannot be in the future or absurd; money rules still hold', async () => {
  assert.equal((await call('POST', '/api/clock/manual', { date: '2099-01-01', projectId: pid, hours: 8 }, e1c)).status, 400);
  const tooMany = await call('POST', '/api/clock/manual', { date: shift(todayEastern(), -1), projectId: pid, hours: 20 }, e1c); assert.equal(tooMany.status, 400); assert.match(tooMany.body.error, /Hours must be between/);
  assert.equal((await call('POST', '/api/clock/manual', { date: '2026-13-07', projectId: pid, hours: 8 }, e1c)).status, 400);
});

test('an employee adds a day by hand only for today or the 14 days before it; the office has no such limit', async () => {
  const today = todayEastern(), alerts = async () => (await q(`SELECT count(DISTINCT title)::int AS n FROM notifications WHERE title LIKE 'Day added by hand:%'`))[0].n;
  const count = async () => (await q('SELECT count(*)::int AS n FROM time_entries'))[0].n, n0 = await count(), a0 = await alerts();
  assert.equal((await call('GET', '/api/clock/home', null, e1c)).body.manualFrom, shift(today, -14));   // the form's calendar starts here
  const old = await call('POST', '/api/clock/manual', { date: shift(today, -15), projectId: pid, projectTradeId: demo, hours: 8 }, e1c);
  assert.equal(old.status, 400); assert.match(old.body.error, /^You can add a day yourself only for the last 14 days \(back to [A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}\)\. For an older day, ask the office to add it for you\.$/);
  assert.equal((await call('POST', '/api/clock/manual', { date: '2026-09-07', projectId: pid, projectTradeId: demo, hours: 8 }, e1c)).status, 400);
  assert.equal(await count(), n0); assert.equal(await alerts(), a0);   // nothing saved, nobody alerted
  const edge = await call('POST', '/api/clock/manual', { date: shift(today, -14), projectId: pid, projectTradeId: demo, hours: 8 }, e1c); assert.equal(edge.status, 200);
  assert.equal(await alerts(), a0 + 1);
  const byOffice = await call('POST', '/api/time/entries', { employeeId: e1.id, date: shift(today, -15), projectId: pid, projectTradeId: demo, hours: 8 }, office); assert.equal(byOffice.status, 200);
  // the office moves a day added by hand to any past date, never to a future one
  assert.equal((await call('PUT', `/api/time/entries/${byOffice.body.id}`, { date: shift(today, 1) }, office)).status, 400);
  assert.equal((await call('PUT', `/api/time/entries/${byOffice.body.id}`, { date: shift(today, -40) }, office)).status, 200);
  for (const id of [edge.body.id, byOffice.body.id]) assert.equal((await call('DELETE', `/api/time/entries/${id}`, null, office)).status, 200);   // later tests count on the weeks as they were
});

test('settings: office can read, only approvers change; overtime rule change applies on recalculate', async () => {
  await q(`INSERT INTO app_users(email,name,role,password_hash) VALUES ('sub@x.net','s','Sub Admin',$1)`, [await hashPassword('correct horse battery')]);
  const sub = await login('sub@x.net');
  assert.equal((await call('GET', '/api/settings/timeclock', null, office)).status, 200);
  assert.equal((await call('PUT', '/api/settings/timeclock', { otAfter: 30 }, pm)).status, 403);
  assert.equal((await call('PUT', '/api/settings/timeclock', { otEnabled: false }, office)).status, 403); // Exec Assistant cannot change pay rules
  assert.equal((await call('PUT', '/api/settings/timeclock', { otAfter: 500 }, sub)).status, 400);
  assert.equal((await call('PUT', '/api/settings/timeclock', { dayStart: '7am' }, sub)).status, 400);
  // lower the overtime threshold: the 36h past week now has 6h of overtime (30h regular at $20 + 6h at $30)
  assert.equal((await call('PUT', '/api/settings/timeclock', { otAfter: 30 }, sub)).status, 200);
  assert.equal((await call('POST', '/api/time/recalculate', {}, sub)).status, 200);
  const l = (await call('GET', `/api/projects/${pid}/costs`, null, owner)).body.labor.find((x) => x.trade === 'Demolition');
  assert.equal(l.pay, 5.5 * 20 + 30 * 20 + 6 * 30);
});

test('pay rates: only the Super Admin sees or sets them, anywhere', async () => {
  // office staff may add and edit employees, but cannot set, change or see a rate
  assert.equal((await call('POST', '/api/admin/employees', { name: 'Casey', hourly_rate: 30 }, office)).status, 403);
  const c = await call('POST', '/api/admin/employees', { name: 'Casey' }, office); assert.equal(c.status, 200);
  assert.equal((await call('PUT', `/api/admin/employees/${e1.id}`, { hourly_rate: 99 }, office)).status, 403); assert.equal((await call('PUT', `/api/admin/employees/${e1.id}`, { pay_type: 'daily' }, office)).status, 403);
  assert.equal((await call('PUT', `/api/admin/employees/${e1.id}`, { phone: '407-555-0101' }, office)).status, 200);
  const seen = (await call('GET', '/api/admin/employees', null, office)).body; assert.ok(seen.every((r) => !('hourly_rate' in r) && !('pay_type' in r)));
  assert.deepEqual((await call('GET', '/api/admin/employees', null, owner)).body.find((r) => r.id === e1.id).hourly_rate, 20); assert.equal((await call('PUT', `/api/admin/employees/${e1.id}`, { hourly_rate: 21 }, owner)).status, 200);
  await call('PUT', `/api/admin/employees/${e1.id}`, { hourly_rate: 20 }, owner);
  // project costs: hours and cost by trade for everyone, per-employee pay only for the owner
  const o = (await call('GET', `/api/projects/${pid}/costs`, null, owner)).body, a = (await call('GET', `/api/projects/${pid}/costs`, null, office)).body;
  assert.ok(o.labor.length > 0 && o.labor.every((l) => typeof l.pay === 'number')); assert.ok(a.labor.every((l) => l.pay === null && l.hours > 0)); assert.deepEqual(a.laborByTrade, o.laborByTrade); assert.ok(!JSON.stringify(a).includes('"rate"'));
  // reports
  const run = (cookie, source) => call('POST', '/api/reports/run', { source }, cookie);
  const lab = (await run(office, 'labor')).body.rows; assert.ok(lab.length && lab.every((r) => r.rate === null && r.pay === null)); assert.ok((await run(owner, 'labor')).body.rows.every((r) => typeof r.rate === 'number'));
  assert.equal((await run(office, 'employees')).status, 403); assert.equal((await run(owner, 'employees')).status, 200);
  // the crew member's own screen shows hours, never pay
  const cl = await clockLogin(e1.id, '4821'); const home = (await call('GET', '/api/clock/home', null, cl.cookie)).body; assert.ok(!('estPay' in home.weekTotals)); assert.ok(!JSON.stringify(home).includes('hourly'));
});
