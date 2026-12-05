// The Estimating figures strip: each figure counted for the chosen period by its own date, the right-now figures left alone, Mine and All.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const F = await import('../server/estfigures.js');
const { todayEastern, shift } = await import('../src/lib/estimating.ts');
const today = todayEastern();
const m1 = today.slice(0, 8) + '01', prev = shift(m1, -1), long = shift(m1, -800);   // this month, the last day of last month, two years back

let base, owner, est, estId, est2Id;
before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const pw = await hashPassword('correct horse battery');
  for (const [e, r] of [['owner@x.net', 'Super Admin'], ['est@x.net', 'Estimator'], ['est2@x.net', 'Estimator']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4)', [e, e.split('@')[0], r, pw]);
  const id = async (e) => (await q('SELECT id FROM app_users WHERE email=$1', [e]))[0].id; estId = await id('est@x.net'); est2Id = await id('est2@x.net');
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
});
after(async () => { server.close(); await pool.end(); });
async function call(method, path, body, cookie) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b };
}
const login = async (email) => { const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) }); return r.headers.get('set-cookie').split(';')[0]; };
const figs = async (qs, who = owner) => { const r = await call('GET', `/api/opportunities?tab=proposals&${qs}`, null, who); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.stats; };

test('periods: the right first and last day, and plain words for each', () => {
  assert.deepEqual(F.periodRange('month', null, null, '2026-12-05'), { period: 'month', from: '2026-12-01', to: '2026-12-31', label: 'This Month (December 2026)' });
  assert.deepEqual(F.periodRange(undefined, null, null, '2028-02-10'), { period: 'month', from: '2028-02-01', to: '2028-02-29', label: 'This Month (February 2028)' });   // nothing chosen: this month (a leap year here)
  assert.deepEqual(F.periodRange('lastMonth', null, null, '2026-01-15'), { period: 'lastMonth', from: '2025-12-01', to: '2025-12-31', label: 'Last Month (December 2025)' });
  assert.deepEqual(F.periodRange('quarter', null, null, '2026-01-15'), { period: 'quarter', from: '2026-01-01', to: '2026-03-31', label: 'This Quarter (Q1 2026: Jan – Mar)' });
  assert.deepEqual(F.periodRange('quarter', null, null, '2026-11-30'), { period: 'quarter', from: '2026-10-01', to: '2026-12-31', label: 'This Quarter (Q4 2026: Oct – Dec)' });
  assert.deepEqual(F.periodRange('year', null, null, '2026-07-04'), { period: 'year', from: '2026-01-01', to: '2026-12-31', label: 'This Year (2026)' });
  assert.deepEqual(F.periodRange('all', null, null, '2026-07-04'), { period: 'all', from: null, to: null, label: 'All Time' });
  assert.deepEqual(F.periodRange('custom', '2026-03-02', '2026-04-15', '2026-07-04'), { period: 'custom', from: '2026-03-02', to: '2026-04-15', label: 'Mar 2, 2026 – Apr 15, 2026' });
  assert.throws(() => F.periodRange('custom', '2026-05-01', '2026-04-01'), /From date must be on or before/);
  assert.throws(() => F.periodRange('custom', '2026-05-01', ''), /To date is required/);
  assert.throws(() => F.periodRange('custom', '2026-02-30', '2026-03-01'), /valid date/);
});

// A lead put straight into the database, with its submissions (date, price).
const lead = async (name, o, subs = []) => {
  const [r] = await q(`INSERT INTO opportunities(name,gc_name,city,status,estimator_id,accepted_date,awarded_date,due_date,declined_at,keep_past_due,source_key,proposal_id,last_seen_at) VALUES ($1,'GC','Orlando',$2,$3,$4,$5,$6,$7,true,$1,$8,COALESCE($9::timestamptz,now())) RETURNING id`,
    [name, o.status, o.estimator === undefined ? estId : o.estimator, o.accepted ?? null, o.awarded ?? null, o.due ?? shift(today, 10), o.declinedAt ?? null, o.proposal ?? null, o.lastSeen ?? null]);
  for (const [i, [date, price]] of subs.entries()) await q(`INSERT INTO submissions(opportunity_id,version,submitted_date,method,price) VALUES ($1,$2,$3,'Email',$4)`, [r.id, i + 1, date, price]);
  return r.id;
};

