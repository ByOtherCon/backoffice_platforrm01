import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
process.env.PUBLIC_URL = 'https://desk.example'; process.env.SECRET_KEY = 'test-secret-key-0123456789';
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const bd = await import('../server/bids.js');
const tc = await import('../server/timeclock.js');
const { todayEastern, shift } = await import('../src/lib/estimating.ts');
const today = todayEastern(), yesterday = shift(today, -1);

// the mailbox stands in: every email "sent" is kept here as its raw text
let sent = [], gmailDown = false;
const gmail = async (url, opts = {}) => {
  if (String(url).includes('oauth2.googleapis.com/token')) return { ok: true, json: async () => ({ access_token: 'tok', expires_in: 3600 }) };
  if (String(url).endsWith('/messages/send')) { if (gmailDown) return { ok: false, status: 500, json: async () => ({}) }; sent.push(Buffer.from(JSON.parse(opts.body).raw, 'base64url').toString()); return { ok: true, json: async () => ({}) }; }
  return { ok: true, json: async () => ({}) };
};
const subjectOf = (raw) => Buffer.from(raw.match(/Subject: =\?UTF-8\?B\?([^?]+)\?=/)[1], 'base64').toString();
const toOf = (raw) => raw.match(/^To: (.+)$/m)[1].trim();
const settle = async () => { for (let i = 0; i < 100; i++) { await new Promise((r) => setTimeout(r, 30)); const [{ n }] = await q(`SELECT count(*)::int AS n FROM email_outbox WHERE status='Queued'`); if (!n) { await new Promise((r) => setTimeout(r, 60)); return; } } };

let base, owner, sub, office, pm, ids = {}, pid, demo, ada, ben, cal;
async function call(method, path, body, cookie) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}
const login = async (email) => (await call('POST', '/api/login', { email, password: 'correct horse battery' })).cookie;
// The office types a starter, the employee signs in with it and chooses their own PIN: the cookie of that sign-in.
const give = async (e, own) => { assert.equal((await call('PUT', `/api/admin/employees/${e.id}/pin`, { pin: '9153' }, office)).status, 200); const r = await call('POST', '/api/clock/login', { employeeId: e.id, pin: '9153', newPin: own }); assert.equal(r.status, 200); return r.cookie; };
const alerts = async (entryId) => q(`SELECT u.email, n.title, n.body, n.link, n.kind FROM notifications n JOIN app_users u ON u.id=n.user_id WHERE n.dedupe_key=$1 ORDER BY u.email`, ['inj:' + entryId]);
const injuryAlerts = async () => (await q(`SELECT count(*)::int AS n FROM notifications WHERE kind='injury'`))[0].n;
const TOLD = ['office@x.net', 'owner@x.net', 'sub@x.net'];
// a shift that started some hours ago, then the clock-out
const shiftOut = async (e, cookie, hours, body, path = '/api/clock') => {
  assert.equal((await call('POST', path + '/in', { projectId: pid }, cookie)).status, 200);
  await q(`UPDATE time_entries SET clock_in = now() - make_interval(hours => $2) WHERE employee_id=$1 AND status='open'`, [e.id, hours]);
  const r = await call('POST', path + '/out', { lines: [{ projectTradeId: demo, hours }], ...body }, cookie); assert.equal(r.status, 200, JSON.stringify(r.body));
  return (await q(`SELECT id FROM time_entries WHERE employee_id=$1 AND method='Clock' ORDER BY clock_out DESC LIMIT 1`, [e.id]))[0].id;
};

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, n, r] of [['owner@x.net', 'Olive Owner', 'Super Admin'], ['sub@x.net', 'Sam Second', 'Sub Admin'], ['office@x.net', 'Edie Desk', 'Exec Assistant'], ['pm@x.net', 'Pat Manager', 'Project Manager']]) ids[e.split('@')[0]] = (await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4) RETURNING id', [e, n, r, h]))[0].id;
  bd.setGoogleFetch(gmail); process.env.GOOGLE_CLIENT_ID = 'id'; process.env.GOOGLE_CLIENT_SECRET = 'secret';
  await q(`INSERT INTO integrations(name,data) VALUES ('gmail',$1)`, [{ email: 'mailbox@x.net', refresh: bd.seal('r'), canSend: true }]);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
  owner = await login('owner@x.net'); sub = await login('sub@x.net'); office = await login('office@x.net'); pm = await login('pm@x.net');
  const tDemo = (await call('POST', '/api/admin/trades', { name: 'Demolition' }, office)).body.id, gc = (await call('POST', '/api/admin/gcs', { name: 'Made Up Builders' }, office)).body.id;
  pid = (await call('POST', '/api/projects', { name: 'Sample Cafe Fit-Out', gcId: gc, client: 'C', address: 'A', trades: [{ tradeId: tDemo, amount: 50000 }] }, office)).body.id;
  demo = (await call('GET', `/api/projects/${pid}`, null, office)).body.trades[0].id;
  ada = (await call('POST', '/api/admin/employees', { name: 'Ada Sample', hourly_rate: 20 }, owner)).body;
  ben = (await call('POST', '/api/admin/employees', { name: 'Ben Example', hourly_rate: 20 }, owner)).body;
  cal = (await call('POST', '/api/admin/employees', { name: 'Cal Madeup', hourly_rate: 20 }, owner)).body;
});
after(async () => { server.close(); await pool.end(); });

