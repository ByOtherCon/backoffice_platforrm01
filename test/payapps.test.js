// Pay applications: the schedule of values and its split rules, numbering, the money on every line to the cent, the refusals, Draft
// against Submitted, the invoice a submitted application makes (and that Money Owed To Us sees it), reopening, how a QuickBooks
// invoice is tied to it without being counted twice, and the PDF. Then the rules a review asked for: deductions, a schedule that drifted
// from the contract, a QuickBooks invoice that came in before the application, hand payments against QuickBooks payments, a changed
// retainage percent, and the number of an application's invoice. Names, jobs and numbers here are made up.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const pa = await import('../server/payApps.js');
const qbi = await import('../server/qbImport.js');

let base, owner, office, pm, pmOther, est, pid, pid2, ptDry, ptPaint, tDry, tPaint, gc;
async function call(method, p, body, cookie) {
  const res = await fetch(base + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}
const file = async (p, cookie) => { const res = await fetch(base + p, { headers: { cookie } }); return { status: res.status, type: res.headers.get('content-type'), bytes: Buffer.from(await res.arrayBuffer()) }; };
const login = async (email) => (await call('POST', '/api/login', { email, password: 'correct horse battery' })).cookie;
const pdfText = (bytes) => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bo-payapp-')), 'x.pdf'); fs.writeFileSync(f, bytes); try { return execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }); } catch { return null; } };
const c = (n) => Math.round(n * 100);
const ok = async (r) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const refused = (r, status, re) => { assert.equal(r.status, status, JSON.stringify(r.body)); if (re) assert.match(r.body.error, re); };
// a project of its own for one test: { id, dry, paint } with the trade ids on it
const job = async (name, trades, retainagePct = 10) => {
  const id = (await ok(await call('POST', '/api/projects', { name, gcId: gc, client: 'C', address: '9 Test Way', retainagePct, trades }, office))).id;
  const pts = await q('SELECT pt.id, t.name FROM project_trades pt JOIN trades t ON t.id=pt.trade_id WHERE pt.project_id=$1', [id]);
  return { id, dry: pts.find((x) => x.name === 'Drywall')?.id, paint: pts.find((x) => x.name === 'Painting')?.id };
};
const qbInvoice = async (projectId, qbId, number, total) => (await q(`INSERT INTO qb_invoices(qb_id,doc_number,txn_date,total,balance,customer_id,customer_name,lines,status,project_id) VALUES ($1,$2,'2026-12-01',$3,$3,$4,'Sample Builders',$5,'New',$6) RETURNING id`, [qbId, number, total, 'cust-' + qbId, JSON.stringify([{ description: 'Progress billing', itemName: '', amount: total }]), projectId]))[0].id;
const apps = (id = pid) => `/api/projects/${id}/pay-apps`;
const invoices = (id = pid) => q('SELECT ci.number, ci.amount, ci.retainage_held, ci.net_basis, ci.project_trade_id, ci.qb_invoice_id, ci.pay_application_id, ci.id FROM client_invoices ci WHERE ci.project_id=$1 ORDER BY ci.number, ci.amount DESC', [id]);
// every figure of the summary is the sum of the lines, to the cent
function addsUp(a) {
  const s = (k) => a.lines.reduce((n, l) => n + c(l[k]), 0), f = a.figures;
  assert.equal(c(f.contractToDate), s('scheduledValue')); assert.equal(c(f.completedAndStored), s('total')); assert.equal(c(f.retainage), s('retainage'));
  assert.equal(c(f.originalContract) + c(f.changeOrders), c(f.contractToDate)); assert.equal(c(f.earnedLessRetainage), c(f.completedAndStored) - c(f.retainage));
  assert.equal(c(f.currentPaymentDue), c(f.earnedLessRetainage) - c(f.previousCertificates)); assert.equal(c(f.currentPaymentDue), s('billedThisPeriod') - s('retainageThisPeriod'));
  assert.equal(c(f.balanceToFinish), c(f.contractToDate) - c(f.earnedLessRetainage));
  for (const l of a.lines) { assert.equal(c(l.total), c(l.previous) + c(l.thisPeriod) + c(l.stored), `item ${l.item} G = D + E + F`); assert.equal(c(l.balance), c(l.scheduledValue) - c(l.total)); }
}

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, r] of [['owner@x.net', 'Super Admin'], ['office@x.net', 'Exec Assistant'], ['pm@x.net', 'Project Manager'], ['pmother@x.net', 'Project Manager'], ['est@x.net', 'Estimator']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$1,$2,$3)', [e, r, h]);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
  owner = await login('owner@x.net'); office = await login('office@x.net'); pm = await login('pm@x.net'); pmOther = await login('pmother@x.net'); est = await login('est@x.net');
  tDry = (await call('POST', '/api/admin/trades', { name: 'Drywall' }, office)).body.id; tPaint = (await call('POST', '/api/admin/trades', { name: 'Painting' }, office)).body.id;
  gc = (await call('POST', '/api/admin/gcs', { name: 'Sample Builders' }, office)).body.id;
  pid = (await call('POST', '/api/projects', { name: 'Harbor Suites Fit-Out', gcId: gc, client: 'C', address: '1 Test Way', retainagePct: 10, trades: [{ tradeId: tDry, amount: 60000 }, { tradeId: tPaint, amount: 24999.99 }] }, office)).body.id;
  pid2 = (await call('POST', '/api/projects', { name: 'Old Mill Tenant Work', gcId: gc, client: 'C', address: '2 Test Way', trades: [{ tradeId: tDry, amount: 10000 }] }, office)).body.id;
  const pts = await q('SELECT pt.id, t.name FROM project_trades pt JOIN trades t ON t.id=pt.trade_id WHERE pt.project_id=$1', [pid]); ptDry = pts.find((x) => x.name === 'Drywall').id; ptPaint = pts.find((x) => x.name === 'Painting').id;
  const [u] = await q(`SELECT id FROM app_users WHERE email='pm@x.net'`); await q('INSERT INTO project_members(project_id,user_id) VALUES ($1,$2)', [pid, u.id]);
});
after(async () => { server.close(); await pool.end(); });

test('who may use pay applications: the people who add invoices in Progress Billing; a project manager on the project only reads', async () => {
  refused(await call('GET', apps()), 401); refused(await call('GET', apps(), null, est), 403); refused(await call('GET', apps(), null, pmOther), 403);
  assert.equal((await call('GET', apps(), null, pm)).status, 200);
  for (const [m, p2, b] of [['POST', apps(), { periodTo: '2026-11-30' }], ['PUT', apps() + '/schedule', { lines: [] }]]) { refused(await call(m, p2, b, pm), 403); refused(await call(m, p2, b, est), 403); refused(await call(m, p2, b), 401); }
  refused(await call('PUT', '/api/settings/company', { name: 'Example Interiors LLC' }, office), 403);
  assert.equal((await ok(await call('PUT', '/api/settings/company', { name: 'Example Interiors LLC' }, owner))).name, 'Example Interiors LLC');
  assert.equal((await ok(await call('GET', '/api/settings/company', null, office))).name, 'Example Interiors LLC');
});

