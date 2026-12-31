import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
process.env.PUBLIC_URL = 'https://desk.example'; process.env.SECRET_KEY = 'test-secret-key-0123456789';
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const bd = await import('../server/bids.js');
const cp = await import('../server/compliance.js');
const da = await import('../server/dailyAlerts.js');

// Google stands in: every email "sent" is kept here as its raw text
let sent = [], gmailDown = false;
const gmail = async (url, opts = {}) => {
  if (String(url).includes('oauth2.googleapis.com/token')) return { ok: true, json: async () => ({ access_token: 'tok', expires_in: 3600 }) };
  if (String(url).endsWith('/messages/send')) { if (gmailDown) return { ok: false, status: 500, json: async () => ({}) }; sent.push(Buffer.from(JSON.parse(opts.body).raw, 'base64url').toString()); return { ok: true, json: async () => ({}) }; }
  return { ok: true, json: async () => ({}) };
};
const subjectOf = (raw) => Buffer.from(raw.match(/Subject: =\?UTF-8\?B\?([^?]+)\?=/)[1], 'base64').toString();
const toOf = (raw) => raw.match(/^To: (.+)$/m)[1].trim();
// the email goes out in the background: wait until the outbox has nothing left waiting
const settle = async () => { for (let i = 0; i < 100; i++) { await new Promise((r) => setTimeout(r, 30)); const [{ n }] = await q(`SELECT count(*)::int AS n FROM email_outbox WHERE status='Queued'`); if (!n) { await new Promise((r) => setTimeout(r, 60)); return; } } };

let base, owner, est, pm, ids = {};
const call = async (method, path, body, cookie) => { const r = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: r.status, body: b }; };
const login = async (email) => (await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) })).headers.get('set-cookie').split(';')[0];
before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, n, r] of [['owner@x.net', 'Benny', 'Super Admin'], ['est@x.net', 'Juliana', 'Estimator'], ['pm@x.net', 'Pat', 'Project Manager']]) ids[e.split('@')[0]] = (await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4) RETURNING id', [e, n, r, h]))[0].id;
  bd.setGoogleFetch(gmail); process.env.GOOGLE_CLIENT_ID = 'id'; process.env.GOOGLE_CLIENT_SECRET = 'secret';
  await q(`INSERT INTO integrations(name,data) VALUES ('gmail',$1)`, [{ email: 'office@x.net', refresh: bd.seal('r'), canSend: true }]);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
  owner = await login('owner@x.net'); est = await login('est@x.net'); pm = await login('pm@x.net');
});
after(async () => { server.close(); await pool.end(); });

// The one daily alert email. January 2027, Eastern (five hours behind UTC). Monday the 18th is Martin Luther King Jr. Day.
const at = (day, hm = '07:00') => new Date(`${day}T${hm}:00-05:00`);
const run = async (day, hm) => { sent = []; const r = await da.dailyAlertEmails(at(day, hm)); return { ...r, mail: sent.map((m) => [toOf(m), subjectOf(m)]).sort(), raw: sent }; };
const clear = async () => { for (const t of ['alert_followups', 'alert_digests', 'notifications', 'email_outbox']) await q(`DELETE FROM ${t}`); };
const alert = (to, kind, title, extra = {}) => cp.notifyUser(to, { kind, title, body: `About ${title}.`, link: '#/compliance', dedupe: 'sample:' + title, ...extra });

