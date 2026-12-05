// Finished 2026 jobs added from QuickBooks for revenue tracking (Admin, Company, 2026 Jobs From QuickBooks).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const { DATA } = await import('../server/jobs2026.js');
const qbi = await import('../server/qbImport.js');

let base, owner, asst, weekes;
const call = async (method, path, body, cookie) => { const r = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: r.status, body: b }; };
const login = async (email) => (await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) })).headers.get('set-cookie').split(';')[0];
const stage = (qbId, number, date, total, lines, customer = ['55', 'Weekes Construction']) => q(`INSERT INTO qb_invoices(qb_id,doc_number,txn_date,total,balance,customer_id,customer_name,lines) VALUES ($1,$2,$3,$4,0,$5,$6,$7)`,
  [qbId, number, date, total, customer[0], customer[1], JSON.stringify(lines.map(([description, amount]) => ({ description, itemName: 'Services', amount, retainage: false })))]);
const byTrade = async (pid) => Object.fromEntries((await q(`SELECT t.name, (pt.original_amount + COALESCE((SELECT SUM(amount) FROM change_orders c WHERE c.project_trade_id=pt.id AND c.status='Approved'),0))::float8 AS contract,
    COALESCE((SELECT SUM(amount) FROM client_invoices ci WHERE ci.project_trade_id=pt.id),0)::float8 AS billed FROM project_trades pt JOIN trades t ON t.id=pt.trade_id WHERE pt.project_id=$1`, [pid])).map((r) => [r.name, [r.contract, r.billed]]));
const paid = async (pid) => Number((await q('SELECT COALESCE(SUM(cp.amount),0)::float8 AS n FROM client_payments cp JOIN client_invoices ci ON ci.id=cp.client_invoice_id WHERE ci.project_id=$1', [pid]))[0].n);

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, r] of [['owner@x.net', 'Super Admin'], ['asst@x.net', 'Exec Assistant']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4)', [e, e, r, h]);
  for (const [n, s] of [['Demolition', 1], ['Carpentry', 2], ['Paint', 3], ['Framing & Drywall', 4]]) await q('INSERT INTO trades(name,sort) VALUES ($1,$2)', [n, s]);
  [{ id: weekes }] = await q(`INSERT INTO gcs(name) VALUES ('Weekes Construction, Inc.') RETURNING id`);
  // Old Navy's QuickBooks invoices, all but the last one (1422) synced; the first one paid
  for (const [id, n, d, amt] of [['1', '1396', '2026-01-15', 15000], ['2', '1402', '2026-01-26', 20000], ['3', '1414', '2026-01-29', 20000], ['4', '1415', '2026-02-04', 15000], ['5', '1416', '2026-02-16', 31010], ['6', '1417', '2026-02-28', 13000]]) await stage(id, n, d, amt, [['Old Navy 6188 Waterford Lakes', amt]]);
  await q(`INSERT INTO qb_payments(qb_id,invoice_qb_id,paid_date,amount) VALUES ('p1','1',  '2026-02-10', 15000)`);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
  owner = await login('owner@x.net'); asst = await login('asst@x.net');
});
after(async () => { server.close(); await pool.end(); });

