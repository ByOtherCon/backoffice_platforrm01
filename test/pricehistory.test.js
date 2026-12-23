// Past jobs pricing check: prices per square foot against byOther's own submitted proposals, with no AI.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
process.env.ANTHROPIC_API_KEY = 'test-key';
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'bo-ph-'));
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const ec = await import('../server/estimateChat.js');
const H = await import('../server/priceHistory.js');
const { todayEastern, shift } = await import('../src/lib/estimating.ts');
const today = todayEastern();

let base, est, pm, estId, estUser, tDemo, tDry, tPaint;
async function call(method, p, body, cookie) {
  const r = await fetch(base + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: r.status, body: b };
}
const login = async (email) => (await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) })).headers.get('set-cookie').split(';')[0];
let n = 0;
// a lead, as stored; with a submitted proposal when prices are given ({ tradeId: amount })
async function job({ type = 'Retail', mall = false, sf = null, gc = 'GC A', status = 'Submitted', prices = null, date = today, voided = false, merged = null } = {}) {
  const [{ id }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key,project_type,mall,size_sf,size_from,merged_into) VALUES ($1,$2,'Orlando',$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [`Job ${++n}`, gc, status, 'ph' + n, type, mall, sf, sf ? 'Estimator' : null, merged]);
  if (prices) await q(`INSERT INTO submissions(opportunity_id,version,submitted_date,method,price,trades,voided_at) VALUES ($1,1,$2,'Email',$3,$4,$5)`,
    [id, date, Object.values(prices).reduce((a, b) => a + b, 0), JSON.stringify(Object.entries(prices).map(([tradeId, amount]) => ({ tradeId, name: 'x', amount }))), voided ? new Date() : null]);
  return id;
}

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, nm, r] of [['est@x.net', 'Juliana', 'Estimator'], ['pm@x.net', 'Pat', 'Project Manager']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4)', [e, nm, r, h]);
  estId = (await q(`SELECT id FROM app_users WHERE email='est@x.net'`))[0].id; estUser = { id: estId, name: 'Juliana', email: 'est@x.net', role: 'Estimator' };
  [tDemo, tDry, tPaint] = (await q(`INSERT INTO trades(name,sort) VALUES ('Demolition',1),('Framing & Drywall',2),('Paint',3) RETURNING id`)).map((r) => r.id);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
  est = await login('est@x.net'); pm = await login('pm@x.net');
});
after(async () => { server.close(); await pool.end(); });

test('ranges: the middle half and the 10th and 90th percentiles; past jobs most like the lead are used when there are 5 of them', () => {
  assert.deepEqual(H.rangeOf([5, 1, 3, 2, 4]), { n: 5, p10: 1.4, low: 2, mid: 3, high: 4, p90: 4.6 });
  const mk = (i, o) => ({ id: 'j' + i, gc: 'A', type: 'Retail', mall: false, sf: 1000, status: 'Submitted', prices: new Map([['t', 1000 * i]]), ...o });
  const jobs = [1, 2, 3, 4, 5].map((i) => mk(i)).concat([6, 7, 8, 9, 10].map((i) => mk(i, { mall: true })), [11, 12].map((i) => mk(i, { type: 'Restaurant' })));
  assert.equal(H.comparables(jobs, { id: 'x', type: 'Retail', mall: true }, 't').label, 'Retail jobs in a mall');
  assert.deepEqual(H.comparables(jobs, { id: 'x', type: 'Retail', mall: true }, 't').jobs.map((j) => j.id), ['j6', 'j7', 'j8', 'j9', 'j10']);
  assert.equal(H.comparables(jobs.filter((j) => j.id !== 'j10'), { id: 'x', type: 'Retail', mall: true }, 't').label, 'Retail jobs');   // 4 in a mall: not enough, so every Retail job
  assert.equal(H.comparables(jobs, { id: 'x', type: 'Restaurant' }, 't').label, 'jobs of every building type');
  const c = H.check(jobs, { id: 'x', type: 'Retail', mall: false, sf: 2000, gc: 'A' }, [{ trade: 'Paint', tradeId: 't', amount: 12000 }, { trade: 'Paint', tradeId: 't', amount: 6000 }, { trade: 'Other', tradeId: 'u', amount: 500 }]);
  assert.deepEqual(c.trades.map((t) => [t.perSf, t.flag, t.enough]), [[6, 'high', true], [3, null, true], [0.25, null, false]]);
  assert.equal(c.trades[0].message, 'Paint: $6.00 per SF is higher than 9 in 10 of 5 past Retail jobs not in a mall (most were $2.00 to $4.00 per SF).');
  assert.deepEqual(H.check(jobs, { id: 'x', sf: null }, []), { sf: null, needsSf: true, trades: [], notCompared: [] });
  const r = H.rough(jobs, { id: 'x', type: 'Retail', mall: false, sf: 2000 }, [{ trade: 'Paint', tradeId: 't' }]);
  assert.deepEqual([r.trades[0].low, r.trades[0].price, r.trades[0].high, r.total.complete], [4000, 6000, 8000, true]);
});

