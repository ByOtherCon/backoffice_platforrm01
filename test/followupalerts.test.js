// Follow-up alert emails: a message or a to-do that reaches a person emails them at once; if they do nothing, a Reminder goes 24 hours
// later and a Final Reminder 3 days after that one, then nothing. No test waits for the clock: the check is given the time to use.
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
const ms = await import('../server/messaging.js');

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
const HOUR = 3600000, at = (hours) => new Date(Date.now() + hours * HOUR);
// runs the hourly check as if it were `hours` from now, and gives back the emails it sent as [to, subject]
const check = async (hours) => { sent = []; const r = await ms.followUpAlerts(at(hours)); await settle(); return { ...r, mail: sent.map((m) => [toOf(m), subjectOf(m)]).sort(), raw: sent }; };
const chains = (where = 'true', v = []) => q(`SELECT f.kind, u.email, f.round, f.stage, f.closed_reason, f.closed_at IS NULL AS open FROM alert_followups f JOIN app_users u ON u.id=f.user_id WHERE ${where} ORDER BY u.email`, v);
const clear = () => q('DELETE FROM alert_followups');   // each test starts with no chains left over from the one before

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
const thread = async (subject, to, from = owner) => { const r = await call('POST', '/api/threads', { subject, body: 'Sample text.', memberIds: to }, from); assert.equal(r.status, 200, JSON.stringify(r.body)); await settle(); return r.body.id; };
const todo = async (title, to, from = owner) => { const r = await call('POST', '/api/todos', { title, ...(to ? { assignedToId: to } : {}) }, from); assert.equal(r.status, 200, JSON.stringify(r.body)); await settle(); return r.body.id; };

test('a message nobody opened: a Reminder after 24 hours, a Final Reminder 3 days after that, then nothing', async () => {
  sent = []; const id = await thread('Sample Store bid', [ids.est, ids.pm]);
  assert.deepEqual(sent.map(toOf).sort(), ['est@x.net', 'pm@x.net']);   // the first alert, as before
  assert.deepEqual(await chains(), [{ kind: 'message', email: 'est@x.net', round: 1, stage: 1, closed_reason: null, open: true }, { kind: 'message', email: 'pm@x.net', round: 1, stage: 1, closed_reason: null, open: true }]);
  assert.deepEqual((await check(23)).mail, []);   // not yet a day
  assert.equal((await call('GET', `/api/threads/${id}`, null, pm)).status, 200);   // Pat opens it: no reminders for Pat
  let r = await check(25); assert.deepEqual(r.mail, [['est@x.net', 'Reminder: New message from Olive: Sample Store bid']]);
  assert.match(r.raw[0], /Hello Tess,/); assert.match(r.raw[0], /an unread message from Olive/); assert.match(r.raw[0], /Subject: Sample Store bid/); assert.match(r.raw[0], /The first alert about it was emailed to you on .+ Eastern\./);
  assert.ok(r.raw[0].includes(`https://desk.example/#/messages/${id}`)); assert.doesNotMatch(r.raw[0], /final reminder/i);
  assert.deepEqual((await check(26)).mail, []); assert.deepEqual((await check(25 + 71)).mail, []);   // the third waits 72 hours from the second
  r = await check(25 + 72); assert.deepEqual(r.mail, [['est@x.net', 'Final Reminder: New message from Olive: Sample Store bid']]);
  assert.match(r.raw[0], /This is the final reminder\. No more emails will be sent about this conversation unless a new message arrives in it\./);
  assert.deepEqual((await check(24 * 60)).mail, []);   // nothing more, however long it stays unread
  assert.deepEqual((await chains()).map((c) => [c.email, c.stage, c.closed_reason]), [['est@x.net', 3, null], ['pm@x.net', 1, 'opened']]);
});

