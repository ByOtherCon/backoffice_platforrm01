// Past vendor bills (Admin, Company, Past Vendor Bills) and the vendor balances in Compliance.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const { DATA } = await import('../server/vendors2026.js');

let base, owner, asst, zpt1, homegoods, ocala;
const call = async (method, path, body, cookie) => { const r = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: r.status, body: b }; };
const login = async (email) => (await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) })).headers.get('set-cookie').split(';')[0];
const r2 = (n) => Math.round(n * 100) / 100;
const openOf = (i) => r2(i.total - i.payments.reduce((n, p) => n + p.amount, 0));
const vendor = (k) => DATA.vendors.find((v) => v.key === k);

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, r] of [['owner@x.net', 'Super Admin'], ['asst@x.net', 'Exec Assistant']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4)', [e, e, r, h]);
  for (const [n, s] of [['Demolition', 1], ['Carpentry', 2], ['Paint', 3], ['Framing & Drywall', 4]]) await q('INSERT INTO trades(name,sort) VALUES ($1,$2)', [n, s]);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
  owner = await login('owner@x.net'); asst = await login('asst@x.net');
  // ZPT1 and HomeGoods are on the platform (from 2026 Jobs); Ocala and the barn are not
  for (const k of ['amazon-zpt1', 'homegoods-orlando']) assert.equal((await call('POST', `/api/admin/jobs-2026/${k}/add`, {}, owner)).status, 200);
  const map = (await q(`SELECT value FROM app_settings WHERE key='jobs2026_added'`))[0].value; zpt1 = map['amazon-zpt1']; homegoods = map['homegoods-orlando'];
  // a project whose name only contains 'barn' inside another word is not the Barn Conversion
  const [{ id: g }] = await q(`INSERT INTO gcs(name) VALUES ('Retail GC') RETURNING id`);
  await q(`INSERT INTO projects(name,gc_id,client,address) VALUES ('Barnes Bookstore Remodel',$1,'C','A')`, [g]);
  // the Sunbelt ZPT1 rentals were already entered on ZPT1, under the vendor's longer name
  const [{ id: sun }] = await q(`INSERT INTO suppliers(name,provider_type) VALUES ('Sunbelt Rentals Inc','Equipment') RETURNING id`);
  for (const i of vendor('sunbelt').invoices.filter((x) => x.skip)) {
    const [{ id }] = await q('INSERT INTO supplier_invoices(supplier_id,reference,invoice_date,total) VALUES ($1,$2,$3,$4) RETURNING id', [sun, i.ref, i.date, i.total]);
    await q('INSERT INTO supplier_allocations(supplier_invoice_id,project_id,amount) VALUES ($1,$2,$3)', [id, zpt1, i.total]);
  }
});
after(async () => { server.close(); await pool.end(); });

test('the data: each vendor adds up to its statement, nothing negative, and ZPT1 Sunbelt rentals are left out', () => {
  assert.deepEqual(DATA.vendors.map((v) => v.key), ['sunbelt', 'home-depot', 'lw-supply', 'fbm']);
  for (const v of DATA.vendors) {
    for (const i of v.invoices) { assert.ok(i.total > 0, i.ref); assert.ok(openOf(i) >= 0, i.ref); assert.ok(i.payments.every((p) => p.amount > 0 && p.date >= i.date.slice(0, 4)), i.ref); }
    assert.equal(r2(v.invoices.reduce((n, i) => n + openOf(i), 0)), v.owed, v.key);
    assert.equal(new Set(v.invoices.map((i) => i.ref)).size, v.invoices.length, v.key);
  }
  const sun = vendor('sunbelt');
  assert.equal(sun.owed, 10179.77);
  assert.deepEqual(sun.invoices.filter((i) => i.skip).map((i) => i.ref), ['191101773-0001', '191555349-0001', '191441253-0001']);
  assert.ok(sun.invoices.filter((i) => i.skip).every((i) => i.job === 'amazon-zpt1'));
  assert.equal(vendor('home-depot').owed, 10486.8);   // 10,451.05 on the 11/05 statement, plus charges since, less the 11/15 return and the 12/01 AutoPay
  assert.ok(vendor('home-depot').invoices.every((i) => i.payments.every((p) => p.date === '2026-11-05' || (p.date === '2026-12-01'))));   // the return is not a payment
  assert.equal(r2(vendor('home-depot').invoices.flatMap((i) => i.payments).filter((p) => p.date === '2026-12-01').reduce((n, p) => n + p.amount, 0)), 871);
  assert.ok(!vendor('home-depot').invoices.some((i) => i.ref === '8905070'));   // in the statement period but not on it: not this account
  const fbm = vendor('fbm');   // the QuickBooks payments that get set aside cover exactly the FBM bills
  assert.equal(r2(fbm.qbPayments.reduce((n, p) => n + p.amount, 0)), r2(fbm.invoices.reduce((n, i) => n + i.total, 0)));
  const lw = vendor('lw-supply'); assert.equal(r2(lw.qbPayments.reduce((n, p) => n + p.amount, 0)), r2(lw.invoices.reduce((n, i) => n + i.total, 0)));
  assert.equal(vendor('home-depot').creditLimit, 7800);
  assert.ok(vendor('home-depot').invoices.some((i) => i.job === 'personal' && i.overhead === 'Personal'));
  assert.equal(vendor('lw-supply').owed, 0); assert.equal(vendor('fbm').owed, 0);
});

