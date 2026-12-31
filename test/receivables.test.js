// Compliance, Money Owed To Us: open invoices to GCs with their due dates, chasing (send, copy, log), the reminders to chase at 7, 30 and
// 60 days overdue, and Days To Pay By GC, which must match the GC Record on a lead.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
delete process.env.SMTP_URL;
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const cp = await import('../server/compliance.js');
const rcv = await import('../server/receivables.js');

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
const ago = (n) => new Date(Date.parse(today + 'T00:00:00Z') - n * 86400000).toISOString().slice(0, 10);
let base, owner, sub, exec, est, pm, ids = {}, mail = [], mailDown = false;
const call = async (method, path, body, cookie) => { const r = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: r.status, body: b }; };
const login = async (email) => (await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) })).headers.get('set-cookie').split(';')[0];
const card = async (c = exec) => (await call('GET', '/api/compliance/receivables', null, c)).body;
const gcOf = async (name, c) => (await card(c)).gcs.find((g) => g.gc === name);

let harbor, pine, store, cafe, loft, tradeOf = {};
const project = async (name, gc, terms = null) => { const [p] = await q(`INSERT INTO projects(name,gc_id,client,address,payment_terms_days) VALUES ($1,$2,'Client','1 Sample St',$3) RETURNING id`, [name, gc, terms]); const [t] = await q(`INSERT INTO trades(name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET name=EXCLUDED.name RETURNING id`, ['Drywall']); const [pt] = await q('INSERT INTO project_trades(project_id,trade_id,original_amount) VALUES ($1,$2,500000) RETURNING id', [p.id, t.id]); tradeOf[p.id] = pt.id; return p.id; };
const invoice = async (pid, number, date, amount, { held = 0, due = null, retainage = false, qb = null } = {}) => (await q(`INSERT INTO client_invoices(project_id,project_trade_id,number,invoice_date,due_date,amount,retainage_held,is_retainage,qb_invoice_id,net_basis) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true) RETURNING id`, [pid, tradeOf[pid], number, date, due, amount, held, retainage, qb]))[0].id;
const pay = (inv, date, amount, kind = 'Payment', qb = null) => q('INSERT INTO client_payments(client_invoice_id,paid_date,amount,kind,qb_payment_id) VALUES ($1,$2,$3,$4,$5)', [inv, date, amount, kind, qb]);

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, n, r] of [['owner@x.net', 'Olive Owner', 'Super Admin'], ['sub@x.net', 'Sam Subadmin', 'Sub Admin'], ['exec@x.net', 'Erin Assistant', 'Exec Assistant'], ['est@x.net', 'Tess Estimator', 'Estimator'], ['pm@x.net', 'Pat Manager', 'Project Manager']]) ids[e.split('@')[0]] = (await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4) RETURNING id', [e, n, r, h]))[0].id;
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
  owner = await login('owner@x.net'); sub = await login('sub@x.net'); exec = await login('exec@x.net'); est = await login('est@x.net'); pm = await login('pm@x.net');
  [harbor] = await q(`INSERT INTO gcs(name,contact_name,email,phone) VALUES ('Harbor Build LLC','Dana Reyes','dana@harborbuild.example','407-555-0100') RETURNING id`);
  [pine] = await q(`INSERT INTO gcs(name) VALUES ('Pine Ridge Contractors') RETURNING id`);
  store = await project('Sample Store', harbor.id, 45); cafe = await project('Sample Cafe', harbor.id); loft = await project('Sample Loft', pine.id);
});
after(async () => { server.close(); await pool.end(); });

test('the list: open and part-paid invoices by GC, overdue first and oldest first, with the due date from the invoice, the project terms or 30 days', async () => {
  await invoice(store, '101', ago(60), 11000, { held: 1000 });                       // project terms 45 days: 15 days overdue; the 1,000 retainage held is not owed
  const part = await invoice(cafe, '202', ago(40), 5000); await pay(part, ago(5), 2000);   // no terms: 30 days, 10 days overdue, 3,000 still open
  await invoice(cafe, '203', ago(100), 800, { due: ago(2) });                        // its own due date wins: 2 days overdue
  await invoice(cafe, '204', ago(10), 700);                                         // due in 20 days
  await invoice(store, '105', ago(45), 900);                                        // due today: not overdue yet
  const done = await invoice(cafe, '205', ago(90), 400); await pay(done, ago(80), 400);   // paid in full: not listed
  const held = await invoice(store, '106', ago(90), 2200, { held: 200 }); await pay(held, ago(70), 2000);   // only retainage is left: not listed
  await invoice(store, '107-R', ago(50), 300, { retainage: true });                 // retainage billed on its own invoice is owed like any other: 5 days overdue
  await invoice(loft, '301', ago(5), 1500);
  const d = await card();
  assert.deepEqual(d.gcs.map((g) => [g.gc, g.open, g.overdue, g.overdueCount]), [['Harbor Build LLC', 15700, 14100, 4], ['Pine Ridge Contractors', 1500, 0, 0]]);
  assert.equal(d.totalOpen, 17200); assert.equal(d.totalOverdue, 14100); assert.equal(d.defaultTerms, 30);
  const h = d.gcs[0]; assert.equal(h.email, 'dana@harborbuild.example'); assert.equal(h.contactName, 'Dana Reyes');
  assert.deepEqual(h.invoices.map((i) => [i.number, i.open, i.overdue, i.daysOverdue, i.dueDate, i.dueFrom]), [
    ['101', 10000, true, 15, ago(15), 'Project'], ['202', 3000, true, 10, ago(10), 'Default'], ['107-R', 300, true, 5, ago(5), 'Project'], ['203', 800, true, 2, ago(2), 'Invoice'],
    ['105', 900, false, 0, today, 'Project'], ['204', 700, false, 0, ago(-20), 'Default']]);
  const i202 = h.invoices[1]; assert.equal(i202.partPaid, true); assert.equal(i202.amount, 5000); assert.equal(i202.project, 'Sample Cafe'); assert.equal(i202.invoiceDate, ago(40)); assert.equal(h.invoices[2].retainageInvoice, true);
  assert.deepEqual([h.invoices[0].chases, h.invoices[0].lastChased, h.invoices[5].daysUntilDue], [0, null, 20]);
});

