// Compliance, Vendor Balances: payments to a vendor (applied oldest bill first, the rest kept as credit), the monthly statement reminder,
// and reconciling an uploaded statement line by line. Also the detailed vendor reports and the Admin Help pages.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
process.env.UPLOAD_DIR = '/tmp/byother-test-uploads';
delete process.env.ANTHROPIC_API_KEY;   // statements are read by hand here: the AI is not connected
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const va = await import('../server/vendorAccounts.js');

let base, owner, asst, pm, pid, demo, acme;
before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, r] of [['owner@x.net', 'Super Admin'], ['asst@x.net', 'Exec Assistant'], ['pm@x.net', 'Project Manager']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$1,$2,$3)', [e, r, h]);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
});
after(async () => { server.close(); await pool.end(); });
async function call(method, path, body, cookie) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); return { status: res.status, body: t ? JSON.parse(t) : null };
}
const login = async (email) => { const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) }); return r.headers.get('set-cookie').split(';')[0]; };
const upload = async (path, bytes, name, cookie) => { const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name), cookie }, body: bytes }); const t = await r.text(); return { status: r.status, body: t ? JSON.parse(t) : null }; };
let pdfN = 0; const mkPdf = () => Buffer.from(`%PDF-1.4\n% statement ${Date.now()} ${++pdfN}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF`);
const openOf = async (ref) => { const [r] = await q(`SELECT si.total::float8 - COALESCE((SELECT SUM(amount) FROM supplier_payments WHERE supplier_invoice_id=si.id),0)::float8 AS open FROM supplier_invoices si WHERE reference=$1`, [ref]); return Math.round(r.open * 100) / 100; };
const balances = async () => (await call('GET', '/api/compliance/vendor-balances', null, asst)).body.vendors.find((v) => v.id === acme);
const receipt = (reference, date, amount, where = { projectId: pid, projectTradeId: demo }) => call('POST', '/api/receipts', { supplierId: acme, reference, date, lines: [{ description: 'Studs', amount, itemKind: 'Materials', ...where }] }, asst);

test('setup: a project, and a vendor with a credit limit and a statement day', async () => {
  owner = await login('owner@x.net'); asst = await login('asst@x.net'); pm = await login('pm@x.net');
  const t1 = (await call('POST', '/api/admin/trades', { name: 'Demolition' }, asst)).body.id, gc = (await call('POST', '/api/admin/gcs', { name: 'CW Hayes' }, asst)).body.id;
  pid = (await call('POST', '/api/projects', { name: 'Burlington - Ocala, FL', gcId: gc, client: 'C', address: 'A', trades: [{ tradeId: t1, amount: 50000 }] }, asst)).body.id;
  demo = (await call('GET', `/api/projects/${pid}`, null, asst)).body.trades[0].id;
  assert.equal((await call('POST', '/api/admin/suppliers', { name: 'Acme Supply', provider_type: 'Materials', credit_limit: 250, statement_day: 40 }, asst)).status, 400);   // not a day of the month
  acme = (await call('POST', '/api/admin/suppliers', { name: 'Acme Supply', provider_type: 'Materials', credit_limit: 250, statement_day: 5 }, asst)).body.id;
  assert.equal((await call('GET', '/api/admin/suppliers', null, asst)).body.find((s) => s.id === acme).statement_day, 5);
  assert.equal((await receipt('A-100', '2026-11-01', 100)).status, 200);
  assert.equal((await receipt('A-200', '2026-11-10', 200, { projectId: null, overheadCategory: 'Other' })).status, 200);
});

test('vendor balances: the summary is the credit limit and current balance, by project inside', async () => {
  const v = await balances();
  assert.equal(v.balance, 300); assert.equal(v.creditLimit, 250); assert.ok(v.overLimit); assert.equal(v.credit, 0); assert.equal(v.statementDay, 5);
  for (const gone of ['available', 'oldestOpen', 'open']) assert.ok(!(gone in v), `${gone} is no longer sent`);
  assert.deepEqual(v.byProject.map((w) => [w.name, w.owed]).sort(), [['Burlington - Ocala, FL', 100], ['General', 200]]);
});