test('past jobs: the latest submitted proposal of each lead with Square Feet, not voided, not bundled into another lead, from the last 24 months', async () => {
  const keep = await job({ sf: 2000, prices: { [tDemo]: 4000, [tPaint]: 2000 } });
  await q(`INSERT INTO submissions(opportunity_id,version,submitted_date,method,price,trades) VALUES ($1,2,$2,'Email',5000,$3)`, [keep, today, JSON.stringify([{ tradeId: tDemo, name: 'Demolition', amount: 5000 }])]);
  await job({ prices: { [tDemo]: 4000 } });   // no Square Feet
  await job({ sf: 1000, prices: { [tDemo]: 4000 }, voided: true });
  await job({ sf: 1000, prices: { [tDemo]: 4000 }, date: shift(today, -800) });
  const into = await job({ sf: 1000 }); await job({ sf: 1000, prices: { [tDemo]: 4000 }, merged: into });
  const jobs = await H.pastJobs();
  assert.deepEqual(jobs.map((j) => [j.id, [...j.prices.entries()]]), [[keep, [[tDemo, 5000]]]]);   // its bid version 2
  await q('DELETE FROM submissions'); await q('DELETE FROM opportunities');
});

test('Square Feet on the lead: the estimator enters it (logged), the AI fills it from the plans only when it is empty, and every preview is checked against past jobs', async () => {
  for (let i = 1; i <= 5; i++) await job({ sf: 1000, prices: { [tDemo]: 2000 + 100 * i, [tDry]: 9000 + 500 * i } });   // $2.10 to $2.50 and $9.50 to $11.50 per SF
  const id = await job({ status: 'Accepted' });
  assert.equal((await call('PUT', `/api/opportunities/${id}`, { sizeSf: '2,4x0' }, est)).status, 400);
  const [o] = await q('SELECT * FROM opportunities WHERE id=$1', [id]);
  // the AI's preview names the size it read: kept, since the lead has none
  const [c] = await q('INSERT INTO estimate_chats(opportunity_id, created_by) VALUES ($1,$2) RETURNING id', [id, estId]);
  const input = { projectName: 'Job', areaSf: 2000.4, trades: [{ name: 'Demolition', items: ['D-1: Remove ceiling.'], total: 4400 }, { name: 'Framing', items: ['Walls.'], total: 15000 }, { name: 'Drywall', items: ['Board.'], total: 15000 }], needsUpdate: [] };
  await ec.createDraft(estUser, o, c.id, null, input);
  assert.deepEqual((await q('SELECT size_sf, size_from FROM opportunities WHERE id=$1', [id]))[0], { size_sf: 2000, size_from: 'Plans' });
  let page = (await call('GET', `/api/opportunities/${id}/estimate-chat`, null, est)).body;
  assert.deepEqual(page.size, { sf: 2000, from: 'Plans' });
  // Demolition $2.20 per SF is in line; Framing and Drywall together are Framing & Drywall: $30,000 / 2,000 SF = $15.00, above 9 in 10
  assert.deepEqual(page.drafts[0].pastJobs.flags, ['Framing & Drywall: $15.00 per SF is higher than 9 in 10 of 5 past Retail jobs not in a mall (most were $10.00 to $11.00 per SF).']);
  assert.deepEqual(page.drafts[0].pastJobs.compared, ['Demolition', 'Framing & Drywall']);
  // the estimator's number replaces the AI's, is logged, and is never replaced by a later preview
  assert.equal((await call('PUT', `/api/opportunities/${id}`, { sizeSf: '3,000' }, est)).status, 200);
  await ec.createDraft(estUser, o, c.id, null, { ...input, areaSf: 9999 });
  assert.deepEqual((await q('SELECT size_sf, size_from FROM opportunities WHERE id=$1', [id]))[0], { size_sf: 3000, size_from: 'Estimator' });
  assert.equal((await q(`SELECT count(*)::int AS n FROM opportunity_notes WHERE opportunity_id=$1 AND body LIKE '%Square feet: 2000 → 3000%'`, [id]))[0].n, 1);
  page = (await call('GET', `/api/opportunities/${id}/estimate-chat`, null, est)).body;
  assert.equal(page.drafts[1].pastJobs.summary, null);   // a price is flagged, so no "in line" line
  assert.deepEqual(page.drafts[1].pastJobs.flags, ['Demolition: $1.47 per SF is lower than 9 in 10 of 5 past Retail jobs not in a mall (most were $2.20 to $2.40 per SF).']);
  // clearing it: the check asks for it
  assert.equal((await call('PUT', `/api/opportunities/${id}`, { sizeSf: '' }, est)).status, 200);
  page = (await call('GET', `/api/opportunities/${id}/estimate-chat`, null, est)).body; assert.match(page.drafts[0].pastJobs.summary, /Enter the Square Feet on the lead/);
});