test('each figure is counted for the chosen period by its own date; right-now figures stay current', async () => {
  owner = await login('owner@x.net'); est = await login('est@x.net');
  await lead('A accepted and submitted this month', { status: 'Submitted', accepted: today, proposal: 'P90001' }, [[today, 1000]]);
  await lead('B accepted last month, sent again this month', { status: 'Submitted', accepted: prev, proposal: 'P90002' }, [[prev, 500], [today, 800]]);
  await lead('C awarded this month', { status: 'Awarded', accepted: long, awarded: today, proposal: 'P90003' }, [[long, 2000]]);
  await lead('D awarded last month', { status: 'Awarded', accepted: prev, awarded: prev, proposal: 'P90004' }, [[prev, 3000]]);
  const e = await lead('E lost this month', { status: 'Submitted', accepted: long, proposal: 'P90005' }, [[today, 100]]);
  const f = await lead('F lost long ago', { status: 'Not Awarded', accepted: long, proposal: 'P90006' }, [[long, 400]]);
  await q(`INSERT INTO opportunity_notes(opportunity_id,kind,body,created_at) VALUES ($1,'System','Status changed Submitted → Not Awarded by est. Reason: Price.',$2::date + time '15:00')`, [f, long]);
  await lead('G declined this month', { status: 'Declined', estimator: null, declinedAt: new Date() });
  await lead('H started this month by the other estimator', { status: 'Started', estimator: est2Id, accepted: today, proposal: 'P90008' });
  await lead('I new lead', { status: 'New', estimator: null });
  await lead('J in review', { status: 'Reviewing', estimator: null });
  // E is marked Not Awarded the real way, so the date comes from the note the status change writes
  const reason = (await call('GET', '/api/estimating/options', null, est)).body.notAwardedReasons[0];
  assert.equal((await call('POST', `/api/opportunities/${e}/status`, { status: 'Not Awarded', reason }, est)).status, 200);

  // This Month is the default
  const month = await figs('scope=all');
  assert.equal(month.period.label, F.periodRange('month', null, null, today).label);
  assert.deepEqual([month.accepted, month.submitted, month.submittedValue, month.awarded, month.awardedValue, month.lost, month.winRate, month.declined], [2, 3, 1900, 1, 2000, 1, 50, 1]);   // A+H; A, B (its 800), E; C; E
  assert.deepEqual([month.openLeads, month.reviewing, month.working], [1, 1, 1]);
  assert.deepEqual(await figs('scope=all&period=month'), month);

  // Last Month: only what happened last month (B's first price, D's award)
  const last = await figs('scope=all&period=lastMonth');
  assert.deepEqual([last.accepted, last.submitted, last.submittedValue, last.awarded, last.awardedValue, last.lost, last.winRate, last.declined], [2, 2, 3500, 1, 3000, 0, 100, 0]);
  assert.deepEqual([last.openLeads, last.reviewing, last.working], [1, 1, 1]);   // right now: the same whatever the period

  // All Time: everything
  const ever = await figs('scope=all&period=all');
  assert.deepEqual([ever.accepted, ever.submitted, ever.awarded, ever.awardedValue, ever.lost, ever.winRate, ever.declined], [7, 6, 2, 5000, 2, 50, 1]);

  // This Quarter and This Year: whatever of last month falls inside them (last month is outside both in January)
  for (const p of ['quarter', 'year']) {
    const r = F.periodRange(p, null, null, today), inside = (d) => d >= r.from && d <= r.to, s = await figs(`scope=all&period=${p}`);
    assert.equal(s.accepted, [today, prev, long, prev, long, long, today].filter(inside).length, p);
    assert.equal(s.awarded, [today, prev].filter(inside).length, p);
    assert.equal(s.lost, 1, p);   // E only; F was two years ago
  }

  // Custom dates around two years back: only C, E and F were accepted then; F was lost then
  const c = await figs(`scope=all&period=custom&from=${shift(long, -1)}&to=${shift(long, 1)}`);
  assert.deepEqual([c.accepted, c.submitted, c.submittedValue, c.awarded, c.lost, c.winRate, c.period.from], [3, 2, 2400, 0, 1, 0, shift(long, -1)]);
  assert.equal((await call('GET', `/api/opportunities?tab=proposals&period=custom&from=${today}&to=${long}`, null, owner)).status, 400);
  assert.equal((await call('GET', `/api/opportunities?tab=proposals&period=custom&from=${today}`, null, owner)).status, 400);

  // Mine: the estimator's own leads; New and Reviewing stay company-wide
  const mine = await figs('scope=mine', est);
  assert.equal(mine.scope, 'mine');
  assert.deepEqual([mine.accepted, mine.submitted, mine.awarded, mine.lost, mine.declined, mine.working, mine.openLeads, mine.reviewing], [1, 3, 1, 1, 0, 0, 1, 1]);
  const mineEver = await figs('scope=mine&period=all', est);
  assert.deepEqual([mineEver.accepted, mineEver.awarded, mineEver.lost], [6, 2, 2]);
});