test('a payment pays the oldest bills first, and what is left is a credit applied to the next bill', async () => {
  assert.equal((await call('POST', `/api/vendors/${acme}/payments`, { date: '2026-12-01', amount: 150, method: 'Check', reference: '1001' }, pm)).status, 403);   // not for project managers
  assert.equal((await call('POST', `/api/vendors/${acme}/payments`, { date: '2026-12-01', amount: 0 }, asst)).status, 400);
  assert.equal((await call('POST', `/api/vendors/${acme}/payments`, { date: '2026-12-01', amount: 10, method: 'Wire' }, asst)).status, 400);
  const p1 = await call('POST', `/api/vendors/${acme}/payments`, { date: '2026-12-01', amount: 150, method: 'Check', reference: '1001' }, asst);
  assert.equal(p1.status, 200); assert.deepEqual([p1.body.applied, p1.body.credit], [150, 0]);
  assert.deepEqual([await openOf('A-100'), await openOf('A-200')], [0, 150]);
  const p2 = await call('POST', `/api/vendors/${acme}/payments`, { date: '2026-12-02', amount: 300, method: 'ACH' }, asst);
  assert.deepEqual([p2.body.applied, p2.body.credit], [150, 150]);
  let v = await balances(); assert.deepEqual([v.owed, v.credit, v.balance, v.overLimit], [0, 150, -150, false]);
  // a new bill is paid from the credit as soon as it is entered
  assert.equal((await receipt('A-300', '2026-12-03', 80)).status, 200);
  assert.equal(await openOf('A-300'), 0);
  v = await balances(); assert.deepEqual([v.credit, v.balance], [70, -70]);
  assert.equal(v.payments.length, 2); assert.equal(v.payments[0].credit, 70);
  // deleting the first payment opens its bills again, and the remaining credit pays them down (owner or Sub Admin only)
  assert.equal((await call('DELETE', `/api/vendor-payments/${p1.body.id}`, null, asst)).status, 403);
  assert.equal((await call('DELETE', `/api/vendor-payments/${p1.body.id}`, null, owner)).status, 200);
  v = await balances(); assert.deepEqual([v.credit, v.owed, v.balance], [0, 80, 80]);
  assert.deepEqual([await openOf('A-100'), await openOf('A-200')], [30, 50]);   // the 70 credit went to the oldest bill
});

test('statement reminder: the closing day sets the cycle; it goes to the Exec Assistant and the Sub Admin, weekly, until the statement is uploaded', async () => {
  assert.equal(va.lastClose(5, '2026-12-08'), '2026-12-05'); assert.equal(va.lastClose(5, '2026-12-04'), '2026-11-05');
  assert.equal(va.lastClose(31, '2027-02-28'), '2027-02-28'); assert.equal(va.lastClose(31, '2027-03-15'), '2027-02-28'); assert.equal(va.lastClose(20, '2027-01-10'), '2026-12-20');
  assert.deepEqual(await va.statementsDue('2026-12-06'), [{ id: acme, name: 'Acme Supply', closeDate: '2026-11-05', dueSince: '2026-11-07' }]);   // Dec 5 cycle not due until Dec 7; the Nov one is
  assert.equal((await va.statementsDue('2026-12-08'))[0].closeDate, '2026-12-05');
  // the person doing the executive assistant's work holds the Sub Admin role: both roles are reminded, the owner is not
  await q(`INSERT INTO app_users(email,name,role,password_hash) VALUES ('subadmin@x.net','subadmin@x.net','Sub Admin','x')`);
  const r = await va.statementReminders('2026-12-08'); assert.deepEqual(r, { due: 1, sent: 2 });
  const got = await q(`SELECT u.role, n.title, n.link FROM notifications n JOIN app_users u ON u.id=n.user_id WHERE n.kind='statement' ORDER BY u.role`);
  assert.deepEqual(got.map((x) => [x.role, x.title, x.link]), [['Exec Assistant', 'Upload the Acme Supply statement', '#/compliance'], ['Sub Admin', 'Upload the Acme Supply statement', '#/compliance']]);
  assert.equal((await va.statementReminders('2026-12-10')).sent, 0);   // same week: no repeat
  assert.equal((await va.statementReminders('2026-12-14')).sent, 2);   // a week later: reminded again
  // with no Exec Assistant, the Sub Admin alone is reminded (still not the owner)
  await q(`UPDATE app_users SET active=false WHERE role='Exec Assistant'`);
  assert.equal((await va.statementReminders('2026-12-21')).sent, 1);
  assert.equal((await q(`SELECT 1 FROM notifications n JOIN app_users u ON u.id=n.user_id WHERE n.kind='statement' AND u.role='Super Admin'`)).length, 0);
  // the only Sub Admin has Compliance switched off: that person is not told (the alert opens Compliance) and the owner is
  await q(`UPDATE app_users SET access='{"areas":["projects","reports"]}' WHERE role='Sub Admin'`);
  const subBefore = (await q(`SELECT 1 FROM notifications n JOIN app_users u ON u.id=n.user_id WHERE n.kind='statement' AND u.role='Sub Admin'`)).length;
  assert.equal((await va.statementReminders('2026-12-28')).sent, 1);
  assert.equal((await q(`SELECT 1 FROM notifications n JOIN app_users u ON u.id=n.user_id WHERE n.kind='statement' AND u.role='Sub Admin'`)).length, subBefore);
  assert.equal((await q(`SELECT 1 FROM notifications n JOIN app_users u ON u.id=n.user_id WHERE n.kind='statement' AND u.role='Super Admin'`)).length, 1);
  // with nobody in either role, the owner is reminded
  await q(`UPDATE app_users SET active=false WHERE role='Sub Admin'`);
  assert.equal((await va.statementReminders('2027-01-04')).sent, 1);
  assert.equal((await q(`SELECT 1 FROM notifications n JOIN app_users u ON u.id=n.user_id WHERE n.kind='statement' AND u.role='Super Admin'`)).length, 2);
  await q(`UPDATE app_users SET active=true WHERE role='Exec Assistant'`); await q(`DELETE FROM notifications WHERE user_id IN (SELECT id FROM app_users WHERE role='Sub Admin')`); await q(`DELETE FROM app_users WHERE role='Sub Admin'`);   // the tests below run with the people they started with
  assert.ok((await balances()).statementDue);
});

