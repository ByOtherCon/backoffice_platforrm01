// Trades with their own description, a change order that brings in a new trade added AS that trade, and a QuickBooks invoice broken
// out by hand. Made-up numbers only.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
process.env.ANTHROPIC_API_KEY = 'test-key';
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const ai = await import('../server/ai.js');

let base, owner, pm, reply, tDemo, tDry, tPaint, tAct, pid, ptDemo, ptDry;
let pdfN = 0; const mkPdf = () => Buffer.from('%PDF-1.4\n% sample ' + (++pdfN) + '\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const claude = async (url, init) => { const tool = JSON.parse(init.body).tools[0].name; return { ok: true, json: async () => ({ content: [{ type: 'tool_use', name: tool, input: reply }], usage: { input_tokens: 10, output_tokens: 10 } }) }; };
const call = async (method, path, body, cookie, raw) => { const r = await fetch(base + path, { method, headers: { ...(body && !raw ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(raw ? { 'x-file-name': raw } : {}) }, body: body ? (raw ? body : JSON.stringify(body)) : undefined }); const t = await r.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: r.status, body: b }; };
const login = async (email) => (await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) })).headers.get('set-cookie').split(';')[0];
const proj = async () => (await call('GET', `/api/projects/${pid}`, null, owner)).body;
const tradeOf = async (tradeId) => (await proj()).trades.find((t) => t.tradeId === tradeId);

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, r] of [['owner@x.net', 'Super Admin'], ['pm@x.net', 'Project Manager']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4)', [e, e.split('@')[0], r, h]);
  [tDemo, tDry, tPaint, tAct] = (await Promise.all(['Demo', 'Framing & Drywall', 'Paint', 'ACT Ceilings'].map((n, i) => q('INSERT INTO trades(name,sort) VALUES ($1,$2) RETURNING id', [n, i + 1])))).map((r) => r[0].id);
  const [g] = await q(`INSERT INTO gcs(name) VALUES ('GC') RETURNING id`);
  const [p] = await q(`INSERT INTO projects(name,gc_id,client,address,city,state,zip,retainage_pct) VALUES ('Job',$1,'C','1 Main St','Orlando','FL','32801',0) RETURNING id`, [g.id]); pid = p.id;
  [{ id: ptDemo }, { id: ptDry }] = await q('INSERT INTO project_trades(project_id,trade_id,original_amount) VALUES ($1,$2,1000), ($1,$3,4000) RETURNING id', [pid, tDemo, tDry]);
  ai.setFetch(claude);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`; owner = await login('owner@x.net'); pm = await login('pm@x.net');
});
after(async () => { server.close(); await pool.end(); });

test('a trade carries its own description: added with the trade, changed later, cleared, and only by the office', async () => {
  assert.equal((await call('PUT', `/api/projects/${pid}/trades/${ptDry}`, { description: 'Metal stud walls at the corridor\nSoffits at the lobby' }, owner)).status, 200);
  let t = await tradeOf(tDry); assert.equal(t.description, 'Metal stud walls at the corridor\nSoffits at the lobby'); assert.equal(t.original, 4000);   // the amount is untouched
  assert.equal((await call('PUT', `/api/projects/${pid}/trades/${ptDry}`, { description: 'Corridor walls', amount: 4500 }, owner)).status, 200);
  t = await tradeOf(tDry); assert.deepEqual([t.description, t.original], ['Corridor walls', 4500]);
  assert.equal((await call('PUT', `/api/projects/${pid}/trades/${ptDry}`, { description: '' }, owner)).status, 200); assert.equal((await tradeOf(tDry)).description, null);
  assert.equal((await call('PUT', `/api/projects/${pid}/trades/${ptDry}`, {}, owner)).status, 400);
  assert.equal((await call('PUT', `/api/projects/${pid}/trades/${ptDry}`, { description: 'x' }, pm)).status, 403);
  assert.equal((await call('PUT', `/api/projects/${pid}/trades/${ptDry}`, { description: 'x'.repeat(2001) }, owner)).status, 400);
  // added by hand with a description
  const add = await call('POST', `/api/projects/${pid}/trades`, { tradeId: tAct, amount: 800, description: 'CO 1' }, owner); assert.equal(add.status, 200, JSON.stringify(add.body));
  t = await tradeOf(tAct); assert.deepEqual([t.original, t.description, t.approvedCOs], [800, 'CO 1', 0]);
  assert.equal((await call('POST', `/api/projects/${pid}/trades`, { tradeId: tAct, amount: 1 }, owner)).status, 409);   // a trade only once on a project
  assert.equal((await call('POST', `/api/projects/${pid}/trades`, { tradeId: tPaint, amount: 1, documentId: '00000000-0000-0000-0000-000000000000' }, owner)).status, 400);   // a file from elsewhere
  // the next change order for that trade is simply the first one against it
  const co = await call('POST', `/api/projects/${pid}/change-orders`, { number: 'CO 2', description: 'More ceiling', projectTradeId: t.id, status: 'Approved', approvedDate: '2026-12-01', amount: 200 }, owner); assert.equal(co.status, 200, JSON.stringify(co.body));
  t = await tradeOf(tAct); assert.deepEqual([t.original, t.approvedCOs, t.contract], [800, 200, 1000]);
});

test('from a document: a line for a trade the job did not have becomes that trade (amount = original contract, described by the CO #); the rest stay change orders', async () => {
  reply = { isChangeOrder: true, number: 'CO-07', date: '2026-11-30', executed: true, description: 'Paint added, demo extra', totalAmount: 1700,
    lines: [{ description: 'Extra demolition at rear', amount: 200, tradeHint: 'demolition' }, { description: 'New paint scope at lobby', amount: 1500, tradeHint: 'paint' }], warnings: [] };
  const d = (await call('POST', `/api/projects/${pid}/change-orders/read`, mkPdf(), owner, 'CO 7.pdf')).body;
  assert.deepEqual(d.lines.map((l) => [l.tradeId, l.newTrade]), [[tDemo, false], [tPaint, true]]); assert.ok(d.warnings.some((w) => /added as a new trade/.test(w)));
  const lines = d.lines.map((l) => ({ ...l, asTrade: l.newTrade }));
  // a trade already on the project cannot be added again as a trade; a new trade cannot start negative
  assert.match((await call('POST', `/api/projects/${pid}/change-orders/from-document`, { documentId: d.documentId, number: 'CO-07', status: 'Approved', approvedDate: '2026-11-30', lines: [{ ...lines[0], asTrade: true }] }, owner)).body.error, /already on this project/);
  assert.equal((await call('POST', `/api/projects/${pid}/change-orders/from-document`, { documentId: d.documentId, number: 'CO-07', status: 'Approved', approvedDate: '2026-11-30', lines: [lines[0], { ...lines[1], amount: -5 }] }, owner)).status, 400);
  assert.equal((await q('SELECT count(*)::int AS n FROM change_orders WHERE number LIKE $1', ['CO-07%']))[0].n, 0);   // nothing half done
  const ok = await call('POST', `/api/projects/${pid}/change-orders/from-document`, { documentId: d.documentId, number: 'CO-07', status: 'Approved', approvedDate: '2026-11-30', description: d.description, lines }, owner);
  assert.equal(ok.status, 200, JSON.stringify(ok.body)); assert.deepEqual(ok.body.created.map((c) => c.number), ['CO-07']); assert.deepEqual(ok.body.trades.map((t) => t.name), ['Paint']);
  const paint = await tradeOf(tPaint); assert.deepEqual([paint.original, paint.approvedCOs, paint.description, paint.documentId, paint.documentName], [1500, 0, 'CO-07 – New paint scope at lobby', d.documentId, 'CO 7.pdf']);
  assert.equal((await tradeOf(tDemo)).approvedCOs, 200);
  // the file stays while a trade uses it, even when the draft is "discarded" again
  await call('DELETE', `/api/projects/${pid}/change-orders/draft/${d.documentId}`, null, owner);
  assert.equal((await q('SELECT count(*)::int AS n FROM documents WHERE id=$1', [d.documentId]))[0].n, 1);
  // only new trades: no CO # or status needed; the description is the line, or the CO # alone
  reply = { isChangeOrder: true, number: '', date: null, executed: false, description: '', totalAmount: null, lines: [], warnings: [] };
  const d2 = (await call('POST', `/api/projects/${pid}/change-orders/read`, mkPdf(), owner, 'Flooring.pdf')).body;
  const [{ id: tFloor }] = await q(`INSERT INTO trades(name,sort) VALUES ('Flooring',9) RETURNING id`);
  // an unsigned (Pending) or Rejected change order cannot become a trade: its amount would go straight into the contract
  for (const status of ['Pending', 'Rejected']) assert.match((await call('POST', `/api/projects/${pid}/change-orders/from-document`, { documentId: d2.documentId, number: 'CO 3', status, lines: [{ tradeId: tFloor, amount: 600, asTrade: true }] }, owner)).body.error, /Only an approved change order can be added as a new trade/);
  assert.equal((await tradeOf(tFloor)), undefined);
  const only = await call('POST', `/api/projects/${pid}/change-orders/from-document`, { documentId: d2.documentId, number: 'CO 3', status: 'Approved', approvedDate: '2026-12-02', lines: [{ tradeId: tFloor, amount: 600, description: '', asTrade: true }] }, owner);
  assert.equal(only.status, 200, JSON.stringify(only.body)); assert.equal((await tradeOf(tFloor)).description, 'CO 3');
  // a change order line still needs its CO #
  assert.equal((await call('POST', `/api/projects/${pid}/change-orders/from-document`, { number: '', status: 'Pending', lines: [{ tradeId: tDemo, amount: 5 }] }, owner)).status, 400);
});

test('a QuickBooks invoice that only says "Pay App 3" can be broken out by hand across the trades, or kept as its lines', async () => {
  const stage = async (qbId, lines, total) => (await q(`INSERT INTO qb_invoices(qb_id,doc_number,txn_date,total,lines,status) VALUES ($1,$1,'2026-12-10',$2,$3,'New') RETURNING id`, [qbId, total, JSON.stringify(lines)]))[0].id;
  const one = await stage('1454', [{ description: 'Pay App 3', itemName: 'Services', amount: 1000 }], 1000);
  const imp = (body) => call('POST', `/api/quickbooks/invoices/${one}/import`, { projectId: pid, retainageHeld: '', ...body }, owner);
  // must add up to the invoice, to trades on that project, each trade once
  assert.match((await imp({ manual: [{ projectTradeId: ptDemo, amount: 300 }, { projectTradeId: ptDry, amount: 600 }] })).body.error, /add up to \$900\.00, but the invoice bills \$1,000\.00\. \$100\.00 is still to assign/);
  assert.match((await imp({ manual: [{ projectTradeId: ptDemo, amount: 1300 }] })).body.error, /\$300\.00 too much/);
  assert.equal((await imp({ manual: [{ projectTradeId: '00000000-0000-0000-0000-000000000000', amount: 1000 }] })).status, 400);
  assert.equal((await imp({ manual: [{ projectTradeId: ptDemo, amount: 500 }, { projectTradeId: ptDemo, amount: 500 }] })).status, 400);
  assert.equal((await imp({ manual: [] })).status, 400);
  const ok = await imp({ manual: [{ projectTradeId: ptDemo, amount: 250 }, { projectTradeId: ptDry, amount: '750.00' }, { projectTradeId: ptDry, amount: 0 }] });
  assert.equal(ok.status, 200, JSON.stringify(ok.body)); assert.equal(ok.body.invoices, 2);
  const rows = await q(`SELECT project_trade_id, amount::float8 AS amount, number FROM client_invoices WHERE qb_invoice_id='1454' ORDER BY amount`);
  assert.deepEqual(rows.map((r) => [r.project_trade_id, r.amount, r.number]), [[ptDemo, 250, '1454'], [ptDry, 750, '1454']]);
  // the review screen knows each trade's description
  const two = await stage('1455', [{ description: 'Demo', itemName: 'Demo', amount: 100 }], 100);
  const prep = (await call('GET', `/api/quickbooks/invoices/${two}/prepare?projectId=${pid}`, null, owner)).body;
  assert.ok(prep.project.trades.some((t) => t.id === ptDry && t.description === null) && prep.project.trades.some((t) => t.description === 'CO 1'));
  // kept as QuickBooks has it: the line goes to its trade as before
  const kept = await call('POST', `/api/quickbooks/invoices/${two}/import`, { projectId: pid, retainageHeld: '', lines: [{ index: 0, projectTradeId: ptDemo }] }, owner);
  assert.equal(kept.status, 200, JSON.stringify(kept.body)); assert.equal((await q(`SELECT amount::float8 AS a FROM client_invoices WHERE qb_invoice_id='1455'`))[0].a, 100);
});
