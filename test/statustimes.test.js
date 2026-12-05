// Time in each estimating status: the status log the database keeps, its backfill from older records, the report and the dashboard card.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const { sweepDeclines } = await import('../server/bids.js');
const { todayEastern, shift } = await import('../src/lib/estimating.ts');
const today = todayEastern();
const MIGRATION = fs.readFileSync(new URL('../db/062_status_times.sql', import.meta.url), 'utf8');

let base, owner, est, est2, pm, estId, est2Id, ownerId, tDemo;
before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, n, r] of [['owner@x.net', 'Owner', 'Super Admin'], ['est@x.net', 'Erin Estimator', 'Estimator'], ['est2@x.net', 'Sam Second', 'Estimator'], ['pm@x.net', 'Pat PM', 'Project Manager']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4)', [e, n, r, h]);
  [estId, est2Id, ownerId] = await Promise.all(['est@x.net', 'est2@x.net', 'owner@x.net'].map(async (e) => (await q('SELECT id FROM app_users WHERE email=$1', [e]))[0].id));
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
});
after(async () => { server.close(); await pool.end(); });
async function call(method, path, body, cookie, raw) {
  const res = await fetch(base + path, { method, headers: { ...(body && !raw ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(raw ? { 'x-file-name': raw } : {}) }, body: body ? (raw ? body : JSON.stringify(body)) : undefined });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b };
}
const login = async (email) => { const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) }); return r.headers.get('set-cookie').split(';')[0]; };
let n = 0;
const lead = async (o = {}) => (await q(`INSERT INTO opportunities(name,client_name,gc_name,city,due_date,source_key,source_type,project_type) VALUES ($1,$2,$2,'Tampa',$3,$4,'PlanHub',$5) RETURNING id`, [o.name || `Job ${++n}`, o.gc || 'CW Hayes', o.due ?? shift(today, 10), `k${++n}`, o.type || 'Retail']))[0].id;
const status = (id, s, who = est, extra = {}) => call('POST', `/api/opportunities/${id}/status`, { status: s, ...extra }, who);
const log = (id) => q(`SELECT status, changed_by, estimated, left_at IS NULL AS open, EXTRACT(EPOCH FROM (COALESCE(left_at, now()) - entered_at)) / 86400 AS days FROM opportunity_status_log WHERE opportunity_id=$1 ORDER BY entered_at, left_at NULLS LAST`, [id]);
// moves a lead's stays back in time, so the durations are known: [days ago entered, days ago left (null = still there)] for each stay, in order
async function backdate(id, spans) {
  const rows = await q('SELECT id FROM opportunity_status_log WHERE opportunity_id=$1 ORDER BY entered_at, left_at NULLS LAST', [id]); assert.equal(rows.length, spans.length);
  for (const [i, [from, to]] of spans.entries()) await q(`UPDATE opportunity_status_log SET entered_at = now() - make_interval(secs => $2::float * 86400), left_at = CASE WHEN $3::float IS NULL THEN NULL ELSE now() - make_interval(secs => $3::float * 86400) END WHERE id=$1`, [rows[i].id, from, to]);
}
const run = (cfg, who = owner) => call('POST', '/api/reports/run', cfg, who);
const byProposal = (rows, pid) => rows.find((r) => r.proposalId === pid);

test('setup', async () => {
  owner = await login('owner@x.net'); est = await login('est@x.net'); est2 = await login('est2@x.net'); pm = await login('pm@x.net');
  tDemo = (await call('POST', '/api/admin/trades', { name: 'Demolition' }, owner)).body.id;
});