let stmt;
test('upload a statement: saved even without the AI; lines are matched to bills and payments', async () => {
  assert.equal((await upload(`/api/vendors/${acme}/statements?statementDate=2026-12-05&closingBalance=330`, mkPdf(), 'acme-dec.pdf', pm)).status, 403);
  const up = await upload(`/api/vendors/${acme}/statements?statementDate=2026-12-05&closingBalance=330`, mkPdf(), 'acme-dec.pdf', asst);
  assert.equal(up.status, 200); assert.match(up.body.aiError, /AI is not connected/); assert.equal(up.body.lines.length, 0);
  stmt = up.body.id;
  assert.deepEqual(await va.statementsDue('2026-12-08'), []);   // this cycle's statement is in: no more reminders
  const d = (await call('POST', `/api/vendor-statements/${stmt}/lines`, { lines: [
    { kind: 'Charge', date: '2026-11-01', reference: '00A-100', amount: 100 },          // same number (punctuation and leading zeros ignored)
    { kind: 'Charge', date: '2026-11-12', reference: 'INV 77', amount: 200 },           // no such number: same amount within 7 days of A-200
    { kind: 'Charge', date: '2026-11-20', reference: 'A-400', amount: 250, description: 'Track', jobHint: 'Burlington Ocala' },   // not entered yet
    { kind: 'Finance Charge', date: '2026-12-05', amount: 4.5 },
    { kind: 'Payment', date: '2026-12-03', reference: 'ACH', amount: 300 },            // the ACH payment above
    { kind: 'Payment', date: '2026-11-15', amount: 75 },                               // not entered
    { kind: 'Credit', date: '2026-11-18', reference: 'CM-9', amount: 20 },
  ] }, asst)).body;
  assert.deepEqual(d.lines.map((l) => [l.reference, l.status, l.bill?.reference ?? (l.payment ? 'payment' : null)]), [
    ['00A-100', 'Matched', 'A-100'], ['INV 77', 'Matched', 'A-200'], ['A-400', 'Open', null], [null, 'Open', null], ['ACH', 'Matched', 'payment'], [null, 'Open', null], ['CM-9', 'Open', null]]);
  assert.equal(d.open, 4); assert.deepEqual([d.platformBalance, d.difference], [80, 250]);   // billed 380 by Dec 5, less the 300 payment
});