test('a new message, a reply and a to-do email nobody at once: they are in the bell, and in each person\'s daily email the next business morning', async () => {
  const r = await call('POST', '/api/threads', { subject: 'Sample Wings bid', body: 'Can you price the drywall today?', memberIds: [ids.est, ids.pm] }, owner); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await call('POST', `/api/threads/${r.body.id}/messages`, { body: 'Yes, by 3pm.' }, est)).status, 200);
  assert.equal((await call('POST', '/api/todos', { title: 'Call the sample GC about plans', assignedToId: ids.est, priority: 'High', dueDate: '2030-01-15', notes: 'Ask for the BID SET.' }, owner)).status, 200);
  assert.equal((await call('POST', '/api/todos', { title: 'My own reminder' }, owner)).status, 200);
  await settle(); assert.deepEqual(sent, []); assert.equal((await q('SELECT count(*)::int AS n FROM email_outbox'))[0].n, 0);
  assert.equal((await q(`SELECT count(*)::int AS n FROM notifications WHERE user_id=$1 AND read_at IS NULL`, [ids.est]))[0].n, 2);   // the message and the to-do are under Juliana's bell at once
  const d = await run('2027-01-04'); assert.deepEqual(d.mail, [['est@x.net', 'Your Alerts For Monday, January 4: 1 Item'], ['owner@x.net', 'Your Alerts For Monday, January 4: 1 Item'], ['pm@x.net', 'Your Alerts For Monday, January 4: 1 Item']]);
  const m = d.raw.find((x) => toOf(x) === 'est@x.net'); assert.match(m, /Hello Juliana,/); assert.match(m, /TO-DOS \(1\)/); assert.match(m, /Call the sample GC about plans/); assert.match(m, /Assigned to you by Benny\. Priority: High\. Due: 2030-01-15\. Ask for the BID SET\./);
  assert.doesNotMatch(m, /MESSAGES/);   // Juliana answered in the conversation: it is not listed for her
  assert.match(d.raw.find((x) => toOf(x) === 'pm@x.net'), /2 unread messages from Benny and Juliana: Yes, by 3pm\./); assert.doesNotMatch(d.raw.find((x) => toOf(x) === 'owner@x.net'), /My own reminder/);
});