test('the Past Jobs window: a rough price for the lead\'s trades from the middle price per SF, with this GC\'s and awarded jobs\' middles', async () => {
  const id = await job({ status: 'Accepted', sf: 2000, gc: 'GC A' });
  await q('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) VALUES ($1,$2),($1,$3)', [id, tDemo, tPaint]);
  await q(`UPDATE opportunities SET status='Awarded' WHERE id IN (SELECT opportunity_id FROM submissions ORDER BY price LIMIT 2)`);
  const d = (await call('GET', `/api/opportunities/${id}/past-jobs`, null, est)).body;
  assert.deepEqual([d.size, d.type, d.jobs, d.chosenTrades], [{ sf: 2000, from: 'Estimator' }, 'Retail', 5, true]);
  const demo = d.rough.trades.find((t) => t.trade === 'Demolition');
  assert.deepEqual([demo.jobs, demo.perSf.mid, demo.price, demo.low, demo.high, demo.gc, demo.awarded], [5, 2.3, 4600, 4400, 4800, { n: 5, mid: 2.3 }, { n: 2, mid: 2.15 }]);
  assert.deepEqual(d.rough.trades.find((t) => t.trade === 'Paint'), { trade: 'Paint', tradeId: tPaint, jobs: 0, enough: false });
  assert.deepEqual(d.rough.total, { low: 4400, price: 4600, high: 4800, complete: false });
  assert.equal((await call('GET', `/api/opportunities/${id}/past-jobs`, null, pm)).status, 403);
});