test('schedule of values: one line per trade and per approved change order; splits must add up; the total equals the contract', async () => {
  await ok(await call('POST', `/api/projects/${pid}/change-orders`, { number: 'CO-1', description: 'Added soffit', projectTradeId: ptDry, status: 'Approved', approvedDate: '2026-11-05', amount: 3333.33 }, office));
  await ok(await call('POST', `/api/projects/${pid}/change-orders`, { number: 'CO-2', description: 'Accent wall', projectTradeId: ptPaint, status: 'Pending', amount: 1000 }, office));
  const s = (await ok(await call('GET', apps(), null, office))).schedule;
  assert.deepEqual(s.lines.map((l) => [l.item, l.kind, l.description, l.scheduledValue]), [[1, 'Trade', 'Drywall', 60000], [2, 'Trade', 'Painting', 24999.99], [3, 'Change Order', 'Change Order CO-1: Added soffit', 3333.33]]);   // the pending change order has no line
  assert.equal(s.total, 88333.32); assert.equal(s.contract, 88333.32); assert.equal(s.addsUp, true); assert.equal(s.locked, false);
  const [dry, paint, co] = s.lines, line = (l, over = {}) => ({ id: l.id, source: l.source, description: l.description, scheduledValue: l.scheduledValue, ...over });
  // a split that does not add up to its trade is refused, with the difference in plain words
  refused(await call('PUT', apps() + '/schedule', { lines: [line(dry, { description: 'Framing', scheduledValue: 25000.5 }), { source: dry.source, description: 'Board And Finish', scheduledValue: 34000 }, line(paint), line(co)] }, office), 400, /lines of Drywall add up to \$59,000\.50, but its amount is \$60,000\.00\. \$999\.50 is still to place/);
  refused(await call('PUT', apps() + '/schedule', { lines: [line(dry), line(paint, { scheduledValue: 25000 }), line(co)] }, office), 400, /Painting add up to \$25,000\.00.*\$0\.01 too much/);
  refused(await call('PUT', apps() + '/schedule', { lines: [line(dry), line(paint)] }, office), 400, /change order CO-1 add up to \$0\.00/);   // a line cannot be dropped
  refused(await call('PUT', apps() + '/schedule', { lines: [line(dry, { description: '' }), line(paint), line(co)] }, office), 400, /Description Of Work is required/);
  const saved = await ok(await call('PUT', apps() + '/schedule', { lines: [line(dry, { description: 'Framing', scheduledValue: 25000.5 }), { source: dry.source, description: 'Board And Finish', scheduledValue: 34999.5 }, line(paint, { description: 'Painting, two coats' }), line(co)] }, office));
  assert.deepEqual(saved.lines.map((l) => [l.item, l.description, l.scheduledValue]), [[1, 'Framing', 25000.5], [2, 'Board And Finish', 34999.5], [3, 'Painting, two coats', 24999.99], [4, 'Change Order CO-1: Added soffit', 3333.33]]);
  assert.equal(saved.total, 88333.32); assert.equal(saved.addsUp, true);
});

test('application 1: percent or dollars, stored materials, retainage per line, the nine figures to the cent; a draft changes nothing in billing', async () => {
  refused(await call('POST', apps(), { periodTo: 'soon' }, office), 400, /Period To must be a valid date/);
  const a = await ok(await call('POST', apps(), { periodTo: '2026-11-30' }, office)); assert.equal(a.number, 1); assert.equal(a.status, 'Draft'); assert.equal(a.retainagePct, 10);
  refused(await call('POST', apps(), { periodTo: '2026-12-31' }, office), 409, /Pay Application 1 is still a draft/);
  const [fr, bd, pt, co] = a.lines, u = `${apps()}/${a.id}`;
  // a line cannot go past its scheduled value, typed either way
  refused(await call('PUT', u, { lines: [{ lineId: pt.id, percent: 101 }] }, office), 400, /Item 3 \(Painting, two coats\): Percent Complete is a number from 0 to 100/);
  refused(await call('PUT', u, { lines: [{ lineId: pt.id, thisPeriod: 25000 }] }, office), 400, /Item 3 \(Painting, two coats\): \$25,000\.00 completed and stored is \$0\.01 more than its scheduled value of \$24,999\.99/);
  refused(await call('PUT', u, { lines: [{ lineId: bd.id, thisPeriod: 34999.5, stored: 0.01 }] }, office), 400, /more than its scheduled value/);
  refused(await call('PUT', u, { lines: [{ lineId: fr.id, thisPeriod: -1 }] }, office), 400, /cannot be below zero/);
  refused(await call('PUT', u, { lines: [{ lineId: fr.id, thisPeriod: 10.005 }] }, office), 400, /at most two decimals/);
  const s = await ok(await call('PUT', u, { lines: [{ lineId: fr.id, percent: 50 }, { lineId: bd.id, thisPeriod: 1000.1, stored: 2000.05 }, { lineId: pt.id, percent: 33.33 }] }, office));
  const L = (i) => s.lines[i];
  assert.deepEqual([L(0).thisPeriod, L(0).total, L(0).percent, L(0).retainage], [12500.25, 12500.25, 50, 1250.03]);           // half of 25,000.50; 10% of it rounds to the cent
  assert.deepEqual([L(1).thisPeriod, L(1).stored, L(1).total, L(1).retainage, L(1).balance], [1000.1, 2000.05, 3000.15, 300.02, 31999.35]);
  assert.deepEqual([L(2).thisPeriod, L(2).total, L(2).percent, L(2).retainage], [8332.5, 8332.5, 33.33, 833.25]);            // 33.33% of 24,999.99, worked out to the cent
  assert.deepEqual([L(3).thisPeriod, L(3).total, L(3).retainage], [0, 0, 0]);
  assert.deepEqual(s.figures, { originalContract: 84999.99, changeOrders: 3333.33, contractToDate: 88333.32, completedAndStored: 23832.9, retainage: 2383.3, earnedLessRetainage: 21449.6, previousCertificates: 0, currentPaymentDue: 21449.6, balanceToFinish: 66883.72, additions: 3333.33, deductions: 0,
    totals: { scheduled: 88333.32, previous: 0, thisPeriod: 21832.85, stored: 2000.05, total: 23832.9, balance: 64500.42, retainage: 2383.3, billing: 23832.9, retainageThisPeriod: 2383.3 } });
  addsUp(s);
  // Draft: nothing in Progress Billing, nothing owed, the project's totals as before
  assert.equal((await invoices()).length, 0); assert.equal((await ok(await call('GET', '/api/compliance/receivables', null, office))).totalOpen, 0);
  assert.equal((await ok(await call('GET', `/api/projects/${pid}`, null, office))).totals.billed, 0);
  // the schedule is locked from the first application on: rename yes, re-value or split no
  const sch = (await ok(await call('GET', apps(), null, office))).schedule; assert.equal(sch.locked, true);
  const same = sch.lines.map((l) => ({ id: l.id, source: l.source, description: l.description, scheduledValue: l.scheduledValue }));
  refused(await call('PUT', apps() + '/schedule', { lines: same.map((l, i) => (i === 0 ? { ...l, scheduledValue: 25000 } : i === 1 ? { ...l, scheduledValue: 35000 } : l)) }, office), 409, /schedule of values is locked/);
  refused(await call('PUT', apps() + '/schedule', { lines: same.slice(1) }, office), 409, /locked/);
  assert.equal((await ok(await call('PUT', apps() + '/schedule', { lines: same.map((l, i) => (i === 0 ? { ...l, description: 'Metal Framing' } : l)) }, office))).lines[0].description, 'Metal Framing');
});

