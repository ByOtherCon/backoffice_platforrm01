// The GC's record on a lead: Bids Sent, Bids Won, Win Rate and Average Days To Pay, counted from the platform's own history.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');

let base, est;
const get = async (p, cookie) => { const r = await fetch(base + p, { headers: cookie ? { cookie } : {} }); return { status: r.status, body: await r.json().catch(() => null) }; };
const lead = async (name, gc, status, extra = {}) => (await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key,invitations,additional_gcs,merged_into) VALUES ($1,$2,'Orlando',$3,$4,$5,$6,$7) RETURNING id`,
  [name, gc, status, name + gc + Math.random(), JSON.stringify(extra.invitations ?? []), extra.additional ?? null, extra.mergedInto ?? null]))[0].id;
const record = async (id) => (await get(`/api/opportunities/${id}/gc-record`, est)).body.gcs;

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  await q(`INSERT INTO app_users(email,name,role,password_hash) VALUES ('est@x.net','Tess Estimator','Estimator',$1)`, [await hashPassword('correct horse battery')]);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
  est = (await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'est@x.net', password: 'correct horse battery' }) })).headers.get('set-cookie').split(';')[0];
});
after(async () => { server.close(); await pool.end(); });

test('a GC nobody has bid to or billed shows no history', async () => {
  const id = await lead('Sample Store A', 'Brand New Builders', 'New');
  assert.deepEqual(await record(id), [{ gc: 'Brand New Builders', sent: 0, won: 0, winRate: null, avgDaysToPay: null, paidInvoices: 0, hasHistory: false }]);
  assert.equal((await get(`/api/opportunities/${id}/gc-record`)).status, 401);   // signed out: refused
  assert.equal((await get('/api/opportunities/00000000-0000-0000-0000-000000000000/gc-record', est)).status, 404);
});

test('sent is Submitted, Awarded, Not Awarded and No Communication; won is Awarded; the GC is matched the way leads match GCs', async () => {
  await lead('Job 1', 'Harbor Build LLC', 'Submitted'); await lead('Job 2', 'Harbor Build', 'Awarded'); await lead('Job 3', 'Harbor Build Construction', 'Not Awarded'); await lead('Job 4', 'harbor build, inc.', 'No Communication');
  for (const s of ['New', 'Reviewing', 'Accepted', 'Started', 'Declined', 'Decided Not To Submit']) await lead('Not sent ' + s, 'Harbor Build', s);   // never sent: not counted
  const kept = await lead('Job 5', 'Other Works', 'Submitted'); await lead('Job 5 copy', 'Harbor Build', 'Submitted', { mergedInto: kept });   // joined into another lead: not counted on its own
  const id = await lead('Sample Store B', 'Harbor Build', 'New'), [g] = await record(id);
  assert.deepEqual({ sent: g.sent, won: g.won, winRate: g.winRate, avgDaysToPay: g.avgDaysToPay, hasHistory: g.hasHistory }, { sent: 4, won: 1, winRate: 25, avgDaysToPay: null, hasHistory: true });   // bids but no payments on file
});

test('a job pitched to several GCs: each one counts it as sent, only the GC that awarded it as won, and the lead shows one line per GC', async () => {
  await lead('Shared Job', 'Pine Ridge Contractors', 'Awarded', { invitations: [{ gc: 'Pine Ridge Contractors' }], additional: 'Lakeside Group; Third Street Corp' });
  await lead('Still Out', 'Lakeside Group', 'Submitted', { invitations: [{ gc: 'Lakeside Group' }, { gc: 'Pine Ridge Contractors' }] });
  const id = await lead('Sample Store C', 'Pine Ridge Contractors', 'Reviewing', { invitations: [{ gc: 'Pine Ridge Contractors' }, { gc: 'Lakeside Group' }] }), gcs = await record(id);
  assert.deepEqual(gcs.map((g) => [g.gc, g.sent, g.won, g.winRate]), [['Pine Ridge Contractors', 2, 1, 50], ['Lakeside Group', 2, 0, 0]]);
});

test('average days to pay: invoices paid in full, invoice date to the payment that finished them; part-paid invoices, retainage releases and payouts are left out', async () => {
  const [g] = await q(`INSERT INTO gcs(name) VALUES ('Quarry Lane Construction, Inc.') RETURNING id`), [p] = await q(`INSERT INTO projects(name,gc_id,client,address) VALUES ('Sample Fit-Out',$1,'C','A') RETURNING id`, [g.id]);
  const inv = async (n, date, amount) => (await q(`INSERT INTO client_invoices(project_id,number,invoice_date,amount) VALUES ($1,$2,$3,$4) RETURNING id`, [p.id, n, date, amount]))[0].id;
  const a = await inv('1', '2026-09-01', 3000), b = await inv('2', '2026-10-01', 1000), c = await inv('3', '2026-10-01', 500), d = await inv('4', '2026-11-01', 9000);
  await q(`INSERT INTO client_payments(client_invoice_id,paid_date,amount,kind,qb_payment_id) VALUES ($1,'2026-10-01',3000,'Payment','qb-77'), ($2,'2026-10-11',1000,'Payment',NULL), ($2,'2027-06-01',100,'Retainage Release',NULL), ($3,'2026-12-31',500,'Payment','payout:made-up'), ($4,'2026-11-02',900,'Payment',NULL)`, [a, b, c, d]);   // invoice 4: a tenth paid the next day, the rest open, so it is not counted yet
  const id = await lead('Sample Store D', 'Quarry Lane', 'New'), [r] = await record(id);
  assert.deepEqual(r, { gc: 'Quarry Lane', sent: 0, won: 0, winRate: null, avgDaysToPay: 20, paidInvoices: 2, hasHistory: true });   // (30 days + 10 days) ÷ 2 invoices = 20, whatever their size
});

test('the screen shows the panel on the lead and with the take-or-decline choice, with the exact words', () => {
  const src = fs.readFileSync(new URL('../public/estimating.js', import.meta.url), 'utf8');
  for (const w of ['GC Record', 'Bids Sent', 'Bids Won', 'Win Rate', 'Average Days To Pay', 'No Paid Invoices On File', 'No History Yet', '/gc-record']) assert.ok(src.includes(w), w);
  assert.match(src, /deciding \? gcRecordPanel\(o, 'wide'\)/); assert.match(src, /msg, gcRecordPanel\(o\),/);
});