test('a lead brought back from Not Awarded is no longer counted as lost', async () => {
  const [e] = await q(`SELECT id FROM opportunities WHERE name LIKE 'E lost%'`);
  assert.equal((await call('POST', `/api/opportunities/${e.id}/status`, { status: 'Submitted' }, est)).status, 200);
  const s = await figs('scope=all');
  assert.deepEqual([s.lost, s.winRate, s.submitted], [0, 100, 3]);
});

// Leads closed before the status history and declined_at existed (migration 012 renamed Lost and No Bid with a plain UPDATE):
// no "→ Not Awarded" note, no declined_at. They still count, on the last submission date, the due date, or the day last seen.
test('leads lost or declined before the status history existed still count', async () => {
  const around = `period=custom&from=${shift(long, -1)}&to=${shift(long, 1)}`;
  const [ever0, c0, month0] = [await figs('scope=all&period=all'), await figs(`scope=all&${around}`), await figs('scope=all')];
  await lead('K lost before the status history', { status: 'Not Awarded', proposal: 'P90011' }, [[shift(long, -30), 50], [long, 700]]);
  await lead('L lost before the status history, never submitted', { status: 'Not Awarded', proposal: 'P90012', due: long });
  await lead('M declined before declined_at', { status: 'Declined', estimator: null, lastSeen: `${long}T15:00:00Z` });
  await lead('N decided not to submit before declined_at', { status: 'Decided Not To Submit', proposal: 'P90014', lastSeen: `${long}T15:00:00Z` });
  const [ever, c, month] = [await figs('scope=all&period=all'), await figs(`scope=all&${around}`), await figs('scope=all')];
  assert.deepEqual([ever.lost - ever0.lost, ever.declined - ever0.declined], [2, 2]);
  assert.equal(ever.winRate, Math.round((ever.awarded / (ever.awarded + ever.lost)) * 1000) / 10);
  assert.deepEqual([c.lost - c0.lost, c.declined - c0.declined], [2, 2]);   // K on its last submission (not the first), L on its due date, M and N on the day last seen
  assert.deepEqual([month.lost, month.declined, month.winRate], [month0.lost, month0.declined, month0.winRate]);   // nothing of theirs falls in this month
  const kFirst = await figs(`scope=all&period=custom&from=${shift(long, -31)}&to=${shift(long, -29)}`);
  assert.equal(kFirst.lost, 0);   // K's first submission is not its lost date
});