test('Submitted: makes the invoice through Progress Billing (one row per trade, retainage logged), Money Owed To Us sees it, and it is locked', async () => {
  const o = await ok(await call('GET', apps(), null, office)), id = o.draftId, u = `${apps()}/${id}`;
  refused(await call('POST', `${u}/submit`, { invoiceNumber: '', invoiceDate: '2026-12-01' }, office), 400, /Invoice # is required/);
  refused(await call('POST', `${u}/submit`, { invoiceNumber: '1001', invoiceDate: '2026-12-01', dueDate: '2026-11-01' }, office), 400, /Due Date cannot be before/);
  refused(await call('POST', `${u}/submit`, { invoiceNumber: '1001', invoiceDate: '2026-12-01' }, pm), 403);
  const done = await ok(await call('POST', `${u}/submit`, { invoiceNumber: '1001', invoiceDate: '2026-12-01' }, office));
  assert.equal(done.status, 'Submitted'); assert.equal(done.invoiceRows, 2); assert.equal(done.figures.currentPaymentDue, 21449.6); addsUp(done);
  // the rows are ordinary Progress Billing rows: work billed with the retainage part noted, by trade
  const rows = await invoices();
  assert.deepEqual(rows.map((r) => [r.number, r.amount, r.retainage_held, r.net_basis, r.project_trade_id === ptDry ? 'Drywall' : 'Painting', !!r.pay_application_id]), [['1001', 15500.4, 1550.05, true, 'Drywall', true], ['1001', 8332.5, 833.25, true, 'Painting', true]]);
  assert.equal(rows.reduce((n, r) => n + c(r.amount) - c(r.retainage_held), 0), c(21449.6), 'the invoice asks for exactly the current payment due');
  const bill = await ok(await call('GET', `/api/projects/${pid}/billing`, null, office));
  assert.deepEqual(bill.map((i) => [i.number, i.payable, i.retainageHeld, i.owed, i.payApplication]).sort((x, y) => y[1] - x[1]), [['1001', 13950.35, 1550.05, 13950.35, 1], ['1001', 7499.25, 833.25, 7499.25, 1]]);
  const T = (await ok(await call('GET', `/api/projects/${pid}`, null, office))).totals; assert.equal(T.billed, 23832.9); assert.equal(T.retainageOutstanding, 2383.3); assert.equal(T.currentlyDue, 21449.6);
  const owed = await ok(await call('GET', '/api/compliance/receivables', null, office)); assert.equal(owed.totalOpen, 21449.6);
  assert.deepEqual(owed.gcs[0].invoices.map((i) => [i.project, i.number, i.amount, i.open]), [['Harbor Suites Fit-Out', '1001', 21449.6, 21449.6]]);   // one line per invoice number, its rows added up
  assert.deepEqual((await ok(await call('GET', `/api/projects/${pid}/retainage-check`, null, office))).rows, [], 'Update Retainage leaves an application\'s invoice alone');
  // locked: not saved, not deleted, not submitted twice; in Progress Billing only its due date changes
  refused(await call('PUT', u, { lines: [{ lineId: done.lines[0].id, percent: 60 }] }, office), 409, /was submitted and is locked/);
  refused(await call('DELETE', u, null, office), 409, /cannot be deleted/); refused(await call('POST', `${u}/submit`, { invoiceNumber: '1001b', invoiceDate: '2026-12-01' }, office), 409, /already submitted/);
  refused(await call('PUT', `/api/projects/${pid}/invoices/${rows[0].id}`, { payable: 1 }, office), 409, /made by Pay Application 1 and is locked/);
  refused(await call('DELETE', `/api/projects/${pid}/invoices/${rows[0].id}`, null, office), 409, /made by Pay Application 1/);
  await ok(await call('PUT', `/api/projects/${pid}/invoices/${rows[0].id}`, { dueDate: '2026-12-20' }, office));
  assert.deepEqual([...new Set((await q('SELECT due_date FROM client_invoices WHERE project_id=$1', [pid])).map((r) => r.due_date))], ['2026-12-20']);
  assert.equal((await invoices()).length, 2);
});

test('application 2: previous billing is filled in, a change order approved since gets its line, and nothing goes below what was billed', async () => {
  await ok(await call('POST', `/api/projects/${pid}/change-orders`, { number: 'CO-3', description: 'Extra coat at lobby', projectTradeId: ptPaint, status: 'Approved', approvedDate: '2026-12-10', amount: 500 }, office));
  const before = (await ok(await call('GET', apps(), null, office))).schedule;
  assert.deepEqual(before.waiting.map((w) => [w.number, w.amount]), [['CO-3', 500]]); assert.equal(before.lines.length, 4);   // it waits for the next application
  refused(await call('POST', apps(), { periodTo: '2026-11-01' }, office), 400, /Period To cannot be before November 30, 2026, the period end of Pay Application 1/);
  const a = await ok(await call('POST', apps(), { periodTo: '2026-12-31' }, office)); assert.equal(a.number, 2);
  assert.deepEqual(a.lines.map((l) => [l.item, l.description, l.scheduledValue, l.previous, l.previousStored, l.thisPeriod, l.stored, l.total]), [[1, 'Metal Framing', 25000.5, 12500.25, 0, 0, 0, 12500.25], [2, 'Board And Finish', 34999.5, 1000.1, 2000.05, 0, 2000.05, 3000.15],
    [3, 'Painting, two coats', 24999.99, 8332.5, 0, 0, 0, 8332.5], [4, 'Change Order CO-1: Added soffit', 3333.33, 0, 0, 0, 0, 0], [5, 'Change Order CO-3: Extra coat at lobby', 500, 0, 0, 0, 0, 0]]);
  // untouched, it bills nothing: the stored materials of the last application carry over
  assert.equal(a.figures.currentPaymentDue, 0); assert.equal(a.figures.previousCertificates, 21449.6); assert.equal(a.figures.contractToDate, 88833.32); addsUp(a);
  const u = `${apps()}/${a.id}`, [fr, bd, , co1] = a.lines;
  refused(await call('PUT', u, { lines: [{ lineId: bd.id, thisPeriod: 0, stored: 0 }] }, office), 400, /Item 2 \(Board And Finish\): \$1,000\.10 completed and stored is less than the \$3,000\.15 already billed/);
  refused(await call('PUT', u, { lines: [{ lineId: fr.id, percent: 40 }] }, office), 400, /cannot be below zero/);   // 40% is less than the 50% already billed
  refused(await call('POST', `${u}/submit`, { invoiceNumber: '1002', invoiceDate: '2026-12-31' }, office), 400, /Nothing is billed on this application/);
  // the stored board was installed (moves into This Period) and more was done; framing is finished; a tenth of the change order
  const s = await ok(await call('PUT', u, { lines: [{ lineId: fr.id, percent: 100 }, { lineId: bd.id, thisPeriod: 5000.05, stored: 0 }, { lineId: co1.id, percent: 10 }] }, office));
  assert.deepEqual(s.lines.map((l) => [l.thisPeriod, l.total, l.billedThisPeriod, l.retainageThisPeriod, l.retainage]), [[12500.25, 25000.5, 12500.25, 1250.03, 2500.06], [5000.05, 6000.15, 3000, 300, 600.02], [0, 8332.5, 0, 0, 833.25], [333.33, 333.33, 333.33, 33.33, 33.33], [0, 0, 0, 0, 0]]);
  assert.equal(s.figures.completedAndStored, 39666.48); assert.equal(s.figures.retainage, 3966.66); assert.equal(s.figures.previousCertificates, 21449.6); assert.equal(s.figures.currentPaymentDue, 14250.22); addsUp(s);
  refused(await call('POST', `${u}/submit`, { invoiceNumber: '1001', invoiceDate: '2026-12-31' }, office), 409, /Invoice # 1001 is already used on this project/);
  const done = await ok(await call('POST', `${u}/submit`, { invoiceNumber: '1002', invoiceDate: '2026-12-31' }, office)); assert.equal(done.invoiceRows, 1);   // nothing was billed on Painting, so it has no row
  assert.deepEqual((await invoices()).filter((r) => r.number === '1002').map((r) => [r.amount, r.retainage_held]), [[15833.58, 1583.36]]);
  assert.equal((await ok(await call('GET', '/api/compliance/receivables', null, office))).totalOpen, 35699.82);
  // application 1 still reads as it was sent
  const one = await ok(await call('GET', `${apps()}/${(await ok(await call('GET', apps(), null, office))).applications[0].id}`, null, pm));
  assert.equal(one.figures.currentPaymentDue, 21449.6); assert.equal(one.lines.length, 4); assert.equal(one.lines[0].description, 'Metal Framing');
  assert.deepEqual((await ok(await call('GET', apps(), null, office))).applications.map((x) => [x.number, x.status, x.invoiceNumber, x.currentPaymentDue]), [[1, 'Submitted', '1001', 21449.6], [2, 'Submitted', '1002', 14250.22]]);
});

test('a change order that is un-approved or deleted: a billed line is flagged and kept, and no application starts until it is put back; one nobody billed leaves with the next application', async () => {
  const cos = (await ok(await call('GET', `/api/projects/${pid}`, null, office))).changeOrders, co1 = cos.find((x) => x.number === 'CO-1'), co3 = cos.find((x) => x.number === 'CO-3');
  await ok(await call('PUT', `/api/projects/${pid}/change-orders/${co1.id}`, { status: 'Pending' }, office));
  await ok(await call('DELETE', `/api/projects/${pid}/change-orders/${co3.id}`, null, office));
  const s = (await ok(await call('GET', apps(), null, office))).schedule;
  assert.equal(s.lines.length, 5, 'nothing is removed behind anyone\'s back'); assert.equal(s.addsUp, false); assert.equal(s.contract, 84999.99); assert.equal(s.total, 88833.32);
  assert.match(s.lines[3].flags.join(' '), /Change order CO-1 is no longer approved \(it is Pending\)/); assert.match(s.lines[4].flags.join(' '), /change order this line came from was deleted\. Nothing was billed on it, so it leaves the schedule when the next pay application is started/);
  assert.doesNotMatch(s.lines[3].flags.join(' '), /leaves the schedule/, 'the billed line stays');
  // the figures printed would differ from what the platform holds, so nothing starts until the billed change order is put back
  refused(await call('POST', apps(), { periodTo: '2027-01-31' }, office), 400, /^Not started\. The schedule of values adds up to \$88,333\.32, but the contract plus approved change orders is now \$84,999\.99 \(\$3,333\.33 apart\).*Put that amount or change order back as it was, and enter the difference as a new change order/);
  assert.equal((await ok(await call('GET', apps(), null, office))).applications.length, 2); assert.equal((await ok(await call('GET', apps(), null, office))).schedule.lines.length, 5, 'a refused start changes nothing');
  await ok(await call('PUT', `/api/projects/${pid}/change-orders/${co1.id}`, { status: 'Approved', approvedDate: '2026-11-05' }, office));
  const a = await ok(await call('POST', apps(), { periodTo: '2027-01-31' }, office)); assert.equal(a.number, 3);
  assert.deepEqual(a.lines.map((l) => l.description), ['Metal Framing', 'Board And Finish', 'Painting, two coats', 'Change Order CO-1: Added soffit']);   // the billed line stays, the unbilled one is gone
  assert.deepEqual(a.lines.flatMap((l) => l.flags), []); assert.equal(a.scheduleAddsUp, true); assert.equal(a.lines[3].previous, 333.33);
  await ok(await call('DELETE', `${apps()}/${a.id}`, null, office));
  const again = (await ok(await call('GET', apps(), null, office))).schedule; assert.equal(again.addsUp, true); assert.deepEqual(again.lines.flatMap((l) => l.flags), []);
});

test('QuickBooks: an invoice with the application\'s number and amount is tied to it, never added twice; a different amount or number is held for a person', async () => {
  const add = async (qbId, number, total) => (await q(`INSERT INTO qb_invoices(qb_id,doc_number,txn_date,total,balance,customer_id,customer_name,lines,status,project_id) VALUES ($1,$2,'2026-12-01',$3,$3,'c77','Sample Builders',$4,'New',$5) RETURNING id`, [qbId, number, total, JSON.stringify([{ description: 'Progress billing', itemName: '', amount: total }]), pid]))[0].id;
  const imp = (id, b = {}) => call('POST', `/api/quickbooks/invoices/${id}/import`, { projectId: pid, ...b }, office);
  // same number, another amount: nothing is imported
  const wrong = await add('9000', '1001', 21000);
  refused(await imp(wrong), 409, /Pay Application 1 on this project already made invoice 1001 for \$21,449\.60, and QuickBooks shows it as \$21,000\.00\. It was not added a second time/);
  await q(`UPDATE qb_invoices SET status='Ignored' WHERE id=$1`, [wrong]);
  // same number and amount: tied, with its QuickBooks payment spread over the rows
  const right = await add('9001', ' 1001 ', 21449.6); await q(`INSERT INTO qb_payments(qb_id,invoice_qb_id,paid_date,amount) VALUES ('pay1','9001','2026-12-15',5000)`);
  const out = await ok(await imp(right)); assert.deepEqual([out.invoices, out.matched, out.payApplication], [0, 2, 1]);
  const rows = await invoices(); assert.equal(rows.length, 3, 'no row was added'); assert.deepEqual(rows.filter((r) => r.number === '1001').map((r) => r.qb_invoice_id), ['9001', '9001']);
  const [qi] = await q('SELECT status, message FROM qb_invoices WHERE id=$1', [right]); assert.equal(qi.status, 'Imported'); assert.match(qi.message, /Matched to Pay Application 1/);
  const [{ paid }] = await q(`SELECT SUM(cp.amount)::float8 AS paid FROM client_payments cp JOIN client_invoices ci ON ci.id=cp.client_invoice_id WHERE ci.project_id=$1`, [pid]); assert.equal(paid, 5000);
  assert.equal((await ok(await call('GET', '/api/compliance/receivables', null, office))).totalOpen, 30699.82, 'counted once, less the payment');
  assert.equal((await ok(await call('GET', `/api/projects/${pid}`, null, office))).totals.billed, 39666.48);
  // the same amount under another number: asked first, imported only when a person says it is a separate invoice
  const twin = await add('9002', 'QB-555', 14250.22);
  refused(await imp(twin), 409, /may be the same invoice as Pay Application 2, which made invoice 1002 for the same amount/);
  assert.equal((await invoices()).length, 3);
  const sep = await ok(await imp(twin, { separateInvoice: true, manual: [{ projectTradeId: ptPaint, amount: 14250.22 }], retainageHeld: 0 })); assert.equal(sep.invoices, 1);
  // an invoice nobody made through an application counts as billed before on its trade's lines, so the next application does not ask for it again
  const a = await ok(await call('POST', apps(), { periodTo: '2027-01-31' }, office));
  assert.deepEqual([a.lines[2].previous, a.lines[2].billedOutside, a.lines[2].total, a.lines[2].balance], [22582.72, 14250.22, 22582.72, 2417.27]); assert.equal(a.figures.previousCertificates, 49950.04); assert.equal(a.figures.currentPaymentDue, 0); addsUp(a);
  await ok(await call('DELETE', `${apps()}/${a.id}`, null, office));
  // Update From QuickBooks on the tied invoice: the application's invoice stays on the project, only the tie and the QuickBooks payment come off
  await qbi.reopen(right);
  const after = await invoices(); assert.deepEqual(after.filter((r) => r.number === '1001').map((r) => [r.qb_invoice_id, !!r.pay_application_id]), [[null, true], [null, true]]);
  assert.equal((await q(`SELECT count(*)::int AS n FROM client_payments cp JOIN client_invoices ci ON ci.id=cp.client_invoice_id WHERE ci.number='1001' AND ci.project_id=$1`, [pid]))[0].n, 0);
  assert.equal((await q('SELECT status FROM qb_invoices WHERE id=$1', [right]))[0].status, 'New');
});

test('Reopen: the owner only, the latest application only, and only while its invoice has no payment and is not matched to QuickBooks', async () => {
  // an invoice typed in before pay applications were used counts as billed before
  await ok(await call('POST', `/api/projects/${pid2}/invoices`, { projectTradeId: (await q('SELECT id FROM project_trades WHERE project_id=$1', [pid2]))[0].id, number: 'H-1', date: '2026-10-15', payable: 2500 }, office));
  const a = await ok(await call('POST', apps(pid2), { periodTo: '2026-11-30' }, office)); assert.equal(a.number, 1, 'numbering is per project');
  assert.deepEqual([a.lines[0].previous, a.lines[0].billedOutside, a.figures.previousCertificates, a.retainagePct], [2500, 2500, 2500, 0]);
  const u = `${apps(pid2)}/${a.id}`; await ok(await call('PUT', u, { lines: [{ lineId: a.lines[0].id, percent: 50 }] }, office));
  const done = await ok(await call('POST', `${u}/submit`, { invoiceNumber: '2001', invoiceDate: '2026-12-01' }, office));
  assert.deepEqual([done.lines[0].thisPeriod, done.figures.currentPaymentDue, done.figures.retainage], [2500, 2500, 0]);
  const row = (await invoices(pid2)).find((r) => r.number === '2001'); assert.deepEqual([row.amount, row.retainage_held], [2500, 0]);
  refused(await call('POST', `${u}/reopen`, {}, office), 403, /Only the owner reopens a submitted pay application/); refused(await call('POST', `${u}/reopen`, {}, pm), 403); refused(await call('POST', `${u}/reopen`, {}), 401);
  await ok(await call('POST', `/api/projects/${pid2}/invoices/${row.id}/payments`, { date: '2026-12-10', amount: 100, kind: 'Payment' }, office));
  refused(await call('POST', `${u}/reopen`, {}, owner), 409, /Invoice 2001 has a payment recorded on it/);
  const [pay] = await q('SELECT id FROM client_payments WHERE client_invoice_id=$1', [row.id]); await ok(await call('DELETE', `/api/projects/${pid2}/invoices/${row.id}/payments/${pay.id}`, null, office));
  await q(`UPDATE client_invoices SET qb_invoice_id='tied1' WHERE id=$1`, [row.id]);
  refused(await call('POST', `${u}/reopen`, {}, owner), 409, /matched to a QuickBooks invoice/);
  await q('UPDATE client_invoices SET qb_invoice_id=NULL WHERE id=$1', [row.id]);
  const back = await ok(await call('POST', `${u}/reopen`, {}, owner)); assert.equal(back.status, 'Draft'); assert.equal(back.removedInvoiceRows, 1); assert.equal(back.lines[0].thisPeriod, 2500, 'what was typed is kept');
  assert.deepEqual((await invoices(pid2)).map((r) => r.number), ['H-1'], 'reopening removed the invoice it made');
  assert.equal((await ok(await call('GET', '/api/compliance/receivables', null, office))).gcs.flatMap((g) => g.invoices).some((i) => i.number === '2001'), false);
  refused(await call('POST', `${u}/reopen`, {}, owner), 409, /is a draft already/);
  await ok(await call('DELETE', u, null, office)); assert.equal((await ok(await call('GET', apps(pid2), null, office))).schedule.locked, false, 'with no application left the schedule can be split again');
  // not the latest: application 1 of the first project has application 2 after it
  const first = (await ok(await call('GET', apps(), null, office))).applications[0];
  refused(await call('POST', `${apps()}/${first.id}/reopen`, {}, owner), 409, /Pay Application 2 was started after this one and builds on it\. Reopen that one first/);
  refused(await call('GET', `${apps(pid2)}/${first.id}`, null, office), 404);   // an application is read only through its own project
  // and changed only through its own project: every route with the other project's address finds nothing
  const other = `${apps(pid2)}/${first.id}`;
  refused(await call('PUT', other, { periodTo: '2026-12-01' }, office), 404, /Pay application not found/); refused(await call('DELETE', other, null, office), 404); refused(await call('POST', `${other}/submit`, { invoiceNumber: 'X-1', invoiceDate: '2026-12-01' }, office), 404);
  refused(await call('POST', `${other}/reopen`, {}, owner), 404); assert.equal((await file(`${other}/pdf`, office)).status, 404);
  assert.deepEqual((await ok(await call('GET', apps(), null, office))).applications.map((x) => [x.number, x.status]), [[1, 'Submitted'], [2, 'Submitted']], 'nothing moved');
});

test('the number of an application\'s invoice is its own: no invoice is typed in, renumbered or billed as retainage under it', async () => {
  refused(await call('POST', `/api/projects/${pid}/invoices`, { projectTradeId: ptPaint, number: ' 1001 ', date: '2026-12-20', payable: 100 }, office), 409, /^Invoice # 1001 is the invoice of Pay Application 1 on this project\. Use another number\.$/);
  refused(await call('POST', `/api/projects/${pid}/invoices`, { retainageInvoice: true, number: '1002', date: '2026-12-20', payable: 100 }, office), 409, /invoice of Pay Application 2/);
  const before = (await invoices()).length, extra = (await ok(await call('POST', `/api/projects/${pid}/invoices`, { projectTradeId: ptPaint, number: 'H-9', date: '2026-12-20', payable: 100 }, office))).id;
  refused(await call('PUT', `/api/projects/${pid}/invoices/${extra}`, { number: '1001' }, office), 409, /invoice of Pay Application 1/);
  await ok(await call('PUT', `/api/projects/${pid}/invoices/${extra}`, { number: 'H-9A' }, office)); await ok(await call('DELETE', `/api/projects/${pid}/invoices/${extra}`, null, office));
  assert.equal((await invoices()).length, before); assert.equal((await invoices()).filter((r) => r.number === '1001').length, 2, 'the application\'s invoice is as it was');
});

test('a deductive change order: typed below zero, never past the whole deduction, and billed together with work on its trade', async () => {
  const p = await job('Deduction Job', [{ tradeId: tDry, amount: 10000 }, { tradeId: tPaint, amount: 5000 }]);
  await ok(await call('POST', `/api/projects/${p.id}/change-orders`, { number: 'CO-D1', description: 'Bulkhead deleted', projectTradeId: p.dry, status: 'Approved', approvedDate: '2026-11-05', amount: -1000 }, office));
  const s = (await ok(await call('GET', apps(p.id), null, office))).schedule; assert.deepEqual(s.lines.map((l) => l.scheduledValue), [10000, 5000, -1000]); assert.equal(s.total, 14000); assert.equal(s.addsUp, true);
  const a = await ok(await call('POST', apps(p.id), { periodTo: '2026-11-30' }, office)), u = `${apps(p.id)}/${a.id}`, [dry, , co] = a.lines;
  refused(await call('PUT', u, { lines: [{ lineId: co.id, thisPeriod: 100 }] }, office), 400, /Item 3 \(Change Order CO-D1: Bulkhead deleted\): this line is a deduction \(-\$1,000\.00\)\. Type the part of it taken this period as an amount below zero/);
  refused(await call('PUT', u, { lines: [{ lineId: co.id, thisPeriod: -100, stored: 5 }] }, office), 400, /leave Stored Materials empty/);
  refused(await call('PUT', u, { lines: [{ lineId: co.id, thisPeriod: -1500 }] }, office), 400, /-\$1,500\.00 is more than the whole deduction of -\$1,000\.00/);
  // more taken off the trade than is billed on it: the invoice row would be below zero, so it is refused when submitted
  await ok(await call('PUT', u, { lines: [{ lineId: dry.id, thisPeriod: 300 }, { lineId: co.id, thisPeriod: -400 }] }, office));
  refused(await call('POST', `${u}/submit`, { invoiceNumber: 'D-1', invoiceDate: '2026-12-01' }, office), 400, /Drywall: this application takes \$100\.00 more off this trade than it bills on it/);
  const d = await ok(await call('PUT', u, { lines: [{ lineId: dry.id, percent: 50 }, { lineId: co.id, thisPeriod: -400 }] }, office));
  assert.deepEqual(d.lines.map((l) => [l.total, l.billedThisPeriod, l.retainageThisPeriod, l.balance]), [[5000, 5000, 500, 5000], [0, 0, 0, 5000], [-400, -400, -40, -600]]);   // the deduction takes its share of the retainage back
  assert.deepEqual([d.figures.originalContract, d.figures.changeOrders, d.figures.contractToDate, d.figures.additions, d.figures.deductions], [15000, -1000, 14000, 0, -1000]);
  assert.deepEqual([d.figures.completedAndStored, d.figures.retainage, d.figures.currentPaymentDue, d.figures.balanceToFinish], [4600, 460, 4140, 9860]); addsUp(d);
  await ok(await call('POST', `${u}/submit`, { invoiceNumber: 'D-1', invoiceDate: '2026-12-01' }, office));
  assert.deepEqual((await invoices(p.id)).map((r) => [r.amount, r.retainage_held, r.project_trade_id === p.dry]), [[4600, 460, true]]);
  // the next application: the rest of the deduction by percent, and never a part of it given back
  const b = await ok(await call('POST', apps(p.id), { periodTo: '2026-12-31' }, office)), u2 = `${apps(p.id)}/${b.id}`; assert.equal(b.lines[2].previous, -400);
  refused(await call('PUT', u2, { lines: [{ lineId: co.id, thisPeriod: 50 }] }, office), 400, /this line is a deduction/);
  const e = await ok(await call('PUT', u2, { lines: [{ lineId: dry.id, percent: 100 }, { lineId: co.id, percent: 100 }] }, office));
  assert.deepEqual(e.lines.map((l) => [l.thisPeriod, l.total, l.retainage]), [[5000, 10000, 1000], [0, 0, 0], [-600, -1000, -100]]); assert.equal(e.figures.currentPaymentDue, 3960); addsUp(e);
});

test('a schedule that drifted after the first application: nothing starts or is submitted until it adds up; a new trade gets its line; a deleted change order can be put back', async () => {
  const p = await job('Drift Job', [{ tradeId: tDry, amount: 10000 }, { tradeId: tPaint, amount: 5000 }]), co = (b) => call('POST', `/api/projects/${p.id}/change-orders`, { status: 'Approved', approvedDate: '2026-11-05', ...b }, office);
  const coA = (await ok(await co({ number: 'CO-A', description: 'Added wall', projectTradeId: p.dry, amount: 1000 }))).id, coB = (await ok(await co({ number: 'CO-B', description: 'Extra coat', projectTradeId: p.paint, amount: 500 }))).id;
  const sched = async () => (await ok(await call('GET', apps(p.id), null, office))).schedule, start = (periodTo) => call('POST', apps(p.id), { periodTo }, office);
  await sched();
  const a = await ok(await start('2026-11-30'));
  await ok(await call('PUT', `${apps(p.id)}/${a.id}`, { lines: [{ lineId: a.lines[0].id, percent: 50 }, { lineId: a.lines[2].id, percent: 100 }] }, office)); await ok(await call('POST', `${apps(p.id)}/${a.id}/submit`, { invoiceNumber: 'DR-1', invoiceDate: '2026-12-01' }, office));
  // a trade's contract amount edited after the lock: flagged, and no application starts
  await ok(await call('PUT', `/api/projects/${p.id}/trades/${p.paint}`, { amount: 5600 }, office));
  let s = await sched(); assert.equal(s.addsUp, false); assert.match(s.lines[1].flags.join(' '), /contract amount of Painting is now \$5,600\.00, but the schedule has \$5,000\.00/);
  refused(await start('2026-12-31'), 400, /^Not started\..*\$16,500\.00, but the contract plus approved change orders is now \$17,100\.00 \(\$600\.00 apart\)/);
  await ok(await call('PUT', `/api/projects/${p.id}/trades/${p.paint}`, { amount: 5000 }, office)); assert.equal((await sched()).addsUp, true);
  // a change order's amount edited while a draft is open: the draft cannot be submitted until it is put back
  const b = await ok(await start('2026-12-31')), ub = `${apps(p.id)}/${b.id}`; await ok(await call('PUT', ub, { lines: [{ lineId: b.lines[0].id, percent: 60 }] }, office));
  await ok(await call('PUT', `/api/projects/${p.id}/change-orders/${coB}`, { amount: 700 }, office));
  s = await sched(); assert.match(s.lines[3].flags.join(' '), /Change order CO-B is now \$700\.00, but the schedule has \$500\.00/);
  refused(await call('POST', `${ub}/submit`, { invoiceNumber: 'DR-2', invoiceDate: '2027-01-02' }, office), 400, /^Not submitted\. The schedule of values adds up to \$16,500\.00, but the contract plus approved change orders is now \$16,700\.00/);
  assert.equal((await invoices(p.id)).some((r) => r.number === 'DR-2'), false);
  await ok(await call('PUT', `/api/projects/${p.id}/change-orders/${coB}`, { amount: 500 }, office)); await ok(await call('DELETE', ub, null, office));
  // a trade added after the lock gets its line with the next application; a change order nobody billed follows its move to another trade
  const tCeil = (await ok(await call('POST', '/api/admin/trades', { name: 'Acoustical Ceilings' }, office))).id;
  await ok(await call('POST', `/api/projects/${p.id}/trades`, { tradeId: tCeil, amount: 2000 }, office)); await ok(await call('PUT', `/api/projects/${p.id}/change-orders/${coB}`, { projectTradeId: p.dry }, office));
  s = await sched(); assert.equal(s.addsUp, false, 'until the next application is started'); assert.match(s.lines[3].flags.join(' '), /CO-B was moved to another trade/);
  const c = await ok(await start('2026-12-31')); assert.equal(c.scheduleAddsUp, true);
  assert.deepEqual(c.lines.map((l) => [l.description, l.kind, l.scheduledValue]), [['Drywall', 'Trade', 10000], ['Painting', 'Trade', 5000], ['Change Order CO-A: Added wall', 'Change Order', 1000], ['Change Order CO-B: Extra coat', 'Change Order', 500], ['Acoustical Ceilings', 'Trade', 2000]]);
  assert.equal(c.lines[3].projectTradeId, p.dry, 'its billing now lands on the trade it was moved to'); assert.deepEqual(c.lines.flatMap((l) => l.flags), []); assert.equal(c.figures.originalContract, 17000); addsUp(c);
  await ok(await call('DELETE', `${apps(p.id)}/${c.id}`, null, office));
  // a billed change order deleted: flagged and kept; entered again for the same trade and amount, it takes its line back
  await ok(await call('DELETE', `/api/projects/${p.id}/change-orders/${coA}`, null, office));
  s = await sched(); assert.match(s.lines[2].flags.join(' '), /^The change order this line came from was deleted\.$/); refused(await start('2026-12-31'), 400, /\$1,000\.00 apart/);
  await ok(await co({ number: 'CO-A2', description: 'Added wall, entered again', projectTradeId: p.dry, amount: 1000 }));
  const d = await ok(await start('2026-12-31')); assert.equal(d.lines.length, 5); assert.equal(d.scheduleAddsUp, true); assert.deepEqual(d.lines.flatMap((l) => l.flags), []);
  assert.deepEqual([d.lines[2].description, d.lines[2].previous, d.lines[2].total], ['Change Order CO-A: Added wall', 1000, 1000], 'what was billed on it is still there');
  assert.equal((await sched()).lines[2].changeOrder, 'CO-A2');
});

test('retainage when the project\'s percent changes between two applications: each application keeps the percent it was sent with', async () => {
  const p = await job('Percent Change Job', [{ tradeId: tDry, amount: 10000 }]); await ok(await call('GET', apps(p.id), null, office));
  const a = await ok(await call('POST', apps(p.id), { periodTo: '2026-11-30' }, office)); await ok(await call('PUT', `${apps(p.id)}/${a.id}`, { lines: [{ lineId: a.lines[0].id, percent: 30 }] }, office));
  const one = await ok(await call('POST', `${apps(p.id)}/${a.id}/submit`, { invoiceNumber: 'PC-1', invoiceDate: '2026-12-01' }, office)); assert.deepEqual([one.retainagePct, one.figures.retainage, one.figures.currentPaymentDue], [10, 300, 2700]);
  await ok(await call('PUT', `/api/projects/${p.id}`, { retainagePct: 5 }, office));
  const b = await ok(await call('POST', apps(p.id), { periodTo: '2026-12-31' }, office)); assert.equal(b.retainagePct, 5);
  const d = await ok(await call('PUT', `${apps(p.id)}/${b.id}`, { lines: [{ lineId: b.lines[0].id, percent: 60 }] }, office));
  // 5% of the 3,000.00 this application bills, on top of the 300.00 the first one held at 10%: 450.00 to date, not 5% of 6,000.00
  assert.deepEqual([d.lines[0].billedThisPeriod, d.lines[0].retainageThisPeriod, d.lines[0].retainage, d.figures.retainage, d.figures.previousCertificates, d.figures.currentPaymentDue], [3000, 150, 450, 450, 2700, 2850]); addsUp(d);
  await ok(await call('POST', `${apps(p.id)}/${b.id}/submit`, { invoiceNumber: 'PC-2', invoiceDate: '2027-01-02' }, office));
  assert.deepEqual((await invoices(p.id)).map((r) => [r.number, r.amount, r.retainage_held]), [['PC-1', 3000, 300], ['PC-2', 3000, 150]]);
  const again = await ok(await call('GET', `${apps(p.id)}/${a.id}`, null, office)); assert.deepEqual([again.retainagePct, again.figures.retainage], [10, 300], 'the first one reads as it was sent');
});

test('QuickBooks, an invoice that came in before the application was submitted: its number is refused with the way out, and afterwards it is matched', async () => {
  const p = await job('Early Invoice Job', [{ tradeId: tDry, amount: 10000 }]); await ok(await call('GET', apps(p.id), null, office));
  const a = await ok(await call('POST', apps(p.id), { periodTo: '2026-11-30' }, office)), u = `${apps(p.id)}/${a.id}`; await ok(await call('PUT', u, { lines: [{ lineId: a.lines[0].id, thisPeriod: 5000 }] }, office));
  const early = await qbInvoice(p.id, '9100', 'Q-7', 4500), imp = (b = {}) => call('POST', `/api/quickbooks/invoices/${early}/import`, { projectId: p.id, ...b }, office);
  // the import takes the project's lock before it reads the project's invoices: while someone else holds it, it waits
  const held = await pool.connect(); await held.query('BEGIN'); await held.query('SELECT id FROM projects_all WHERE id=$1 FOR UPDATE', [p.id]);
  let settled = false; const going = imp({ manual: [{ projectTradeId: p.dry, amount: 4500 }], retainageHeld: 0 }).then((r) => { settled = true; return r; });
  await new Promise((r) => setTimeout(r, 400)); assert.equal(settled, false, 'the import waits for the project');
  await held.query('COMMIT'); held.release(); assert.equal((await ok(await going)).invoices, 1);   // a draft has no invoice yet, so this went in as an ordinary invoice
  const d = await ok(await call('GET', u, null, office)); assert.deepEqual([d.lines[0].previous, d.lines[0].billedOutside, d.lines[0].thisPeriod, d.lines[0].total], [4500, 4500, 5000, 9500]);
  refused(await call('POST', `${u}/submit`, { invoiceNumber: 'q-7', invoiceDate: '2026-12-01' }, office), 409, /^Not submitted\. QuickBooks invoice q-7 is already on this project.*press Update From QuickBooks on it.*mark this application Submitted with Invoice # q-7, then import it again/);
  assert.equal((await ok(await call('GET', u, null, office))).status, 'Draft'); assert.equal((await invoices(p.id)).length, 1);
  await qbi.reopen(early); assert.equal((await invoices(p.id)).length, 0);
  const done = await ok(await call('POST', `${u}/submit`, { invoiceNumber: 'Q-7', invoiceDate: '2026-12-01' }, office)); assert.deepEqual([done.lines[0].previous, done.figures.currentPaymentDue], [0, 4500]);
  const tied = await ok(await imp()); assert.deepEqual([tied.invoices, tied.matched, tied.payApplication], [0, 1, 1]);
  assert.deepEqual((await invoices(p.id)).map((r) => [r.number, r.amount, r.retainage_held, r.qb_invoice_id, !!r.pay_application_id]), [['Q-7', 5000, 500, '9100', true]], 'billed once');
});

test('QuickBooks payments and payments typed in by hand on an application\'s invoice are never counted on top of each other', async () => {
  const p = await job('Hand Payment Job', [{ tradeId: tDry, amount: 10000 }]); await ok(await call('GET', apps(p.id), null, office));
  const a = await ok(await call('POST', apps(p.id), { periodTo: '2026-11-30' }, office)), u = `${apps(p.id)}/${a.id}`; await ok(await call('PUT', u, { lines: [{ lineId: a.lines[0].id, percent: 50 }] }, office));
  await ok(await call('POST', `${u}/submit`, { invoiceNumber: 'T-1', invoiceDate: '2026-12-01' }, office));
  const [row] = await invoices(p.id), pay = `/api/projects/${p.id}/invoices/${row.id}/payments`, paid = async () => (await q('SELECT amount, qb_payment_id FROM client_payments WHERE client_invoice_id=$1 ORDER BY paid_date, amount', [row.id])).map((x) => [x.amount, x.qb_payment_id]);
  const hand = async (amount) => { await ok(await call('POST', pay, { date: '2026-12-10', amount, kind: 'Payment' }, office)); return (await q('SELECT id FROM client_payments WHERE client_invoice_id=$1 AND qb_payment_id IS NULL', [row.id]))[0].id; };
  const qbId = await qbInvoice(p.id, '9200', 'T-1', 4500), imp = () => call('POST', `/api/quickbooks/invoices/${qbId}/import`, { projectId: p.id }, office);
  // a hand payment alone does not stop the match (the unconditional lien waiver needs it recorded)
  let h1 = await hand(2000); assert.equal((await ok(await imp())).matched, 1); assert.deepEqual(await paid(), [[2000, null]]);
  // the QuickBooks payment for the same money arrives later: it is not added on top, and the message says what to do
  await q(`INSERT INTO qb_payments(qb_id,invoice_qb_id,paid_date,amount) VALUES ('hp1','9200','2026-12-10',2000)`);
  await assert.rejects(qbi.importPayments(qbId), (e) => e.status === 409 && /^Invoice T-1, made by a pay application, has a payment entered by hand on the project, and QuickBooks has a payment for the same invoice\. Remove the hand-entered payment on the project's Progress Billing tab, so the QuickBooks payment is not counted on top, and the QuickBooks payment is added at the next sync\.$/.test(e.message));
  assert.deepEqual(await paid(), [[2000, null]]); assert.equal((await q(`SELECT imported FROM qb_payments WHERE qb_id='hp1'`))[0].imported, false);
  await ok(await call('DELETE', `${pay}/${h1}`, null, office)); assert.equal(await qbi.importPayments(qbId), 1); assert.deepEqual(await paid(), [[2000, 'hp1']]);
  // the same at the match itself: untied, a hand payment typed in, then matched again
  await qbi.reopen(qbId); assert.deepEqual(await paid(), []); h1 = await hand(4500);   // in full by hand: adding the QuickBooks payment would pass the invoice
  refused(await imp(), 409, /^Not matched\. Invoice T-1 of Pay Application 1 has a payment entered by hand on the project, and QuickBooks has a payment for the same invoice\..*then import it again\.$/);
  assert.equal((await invoices(p.id))[0].qb_invoice_id, null); assert.equal((await q('SELECT status FROM qb_invoices WHERE id=$1', [qbId]))[0].status, 'New'); assert.deepEqual(await paid(), [[4500, null]]);
  await ok(await call('DELETE', `${pay}/${h1}`, null, office)); assert.equal((await ok(await imp())).matched, 1); assert.deepEqual(await paid(), [[2000, 'hp1']]);
  assert.equal((await ok(await call('GET', `/api/projects/${p.id}/billing`, null, office)))[0].owed, 2500);
});

test('the PDF: our own two-part layout with the nine figures and columns A to I, running totals across pages, nothing from a published form', async (tc) => {
  const list = (await ok(await call('GET', apps(), null, office))).applications, two = list[1];
  const m = await pa.printable(pid, two.id);
  assert.equal(m.title, 'Application For Payment'); assert.equal(m.from, 'Example Interiors LLC'); assert.equal(m.to, 'Sample Builders'); assert.equal(m.project, 'Harbor Suites Fit-Out'); assert.equal(m.draft, false);
  assert.equal(m.retainageNote, 'Retainage is 10% of the work completed and materials stored that each application bills, rounded to the cent on each line.');
  assert.deepEqual(m.figures.map((f) => [f.line, f.amount]), [[1, '$84,999.99'], [2, '$3,833.33'], [3, '$88,833.32'], [4, '$39,666.48'], [5, '$3,966.66'], [6, '$35,699.82'], [7, '$21,449.60'], [8, '$14,250.22'], [9, '$53,133.50']]);
  assert.deepEqual(pa.COLUMNS.map((x) => x[0]), ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'G / C', 'H', 'I']);
  assert.deepEqual(m.rows[1], ['2', 'Board And Finish', '$34,999.50', '$1,000.10', '$5,000.05', '$0.00', '$6,000.15', '17.14%', '$28,999.35', '$600.02']);
  assert.deepEqual(m.totals.slice(1), ['Grand Total', '$88,833.32', '$21,832.85', '$17,833.63', '$0.00', '$39,666.48', '44.65%', '$49,166.84', '$3,966.66']);
  for (let i = 0; i < 7; i++) assert.equal(m.cents.reduce((n, r) => n + r[i], 0), c(Number(m.totals[[2, 3, 4, 5, 6, 8, 9][i]].replace(/[$,]/g, ''))), `column ${i} adds up to its total`);
  const f = await file(`${apps()}/${two.id}/pdf`, pm); assert.equal(f.status, 200); assert.equal(f.type, 'application/pdf'); assert.equal(f.bytes.subarray(0, 5).toString(), '%PDF-');
  assert.equal((await file(`${apps()}/${two.id}/pdf`, est)).status, 403); assert.equal((await file(`${apps()}/${two.id}/pdf`)).status, 401);
  const t = pdfText(f.bytes);
  if (t === null) tc.skip('pdftotext is not installed: the words in the PDF were not checked');   // said out loud, never passed in silence
  if (t !== null) {
    const flat = t.replace(/\s+/g, ' ');
    for (const w of ['Application For Payment', 'Application No. 2', 'Period To: December 31, 2026', 'Sample Builders', 'Example Interiors LLC', 'Harbor Suites Fit-Out', 'Invoice #', '1002', 'Original Contract Sum', 'Net Change By Change Orders', 'Contract Sum To Date', 'Total Completed And Stored To Date', 'Total Earned Less Retainage',
      'Less Previous Certificates For Payment', 'Current Payment Due', 'Balance To Finish, Including Retainage', '$14,250.22', '$53,133.50', 'Notary', 'Certificate For Payment', 'Continuation Sheet', 'Description Of Work', 'Scheduled Value', 'From Previous', 'This Period', 'Presently Stored', 'Balance To Finish', 'Board And Finish', '$28,999.35', 'Grand Total', '$49,166.84', 'rounded to the cent on each line', 'Change orders approved to date']) assert.ok(flat.includes(w), `the PDF says "${w}"`);
    assert.doesNotMatch(flat, /AIA|G70[23]|American Institute|DRAFT/i); assert.equal(t.split('\f').filter((x) => x.trim()).length, 2);
  }
  // a long schedule runs over pages: each page that continues ends with the totals so far, and the last one with the grand total
  const big = (await call('POST', '/api/projects', { name: 'Long Schedule Job', gcId: gc, client: 'C', address: '3 Test Way', retainagePct: 5, trades: [{ tradeId: tDry, amount: 90000 }] }, office)).body.id;
  const s = (await ok(await call('GET', apps(big), null, office))).schedule, one = s.lines[0];
  await ok(await call('PUT', apps(big) + '/schedule', { lines: Array.from({ length: 90 }, (_, i) => ({ id: i ? null : one.id, source: one.source, description: `Area ${i + 1} board and finish`, scheduledValue: 1000 })) }, office));
  const a = await ok(await call('POST', apps(big), { periodTo: '2026-12-31' }, office));
  const d = await ok(await call('PUT', `${apps(big)}/${a.id}`, { lines: a.lines.map((l) => ({ lineId: l.id, percent: 33.33 })) }, office));
  assert.equal(d.figures.completedAndStored, 29997); assert.equal(d.figures.retainage, 1500.3); assert.equal(d.figures.currentPaymentDue, 28496.7); addsUp(d);   // 90 lines of 333.30, each with 16.67 held (rounded per line)
  const long = await file(`${apps(big)}/${a.id}/pdf`, office); assert.equal(long.status, 200);
  const lt = pdfText(long.bytes);
  if (lt !== null) { const pages = lt.split('\f').filter((x) => x.trim()); assert.ok(pages.length >= 4, `${pages.length} pages`); assert.match(lt, /DRAFT - NOT SUBMITTED/);
    assert.equal((lt.match(/Total To Here/g) || []).length, pages.length - 2, 'every page that continues carries its totals'); assert.match(pages.at(-1).replace(/\s+/g, ' '), /Grand Total \$90,000\.00 \$0\.00 \$29,997\.00 \$0\.00 \$29,997\.00 33\.33% \$60,003\.00 \$1,500\.30/);
    for (const pg of pages.slice(1)) assert.match(pg, /Scheduled Value/, 'the column headings are on every sheet'); }
});