test('only the owner adds past bills', async () => {
  assert.equal((await call('GET', '/api/admin/vendor-bills-2026', null, asst)).status, 403);
  assert.equal((await call('POST', '/api/admin/vendor-bills-2026/sunbelt/add', {}, asst)).status, 403);
  assert.equal((await call('POST', '/api/admin/vendor-bills-2026/nope/add', {}, owner)).status, 404);
  const l = (await call('GET', '/api/admin/vendor-bills-2026', null, owner)).body, s = l.vendors.find((v) => v.key === 'sunbelt');
  assert.equal(s.supplier.name, 'Sunbelt Rentals Inc'); assert.equal(s.count, 10); assert.equal(s.toAdd, 10); assert.equal(s.owedNow, 5254.57);
  assert.deepEqual(s.jobsMissing.sort(), ['Barn Conversion, 3130 Marion County Rd', 'Burlington #856 Ocala']);
  assert.equal(l.vendors.find((v) => v.key === 'home-depot').supplier, null);
});

test('Sunbelt: bills go on the job by address, General when the job is not on the platform, and nothing twice', async () => {
  const r = (await call('POST', '/api/admin/vendor-bills-2026/sunbelt/add', {}, owner)).body;
  assert.equal(r.vendor, 'Sunbelt Rentals Inc'); assert.equal(r.added, 10); assert.equal(r.addedTotal, 4925.2);
  assert.equal((await q(`SELECT count(*)::int AS n FROM suppliers WHERE name ILIKE '%sunbelt%'`))[0].n, 1);
  const again = (await call('POST', '/api/admin/vendor-bills-2026/sunbelt/add', {}, owner)).body;
  assert.equal(again.added, 0); assert.equal(again.alreadyThere.length, 10);
  const vb = (await call('GET', '/api/compliance/vendor-balances', null, asst)).body, s = vb.vendors.find((v) => v.name === 'Sunbelt Rentals Inc');
  assert.equal(s.owed, 10179.77); assert.equal(s.openCount, 13); assert.equal(s.creditLimit, null); assert.equal(s.balance, 10179.77);
  const by = Object.fromEntries(s.byProject.map((w) => [w.name, w.owed]));
  assert.equal(by['Amazon ZPT1 Tampa'], 5254.57); assert.equal(by['HomeGoods Orlando'], 1477.57); assert.equal(by.General, r2(103.01 + 695.03 + 2649.59));
  assert.equal(s.byProject.find((w) => w.name === 'HomeGoods Orlando').state, 'Inactive');
  const ocala = (await q(`SELECT si.description, sa.overhead_category, sa.item_kind FROM supplier_invoices si JOIN supplier_allocations sa ON sa.supplier_invoice_id=si.id WHERE si.reference='183336156-0005'`))[0];
  assert.match(ocala.description, /^For Burlington #856 Ocala \(no project picked yet\)\./); assert.equal(ocala.overhead_category, 'Other'); assert.equal(ocala.item_kind, 'Equipment');
});

test('a job with no matching project: pick its project, and Move To Jobs puts the bills already on General onto it', async () => {
  const [{ id: g }] = await q(`SELECT id FROM gcs WHERE name='Retail GC'`);
  [{ id: ocala }] = await q(`INSERT INTO projects(name,gc_id,client,address,active) VALUES ('BUR 856 Store Refresh',$1,'Burlington','2403 SW 27th Ave',false) RETURNING id`, [g]);
  let l = (await call('GET', '/api/admin/vendor-bills-2026', null, owner)).body, job = l.jobs.find((j) => j.key === 'burlington-856-ocala');
  assert.equal(job.projectId, null); assert.equal(job.how, 'No project matches');
  // two projects with the job's words: neither is guessed, and both are named so the right one can be picked
  const [{ id: o2 }] = await q(`INSERT INTO projects(name,gc_id,client,address) VALUES ('Burlington Ocala Punch List',$1,'C','A') RETURNING id`, [g]);
  const [{ id: o3 }] = await q(`INSERT INTO projects(name,gc_id,client,address) VALUES ('Burlington Ocala Phase 2',$1,'C','A') RETURNING id`, [g]);
  const two = (await call('GET', '/api/admin/vendor-bills-2026', null, owner)).body.jobs.find((j) => j.key === 'burlington-856-ocala');
  assert.equal(two.projectId, null); assert.equal(two.how, 'More than one project matches'); assert.deepEqual(two.matches.sort(), ['Burlington Ocala Phase 2', 'Burlington Ocala Punch List']);
  await q('DELETE FROM projects_all WHERE id = ANY($1::uuid[])', [[o2, o3]]);
  assert.ok(job.vendors.some((x) => x.name === 'Foundation Building Materials' && x.count === 9));
  assert.equal((await call('PUT', '/api/admin/vendor-bills-2026/jobs/burlington-856-ocala', { projectId: ocala }, asst)).status, 403);
  assert.equal((await call('PUT', '/api/admin/vendor-bills-2026/jobs/nope', { projectId: ocala }, owner)).status, 404);
  assert.equal((await call('PUT', '/api/admin/vendor-bills-2026/jobs/burlington-856-ocala', { projectId: ocala }, owner)).status, 200);
  l = (await call('GET', '/api/admin/vendor-bills-2026', null, owner)).body; job = l.jobs.find((j) => j.key === 'burlington-856-ocala');
  assert.equal(job.projectId, ocala); assert.equal(job.how, 'Picked');
  const sun = l.vendors.find((v) => v.key === 'sunbelt'); assert.equal(sun.toMove, 1); assert.equal(sun.toMoveTotal, 695.03);
  const m = (await call('POST', '/api/admin/vendor-bills-2026/sunbelt/place', {}, owner)).body;
  assert.equal(m.moved, 1); assert.equal(m.movedTotal, 695.03);
  const [b] = await q(`SELECT si.description, sa.project_id, sa.overhead_category FROM supplier_invoices si JOIN supplier_allocations sa ON sa.supplier_invoice_id=si.id WHERE si.reference='183336156-0005'`);
  assert.equal(b.project_id, ocala); assert.equal(b.overhead_category, null); assert.equal(b.description, 'Rental at 2403 SW 27th Ave, Ocala.');
  assert.equal((await call('POST', '/api/admin/vendor-bills-2026/sunbelt/place', {}, owner)).body.moved, 0);
  const s = (await call('GET', '/api/compliance/vendor-balances', null, owner)).body.vendors.find((v) => v.name === 'Sunbelt Rentals Inc');
  assert.deepEqual(s.byProject.find((w) => w.projectId === ocala), { projectId: ocala, name: 'BUR 856 Store Refresh', state: 'Inactive', billed: 695.03, paid: 0, owed: 695.03, count: 1 });
  assert.equal(s.byProject.find((w) => w.name === 'General').owed, r2(103.01 + 2649.59));
  // picking General keeps a job's bills off any project; clearing the pick goes back to matching
  await call('PUT', '/api/admin/vendor-bills-2026/jobs/barn-conversion-weirsdale', { projectId: 'general' }, owner);
  assert.equal((await call('GET', '/api/admin/vendor-bills-2026', null, owner)).body.jobs.find((j) => j.key === 'barn-conversion-weirsdale').how, 'General (picked)');
  await call('PUT', '/api/admin/vendor-bills-2026/jobs/barn-conversion-weirsdale', { projectId: null }, owner);
  assert.equal((await call('GET', '/api/admin/vendor-bills-2026', null, owner)).body.jobs.find((j) => j.key === 'barn-conversion-weirsdale').how, 'No project matches');
});

test('Home Depot: added to Admin with its limit, personal purchases kept apart, and a receipt already entered is not added again', async () => {
  const hd = vendor('home-depot'), dup = hd.invoices.find((i) => openOf(i) === 0 && i.job !== 'personal');
  const [{ id: sid }] = await q(`INSERT INTO suppliers(name,provider_type) VALUES ('Home Depot','Materials') RETURNING id`);
  // a receipt saved as a one-time purchase under the exact name: that vendor is used (no clash with its name) and its bills are checked
  const [{ id: once }] = await q(`INSERT INTO suppliers(name,provider_type,one_time) VALUES ('The Home Depot','Materials',true) RETURNING id`);
  const dup2 = hd.invoices.filter((i) => openOf(i) === 0 && i.job !== 'personal')[1];
  const [{ id: rid }] = await q(`INSERT INTO supplier_invoices(supplier_id,reference,invoice_date,total,source) VALUES ($1,$2,$3,$4,'AI') RETURNING id`, [once, dup2.ref, dup2.date, dup2.total]);
  await q(`INSERT INTO supplier_allocations(supplier_invoice_id,overhead_category,amount) VALUES ($1,'Other',$2)`, [rid, dup2.total]);
  await q(`INSERT INTO supplier_payments(supplier_invoice_id,paid_date,amount) VALUES ($1,$2,$3)`, [rid, dup2.date, dup2.total]);
  const day2 = new Date(Date.parse(dup.date) + 2 * 864e5).toISOString().slice(0, 10);
  const [{ id }] = await q(`INSERT INTO supplier_invoices(supplier_id,reference,invoice_date,total,source) VALUES ($1,'RECEIPT-1',$2,$3,'AI') RETURNING id`, [sid, day2, dup.total]);
  await q(`INSERT INTO supplier_allocations(supplier_invoice_id,overhead_category,amount) VALUES ($1,'Other',$2)`, [id, dup.total]);
  await q(`INSERT INTO supplier_payments(supplier_invoice_id,paid_date,amount) VALUES ($1,$2,$3)`, [id, day2, dup.total]);
  const r = (await call('POST', '/api/admin/vendor-bills-2026/home-depot/add', {}, owner)).body;
  assert.equal(r.vendor, 'The Home Depot'); assert.equal(r.added, hd.invoices.length - 2); assert.deepEqual(r.alreadyThere.sort(), [dup.ref, dup2.ref].sort());
  const [sv] = await q('SELECT credit_limit, one_time FROM suppliers WHERE id=$1', [once]); assert.equal(Number(sv.credit_limit), 7800); assert.equal(sv.one_time, false);
  // the bills went to The Home Depot; the receipt already under Home Depot stays there
  const bal = (await call('GET', '/api/compliance/vendor-balances', null, owner)).body.vendors, v = bal.find((x) => x.name === 'The Home Depot');
  assert.equal(bal.find((x) => x.name === 'Home Depot').owed, 0);
  assert.equal(v.owed, hd.owed); assert.equal(v.creditLimit, 7800); assert.ok(v.overLimit); assert.equal(v.balance, hd.owed); assert.equal(v.credit, 0);
  const personal = r2(hd.invoices.filter((i) => i.job === 'personal').reduce((n, i) => n + openOf(i), 0));
  assert.equal(v.byProject.find((w) => w.name === 'Personal').owed, personal);
  assert.ok(v.byProject.some((w) => w.projectId === zpt1) && v.byProject.some((w) => w.projectId === homegoods));
  assert.equal(r2(v.byProject.reduce((n, w) => n + w.owed, 0)), hd.owed);
  // personal purchases are not company overhead
  const oh = (await call('GET', '/api/overhead', null, owner)).body;
  assert.ok(Array.isArray(oh.actualSpendThisYear) && !oh.actualSpendThisYear.some((x) => x.category === 'Personal'));
});

test('L&W and FBM: paid in full, shown with what was paid this year and nothing owed', async () => {
  await q(`INSERT INTO suppliers(name,provider_type,credit_limit) VALUES ('L&W Supply','Materials',25000)`);
  // the FBM payments are on QuickBooks Costs: one waiting, one already put in Job Costing, one that paid a 2025 bill, one to another vendor
  const cost = (id, vendor, date, total, status) => q(`INSERT INTO qb_costs(qb_type,qb_id,kind,txn_date,total,vendor_key,vendor_name,status) VALUES ('Purchase',$1,'Expense',$2,$3,$4,$4,$5)`, [id, date, total, vendor, status]);
  await cost('c1', 'Foundation Building Materials', '2026-10-05', 10675.18, 'New');
  await cost('c2', 'FBM', '2026-09-04', 7527.05, 'Imported');
  await cost('c3', 'Foundation Building Materials', '2026-01-07', 7240.38, 'New');
  await cost('c4', 'Sunbelt Rentals', '2026-10-04', 10675.18, 'New');
  const fl = (await call('GET', '/api/admin/vendor-bills-2026', null, owner)).body.vendors.find((v) => v.key === 'fbm');
  assert.deepEqual(fl.qbPayments, { inJobCosting: [7527.05], toSetAside: [10675.18], setAside: [] });
  const fr = (await call('POST', '/api/admin/vendor-bills-2026/fbm/add', {}, owner)).body;
  assert.equal(fr.added, vendor('fbm').invoices.length); assert.equal(fr.qbPaymentsSetAside, 1); assert.deepEqual(fr.qbPaymentsInJobCosting, [7527.05]);
  assert.deepEqual(Object.fromEntries((await q(`SELECT qb_id, status FROM qb_costs`)).map((r) => [r.qb_id, r.status])), { c1: 'Ignored', c2: 'Imported', c3: 'New', c4: 'New' });
  assert.match((await q(`SELECT message FROM qb_costs WHERE qb_id='c1'`))[0].message, /already in Job Costing/);
  assert.equal((await call('POST', '/api/admin/vendor-bills-2026/lw-supply/add', {}, owner)).body.added, vendor('lw-supply').invoices.length);
  assert.equal((await call('POST', '/api/admin/vendor-bills-2026/fbm/add', {}, owner)).body.added, 0);
  const vb = (await call('GET', '/api/compliance/vendor-balances', null, owner)).body;
  const lw = vb.vendors.find((v) => v.name === 'L&W Supply'), fbm = vb.vendors.find((v) => v.name === 'Foundation Building Materials');
  assert.equal(lw.owed, 0); assert.equal(lw.creditLimit, 25000);   // a limit already set in Admin is kept
  assert.equal(lw.paidThisYear, r2(vendor('lw-supply').invoices.reduce((n, i) => n + i.total, 0)));
  assert.equal(fbm.owed, 0); assert.equal(fbm.balance, 0); assert.equal(fbm.creditLimit, null);
  // paid vendors still show what each project was billed and paid: FBM's Burlington orders on the Ocala project, BENNY orders on General
  const fd = vendor('fbm'), onOcala = r2(fd.invoices.filter((i) => i.job === 'burlington-856-ocala').reduce((n, i) => n + i.total, 0));
  assert.deepEqual(fbm.byProject.map((w) => [w.name, w.billed, w.paid, w.owed]), [['BUR 856 Store Refresh', onOcala, onOcala, 0], ['General', r2(41204.42 - onOcala), r2(41204.42 - onOcala), 0]]);
  const lwb = Object.fromEntries(lw.byProject.map((w) => [w.name, w.billed]));
  assert.equal(lwb['HomeGoods Orlando'], 40442.59); assert.equal(lwb.General, 2004.32 + 12130.01);   // Winter Garden is not on the platform here
  assert.equal(vb.totalOwed, r2(10179.77 + vendor('home-depot').owed));
  assert.deepEqual(vb.vendors.slice(0, 2).map((v) => v.name), ['The Home Depot', 'Sunbelt Rentals Inc']);
});