test('review fixes: a job split by GC counts once and is never compared with itself; titles match one trade by whole words; the check names what it did not compare', async () => {
  await q('DELETE FROM submissions'); await q('DELETE FROM opportunities');
  // one job split for 3 GCs, each submitted at $10/SF, and 5 other Retail jobs at $2 to $3/SF
  const main = await job({ sf: 2000, prices: { [tDry]: 20000 }, gc: 'GC A' });
  const sibs = [];
  for (const gc of ['GC B', 'GC C']) { const id = await job({ sf: 2000, prices: { [tDry]: 20000 }, gc, status: gc === 'GC C' ? 'Awarded' : 'Submitted' }); await q('UPDATE opportunities SET split_group=$1 WHERE id=$2', [main, id]); sibs.push(id); }
  for (const ps of [2, 2.25, 2.5, 2.75, 3]) await job({ sf: 1000, prices: { [tDry]: ps * 1000 } });
  const jobs = await H.pastJobs();
  assert.equal(jobs.length, 6); assert.equal(jobs.find((j) => j.group === main).id, sibs[1]);   // the split job once: its Awarded GC's lead
  // checking a sibling: its own job, under any GC, is left out, so only the 5 other jobs count
  const lead = await H.leadOf(sibs[0]), c = H.check(jobs, lead, [{ trade: 'Framing & Drywall', tradeId: tDry, amount: 20000 }]);
  assert.equal(c.trades[0].jobs, 5); assert.equal(c.trades[0].flag, 'high');
  const page = (await call('GET', `/api/opportunities/${sibs[0]}/past-jobs`, null, est)).body; assert.equal(page.jobs, 5);
  // the "no Square Feet" count leaves out the lead itself
  const bare = await job({ prices: { [tDemo]: 1000 } }); assert.equal((await call('GET', `/api/opportunities/${bare}/past-jobs`, null, est)).body.noSize, 0);
  await job({ prices: { [tDemo]: 1000 } }); assert.equal((await call('GET', `/api/opportunities/${bare}/past-jobs`, null, est)).body.noSize, 1);
  // titles: whole words touching one trade only
  const list = [{ id: tDemo, name: 'Demolition' }, { id: tDry, name: 'Framing & Drywall' }, { id: 'act', name: 'ACT' }, { id: tPaint, name: 'Paint' }];
  assert.deepEqual(['FRAMING', 'DRYWALL & ACT', 'IMPACT WINDOWS', 'Demo', 'PAINTING'].map((t) => H.tradeOfTitle(list, t)), [tDry, null, null, tDemo, tPaint]);
  const rows = H.byAppTrade(list, [{ trade: 'FRAMING', amount: 10000 }, { trade: 'DRYWALL', amount: 10000 }, { trade: 'DRYWALL & ACT', amount: 5000 }, { trade: 'PAINTING', amount: null }]);
  const c2 = H.check(jobs, { ...lead, id: 'new', split_group: null }, rows);
  assert.deepEqual(c2.notCompared, [{ trade: 'Paint', why: 'not priced yet' }, { trade: 'DRYWALL & ACT', why: 'not matched to one trade' }]);
  assert.equal(H.notComparedLine(c2), 'Not compared: Paint (not priced yet), DRYWALL & ACT (not matched to one trade).');
  const c3 = H.check(jobs, { ...lead, id: 'new', split_group: null }, [{ trade: 'Framing & Drywall', tradeId: tDry, amount: 5000 }, { trade: 'Demolition', tradeId: tDemo, amount: 900 }]);
  assert.equal(H.summaryLine(c3), 'In line with past jobs: Framing & Drywall.'); assert.match(H.notComparedLine(c3), /^Not compared: Demolition \(\d of the 5 past jobs needed\)\.$/);
});

test('review fixes: an estimator saving the lead form without touching Square Feet keeps a size the AI read meanwhile', async () => {
  const id = await job({ sf: null });
  await q(`UPDATE opportunities SET size_sf=2400, size_from='Plans' WHERE id=$1`, [id]);   // the AI read it while the form was open
  const r = await call('PUT', `/api/opportunities/${id}`, { dueTime: '15:00' }, est); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(await q('SELECT size_sf, size_from FROM opportunities WHERE id=$1', [id]), [{ size_sf: 2400, size_from: 'Plans' }]);
});