test('an injury ticked at clock-out alerts and emails the owner, Sub Admins and the Exec Assistant with who, where, when and what happened; a clean clock-out tells nobody', async () => {
  const a = await give(ada, '2580');
  const clean = await shiftOut(ada, a, 2, { injured: false, notes: 'All good' }); await settle();
  assert.equal(await injuryAlerts(), 0); assert.equal(sent.length, 0); assert.deepEqual(await alerts(clean), []);
  const id = await shiftOut(ada, a, 3, { injured: true, injuryNote: 'Cut left hand on a stud.', notes: 'Left early' }); await settle();
  const n = await alerts(id); assert.deepEqual(n.map((x) => x.email), TOLD);   // not the Project Manager
  assert.match(n[0].title, /^Injury reported: Ada Sample, /); assert.equal(n[0].link, `#/timepay/${today}`); assert.equal(n[0].kind, 'injury');
  assert.match(n[0].body, /Job: Sample Cafe Fit-Out/); assert.match(n[0].body, /Clocked out: .+ \d{1,2}:\d{2} (AM|PM) Eastern/); assert.match(n[0].body, /What happened: Cut left hand on a stud\./); assert.match(n[0].body, /Notes for the day: Left early/);
  assert.deepEqual(sent.map(toOf).sort(), TOLD); const m = sent.find((x) => toOf(x) === 'owner@x.net');
  assert.match(subjectOf(m), /^Injury reported: Ada Sample, /); assert.match(m, /Hello Olive Owner,/); assert.match(m, /Employee: Ada Sample/); assert.match(m, /Job: Sample Cafe Fit-Out/); assert.match(m, /Eastern/);
  assert.match(m, /What happened: Cut left hand on a stud\./); assert.ok(m.includes(`https://desk.example/#/timepay/${today}`));
  // the day's row in Time & Pay carries the mark and the note
  const row = (await call('GET', `/api/time/entries?from=${today}&to=${today}`, null, office)).body.find((e) => e.id === id); assert.equal(row.injured, true); assert.equal(row.injuryNote, 'Cut left hand on a stud.');
});

test('one alert per day entry: saving a day that already has the mark, or taking it off and putting it back, tells nobody again', async () => {
  const id = (await q(`SELECT id FROM time_entries WHERE employee_id=$1 AND injured`, [ada.id]))[0].id; sent = []; const before = await injuryAlerts();
  assert.equal((await call('PUT', `/api/time/entries/${id}`, { notes: 'Seen by the office', injured: true }, office)).status, 200);
  assert.equal((await call('PUT', `/api/time/entries/${id}`, { injured: false }, office)).status, 200); assert.equal((await call('PUT', `/api/time/entries/${id}`, { injured: true }, office)).status, 200);
  await settle(); assert.equal(await injuryAlerts(), before); assert.equal(sent.length, 0);
});