test('an invoice kept as one row per trade is one line, and it matches Still Owed on the project', async () => {
  const [t] = await q(`INSERT INTO trades(name) VALUES ('Paint') RETURNING id`), [pt] = await q('INSERT INTO project_trades(project_id,trade_id,original_amount) VALUES ($1,$2,90000) RETURNING id', [loft, t.id]);
  await q(`INSERT INTO client_invoices(project_id,project_trade_id,number,invoice_date,amount,net_basis) VALUES ($1,$2,'301',$3,500,true)`, [loft, pt.id, ago(5)]);
  const g = await gcOf('Pine Ridge Contractors'); assert.equal(g.invoices.length, 1); assert.equal(g.invoices[0].open, 2000);
  const bill = (await call('GET', `/api/projects/${loft}/billing`, null, exec)).body;
  assert.equal(bill.reduce((n, i) => n + i.owed, 0), 2000);
  assert.deepEqual(bill.map((i) => [i.dueBy, i.dueFrom, i.aging]), [[ago(-25), 'Default', 'Not Due'], [ago(-25), 'Default', 'Not Due']]);   // the project shows the same due date
  const cb = (await call('GET', `/api/projects/${cafe}/billing`, null, exec)).body.find((i) => i.number === '202'); assert.equal(cb.aging, '10 Days Overdue'); assert.equal(cb.dueDate, null);
});

test('Payment Terms on the project: a whole number from 0 to 180, blank goes back to 30 days', async () => {
  for (const bad of [-1, 181, 12.5, 'soon']) assert.equal((await call('PUT', `/api/projects/${loft}`, { paymentTermsDays: bad }, exec)).status, 400, String(bad));
  assert.equal((await call('PUT', `/api/projects/${loft}`, { paymentTermsDays: 0 }, exec)).status, 200);
  assert.equal((await call('GET', `/api/projects/${loft}`, null, exec)).body.project.paymentTermsDays, 0);
  let i = (await gcOf('Pine Ridge Contractors')).invoices[0]; assert.deepEqual([i.dueDate, i.dueFrom, i.daysOverdue], [ago(5), 'Project', 5]);
  assert.equal((await call('PUT', `/api/projects/${loft}`, { paymentTermsDays: '' }, exec)).status, 200);
  assert.equal((await call('GET', `/api/projects/${loft}`, null, exec)).body.project.paymentTermsDays, null);
  i = (await gcOf('Pine Ridge Contractors')).invoices[0]; assert.deepEqual([i.dueFrom, i.overdue], ['Default', false]);
  assert.equal((await call('PUT', `/api/projects/${loft}`, { paymentTermsDays: 180 }, pm)).status, 403);   // a project manager does not edit the project
});

