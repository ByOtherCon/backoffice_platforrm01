// The protections added by the whole-app review: guessing a PIN in a burst, requests sent from another website, files that unpack to
// far more than their size, pay rates and private files in replies, areas switched off, and connections finished by the wrong person.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
Object.assign(process.env, { PUBLIC_URL: 'https://desk.example.test', GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsec', QBO_CLIENT_ID: 'qid', QBO_CLIENT_SECRET: 'qsec', SECRET_KEY: 'k'.repeat(40) });
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const { todayEastern, shift } = await import('../src/lib/estimating.ts');
const bd = await import('../server/bids.js');
const qbo = await import('../server/quickbooks.js');
const cal = await import('../server/calendar.js');
const { zipText, xlsxGrid } = await import('../server/xlsx.js');

let base, owner, asst, est, pm, ids = {}, pid, pid2, emp;
const call = async (method, path, body, cookie, more = {}) => { const r = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...more }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: r.status, body: b, cookie: (r.headers.get('set-cookie') || '').split(';')[0] }; };
const login = async (email) => (await call('POST', '/api/login', { email, password: 'correct horse battery' })).cookie;
const up = async (path, bytes, name, cookie) => { const r = await fetch(base + path, { method: 'POST', headers: { cookie, 'x-file-name': name, 'content-type': 'application/octet-stream' }, body: bytes }); return { status: r.status, body: await r.json().catch(() => null) }; };
const pdf = (n) => Buffer.from('%PDF-1.4\n% sample ' + n + '\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, r] of [['owner@x.net', 'Super Admin'], ['asst@x.net', 'Exec Assistant'], ['est@x.net', 'Estimator'], ['pm@x.net', 'Project Manager']]) { const [u] = await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4) RETURNING id', [e, e.split('@')[0], r, h]); ids[e.split('@')[0]] = u.id; }
  const [g] = await q(`INSERT INTO gcs(name) VALUES ('GC') RETURNING id`); const [t] = await q(`INSERT INTO trades(name,sort) VALUES ('Demo',1) RETURNING id`);
  for (const n of ['Job One', 'Job Two']) { const [p] = await q(`INSERT INTO projects(name,gc_id,client,address) VALUES ($2,$1,'C','A') RETURNING id`, [g.id, n]); await q('INSERT INTO project_trades(project_id,trade_id,original_amount) VALUES ($1,$2,1000)', [p.id, t.id]); if (n === 'Job One') pid = p.id; else pid2 = p.id; }
  await q('INSERT INTO project_members(project_id,user_id) VALUES ($1,$2)', [pid, ids.pm]);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
  owner = await login('owner@x.net'); asst = await login('asst@x.net'); est = await login('est@x.net'); pm = await login('pm@x.net');
  emp = (await call('POST', '/api/admin/employees', { name: 'Alex', hourly_rate: 22 }, owner)).body;
  await call('PUT', `/api/admin/employees/${emp.id}/pin`, { pin: '9153' }, owner); await call('POST', '/api/clock/login', { employeeId: emp.id, pin: '9153', newPin: '4821' });   // the office gives a starter; the employee chooses their own PIN
});
after(async () => { server.close(); await pool.end(); });
const setAccess = (who, access) => call('PUT', `/api/admin/users/${ids[who]}`, { access }, owner);

test('wrong PINs sent all at once are still counted one by one: five get checked, the rest are locked out', async () => {
  const tries = await Promise.all(Array.from({ length: 14 }, (_, i) => call('POST', '/api/clock/login', { employeeId: emp.id, pin: String(1000 + i) })));
  assert.equal(tries.filter((r) => r.status === 401).length, 5); assert.equal(tries.filter((r) => r.status === 429).length, 9);
  assert.equal((await call('POST', '/api/clock/login', { employeeId: emp.id, pin: '4821' })).status, 429);   // the right PIN waits out the lock too
  await q('UPDATE employees SET pin_locked_until = now() - interval \'1 minute\' WHERE id=$1', [emp.id]);
  assert.equal((await call('POST', '/api/clock/login', { employeeId: emp.id, pin: '0001' })).status, 401);   // after the lock: a fresh count, not an instant lock
  assert.equal((await call('POST', '/api/clock/login', { employeeId: emp.id, pin: '4821' })).status, 200);
  assert.equal((await q('SELECT pin_failed FROM employees WHERE id=$1', [emp.id]))[0].pin_failed, 0);
});

