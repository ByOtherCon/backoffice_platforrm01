// Lien waivers: the words of the Florida progress-payment form, our waivers to the GC from an invoice and from a pay application
// (conditional before the payment, unconditional only once it is recorded in full), where the PDFs are kept and listed, the waiver on
// file for each payment to a subcontractor, the reminder when the one for the payment before is missing (it never stops a payment),
// the blank form to send a subcontractor, and who may do what. Names, jobs and numbers here are made up.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'bo-waiver-'));
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const lw = await import('../server/lienWaivers.js');

let base, owner, office, pm, pmOther, est, pid, pid2, ptDry, ptPaint, vendorId, com, billA, billB, appOther, madeByUs;
async function call(method, p, body, cookie) {
  const res = await fetch(base + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}
const file = async (p, cookie) => { const res = await fetch(base + p, { headers: { ...(cookie ? { cookie } : {}) } }); return { status: res.status, type: res.headers.get('content-type'), bytes: Buffer.from(await res.arrayBuffer()) }; };
const send = async (p, name, bytes, cookie) => { const res = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name), ...(cookie ? { cookie } : {}) }, body: bytes }); return { status: res.status, body: await res.json().catch(() => null) }; };
const login = async (email) => (await call('POST', '/api/login', { email, password: 'correct horse battery' })).cookie;
const pdfPages = (bytes) => (bytes.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length;
const pdfText = (bytes) => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bo-waiver-pdf-')), 'x.pdf'); fs.writeFileSync(f, bytes); try { return execFileSync('pdftotext', [f, '-'], { encoding: 'utf8' }).replace(/\s+/g, ' '); } catch { return null; } };
const ok = async (r) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const refused = (r, status, re) => { assert.equal(r.status, status, JSON.stringify(r.body)); if (re) assert.match(r.body.error, re); };
const ours = (id = pid) => `/api/projects/${id}/lien-waivers`;
const costs = async (cookie = office) => (await ok(await call('GET', `/api/projects/${pid}/costs`, null, cookie))).vendors.find((v) => v.id === com);
const payments = (v) => v.bills.flatMap((b) => b.payments).sort((a, b) => String(a.date).localeCompare(String(b.date)));
const docs = async () => (await ok(await call('GET', `/api/documents?projectId=${pid}`, null, office))).filter((d) => d.category === 'Lien Waiver');
const signed = (n) => Buffer.from(`%PDF-1.4\n% a made-up signed waiver, copy ${n}\n`);

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, r, n] of [['owner@x.net', 'Super Admin', 'Olive Owner'], ['office@x.net', 'Exec Assistant', 'Fern Office'], ['pm@x.net', 'Project Manager', 'Pat Manager'], ['pmother@x.net', 'Project Manager', 'Other Manager'], ['est@x.net', 'Estimator', 'Ed Estimator']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4)', [e, n, r, h]);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
  owner = await login('owner@x.net'); office = await login('office@x.net'); pm = await login('pm@x.net'); pmOther = await login('pmother@x.net'); est = await login('est@x.net');
  const tDry = (await call('POST', '/api/admin/trades', { name: 'Drywall' }, office)).body.id, tPaint = (await call('POST', '/api/admin/trades', { name: 'Painting' }, office)).body.id;
  const gc = (await call('POST', '/api/admin/gcs', { name: 'Sample Builders' }, office)).body.id;
  pid = (await call('POST', '/api/projects', { name: 'Harbor Suites Fit-Out', gcId: gc, client: 'Marlin Holdings LLC', address: '1 Test Way', retainagePct: 10, trades: [{ tradeId: tDry, amount: 60000 }, { tradeId: tPaint, amount: 25000 }] }, office)).body.id;
  pid2 = (await call('POST', '/api/projects', { name: 'Old Mill Tenant Work', gcId: gc, client: 'C', address: '2 Test Way', trades: [{ tradeId: tDry, amount: 10000 }] }, office)).body.id;
  const pts = await q('SELECT pt.id, t.name FROM project_trades pt JOIN trades t ON t.id=pt.trade_id WHERE pt.project_id=$1', [pid]); ptDry = pts.find((x) => x.name === 'Drywall').id; ptPaint = pts.find((x) => x.name === 'Painting').id;
  const [u] = await q(`SELECT id FROM app_users WHERE email='pm@x.net'`); await q('INSERT INTO project_members(project_id,user_id) VALUES ($1,$2)', [pid, u.id]);
  await ok(await call('PUT', '/api/settings/company', { name: 'Example Interiors LLC' }, owner));
  // a subcontractor whose paperwork is in order, with two bills
  vendorId = (await call('POST', '/api/admin/subcontractors', { name: 'Atlas Finishes', email: 'atlas@example.com' }, office)).body.id;
  await q(`UPDATE subcontractors SET address='1 Main St', city='Orlando', state='FL', zip='32801', address_verified=true WHERE id=$1`, [vendorId]); await ok(await call('POST', `/api/admin/subcontractors/${vendorId}/confirm-address`, {}, office));
  for (const d of [{ category: 'W-9' }, { category: 'COI', expiresOn: '2099-06-30' }]) await ok(await call('POST', `/api/admin/subcontractors/${vendorId}/documents`, { url: 'https://example.com/d.pdf', ...d }, office));
  com = (await ok(await call('POST', `/api/projects/${pid}/commitments`, { projectTradeId: ptDry, subcontractorId: vendorId, contractAmount: 10000 }, office))).id;
  billA = (await ok(await call('POST', `/api/projects/${pid}/commitments/${com}/bills`, { number: 'B-1', date: '2026-11-01', amount: 4000 }, office))).id;
  billB = (await ok(await call('POST', `/api/projects/${pid}/commitments/${com}/bills`, { number: 'B-2', date: '2026-11-20', amount: 3000 }, office))).id;
});
after(async () => { server.close(); await pool.end(); fs.rmSync(process.env.UPLOAD_DIR, { recursive: true, force: true }); });

