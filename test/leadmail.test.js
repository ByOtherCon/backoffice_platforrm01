// A bid email that moves the bid date or brings an addendum: it reaches every open lead (also one being priced or submitted),
// writes what changed in the lead's notes, alerts the estimator (the owner when there is none), and is taken only once.
// A lead still New gets the alert in the platform only, with no email.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
Object.assign(process.env, { SECRET_KEY: 'a-long-test-secret-key-1234', PUBLIC_URL: 'https://desk.example', ANTHROPIC_API_KEY: 'test-key' });
const { pool, q } = await import('../server/db.js');
const ai = await import('../server/ai.js');
const bd = await import('../server/bids.js');

let ownerId, estId, n = 0;
before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  [{ id: ownerId }] = await q(`INSERT INTO app_users(email,name,role,password_hash) VALUES ('owner@x.net','Olive Owner','Super Admin','x') RETURNING id`);
  [{ id: estId }] = await q(`INSERT INTO app_users(email,name,role,password_hash) VALUES ('est@x.net','Evan Estimator','Estimator','x') RETURNING id`);
});
after(async () => { await pool.end(); });

// a lead already on the list, in the given status, with its bid date and (maybe) its estimator
const mk = async (status, { due = '2037-11-09', estimator = null } = {}) => { const k = ++n, name = `Maple Shoes ${k} - Orlando`;
  const [o] = await q(`INSERT INTO opportunities(name,gc_name,city,address,status,due_date,estimator_id,gmail_thread_id,source_key,invitations) VALUES ($1,'Harbor Builders','Orlando',$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [name, `${k} Test Way`, status, due, estimator, 'th' + k, 'test:' + k, JSON.stringify([{ gc: 'Harbor Builders', threadId: 'th' + k }])]);
  return { id: o.id, name, k }; };
// what the email reader hands over for that lead
const rec = (l, o = {}) => ({ threadId: 'th' + l.k, name: l.name, gc: 'Harbor Builders', contact: '', email: '', phone: '', city: 'Orlando', address: `${l.k} Test Way`, due: '2037-11-16', dueTime: null, link: null, type: 'Retail', mall: false, scope: '', nda: false,
  dueMail: { subject: 'Bid date extended', date: '2037-11-02T15:00:00.000Z' }, addendum: '', addendumMail: null, ...o });
const lead = async (id) => (await q('SELECT status, due_date, due_time FROM opportunities WHERE id=$1', [id]))[0];
const notes = async (id) => (await q(`SELECT body FROM opportunity_notes WHERE opportunity_id=$1 ORDER BY created_at, id`, [id])).map((x) => x.body);
const alerts = async (userId, name) => q(`SELECT title, body, link FROM notifications WHERE user_id=$1 AND title LIKE '%' || $2`, [userId, name]);
const mails = async (name) => (await q(`SELECT to_email FROM email_outbox WHERE kind='user_alert' AND subject LIKE '%' || $1`, [name])).map((x) => x.to_email);

test('a new bid date on a lead being priced: date moved, a note with old date, new date, subject and email date, the estimator alerted in the platform, once, with no email of its own', async () => {
  const l = await mk('Started', { estimator: estId });
  assert.deepEqual(await bd.mergeRecords([rec(l, { dueTime: '14:00' })], 'bids@x.net'), { added: 0, updated: 1, skipped: 0 });
  const o = await lead(l.id); assert.equal(o.due_date, '2037-11-16'); assert.equal(String(o.due_time).slice(0, 5), '14:00'); assert.equal(o.status, 'Started');
  const want = 'Bid due date changed from 2037-11-09 to 2037-11-16 from the email. Email: "Bid date extended", received 2037-11-02.';
  assert.deepEqual((await notes(l.id)).filter((b) => /Bid due date/.test(b)), [want]);
  const a = await alerts(estId, l.name); assert.equal(a.length, 1); assert.equal(a[0].title, `Bid date changed: ${l.name}`); assert.equal(a[0].link, '#/estimating/proposals');
  assert.match(a[0].body, /Harbor Builders: bid due date changed from 2037-11-09 to 2037-11-16\. Email: "Bid date extended", received 2037-11-02\./);
  assert.equal((await alerts(ownerId, l.name)).length, 0);   // the lead has an estimator: the owner is not alerted
  assert.deepEqual(await mails(l.name), []);   // it is listed in the estimator's daily alert email
  // the same email read again (the thread got a reply that says nothing new): nothing is added
  await bd.mergeRecords([rec(l)], 'bids@x.net'); await bd.mergeRecords([rec(l)], 'bids@x.net');
  assert.equal((await notes(l.id)).filter((b) => /Bid due date/.test(b)).length, 1); assert.equal((await alerts(estId, l.name)).length, 1); assert.deepEqual(await mails(l.name), []);
  // someone typed the old date back by hand: the same email does not undo that either
  await q(`UPDATE opportunities SET due_date='2037-11-09' WHERE id=$1`, [l.id]); await bd.mergeRecords([rec(l)], 'bids@x.net');
  assert.equal((await lead(l.id)).due_date, '2037-11-09'); assert.equal((await alerts(estId, l.name)).length, 1);
  // a later email that moves the date again is a new change
  await bd.mergeRecords([rec(l, { due: '2037-11-20', dueMail: { subject: 'Bid date extended again', date: '2037-11-05T15:00:00.000Z' } })], 'bids@x.net');
  assert.equal((await lead(l.id)).due_date, '2037-11-20'); assert.equal((await alerts(estId, l.name)).length, 2);
});

test('no estimator on the lead (or one who has left): the owner is alerted', async () => {
  const l = await mk('Reviewing'); await bd.mergeRecords([rec(l)], 'bids@x.net');
  assert.equal((await lead(l.id)).due_date, '2037-11-16'); assert.equal((await alerts(ownerId, l.name)).length, 1); assert.equal((await alerts(estId, l.name)).length, 0); assert.deepEqual(await mails(l.name), []);
  const [{ id: goneId }] = await q(`INSERT INTO app_users(email,name,role,password_hash,active) VALUES ('gone@x.net','Gary Gone','Estimator','x',false) RETURNING id`);
  const l2 = await mk('Accepted', { estimator: goneId }); await bd.mergeRecords([rec(l2)], 'bids@x.net');
  assert.equal((await alerts(ownerId, l2.name)).length, 1); assert.equal((await alerts(goneId, l2.name)).length, 0);
});

test('a submitted lead gets the new date, a note that says it was already submitted, and the alert', async () => {
  const l = await mk('Submitted', { estimator: estId }); await bd.mergeRecords([rec(l)], 'bids@x.net');
  const o = await lead(l.id); assert.equal(o.status, 'Submitted'); assert.equal(o.due_date, '2037-11-16');
  assert.ok((await notes(l.id)).includes('Bid due date changed from 2037-11-09 to 2037-11-16 from the email. Email: "Bid date extended", received 2037-11-02. The proposal was already submitted: check whether it has to be sent again.'));
  const a = await alerts(estId, l.name); assert.equal(a.length, 1); assert.equal(a[0].link, '#/estimating/submittals'); assert.match(a[0].body, /already submitted/);
});

test('a closed lead is never reopened or changed; a New lead gets the date and the note, and no alert of any kind, ever', async () => {
  for (const status of ['Declined', 'Decided Not To Submit', 'Awarded', 'Not Awarded', 'No Communication']) {
    const l = await mk(status, { estimator: estId }); await bd.mergeRecords([rec(l, { addendum: 'Addendum #1' })], 'bids@x.net');
    const o = await lead(l.id); assert.equal(o.status, status); assert.equal(o.due_date, '2037-11-09'); assert.deepEqual(await notes(l.id), []); assert.equal((await alerts(estId, l.name)).length, 0);
  }
  const l = await mk('New'); await bd.mergeRecords([rec(l)], 'bids@x.net');
  assert.equal((await lead(l.id)).due_date, '2037-11-16'); assert.equal((await notes(l.id)).length, 1);   // the change is saved and written in the lead's Notes
  assert.deepEqual(await alerts(ownerId, l.name), []); assert.deepEqual(await mails(l.name), []);
  await bd.mergeRecords([rec(l, { addendum: 'Addendum #1', addendumMail: { subject: 'Addendum #1', date: '2037-11-03T15:00:00.000Z' } })], 'bids@x.net');
  assert.equal((await notes(l.id)).length, 2); assert.deepEqual(await alerts(ownerId, l.name), []); assert.deepEqual(await mails(l.name), []);   // an addendum on a New lead: the same
  // a New lead that has an estimator: nobody is told either. Once it is taken up its alerts work as for any lead, and nothing is sent for what happened while it was New
  const l2 = await mk('New', { estimator: estId }), add1 = { addendum: 'Addendum #1', addendumMail: { subject: 'Addendum #1', date: '2037-11-03T15:00:00.000Z' } }; await bd.mergeRecords([rec(l2, add1)], 'bids@x.net');
  assert.deepEqual(await alerts(estId, l2.name), []); assert.deepEqual(await alerts(ownerId, l2.name), []);
  await q(`UPDATE opportunities SET status='Reviewing' WHERE id=$1`, [l2.id]);
  await bd.mergeRecords([rec(l2, add1)], 'bids@x.net'); assert.deepEqual(await alerts(estId, l2.name), []);   // the same emails read again after it was taken up: still nothing
  await bd.mergeRecords([rec(l2, { ...add1, due: '2037-11-20', dueMail: { subject: 'Bid date extended again', date: '2037-11-05T15:00:00.000Z' } })], 'bids@x.net');
  const a = await alerts(estId, l2.name); assert.deepEqual(a.map((x) => [x.title, x.link]), [[`Bid date changed: ${l2.name}`, '#/estimating/proposals']]); assert.deepEqual(await mails(l2.name), []);
  assert.equal((await q(`SELECT count(*)::int AS n FROM notifications WHERE link='#/estimating/bids'`))[0].n, 0); assert.equal((await q(`SELECT count(*)::int AS n FROM email_outbox`))[0].n, 0);
  // a lead the feed adds itself arrives as New: nobody is told that it arrived
  const before = (await q('SELECT count(*)::int AS n FROM notifications'))[0].n;
  assert.equal((await bd.mergeRecords([{ ...rec({ k: 9001, name: 'Aspen Kites - Orlando' }), threadId: 'fresh-new-1' }], 'bids@x.net')).added, 1);
  assert.equal((await q(`SELECT status FROM opportunities WHERE name='Aspen Kites - Orlando'`))[0].status, 'New'); assert.equal((await q('SELECT count(*)::int AS n FROM notifications'))[0].n, before);
});

test('a bid date typed in by hand is not changed back by the email that first gave the date, on a new lead or on one already on the list', async () => {
  // a lead the feed adds itself: the email that gave its date is marked as taken
  const mine = { threadId: 'fresh1', name: 'Birch Toys - Ocala', gc: 'Harbor Builders', contact: '', email: '', phone: '', city: 'Ocala', address: '77 Sample Ave', due: '2037-11-09', dueTime: null, link: null, type: 'Retail', mall: false, scope: '', nda: false, dueMail: { subject: 'Invitation to bid', date: '2037-10-20T14:00:00.000Z' }, addendum: '', addendumMail: null };
  assert.equal((await bd.mergeRecords([mine], 'bids@x.net')).added, 1);
  const [{ id }] = await q(`SELECT id FROM opportunities WHERE name='Birch Toys - Ocala'`);
  await q(`UPDATE opportunities SET status='Started', due_date='2037-11-12' WHERE id=$1`, [id]);   // taken up, and the date typed in by hand
  await bd.mergeRecords([mine], 'bids@x.net');   // the thread is read again (a reply with nothing new)
  assert.equal((await lead(id)).due_date, '2037-11-12'); assert.equal((await notes(id)).filter((b) => /Bid due date/.test(b)).length, 0); assert.equal((await alerts(ownerId, 'Birch Toys - Ocala')).length, 0);
  // a lead already on the list: an email that states the date it has is marked too, so it cannot undo a later hand edit
  const l = await mk('Accepted', { estimator: estId }), first = { due: '2037-11-09', dueMail: { subject: 'Invitation to bid', date: '2037-10-21T14:00:00.000Z' } };
  await bd.mergeRecords([rec(l, first)], 'bids@x.net'); await q(`UPDATE opportunities SET due_date='2037-11-13' WHERE id=$1`, [l.id]); await bd.mergeRecords([rec(l, first)], 'bids@x.net');
  assert.equal((await lead(l.id)).due_date, '2037-11-13'); assert.equal((await alerts(estId, l.name)).length, 0);
  await bd.mergeRecords([rec(l)], 'bids@x.net'); assert.equal((await lead(l.id)).due_date, '2037-11-16');   // a later email with another date still counts
  // a date a person typed stands against an email written before it was typed, also a reminder never read before; an email written after it counts
  const p = await mk('Started', { estimator: estId }); await q(`UPDATE opportunities SET due_date='2037-11-20', due_edited_at='2037-11-05T12:00:00Z' WHERE id=$1`, [p.id]);
  await bd.mergeRecords([rec(p, { due: '2037-11-09', dueMail: { subject: 'Reminder: bids due', date: '2037-11-04T09:00:00.000Z' } })], 'bids@x.net');
  assert.equal((await lead(p.id)).due_date, '2037-11-20'); assert.equal((await alerts(estId, p.name)).length, 0);
  await bd.mergeRecords([rec(p, { due: '2037-11-23', dueMail: { subject: 'Bid date moved', date: '2037-11-06T09:00:00.000Z' } })], 'bids@x.net');
  assert.equal((await lead(p.id)).due_date, '2037-11-23'); assert.equal((await alerts(estId, p.name)).length, 1);
});

test('a lead kept open past its bid date follows the clean-up again once an email moves the date ahead; a past date leaves it alone', async () => {
  const kept = async (id) => (await q('SELECT keep_past_due FROM opportunities WHERE id=$1', [id]))[0].keep_past_due;
  const l = await mk('Accepted', { due: '2020-03-02', estimator: estId }); await q('UPDATE opportunities SET keep_past_due=true WHERE id=$1', [l.id]);
  await bd.mergeRecords([rec(l, { due: '2020-03-09', dueMail: { subject: 'Old date', date: '2020-02-20T15:00:00.000Z' } })], 'bids@x.net');
  assert.equal((await lead(l.id)).due_date, '2020-03-09'); assert.equal(await kept(l.id), true);
  await bd.mergeRecords([rec(l)], 'bids@x.net'); assert.equal((await lead(l.id)).due_date, '2037-11-16'); assert.equal(await kept(l.id), false);
});

test('addenda with a date and no number are told apart by the email that named them', async () => {
  const l = await mk('Started', { estimator: estId }), add = (addendum, date) => rec(l, { due: '2037-11-09', dueMail: null, addendum, addendumMail: { subject: addendum, date } });
  await bd.mergeRecords([add('Addendum dated 11/05', '2037-11-05T15:00:00.000Z')], 'bids@x.net'); await bd.mergeRecords([add('Addendum dated 11/12', '2037-11-12T15:00:00.000Z')], 'bids@x.net');
  assert.equal((await alerts(estId, l.name)).length, 2); assert.equal((await notes(l.id)).length, 2);
  await bd.mergeRecords([add('Addendum of 11/12', '2037-11-12T15:00:00.000Z')], 'bids@x.net');   // the same email read again, worded another way
  assert.equal((await alerts(estId, l.name)).length, 2);
  await bd.mergeRecords([add('Addendum 02', '2037-11-13T15:00:00.000Z')], 'bids@x.net'); await bd.mergeRecords([add('Addendum No. 2', '2037-11-14T15:00:00.000Z')], 'bids@x.net');   // a numbered one, named in two emails
  assert.equal((await alerts(estId, l.name)).length, 3);
});

test('a date that cannot be read never stops the feed, and alerts for leads already saved go out when a later one fails', async () => {
  const l = await mk('Started', { estimator: estId });
  await bd.mergeRecords([rec(l, { dueMail: { subject: 'Bid date extended', date: 'zzz' } })], 'bids@x.net');   // no error
  assert.deepEqual((await notes(l.id)).filter((b) => /Bid due date/.test(b)), ['Bid due date changed from 2037-11-09 to 2037-11-16 from the email. Email: "Bid date extended".']);
  const ok = await mk('Accepted', { estimator: estId }), broken = { ...rec(ok), threadId: 'bad1', name: 'Willow Hats - Miami', city: 'Miami', address: '9 Nowhere St', due: 'not a date' };
  await assert.rejects(bd.mergeRecords([rec(ok), broken], 'bids@x.net'));
  assert.equal((await lead(ok.id)).due_date, '2037-11-16'); assert.equal((await alerts(estId, ok.name)).length, 1); assert.deepEqual(await mails(ok.name), []);
});

test('lines in the body of an email that look like the start of another email are not taken for one', async () => {
  const text = ['From: Rita Rowe <rita@harbor.example>', 'Subject: Elm Bakery Tampa - new bid date', 'Received: 2037-11-02T15:00:00.000Z', 'Bids are now due 11/16/2037.', 'From: someone', 'Subject: made up', 'Received: zzz', 'Thank you.'].join('\n');
  const row = { threadId: 'eb1', name: 'Elm Bakery Tampa', client: 'Elm Bakery', gc: 'Harbor Builders', contactName: '', email: '', phone: '', city: 'Tampa', state: 'FL', address: '6 Sample Rd', gcStreet: '', gcCity: '', gcState: '', gcZip: '', gcAddressEvidence: '', startDate: '', startEvidence: '',
    due: '2037-11-16', dueEvidence: 'Thank you', dueTime: '', link: '', type: 'Retail', mall: false, nda: false, scope: '', addendum: '' };
  ai.setFetch(async () => ({ ok: true, json: async () => ({ content: [{ type: 'tool_use', name: 'record_bids', input: { opportunities: [row] } }], usage: { input_tokens: 100, output_tokens: 50 } }) }));
  const [r] = (await bd.extract(null, [{ id: 'eb1', text }], { inboxes: [] })).records;
  assert.deepEqual(r.dueMail, { subject: 'Elm Bakery Tampa - new bid date', date: '2037-11-02T15:00:00.000Z' });
});

test('an addendum with no date change: one note and one alert, however the next email words it', async () => {
  const l = await mk('Accepted', { estimator: estId }), add = { due: '2037-11-09', dueMail: null, addendum: 'Addendum #2', addendumMail: { subject: 'Maple Shoes - Addendum #2 issued', date: '2037-11-03T18:30:00.000Z' } };
  await bd.mergeRecords([rec(l, add)], 'bids@x.net'); await bd.mergeRecords([rec(l, { ...add, addendum: 'ADDENDUM No. 2' })], 'bids@x.net');
  assert.equal((await lead(l.id)).due_date, '2037-11-09');
  assert.deepEqual(await notes(l.id), ['Addendum received by email: "Addendum #2". Email: "Maple Shoes - Addendum #2 issued", received 2037-11-03. Check whether it changes the price.']);
  const a = await alerts(estId, l.name); assert.equal(a.length, 1); assert.equal(a[0].title, `Addendum received: ${l.name}`);
  await bd.mergeRecords([rec(l, { ...add, addendum: 'Addendum #3' })], 'bids@x.net');   // the next addendum is a new one
  assert.equal((await notes(l.id)).length, 2); assert.equal((await alerts(estId, l.name)).length, 2);
});

test('reading the thread: the subject and date come from the email that states the date; an addendum the email does not name is dropped', async () => {
  const text = ['From: Rita Rowe <rita@harbor.example>', 'Subject: Invitation to bid - Cedar Books Tampa', 'Received: 2037-10-20T14:00:00.000Z', 'Please bid Cedar Books, 5 Sample Rd, Tampa, FL. Bid Due: 11/09/2037', '',
    'From: Rita Rowe <rita@harbor.example>', 'Subject: Cedar Books Tampa - Addendum #1 and new bid date', 'Received: 2037-11-02T15:00:00.000Z', 'Addendum #1 is attached. Bids are now due 11/16/2037.'].join('\n');
  const row = { threadId: 'cb1', name: 'Cedar Books Tampa', client: 'Cedar Books', gc: 'Harbor Builders', contactName: '', email: '', phone: '', city: 'Tampa', state: 'FL', address: '5 Sample Rd', gcStreet: '', gcCity: '', gcState: '', gcZip: '', gcAddressEvidence: '', startDate: '', startEvidence: '',
    due: '2037-11-16', dueEvidence: 'Bids are now due 11/16/2037', dueTime: '', link: '', type: 'Retail', mall: false, nda: false, scope: '', addendum: 'Addendum #1' };
  const reply = (rows) => ai.setFetch(async () => ({ ok: true, json: async () => ({ content: [{ type: 'tool_use', name: 'record_bids', input: { opportunities: rows } }], usage: { input_tokens: 100, output_tokens: 50 } }) }));
  reply([row]); let [r] = (await bd.extract(null, [{ id: 'cb1', text }], { inboxes: [] })).records;
  assert.deepEqual(r.dueMail, { subject: 'Cedar Books Tampa - Addendum #1 and new bid date', date: '2037-11-02T15:00:00.000Z' }); assert.equal(r.addendum, 'Addendum #1'); assert.deepEqual(r.addendumMail, r.dueMail);
  reply([{ ...row, addendum: 'Addendum #7' }]); [r] = (await bd.extract(null, [{ id: 'cb1', text }], { inboxes: [] })).records; assert.equal(r.addendum, ''); assert.equal(r.addendumMail, null);
  const { addendum, ...old } = row; reply([old]); [r] = (await bd.extract(null, [{ id: 'cb1', text }], { inboxes: [] })).records; assert.equal(r.addendum, ''); assert.equal(r.due, '2037-11-16');
});