test('every kind of alert is in the one email under its heading, with its text, when it was raised and a link; what was read or cleared in the platform is left out', async () => {
  await clear();
  for (const [kind, title] of [['approval', 'Payment approval requested'], ['receivable', 'Invoice 104 is 7 days overdue: Sample Plaza'], ['statement', 'Upload the Sample Supply statement'], ['changeorder', 'Change order signed: CO-2, Sample Plaza'], ['extra_work', 'Extra work ticket signed: Sample Plaza'],
    ['labor_budget', 'Labor at 80% of budget: Framing'], ['estimating', 'Bid due tomorrow: Sample Depot'], ['compliance', 'Sample Drywall Co: insurance expires in 5 days'], ['nto', 'Notice to Owner due in 3 days: Sample Plaza'], ['time', 'Time change request: Ada Sample'], ['injury', 'Injury reported: Ada Sample'],
    ['security', 'Your password was changed'], ['sample_kind', 'Something else']]) await alert(ids.est, kind, title);
  const [seen] = await alert(ids.est, 'compliance', 'Already read under the bell'), [gone] = await alert(ids.est, 'compliance', 'Already cleared');
  assert.equal((await call('POST', '/api/notifications/read', { ids: [seen.id] }, est)).status, 200); assert.equal((await call('POST', '/api/notifications/clear', { ids: [gone.id] }, est)).status, 200);
  const d = await run('2027-01-05'); assert.deepEqual(d.mail, [['est@x.net', 'Your Alerts For Tuesday, January 5: 13 Items']]); const m = d.raw[0];
  assert.match(m, /You have 13 alerts in by Other Desk Platform that you have not opened yet\./); assert.doesNotMatch(m, /Already read|Already cleared/);
  assert.deepEqual(m.match(/^[A-Z][A-Z -]+ \(\d+\)\r?$/gm).map((x) => x.trim()), ['PAYMENTS (3)', 'PROJECTS (3)', 'ESTIMATING (1)', 'COMPLIANCE (2)', 'TIME CLOCK (2)', 'ACCOUNT SECURITY (1)', 'OTHER (1)']);
  assert.match(m, /Bid due tomorrow: Sample Depot\r?\nAbout Bid due tomorrow: Sample Depot\.\r?\nRaised [A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d\d [AP]M Eastern\r?\nOpen: https:\/\/desk\.example\/#\/compliance/);
  assert.match(m, /This email goes out once each business day at 7:00 AM Eastern, and only when there is something to list\./);
  assert.equal((await q(`SELECT count(*)::int AS n FROM notifications WHERE user_id=$1 AND emailed_in IS NOT NULL`, [ids.est]))[0].n, 13); assert.equal((await q(`SELECT count(*)::int AS n FROM notifications WHERE user_id=$1 AND read_at IS NULL AND cleared_at IS NULL`, [ids.est]))[0].n, 13);   // the email does not mark anything read in the platform
  assert.deepEqual((await run('2027-01-06')).mail, []);   // each alert is emailed once; nothing new, so no email at all
});

test('Monday to Friday only and never on a bank holiday: what is raised over a weekend and a holiday is combined into the next business day\'s email', async () => {
  await clear(); await alert(ids.pm, 'time', 'Raised on Friday evening');
  for (const [day, why] of [['2027-01-16', 'not a business day'], ['2027-01-17', 'not a business day'], ['2027-01-18', 'not a business day']]) { await alert(ids.pm, 'compliance', 'Raised on ' + day); const r = await run(day, '09:00'); assert.equal(r.skipped, why); assert.deepEqual(r.mail, []); }
  assert.equal((await run('2027-01-19', '06:59')).skipped, 'before the hour');   // not before 7:00 AM Eastern
  const d = await run('2027-01-19', '07:00'); assert.deepEqual(d.mail, [['pm@x.net', 'Your Alerts For Tuesday, January 19: 4 Items']]);
  for (const t of ['Raised on Friday evening', 'Raised on 2027-01-16', 'Raised on 2027-01-17', 'Raised on 2027-01-18']) assert.ok(d.raw[0].includes(t), t);
  assert.equal((await q('SELECT count(*)::int AS n FROM alert_digests'))[0].n, 3);   // nothing was claimed on the days it did not run
});

test('an alert raised after the morning\'s email waits for the next business day; the server being down at 7:00 only delays that day\'s email', async () => {
  await clear(); await alert(ids.pm, 'time', 'Before the morning email');
  assert.deepEqual((await run('2027-01-20', '15:30')).mail, [['pm@x.net', 'Your Alerts For Wednesday, January 20: 1 Item']]);   // the server came back up in the afternoon: still that day's email
  await alert(ids.pm, 'time', 'After the morning email'); await alert(ids.owner, 'approval', 'Later the same day');
  assert.deepEqual((await run('2027-01-20', '16:00')).mail, []);   // one email per person per day, and none for a person whose morning had nothing
  const d = await run('2027-01-21'); assert.deepEqual(d.mail, [['owner@x.net', 'Your Alerts For Thursday, January 21: 1 Item'], ['pm@x.net', 'Your Alerts For Thursday, January 21: 1 Item']]);
  const m = d.raw.find((x) => toOf(x) === 'pm@x.net'); assert.match(m, /After the morning email/); assert.doesNotMatch(m, /Before the morning email/);
});

test('a long day is cut off under each heading (the newest are printed) with how many more are in the platform; the count in the subject is all of them', async () => {
  await clear(); for (let i = 1; i <= da.MAX_PER_HEADING + 3; i++) await alert(ids.pm, 'compliance', `Sample alert number ${String(i).padStart(2, '0')}`); await alert(ids.pm, 'time', 'Sample time alert');
  const d = await run('2027-01-22'); assert.deepEqual(d.mail, [['pm@x.net', `Your Alerts For Friday, January 22: ${da.MAX_PER_HEADING + 4} Items`]]);
  assert.match(d.raw[0], new RegExp(`COMPLIANCE \\(${da.MAX_PER_HEADING + 3}\\)`)); assert.match(d.raw[0], /and 3 more in the platform\./); assert.match(d.raw[0], /Sample alert number 04/); assert.match(d.raw[0], new RegExp(`Sample alert number ${da.MAX_PER_HEADING + 3}`)); assert.doesNotMatch(d.raw[0], /Sample alert number 03/); assert.match(d.raw[0], /Sample time alert/);   // the newest are the ones printed
  assert.deepEqual((await run('2027-01-25')).mail, []);   // the ones not printed were counted in that email: they are not sent again
});

test('never in the email: an alert whose record was deleted, and alerts raised before the daily email was switched on', async () => {
  await clear();
  await alert(ids.pm, 'extra_work', 'Extra work ticket signed: Sample Gone Project', { link: '#/projects/00000000-0000-4000-8000-000000000001/cos' });   // its project is not there any more
  await alert(ids.pm, 'approval', 'Payment approval requested: sample gone', { dedupe: 'req:00000000-0000-4000-8000-000000000002' });                    // nor is this request
  await alert(ids.owner, 'compliance', 'Raised before the change');
  await q(`UPDATE notifications SET emailed_at = created_at WHERE title = 'Raised before the change'`);   // what the migration does to every alert already there, so the first morning is not a burst
  const d = await run('2027-01-26'); assert.deepEqual(d.mail, []);
  assert.equal((await q(`SELECT count(*)::int AS n FROM notifications WHERE user_id=$1 AND emailed_at IS NOT NULL AND emailed_in IS NULL`, [ids.pm]))[0].n, 2);   // looked at once, not every morning
  assert.equal((await q(`SELECT count(*)::int AS n FROM notifications WHERE read_at IS NULL`))[0].n, 3);   // all three are still under the bell
});

test('emails waiting for vendors are not sent through Gmail: only alerts to our own people are; alert emails are not listed on the Compliance page', async () => {
  await clear(); await alert(ids.est, 'time', 'Sample for the outbox'); assert.equal((await run('2027-01-27')).sent, 1);
  assert.ok(!(await call('GET', '/api/outbox', null, owner)).body.emails.some((e) => /Your Alerts/.test(e.subject)));
  sent = []; await cp.queueEmail({ to: 'vendor@sub.example', subject: 'Updated certificate needed', body: 'x', kind: 'coi_request', dedupe: 'v1' });
  const r = await cp.sendQueued(); assert.equal(r.sent, 0); assert.equal(sent.length, 0);
  assert.equal((await q(`SELECT status FROM email_outbox WHERE dedupe_key='v1'`))[0].status, 'Queued');
});

test('without a mailbox to send from nothing is claimed and nothing piles up: the alerts wait and go in the first daily email after it is connected', async () => {
  await clear(); const [gm] = await q(`DELETE FROM integrations WHERE name='gmail' RETURNING data`);
  await alert(ids.est, 'time', 'Raised with no mailbox');
  const r = await run('2027-01-28'); assert.equal(r.skipped, 'mail not connected'); assert.equal((await q('SELECT count(*)::int AS n FROM alert_digests'))[0].n, 0); assert.equal((await q('SELECT count(*)::int AS n FROM email_outbox'))[0].n, 0);
  await q(`INSERT INTO integrations(name,data) VALUES ('gmail',$1)`, [gm.data]);
  assert.deepEqual((await run('2027-01-29')).mail, [['est@x.net', 'Your Alerts For Friday, January 29: 1 Item']]);
});

test('the overdue invoice alert keeps its whole list of invoices; other alert text is shortened', async () => {
  await clear(); const list = Array.from({ length: 30 }, (_, i) => `Invoice ${900 + i} Sample Plaza $1,000.00 ${i + 1} days`).join('; ');
  await alert(ids.pm, 'receivable', 'Sample overdue invoices', { body: list + '; LASTINVOICE' }); await alert(ids.pm, 'compliance', 'Sample long text', { body: 'x'.repeat(700) + ' LASTWORD' });
  const d = await run('2027-02-01'); const m = d.raw[0].replace(/=\r?\n/g, '').replace(/\r?\n/g, ' '); assert.ok(m.includes('LASTINVOICE')); assert.ok(!m.includes('LASTWORD'));
});

test('more people than one batch: every email still leaves in the same run', async () => {
  await clear(); const n = cp.SEND_BATCH + 5;
  const made = await q(`INSERT INTO app_users(email,name,role,password_hash) SELECT 'batch' || g || '@x.net', 'Sample ' || g, 'Employee', 'x' FROM generate_series(1, $1::int) g RETURNING id`, [n]);
  try { for (const u of made) await alert(u.id, 'time', 'Sample batch alert'); const d = await run('2027-02-02'); assert.equal(d.queued, n); assert.equal(d.sent, n); assert.equal(d.raw.length, n); }
  finally { await q('DELETE FROM app_users WHERE id = ANY($1::uuid[])', [made.map((u) => u.id)]); }
});

test('no alert email about a lead that is New, also when the lead went back to New after the alert was raised', async () => {
  await clear(); const lead = async (name, status) => (await q(`INSERT INTO opportunities(name,gc_name,status,source_key) VALUES ($1,'Lakeside Builders',$2,$3) RETURNING id`, [name, status, 'sample:' + name]))[0].id;
  const back = await lead('Sample Back To New', 'Reviewing'), kept = await lead('Sample Still Reviewing', 'Reviewing');
  await alert(ids.est, 'estimating', 'Bid due tomorrow: Sample Back To New', { dedupe: `bid-due:${back}:due1:2027-02-04`, link: '#/estimating/proposals' });
  await alert(ids.est, 'estimating', 'Addendum: Sample Back To New', { dedupe: `lead-mail:${back}:add1`, link: '#/estimating/proposals' });
  await alert(ids.est, 'estimating', 'Bid due tomorrow: Sample Still Reviewing', { dedupe: `bid-due:${kept}:due1:2027-02-04`, link: '#/estimating/proposals' });
  await q(`UPDATE opportunities SET status='New' WHERE id=$1`, [back]);
  const d = await run('2027-02-03'); assert.deepEqual(d.mail, [['est@x.net', 'Your Alerts For Wednesday, February 3: 1 Item']]); assert.match(d.raw[0], /Sample Still Reviewing/); assert.doesNotMatch(d.raw[0], /Sample Back To New/);
  await q(`UPDATE opportunities SET status='Reviewing' WHERE id=$1`, [back]); assert.deepEqual((await run('2027-02-04')).mail, []);   // nothing is sent afterwards for the time it was New
});

test('switching the daily email on: separate alert emails still in the outbox are taken out (an injury report is kept), and alerts for leads still New leave the bell', async () => {
  await clear(); const fs = await import('node:fs');
  const lead = async (name, status) => (await q(`INSERT INTO opportunities(name,gc_name,status,source_key) VALUES ($1,'Lakeside Builders',$2,$3) RETURNING id`, [name, status, 'sample2:' + name]))[0].id;
  const fresh = await lead('Sample New Lead', 'New'), taken = await lead('Sample Taken Lead', 'Accepted');
  await alert(ids.est, 'estimating', 'Bid date changed: Sample New Lead', { dedupe: `lead-mail:${fresh}:due` }); await alert(ids.est, 'estimating', 'Bid date changed: Sample Taken Lead', { dedupe: `lead-mail:${taken}:due` });
  for (const [key, status, kind] of [['alert:msg:sample', 'Queued', 'user_alert'], ['alert:followup:sample:r1:2', 'Failed', 'user_alert'], ['alert:inj:sample', 'Queued', 'user_alert'], ['alert:todo:sample', 'Sent', 'user_alert'], ['sample-vendor', 'Queued', 'coi_request']])
    await q(`INSERT INTO email_outbox(to_email,subject,body,kind,status,dedupe_key) VALUES ('a@x.net','Sample','x',$3,$2,$1)`, [key, status, kind]);
  await pool.query(fs.readFileSync(new URL('../db/095_daily_alert_email.sql', import.meta.url), 'utf8'));   // the migration is safe to run again
  assert.deepEqual((await q('SELECT dedupe_key FROM email_outbox ORDER BY dedupe_key')).map((x) => x.dedupe_key), ['alert:inj:sample', 'alert:todo:sample', 'sample-vendor']);
  assert.deepEqual((await q(`SELECT title, cleared_at IS NULL AS shown, emailed_at IS NOT NULL AS counted FROM notifications ORDER BY title`)), [{ title: 'Bid date changed: Sample New Lead', shown: false, counted: true }, { title: 'Bid date changed: Sample Taken Lead', shown: true, counted: true }]);
  await q(`DELETE FROM email_outbox`); assert.deepEqual((await run('2027-02-05')).mail, []);   // no burst: nothing from before is in the first daily email
});