test('two checks at the same moment send a reminder once; a check that was missed for days never sends the second and third together', async () => {
  await clear(); await thread('Sample Cafe plans', [ids.est]);
  sent = []; const both = await Promise.all([ms.followUpAlerts(at(240)), ms.followUpAlerts(at(240))]); await settle();   // ten days late, twice at once
  assert.equal(both[0].sent + both[1].sent, 1); assert.deepEqual(sent.map(subjectOf), ['Reminder: New message from Olive: Sample Cafe plans']);
  assert.deepEqual((await check(240)).mail, []); assert.deepEqual((await check(240 + 71)).mail, []);
  assert.deepEqual((await check(240 + 72)).mail, [['est@x.net', 'Final Reminder: New message from Olive: Sample Cafe plans']]);
  assert.equal((await q(`SELECT count(*)::int AS n FROM email_outbox WHERE dedupe_key LIKE 'alert:followup:%' AND subject LIKE '%Sample Cafe plans'`))[0].n, 2);
});

test('opening the conversation or replying stops the reminders; the list, the bubble and the dashboard do not; a newer message starts one chain over', async () => {
  await clear(); const id = await thread('Sample Loft paint', [ids.est, ids.pm]);
  for (const p of ['/api/threads', '/api/messages/badge', '/api/dashboard', '/api/notifications']) await call('GET', p, null, est);   // seeing it listed is not opening it
  assert.equal((await call('POST', `/api/threads/${id}/messages`, { body: 'On it.' }, pm)).status, 200); await settle();   // Pat replies: Pat's chain ends, Tess and Olive are sent Pat's message
  assert.deepEqual((await chains()).map((c) => [c.email, c.round, c.open, c.closed_reason]), [['est@x.net', 2, true, null], ['owner@x.net', 1, true, null], ['pm@x.net', 1, false, 'replied']]);   // one chain per person and conversation, started over for Tess
  const r = await check(25); assert.deepEqual(r.mail, [['est@x.net', 'Reminder: 2 unread messages from Olive and Pat: Sample Loft paint'], ['owner@x.net', 'Reminder: New message from Pat: Sample Loft paint']]);
  assert.match(r.raw.find((m) => toOf(m) === 'est@x.net'), /You have 2 unread messages from Olive and Pat/);
  assert.equal((await call('GET', `/api/threads/${id}`, null, est)).status, 200);   // Tess opens it after the reminder: no final one
  assert.deepEqual((await check(25 + 72)).mail, [['owner@x.net', 'Final Reminder: New message from Pat: Sample Loft paint']]);
  // a new message after all that starts the same chain again from the first alert
  assert.equal((await call('POST', `/api/threads/${id}/messages`, { body: 'Any news?' }, owner)).status, 200); await settle();
  assert.deepEqual((await chains(`u.email='est@x.net'`)).map((c) => [c.round, c.stage, c.open]), [[3, 1, true]]);
  assert.deepEqual((await check(1)).mail, []); assert.equal((await q('SELECT count(*)::int AS n FROM alert_followups'))[0].n, 3);
});

test('a person added to a conversation is told at once and reminded like anyone else; taken out of it, the reminders stop', async () => {
  await clear(); const id = await thread('Sample Annex ceiling', [ids.est]);
  sent = []; assert.equal((await call('POST', `/api/threads/${id}/members`, { userId: ids.pm }, owner)).status, 200); assert.equal((await call('POST', `/api/threads/${id}/members`, { userId: ids.pm }, owner)).status, 200); await settle();
  assert.deepEqual(sent.map((m) => [toOf(m), subjectOf(m)]), [['pm@x.net', 'New message from Olive: Sample Annex ceiling']]); assert.match(sent[0], /Olive added you to a conversation\./); assert.ok(sent[0].includes(`https://desk.example/#/messages/${id}`));
  assert.equal((await q(`SELECT count(*)::int AS n FROM notifications WHERE user_id=$1 AND title='Olive added you to a conversation: Sample Annex ceiling'`, [ids.pm]))[0].n, 1);
  assert.deepEqual((await check(25)).mail, [['est@x.net', 'Reminder: New message from Olive: Sample Annex ceiling'], ['pm@x.net', 'Reminder: New message from Olive: Sample Annex ceiling']]);
  await q('DELETE FROM thread_members WHERE thread_id=$1 AND user_id=$2', [id, ids.pm]);
  assert.deepEqual((await check(25 + 72)).mail, [['est@x.net', 'Final Reminder: New message from Olive: Sample Annex ceiling']]);
  assert.deepEqual((await chains(`u.email='pm@x.net'`)).map((c) => c.closed_reason), ['removed']);
  // a deleted conversation takes its chains with it
  await q('DELETE FROM threads WHERE id=$1', [id]); assert.equal((await q('SELECT count(*)::int AS n FROM alert_followups'))[0].n, 0);
});