test('reconcile: add a charge as a bill on a project and trade, record a payment, explain a credit; the balances follow', async () => {
  let d = (await call('GET', `/api/vendor-statements/${stmt}`, null, asst)).body;
  const line = (ref, kind) => d.lines.find((l) => l.reference === ref && (!kind || l.kind === kind));
  const charge = line('A-400'), fin = d.lines.find((l) => l.kind === 'Finance Charge'), pay = d.lines.find((l) => l.kind === 'Payment' && l.status === 'Open'), credit = line('CM-9');
  assert.equal((await call('POST', `/api/vendor-statement-lines/${credit.id}`, { action: 'bill', overheadCategory: 'Other' }, asst)).status, 400);   // a credit is not a bill
  assert.equal((await call('POST', `/api/vendor-statement-lines/${charge.id}`, { action: 'bill', projectId: pid, projectTradeId: demo, itemKind: 'Materials' }, asst)).status, 200);
  assert.equal((await call('POST', `/api/vendor-statement-lines/${charge.id}`, { action: 'explain', note: 'x' }, asst)).status, 400);   // a done line is opened again first
  assert.equal((await call('POST', `/api/vendor-statement-lines/${charge.id}`, { action: 'reopen' }, asst)).status, 400);   // it made a bill: delete the bill first
  const [bill] = await q(`SELECT si.source, si.total::float8 AS total, sa.project_id, sa.project_trade_id FROM supplier_invoices si JOIN supplier_allocations sa ON sa.supplier_invoice_id=si.id WHERE si.reference='A-400'`);
  assert.deepEqual([bill.source, bill.total, bill.project_id, bill.project_trade_id], ['Statement', 250, pid, demo]);
  assert.equal((await call('POST', `/api/vendor-statement-lines/${fin.id}`, { action: 'bill', overheadCategory: 'Other' }, asst)).status, 200);
  assert.equal((await call('POST', `/api/vendor-statement-lines/${pay.id}`, { action: 'payment', method: 'Card' }, asst)).status, 200);
  assert.equal((await call('POST', `/api/vendor-statement-lines/${credit.id}`, { action: 'explain', note: '' }, asst)).status, 400);
  assert.equal((await call('POST', `/api/vendor-statement-lines/${credit.id}`, { action: 'explain', note: 'Return netted into A-200.' }, asst)).status, 200);
  d = (await call('GET', `/api/vendor-statements/${stmt}`, null, asst)).body;
  assert.equal(d.open, 0);
  assert.deepEqual(d.lines.map((l) => l.status), ['Matched', 'Matched', 'Added', 'Added', 'Matched', 'Added', 'Explained']);
  const v = await balances();
  assert.equal(v.owed, r(80 + 250 + 4.5 - 75)); assert.equal(v.balance, v.owed);
  assert.equal(v.statements[0].open, 0); assert.equal(v.byProject.find((w) => w.name === 'Burlington - Ocala, FL').billed, 430);
  // an explained line can be opened again
  assert.equal((await call('POST', `/api/vendor-statement-lines/${credit.id}`, { action: 'reopen' }, asst)).status, 200);
  assert.equal((await call('GET', `/api/vendor-statements/${stmt}`, null, asst)).body.open, 1);
  // a matched bill that is later deleted shows the line as not matched again
  const [a100] = await q(`SELECT id FROM supplier_invoices WHERE reference='A-100'`);
  assert.equal((await call('DELETE', `/api/supplier-invoices/${a100.id}`, null, owner)).status, 200);
  d = (await call('GET', `/api/vendor-statements/${stmt}`, null, asst)).body;
  assert.equal(d.lines[0].status, 'Open'); assert.equal(d.open, 2);
  assert.equal((await balances()).credit, 0);   // what the payments had put on A-100 went to the other open bills
  // the same file twice is refused for the vendor
  const same = mkPdf();
  assert.equal((await upload(`/api/vendors/${acme}/statements?statementDate=2027-01-05`, same, 'jan.pdf', asst)).status, 200);
  assert.equal((await upload(`/api/vendors/${acme}/statements?statementDate=2027-01-05`, same, 'jan.pdf', asst)).status, 409);
});
const r = (n) => Math.round(n * 100) / 100;

test('detailed reports: vendor balances by project, payments and statement lines', async () => {
  const run = async (source) => (await call('POST', '/api/reports/run', { source }, asst)).body;
  const byProject = await run('vendor_projects');
  assert.ok(byProject.rows.some((x) => x.vendor === 'Acme Supply' && x.project === 'General' && x.state === 'General'));
  const pays = await run('vendor_payments');
  assert.deepEqual(pays.rows.map((x) => [x.amount, x.method]).sort(), [[300, 'ACH'], [75, 'Card']]);
  const lines = await run('vendor_statement_lines');
  assert.ok(lines.rows.some((x) => x.kind === 'Credit' && x.amount === -20 && x.status === 'Not matched'));
  assert.equal((await call('POST', '/api/reports/run', { source: 'vendor_payments' }, pm)).status, 403);   // not for project managers
  const { presets } = (await call('GET', '/api/reports/sources', null, asst)).body;
  assert.ok(presets.some((p) => p.name === 'Statement lines not matched yet'));
});