test('the form is the statute\'s, word for word; the conditional one adds one word to the title and a paragraph of our own, and says so', () => {
  // section 713.20(4), Florida Statutes, as published by the Florida Legislature
  assert.equal(lw.WORDING.title, 'WAIVER AND RELEASE OF LIEN UPON PROGRESS PAYMENT');
  assert.equal(lw.WORDING.retention, 'This waiver and release does not cover any retention or labor, services, or materials furnished after the date specified.');
  const m = { kind: 'Unconditional', amount: 1234567, through: '2026-11-30', dated: '2026-12-04', lienor: 'Example Interiors LLC', customer: 'Sample Builders', owner: 'Marlin Holdings LLC', property: ['Harbor Suites Fit-Out', '1 Test Way'], reference: '' };
  const u = lw.waiverText(m);
  assert.equal(u.title, 'WAIVER AND RELEASE OF LIEN UPON PROGRESS PAYMENT');
  assert.equal(u.body, 'The undersigned lienor, in consideration of the sum of $12,345.67, hereby waives and releases its lien and right to claim a lien for labor, services, or materials furnished through November 30, 2026 to Sample Builders on the job of Marlin Holdings LLC to the following property:');
  assert.deepEqual(u.property, ['Harbor Suites Fit-Out', '1 Test Way']); assert.equal(u.dated, 'DATED on December 4, 2026.'); assert.equal(u.condition, null); assert.equal(u.lienor, 'Example Interiors LLC');
  const c = lw.waiverText({ ...m, kind: 'Conditional' });
  assert.equal(c.title, 'CONDITIONAL WAIVER AND RELEASE OF LIEN UPON PROGRESS PAYMENT'); assert.equal(c.body, u.body); assert.equal(c.retention, u.retention);
  assert.match(c.condition, /^This waiver and release is conditioned on the lienor's receipt of the sum stated above\. If payment is made by check, it is conditioned on payment of the check by the bank on which it is drawn\./);
  // only the unchanged form is called the statute's form; the conditional one says it is based on it, with the condition added
  assert.equal(u.footer, 'Form of section 713.20(4), Florida Statutes.'); assert.equal(c.footer, 'Based on the form of section 713.20(4), Florida Statutes, with a condition added under section 713.20(7).');
  assert.equal(lw.waiverText({ ...m, reference: 'Invoice # 7' }).footer, 'Form of section 713.20(4), Florida Statutes.   Invoice # 7');
  // nothing to fill a place with: a line to write on, never a made-up value
  const blank = lw.waiverText({ ...m, amount: null, through: null, dated: null, lienor: '', customer: '', owner: '' });
  assert.match(blank.body, /the sum of \$_{10,}, hereby/); assert.match(blank.body, /furnished through _{10,} to _{10,} on the job of _{10,} to the following property:/); assert.match(blank.dated, /^DATED on _{10,}, _{4,}\.$/);
});

test('who may use lien waivers: the office produces and files them; a project manager on the project only reads; nobody else gets in', async () => {
  refused(await call('GET', ours()), 401); refused(await call('GET', ours(), null, est), 403); refused(await call('GET', ours(), null, pmOther), 403);
  assert.equal((await call('GET', ours(), null, pm)).status, 200);
  for (const c of [pm, est, pmOther]) refused(await call('POST', ours(), { invoiceNumber: 'X', kind: 'Conditional' }, c), 403);
  refused(await call('POST', ours(), { invoiceNumber: 'X', kind: 'Conditional' }), 401);
  const none = '00000000-0000-0000-0000-000000000000';
  for (const c of [pm, est]) { refused(await call('PUT', `/api/projects/${pid}/sub-payments/${none}/waiver`, { reason: 'x' }, c), 403); refused(await call('DELETE', `/api/projects/${pid}/sub-payments/${none}/waiver`, null, c), 403);
    refused(await send(`/api/projects/${pid}/sub-payments/${none}/waiver`, 'w.pdf', signed(0), c), 403); refused(await call('GET', `/api/projects/${pid}/commitments/${com}/waiver-form?kind=Conditional&amount=100&through=2026-11-30`, null, c), 403); }
});

test('our waiver for an invoice: conditional for the amount billed; unconditional only once the whole invoice is paid', async () => {
  // one invoice split over two trades, entered the way it was sent
  const rows = [];
  for (const [pt, payable] of [[ptDry, 9000], [ptPaint, 4500]]) rows.push((await ok(await call('POST', `/api/projects/${pid}/invoices`, { projectTradeId: pt, number: 'INV-100', date: '2026-11-15', payable }, office))).id);
  let o = await ok(await call('GET', ours(), null, office)), i = o.invoices.find((x) => x.number === 'INV-100');
  assert.deepEqual([i.amount, i.owed, i.paidInFull, i.throughDate, i.retainageInvoice, i.payApplication], [13500, 13500, false, '2026-11-15', false, null]);
  assert.deepEqual([o.company.name, o.owner, o.customer, o.waivers.length], ['Example Interiors LLC', 'Marlin Holdings LLC', 'Sample Builders', 0]);
  refused(await call('POST', ours(), { invoiceNumber: 'INV-100', kind: 'Unconditional' }, office), 409, /still has \$13,500\.00 owed.*produce the conditional waiver/);
  refused(await call('POST', ours(), { invoiceNumber: 'INV-100', kind: 'Signed' }, office), 400, /Conditional.*Unconditional/);
  refused(await call('POST', ours(), { invoiceNumber: 'NOPE', kind: 'Conditional' }, office), 404, /NOPE is not in Progress Billing/);
  refused(await call('POST', ours(), { kind: 'Conditional' }, office), 400, /Choose the invoice/);
  assert.equal((await docs()).length, 0, 'a refused waiver leaves no file'); assert.equal(fs.readdirSync(process.env.UPLOAD_DIR).length, 0);

  const c = await ok(await call('POST', ours(), { invoiceNumber: 'INV-100', kind: 'Conditional' }, office));
  assert.deepEqual([c.kind, c.amount, c.throughDate], ['Conditional', 13500, '2026-11-15']);
  // kept on the project's documents, and listed with the invoice: which, when, by whom
  let d = await docs(); assert.equal(d.length, 1); assert.match(d[0].name, /^Conditional Lien Waiver - Invoice INV-100 - Harbor Suites Fit-Out\.pdf$/); assert.equal(d[0].id, c.documentId); assert.equal(d[0].uploaded_by, 'Fern Office');
  o = await ok(await call('GET', ours(), null, pm));   // the project manager reads the list
  assert.deepEqual(o.waivers.map((w) => [w.invoiceNumber, w.kind, w.amount, w.throughDate, w.by, w.documentId, w.ownerName]), [['INV-100', 'Conditional', 13500, '2026-11-15', 'Fern Office', c.documentId, 'Marlin Holdings LLC']]); assert.ok(o.waivers[0].at);
  const f = await file(`/api/documents/${c.documentId}/file`, pm); assert.equal(f.status, 200); assert.equal(f.type, 'application/pdf'); assert.equal(f.bytes.subarray(0, 5).toString(), '%PDF-'); assert.equal(pdfPages(f.bytes), 1);
  assert.equal((await file(`/api/documents/${c.documentId}/file`, est)).status, 403); assert.equal((await file(`/api/documents/${c.documentId}/file`)).status, 401);
  const t = pdfText(f.bytes);
  if (t) { for (const s of ['CONDITIONAL WAIVER AND RELEASE OF LIEN UPON PROGRESS PAYMENT', 'in consideration of the sum of $13,500.00, hereby waives and releases its lien', 'furnished through November 15, 2026 to Sample Builders on the job of Marlin Holdings LLC to the following property:', 'Harbor Suites Fit-Out', '1 Test Way',
    'does not cover any retention', 'is conditioned on the lienor\'s receipt of the sum stated above', 'DATED on', 'Example Interiors LLC', '(Lienor)', 'By:', 'Based on the form of section 713.20(4), Florida Statutes, with a condition added under section 713.20(7).', 'Invoice # INV-100']) assert.ok(t.includes(s), `the PDF says: ${s}`); assert.ok(!t.includes('. Form of section'), 'the conditional form is not called the statutory form'); }

  // paid in part: still no unconditional waiver. Paid in full on every row: it is produced, with the office's own dates and owner name
  await ok(await call('POST', `/api/projects/${pid}/invoices/${rows[0]}/payments`, { date: '2026-12-01', amount: 9000, kind: 'Payment' }, office));
  await ok(await call('POST', `/api/projects/${pid}/invoices/${rows[1]}/payments`, { date: '2026-12-01', amount: 4000, kind: 'Payment' }, office));
  refused(await call('POST', ours(), { invoiceNumber: 'INV-100', kind: 'Unconditional' }, office), 409, /still has \$500\.00 owed/);
  await ok(await call('POST', `/api/projects/${pid}/invoices/${rows[1]}/payments`, { date: '2026-12-03', amount: 500, kind: 'Payment' }, office));
  refused(await call('POST', ours(), { invoiceNumber: 'INV-100', kind: 'Unconditional', throughDate: '2026-13-40' }, office), 400, /Through Date/);
  const u = await ok(await call('POST', ours(), { invoiceNumber: 'INV-100', kind: 'Unconditional', throughDate: '2026-11-30', dated: '2026-12-04', ownerName: 'Marlin Holdings Two LLC' }, office));
  const ut = pdfText((await file(`/api/documents/${u.documentId}/file`, office)).bytes);
  if (ut) { assert.ok(ut.includes('WAIVER AND RELEASE OF LIEN UPON PROGRESS PAYMENT') && !ut.includes('CONDITIONAL')); assert.ok(!/conditioned/.test(ut), 'nothing is added to the unconditional form'); assert.ok(ut.includes('furnished through November 30, 2026 to Sample Builders on the job of Marlin Holdings Two LLC')); assert.ok(ut.includes('DATED on December 4, 2026.')); assert.ok(ut.includes('Form of section 713.20(4), Florida Statutes.') && !ut.includes('Based on')); }
  madeByUs = u.documentId;
  o = await ok(await call('GET', ours(), null, office)); assert.equal(o.invoices.find((x) => x.number === 'INV-100').paidInFull, true);
  assert.deepEqual(o.waivers.map((w) => w.kind).sort(), ['Conditional', 'Unconditional']); assert.equal((await docs()).length, 2);

  // the waivers follow an invoice whose number is corrected, and stay as a record when a file is deleted from Documents
  await ok(await call('PUT', `/api/projects/${pid}/invoices/${rows[0]}`, { number: 'INV-100A' }, office)); await ok(await call('PUT', `/api/projects/${pid}/invoices/${rows[1]}`, { number: 'INV-100A' }, office));
  o = await ok(await call('GET', ours(), null, office)); assert.deepEqual([...new Set(o.waivers.map((w) => w.invoiceNumber))], ['INV-100A']);
  await ok(await call('DELETE', `/api/documents/${c.documentId}`, null, office));
  o = await ok(await call('GET', ours(), null, office)); assert.equal(o.waivers.length, 2); assert.equal(o.waivers.find((w) => w.kind === 'Conditional').documentId, null);

  // the retainage invoice gets no progress-payment waiver: that form does not cover retention
  await ok(await call('POST', `/api/projects/${pid}/invoices`, { retainageInvoice: true, number: 'RET-1', date: '2026-12-10', payable: 500 }, office));
  assert.equal((await ok(await call('GET', ours(), null, office))).invoices.find((x) => x.number === 'RET-1').retainageInvoice, true);
  refused(await call('POST', ours(), { invoiceNumber: 'RET-1', kind: 'Conditional' }, office), 400, /retainage invoice.*does not cover retention.*final-payment waiver/);
});

test('our waiver from a pay application: only once it is submitted, for its current payment due, through its Period To', async () => {
  const apps = `/api/projects/${pid2}/pay-apps`;
  await ok(await call('GET', apps, null, office));
  const a = await ok(await call('POST', apps, { periodTo: '2026-11-30' }, office));
  await ok(await call('PUT', `${apps}/${a.id}`, { lines: [{ lineId: a.lines[0].id, percent: 40 }] }, office));
  refused(await call('POST', ours(pid2), { payApplicationId: a.id, kind: 'Conditional' }, office), 409, /no invoice yet\. Mark it Submitted first/);
  const s = await ok(await call('POST', `${apps}/${a.id}/submit`, { invoiceNumber: 'PA-1', invoiceDate: '2026-12-02' }, office));
  const o = await ok(await call('GET', ours(pid2), null, office)), i = o.invoices[0];
  assert.deepEqual([i.number, i.payApplication, i.payApplicationId, i.throughDate, i.amount], ['PA-1', 1, a.id, '2026-11-30', s.figures.currentPaymentDue]);
  const w = await ok(await call('POST', ours(pid2), { payApplicationId: a.id, kind: 'Conditional' }, office));
  assert.deepEqual([w.invoiceNumber, w.amount, w.throughDate], ['PA-1', 4000, '2026-11-30']);
  const listed = (await ok(await call('GET', ours(pid2), null, office))).waivers; assert.equal(listed.length, 1); assert.equal(listed[0].payApplicationId, a.id);
  const t = pdfText((await file(`/api/documents/${w.documentId}/file`, office)).bytes);
  if (t) { assert.ok(t.includes('the sum of $4,000.00')); assert.ok(t.includes('furnished through November 30, 2026')); assert.ok(t.includes('Invoice # PA-1, Application For Payment No. 1')); assert.ok(t.includes('Old Mill Tenant Work')); }
  refused(await call('POST', ours(pid2), { payApplicationId: a.id, kind: 'Unconditional' }, office), 409, /still has \$4,000\.00 owed/);
  refused(await call('POST', ours(pid), { payApplicationId: a.id, kind: 'Conditional' }, office), 409, /no invoice yet/);   // another project's application is not found among this project's invoices
  assert.equal((await ok(await call('GET', ours(pid2), null, office))).waivers.length, 1);
  appOther = a.id;
});

test('reopening a pay application that has lien waivers: the owner is asked first, and the waivers never pass to the invoice that takes the number next', async () => {
  const apps = `/api/projects/${pid2}/pay-apps`, u = `${apps}/${appOther}`;
  refused(await call('POST', `${u}/reopen`, {}, owner), 409, /^A lien waiver for \$4,000\.00 was already produced for Invoice PA-1 and may be with the general contractor\. Reopening removes that invoice; the waiver stays listed, marked as made for an earlier version of it\. Reopen anyway\?$/);
  refused(await call('POST', `${u}/reopen`, { confirmWaivers: 'yes' }, owner), 409, /Reopen anyway/);
  let o = await ok(await call('GET', ours(pid2), null, office)); assert.equal(o.invoices.length, 1, 'nothing was reopened'); assert.equal(o.waivers[0].superseded, false);
  assert.equal((await ok(await call('POST', `${u}/reopen`, { confirmWaivers: true }, owner))).status, 'Draft');
  o = await ok(await call('GET', ours(pid2), null, office)); assert.equal(o.invoices.length, 0); assert.deepEqual(o.waivers.map((w) => [w.invoiceNumber, w.superseded, w.amount]), [['PA-1', true, 4000]]);
  // submitted again under the same number, for another amount: the earlier waiver is listed as made for the earlier version, and a new one is produced
  const d = await ok(await call('GET', u, null, office)); await ok(await call('PUT', u, { lines: [{ lineId: d.lines[0].id, percent: 50 }] }, office));
  await ok(await call('POST', `${u}/submit`, { invoiceNumber: 'PA-1', invoiceDate: '2026-12-05' }, office));
  const w = await ok(await call('POST', ours(pid2), { payApplicationId: appOther, kind: 'Conditional' }, office)); assert.equal(w.amount, 5000);
  o = await ok(await call('GET', ours(pid2), null, office)); assert.equal(o.invoices[0].amount, 5000);
  assert.deepEqual(o.waivers.map((x) => [x.amount, x.superseded, x.stale]).sort((a, b) => a[0] - b[0]), [[4000, true, false], [5000, false, false]]);
  // the same for an invoice typed in by hand: deleted, and its number used again
  const [pt] = await q('SELECT id FROM project_trades WHERE project_id=$1', [pid2]);
  const first = (await ok(await call('POST', `/api/projects/${pid2}/invoices`, { projectTradeId: pt.id, number: 'TMP-1', date: '2026-12-06', payable: 300 }, office))).id;
  await ok(await call('POST', ours(pid2), { invoiceNumber: 'TMP-1', kind: 'Conditional' }, office)); await ok(await call('DELETE', `/api/projects/${pid2}/invoices/${first}`, null, office));
  await ok(await call('POST', `/api/projects/${pid2}/invoices`, { projectTradeId: pt.id, number: 'TMP-1', date: '2026-12-07', payable: 300 }, office));
  o = await ok(await call('GET', ours(pid2), null, office)); assert.deepEqual(o.waivers.filter((x) => x.invoiceNumber === 'TMP-1').map((x) => [x.amount, x.superseded]), [[300, true]], 'the same amount, and still not the new invoice\'s waiver');
});

test('a waiver says what changed since it was produced: the payment behind an unconditional one was removed, or the invoice asks for another amount', async () => {
  const rows = (await ok(await call('GET', `/api/projects/${pid}/billing`, null, office))).filter((i) => i.number === 'INV-100A'), small = rows.find((r) => r.payable === 4500), last = small.payments.find((x) => x.amount === 500);
  let o = await ok(await call('GET', ours(), null, office)); assert.deepEqual(o.waivers.map((w) => [w.kind, w.paymentRemoved, w.stale, w.superseded]).sort(), [['Conditional', false, false, false], ['Unconditional', false, false, false]]);
  await ok(await call('DELETE', `/api/projects/${pid}/invoices/${small.id}/payments/${last.id}`, null, office));
  o = await ok(await call('GET', ours(), null, pm)); const un = o.waivers.find((w) => w.kind === 'Unconditional');
  assert.deepEqual([un.paymentRemoved, un.owedNow, un.stale], [true, 500, false]); assert.equal(o.waivers.find((w) => w.kind === 'Conditional').paymentRemoved, false, 'a conditional waiver never said the money had arrived');
  await ok(await call('PUT', `/api/projects/${pid}/invoices/${small.id}`, { payable: 4600 }, office));
  o = await ok(await call('GET', ours(), null, office)); assert.deepEqual(o.waivers.map((w) => [w.amount, w.stale]), [[13500, true], [13500, true]]); assert.equal(o.invoices.find((x) => x.number === 'INV-100A').amount, 13600);
});

test('a subcontractor\'s waiver per payment: upload the signed one, or Not Required with a reason; a missing one warns and never blocks', async () => {
  const pay = `/api/projects/${pid}/sub-payments`;
  let v = await costs(); assert.equal(v.waiverWarning, null, 'no payment yet, nothing to warn about'); assert.equal(v.lastPayment, null);
  // the owner pays the first bill in part: that payment now has no waiver on file
  await ok(await call('POST', `/api/projects/${pid}/sub-bills/${billA}/payments`, { date: '2026-11-05', amount: 1500 }, owner));
  v = await costs(); const first = payments(v)[0]; assert.equal(first.waiver, null);
  assert.match(v.waiverWarning, /^No lien waiver is on file for the last payment to Atlas Finishes on this project: \$1,500\.00 paid on November 5, 2026 \(bill B-1\)\./); assert.match(v.waiverWarning, /reminder only: the payment is not stopped\.$/);
  assert.equal((await costs(pm)).waiverWarning, v.waiverWarning, 'whoever reads the costs sees it');

  // requested, approved and recorded with the waiver still missing: every step shows the reminder, and every step goes through
  const reqId = (await ok(await call('POST', `/api/projects/${pid}/sub-bills/${billA}/payment-requests`, { amount: 1000, note: 'progress' }, office))).id;
  const row = async () => (await ok(await call('GET', '/api/payment-requests', null, owner))).find((r) => r.id === reqId);
  assert.equal((await row()).waiverWarning, v.waiverWarning);
  await ok(await call('POST', `/api/payment-requests/${reqId}/approve`, {}, owner)); assert.equal((await row()).waiverWarning, v.waiverWarning);
  await ok(await call('POST', `/api/payment-requests/${reqId}/pay`, { date: '2026-11-25', reference: 'CHK 1001' }, office));
  assert.equal((await row()).waiverWarning, undefined, 'a paid request no longer asks');
  v = await costs(); const [p1, p2] = payments(v); assert.deepEqual([p1.amount, p2.amount], [1500, 1000]);
  assert.match(v.waiverWarning, /\$1,000\.00 paid on November 25, 2026 \(bill B-1\)/, 'the reminder is about the latest payment');

  // the upload goes through the platform's checks: the type, and that the contents are that type
  refused(await send(`${pay}/${p2.id}/waiver`, 'waiver.txt', Buffer.from('signed'), office), 400, /PDF, or as a PNG or JPG/);
  refused(await send(`${pay}/${p2.id}/waiver`, 'waiver.pdf', Buffer.from('not a pdf at all'), office), 400, /contents do not match/);
  refused(await send(`${pay}/${p2.id}/waiver`, 'waiver.pdf', Buffer.alloc(0), office), 400, /empty/);
  refused(await send(`${pay}/00000000-0000-0000-0000-000000000000/waiver`, 'waiver.pdf', signed(1), office), 404, /Payment not found/);
  refused(await send(`/api/projects/${pid2}/sub-payments/${p2.id}/waiver`, 'waiver.pdf', signed(1), office), 404, /Payment not found/);   // a payment of another project
  refused(await call('PUT', `/api/projects/${pid2}/sub-payments/${p2.id}/waiver`, { reason: 'Not needed' }, office), 404, /Payment not found/); refused(await call('DELETE', `/api/projects/${pid2}/sub-payments/${p2.id}/waiver`, null, office), 404, /Payment not found/);
  refused(await send(`${pay}/${p2.id}/waiver`, 'waiver.png', Buffer.from('<html><body>not a picture</body></html>'), office), 400, /contents do not match/);
  refused(await send(`${pay}/${p2.id}/waiver`, 'waiver.jpg', signed(1), office), 400, /contents do not match/);
  const big = await send(`${pay}/${p2.id}/waiver`, 'waiver.pdf', Buffer.concat([signed(1), Buffer.alloc(25 * 1024 * 1024)]), office);   // one byte over the platform's 25 MB limit and more
  refused(big, 413, /too large \(limit 25 MB\)/); assert.equal(payments(await costs())[1].waiver, null, 'nothing was filed by any of these');
  const before = (await docs()).length;
  const up = await ok(await send(`${pay}/${p2.id}/waiver`, 'waiver.pdf', signed(1), office)); assert.equal(up.status, 'On File');
  v = await costs(); const w2 = payments(v)[1].waiver; assert.deepEqual([w2.status, w2.documentId, w2.by], ['On File', up.documentId, 'Fern Office']); assert.equal(v.waiverWarning, null, 'the latest payment has its waiver: no reminder');
  const d = (await docs()).find((x) => x.id === up.documentId); assert.equal(d.name, 'Signed Lien Waiver - Atlas Finishes - Payment Of 2026-11-25.pdf'); assert.equal((await docs()).length, before + 1);
  assert.equal((await file(`/api/documents/${up.documentId}/file`, pm)).status, 200);
  // a project manager on the project reads Costs & Payables, so they see the waiver, who filed it and may open it; nobody off the project does
  const seen = payments(await costs(pm))[1].waiver; assert.deepEqual([seen.status, seen.documentId, seen.by], ['On File', up.documentId, 'Fern Office']);
  for (const c of [pmOther, est]) { refused(await call('GET', `/api/projects/${pid}/costs`, null, c), 403); assert.equal((await file(`/api/documents/${up.documentId}/file`, c)).status, 403); }

  // Not Required needs its reason; a new upload replaces what was there, and the replaced file is not left behind
  refused(await call('PUT', `${pay}/${p1.id}/waiver`, { reason: '  ' }, office), 400, /Reason is required/);
  await ok(await call('PUT', `${pay}/${p1.id}/waiver`, { reason: 'Credit for materials we supplied; no money was paid' }, office));
  assert.deepEqual((({ status, reason, documentId }) => [status, reason, documentId])(payments(await costs())[0].waiver), ['Not Required', 'Credit for materials we supplied; no money was paid', null]);
  const again = await ok(await send(`${pay}/${p2.id}/waiver`, 'waiver-rescanned.pdf', signed(2), office)); assert.notEqual(again.documentId, up.documentId);
  assert.equal((await docs()).length, before + 1); assert.equal((await file(`/api/documents/${up.documentId}/file`, office)).status, 404);
  // taking it off: the payment is missing its waiver again, the file is gone, and the reminder is back
  await ok(await call('DELETE', `${pay}/${p2.id}/waiver`, null, office)); refused(await call('DELETE', `${pay}/${p2.id}/waiver`, null, office), 404, /no waiver on file/);
  v = await costs(); assert.equal(payments(v)[1].waiver, null); assert.equal((await docs()).length, before); assert.match(v.waiverWarning, /\$1,000\.00 paid on November 25, 2026/);
  // deleting the file from Documents takes the "on file" away with it
  const third = await ok(await send(`${pay}/${p2.id}/waiver`, 'waiver.pdf', signed(3), office)); await ok(await call('DELETE', `/api/documents/${third.documentId}`, null, office));
  assert.equal(payments(await costs())[1].waiver, null);

  // a corrected payment keeps its waiver; a deleted payment takes it along
  const kept = await ok(await send(`${pay}/${p2.id}/waiver`, 'waiver.pdf', signed(4), office));
  const moved = await ok(await call('PUT', `${pay}/${p2.id}`, { date: '2026-11-26', amount: 1000 }, owner)); assert.notEqual(moved.id, p2.id);
  v = await costs(); const fixed = payments(v).find((p) => p.id === moved.id); assert.deepEqual([fixed.date, fixed.waiver.status, fixed.waiver.documentId], ['2026-11-26', 'On File', kept.documentId]);
  await ok(await call('DELETE', `${pay}/${moved.id}`, null, owner));
  assert.equal((await q('SELECT count(*)::int AS n FROM sub_payment_waivers WHERE sub_payment_id=$1', [moved.id]))[0].n, 0);
  v = await costs(); assert.equal(payments(v).length, 1); assert.equal(v.waiverWarning, null, 'the payment left is marked Not Required');
});

test('taking a subcontractor\'s waiver off a payment never deletes a document the upload did not save', async () => {
  const pay = `/api/projects/${pid}/sub-payments`, has = async (id) => (await docs()).some((d) => d.id === id);
  await ok(await call('POST', `/api/projects/${pid}/sub-bills/${billB}/payments`, { date: '2026-12-02', amount: 500 }, owner));
  const [pA, pB] = payments(await costs()); assert.equal(pB.amount, 500);
  // the signed waiver was filed on the Documents tab first, then the same file is attached to the payment
  const filed = await ok(await send(`/api/documents/upload?category=${encodeURIComponent('Lien Waiver')}&projectId=${pid}&name=${encodeURIComponent('Atlas waiver, filed by hand')}`, 'filed.pdf', signed(20), office));
  const att = await ok(await send(`${pay}/${pB.id}/waiver`, 'the-same-file.pdf', signed(20), office)); assert.equal(att.documentId, filed.id, 'the saved file is used, not kept twice');
  assert.equal((await ok(await call('DELETE', `${pay}/${pB.id}/waiver`, null, office))).fileKept, true); assert.equal(await has(filed.id), true, 'Remove leaves the Documents entry');
  assert.equal((await file(`/api/documents/${filed.id}/file`, office)).status, 200);
  // Replace and Not Required leave it too; the file the replacement saved is the upload's own and does go
  await ok(await send(`${pay}/${pB.id}/waiver`, 'the-same-file.pdf', signed(20), office));
  const newer = await ok(await send(`${pay}/${pB.id}/waiver`, 'rescanned.pdf', signed(21), office)); assert.equal(await has(filed.id), true);
  await ok(await call('PUT', `${pay}/${pB.id}/waiver`, { reason: 'Materials only' }, office)); assert.equal(await has(filed.id), true); assert.equal(await has(newer.documentId), false);
  // one of our own waivers to the GC is not a subcontractor's signed waiver, and is never attached (so never deleted from here)
  const ourPdf = (await file(`/api/documents/${madeByUs}/file`, office)).bytes;
  refused(await send(`${pay}/${pB.id}/waiver`, 'ours.pdf', ourPdf, office), 409, /one of our own lien waivers to the general contractor/); assert.equal(await has(madeByUs), true);
  // one signed paper filed against two payments: it stays while either points at it, and goes with the last
  const one = await ok(await send(`${pay}/${pB.id}/waiver`, 'both.pdf', signed(22), office)), two = await ok(await send(`${pay}/${pA.id}/waiver`, 'both-again.pdf', signed(22), office)); assert.equal(two.documentId, one.documentId);
  await ok(await call('DELETE', `${pay}/${pB.id}/waiver`, null, office)); assert.equal(await has(one.documentId), true);
  assert.equal((await ok(await call('DELETE', `${pay}/${pA.id}/waiver`, null, office))).fileKept, false); assert.equal(await has(one.documentId), false);
  const o = await ok(await call('GET', ours(), null, office)); assert.equal(o.waivers.find((w) => w.kind === 'Unconditional').documentId, madeByUs, 'our own waiver still has its file');
});

test('the blank form to send a subcontractor: the sub as lienor, our company as customer; it is not kept', async () => {
  const form = `/api/projects/${pid}/commitments/${com}/waiver-form`, before = (await docs()).length;
  const f = await file(`${form}?kind=Unconditional&amount=2500&through=2026-11-30&owner=${encodeURIComponent('Marlin Holdings LLC')}`, office);
  assert.equal(f.status, 200); assert.equal(f.type, 'application/pdf'); assert.equal(pdfPages(f.bytes), 1);
  const t = pdfText(f.bytes);
  if (t) { for (const s of ['WAIVER AND RELEASE OF LIEN UPON PROGRESS PAYMENT', 'the sum of $2,500.00', 'furnished through November 30, 2026 to Example Interiors LLC on the job of Marlin Holdings LLC to the following property:', 'Harbor Suites Fit-Out', 'Atlas Finishes', 'DATED on ____']) assert.ok(t.includes(s), `the form says: ${s}`); assert.ok(!t.includes('CONDITIONAL')); }
  const c = pdfText((await file(`${form}?kind=Conditional&amount=2500&through=2026-11-30`, office)).bytes); if (c) { assert.ok(c.includes('CONDITIONAL WAIVER AND RELEASE OF LIEN UPON PROGRESS PAYMENT')); assert.ok(c.includes('on the job of Marlin Holdings LLC'), 'the owner comes from the project when none is typed'); }
  assert.equal((await docs()).length, before, 'a blank form is not kept');
  refused(await call('GET', `${form}?kind=Conditional&through=2026-11-30`, null, office), 400, /Amount is required/); refused(await call('GET', `${form}?kind=Conditional&amount=0&through=2026-11-30`, null, office), 400, /greater than zero/);
  refused(await call('GET', `${form}?kind=Conditional&amount=10`, null, office), 400, /Through Date is required/); refused(await call('GET', `${form}?amount=10&through=2026-11-30`, null, office), 400, /Choose the waiver/);
  refused(await call('GET', `/api/projects/${pid2}/commitments/${com}/waiver-form?kind=Conditional&amount=10&through=2026-11-30`, null, office), 404, /Subcontract not found/);
});