test('the job list: only 2026 jobs, every trade billed to exactly its contract, and only the owner sees it', () => {
  assert.equal(DATA.jobs.length, 17);
  assert.ok(!DATA.jobs.some((j) => /brandon 6999|dadeland|barnes/i.test(j.name)));
  for (const j of DATA.jobs) assert.ok(j.start >= '2026-01-01', j.key);
  assert.equal(Math.round(DATA.jobs.reduce((n, j) => n + j.contract, 0) * 100), 109475314);
});
test('the owner adds Old Navy: inactive project, trades and change orders, the QuickBooks invoices with their payments; a missing invoice is reported', async () => {
  assert.equal((await call('GET', '/api/admin/jobs-2026', null, asst)).status, 403);
  assert.equal((await call('POST', '/api/admin/jobs-2026/old-navy-6188/add', {}, asst)).status, 403);
  const before = (await call('GET', '/api/admin/jobs-2026', null, owner)).body.jobs.find((j) => j.key === 'old-navy-6188');
  assert.equal(before.projectId, null); assert.deepEqual(before.qbNotSynced, ['1422']);
  const r = await call('POST', '/api/admin/jobs-2026/old-navy-6188/add', {}, owner); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.created, true); assert.equal(r.body.imported, 6); assert.equal(r.body.notes.length, 1); assert.match(r.body.notes[0], /1422 is not in the QuickBooks list yet/);
  const pid = r.body.projectId, [p] = await q('SELECT active, retainage_pct::float8 AS ret, gc_id, start_date::text AS start FROM projects WHERE id=$1', [pid]);
  assert.deepEqual([p.active, p.ret, p.gc_id, p.start], [false, 0, weekes, '2026-01-15']);   // the GC already on the list is used
  const t = await byTrade(pid);
  assert.deepEqual(t, { Demolition: [10000, 10000], Carpentry: [25000, 25000], Paint: [34000, 34000], Supervision: [25500, 24000], 'General Contract': [21010, 21010] });   // "Paint" is the Painting trade already on the list
  assert.equal(await paid(pid), 15000);
  assert.equal((await q('SELECT count(*)::int n FROM qb_customer_map'))[0].n, 0);   // the GC's QuickBooks customer is not tied to this one job
  assert.equal((await q('SELECT status FROM project_ntos WHERE project_id=$1', [pid]))[0].status, 'Not Required');
  // 1422 syncs later: Add Missing brings in only that one
  await stage('7', '1422', '2026-04-01', 1500, [['Fire electrical inspection', 500], ['Fire final inspection', 500], ['Final building', 500]]);
  const again = (await call('POST', '/api/admin/jobs-2026/old-navy-6188/add', {}, owner)).body;
  assert.deepEqual([again.created, again.imported, again.notes, again.projectId], [false, 1, [], pid]);
  assert.deepEqual((await byTrade(pid)).Supervision, [25500, 25500]);
  const row = (await call('GET', '/api/admin/jobs-2026', null, owner)).body.jobs.find((j) => j.key === 'old-navy-6188');
  assert.deepEqual([row.projectId, row.qbIn, row.qbCount], [pid, 7, 7]);
  assert.equal((await call('GET', `/api/projects/${pid}`, null, owner)).body.project.state, 'Inactive');   // still owed money
});
test('an Amazon job billed mostly outside QuickBooks: pay-app invoices and payments from the aging sheet', async () => {
  const r = (await call('POST', '/api/admin/jobs-2026/amazon-zmi2/add', {}, owner)).body;
  assert.equal(r.created, true); assert.equal(r.imported, 0); assert.match(r.notes[0], /1453/);
  assert.deepEqual(await byTrade(r.projectId), { 'General Contract': [72597, 23644.2] });
  assert.equal(await paid(r.projectId), 23644.2);   // Westwood paid it out: every invoice on it is paid
  assert.equal((await call('GET', `/api/projects/${r.projectId}`, null, owner)).body.project.state, 'Closed Out');
  assert.ok((await call('GET', '/api/admin/jobs-2026', null, owner)).body.jobs.find((j) => j.key === 'amazon-zmi2').paidInFull);
  // the QuickBooks deposit (1453) syncs later: Add Missing brings it in and it is paid out too
  await stage('20', '1453', '2026-04-27', 48952.8, [['Deposit ZMI2 2750 SW 26 Ave.', 48952.8]], ['66', 'Westwood Contractors Inc']);
  const again = (await call('POST', '/api/admin/jobs-2026/amazon-zmi2/add', {}, owner)).body;
  assert.deepEqual([again.created, again.imported, again.notes], [false, 1, []]);
  assert.deepEqual(await byTrade(r.projectId), { 'General Contract': [72597, 72597] });
  assert.equal(await paid(r.projectId), 72597);
  const dates = (await q(`SELECT DISTINCT cp.paid_date::text d FROM client_payments cp JOIN client_invoices ci ON ci.id=cp.client_invoice_id WHERE ci.project_id=$1 AND cp.paid_date >= '2026-10-19'`, [r.projectId])).map((x) => x.d);
  assert.deepEqual(dates, ['2026-10-19']);
  // Westwood's real payment is recorded in QuickBooks later: it takes the payout's place on 1453 (no overpaying), the rest stays paid out
  await q(`INSERT INTO qb_payments(qb_id,invoice_qb_id,paid_date,amount) VALUES ('p20','20','2026-11-02',30000)`);
  assert.equal(await qbi.importPayments((await q(`SELECT id FROM qb_invoices WHERE doc_number='1453'`))[0].id), 1);
  assert.equal(await paid(r.projectId), 72597);
  const on1453 = await q(`SELECT cp.amount::float8 AS amount, cp.qb_payment_id LIKE 'payout:%' AS payout FROM client_payments cp JOIN client_invoices ci ON ci.id=cp.client_invoice_id WHERE ci.qb_invoice_id='20' ORDER BY cp.amount DESC`);
  assert.deepEqual(on1453, [{ amount: 30000, payout: false }, { amount: 18952.8, payout: true }]);
  // an invoice that ends up open some other way shows Pay Out, which records it as paid
  await q(`DELETE FROM client_payments WHERE qb_payment_id='p20'`);
  const listed = (await call('GET', '/api/admin/jobs-2026', null, owner)).body.jobs.find((j) => j.key === 'amazon-zmi2');
  assert.equal(listed.owed, 30000);
  await call('POST', '/api/admin/jobs-2026/amazon-zmi2/add', {}, owner);
  assert.equal(await paid(r.projectId), 72597);
  assert.equal((await call('GET', '/api/admin/jobs-2026', null, owner)).body.jobs.find((j) => j.key === 'amazon-zmi2').owed, 0);
  assert.equal((await q(`SELECT count(*)::int n FROM gcs WHERE name='Westwood Contractors'`))[0].n, 1);
});
test('two clicks make one project; a QuickBooks invoice already on another project is left there', async () => {
  await stage('8', '1430', '2026-06-08', 10000, [['ATH 7640 International Plaza', 10000]]);
  const [{ id: other }] = await q(`INSERT INTO projects(name,gc_id,client,address) VALUES ('Athleta Tampa',$1,'Athleta','Tampa') RETURNING id`, [weekes]);
  await stage('9', '1433', '2026-06-26', 13700, [['ATH 7640 International Plaza', 13700]]);
  await q(`UPDATE qb_invoices SET status='Imported', project_id=$1 WHERE doc_number='1433'`, [other]);
  const listed = (await call('GET', '/api/admin/jobs-2026', null, owner)).body.jobs.find((j) => j.key === 'athleta-7640');
  assert.equal(listed.existing.name, 'Athleta Tampa');   // flagged as maybe already on the platform
  const [a, b] = await Promise.all([1, 2].map(() => call('POST', '/api/admin/jobs-2026/athleta-7640/add', {}, owner)));
  assert.equal(a.body.projectId, b.body.projectId); assert.equal([a.body.created, b.body.created].filter(Boolean).length, 1);
  assert.equal((await q(`SELECT count(*)::int n FROM projects WHERE name='Athleta #7640 International Plaza'`))[0].n, 1);
  assert.ok([...a.body.notes, ...b.body.notes].some((n) => /1433 was already imported to Athleta Tampa/.test(n)));
  assert.equal((await byTrade(a.body.projectId)).Paint[1], 6000);   // 1430: 12,000 of 20,000 of the base work
});