test('review fixes: stuck and double-counted lines, payment shares in the bill edit form, credit on every bill path', async () => {
  // a line that recorded a payment cannot be opened again (that would record the payment twice); deleting the payment opens it
  let d = (await call('GET', `/api/vendor-statements/${stmt}`, null, asst)).body;
  const payLine = d.lines.find((l) => l.kind === 'Payment' && l.status === 'Added');
  assert.equal((await call('POST', `/api/vendor-statement-lines/${payLine.id}`, { action: 'reopen' }, asst)).status, 400);
  const [vp75] = await q(`SELECT id FROM vendor_payments WHERE amount=75`);
  assert.equal((await call('DELETE', `/api/vendor-payments/${vp75.id}`, null, owner)).status, 200);
  d = (await call('GET', `/api/vendor-statements/${stmt}`, null, asst)).body;
  assert.equal(d.lines.find((l) => l.id === payLine.id).status, 'Open');
  // a payment line can be matched by hand to a payment already entered (posted by the vendor more than 7 days later)
  const [p300] = await q(`SELECT id FROM vendor_payments WHERE amount=300`);
  assert.ok(d.payments.some((p) => p.vendorPaymentId === p300.id));
  assert.equal((await call('POST', `/api/vendor-statement-lines/${payLine.id}`, { action: 'match', vendorPaymentId: 'not-a-uuid' }, asst)).status, 400);
  assert.equal((await call('POST', `/api/vendor-statement-lines/${payLine.id}`, { action: 'match', vendorPaymentId: p300.id, note: 'Posted late' }, asst)).status, 200);
  // a line whose added bill was deleted is open again and can be resolved again (not stuck)
  d = (await call('GET', `/api/vendor-statements/${stmt}`, null, asst)).body;
  const fin = d.lines.find((l) => l.kind === 'Finance Charge');
  assert.equal((await call('DELETE', `/api/supplier-invoices/${fin.bill.id}`, null, owner)).status, 200);
  assert.equal((await call('GET', `/api/vendor-statements/${stmt}`, null, asst)).body.lines.find((l) => l.id === fin.id).status, 'Open');
  assert.equal((await call('POST', `/api/vendor-statement-lines/${fin.id}`, { action: 'explain', note: 'Late fee waived by the vendor.' }, asst)).status, 200);
  // a bill numbered like one already entered (punctuation aside) is refused: use Match
  const a100line = d.lines.find((l) => l.reference === '00A-100');
  await q(`INSERT INTO supplier_invoices(supplier_id,reference,invoice_date,total,source) VALUES ($1,'A100','2026-11-01',100,'Manual')`, [acme]);
  assert.equal((await call('POST', `/api/vendor-statement-lines/${a100line.id}`, { action: 'bill', overheadCategory: 'Other' }, asst)).status, 409);
  assert.equal((await call('POST', `/api/vendor-statement-lines/${a100line.id}`, { action: 'bill', projectId: 'x' }, asst)).status, 400);
  // a share of a vendor payment is shown read-only in the bill edit form, and a save leaves it as it is
  const [share] = await q(`SELECT sp.id, sp.supplier_invoice_id, sp.amount::float8 AS amount FROM supplier_payments sp WHERE sp.vendor_payment_id IS NOT NULL LIMIT 1`);
  const inv = (await call('GET', `/api/supplier-invoices/${share.supplier_invoice_id}`, null, asst)).body;
  assert.ok(inv.payments.find((p) => p.id === share.id).fromVendorPayment);
  const body = { supplierId: acme, reference: inv.reference, date: inv.date, tax: 0, lines: inv.lines.map((l) => ({ ...l, itemKind: l.kind, overheadCategory: l.overhead })),
    payments: inv.payments.map((p) => (p.id === share.id ? { ...p, amount: p.amount + 1 } : p)) };
  assert.equal((await call('PUT', `/api/supplier-invoices/${share.supplier_invoice_id}`, body, asst)).status, 200);
  assert.equal((await q(`SELECT amount::float8 AS a FROM supplier_payments WHERE id=$1`, [share.id]))[0].a, share.amount);
  // credit pays a bill added from the project page too
  await call('POST', `/api/vendors/${acme}/payments`, { date: '2026-12-20', amount: 1000, method: 'Check' }, asst);
  const made = (await call('POST', '/api/supplier-invoices', { supplierId: acme, reference: 'P-1', date: '2026-12-21', total: 40, allocations: [{ projectId: pid, projectTradeId: demo, amount: 40 }] }, asst)).body;
  assert.equal(await openOf('P-1'), 0); assert.ok(made.id);
  // Total Owed never goes below what is owed to the others: a vendor with credit counts as 0
  const vb = (await call('GET', '/api/compliance/vendor-balances', null, asst)).body;
  assert.ok((await balances()).balance < 0); assert.equal(vb.totalOwed, 0);
});