test('every status change is logged with who made it: a person, a submission, and the clean-up sweep', async () => {
  const id = await lead({ name: 'Wingstop' });
  let l = await log(id); assert.deepEqual(l.map((x) => [x.status, x.changed_by, x.open]), [['New', null, true]]);   // a new lead from the system: nobody named
  assert.equal((await status(id, 'Accepted')).status, 200); assert.equal((await status(id, 'Started')).status, 200);
  l = await log(id); assert.deepEqual(l.map((x) => [x.status, x.changed_by, x.open, x.estimated]), [['New', null, false, false], ['Accepted', estId, false, false], ['Started', estId, true, false]]);
  assert.equal((await q('SELECT COUNT(*)::int AS n FROM opportunity_status_log WHERE opportunity_id=$1 AND left_at IS NULL', [id]))[0].n, 1);
  // submitting the proposal moves it to Submitted, logged under the person who submitted
  const up = await call('POST', `/api/opportunities/${id}/files?kind=Proposal`, Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF'), est, 'Proposal.pdf'); assert.equal(up.status, 200, JSON.stringify(up.body));
  const s = await call('POST', `/api/opportunities/${id}/submissions`, { fileId: up.body.fileId, date: today, method: 'Email', prices: [{ tradeId: tDemo, amount: 25000 }] }, est); assert.equal(s.status, 200, JSON.stringify(s.body));
  l = await log(id); assert.deepEqual(l.at(-1).status, 'Submitted'); assert.equal(l.at(-1).changed_by, estId);
  // a save that does not change the status adds nothing
  await q(`UPDATE opportunities SET status=status, name='Wingstop Tampa' WHERE id=$1`, [id]); assert.equal((await log(id)).length, 4);
  // the clean-up sweep: Accepted work never submitted becomes Decided Not To Submit, logged with no person (the system)
  const old = await lead({ name: 'Expired Job', due: shift(today, -20) }); assert.equal((await status(old, 'Accepted')).status, 200);
  await q('UPDATE opportunities SET keep_past_due=false WHERE id=$1', [old]); assert.ok((await sweepDeclines()) >= 1);
  l = await log(old); assert.deepEqual(l.map((x) => [x.status, x.changed_by]), [['New', null], ['Accepted', estId], ['Decided Not To Submit', null]]);
});

test('the backfill rebuilds existing leads from the status notes and, where there are none, from the dates (marked as estimates)', async () => {
  // leads as they were before the log existed
  await q('DROP TRIGGER opportunity_status_log ON opportunities');
  const noted = await lead({ name: 'Noted Job' }), dated = await lead({ name: 'Dated Job' }), fresh = await lead({ name: 'Fresh Job' });
  const ago = (d) => new Date(Date.now() - d * 864e5).toISOString();
  await q(`UPDATE opportunities SET created_at=$2, status='Submitted', accepted_date=$3, proposal_id='P90001', estimator_id=$4 WHERE id=$1`, [noted, ago(20), shift(today, -18), estId]);
  for (const [body, d, who] of [['Status changed New → Accepted by Erin Estimator. Proposal P90001 assigned.', 18, estId], ['Status changed Accepted → Started by Erin Estimator.', 15, estId], ['Status changed Started → Submitted by Erin Estimator. Bid version 1 sent.', 10, estId], ['Trade prices set by Erin Estimator: 1 trades, 100.00.', 9, estId]])
    await q(`INSERT INTO opportunity_notes(opportunity_id,user_id,kind,body,created_at) VALUES ($1,$2,'System',$3,$4)`, [noted, who, body, ago(d)]);
  await q(`UPDATE opportunities SET created_at=$2, status='Not Awarded', accepted_date=$3, proposal_id='P90002', estimator_id=$4 WHERE id=$1`, [dated, ago(30), shift(today, -25), est2Id]);
  await q(`INSERT INTO submissions(opportunity_id,version,submitted_date,method,price,estimator_id) VALUES ($1,1,$2,'Email',1000,$3)`, [dated, shift(today, -20), est2Id]);
  // a lead that a duplicate was bundled into: the duplicate's notes moved to it, one from before the lead existed and one from after it was Started
  const kept = await lead({ name: 'Kept Job' }), dup = await lead({ name: 'Kept Job dup', gc: 'Other GC' });
  await q(`UPDATE opportunities SET created_at=$2, status='Submitted', accepted_date=$3, proposal_id='P90003', estimator_id=$4 WHERE id=$1`, [kept, ago(8), shift(today, -5), estId]);
  await q('UPDATE opportunities SET merged_into=$2 WHERE id=$1', [dup, kept]);
  for (const [body, d] of [['Status changed New → Reviewing by Sam Second.', 9], ['Status changed New → Accepted by Erin Estimator. Proposal P90003 assigned.', 5], ['Status changed Accepted → Started by Erin Estimator.', 4],
    ['Status changed New → Reviewing by Sam Second.', 3], ['Status changed Started → Submitted by Erin Estimator. Bid version 1 sent.', 2]])
    await q(`INSERT INTO opportunity_notes(opportunity_id,user_id,kind,body,created_at) VALUES ($1,$2,'System',$3,$4)`, [kept, estId, body, ago(d)]);
  // a lead accepted later the same day it went to Reviewing, with no Accepted note (the date taken as noon would come before the Reviewing note)
  const sameDay = await lead({ name: 'Same Day Job' }), day = shift(today, -5);
  await q(`UPDATE opportunities SET created_at=$2, status='Accepted', accepted_date=$3, proposal_id='P90004', estimator_id=$4 WHERE id=$1`, [sameDay, ago(10), day, estId]);
  await q(`INSERT INTO opportunity_notes(opportunity_id,user_id,kind,body,created_at) VALUES ($1,$2,'System','Status changed New → Reviewing by Erin Estimator.',($3::date + time '14:00') AT TIME ZONE 'America/New_York')`, [sameDay, estId, day]);
  // a lead accepted with tomorrow's date: noon tomorrow is in the future
  const ahead = await lead({ name: 'Ahead Job' });
  await q(`UPDATE opportunities SET created_at=$2, status='Accepted', accepted_date=$3, proposal_id='P90005', estimator_id=$4 WHERE id=$1`, [ahead, ago(1), shift(today, 1), estId]);
  await q('DELETE FROM opportunity_status_log WHERE opportunity_id = ANY($1::uuid[])', [[noted, dated, fresh, kept, dup, sameDay, ahead]]);
  await pool.query(MIGRATION);   // the migration again: backfills these and puts the trigger back

  const a = await log(noted);
  assert.deepEqual(a.map((x) => [x.status, x.estimated, x.open]), [['New', false, false], ['Accepted', false, false], ['Started', false, false], ['Submitted', false, true]]);
  assert.deepEqual(a.slice(0, 3).map((x) => Math.round(x.days * 10) / 10), [2, 3, 5]); assert.equal(a[1].changed_by, estId);
  const b = await log(dated);   // no notes: Accepted and Submitted from their dates (noon Eastern), Not Awarded from the current status
  assert.deepEqual(b.map((x) => [x.status, x.estimated]), [['New', true], ['Accepted', true], ['Submitted', true], ['Not Awarded', true]]);
  assert.equal(Math.round(b[1].days), 5); assert.equal(b[1].changed_by, est2Id); assert.equal(b[2].changed_by, est2Id);
  assert.deepEqual((await log(fresh)).map((x) => [x.status, x.estimated, x.open]), [['New', true, true]]);
  // the duplicate's notes are left out: no Reviewing stay, and Started lasts from its note to the Submitted note
  const k = await log(kept);
  assert.deepEqual(k.map((x) => [x.status, x.open]), [['New', false], ['Accepted', false], ['Started', false], ['Submitted', true]]);
  assert.deepEqual(k.slice(0, 3).map((x) => Math.round(x.days * 10) / 10), [3, 1, 2]); assert.deepEqual(k.slice(1, 3).map((x) => x.estimated), [false, false]);
  // the dated move comes after the note before it, and never after now
  const sd = await log(sameDay); assert.deepEqual(sd.map((x) => [x.status, x.estimated, x.open]), [['New', false, false], ['Reviewing', true, false], ['Accepted', true, true]]);
  assert.ok(sd[1].days < 0.001, 'Reviewing ends when the lead was accepted, right after the note');
  const ah = await log(ahead); assert.deepEqual(ah.map((x) => [x.status, x.open]), [['New', false], ['Accepted', true]]);
  assert.ok(ah.every((x) => x.days >= 0)); assert.equal((await q('SELECT COUNT(*)::int AS n FROM opportunity_status_log WHERE opportunity_id=$1 AND (entered_at > now() OR left_at > now())', [ahead]))[0].n, 0);
  assert.equal((await q('SELECT COUNT(*)::int AS n FROM opportunity_status_log WHERE left_at IS NULL'))[0].n, (await q('SELECT COUNT(*)::int AS n FROM opportunities'))[0].n);   // one current status for every lead
  // the trigger is back
  assert.equal((await status(fresh, 'Accepted', est2)).status, 200); assert.deepEqual((await log(fresh)).map((x) => [x.status, x.changed_by]), [['New', null], ['Accepted', est2Id]]);
  await q(`DELETE FROM opportunities WHERE id=$1`, [fresh]);
});

let a1, a2, a3;
test('the report: one row per accepted lead with the days in each status, by estimator and by project type', async () => {
  await q('DELETE FROM opportunities');
  // Erin: one lead still Started (2.5 days Accepted, 1.5 days Started so far), one Submitted after 2 + 4 days of work and waiting 3 days since
  // Sam: one Restaurant lead Accepted 6 days ago, not started; plus a New lead that was never accepted (left out)
  a1 = await lead({ name: 'Old Navy', type: 'Retail' }); await status(a1, 'Accepted'); await status(a1, 'Started'); await backdate(a1, [[5, 4], [4, 1.5], [1.5, null]]);
  a2 = await lead({ name: 'Chipotle', type: 'Restaurant' }); await status(a2, 'Accepted'); await status(a2, 'Started');
  await q(`INSERT INTO submissions(opportunity_id,version,submitted_date,method,price,estimator_id) VALUES ($1,1,$2,'Email',5000,$3)`, [a2, shift(today, -3), estId]); await q(`UPDATE opportunities SET status='Submitted' WHERE id=$1`, [a2]); await backdate(a2, [[10, 9], [9, 7], [7, 3], [3, null]]);
  a3 = await lead({ name: 'Panera', type: 'Restaurant' }); await status(a3, 'Accepted', est2); await backdate(a3, [[7, 6], [6, null]]);
  const never = await lead({ name: 'Never Accepted' });
  const pid = async (id) => (await q('SELECT proposal_id FROM opportunities WHERE id=$1', [id]))[0].proposal_id;
  const [p1, p2, p3] = [await pid(a1), await pid(a2), await pid(a3)];

  const r = await run({ source: 'status_times' }, est); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.rows.length, 3); assert.ok(!r.body.rows.some((x) => x.name === 'Never Accepted')); void never;
  const o = byProposal(r.body.rows, p1);
  assert.deepEqual([o.estimator, o.type, o.status, o.daysAccepted, o.daysStarted, o.daysInStatus, o.daysWorking, o.daysSubmitted, o.daysToSubmit, o.estimated], ['Erin Estimator', 'Retail', 'Started', 2.5, 1.5, 1.5, 4, null, null, false]);
  const c = byProposal(r.body.rows, p2); assert.deepEqual([c.daysAccepted, c.daysStarted, c.daysSubmitted, c.daysWorking, c.daysToSubmit, c.status], [2, 4, 3, 6, 6, 'Submitted']);
  const p = byProposal(r.body.rows, p3); assert.deepEqual([p.estimator, p.type, p.daysAccepted, p.daysStarted, p.daysWorking], ['Sam Second', 'Restaurant', 6, null, 6]);
  assert.deepEqual([o.daysDeclined, o.daysBackInReview], [null, null]);
  assert.ok(r.body.columns.some((x) => x.key === 'daysDeclined' && x.label === 'Days Declined') && r.body.columns.some((x) => x.key === 'daysBackInReview'));
  assert.equal(r.body.totals.daysAccepted, undefined);   // days are not added up across leads
  assert.ok(Object.keys(r.body.totals).includes('reopened'));

  // quick reports: average days per status by estimator and by project type
  const { body: { presets } } = await call('GET', '/api/reports/sources', null, est);
  const byEst = await run(presets.find((x) => x.name.startsWith('Estimating time by estimator')), est); assert.equal(byEst.status, 200, JSON.stringify(byEst.body));
  const erin = byEst.body.rows.find((x) => x.estimator === 'Erin Estimator'); assert.deepEqual([erin.count, erin.avg_daysAccepted, erin.avg_daysStarted, erin.avg_daysWorking, erin.avg_daysToSubmit, erin.avg_daysSubmitted], [2, 2.3, 2.8, 5, 6, 3]);
  assert.equal(byEst.body.rows[0].estimator, 'Sam Second');   // longest average working time first (6 days vs 5)
  assert.equal(byEst.body.columns.find((x) => x.key === 'avg_daysWorking').label, 'Average Days working (Accepted + Started)');
  const byType = await run(presets.find((x) => x.name.startsWith('Estimating time by project type')), est);
  assert.deepEqual(byType.body.rows.map((x) => [x.type, x.count, x.avg_daysWorking]), [['Restaurant', 2, 6], ['Retail', 1, 4]]);
  const now = await run(presets.find((x) => x.name.startsWith('Accepted leads by current status')), est);
  assert.deepEqual(now.body.rows.map((x) => [x.status, x.count, x.avg_daysInStatus]), [['Accepted', 1, 6], ['Submitted', 1, 3], ['Started', 1, 1.5]]);
  const longest = await run(presets.find((x) => x.name.startsWith('Accepted leads, longest')), est); assert.deepEqual(longest.body.rows.map((x) => x.name), ['Panera', 'Chipotle', 'Old Navy']);
  // a grouped report sorted by a column shown as an average
  assert.equal((await run({ source: 'status_times', groupBy: 'type', measures: [{ col: 'daysStarted', fn: 'max' }], sort: { col: 'daysStarted', dir: 'desc' } }, est)).status, 200);
  // who may see it: the same roles as the other estimating sources
  assert.equal((await run({ source: 'status_times' }, pm)).status, 403);
  assert.equal((await run({ source: 'status_times' }, owner)).status, 200);
});

