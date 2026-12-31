// The three steps of a message or a to-do, inside the daily alert email: nothing is emailed when it reaches a person; the next business
// morning's daily email lists it as new; if they do nothing, the first daily email at least 24 hours later lists it as a Reminder and
// the first one at least 72 hours after that as a Final Reminder, then nothing. No test waits for the clock: each run is given its time.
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

// the mail service stands in: every email "sent" is kept here as its raw text
let sent = [], mailDown = false;
const mailer = async (url, opts = {}) => {
  if (String(url).includes('oauth2.googleapis.com/token')) return { ok: true, json: async () => ({ access_token: 'tok', expires_in: 3600 }) };
  if (String(url).endsWith('/messages/send')) { if (mailDown) return { ok: false, status: 500, json: async () => ({}) }; sent.push(Buffer.from(JSON.parse(opts.body).raw, 'base64url').toString()); return { ok: true, json: async () => ({}) }; }
  return { ok: true, json: async () => ({}) };
};
const subjectOf = (raw) => Buffer.from(raw.match(/Subject: =\?UTF-8\?B\?([^?]+)\?=/)[1], 'base64').toString();
const toOf = (raw) => raw.match(/^To: (.+)$/m)[1].trim();
const settle = async () => { for (let i = 0; i < 100; i++) { await new Promise((r) => setTimeout(r, 30)); const [{ n }] = await q(`SELECT count(*)::int AS n FROM email_outbox WHERE status='Queued'`); if (!n) { await new Promise((r) => setTimeout(r, 60)); return; } } };
// January 2027, Eastern (five hours behind UTC): Monday the 4th to Friday the 8th are business days, and so is Monday the 11th
const MON = '2027-01-04', TUE = '2027-01-05', WED = '2027-01-06', THU = '2027-01-07', FRI = '2027-01-08', MON2 = '2027-01-11', at = (day, hm = '08:00') => new Date(`${day}T${hm}:00-05:00`);
// runs the daily alert email as if it were that day and time, and gives back the emails that left as [to, subject]
const check = async (day, hm) => { sent = []; const r = await da.dailyAlertEmails(at(day, hm)); return { ...r, mail: sent.map((m) => [toOf(m), subjectOf(m)]).sort(), raw: sent }; };
const one = (day) => `Your Alerts For ${new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' })}: 1 Item`;
const chains = (where = 'true', v = []) => q(`SELECT f.kind, u.email, f.round, f.stage, f.closed_reason, f.closed_at IS NULL AS open FROM alert_followups f JOIN app_users u ON u.id=f.user_id WHERE ${where} ORDER BY u.email`, v);
const clear = async () => { for (const t of ['alert_followups', 'alert_digests', 'notifications', 'email_outbox']) await q(`DELETE FROM ${t}`); };   // each test starts with nothing left over from the one before

let base, owner, est, pm, sub, ids = {};
const call = async (method, path, body, cookie) => { const r = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: r.status, body: b }; };
const login = async (email) => (await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) })).headers.get('set-cookie').split(';')[0];
before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, n, r] of [['owner@x.net', 'Olive', 'Super Admin'], ['est@x.net', 'Tess', 'Estimator'], ['pm@x.net', 'Pat', 'Project Manager'], ['sub@x.net', 'Sam', 'Sub Admin']]) ids[e.split('@')[0]] = (await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4) RETURNING id', [e, n, r, h]))[0].id;
  bd.setGoogleFetch(mailer); process.env.GOOGLE_CLIENT_ID = 'id'; process.env.GOOGLE_CLIENT_SECRET = 'secret';
  await q(`INSERT INTO integrations(name,data) VALUES ('gmail',$1)`, [{ email: 'office@x.net', refresh: bd.seal('r'), canSend: true }]);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
  owner = await login('owner@x.net'); est = await login('est@x.net'); pm = await login('pm@x.net'); sub = await login('sub@x.net');
});
after(async () => { server.close(); await pool.end(); });
const thread = async (subject, to, from = owner) => { const r = await call('POST', '/api/threads', { subject, body: 'Sample text.', memberIds: to }, from); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.id; };
const todo = async (title, to, from = owner) => { const r = await call('POST', '/api/todos', { title, ...(to ? { assignedToId: to } : {}) }, from); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.id; };