test('a to-do given to someone: reminders until they act on it; seeing it in the list is not acting; a to-do for yourself gets none', async () => {
  await clear(); sent = []; const id = await todo('Call the sample GC', ids.est); await todo('My own note');
  assert.deepEqual(sent.map((m) => [toOf(m), subjectOf(m)]), [['est@x.net', 'New to-do from Olive: Call the sample GC']]);
  assert.deepEqual(await chains(), [{ kind: 'todo', email: 'est@x.net', round: 1, stage: 1, closed_reason: null, open: true }]);   // nothing for the to-do Olive gave herself
  assert.equal((await call('GET', '/api/todos', null, est)).status, 200); assert.equal((await call('POST', '/api/todos/seen', {}, est)).status, 200); assert.equal((await call('GET', `/api/todos/${id}/comments`, null, est)).status, 200);   // listed, the New mark gone, the notes read: none of it is an action
  assert.equal((await call('PUT', `/api/todos/${id}`, { priority: 'High' }, owner)).status, 200);   // a change by the person who gave it is not the answer either
  assert.deepEqual((await check(23)).mail, []);
  let r = await check(25); assert.deepEqual(r.mail, [['est@x.net', 'Reminder: To-do from Olive: Call the sample GC']]);
  assert.match(r.raw[0], /Olive assigned you a to-do and nothing has been done on it yet\./); assert.match(r.raw[0], /Priority: High/); assert.match(r.raw[0], /The first alert about it was emailed to you on .+ Eastern\./); assert.ok(r.raw[0].includes('https://desk.example/#/messages/todos'));
  r = await check(25 + 72); assert.deepEqual(r.mail, [['est@x.net', 'Final Reminder: To-do from Olive: Call the sample GC']]); assert.match(r.raw[0], /This is the final reminder\. No more emails will be sent about this to-do\./);
  assert.deepEqual((await check(24 * 60)).mail, []);
});

test('each way of acting on a to-do stops its reminders: a comment, an edit or Done by the person it is assigned to, Done by anyone, deleting it', async () => {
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
  assert.deepEqual((await check(25)).mail, [['est@x.net', 'Reminder: To-do from Olive: Sample F']]);
});