test('Finish Your Last Day, a day added by hand, and the office adding a day: each one with the injury box ticked alerts once', async () => {
  // a day left open yesterday, finished today with the time the person stopped
  const b = await give(ben, '6021'); assert.equal((await call('POST', '/api/clock/in', { projectId: pid }, b)).status, 200);
  await q(`UPDATE time_entries SET work_date=$2, clock_in=$3 WHERE employee_id=$1 AND status='open'`, [ben.id, yesterday, tc.easternToDate(yesterday, '07:00')]);
  sent = []; const late = await call('POST', '/api/clock/out', { outTime: '15:30', lines: [{ projectTradeId: demo, hours: 8.5 }], injured: true, injuryNote: 'Twisted ankle on the stairs' }, b); assert.equal(late.status, 200, JSON.stringify(late.body));
  const lastDay = (await q(`SELECT id FROM time_entries WHERE employee_id=$1 AND work_date=$2`, [ben.id, yesterday]))[0].id; await settle();
  let n = await alerts(lastDay); assert.deepEqual(n.map((x) => x.email), TOLD); assert.equal(n[0].link, `#/timepay/${yesterday}`); assert.match(n[0].body, /Clocked out: .+ 3:30 PM Eastern/); assert.match(n[0].body, /Twisted ankle on the stairs/); assert.equal(sent.length, 3);
  // a day the crew member types in themselves
  sent = []; const typed = await call('POST', '/api/clock/manual', { date: today, projectId: pid, hours: 4, lines: [{ projectTradeId: demo, hours: 4 }], injured: true, injuryNote: 'Dust in the eye' }, b); assert.equal(typed.status, 200, JSON.stringify(typed.body)); await settle();
  n = await alerts(typed.body.id); assert.deepEqual(n.map((x) => x.email), TOLD); assert.match(n[0].body, /typed in by hand/); assert.match(n[0].body, /Dust in the eye/); assert.equal(sent.length, 3);
  // a day the office adds for someone; with no note the alert says so
  sent = []; const added = await call('POST', '/api/time/entries', { employeeId: cal.id, date: yesterday, projectId: pid, hours: 6, injured: true, lines: [{ projectTradeId: demo, hours: 6 }] }, office); assert.equal(added.status, 200, JSON.stringify(added.body)); await settle();
  n = await alerts(added.body.id); assert.deepEqual(n.map((x) => x.email), TOLD); assert.match(n[0].title, /^Injury reported: Cal Madeup, /); assert.match(n[0].body, /What happened: Nothing was typed\./); assert.equal(sent.length, 3);
  // a day added without the box ticked alerts nobody about an injury
  const before = await injuryAlerts(); assert.equal((await call('POST', '/api/time/entries', { employeeId: cal.id, date: today, projectId: pid, hours: 5, lines: [{ projectTradeId: demo, hours: 5 }] }, office)).status, 200); assert.equal(await injuryAlerts(), before);
});

test('an edit that turns the mark on alerts: by the office in Time & Pay, and by the crew member on their own recent day', async () => {
  const day = (await q(`SELECT id FROM time_entries WHERE employee_id=$1 AND work_date=$2`, [cal.id, today]))[0].id; sent = [];
  assert.equal((await call('PUT', `/api/time/entries/${day}`, { notes: 'Checked' }, office)).status, 200); await settle(); assert.deepEqual(await alerts(day), []);   // an edit that leaves it off
  assert.equal((await call('PUT', `/api/time/entries/${day}`, { injured: true }, office)).status, 200); await settle();
  assert.deepEqual((await alerts(day)).map((x) => x.email), TOLD); assert.equal(sent.length, 3);
  // the crew member's own clean day, changed by them to say they were hurt
  const a = (await call('POST', '/api/clock/login', { employeeId: ada.id, pin: '2580' })).cookie, clean = (await q(`SELECT id FROM time_entries WHERE employee_id=$1 AND NOT injured`, [ada.id]))[0].id; sent = [];
  assert.equal((await call('PUT', `/api/clock/entries/${clean}`, { injured: true, injuryNote: 'Back hurt after lifting board' }, a)).status, 200); await settle();
  const n = await alerts(clean); assert.deepEqual(n.map((x) => x.email), TOLD); assert.match(n[0].body, /Back hurt after lifting board/); assert.equal(sent.length, 3);
});