test('a message nobody opened: no email when it arrives; new in the next daily email, a Reminder a day later, a Final Reminder 3 days after that, then nothing', async () => {
  await clear(); sent = []; const id = await thread('Sample Store bid', [ids.est, ids.pm]);
  assert.deepEqual(sent, []); assert.equal((await q('SELECT count(*)::int AS n FROM email_outbox'))[0].n, 0);   // nothing is emailed at once any more
  assert.deepEqual(await chains(), [{ kind: 'message', email: 'est@x.net', round: 1, stage: 0, closed_reason: null, open: true }, { kind: 'message', email: 'pm@x.net', round: 1, stage: 0, closed_reason: null, open: true }]);
  let r = await check(MON, '06:59'); assert.deepEqual(r.mail, []); assert.equal(r.skipped, 'before the hour');
  r = await check(MON); assert.deepEqual(r.mail, [['est@x.net', one(MON)], ['pm@x.net', one(MON)]]);
  const m = r.raw.find((x) => toOf(x) === 'est@x.net'); assert.match(m, /Hello Tess,/); assert.match(m, /You have 1 alert in by Other Desk Platform that you have not opened yet\./); assert.match(m, /MESSAGES \(1\)/); assert.match(m, /Sample Store bid/);
  assert.match(m, /An unread message from Olive: Sample text\./); assert.match(m, /Raised .+ Eastern/); assert.ok(m.includes(`Open: https://desk.example/#/messages/${id}`)); assert.doesNotMatch(m, /REMINDERS/);
  assert.deepEqual((await chains()).map((c) => c.stage), [1, 1]);   // listed as new, and that email really left
  assert.deepEqual((await check(MON, '09:00')).mail, []);   // once a day
  assert.equal((await call('GET', `/api/threads/${id}`, null, pm)).status, 200);   // Pat opens it: no reminders for Pat
  r = await check(TUE); assert.deepEqual(r.mail, [['est@x.net', one(TUE)]]);
  assert.match(r.raw[0], /REMINDERS \(1\)/); assert.match(r.raw[0], /Reminder: Message: Sample Store bid/); assert.match(r.raw[0], /An unread message from Olive that you have not opened\. First listed in your daily email of Monday, January 4\./);
  assert.ok(r.raw[0].includes(`https://desk.example/#/messages/${id}`)); assert.doesNotMatch(r.raw[0], /final reminder/i); assert.doesNotMatch(r.raw[0], /MESSAGES \(/);
  assert.deepEqual((await check(WED)).mail, []); assert.deepEqual((await check(THU)).mail, []);   // the third waits 72 hours from the second
  r = await check(FRI); assert.deepEqual(r.mail, [['est@x.net', one(FRI)]]); assert.match(r.raw[0], /Final Reminder: Message: Sample Store bid/);
  assert.match(r.raw[0], /This is the final reminder: nothing more will be emailed about this conversation unless a new message arrives in it\./);
  assert.deepEqual((await check(MON2)).mail, []); assert.deepEqual((await check('2027-03-01')).mail, []);   // nothing more, however long it stays unread
  assert.deepEqual((await chains()).map((c) => [c.email, c.stage, c.closed_reason]), [['est@x.net', 3, null], ['pm@x.net', 1, 'opened']]);
});

test('the 24 and 72 hours are real: a daily email that left late in the day pushes the Reminder to the first morning a full day after it', async () => {
  await clear(); await thread('Sample Cafe plans', [ids.est]);
  assert.deepEqual((await check(MON, '15:00')).mail, [['est@x.net', one(MON)]]);   // the server was down that morning
  assert.deepEqual((await check(TUE)).mail, []);   // only 17 hours
  let r = await check(WED); assert.match(r.raw[0], /Reminder: Message: Sample Cafe plans/);
  assert.deepEqual((await check(THU)).mail, []); assert.deepEqual((await check(FRI)).mail, []);
  assert.equal((await check('2027-01-09')).skipped, 'not a business day');   // 72 hours are up on Saturday morning: it waits for Monday
  r = await check(MON2); assert.match(r.raw[0], /Final Reminder: Message: Sample Cafe plans/);
});

test('two runs at the same moment send each person one email; the day is claimed for everyone, with or without an email', async () => {
  await clear(); await thread('Sample Depot doors', [ids.est]);
  sent = []; const both = await Promise.all([da.dailyAlertEmails(at(MON)), da.dailyAlertEmails(at(MON))]);
  assert.equal(both[0].queued + both[1].queued, 1); assert.deepEqual(sent.map((m) => [toOf(m), subjectOf(m)]), [['est@x.net', one(MON)]]);
  assert.deepEqual(await q(`SELECT u.email, d.items, d.outbox_id IS NOT NULL AS mail FROM alert_digests d JOIN app_users u ON u.id=d.user_id WHERE d.day=$1 ORDER BY u.email`, [MON]),
    [{ email: 'est@x.net', items: 1, mail: true }, { email: 'owner@x.net', items: 0, mail: false }, { email: 'pm@x.net', items: 0, mail: false }, { email: 'sub@x.net', items: 0, mail: false }]);
  assert.deepEqual((await check(MON, '11:00')).mail, []); assert.equal((await q(`SELECT count(*)::int AS n FROM email_outbox WHERE dedupe_key LIKE 'alert:daily:%'`))[0].n, 1);
});

test('opening the conversation or replying stops it; the list, the bubble, the dashboard and the bell do not; a newer message starts one chain over as new', async () => {
  await clear(); const id = await thread('Sample Loft paint', [ids.est, ids.pm]);
  for (const p of ['/api/threads', '/api/messages/badge', '/api/dashboard', '/api/notifications']) await call('GET', p, null, est);   // seeing it listed is not opening it
  assert.equal((await call('POST', '/api/notifications/read', { all: true }, est)).status, 200);   // marking the bell read is not opening the conversation either
  assert.equal((await call('POST', `/api/threads/${id}/messages`, { body: 'On it.' }, pm)).status, 200);   // Pat replies: Pat's chain ends, Tess and Olive are sent Pat's message
  assert.deepEqual((await chains()).map((c) => [c.email, c.round, c.stage, c.open, c.closed_reason]), [['est@x.net', 2, 0, true, null], ['owner@x.net', 1, 0, true, null], ['pm@x.net', 1, 0, false, 'replied']]);   // one chain per person and conversation
  let r = await check(MON); assert.deepEqual(r.mail, [['est@x.net', one(MON)], ['owner@x.net', one(MON)]]);
  assert.match(r.raw.find((m) => toOf(m) === 'est@x.net'), /2 unread messages from Olive and Pat: On it\./); assert.match(r.raw.find((m) => toOf(m) === 'owner@x.net'), /An unread message from Pat: On it\./);
  assert.equal((await call('GET', `/api/threads/${id}`, null, est)).status, 200);   // Tess opens it after the first listing: no reminder
  r = await check(TUE); assert.deepEqual(r.mail, [['owner@x.net', one(TUE)]]); assert.match(r.raw[0], /Reminder: Message: Sample Loft paint/);
  // a new message after all that starts the same chains again as new (Olive's own ends: she answered)
  assert.equal((await call('POST', `/api/threads/${id}/messages`, { body: 'Any news?' }, owner)).status, 200);
  assert.deepEqual((await chains()).map((c) => [c.email, c.round, c.stage, c.open]), [['est@x.net', 3, 0, true], ['owner@x.net', 1, 2, false], ['pm@x.net', 2, 0, true]]);
  r = await check(WED); assert.deepEqual(r.mail, [['est@x.net', one(WED)], ['pm@x.net', one(WED)]]); for (const m of r.raw) { assert.match(m, /MESSAGES \(1\)/); assert.doesNotMatch(m, /REMINDERS/); }
  assert.match(r.raw.find((m) => toOf(m) === 'pm@x.net'), /An unread message from Olive: Any news\?/); assert.equal((await q('SELECT count(*)::int AS n FROM alert_followups'))[0].n, 3);
});

test('a person added to a conversation is told in the platform at once and listed like anyone else; taken out of it, it is never in their email', async () => {
  await clear(); const id = await thread('Sample Annex ceiling', [ids.est]);
  sent = []; assert.equal((await call('POST', `/api/threads/${id}/members`, { userId: ids.pm }, owner)).status, 200); assert.equal((await call('POST', `/api/threads/${id}/members`, { userId: ids.pm }, owner)).status, 200); await settle();
  assert.deepEqual(sent, []); assert.equal((await q(`SELECT count(*)::int AS n FROM notifications WHERE user_id=$1 AND title='Olive added you to a conversation: Sample Annex ceiling'`, [ids.pm]))[0].n, 1);
  let r = await check(MON); assert.deepEqual(r.mail, [['est@x.net', one(MON)], ['pm@x.net', one(MON)]]); assert.ok(r.raw.find((m) => toOf(m) === 'pm@x.net').includes(`https://desk.example/#/messages/${id}`));
  await q('DELETE FROM thread_members WHERE thread_id=$1 AND user_id=$2', [id, ids.pm]);
  r = await check(TUE); assert.deepEqual(r.mail, [['est@x.net', one(TUE)]]); assert.match(r.raw[0], /Reminder: Message: Sample Annex ceiling/);
  assert.deepEqual((await chains(`u.email='pm@x.net'`)).map((c) => c.closed_reason), ['removed']);
  // a deleted conversation takes its chains with it
  await q('DELETE FROM threads WHERE id=$1', [id]); assert.equal((await q('SELECT count(*)::int AS n FROM alert_followups'))[0].n, 0); assert.deepEqual((await check(FRI)).mail, []);
});

test('a to-do given to someone: new, Reminder, Final Reminder until they act on it; seeing it in the list is not acting; a to-do for yourself is never listed', async () => {
  await clear(); sent = []; const id = await todo('Call the sample GC', ids.est); await todo('My own note');
  assert.deepEqual(sent, []); assert.deepEqual(await chains(), [{ kind: 'todo', email: 'est@x.net', round: 1, stage: 0, closed_reason: null, open: true }]);   // nothing for the to-do Olive gave herself
  assert.equal((await call('GET', '/api/todos', null, est)).status, 200); assert.equal((await call('POST', '/api/todos/seen', {}, est)).status, 200); assert.equal((await call('GET', `/api/todos/${id}/comments`, null, est)).status, 200);   // listed, the New mark gone, the notes read: none of it is an action
  assert.equal((await call('PUT', `/api/todos/${id}`, { priority: 'High', dueDate: '2031-03-04', notes: 'Ask for the sample set.' }, owner)).status, 200);   // a change by the person who gave it is not the answer either
  let r = await check(MON); assert.deepEqual(r.mail, [['est@x.net', one(MON)]]);
  assert.match(r.raw[0], /TO-DOS \(1\)/); assert.match(r.raw[0], /Call the sample GC/); assert.match(r.raw[0], /Assigned to you by Olive\. Priority: High\. Due: 2031-03-04\. Ask for the sample set\./); assert.ok(r.raw[0].includes('Open: https://desk.example/#/messages/todos'));
  r = await check(TUE); assert.deepEqual(r.mail, [['est@x.net', one(TUE)]]); assert.match(r.raw[0], /REMINDERS \(1\)/); assert.match(r.raw[0], /Reminder: To-Do: Call the sample GC/);
  assert.match(r.raw[0], /Assigned to you by Olive, and nothing has been done on it yet\. Priority: High\. Due: 2031-03-04\. First listed in your daily email of Monday, January 4\. To stop the reminders, mark it done or add a comment on it\./);
  assert.deepEqual((await check(THU)).mail, []);
  r = await check(FRI); assert.match(r.raw[0], /Final Reminder: To-Do: Call the sample GC/); assert.match(r.raw[0], /This is the final reminder: nothing more will be emailed about this to-do\./);
  assert.deepEqual((await check(MON2)).mail, []); assert.deepEqual((await check('2027-06-01')).mail, []);
});

test('each way of acting on a to-do before the morning keeps it out of the email: a comment, an edit or Done by the person it is assigned to, Done by anyone, deleting it', async () => {
  await clear();
  const a = await todo('Sample A', ids.est), b = await todo('Sample B', ids.est), c = await todo('Sample C', ids.est), d = await todo('Sample D', ids.est), e = await todo('Sample E', ids.est), f = await todo('Sample F', ids.est);
  assert.equal((await call('POST', `/api/todos/${a}/comments`, { body: 'Calling at 2.' }, est)).status, 200);
  assert.equal((await call('PUT', `/api/todos/${b}`, { dueDate: '2031-03-04' }, est)).status, 200);
  assert.equal((await call('PUT', `/api/todos/${c}`, { status: 'Done' }, est)).status, 200);
  assert.equal((await call('PUT', `/api/todos/${d}`, { status: 'Done' }, owner)).status, 200);   // completed by someone else
  assert.equal((await call('DELETE', `/api/todos/${e}`, null, owner)).status, 200);
  assert.equal((await call('POST', `/api/todos/${f}/comments`, { body: 'Any update?' }, owner)).status, 200);   // a comment from someone else is not the answer
  const left = await q(`SELECT t.title, f.closed_reason FROM alert_followups f JOIN todos t ON t.id=f.todo_id ORDER BY t.title`);
  assert.deepEqual(left.map((x) => [x.title, x.closed_reason]), [['Sample A', 'commented'], ['Sample B', 'edited'], ['Sample C', 'done'], ['Sample D', 'done'], ['Sample F', null]]);
  const r = await check(MON), mine = r.raw.find((m) => toOf(m) === 'est@x.net'), boss = r.raw.find((m) => toOf(m) === 'owner@x.net');
  assert.equal(subjectOf(mine), one(MON).replace('1 Item', '2 Items')); assert.match(mine, /TO-DOS \(2\)/); assert.match(mine, /Assigned to you by Olive\. Priority: Normal\./); assert.match(mine, /Olive commented on a to-do\r?\nSample F: Any update\?/); assert.doesNotMatch(mine, /Sample [A-E]\b/);
  assert.equal(subjectOf(boss), one(MON)); assert.match(boss, /Tess commented on a to-do\r?\nSample A: Calling at 2\./);   // a comment is an alert like any other: listed once, never reminded
  assert.deepEqual((await check(TUE)).mail, [['est@x.net', one(TUE)]]);   // only Sample F is reminded
});

test('a to-do given to someone else starts a fresh chain for the new person and ends the old one; given back, the first person has it as new again', async () => {
  await clear(); const id = await todo('Order the sample dumpster', ids.est);
  assert.equal((await call('PUT', `/api/todos/${id}`, { assignedToId: ids.pm }, owner)).status, 200); assert.equal((await call('PUT', `/api/todos/${id}`, { assignedToId: ids.pm, notes: 'Ten yard.' }, owner)).status, 200);
  assert.deepEqual((await chains()).map((c) => [c.email, c.round, c.open, c.closed_reason]), [['est@x.net', 1, false, 'reassigned'], ['pm@x.net', 1, true, null]]);
  assert.deepEqual((await q(`SELECT title, body FROM notifications WHERE user_id=$1 AND kind='todo'`, [ids.pm])), [{ title: 'To-do assigned to you by Olive', body: 'Order the sample dumpster' }]);   // saving it again with the same person tells nobody; the alert names the to-do
  let r = await check(MON); assert.deepEqual(r.mail, [['pm@x.net', one(MON)]]); assert.match(r.raw[0], /Order the sample dumpster/); assert.match(r.raw[0], /Ten yard\./);
  assert.equal((await call('PUT', `/api/todos/${id}`, { assignedToId: ids.est }, owner)).status, 200);
  assert.deepEqual((await chains()).map((c) => [c.email, c.round, c.stage, c.open]), [['est@x.net', 2, 0, true], ['pm@x.net', 1, 1, false]]);
  assert.equal((await q(`SELECT count(*)::int AS n FROM notifications WHERE user_id=$1 AND kind='todo' AND title LIKE 'To-do assigned to you by Olive'`, [ids.est]))[0].n, 1);
  r = await check(TUE); assert.deepEqual(r.mail, [['est@x.net', one(TUE)]]); assert.match(r.raw[0], /TO-DOS \(1\)/);   // new for Tess, no reminder for Pat
  // taken back by the person who gave it: nobody is reminded
  assert.equal((await call('PUT', `/api/todos/${id}`, { assignedToId: ids.owner }, owner)).status, 200); assert.deepEqual((await check(WED)).mail, []); assert.deepEqual((await check(MON2)).mail, []);
});

test('a to-do sent as a message is a message to the people it goes to, with its own three steps', async () => {
  await clear(); const id = await todo('Sample walk-through', ids.est);
  const r = await call('POST', `/api/todos/${id}/send`, { userIds: [ids.pm], body: 'Can you take this?' }, est); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual((await chains()).map((c) => [c.kind, c.email, c.open, c.closed_reason]), [['todo', 'est@x.net', false, 'sent on'], ['message', 'pm@x.net', true, null]]);
  const m = await check(MON); assert.deepEqual(m.mail, [['pm@x.net', one(MON)]]); assert.match(m.raw[0], /To-do: Sample walk-through/); assert.match(m.raw[0], /An unread message from Tess: Can you take this\?/);
  assert.match((await check(TUE)).raw[0], /Reminder: Message: To-do: Sample walk-through/);
});

test('nothing for a person who was made inactive or has no email address, then or after they are switched back on', async () => {
  await clear(); await thread('Sample Arcade trim', [ids.est, ids.pm]); await todo('Sample punch list', ids.sub);
  await q('UPDATE app_users SET active=false WHERE id=$1', [ids.est]); await q(`UPDATE app_users SET email='' WHERE id=$1`, [ids.sub]);
  try {
    assert.deepEqual((await check(MON)).mail, [['pm@x.net', one(MON)]]);
    assert.deepEqual((await q(`SELECT closed_reason FROM alert_followups WHERE user_id = ANY($1::uuid[]) ORDER BY closed_reason`, [[ids.est, ids.sub]])).map((x) => x.closed_reason), ['inactive', 'no email']);
  } finally { await q('UPDATE app_users SET active=true WHERE id=$1', [ids.est]); await q(`UPDATE app_users SET email='sub@x.net' WHERE id=$1`, [ids.sub]); }
  assert.deepEqual((await check(TUE)).mail, [['pm@x.net', one(TUE)]]);   // the stopped ones do not come back
});

test('a daily email that cannot leave is never sent later as it is: no other run sends it, not on a weekend, and the next daily run builds one fresh email', async () => {
  await clear(); await thread('Sample mail down', [ids.est]); mailDown = true; let r;
  try { r = await check(MON); } finally { mailDown = false; }
  assert.equal(r.queued, 1); assert.equal(r.sent, 0); assert.deepEqual(r.mail, []);   // in the outbox, not delivered
  assert.deepEqual(await q(`SELECT status FROM email_outbox WHERE dedupe_key LIKE 'alert:daily:%'`), [{ status: 'Failed' }]); assert.deepEqual((await chains()).map((c) => c.stage), [0]);   // not counted as listed yet
  // the hourly retry and the regular outbox runs leave a daily email alone, whatever the day or hour
  sent = []; await cp.retryAlerts(); await cp.sendQueued({ only: 'user_alert' }); await cp.sendQueued(); assert.deepEqual(sent, []);
  assert.deepEqual(await q(`SELECT status FROM email_outbox WHERE dedupe_key LIKE 'alert:daily:%'`), [{ status: 'Failed' }]);
  await q(`UPDATE email_outbox SET status='Queued' WHERE dedupe_key LIKE 'alert:daily:%'`);   // even one that is waiting (the server stopped before sending it)
  sent = []; await cp.sendQueued({ only: 'user_alert' }); await cp.sendQueued(); await cp.sendQueued({ only: 'user_alert', daily: TUE }); assert.deepEqual(sent, []);   // nor a run for another day
  r = await check(MON, '08:05'); assert.equal(r.queued, 0); assert.equal(r.sent, 1); assert.deepEqual(r.mail, [['est@x.net', one(MON)]]);   // waiting for today: every daily run sends, not only one that queued something
  assert.deepEqual((await chains()).map((c) => c.stage), [1]);
  assert.equal((await q(`SELECT sent_at FROM email_outbox WHERE dedupe_key LIKE 'alert:daily:%'`))[0].sent_at.getTime(), at(MON, '08:05').getTime());   // the time it left is the run's own clock
  assert.deepEqual((await check(MON, '08:10')).mail, []);
  r = await check(TUE); assert.deepEqual(r.mail, [['est@x.net', one(TUE)]]); assert.match(r.raw[0], /Reminder: Message: Sample mail down/); assert.match(r.raw[0], /First listed in your daily email of Monday, January 4\./);
});

test('a daily email that failed is taken back: its alerts go in one fresh email at the next run, or the next business morning, never on a weekend and never as a second email', async () => {
  await clear(); await thread('Sample never sent', [ids.est]); await cp.notifyUser(ids.est, { kind: 'compliance', title: 'Sample Drywall Co: insurance expires in 5 days', body: 'Coverage ends 2027-01-09.', link: '#/compliance', dedupe: 'sample-coi' });
  mailDown = true; try { assert.equal((await check(FRI)).queued, 1); assert.equal((await check(FRI, '08:05')).queued, 1); } finally { mailDown = false; }   // tried again five minutes later, as a fresh email
  assert.deepEqual(await q(`SELECT status FROM email_outbox WHERE dedupe_key LIKE 'alert:daily:%'`), [{ status: 'Failed' }]);   // one row, not one per try
  sent = []; assert.equal((await check('2027-01-09', '09:00')).skipped, 'not a business day'); await cp.retryAlerts(); await cp.sendQueued({ only: 'user_alert' }); assert.deepEqual(sent, []);   // Saturday: Friday's email does not leave
  assert.equal((await call('POST', '/api/todos', { title: 'Sample weekend to-do', assignedToId: ids.est }, owner)).status, 200);
  const r = await check(MON2); assert.deepEqual(r.mail, [['est@x.net', one(MON2).replace('1 Item', '3 Items')]]);   // one email on Monday: Friday's alerts and the weekend's together
  assert.match(r.raw[0], /MESSAGES \(1\)/); assert.match(r.raw[0], /TO-DOS \(1\)/); assert.match(r.raw[0], /COMPLIANCE \(1\)/); assert.doesNotMatch(r.raw[0], /REMINDERS/);
  assert.deepEqual(await q(`SELECT status, dedupe_key LIKE '%:' || $1 AS today FROM email_outbox WHERE dedupe_key LIKE 'alert:daily:%'`, [MON2]), [{ status: 'Sent', today: true }]);   // Friday's is gone from the outbox
  sent = []; await cp.retryAlerts(); await cp.sendQueued(); assert.deepEqual(sent, []);
  assert.deepEqual((await check('2027-01-12')).raw.map((m) => /Reminder: Message: Sample never sent/.test(m)), [true]);
});

test('an email still on its way does not move its steps: the catch-up waits two real minutes from when the send was claimed', async () => {
  await clear(); await thread('Sample in flight', [ids.est]); mailDown = true; try { await check(MON); } finally { mailDown = false; }
  await q(`UPDATE email_outbox SET status='Sent', sent_at=now() WHERE dedupe_key LIKE 'alert:daily:%'`);   // as a send that has just been claimed and is not finished
  await cp.dailySent(); assert.deepEqual((await chains()).map((c) => c.stage), [0]);
  await q(`UPDATE email_outbox SET sent_at=now() - interval '3 minutes' WHERE dedupe_key LIKE 'alert:daily:%'`);   // left behind: the server stopped right after the send
  await cp.dailySent(); assert.deepEqual((await chains()).map((c) => c.stage), [1]);
});

test('Reminders are never cut off: each one uses up a step, so all of them are printed; a long list of new ones shows the newest', async () => {
  await clear(); const n = da.MAX_PER_HEADING + 2; for (let i = 1; i <= n; i++) await todo(`Sample task ${String(i).padStart(2, '0')}`, ids.est);
  let r = await check(MON); assert.match(r.raw[0], new RegExp(`TO-DOS \\(${n}\\)`)); assert.match(r.raw[0], /and 2 more in the platform\./);
  r = await check(TUE); assert.match(r.raw[0], new RegExp(`REMINDERS \\(${n}\\)`)); assert.doesNotMatch(r.raw[0], /more in the platform/);
  for (let i = 1; i <= n; i++) assert.ok(r.raw[0].includes(`Reminder: To-Do: Sample task ${String(i).padStart(2, '0')}`), 'task ' + i);
});

test('a subject with line breaks stays one line in the email: it cannot make a heading or a link of its own', async () => {
  await clear(); await thread('Sample subject\n\nPAYMENTS (1)\n\nSample forged\nOpen: https://bad.example/x', [ids.est]);
  const r = await check(MON); assert.equal(r.mail.length, 1); assert.doesNotMatch(r.raw[0], /^PAYMENTS \(1\)\r?$/m); assert.doesNotMatch(r.raw[0], /^Open: https:\/\/bad\.example/m);
  assert.match(r.raw[0], /^Sample subject PAYMENTS \(1\) Sample forged Open: https:\/\/bad\.example\/x\r?$/m);
});

test('someone switched on, or given an email address, after the morning run waits for the next business day; someone added today has today claimed', async () => {
  await clear(); await q('UPDATE app_users SET active=false WHERE id=$1', [ids.est]); await q(`UPDATE app_users SET email='' WHERE id=$1`, [ids.sub]);
  try { assert.deepEqual((await check(MON)).mail, []); }
  finally { await q('UPDATE app_users SET active=true WHERE id=$1', [ids.est]); await q(`UPDATE app_users SET email='sub@x.net' WHERE id=$1`, [ids.sub]); }
  await thread('Sample after lunch', [ids.est, ids.sub]);
  assert.deepEqual((await check(MON, '14:00')).mail, []);   // no email of their own in the middle of the day
  assert.deepEqual((await check(TUE)).mail, [['est@x.net', one(TUE)], ['sub@x.net', one(TUE)]]);
  const made = await call('POST', '/api/admin/users', { email: 'new@x.net', name: 'Nell', role: 'Estimator', password: 'correct horse battery' }, owner); assert.equal(made.status, 200, JSON.stringify(made.body));
  try { assert.equal((await q(`SELECT count(*)::int AS n FROM alert_digests WHERE user_id=$1 AND outbox_id IS NULL AND day = (now() AT TIME ZONE 'America/New_York')::date`, [made.body.id]))[0].n, 1); }
  finally { await q('DELETE FROM app_users WHERE id=$1', [made.body.id]); }
});

test('a daily email that cannot be put in the outbox claims nothing and marks nothing: the next run sends it', async () => {
  await clear(); await thread('Sample outbox fault', [ids.est]);
  await q(`ALTER TABLE email_outbox ADD CONSTRAINT sample_fault CHECK (subject NOT LIKE 'Your Alerts%') NOT VALID`);
  try { const r = await check(MON); assert.equal(r.queued, 0); assert.deepEqual(r.mail, []); assert.deepEqual((await chains()).map((c) => [c.stage, c.open]), [[0, true]]); assert.equal((await q('SELECT count(*)::int AS n FROM alert_digests WHERE user_id=$1', [ids.est]))[0].n, 0); }   // the claim was undone with the failed insert
  finally { await q('ALTER TABLE email_outbox DROP CONSTRAINT sample_fault'); }
  assert.deepEqual((await check(MON, '08:05')).mail, [['est@x.net', one(MON)]]);
});

test('with the chain table out of reach, messages, replies, to-dos, edits and comments are all still saved (they only go without their email steps)', async () => {
  await clear(); const tid = await thread('Sample no chain thread', [ids.est]), did = await todo('Sample no chain to-do', ids.est);
  await q('ALTER TABLE alert_followups RENAME TO alert_followups_off');
  try {
    assert.equal((await call('POST', '/api/threads', { subject: 'Sample no chain', body: 'x', memberIds: [ids.pm] }, owner)).status, 200); assert.equal((await call('POST', '/api/todos', { title: 'Sample no chain', assignedToId: ids.pm }, owner)).status, 200);
    assert.equal((await call('POST', `/api/threads/${tid}/messages`, { body: 'Sample reply.' }, est)).status, 200); assert.equal((await call('GET', `/api/threads/${tid}`, null, est)).status, 200);
    assert.equal((await call('POST', `/api/todos/${did}/comments`, { body: 'Sample comment.' }, est)).status, 200); assert.equal((await call('POST', `/api/todos/${did}/send`, { userIds: [ids.pm] }, est)).status, 200);
    assert.equal((await call('PUT', `/api/todos/${did}`, { status: 'Done' }, est)).status, 200); assert.equal((await call('PUT', `/api/todos/${did}`, { assignedToId: ids.pm }, owner)).status, 200);
  } finally { await q('ALTER TABLE alert_followups_off RENAME TO alert_followups'); }
  assert.equal((await q(`SELECT count(*)::int AS n FROM messages WHERE thread_id=$1`, [tid]))[0].n, 2); assert.deepEqual((await q('SELECT status, assigned_to FROM todos WHERE id=$1', [did])).map((x) => [x.status, x.assigned_to]), [['Done', ids.pm]]);
  assert.equal((await q(`SELECT count(*)::int AS n FROM todo_comments WHERE todo_id=$1 AND kind='Comment'`, [did]))[0].n, 1);
});

test('a chain that was open before the daily email keeps its step: its first alert was already emailed, so the daily email carries only its Reminder and Final Reminder', async () => {
  await clear(); await thread('Sample earlier message', [ids.est]);
  await q(`UPDATE alert_followups SET stage=1, first_sent_at=$1, last_sent_at=$1`, [at('2026-12-31', '16:00')]);   // as the earlier rule left it: first alert emailed on Thursday afternoon
  let r = await check(MON); assert.deepEqual(r.mail, [['est@x.net', one(MON)]]); assert.match(r.raw[0], /Reminder: Message: Sample earlier message/); assert.doesNotMatch(r.raw[0], /MESSAGES \(/);
  r = await check(THU); assert.match(r.raw[0], /Final Reminder: Message: Sample earlier message/);
});