test('a to-do given to someone else starts a fresh chain for the new person and ends the old one; given back, the first person is emailed again', async () => {
  await clear(); const id = await todo('Order the sample dumpster', ids.est);
  sent = []; assert.equal((await call('PUT', `/api/todos/${id}`, { assignedToId: ids.pm }, owner)).status, 200); assert.equal((await call('PUT', `/api/todos/${id}`, { assignedToId: ids.pm, notes: 'Ten yard.' }, owner)).status, 200); await settle();
  assert.deepEqual(sent.map((m) => [toOf(m), subjectOf(m)]), [['pm@x.net', 'To-do assigned to you from Olive: Order the sample dumpster']]);   // saving it again with the same person tells nobody
  assert.deepEqual((await chains()).map((c) => [c.email, c.round, c.open, c.closed_reason]), [['est@x.net', 1, false, 'reassigned'], ['pm@x.net', 1, true, null]]);
  assert.deepEqual((await check(25)).mail, [['pm@x.net', 'Reminder: To-do from Olive: Order the sample dumpster']]);
  sent = []; assert.equal((await call('PUT', `/api/todos/${id}`, { assignedToId: ids.est }, owner)).status, 200); await settle();
  assert.deepEqual(sent.map((m) => [toOf(m), subjectOf(m)]), [['est@x.net', 'To-do assigned to you from Olive: Order the sample dumpster']]);   // not swallowed as a repeat of the first email
  assert.deepEqual((await chains()).map((c) => [c.email, c.round, c.stage, c.open]), [['est@x.net', 2, 1, true], ['pm@x.net', 1, 2, false]]);
  assert.equal((await q(`SELECT count(*)::int AS n FROM notifications WHERE user_id=$1 AND kind='todo' AND title LIKE 'To-do assigned to you by Olive'`, [ids.est]))[0].n, 1);
  // taken back by the person who gave it: nobody is reminded
  assert.equal((await call('PUT', `/api/todos/${id}`, { assignedToId: ids.owner }, owner)).status, 200); assert.deepEqual((await check(24 * 30)).mail, []);
});

test('a to-do sent as a message is a message to the people it goes to, with its own reminders', async () => {
  await clear(); const id = await todo('Sample walk-through', ids.est);
  const r = await call('POST', `/api/todos/${id}/send`, { userIds: [ids.pm], body: 'Can you take this?' }, est); assert.equal(r.status, 200, JSON.stringify(r.body)); await settle();
  assert.deepEqual((await chains()).map((c) => [c.kind, c.email, c.open, c.closed_reason]), [['todo', 'est@x.net', false, 'sent on'], ['message', 'pm@x.net', true, null]]);
  assert.deepEqual((await check(25)).mail, [['pm@x.net', 'Reminder: New message from Tess: To-do: Sample walk-through']]);
});

test('no reminders for a person who was made inactive or has no email address', async () => {
  await clear(); await thread('Sample Arcade trim', [ids.est, ids.pm]); await todo('Sample punch list', ids.sub);
  await q('UPDATE app_users SET active=false WHERE id=$1', [ids.est]); await q(`UPDATE app_users SET email='' WHERE id=$1`, [ids.sub]);
  try {
    const r = await check(25); assert.deepEqual(r.mail, [['pm@x.net', 'Reminder: New message from Olive: Sample Arcade trim']]); assert.equal(r.closed, 2);
    assert.deepEqual((await q(`SELECT closed_reason FROM alert_followups WHERE user_id = ANY($1::uuid[]) ORDER BY closed_reason`, [[ids.est, ids.sub]])).map((x) => x.closed_reason), ['inactive', 'no email']);
  } finally { await q('UPDATE app_users SET active=true WHERE id=$1', [ids.est]); await q(`UPDATE app_users SET email='sub@x.net' WHERE id=$1`, [ids.sub]); }
  assert.deepEqual((await check(25 + 72)).mail, [['pm@x.net', 'Final Reminder: New message from Olive: Sample Arcade trim']]);   // the stopped ones do not come back
});

test('what was sent before this was switched on gets no reminders: only a first alert sent from now on starts a chain', async () => {
  // an unread message and an open to-do as they were before the change: saved, with no chain
  await thread('Sample old message', [ids.est]); await todo('Sample old to-do', ids.pm); await clear();
  assert.deepEqual(await check(24 * 365), { sent: 0, closed: 0, mail: [], raw: [] });
});