// These used to be checked only through the 2026 catch-up import, which is gone; the bills it added are still there, so the rules stay checked.
test('Personal is its own line and not company overhead; an inactive project says so; a vendor paid in full this year stays listed', async () => {
  const year = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric' }).format(new Date());
  const [{ id: gc }] = await q('SELECT id FROM gcs LIMIT 1');
  const [{ id: old }] = await q(`INSERT INTO projects(name,gc_id,client,address,active) VALUES ('Maple Court Fit-Out',$1,'C','A',false) RETURNING id`, [gc]);
  const bill = async (supplier, ref, total, where, paid = 0) => {
    const [{ id }] = await q(`INSERT INTO supplier_invoices(supplier_id,reference,invoice_date,total,source) VALUES ($1,$2,$3,$4,'Import') RETURNING id`, [supplier, ref, `${year}-02-10`, total]);
    await q('INSERT INTO supplier_allocations(supplier_invoice_id,project_id,overhead_category,amount) VALUES ($1,$2,$3,$4)', [id, where.projectId ?? null, where.overhead ?? null, total]);
    if (paid) await q('INSERT INTO supplier_payments(supplier_invoice_id,paid_date,amount) VALUES ($1,$2,$3)', [id, `${year}-03-01`, paid]);
  };
  const [{ id: depot }] = await q(`INSERT INTO suppliers(name,provider_type) VALUES ('Corner Hardware Co','Materials') RETURNING id`);
  await bill(depot, 'CH-1', 120.5, { overhead: 'Personal' }); await bill(depot, 'CH-2', 80, { overhead: 'Other' }); await bill(depot, 'CH-3', 300, { projectId: old }, 100);
  const [{ id: paidUp }] = await q(`INSERT INTO suppliers(name,provider_type) VALUES ('Paidup Drywall Supply','Materials') RETURNING id`);   // no limit, no statement day
  await bill(paidUp, 'PD-1', 900, { projectId: old }, 900);
  const vb = (await call('GET', '/api/compliance/vendor-balances', null, asst)).body, v = vb.vendors.find((x) => x.id === depot), done = vb.vendors.find((x) => x.id === paidUp);
  assert.equal(v.owed, 400.5);
  assert.deepEqual(v.byProject.map((w) => [w.name, w.state, w.billed, w.paid, w.owed]), [['Maple Court Fit-Out', 'Inactive', 300, 100, 200], ['Personal', null, 120.5, 0, 120.5], ['General', null, 80, 0, 80]]);   // most owed first
  assert.ok(done, 'a vendor paid in full stays on Vendor Balances'); assert.deepEqual([done.owed, done.balance, done.creditLimit, done.paidThisYear], [0, 0, null, 900]);
  assert.deepEqual(done.byProject.map((w) => [w.name, w.state, w.billed, w.paid, w.owed]), [['Maple Court Fit-Out', 'Inactive', 900, 900, 0]]);
  const oh = (await call('GET', '/api/overhead', null, owner)).body;   // personal purchases are not company overhead
  assert.ok(Array.isArray(oh.actualSpendThisYear) && !oh.actualSpendThisYear.some((x) => x.category === 'Personal'));
  assert.ok(oh.actualSpendThisYear.find((x) => x.category === 'Other').amount >= 80);
});
test('Admin, Help: the how-to pages and the release notes are served to signed-in people', async () => {
  assert.equal((await call('GET', '/api/help')).status, 401);
  const d = (await call('GET', '/api/help', null, asst)).body;
  assert.ok(d.pages.length >= 5 && d.pages[0].id === 'overview', 'the Getting Started page comes first');
  assert.ok(d.pages.some((p) => p.id === 'compliance' && /Vendor Balances/.test(p.md)));
  assert.ok(d.releases.length >= 2 && d.releases[0].id >= d.releases[1].id, 'newest month first');
  for (const p of [...d.pages, ...d.releases]) assert.match(p.md, /^# /, `${p.id} starts with its title`);
});