test('the office\'s own Time Clock tab alerts the same way, and an email that cannot be sent never stops the clock-out', async () => {
  assert.equal((await call('PUT', `/api/admin/users/${ids.pm}`, { employeeId: cal.id }, owner)).status, 200); pm = await login('pm@x.net');
  gmailDown = true; sent = [];
  const id = await shiftOut(cal, pm, 2, { injured: true, injuryNote: 'Hit head on a soffit' }, '/api/me/clock'); await settle();
  assert.equal((await q('SELECT status FROM time_entries WHERE id=$1', [id]))[0].status, 'complete');   // the clock-out is saved
  assert.deepEqual((await alerts(id)).map((x) => x.email), TOLD); assert.equal(sent.length, 0);       // the alert is in the app; the emails wait to be tried again
  // an email is marked as taken before it is tried, so give the three tries a moment to be written down as failed
  const failed = async () => (await q(`SELECT count(*)::int AS n FROM email_outbox WHERE dedupe_key LIKE $1 AND status='Failed'`, [`alert:inj:${id}:%`]))[0].n;
  for (let i = 0; i < 100 && (await failed()) < 3; i++) await new Promise((r) => setTimeout(r, 30));
  assert.equal(await failed(), 3);
  gmailDown = false;
  // even when the alert itself cannot be raised, the clock-out answers normally
  const a = (await call('POST', '/api/clock/login', { employeeId: ada.id, pin: '2580' })).cookie;
  await q('ALTER TABLE notifications RENAME TO notifications_away');
  try { const last = await shiftOut(ada, a, 1, { injured: true, injuryNote: 'Scraped knee' }); assert.equal((await q('SELECT injured FROM time_entries WHERE id=$1', [last]))[0].injured, true); }
  finally { await q('ALTER TABLE notifications_away RENAME TO notifications'); }
});

test('one person who cannot be told does not stop the alert for the others', async () => {
  // the alert for the Sub Admin is made to fail in the database, whoever comes first in the list
  await q(`CREATE FUNCTION test_block() RETURNS trigger AS $$ BEGIN IF NEW.kind='injury' AND NEW.user_id='${ids.sub}' THEN RAISE EXCEPTION 'made to fail'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
  await q('CREATE TRIGGER test_block BEFORE INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION test_block()');
  try {
    sent = []; const added = await call('POST', '/api/time/entries', { employeeId: ben.id, date: shift(today, -2), projectId: pid, hours: 3, injured: true, injuryNote: 'Bruised shoulder', lines: [{ projectTradeId: demo, hours: 3 }] }, office); assert.equal(added.status, 200, JSON.stringify(added.body)); await settle();
    assert.deepEqual((await alerts(added.body.id)).map((x) => x.email), ['office@x.net', 'owner@x.net']); assert.deepEqual(sent.map(toOf).sort(), ['office@x.net', 'owner@x.net']);
  } finally { await q('DROP TRIGGER test_block ON notifications'); await q('DROP FUNCTION test_block()'); }
});

test('the injury alert is the one alert that still emails at once, whatever the day; it is in each person\'s next daily alert email as well', async () => {
  const da = await import('../server/dailyAlerts.js');
  await q('DELETE FROM alert_digests'); await q(`UPDATE notifications SET emailed_at = created_at WHERE kind <> 'injury'`);   // only the injury alerts above are still waiting
  assert.equal((await q(`SELECT count(*)::int AS n FROM email_outbox WHERE kind='user_alert' AND dedupe_key LIKE 'alert:inj:%'`))[0].n > 0, true);   // emailed when they were reported, by no timer
  assert.equal((await da.dailyAlertEmails(new Date('2027-01-09T09:00:00-05:00'))).skipped, 'not a business day');   // a Saturday: the daily email waits, the injury emails above did not
  sent = []; const r = await da.dailyAlertEmails(new Date('2027-01-11T07:00:00-05:00')); assert.ok(r.queued >= 2);
  const m = sent.find((x) => toOf(x) === 'owner@x.net'); assert.match(subjectOf(m), /^Your Alerts For Monday, January 11: \d+ Items?$/); assert.match(m, /TIME CLOCK \(\d+\)/); assert.match(m, /Injury reported: Ada Sample, /); assert.match(m, /What happened: Cut left hand on a stud\./);
  assert.ok(m.includes(`Open: https://desk.example/#/timepay/${today}`));
});