test('an email that cannot go out never stops a message or a to-do from being saved; reminders wait for the alert before them and are tried again', async () => {
  await clear(); mailDown = true; let tid, did;
  try {
    tid = await thread('Sample mail down', [ids.est]); did = await todo('Sample to-do mail down', ids.est);   // both saved (the helpers check the answer) though no email could leave
    assert.deepEqual(await check(25), { sent: 0, closed: 0, mail: [], raw: [] });   // the first alerts have not left yet: no Reminder is put behind them
  } finally { mailDown = false; }
  sent = []; await cp.retryAlerts(); await cp.sendQueued(); assert.deepEqual(sent.map(subjectOf).sort(), ['New message from Olive: Sample mail down', 'New to-do from Olive: Sample to-do mail down']);
  mailDown = true;
  try {
    const r = await check(25); assert.equal(r.sent, 2); assert.deepEqual(r.mail, []);   // claimed and in the outbox, not delivered
    assert.equal((await q(`SELECT count(*)::int AS n FROM email_outbox WHERE dedupe_key LIKE 'alert:followup:%' AND status='Failed' AND subject LIKE '%mail down'`))[0].n, 2);
    assert.deepEqual(await check(24 * 30), { sent: 0, closed: 0, mail: [], raw: [] });   // no Final Reminder while the Reminder has not left
  } finally { mailDown = false; }
  sent = []; await cp.retryAlerts(); await cp.sendQueued(); assert.deepEqual(sent.map(subjectOf).sort(), ['Reminder: New message from Olive: Sample mail down', 'Reminder: To-do from Olive: Sample to-do mail down']);
  assert.deepEqual((await check(25 + 71)).mail, []); assert.deepEqual((await check(25 + 72)).mail.map((m) => m[1]), ['Final Reminder: New message from Olive: Sample mail down', 'Final Reminder: To-do from Olive: Sample to-do mail down']);
  // the chain table out of reach: a new message, a reply, opening a conversation, a new to-do, a to-do edit and a comment are all still saved (they only go without reminders)
  await q('ALTER TABLE alert_followups RENAME TO alert_followups_off');
  try {
    assert.equal((await call('POST', '/api/threads', { subject: 'Sample no chain', body: 'x', memberIds: [ids.pm] }, owner)).status, 200); assert.equal((await call('POST', '/api/todos', { title: 'Sample no chain', assignedToId: ids.pm }, owner)).status, 200);
    assert.equal((await call('POST', `/api/threads/${tid}/messages`, { body: 'Sample reply.' }, est)).status, 200); assert.equal((await call('GET', `/api/threads/${tid}`, null, est)).status, 200);
    assert.equal((await call('POST', `/api/todos/${did}/comments`, { body: 'Sample comment.' }, est)).status, 200); assert.equal((await call('POST', `/api/todos/${did}/send`, { userIds: [ids.pm] }, est)).status, 200);
    assert.equal((await call('PUT', `/api/todos/${did}`, { status: 'Done' }, est)).status, 200); assert.equal((await call('PUT', `/api/todos/${did}`, { assignedToId: ids.pm }, owner)).status, 200);
  } finally { await q('ALTER TABLE alert_followups_off RENAME TO alert_followups'); }
  assert.equal((await q(`SELECT count(*)::int AS n FROM messages WHERE thread_id=$1`, [tid]))[0].n, 2); assert.deepEqual((await q('SELECT status, assigned_to FROM todos WHERE id=$1', [did])).map((x) => [x.status, x.assigned_to]), [['Done', ids.pm]]);
  assert.equal((await q(`SELECT count(*)::int AS n FROM todo_comments WHERE todo_id=$1 AND kind='Comment'`, [did]))[0].n, 1);
  await settle();
});