const pick = (...xs) => xs.map(([projectId, number]) => ({ projectId, number }));
test('Chase: the reminder is written for the person to read, to the GC contact on file, and nothing is sent by opening it', async () => {
  const one = await call('POST', '/api/compliance/receivables/draft', { invoices: pick([store, '101']) }, exec); assert.equal(one.status, 200, JSON.stringify(one.body));
  assert.equal(one.body.to, 'dana@harborbuild.example'); assert.equal(one.body.subject, 'Past due: invoice 101, Sample Store - ByOther Construction');
  for (const w of ['Hello Dana,', 'Project: Sample Store', 'Invoice #: 101', 'Amount Open: $10,000.00', 'Days Overdue: 15', 'friendly reminder', 'Erin Assistant', 'ByOther Construction']) assert.ok(one.body.body.includes(w), w);
  assert.ok(one.body.body.includes('Invoice Date: ' + new Date(ago(60) + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' })));
  const all = await call('POST', '/api/compliance/receivables/draft', { invoices: pick([store, '101'], [cafe, '202'], [cafe, '203']) }, exec);   // Chase All: one email for the GC
  assert.equal(all.body.subject, 'Past due: 3 invoices ($13,800.00) - ByOther Construction'); for (const w of ['Invoice #: 101', 'Invoice #: 202', 'Invoice #: 203', 'Amount Open: $3,000.00', 'Total Open: $13,800.00']) assert.ok(all.body.body.includes(w), w);
  assert.equal((await call('POST', '/api/compliance/receivables/draft', { invoices: pick([loft, '301']) }, exec)).body.to, undefined);   // not due yet: no reminder
  assert.equal((await call('POST', '/api/compliance/receivables/draft', { invoices: pick([cafe, '204']) }, exec)).status, 400);
  assert.equal((await call('POST', '/api/compliance/receivables/draft', { invoices: pick([store, '101'], [loft, '301']) }, exec)).status, 400);   // two GCs
  assert.equal((await call('POST', '/api/compliance/receivables/draft', { invoices: pick([cafe, '205']) }, exec)).status, 409);   // paid in full
  assert.equal((await call('POST', '/api/compliance/receivables/draft', { invoices: [] }, exec)).status, 400);
  assert.equal((await q('SELECT count(*)::int AS n FROM email_outbox'))[0].n, 0); assert.equal((await q('SELECT count(*)::int AS n FROM invoice_chases'))[0].n, 0);
});

test('with no mail account connected Send is refused in plain words, nothing is kept to send later, and the chase can still be logged', async () => {
  const d = await card(owner); assert.equal(d.senderConnected, false); assert.equal(d.maySend, true);
  const r = await call('POST', '/api/compliance/receivables/send', { invoices: pick([store, '101']), to: 'dana@harborbuild.example', subject: 'Past due', body: 'Hello' }, owner);
  assert.equal(r.status, 409); assert.match(r.body.error, /No mail account is connected/); assert.match(r.body.error, /Copy Text/);
  assert.equal((await q('SELECT count(*)::int AS n FROM email_outbox'))[0].n, 0); assert.equal((await q('SELECT count(*)::int AS n FROM invoice_chases'))[0].n, 0);
  const l = await call('POST', '/api/compliance/receivables/chases', { invoices: pick([store, '101']), how: 'Email', note: 'Sent from my own mail.' }, exec); assert.equal(l.status, 200, JSON.stringify(l.body));
  const i = (await gcOf('Harbor Build LLC')).invoices[0]; assert.deepEqual([i.chases, i.lastChased, i.lastHow], [1, today, 'Email']);
  assert.deepEqual(i.log.map((c) => [c.date, c.how, c.note, c.by, c.to]), [[today, 'Email', 'Sent from my own mail.', 'Erin Assistant', null]]);
});

test('Send: only after a person presses it, to the address and with the text they left, through the mail account, and each invoice gets a chase', async () => {
  cp.setTransport({ sendMail: async (m) => { if (mailDown) throw new Error('mailbox is full'); mail.push(m); } });
  assert.equal((await card(exec)).senderConnected, true); assert.equal((await card(exec)).maySend, false);
  const body = { invoices: pick([cafe, '202'], [cafe, '203']), to: 'dana@harborbuild.example, ap@harborbuild.example', subject: 'Past due:  two invoices', body: 'Hello Dana,\n\nMy own words.', note: 'Second reminder.' };
  assert.equal((await call('POST', '/api/compliance/receivables/send', body, exec)).status, 403);   // the office reads and logs; the owner or a Sub Admin sends
  for (const [k, v] of [['to', ''], ['to', 'not an address'], ['to', 'a@b.example\nBcc: x@y.example'], ['subject', ''], ['body', '']]) assert.equal((await call('POST', '/api/compliance/receivables/send', { ...body, [k]: v }, sub)).status, 400, k + ' ' + v);
  assert.equal((await call('POST', '/api/compliance/receivables/send', { ...body, invoices: pick([cafe, '204']) }, sub)).status, 400);   // not due yet
  mailDown = true; const down = await call('POST', '/api/compliance/receivables/send', body, sub); mailDown = false;
  assert.equal(down.status, 502); assert.match(down.body.error, /was not sent/); assert.equal(mail.length, 0); assert.equal((await q(`SELECT count(*)::int AS n FROM invoice_chases WHERE invoice_number='202'`))[0].n, 0);   // a failed send logs nothing
  const r = await call('POST', '/api/compliance/receivables/send', body, sub); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(mail.length, 1); assert.deepEqual([mail[0].to, mail[0].subject, mail[0].text, mail[0].replyTo], ['dana@harborbuild.example, ap@harborbuild.example', 'Past due: two invoices', 'Hello Dana,\n\nMy own words.', 'sub@x.net']);
  const g = await gcOf('Harbor Build LLC'), by = Object.fromEntries(g.invoices.map((i) => [i.number, i]));
  for (const n of ['202', '203']) assert.deepEqual(by[n].log.map((c) => [c.how, c.note, c.by, c.to]), [['Email', 'Second reminder.', 'Sam Subadmin', 'dana@harborbuild.example, ap@harborbuild.example']], n);
  const box = (await call('GET', '/api/outbox', null, owner)).body.emails; assert.deepEqual(box.map((m) => [m.to_email, m.status, m.kind]), [['dana@harborbuild.example, ap@harborbuild.example', 'Sent', 'gc_chase']]);
  await cp.sendQueued(); assert.equal(mail.length, 1);   // the regular outbox run has nothing of this to send again
});

test('a phone call is logged without sending; the list shows Last Chased and how many times; the project billing shows the log', async () => {
  for (const bad of [{ how: 'Fax' }, { how: 'Phone', date: ago(-1) }, { how: 'Phone', date: 'yesterday' }]) assert.equal((await call('POST', '/api/compliance/receivables/chases', { invoices: pick([store, '101']), ...bad }, exec)).status, 400, JSON.stringify(bad));
  const r = await call('POST', '/api/compliance/receivables/chases', { invoices: pick([store, '101']), how: 'Phone', date: ago(1), note: 'Dana says the check goes out Friday.' }, owner); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await call('POST', '/api/compliance/receivables/chases', { invoices: pick([cafe, '204']), how: 'Other', note: 'Mentioned it on site.' }, exec)).status, 200);   // any open invoice can carry a note of a chase
  const i = (await gcOf('Harbor Build LLC')).invoices.find((x) => x.number === '101');
  assert.deepEqual([i.chases, i.lastChased, i.lastHow], [2, today, 'Email']); assert.deepEqual(i.log.map((c) => [c.date, c.how, c.by]), [[ago(1), 'Phone', 'Olive Owner'], [today, 'Email', 'Erin Assistant']]);
  assert.equal(mail.length, 1);
  const bill = (await call('GET', `/api/projects/${store}/billing`, null, exec)).body.find((x) => x.number === '101'); assert.deepEqual(bill.chases.map((c) => [c.how, c.note]), [['Phone', 'Dana says the check goes out Friday.'], ['Email', 'Sent from my own mail.']]);
  // the log follows an invoice whose number is corrected
  const [row] = await q(`SELECT id FROM client_invoices WHERE project_id=$1 AND number='101'`, [store]); assert.equal((await call('PUT', `/api/projects/${store}/invoices/${row.id}`, { number: '101-A' }, exec)).status, 200);
  assert.equal((await gcOf('Harbor Build LLC')).invoices.find((x) => x.number === '101-A').chases, 2);
  assert.equal((await call('PUT', `/api/projects/${store}/invoices/${row.id}`, { number: '101' }, exec)).status, 200);
  // a chase logged by mistake: the person who wrote it or an approver removes it
  const phone = i.log[0], mineId = i.log[1].id;
  assert.equal((await call('DELETE', `/api/compliance/receivables/chases/${phone.id}`, null, exec)).status, 403);   // the owner's entry
  assert.equal((await call('DELETE', `/api/compliance/receivables/chases/${mineId}`, null, exec)).status, 200); assert.equal((await call('DELETE', `/api/compliance/receivables/chases/${mineId}`, null, exec)).status, 404);
  assert.equal((await gcOf('Harbor Build LLC')).invoices.find((x) => x.number === '101').chases, 1);
});

test('who may use it: the office roles see and log, the owner and a Sub Admin send, everyone else is refused', async () => {
  const routes = [['GET', '/api/compliance/receivables'], ['POST', '/api/compliance/receivables/draft'], ['POST', '/api/compliance/receivables/send'], ['POST', '/api/compliance/receivables/chases'], ['DELETE', '/api/compliance/receivables/chases/00000000-0000-0000-0000-000000000000']];
  for (const [m, p] of routes) { assert.equal((await call(m, p, m === 'POST' ? {} : null)).status, 401, p); for (const c of [est, pm]) assert.equal((await call(m, p, m === 'POST' ? {} : null, c)).status, 403, p); }
  for (const c of [owner, sub, exec]) assert.equal((await call('GET', '/api/compliance/receivables', null, c)).status, 200);
  // an Exec Assistant whose Compliance area was switched off is refused; an estimator lent the area sees and logs but does not send
  await q(`UPDATE app_users SET access=$2 WHERE id=$1`, [ids.exec, { areas: ['projects'] }]); assert.equal((await call('GET', '/api/compliance/receivables', null, exec)).status, 403);
  await q(`UPDATE app_users SET access=NULL WHERE id=$1`, [ids.exec]);
  await q(`UPDATE app_users SET access=$2 WHERE id=$1`, [ids.est, { areas: ['estimating', 'compliance'] }]);
  assert.equal((await card(est)).maySend, false); assert.equal((await call('POST', '/api/compliance/receivables/send', { invoices: pick([cafe, '202']), to: 'a@b.example', subject: 's', body: 'b' }, est)).status, 403);
  await q(`UPDATE app_users SET access=NULL WHERE id=$1`, [ids.est]);
});

test('reminders to chase at 7, 30 and 60 days overdue: once per invoice and step, to the owner, the Sub Admin and the Exec Assistant, never for a paid invoice', async () => {
  const notes = async () => (await q(`SELECT u.email, n.title, n.body, n.link FROM notifications n JOIN app_users u ON u.id=n.user_id WHERE n.kind='receivable' ORDER BY n.title, u.email`));
  const alerts = async () => (await q(`SELECT subject, to_email FROM email_outbox WHERE kind='user_alert' ORDER BY subject, to_email`));
  // today: 101 is 15 days overdue, 202 is 10 (both past 7), 107-R is 5 and 203 is 2 (neither yet)
  assert.deepEqual(await rcv.overdueAlerts(today), { raised: 2 });
  let n = await notes(); assert.deepEqual(n.map((x) => [x.email, x.title]), [['exec@x.net', 'Invoice 101 is 7 days overdue: Sample Store'], ['owner@x.net', 'Invoice 101 is 7 days overdue: Sample Store'], ['sub@x.net', 'Invoice 101 is 7 days overdue: Sample Store'], ['exec@x.net', 'Invoice 202 is 7 days overdue: Sample Cafe'], ['owner@x.net', 'Invoice 202 is 7 days overdue: Sample Cafe'], ['sub@x.net', 'Invoice 202 is 7 days overdue: Sample Cafe']]);
  assert.match(n[0].body, /Harbor Build LLC owes \$10,000\.00 on invoice 101 of Sample Store/); assert.match(n[0].body, /15 days overdue/); assert.match(n[0].body, /Chased 1 time/); assert.equal(n[0].link, '#/compliance');
  assert.deepEqual(await alerts(), []); assert.equal((await q(`SELECT count(*)::int AS n FROM notifications WHERE kind='receivable' AND emailed_at IS NULL`))[0].n, 6);   // no email of their own: they wait for each person's daily alert email
  const toGc = () => mail.filter((m) => /harborbuild/.test(m.to)).length; assert.equal(toGc(), 1);   // nothing more went to the GC
  // the job runs again, twice at the same moment: nothing new
  assert.deepEqual(await Promise.all([rcv.overdueAlerts(today), rcv.overdueAlerts(today)]), [{ raised: 0 }, { raised: 0 }]); assert.equal((await notes()).length, 6); assert.equal((await alerts()).length, 0);
  // 20 days later: 101 passes 30 (35 days), 202 is 30 days overdue, 107-R passes 7 (25 days), 203 passes 7 (22 days), 105 passes 7 (20 days). 202 is paid in full first: it raises nothing.
  const [p202] = await q(`SELECT id FROM client_invoices WHERE project_id=$1 AND number='202'`, [cafe]); await pay(p202.id, today, 3000);
  assert.deepEqual(await rcv.overdueAlerts(ago(-20)), { raised: 4 });
  n = await notes(); assert.deepEqual([...new Set(n.map((x) => x.title))], ['Invoice 101 is 30 days overdue: Sample Store', 'Invoice 101 is 7 days overdue: Sample Store', 'Invoice 105 is 7 days overdue: Sample Store', 'Invoice 107-R is 7 days overdue: Sample Store', 'Invoice 202 is 7 days overdue: Sample Cafe', 'Invoice 203 is 7 days overdue: Sample Cafe']);
  // an invoice first seen when it is already past two steps is announced once, for the latest step
  await invoice(loft, '302', ago(200), 600); assert.deepEqual(await rcv.overdueAlerts(today), { raised: 1 });
  const t302 = (await notes()).filter((x) => x.title.includes('302')); assert.deepEqual([...new Set(t302.map((x) => x.title))], ['Invoice 302 is 60 days overdue: Sample Loft']); assert.match(t302[0].body, /Not chased yet/);
  assert.deepEqual((await q(`SELECT step FROM invoice_overdue_alerts WHERE invoice_number='302' ORDER BY step`)).map((r) => r.step), [7, 30, 60]);
  assert.deepEqual(await rcv.overdueAlerts(today), { raised: 0 }); assert.equal(toGc(), 1);
  assert.equal(n.filter((x) => !['owner@x.net', 'sub@x.net', 'exec@x.net'].includes(x.email)).length, 0);   // not the estimator or the project manager
  assert.ok(n.some((x) => x.email === 'sub@x.net'));   // the Sub Admin is told whatever the Exec Assistant is told
  // the alert cannot be written: no step is marked, so the next check raises it (a step is marked only after people were told)
  const steps = async (num) => (await q('SELECT step FROM invoice_overdue_alerts WHERE invoice_number=$1 ORDER BY step', [num])).map((r) => r.step), titles = async (num) => (await notes()).filter((x) => x.title.includes(`Invoice ${num} `)).map((x) => [x.email, x.title]);
  await invoice(loft, '303', ago(40), 450);   // 10 days overdue
  await q('ALTER TABLE notifications RENAME TO notifications_off');
  try { assert.deepEqual(await rcv.overdueAlerts(today), { raised: 0 }); } finally { await q('ALTER TABLE notifications_off RENAME TO notifications'); }
  assert.deepEqual(await steps('303'), []);
  assert.deepEqual(await rcv.overdueAlerts(today), { raised: 1 }); assert.deepEqual(await steps('303'), [7]); assert.equal((await titles('303')).length, 3);
  // a Sub Admin whose Compliance area was switched off is not told, like an Exec Assistant in the same position
  await invoice(loft, '305', ago(40), 470); await q(`UPDATE app_users SET access=$2 WHERE id=$1`, [ids.sub, { areas: ['projects'] }]);
  try { assert.deepEqual(await rcv.overdueAlerts(today), { raised: 1 }); assert.deepEqual((await titles('305')).map((x) => x[0]), ['exec@x.net', 'owner@x.net']); } finally { await q(`UPDATE app_users SET access=NULL WHERE id=$1`, [ids.sub]); await q(`DELETE FROM client_invoices WHERE project_id=$1 AND number='305'`, [loft]); await q(`DELETE FROM invoice_overdue_alerts WHERE project_id=$1 AND invoice_number='305'`, [loft]); }   // 305 was only for this check: the figures further down do not count it
  // nobody to tell: nothing is marked; then only the owner is active, and only the owner is told
  await invoice(loft, '304', ago(40), 460); await q(`UPDATE app_users SET active=false WHERE id = ANY($1::uuid[])`, [[ids.owner, ids.exec, ids.sub]]);
  try {
    assert.deepEqual(await rcv.overdueAlerts(today), { raised: 0 }); assert.deepEqual(await steps('304'), []);
    await q('UPDATE app_users SET active=true WHERE id=$1', [ids.owner]);
    assert.deepEqual(await rcv.overdueAlerts(today), { raised: 1 }); assert.deepEqual(await titles('304'), [['owner@x.net', 'Invoice 304 is 7 days overdue: Sample Loft']]);
  } finally { await q(`UPDATE app_users SET active=true WHERE id = ANY($1::uuid[])`, [[ids.owner, ids.exec, ids.sub]]); }
  // 7 was raised earlier; the next check finds the invoice past 30 and 60 at once: one alert, for 60, and all three steps are marked
  await rcv.overdueAlerts(ago(-51));
  assert.deepEqual((await titles('303')).map((x) => x[1]), ['Invoice 303 is 60 days overdue: Sample Loft', 'Invoice 303 is 60 days overdue: Sample Loft', 'Invoice 303 is 60 days overdue: Sample Loft', 'Invoice 303 is 7 days overdue: Sample Loft', 'Invoice 303 is 7 days overdue: Sample Loft', 'Invoice 303 is 7 days overdue: Sample Loft']);
  assert.deepEqual(await steps('303'), [7, 30, 60]);
});

test('a check that finds more than 10 invoices at once gives each person one alert for all of them, and marks every step', async () => {
  const [g] = await q(`INSERT INTO gcs(name) VALUES ('Birch Hollow Builders') RETURNING id`), p = await project('Sample Arcade', g.id);
  for (let k = 1; k <= rcv.MANY + 1; k++) await invoice(p, `B-${k}`, ago(40), 100);   // 11 invoices, each 10 days overdue
  assert.deepEqual(await rcv.overdueAlerts(today), { raised: 11 });
  const mine = await q(`SELECT u.email, n.title, n.body FROM notifications n JOIN app_users u ON u.id=n.user_id WHERE n.kind='receivable' AND (n.title LIKE '%B-%' OR n.title LIKE '%invoices are overdue') ORDER BY u.email`);
  assert.deepEqual(mine.map((x) => [x.email, x.title]), [['exec@x.net', '11 invoices are overdue'], ['owner@x.net', '11 invoices are overdue'], ['sub@x.net', '11 invoices are overdue']]); assert.match(mine[0].body, /\$1,100\.00 is open on 11 invoices/); assert.match(mine[0].body, /Money Owed To Us/);
  assert.equal((await q(`SELECT count(*)::int AS n FROM invoice_overdue_alerts WHERE project_id=$1 AND step=7`, [p]))[0].n, 11);
  assert.equal((await q(`SELECT count(*)::int AS n FROM email_outbox WHERE kind='user_alert'`))[0].n, 0); assert.match(mine[0].body, /They are: B-1 \(Sample Arcade, \$100\.00, 10 days\); /); for (let k = 1; k <= rcv.MANY + 1; k++) assert.ok(mine[0].body.includes(`B-${k} (Sample Arcade, $100.00, 10 days)`));   // no email of its own; the one alert names them all
  assert.deepEqual(await rcv.overdueAlerts(today), { raised: 0 });
});

test('Days To Pay By GC: invoices paid, average days, slowest invoice and amount open, the same figures as the GC Record on a lead', async () => {
  const [q1] = await q(`INSERT INTO gcs(name) VALUES ('Quarry Lane Construction, Inc.') RETURNING id`), [q2] = await q(`INSERT INTO gcs(name) VALUES ('Quarry Lane') RETURNING id`);   // one GC under two spellings
  const a = await project('Sample Fit-Out', q1.id), b = await project('Sample Annex', q2.id);
  await pay(await invoice(a, '1', '2026-09-01', 3000), '2026-10-01', 3000, 'Payment', 'qb-77');   // 30 days
  const i2 = await invoice(b, '2', '2026-10-01', 1100, { held: 100 }); await pay(i2, '2026-10-11', 1000); await pay(i2, '2027-06-01', 100, 'Retainage Release');   // 10 days; retainage received is left out
  await pay(await invoice(a, '3', '2026-10-01', 500), '2026-12-31', 500, 'Payment', 'payout:made-up');   // a December payout: left out
  await invoice(b, '4', ago(3), 250);   // open, not paid
  await pay(await invoice(a, '5', '2026-11-01', 2000), '2026-11-03', 500);   // a quarter paid in 2 days, 1,500 open: not an invoice paid, and its 2 days do not count
  const [paint] = await q(`SELECT id FROM trades WHERE name='Paint'`), [pt2] = await q('INSERT INTO project_trades(project_id,trade_id,original_amount) VALUES ($1,$2,1000) RETURNING id', [a, paint.id]);
  await pay(await invoice(a, '6', '2026-11-01', 100), '2026-11-02', 150); await q(`INSERT INTO client_invoices(project_id,project_trade_id,number,invoice_date,amount,net_basis) VALUES ($1,$2,'6','2026-11-01',100,true)`, [a, pt2.id]);   // one trade line overpaid, the other unpaid: 100 open, so not paid in full
  await q(`INSERT INTO gcs(name) VALUES ('Empty Lot Builders'), ('Old Yard Company')`); await q(`UPDATE gcs SET archived=true WHERE name='Old Yard Company'`); await q(`UPDATE gcs SET email='ap@quarrylane.example', contact_name='Robin Vale' WHERE id=$1`, [q2.id]);
  const d = await card(), row = d.daysToPay.find((r) => r.gc.includes('Quarry Lane'));
  assert.deepEqual(row, { gc: 'Quarry Lane / Quarry Lane Construction, Inc.', avgDaysToPay: 20, paidInvoices: 2, slowestDays: 30, open: 1850 });   // (30 + 10) ÷ 2 = 20; open 250 + 1,500 + 100
  // the list shows the same GC as one fold, with the contact of the entry that has an email, and one chase covers both spellings
  const fold = d.gcs.find((g) => g.gc.includes('Quarry Lane')); assert.deepEqual([fold.gc, fold.open, fold.email, fold.contactName, fold.invoices.length], ['Quarry Lane / Quarry Lane Construction, Inc.', 1850, 'ap@quarrylane.example', 'Robin Vale', 3]);
  assert.equal(d.gcs.filter((g) => g.gc.includes('Quarry Lane')).length, 1);
  await invoice(b, '7', '2026-01-05', 10); const both = await call('POST', '/api/compliance/receivables/draft', { invoices: pick([a, '5'], [b, '7']) }, exec); assert.equal(both.status, 200, JSON.stringify(both.body)); assert.equal(both.body.to, 'ap@quarrylane.example');
  await q(`DELETE FROM client_invoices WHERE project_id=$1 AND number='7'`, [b]);
  // every GC in Admin, GCs has a line, also one with nothing; an archived GC with nothing does not
  assert.deepEqual(d.daysToPay.find((r) => r.gc === 'Empty Lot Builders'), { gc: 'Empty Lot Builders', avgDaysToPay: null, paidInvoices: 0, slowestDays: null, open: 0 }); assert.equal(d.daysToPay.some((r) => r.gc === 'Old Yard Company'), false);
  const [lead] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ('Sample Lead','Quarry Lane','Orlando','New','rcv-test-lead') RETURNING id`);
  const [rec] = (await call('GET', `/api/opportunities/${lead.id}/gc-record`, null, est)).body.gcs; assert.equal(rec.avgDaysToPay, row.avgDaysToPay); assert.equal(rec.paidInvoices, row.paidInvoices);
  const hb = d.daysToPay.find((r) => r.gc === 'Harbor Build LLC'); assert.deepEqual([hb.paidInvoices, hb.avgDaysToPay, hb.slowestDays, hb.open], [3, 23, 40, 12700]); assert.equal((await gcOf('Harbor Build LLC')).open, 12700);   // 205 in 10 days, 106 in 20, 202 in 40 (its last payment): 70 ÷ 3 = 23
  const pr = d.daysToPay.find((r) => r.gc === 'Pine Ridge Contractors'); assert.deepEqual([pr.paidInvoices, pr.avgDaysToPay, pr.slowestDays, pr.open], [0, null, null, 3510]);   // 301 (2,000), 302, 303 and 304
});

test('an invoice QuickBooks shows as settled or changed is marked, is not chased by email and raises no reminder; a chase can still be logged', async () => {
  const [g] = await q(`INSERT INTO gcs(name,contact_name,email) VALUES ('Cedar Point Builders','Lee Marsh','lee@cedarpoint.example') RETURNING id`); ids.depot = await project('Sample Depot', g.id);
  await q(`INSERT INTO qb_invoices(qb_id,doc_number,total,balance,status,imported_total) VALUES ('qb-900','900',500,0,'Imported',500)`); await invoice(ids.depot, '900', ago(60), 500, { qb: 'qb-900' });
  const row = async () => (await gcOf('Cedar Point Builders')).invoices.find((i) => i.number === '900');
  assert.deepEqual([(await row()).checkQuickBooks, (await row()).overdue, (await row()).open], [true, true, 500]);
  const dr = await call('POST', '/api/compliance/receivables/draft', { invoices: pick([ids.depot, '900']) }, exec); assert.equal(dr.status, 409); assert.match(dr.body.error, /QuickBooks shows this invoice as changed or settled/); assert.match(dr.body.error, /Update From QuickBooks/);
  assert.equal((await call('POST', '/api/compliance/receivables/send', { invoices: pick([ids.depot, '900']), to: 'lee@cedarpoint.example', subject: 's', body: 'b' }, sub)).status, 409);
  assert.equal((await call('POST', '/api/compliance/receivables/chases', { invoices: pick([ids.depot, '900']), how: 'Phone', note: 'Lee says it was credited.' }, exec)).status, 200);
  await rcv.overdueAlerts(today); assert.equal((await q(`SELECT count(*)::int AS n FROM invoice_overdue_alerts WHERE project_id=$1`, [ids.depot]))[0].n, 0);
  await q(`UPDATE qb_invoices SET balance=500, status='Changed' WHERE qb_id='qb-900'`); assert.equal((await row()).checkQuickBooks, true);   // changed in QuickBooks after the import (a void makes the total 0)
  await q(`UPDATE qb_invoices SET status='Imported' WHERE qb_id='qb-900'`); assert.equal((await row()).checkQuickBooks, false);
  assert.equal((await call('POST', '/api/compliance/receivables/draft', { invoices: pick([ids.depot, '900']) }, exec)).status, 200);
  assert.deepEqual(await rcv.overdueAlerts(today), { raised: 1 });
});

test('Log As Sent keeps the address; a long reminder is accepted; the send and its chase are one step; a second email chase within two minutes is refused', async () => {
  const d = ids.depot, chasesOf = async (num) => (await gcOf('Cedar Point Builders')).invoices.find((i) => i.number === num).log.map((c) => [c.how, c.to]);
  for (const n of ['901', '902', '903']) await invoice(d, n, ago(50), 100);
  assert.equal((await call('POST', '/api/compliance/receivables/chases', { invoices: pick([d, '901']), how: 'Email', to: 'not an address' }, exec)).status, 400);
  assert.equal((await call('POST', '/api/compliance/receivables/chases', { invoices: pick([d, '901']), how: 'Email', to: 'ap@cedarpoint.example; lee@cedarpoint.example' }, exec)).status, 200);
  assert.equal((await call('POST', '/api/compliance/receivables/chases', { invoices: pick([d, '901']), how: 'Phone', to: 'ap@cedarpoint.example' }, exec)).status, 200);   // a call has no address
  assert.deepEqual(await chasesOf('901'), [['Email', 'ap@cedarpoint.example, lee@cedarpoint.example'], ['Phone', null]]);
  const before = mail.length, msg = { invoices: pick([d, '902']), to: 'lee@cedarpoint.example', subject: 'Past due' };
  assert.equal((await call('POST', '/api/compliance/receivables/send', { ...msg, body: 'x'.repeat(rcv.MAX_MESSAGE + 1) }, sub)).status, 400);
  assert.equal((await call('POST', '/api/compliance/receivables/send', { ...msg, body: 'x'.repeat(15000) }, sub)).status, 200); assert.equal(mail.length, before + 1);   // Chase All for many invoices is longer than 8,000 characters
  const again = await call('POST', '/api/compliance/receivables/send', { ...msg, body: 'Once more' }, owner); assert.equal(again.status, 409); assert.match(again.body.error, /last two minutes by Sam Subadmin/); assert.equal(mail.length, before + 1);
  assert.equal((await call('POST', '/api/compliance/receivables/send', { ...msg, invoices: pick([d, '901']), body: 'After Log As Sent' }, owner)).status, 409); assert.equal(mail.length, before + 1);
  assert.deepEqual(await chasesOf('902'), [['Email', 'lee@cedarpoint.example']]);
  // the email left but its outbox line could not be kept: the send still answers Sent and the chase is on the log, so nobody sends it again
  await q('ALTER TABLE email_outbox RENAME TO email_outbox_off'); let r;
  try { r = await call('POST', '/api/compliance/receivables/send', { ...msg, invoices: pick([d, '903']), body: 'Hello' }, sub); } finally { await q('ALTER TABLE email_outbox_off RENAME TO email_outbox'); }
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(mail.length, before + 2); assert.deepEqual(await chasesOf('903'), [['Email', 'lee@cedarpoint.example']]);
});

test('deleting an invoice takes its chase log and reminder steps with it, so a new invoice under the same number starts clean', async () => {
  const d = ids.depot, id = await invoice(d, '904', ago(40), 300), marks = async () => (await q(`SELECT count(*)::int AS n FROM invoice_overdue_alerts WHERE project_id=$1 AND invoice_number='904'`, [d]))[0].n;
  assert.equal((await call('POST', '/api/compliance/receivables/chases', { invoices: pick([d, '904']), how: 'Phone', note: 'Left a message.' }, exec)).status, 200);
  await rcv.overdueAlerts(today); assert.equal(await marks(), 1);
  assert.equal((await call('DELETE', `/api/projects/${d}/invoices/${id}`, null, exec)).status, 200);
  assert.equal((await q(`SELECT count(*)::int AS n FROM invoice_chases WHERE project_id=$1 AND invoice_number='904'`, [d]))[0].n, 0); assert.equal(await marks(), 0);
  await invoice(d, '904', ago(40), 350);
  const i = (await gcOf('Cedar Point Builders')).invoices.find((x) => x.number === '904'); assert.deepEqual([i.chases, i.lastChased, i.open], [0, null, 350]);
  assert.deepEqual(await rcv.overdueAlerts(today), { raised: 1 }); assert.equal(await marks(), 1);
  assert.equal((await q(`SELECT count(*)::int AS n FROM notifications WHERE kind='receivable' AND title LIKE 'Invoice 904 is 7 days%' AND body LIKE '%$350.00%'`))[0].n, 3);   // the new invoice is announced to all three (owner, Sub Admin, Exec Assistant), although the old one was
  // an invoice on two trade lines: deleting one line keeps the log, deleting the last removes it
  const [paint] = await q(`SELECT id FROM trades WHERE name='Paint'`), [pt2] = await q('INSERT INTO project_trades(project_id,trade_id,original_amount) VALUES ($1,$2,1000) RETURNING id', [d, paint.id]);
  const one = await invoice(d, '905', ago(20), 200, { due: ago(3) }), [two] = await q(`INSERT INTO client_invoices(project_id,project_trade_id,number,invoice_date,amount,net_basis) VALUES ($1,$2,'905',$3,80,true) RETURNING id`, [d, pt2.id, ago(20)]);
  // one due date for the whole invoice, on Compliance and on the project: the date typed on one of its lines
  const c905 = (await gcOf('Cedar Point Builders')).invoices.find((x) => x.number === '905'); assert.deepEqual([c905.dueDate, c905.daysOverdue, c905.open], [ago(3), 3, 280]);
  const bill = (await call('GET', `/api/projects/${d}/billing`, null, exec)).body.filter((x) => x.number === '905');
  assert.deepEqual(bill.map((x) => [x.dueBy, x.dueFrom, x.aging]).sort(), [[ago(3), 'Invoice', '3 Days Overdue'], [ago(3), 'Invoice', '3 Days Overdue']]); assert.deepEqual(bill.map((x) => x.dueDate).sort(), [ago(3), null].sort());   // the edit form still gets what was typed on each line
  assert.equal((await call('POST', '/api/compliance/receivables/chases', { invoices: pick([d, '905']), how: 'Other' }, exec)).status, 200);
  assert.equal((await call('DELETE', `/api/projects/${d}/invoices/${two.id}`, null, exec)).status, 200); assert.equal((await gcOf('Cedar Point Builders')).invoices.find((x) => x.number === '905').chases, 1);
  assert.equal((await call('DELETE', `/api/projects/${d}/invoices/${one}`, null, exec)).status, 200); assert.equal((await q(`SELECT count(*)::int AS n FROM invoice_chases WHERE project_id=$1 AND invoice_number='905'`, [d]))[0].n, 0);
});

test('the screen and the help say the same thing, with the exact words', () => {
  const src = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  for (const w of ['Money Owed To Us', 'Days To Pay By GC', 'Not Due Yet', 'Chase All', 'Log Chase', 'Log As Sent', 'Copy Text', 'Last Chased', 'Payment Terms (Days)', 'Invoices Paid', 'Average Days To Pay', 'Slowest Invoice (Days)', 'Amount Open Now', 'Check In QuickBooks', 'No Paid Invoices On File', 'maxlength: 20000', 'Nothing is sent until you press Send', '/compliance/receivables']) assert.ok(src.includes(w), w);
  const help = fs.readFileSync(new URL('../docs/help/compliance.md', import.meta.url), 'utf8');
  for (const w of ['## Money Owed To Us', '**Chase**', '**Chase All**', '**Log Chase**', '**Copy Text**', '**Days To Pay By GC**', '**Payment Terms (Days)**', '**Check In QuickBooks**', '**No Paid Invoices On File**']) assert.ok(help.includes(w), w);
  for (const f of ['../docs/help/compliance.md', '../docs/help/projects.md', '../docs/help/estimating.md', '../docs/help/dashboard.md', '../docs/help/reports.md']) assert.ok(!/^\s*(\||```|!\[)|\]\(http/m.test(fs.readFileSync(new URL(f, import.meta.url), 'utf8')), f + ' keeps to the plain Markdown the reader shows');
});