test('the dashboard card: my leads in each working status and how long they have been there; managers also see the company', async () => {
  const d = (await call('GET', '/api/dashboard/widgets', null, est)).body;
  assert.ok(d.widgets.includes('statusTimes')); assert.equal(d.statusTimes.company, undefined);   // an estimator sees only their own
  const mine = Object.fromEntries(d.statusTimes.mine.map((x) => [x.status, x]));
  assert.deepEqual([mine.Accepted.count, mine.Started.count, mine.Submitted.count], [0, 1, 1]);
  assert.deepEqual([mine.Started.avgDays, mine.Started.oldest.name, mine.Started.oldest.days, mine.Submitted.avgDays], [1.5, 'Old Navy', 1.5, 3]);
  assert.equal(mine.Accepted.oldest, null);
  const o = (await call('GET', '/api/dashboard/widgets', null, owner)).body.statusTimes;
  assert.deepEqual(o.mine.map((x) => x.count), [0, 0, 0]);                                       // the owner has no leads of their own
  assert.deepEqual(o.company.map((x) => [x.status, x.count, x.avgDays]), [['Accepted', 1, 6], ['Started', 1, 1.5], ['Submitted', 1, 3]]);
  assert.deepEqual(o.byEstimator.map((e) => [e.estimator, e.stages.map((x) => x.count)]), [['Erin Estimator', [0, 1, 1]], ['Sam Second', [1, 0, 0]]]);
  assert.equal((await call('GET', '/api/dashboard/widgets', null, pm)).body.statusTimes, undefined);   // not for project managers
  assert.ok((await call('GET', '/api/dashboard/widgets', null, est)).body.defaults.find((w) => w.id === 'statusTimes').visible);   // estimators start with it on
});

