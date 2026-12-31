// Alerts before a bid is due (2 days and 1 day before) and the day before a lead closes by itself: who gets them, that each goes out
// once, and that a bid date that moves (by hand or from a bid email) makes the lead due for its alerts again. A lead still New is
// alerted in the platform only, with no email.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyAll } from '../db/migrate.js';
import { todayEastern, shift } from '../src/lib/estimating.ts';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
Object.assign(process.env, { SECRET_KEY: 'a-long-test-secret-key-1234', PUBLIC_URL: 'https://desk.example', ANTHROPIC_API_KEY: 'test-key' });
const { pool, q } = await import('../server/db.js');
const bd = await import('../server/bids.js');

let ownerId, estId, n = 0;
const today = todayEastern(), day = (k) => shift(today, k);
before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  [{ id: ownerId }] = await q(`INSERT INTO app_users(email,name,role,password_hash) VALUES ('owner@x.net','Olive Owner','Super Admin','x') RETURNING id`);
  [{ id: estId }] = await q(`INSERT INTO app_users(email,name,role,password_hash) VALUES ('est@x.net','Evan Estimator','Estimator','x') RETURNING id`);
});
after(async () => { await pool.end(); });

const mk = async (status, due, { estimator = null, time = null } = {}) => { const k = ++n, name = `Cedar Books ${k} - Tampa`;
  const [o] = await q(`INSERT INTO opportunities(name,gc_name,city,address,status,due_date,due_time,estimator_id,gmail_thread_id,source_key,invitations) VALUES ($1,'Lakeside Builders','Tampa',$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [name, `${k} Sample Road`, status, due, time, estimator, 'due' + k, 'duetest:' + k, JSON.stringify([{ gc: 'Lakeside Builders', threadId: 'due' + k }])]);
  return { id: o.id, name, k }; };
const alerts = async (userId, name) => q(`SELECT title, body, link FROM notifications WHERE user_id=$1 AND title LIKE '%' || $2 ORDER BY created_at, id`, [userId, name]);
const titles = async (userId, name) => (await alerts(userId, name)).map((a) => a.title.replace(': ' + name, ''));
const mails = async (name) => (await q(`SELECT to_email FROM email_outbox WHERE kind='user_alert' AND subject LIKE '%' || $1 ORDER BY to_email`, [name])).map((x) => x.to_email);
const sent = async (id) => (await q('SELECT kind, due_key FROM opportunity_due_alerts WHERE opportunity_id=$1 ORDER BY sent_at, kind', [id])).map((x) => `${x.kind} ${x.due_key}`);
const at = (d) => new Date(d + 'T15:00:00Z');   // 10 or 11 in the morning, Eastern, on that day

test('two days before the bid date: the estimator and the owner are alerted in the platform, once, with no email of its own (it is in their daily alert email)', async () => {
  const l = await mk('Started', day(2), { estimator: estId, time: '14:00' });
  await bd.dueAlerts(); await bd.dueAlerts();
  for (const u of [estId, ownerId]) { const a = await alerts(u, l.name); assert.equal(a.length, 1); assert.equal(a[0].title, `Bid due in 2 days: ${l.name}`); assert.equal(a[0].link, '#/estimating/proposals');
    assert.equal(a[0].body, `Lakeside Builders: the bid is due ${day(2)} at 14:00 Eastern. The lead is Started and no proposal has been submitted.`); }
  assert.deepEqual(await mails(l.name), []); assert.equal((await q(`SELECT count(*)::int AS n FROM notifications WHERE title LIKE '%' || $1 AND emailed_at IS NULL`, [l.name]))[0].n, 2);   // waiting for the next daily email
  assert.deepEqual(await sent(l.id), [`due2 ${day(2)}`]);
});

test('no alert ever for a new lead: not the day before its bid date and not the day before it closes; once it is taken up its alerts work, with nothing sent for the days it was New', async () => {
  const l = await mk('New', day(1), { estimator: estId }), two = await mk('New', day(2)), c = await mk('New', day(-1)); await bd.dueAlerts(); await bd.dueAlerts();
  for (const x of [l, two, c]) { for (const u of [ownerId, estId]) assert.deepEqual(await alerts(u, x.name), [], x.name); assert.deepEqual(await mails(x.name), []); assert.deepEqual(await sent(x.id), []); }   // nothing raised and nothing kept for later
  assert.equal((await q(`SELECT count(*)::int AS n FROM notifications WHERE kind='estimating' AND link='#/estimating/bids'`))[0].n, 0);
  // the lead with two days to go is taken up: tomorrow's alert comes as for any lead, and the one for today is the only one it gets today
  await q(`UPDATE opportunities SET status='Reviewing' WHERE id=$1`, [two.id]); await bd.dueAlerts();
  assert.deepEqual(await titles(ownerId, two.name), ['Bid due in 2 days']); assert.deepEqual(await sent(two.id), [`due2 ${day(2)}`]);
  // taken up on the last day: the alert that is due now, and nothing for the day before
  await q(`UPDATE opportunities SET status='Accepted' WHERE id=$1`, [l.id]); await bd.dueAlerts();
  assert.deepEqual(await titles(estId, l.name), ['Bid due tomorrow']); assert.deepEqual(await titles(ownerId, l.name), ['Bid due tomorrow']); assert.equal((await alerts(ownerId, l.name))[0].link, '#/estimating/proposals');
  // the owner alone when there is no estimator
  const r = await mk('Reviewing', day(1)); await bd.dueAlerts();
  assert.equal((await alerts(ownerId, r.name)).length, 1); assert.equal((await alerts(estId, r.name)).length, 0); assert.deepEqual(await mails(r.name), []);
});

test('a lead that is about to close a second time, under another rule and with the same bid date, is announced again', async () => {
  const l = await mk('Reviewing', '2037-11-09', { estimator: estId });
  await bd.dueAlerts(at('2037-11-10')); await bd.dueAlerts(at('2037-11-10'));   // Reviewing closes two days after its bid date
  assert.deepEqual(await titles(estId, l.name), ['Lead closes tomorrow']);
  await q(`UPDATE opportunities SET status='Accepted' WHERE id=$1`, [l.id]);   // accepted that day, before the date had passed by the rule
  await bd.dueAlerts(at('2037-11-11')); assert.deepEqual(await titles(estId, l.name), ['Lead closes tomorrow']);
  await bd.dueAlerts(at('2037-11-13')); await bd.dueAlerts(at('2037-11-13'));   // Accepted work with nothing submitted closes five days after
  const a = await alerts(estId, l.name); assert.deepEqual(a.map((x) => x.title), [`Lead closes tomorrow: ${l.name}`, `Lead closes tomorrow: ${l.name}`]);
  assert.match(a[0].body, /from Reviewing to Declined/); assert.match(a[1].body, /from Accepted to Decided Not To Submit/);
  assert.deepEqual(await sent(l.id), ['close 2037-11-09|2037-11-11', 'close 2037-11-09|2037-11-14']);
});

test('no alert: bid date further away or today, a proposal already submitted, a closed lead, a lead with no bid date', async () => {
  const quiet = [await mk('Accepted', day(3)), await mk('Accepted', today), await mk('Submitted', day(1)), await mk('Declined', day(1)), await mk('Awarded', day(2)), await mk('Reviewing', null)];
  const sub = await mk('Started', day(1)); quiet.push(sub);   // still Started, but a proposal is on file
  await q(`INSERT INTO submissions(opportunity_id,version,submitted_date,method,price) VALUES ($1,1,$2,'Email',100)`, [sub.id, today]);
  await bd.dueAlerts();
  for (const l of quiet) { assert.deepEqual(await titles(ownerId, l.name), [], l.name); assert.deepEqual(await sent(l.id), []); }
});

test('the day before a lead closes by itself: one alert that says what happens and why', async () => {
  // Reviewing closes two days after its bid date; Accepted work with nothing submitted five days after
  const r = await mk('Reviewing', day(-1), { estimator: estId }), w = await mk('Accepted', day(-4), { estimator: estId }), early = await mk('Accepted', day(-3)), kept = await mk('Accepted', day(-4));
  await q('UPDATE opportunities SET keep_past_due=true WHERE id=$1', [kept.id]);   // taken on after its bid date, on purpose: the clean-up leaves it alone
  await bd.dueAlerts(); await bd.dueAlerts();
  let a = await alerts(estId, r.name); assert.equal(a.length, 1); assert.equal(a[0].title, `Lead closes tomorrow: ${r.name}`); assert.equal(a[0].link, '#/estimating/proposals');   // a Reviewing lead is listed on the Proposal Tracker
  assert.equal(a[0].body, `Lakeside Builders: tomorrow (${day(1)}) the clean-up moves this lead from Reviewing to Declined: its bid due date has passed. To keep it, accept it or change its bid due date before then.`);
  a = await alerts(ownerId, w.name); assert.equal(a.length, 1);
  assert.equal(a[0].body, `Lakeside Builders: tomorrow (${day(1)}) the clean-up moves this lead from Accepted to Decided Not To Submit: no proposal was submitted within 5 days of the bid due date (${day(-4)}). To keep it, submit the proposal or change its bid due date before then.`);
  assert.deepEqual(await mails(w.name), []);
  assert.deepEqual(await titles(ownerId, early.name), []); assert.deepEqual(await titles(ownerId, kept.name), []);
  // the alert follows the clean-up's own numbers: with the rule switched off nothing is said, and the next day the lead does close
  const off = await mk('Accepted', day(-4)); await bd.dueAlerts(new Date(), { expireOn: false }); assert.deepEqual(await titles(ownerId, off.name), []);
  await q(`UPDATE opportunities SET due_date=$2 WHERE id=$1`, [w.id, day(-5)]); await bd.sweepDeclines();
  assert.equal((await q('SELECT status FROM opportunities WHERE id=$1', [w.id]))[0].status, 'Decided Not To Submit');
});

test('a bid date that moves makes the lead due for its alerts again: changed by a bid email, and changed by hand', async () => {
  const l = await mk('Started', '2037-11-09', { estimator: estId });
  await bd.dueAlerts(at('2037-11-07')); await bd.dueAlerts(at('2037-11-08')); await bd.dueAlerts(at('2037-11-08'));
  assert.deepEqual(await titles(estId, l.name), ['Bid due in 2 days', 'Bid due tomorrow']);
  // a bid email moves the date a week
  await bd.mergeRecords([{ threadId: 'due' + l.k, name: l.name, gc: 'Lakeside Builders', contact: '', email: '', phone: '', city: 'Tampa', address: `${l.k} Sample Road`, due: '2037-11-16', dueTime: null, link: null, type: 'Retail', mall: false, scope: '', nda: false, dueMail: { subject: 'Bid date extended', date: '2037-11-08T15:00:00.000Z' }, addendum: '', addendumMail: null }], 'bids@x.net');
  assert.equal((await q('SELECT due_date FROM opportunities WHERE id=$1', [l.id]))[0].due_date, '2037-11-16');
  await bd.dueAlerts(at('2037-11-09')); assert.equal((await titles(estId, l.name)).filter((t) => /^Bid due/.test(t)).length, 2);   // not due yet on the new date
  await bd.dueAlerts(at('2037-11-14')); await bd.dueAlerts(at('2037-11-15')); await bd.dueAlerts(at('2037-11-15'));
  assert.deepEqual((await titles(estId, l.name)).filter((t) => /^Bid due/.test(t)), ['Bid due in 2 days', 'Bid due tomorrow', 'Bid due in 2 days', 'Bid due tomorrow']);
  // someone types a new date: the same again, and the close alert follows the new date too
  await q(`UPDATE opportunities SET due_date='2037-11-17' WHERE id=$1`, [l.id]); await bd.dueAlerts(at('2037-11-16'));
  assert.equal((await titles(ownerId, l.name)).filter((t) => t === 'Bid due tomorrow').length, 3);
  await bd.dueAlerts(at('2037-11-21')); await bd.dueAlerts(at('2037-11-21')); assert.equal((await titles(ownerId, l.name)).filter((t) => t === 'Lead closes tomorrow').length, 1);
  assert.deepEqual(await sent(l.id), ['due2 2037-11-09', 'due1 2037-11-09', 'due2 2037-11-16', 'due1 2037-11-16', 'due1 2037-11-17', 'close 2037-11-17|2037-11-22']);
});

test('an estimator who is also the owner gets one alert, and one who has left gets none', async () => {
  const [{ id: goneId }] = await q(`INSERT INTO app_users(email,name,role,password_hash,active) VALUES ('gone@x.net','Gary Gone','Estimator','x',false) RETURNING id`);
  const mine = await mk('Accepted', day(2), { estimator: ownerId }), left = await mk('Accepted', day(2), { estimator: goneId });
  await bd.dueAlerts();
  assert.equal((await alerts(ownerId, mine.name)).length, 1); assert.deepEqual(await mails(mine.name), []);
  assert.equal((await alerts(goneId, left.name)).length, 0); assert.equal((await alerts(ownerId, left.name)).length, 1);
});