test('mail not connected for five days: nothing piles up; when it is back the first alert goes alone, the Reminder a day after it, the Final Reminder 3 days after that', async () => {
  await clear(); await q(`DELETE FROM email_outbox`);
  const connect = (on) => q(`UPDATE integrations SET data = jsonb_set(data::jsonb, '{canSend}', $1::jsonb) WHERE name='gmail'`, [JSON.stringify(on)]);
  await connect(false);
  try {
    sent = []; const r0 = await call('POST', '/api/threads', { subject: 'Sample outage', body: 'Sample text.', memberIds: [ids.est] }, owner); assert.equal(r0.status, 200);
    // five days pass with no mail account: the message and its waiting first alert are moved five days back
    await q(`UPDATE alert_followups SET first_sent_at = first_sent_at - interval '120 hours', last_sent_at = last_sent_at - interval '120 hours'`); await q(`UPDATE email_outbox SET created_at = created_at - interval '120 hours'`);
    assert.deepEqual(await ms.followUpAlerts(new Date()), { sent: 0, closed: 0 }); assert.deepEqual(sent, []);
    assert.deepEqual((await q(`SELECT subject, status FROM email_outbox`)), [{ subject: 'New message from Olive: Sample outage', status: 'Queued' }]);   // the first alert waits; no reminder was put behind it
  } finally { await connect(true); }
  sent = []; assert.deepEqual(await ms.followUpAlerts(new Date()), { sent: 0, closed: 0 });   // the check that runs before the outbox is sent: still no Reminder
  await cp.sendQueued(); assert.deepEqual(sent.map(subjectOf), ['New message from Olive: Sample outage']);
  assert.deepEqual((await check(0)).mail, []); assert.deepEqual((await check(23)).mail, []);   // the Reminder is a day after the first alert really left
  assert.deepEqual((await check(25)).mail, [['est@x.net', 'Reminder: New message from Olive: Sample outage']]);
  assert.deepEqual((await check(25 + 71)).mail, []); assert.deepEqual((await check(25 + 72)).mail, [['est@x.net', 'Final Reminder: New message from Olive: Sample outage']]);
});

test('a Reminder that sat in the outbox while mail was failing is not sent once the person has opened the conversation, or a newer message has started the chain over', async () => {
  await clear(); const a = await thread('Sample late read', [ids.est]), b = await thread('Sample late new', [ids.pm]);
  mailDown = true;
  try { const r = await check(25); assert.equal(r.sent, 2); assert.deepEqual(r.mail, []); } finally { mailDown = false; }
  assert.equal((await call('GET', `/api/threads/${a}`, null, est)).status, 200);   // Tess opens hers before mail is back
  await cp.retryAlerts();
  sent = []; assert.equal((await call('POST', `/api/threads/${b}/messages`, { body: 'One more thing.' }, owner)).status, 200); await settle(); await cp.sendQueued();
  assert.deepEqual(sent.map((m) => [toOf(m), subjectOf(m)]), [['pm@x.net', 'New message from Olive: Sample late new']]);   // the first alert of the new message only; neither old Reminder
  assert.equal((await q(`SELECT count(*)::int AS n FROM email_outbox WHERE dedupe_key LIKE 'alert:followup:%' AND subject LIKE '%Sample late%'`))[0].n, 0);   // taken out of the outbox, not left to go later
  assert.deepEqual((await check(25)).mail, [['pm@x.net', 'Reminder: 2 unread messages from Olive: Sample late new']]);
});

test('a reminder whose email cannot be put in the outbox is not counted as sent: the next check sends it', async () => {
  await clear(); await thread('Sample outbox fault', [ids.est]);
  await q(`ALTER TABLE email_outbox ADD CONSTRAINT sample_fault CHECK (subject NOT LIKE 'Reminder:%') NOT VALID`);
  try { assert.deepEqual(await check(25), { sent: 0, closed: 0, mail: [], raw: [] }); assert.deepEqual((await chains()).map((c) => [c.stage, c.open]), [[1, true]]); }   // the claim was undone with the failed insert
  finally { await q('ALTER TABLE email_outbox DROP CONSTRAINT sample_fault'); }
  assert.deepEqual((await check(25)).mail, [['est@x.net', 'Reminder: New message from Olive: Sample outbox fault']]);
});