test('a lead brought back after Decided Not To Submit: its time Declined and back in New or Reviewing has columns of its own', async () => {
  const id = await lead({ name: 'Brought Back' }); await status(id, 'Accepted');
  for (const [to, extra] of [['Decided Not To Submit', { reason: 'No capacity' }], ['Reviewing', {}], ['Decided Not To Submit', { reason: 'No capacity' }], ['Declined', { reason: 'No capacity right now' }]]) assert.equal((await status(id, to, est, extra)).status, 200, to);
  await backdate(id, [[20, 18], [18, 15], [15, 14], [14, 10], [10, 9], [9, null]]);
  const pid = (await q('SELECT proposal_id FROM opportunities WHERE id=$1', [id]))[0].proposal_id;
  const row = byProposal((await run({ source: 'status_times' }, est)).body.rows, pid);
  assert.deepEqual([row.daysAccepted, row.daysNotSubmitted, row.daysBackInReview, row.daysDeclined, row.status], [3, 2, 4, 9, 'Declined']);   // New before it was accepted is not counted
});

test('a job split by GC: each GC\'s own proposal shares the main lead\'s history up to the split, now and in the backfill', async () => {
  const id = await lead({ name: 'Split Job', gc: 'Split GC One' });
  await q(`UPDATE opportunities SET invitations=$2::jsonb WHERE id=$1`, [id, JSON.stringify([{ gc: 'Split GC One' }, { gc: 'Split GC Two', contactName: 'Bo Two', email: 'bo@two.example', phone: '', link: '', threadId: '' }])]);
  assert.equal((await status(id, 'Accepted')).status, 200); await backdate(id, [[6, 4], [4, null]]);
  const st = await status(id, 'Started'); assert.equal(st.status, 200, JSON.stringify(st.body)); assert.equal(st.body.split?.length, 1);
  const b = st.body.split[0];
  const main = await log(id), mine = await log(b.id);
  assert.deepEqual(mine.map((x) => [x.status, x.open]), [['New', false], ['Accepted', false], ['Started', true]]);
  assert.deepEqual(mine.map((x) => Math.round(x.days * 10) / 10), main.map((x) => Math.round(x.days * 10) / 10));
  const rows = (await run({ source: 'status_times' }, est)).body.rows, pid = (await q('SELECT proposal_id FROM opportunities WHERE id=$1', [id]))[0].proposal_id;
  const rb = byProposal(rows, b.proposalId), rm = byProposal(rows, pid);
  assert.equal(rb.daysAccepted, 4); assert.equal(rb.daysAccepted, rm.daysAccepted); assert.equal(rb.daysWorking, rm.daysWorking);

  // the same job before the log existed: rebuilt from the notes, the -B proposal takes the main lead's history up to the split
  await q('DROP TRIGGER opportunity_status_log ON opportunities');
  const ago = (d) => new Date(Date.now() - d * 864e5).toISOString();
  const m = await lead({ name: 'Old Split', gc: 'Old GC One' }), s = await lead({ name: 'Old Split', gc: 'Old GC Two' });
  await q(`UPDATE opportunities SET created_at=$2, status='Submitted', accepted_date=$3, proposal_id='P90020', estimator_id=$4, split_group=$1 WHERE id=$1`, [m, ago(10), shift(today, -8), estId]);
  await q(`UPDATE opportunities SET created_at=$2, status='Submitted', accepted_date=$3, proposal_id='P90020-B', estimator_id=$4, split_group=$5 WHERE id=$1`, [s, ago(6), shift(today, -8), estId, m]);
  for (const [opp, body, d] of [[m, 'Status changed New → Accepted by Erin Estimator. Proposal P90020 assigned.', 8], [m, 'Status changed Accepted → Started by Erin Estimator.', 6], [s, 'Started as its own proposal for Old GC Two, number P90020-B.', 6],
    [m, 'Status changed Started → Submitted by Erin Estimator. Bid version 1 sent.', 3], [s, 'Status changed Started → Submitted by Erin Estimator. Bid version 1 sent.', 1]])
    await q(`INSERT INTO opportunity_notes(opportunity_id,user_id,kind,body,created_at) VALUES ($1,$2,'System',$3,$4)`, [opp, estId, body, ago(d)]);
  await q('DELETE FROM opportunity_status_log WHERE opportunity_id = ANY($1::uuid[])', [[m, s]]);
  await pool.query(MIGRATION);
  assert.deepEqual((await log(m)).map((x) => [x.status, Math.round(x.days * 10) / 10]).slice(0, 3), [['New', 2], ['Accepted', 2], ['Started', 3]]);
  const sl = await log(s);
  assert.deepEqual(sl.map((x) => [x.status, x.estimated, x.open]), [['New', true, false], ['Accepted', true, false], ['Started', true, false], ['Submitted', false, true]]);
  assert.deepEqual(sl.slice(0, 3).map((x) => Math.round(x.days * 10) / 10), [2, 2, 5]);
  assert.equal((await q('SELECT COUNT(*)::int AS n FROM opportunity_status_log WHERE left_at IS NULL'))[0].n, (await q('SELECT COUNT(*)::int AS n FROM opportunities'))[0].n);
});