test('a sign-in that is not an email address is refused without being checked or written down', async () => {
  const [{ n: before }] = await q('SELECT count(*)::int n FROM login_attempts');
  for (const email of ['x'.repeat(5000) + '@x.net', 'no-at-sign', '', 'two words@x.net']) assert.equal((await call('POST', '/api/login', { email, password: 'whatever it is' })).status, 401);
  assert.equal((await q('SELECT count(*)::int n FROM login_attempts'))[0].n, before);
  assert.equal((await call('POST', '/api/login', { email: 'nobody@x.net', password: 'whatever it is' })).status, 401); assert.equal((await q('SELECT count(*)::int n FROM login_attempts'))[0].n, before + 1);
});

test('a change sent from another website is refused; the site\'s own pages and programs are not', async () => {
  const body = { name: 'Forged trade' };
  assert.equal((await call('POST', '/api/admin/trades', body, owner, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await call('POST', '/api/admin/trades', body, owner, { 'sec-fetch-site': 'same-site' })).status, 403);   // a sister site on the same domain
  assert.equal((await call('POST', '/api/admin/trades', body, owner, { origin: 'https://elsewhere.example' })).status, 403);
  assert.equal((await call('POST', '/api/logout', null, owner, { 'sec-fetch-site': 'cross-site' })).status, 403);         // no body: the JSON rule alone would not stop it
  assert.equal((await q(`SELECT count(*)::int n FROM trades WHERE name='Forged trade'`))[0].n, 0);
  assert.equal((await call('GET', '/api/me', null, owner, { 'sec-fetch-site': 'cross-site' })).status, 200);             // reading is not a change
  assert.equal((await call('POST', '/api/admin/trades', { name: 'Own page' }, owner, { 'sec-fetch-site': 'same-origin', origin: base })).status, 200);
  assert.equal((await call('POST', '/api/admin/trades', { name: 'No browser' }, owner)).status, 200);
  // "null" is what a sandboxed frame sends: refused, unless the browser itself says the request is the site's own
  assert.equal((await call('POST', '/api/login', { email: 'owner@x.net', password: 'nope-nope-nope' }, null, { origin: 'null' })).status, 403);
  assert.notEqual((await call('POST', '/api/login', { email: 'owner@x.net', password: 'nope-nope-nope' }, null, { origin: 'null', 'sec-fetch-site': 'same-origin' })).status, 403);
});

test('a file that unpacks to far more than its size is stopped while it is being read', async () => {
  const zip = new JSZip(); zip.file('word/document.xml', '<w:t>' + 'A'.repeat(200000) + '</w:t>');
  const packed = await JSZip.loadAsync(await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  assert.equal((await zipText(packed, 'word/document.xml')).length, 200011);
  await assert.rejects(() => zipText(packed, 'word/document.xml', { left: 50000 }), (e) => e.status === 400 && /more in it than can be read/.test(e.message));
  assert.equal(await zipText(packed, 'word/missing.xml'), undefined);
  // one allowance for the whole workbook: many sheets that each fit do not add up past it
  const wb = new JSZip(); wb.file('xl/workbook.xml', '<workbook><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets></workbook>'); wb.file('xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>');
  wb.file('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Sample</t></is></c></row></sheetData></worksheet>');
  const g = await xlsxGrid(await wb.generateAsync({ type: 'nodebuffer' })); assert.ok(JSON.stringify(g).includes('Sample'));
});

test('saving an employee never hands back the pay rate or the W-9 file to someone who may not see them', async () => {
  const saved = await call('PUT', `/api/admin/employees/${emp.id}`, { active: true }, asst); assert.equal(saved.status, 200);
  assert.equal('hourly_rate' in saved.body, false); assert.equal('pay_type' in saved.body, false); assert.equal('w9_document_id' in saved.body, false);
  const made = await call('POST', '/api/admin/employees', { name: 'Blake' }, asst); assert.equal(made.status, 200); assert.equal('hourly_rate' in made.body, false);
  assert.equal((await call('PUT', `/api/admin/employees/${emp.id}`, { phone: '4075550100' }, asst)).body.hourly_rate, undefined);   // the phone path reads the row again
  const mine = await call('PUT', `/api/admin/employees/${emp.id}`, { active: true }, owner); assert.equal(mine.body.hourly_rate, 22);   // the owner still sees it
  assert.ok((await call('GET', '/api/admin/employees', null, asst)).body.every((e) => !('hourly_rate' in e) && !('w9_document_id' in e)));
});

test('an area switched off closes its side doors too, and lends nobody a role', async () => {
  assert.equal((await call('GET', '/api/time/entries', null, asst)).status, 200); assert.equal((await call('GET', '/api/tax/1099', null, asst)).status, 200);
  assert.equal((await setAccess('asst', { areas: ['billing', 'reports'] })).status, 200);
  for (const p of ['/api/time/entries', '/api/time/summary', '/api/settings/timeclock', '/api/tax/1099', '/api/gcs/known', '/api/calendar/link']) assert.equal((await call('GET', p, null, asst)).status, 403, p);
  assert.equal((await call('POST', '/api/shipments', { numbers: '1Z999AA10123456784', projectId: pid }, asst)).status, 403);
  const open = (await call('GET', '/api/reports/sources', null, asst)).body.sources.map((s) => s.id);
  for (const id of ['labor', 'time_entries', 'projects', 'client_invoices', 'vendor_bills', 'opportunities', 'tax_1099']) assert.equal(open.includes(id), false, id);
  assert.ok(open.includes('todos') && open.includes('documents'));   // reports that belong to no switched-off area stay
  assert.equal((await call('POST', '/api/reports/run', { source: 'labor' }, asst)).status, 403);
  await setAccess('asst', null); assert.equal((await call('GET', '/api/time/entries', null, asst)).status, 200); assert.ok((await call('GET', '/api/reports/sources', null, asst)).body.sources.some((s) => s.id === 'labor'));
  // an estimator lent Projects acts as the office on project pages only: Time & Pay stays closed, as it always was for an estimator
  await setAccess('est', { areas: ['estimating', 'reports', 'projects'] });
  assert.equal((await call('GET', '/api/projects', null, est)).status, 200); assert.equal((await call('GET', '/api/time/entries', null, est)).status, 403);
  await setAccess('est', null);
  // a Project Manager's role has Job Costing but not Costs: with Job Costing off, package tracking closes for them too
  assert.notEqual((await call('POST', '/api/shipments', { numbers: '1Z999AA10123456784', projectId: pid }, pm)).status, 403);
  await setAccess('pm', { areas: ['reports'] });
  assert.equal((await call('POST', '/api/shipments', { numbers: '1Z999AA10123456785', projectId: pid }, pm)).status, 403);
  await setAccess('pm', null);
});

test('a project manager given one more area still sees only their own projects on the dashboard', async () => {
  await setAccess('pm', { areas: ['projects', 'reports', 'costs'] });
  const d = (await call('GET', '/api/dashboard/widgets', null, pm)).body; assert.deepEqual((d.projects || []).map((p) => p.name), ['Job One']);
  await setAccess('pm', null);
});

test('a private document can be changed or deleted only by the people who can open it', async () => {
  const doc = (await up('/api/documents/upload?category=Employee%20ID&name=Alex%20ID', pdf(1), 'id.pdf', owner)).body; assert.ok(doc?.id, JSON.stringify(doc));
  assert.equal((await call('PUT', `/api/documents/${doc.id}`, { name: 'Alex ID', category: 'Other' }, asst)).status, 403);   // no re-filing it as an ordinary document
  assert.equal((await call('DELETE', `/api/documents/${doc.id}`, null, asst)).status, 403);
  assert.equal((await fetch(base + `/api/documents/${doc.id}/file`, { headers: { cookie: asst } })).status, 403);
  assert.equal((await call('PUT', `/api/documents/${doc.id}`, { name: 'Alex ID 2026' }, owner)).status, 200); assert.equal((await call('DELETE', `/api/documents/${doc.id}`, null, owner)).status, 200);
  const plain = (await up(`/api/documents/upload?category=Other&projectId=${pid}`, pdf(2), 'note.pdf', asst)).body;
  assert.equal((await call('PUT', `/api/documents/${plain.id}`, { name: 'Site note' }, asst)).status, 200); assert.equal((await call('DELETE', `/api/documents/${plain.id}`, null, asst)).status, 200);   // ordinary documents: as before
});

test('a subcontractor payment is deleted by an approver only', async () => {
  assert.equal((await call('DELETE', `/api/projects/${pid}/sub-payments/00000000-0000-4000-8000-000000000000`, null, asst)).status, 403);
  assert.equal((await call('DELETE', `/api/projects/${pid}/sub-payments/00000000-0000-4000-8000-000000000000`, null, owner)).status, 404);
});

test('a paid bill or subcontract is deleted by an approver only, and an edited payment still puts its request back when it is removed', async () => {
  const [s] = await q(`INSERT INTO subcontractors(name) VALUES ('Sub Co') RETURNING id`);
  const [c] = await q('INSERT INTO sub_commitments(project_id,subcontractor_id,contract_amount) VALUES ($1,$2,500) RETURNING id', [pid, s.id]);
  const [b] = await q(`INSERT INTO sub_invoices(commitment_id,number,invoice_date,amount) VALUES ($1,'B-1','2026-12-01',200) RETURNING id`, [c.id]);
  const [p] = await q(`INSERT INTO sub_payments(sub_invoice_id,paid_date,amount) VALUES ($1,'2026-12-05',200) RETURNING id`, [b.id]);
  const [r] = await q(`INSERT INTO payment_requests(project_id,sub_invoice_id,amount,requested_by,status,paid_date,sub_payment_id) VALUES ($1,$2,200,$3,'Paid','2026-12-05',$4) RETURNING id`, [pid, b.id, ids.asst, p.id]);
  // the side doors: deleting the bill or the subcontract would take the payment and its request with it
  const no = await call('DELETE', `/api/projects/${pid}/commitments/${c.id}/bills/${b.id}`, null, asst); assert.equal(no.status, 403); assert.match(no.body.error, /payment is recorded/);
  assert.equal((await call('DELETE', `/api/projects/${pid}/commitments/${c.id}`, null, asst)).status, 403);
  assert.equal((await q('SELECT count(*)::int n FROM sub_payments WHERE id=$1', [p.id]))[0].n, 1);
  // correcting the payment's date gives it a new row; the request follows it
  const e = await call('PUT', `/api/projects/${pid}/sub-payments/${p.id}`, { amount: 200, date: '2026-12-06' }, owner); assert.equal(e.status, 200, JSON.stringify(e.body));
  const [r2] = await q(`SELECT status, sub_payment_id, paid_date::text FROM payment_requests WHERE id=$1`, [r.id]); assert.deepEqual([r2.status, r2.sub_payment_id, r2.paid_date], ['Paid', e.body.id, '2026-12-06']);
  assert.equal((await call('DELETE', `/api/projects/${pid}/sub-payments/${e.body.id}`, null, owner)).status, 200);
  const [r3] = await q('SELECT status, sub_payment_id, paid_date FROM payment_requests WHERE id=$1', [r.id]); assert.deepEqual([r3.status, r3.sub_payment_id, r3.paid_date], ['Approved', null, null]);
  // with no payment under it, the office deletes a bill as before
  const [b2] = await q(`INSERT INTO sub_invoices(commitment_id,number,invoice_date,amount) VALUES ($1,'B-2','2026-12-02',50) RETURNING id`, [c.id]);
  assert.equal((await call('DELETE', `/api/projects/${pid}/commitments/${c.id}/bills/${b2.id}`, null, asst)).status, 200);
  assert.equal((await call('DELETE', `/api/projects/${pid}/commitments/${c.id}`, null, owner)).status, 200);
});

test('the calendar link stops the day the person loses Estimating', async () => {
  const link = (await call('GET', '/api/calendar/link', null, est)).body, key = new URL(link.all ?? link.url ?? Object.values(link).find((v) => /^http/.test(String(v)))).searchParams.get('key');
  assert.ok(key); assert.match(await cal.feed(key), /BEGIN:VCALENDAR/);
  await setAccess('est', { areas: ['reports'] }); await assert.rejects(() => cal.feed(key), (e) => e.status === 404);
  await setAccess('est', null); assert.match(await cal.feed(key), /BEGIN:VCALENDAR/);
  await q(`UPDATE app_users SET role='Project Manager' WHERE id=$1`, [ids.est]); await assert.rejects(() => cal.feed(key), (e) => e.status === 404); await q(`UPDATE app_users SET role='Estimator' WHERE id=$1`, [ids.est]);
});

test('a connection is finished only by the person who started it, and only for the service it was started for', async () => {
  const me = { id: ids.owner, role: 'Super Admin' }, state = (u) => new URL(u).searchParams.get('state');
  const gmail = state(bd.connectUrl(me)), books = state(qbo.connectUrl(me));
  await assert.rejects(() => qbo.finishConnect('code', gmail, 'realm', ids.owner), /not valid/);     // made for Gmail, used for QuickBooks
  await assert.rejects(() => bd.finishConnect('code', books, ids.owner), /not valid/);
  await assert.rejects(() => qbo.finishConnect('code', books, 'realm', ids.asst), /not valid/);      // started by someone else
  await assert.rejects(() => qbo.finishConnect('code', books, 'realm', undefined), /not valid/);
  await assert.rejects(() => qbo.finishConnect('code', 'e30.' + bd.sign('e30'), 'realm', ids.owner), /not valid/);   // signed, but says nothing about what it is for
  assert.equal(bd.readState(books, 'quickbooks', ids.owner).uid, ids.owner);
  assert.equal((await call('GET', '/api/quickbooks/callback?code=c&realmId=1&state=' + encodeURIComponent(gmail), null, owner)).status, 400);
});

test('a day an employee types in is capped at 24 hours for the date and the office is told', async () => {
  const c = (await call('POST', '/api/clock/login', { employeeId: emp.id, pin: '4821' })).cookie, [pt] = await q('SELECT id FROM project_trades WHERE project_id=$1', [pid]), recent = shift(todayEastern(), -3), day = (h) => ({ date: recent, hours: h, projectId: pid, projectTradeId: pt.id });
  const first = await call('POST', '/api/clock/manual', day(10), c); assert.equal(first.status, 200, JSON.stringify(first.body));
  const [n] = await q(`SELECT title, body FROM notifications WHERE kind='time' AND user_id=$1 AND title LIKE 'Day added by hand:%'`, [ids.asst]); assert.equal(n.title, `Day added by hand: Alex, ${recent}`); assert.match(n.body, /10 hours, on a project/);
  assert.equal((await call('POST', '/api/clock/manual', day(10), c)).status, 200);
  const third = await call('POST', '/api/clock/manual', day(5), c); assert.equal(third.status, 400); assert.match(third.body.error, /more than 24 hours/);
  assert.equal((await call('POST', '/api/time/entries', { employeeId: emp.id, ...day(5) }, owner)).status, 200);   // the office can still enter what it needs to
  // an employee adds a day only for the last 14 days; an older one is refused, and the office adds it instead
  const older = { ...day(8), date: shift(todayEastern(), -15) }, refused = await call('POST', '/api/clock/manual', older, c); assert.equal(refused.status, 400); assert.match(refused.body.error, /only for the last 14 days/);
  assert.equal((await call('POST', '/api/time/entries', { employeeId: emp.id, ...older }, owner)).status, 200);
});
