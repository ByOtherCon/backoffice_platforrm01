// Proposals and change order proposals written on a live project: preview, saved documents (Proposal, copied to SharePoint),
// revisions that never overwrite, statuses, and Mark Approved turning one into change orders exactly once.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
process.env.ANTHROPIC_API_KEY = 'test-key';
Object.assign(process.env, { MS_TENANT_ID: 't', MS_CLIENT_ID: 'c', MS_CLIENT_SECRET: 's', MS_SITE_URL: 'https://x.sharepoint.com/sites/Proj' });
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const sp = await import('../server/sharepoint.js');
const { scopeLines } = await import('../server/projectProposals.js');

let base, owner, pm, tDemo, tDry, tPaint, pid;
// SharePoint: folders are created on request, and every uploaded file is recorded with the folder it went into
const uploads = [], folders = new Map([['projfold', 'P1028_Job']]);
const res = (body, status = 200) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body), arrayBuffer: async () => new ArrayBuffer(0) });
const graph = async (url, init = {}) => {
  const u = new URL(url), p = decodeURIComponent(u.pathname), m = init.method || 'GET';
  if (u.hostname === 'login.microsoftonline.com') return res({ access_token: 'tok', expires_in: 3600 });
  if (/^\/v1.0\/sites\/[^/]+:/.test(p)) return res({ id: 'site1' }); if (p === '/v1.0/sites/site1/drives') return res({ value: [{ id: 'dr1', name: 'Documents' }] });
  let x;
  if ((x = p.match(/^\/v1.0\/drives\/dr1\/items\/([^/:]+)\/children$/))) {
    if (m === 'GET') return res({ value: [] });
    const name = JSON.parse(init.body).name, id = 'f' + folders.size; folders.set(id, name); return res({ id, name, webUrl: 'https://x.sharepoint.com/' + id });
  }
  if ((x = p.match(/^\/v1.0\/drives\/dr1\/items\/([^/:]+):\/(.+):\/content$/)) && m === 'PUT') { uploads.push({ folder: folders.get(x[1]), name: x[2] }); return res({ id: 'u' + uploads.length, name: x[2], webUrl: 'https://x.sharepoint.com/file/' + uploads.length }); }
  return res({ error: { code: 'itemNotFound' } }, 404);
};
const call = async (method, path, body, cookie) => { const r = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const type = r.headers.get('content-type') || ''; if (type.startsWith('application/pdf')) return { status: r.status, type, bytes: Buffer.from(await r.arrayBuffer()) };
  const t = await r.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: r.status, body: b }; };
const login = async (email) => (await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) })).headers.get('set-cookie').split(';')[0];
const list = async () => (await call('GET', `/api/projects/${pid}/proposals`, null, owner)).body;
const proj = async () => (await call('GET', `/api/projects/${pid}`, null, owner)).body;
const proposalDocs = async () => q(`SELECT id, name, sp_url FROM documents WHERE project_id=$1 AND category='Proposal' ORDER BY created_at, name`, [pid]);
const docxText = async (docId) => { const [d] = await q('SELECT storage_key FROM documents WHERE id=$1', [docId]); const fs = await import('node:fs'); const path = await import('node:path'); const { UPLOAD_DIR } = await import('../server/documents.js');
  const zip = await JSZip.loadAsync(fs.readFileSync(path.join(UPLOAD_DIR, d.storage_key))), parts = Object.keys(zip.files).filter((n) => /^word\/(document|header\d*|footer\d*)\.xml$/.test(n));   // the body, the header (the number and date) and the footer
  const xml = (await Promise.all(parts.map((n) => zip.file(n).async('string')))).join(''); return [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('').replace(/&amp;/g, '&'); };
const form = (over = {}) => ({ title: 'Added walls at suite 200', number: 'CO-03', date: '2026-12-04', trades: [
  { tradeId: tDemo, scope: 'Remove existing partition\n  Haul debris off site', exclusions: 'Abatement', price: 4900.01 },
  { tradeId: tPaint, scope: 'Paint new walls, two coats', exclusions: '', price: 1200 }], ...over });

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, r] of [['owner@x.net', 'Super Admin'], ['pm@x.net', 'Project Manager']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4)', [e, e.split('@')[0], r, h]);
  [tDemo, tDry, tPaint] = (await Promise.all(['Demo', 'Framing & Drywall', 'Paint'].map((n, i) => q('INSERT INTO trades(name,sort) VALUES ($1,$2) RETURNING id', [n, i + 1])))).map((r) => r[0].id);
  const [g] = await q(`INSERT INTO gcs(name) VALUES ('Acme Builders') RETURNING id`);
  const [p] = await q(`INSERT INTO projects(name,gc_id,client,address,city,state,zip,proposal_id,sp_item_id,sp_path,folder_url) VALUES ('Lake Nona Clinic',$1,'C','1 Main St','Orlando','FL','32801','P1028','projfold','ByOther/2026/Acme Builders/P1028_Job','https://x.sharepoint.com/projfold') RETURNING id`, [g.id]); pid = p.id;
  const [demo] = await q('INSERT INTO project_trades(project_id,trade_id,original_amount) VALUES ($1,$2,20000) RETURNING id', [pid, tDemo]);
  await q('INSERT INTO project_trades(project_id,trade_id,original_amount) VALUES ($1,$2,85000)', [pid, tDry]);
  await q(`INSERT INTO change_orders(project_id,project_trade_id,number,description,status,approved_date,amount) VALUES ($1,$2,'CO-01','First','Approved','2026-10-01',500), ($1,$2,'CO-02 - Demo','Second','Pending',NULL,700)`, [pid, demo.id]);
  sp.setGraphFetch(graph);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`; owner = await login('owner@x.net'); pm = await login('pm@x.net');
  const [u] = await q(`SELECT id FROM app_users WHERE email='pm@x.net'`); await q('INSERT INTO project_members(project_id,user_id) VALUES ($1,$2)', [pid, u.id]);
});
after(async () => { server.close(); await pool.end(); });

test('scope lines: one bullet per line, two spaces for a sub-bullet, four for a third level', () => {
  assert.deepEqual(scopeLines('Frame walls\n  Studs at 16" o.c.\n    3-5/8" 20ga\n\n\tTab is a third level\n'), [{ text: 'Frame walls', level: 1 }, { text: 'Studs at 16" o.c.', level: 2 }, { text: '3-5/8" 20ga', level: 3 }, { text: 'Tab is a third level', level: 3 }]);
});

test('the next number follows the change orders already on the project, and the preview is the PDF without saving anything', async () => {
  assert.equal((await list()).nextNumber, 'CO-03');
  const r = await call('POST', `/api/projects/${pid}/proposals/preview`, form(), owner);
  assert.equal(r.status, 200); assert.equal(r.type, 'application/pdf'); assert.equal(r.bytes.subarray(0, 5).toString(), '%PDF-');
  assert.equal((await proposalDocs()).length, 0); assert.equal(uploads.length, 0);
  assert.equal((await call('POST', `/api/projects/${pid}/proposals/preview`, form(), pm)).status, 403);
  assert.equal((await call('POST', `/api/projects/${pid}/proposals/preview`, form({ trades: [] }), owner)).status, 400);
});

test('the form is checked: a price for each trade, a trade only once, scope lines, a number not used by a change order', async () => {
  const bad = async (over, status = 400, re) => { const r = await call('POST', `/api/projects/${pid}/proposals`, form(over), owner); assert.equal(r.status, status, JSON.stringify(r.body)); if (re) assert.match(r.body.error, re); };
  await bad({ trades: [{ tradeId: tDemo, scope: 'x', price: '' }] }, 400, /Demo price is required/);
  await bad({ trades: [{ tradeId: tDemo, scope: 'x', price: 1 }, { tradeId: tDemo, scope: 'y', price: 1 }] }, 400, /only once/);
  await bad({ trades: [{ tradeId: tDemo, scope: '   \n ', price: 1 }] }, 400, /Demo scope is required/);
  await bad({ title: '' }, 400, /Title is required/);
  await bad({ number: 'co-02' }, 409, /already used by a change order/);
  assert.equal((await call('POST', `/api/projects/${pid}/proposals`, form(), pm)).status, 403);
  assert.equal((await proposalDocs()).length, 0);
});

let first;
test('saving makes the official .docx and .pdf as project documents (Proposal), copied to 02. Proposal in SharePoint', async () => {
  const r = await call('POST', `/api/projects/${pid}/proposals`, form(), owner); assert.equal(r.status, 200, JSON.stringify(r.body)); first = r.body;
  assert.equal(first.rev, 0); assert.equal(first.number, 'CO-03');
  const docs = await proposalDocs(); assert.equal(docs.length, 2);
  assert.deepEqual(docs.map((d) => d.name).sort(), ['byOther Proposal-P1028_CO-03_Added walls at suite 200_12-04-2026.docx', 'byOther Proposal-P1028_CO-03_Added walls at suite 200_12-04-2026.pdf']);
  assert.ok(docs.every((d) => d.sp_url)); assert.deepEqual(uploads.map((u) => u.folder), ['02. Proposal', '02. Proposal']);
  const words = await docxText(first.files.find((f) => f.name.endsWith('.docx')).id);
  // the change order template: the GC, the project and its site, the P number as the original proposal, the trades, and the contract sums
  // (original contract 20,000 + 85,000; CO-01 approved for 500, CO-02 still pending; this change order 4,901 + 1,200)
  for (const w of ['Change order', 'CO-03 · December 4, 2026', 'General contractorAcme Builders', 'ProjectLake Nona Clinic1 Main StOrlando, FL 32801', 'Original proposalP1028', 'DEMO', 'Remove existing partition', 'Haul debris off site', 'EXCLUSIONS / NOTES', 'Abatement', '$4,901', '$1,200',
    'Original contract amount$105,000', 'Previously approved change orders$500', 'This change order$6,101', 'Revised contract amount$111,601']) assert.ok(words.includes(w), `missing ${w}`);
  assert.ok(!/\[[^\]]*\]/.test(words), 'no placeholder is left');
  const l = await list(); assert.equal(l.nextNumber, 'CO-04'); assert.equal(l.proposals.length, 1);
  const x = l.proposals[0]; assert.deepEqual([x.status, x.latest.rev, x.latest.total, x.revisions.length, x.latest.input.trades[0].price], ['Draft', 0, 6101, 1, 4901]);
  assert.ok(x.latest.pdf.name.endsWith('.pdf') && x.latest.docx.name.endsWith('.docx'));
  assert.equal((await call('GET', `/api/projects/${pid}/proposals`, null, pm)).status, 200);   // the project's PM can see the list
  assert.equal((await call('POST', `/api/projects/${pid}/proposals`, form(), owner)).status, 409);   // the same number twice
});

test('editing makes a new revision (Rev 1) with its own files; the sent files stay; the status goes back to Draft', async () => {
  assert.equal((await call('POST', `/api/projects/${pid}/proposals/${first.id}/status`, { status: 'Sent' }, owner)).body.ok, true);
  assert.equal((await list()).proposals[0].status, 'Sent');
  assert.equal((await call('POST', `/api/projects/${pid}/proposals/${first.id}/status`, { status: 'Approved' }, owner)).status, 400);   // approving goes through Mark Approved
  const prev = await call('POST', `/api/projects/${pid}/proposals/preview`, { ...form(), proposalId: first.id }, owner); assert.equal(prev.status, 200);
  const r = await call('PUT', `/api/projects/${pid}/proposals/${first.id}`, form({ number: 'IGNORED', trades: [...form().trades.slice(0, 1).map((t) => ({ ...t, price: 5200 })), { tradeId: tPaint, scope: 'Paint new walls, two coats\nTouch up', price: 1300 }] }), owner);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.rev, 1); assert.equal(r.body.number, 'CO-03');
  const docs = await proposalDocs(); assert.equal(docs.length, 4); assert.ok(docs.filter((d) => / Rev 1\.(pdf|docx)$/.test(d.name)).length === 2);
  const rw = await docxText(r.body.files.find((f) => f.name.endsWith('.docx')).id); for (const w of ['CO-03 – Revision 1 · December 4, 2026', 'This change order$6,500', 'Revised contract amount$112,000']) assert.ok(rw.includes(w), `missing ${w}`);
  const x = (await list()).proposals[0]; assert.deepEqual([x.status, x.latest.rev, x.latest.total, x.revisions.map((v) => v.rev)], ['Draft', 1, 6500, [1, 0]]);
});

test('Mark Approved adds one change order per trade, numbered like the others and linked to the PDF; approving twice adds nothing', async () => {
  const before = (await proj()).totals.contract;
  assert.equal((await call('POST', `/api/projects/${pid}/proposals/${first.id}/approve`, {}, owner)).status, 400);   // needs the approved date
  assert.equal((await call('POST', `/api/projects/${pid}/proposals/${first.id}/approve`, { approvedDate: '2026-12-05' }, pm)).status, 403);
  const [a, b] = await Promise.all([1, 2].map(() => call('POST', `/api/projects/${pid}/proposals/${first.id}/approve`, { approvedDate: '2026-12-05' }, owner)));
  assert.deepEqual([a.status, b.status].sort(), [200, 409]); const ok = a.status === 200 ? a.body : b.body;
  assert.deepEqual(ok.created.map((c) => [c.number, c.amount]).sort(), [['CO-03 - Demo', 5200], ['CO-03 - Paint', 1300]]);
  const p = await proj(), mine = p.changeOrders.filter((c) => c.number.startsWith('CO-03')), pdf = (await list()).proposals[0].latest.pdf;
  assert.equal(mine.length, 2); assert.ok(mine.every((c) => c.status === 'Approved' && c.approvedDate === '2026-12-05' && c.documentId === pdf.id && / Rev 1\.pdf$/.test(c.documentName)));
  assert.match(mine.find((c) => c.trade === 'Demo').description, /^Added walls at suite 200: Remove existing partition; Haul debris off site$/);
  assert.equal(p.totals.contract, before + 6500); assert.equal(p.trades.find((t) => t.name === 'Paint').original, 0);   // Paint came onto the project through the change order
  assert.equal((await call('POST', `/api/projects/${pid}/proposals/${first.id}/approve`, { approvedDate: '2026-12-05' }, owner)).status, 409);
  assert.equal((await call('PUT', `/api/projects/${pid}/proposals/${first.id}`, form(), owner)).status, 409);   // an approved one is final
  assert.equal((await call('POST', `/api/projects/${pid}/proposals/${first.id}/status`, { status: 'Rejected' }, owner)).status, 409);
  assert.equal((await proj()).changeOrders.length, 4); const x = (await list()).proposals[0]; assert.deepEqual([x.status, x.approvedDate, x.changeOrders], ['Approved', '2026-12-05', 2]);
  // deleting a change order made from it keeps the proposal's PDF (it is still the proposal's file)
  assert.equal((await call('DELETE', `/api/projects/${pid}/change-orders/${mine[0].id}`, null, owner)).status, 200);
  assert.equal((await proposalDocs()).length, 4);
});

test('a single-trade proposal keeps the plain number; a rejected one stays listed and can be revised', async () => {
  const r = await call('POST', `/api/projects/${pid}/proposals`, form({ number: 'CO-04', title: 'Soffit at lobby', trades: [{ tradeId: tDry, scope: 'Frame and hang soffit', price: 3000 }] }), owner); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await call('POST', `/api/projects/${pid}/proposals/${r.body.id}/status`, { status: 'Rejected' }, owner)).status, 200);
  let l = await list(); assert.deepEqual(l.proposals.map((x) => [x.number, x.status]), [['CO-04', 'Rejected'], ['CO-03', 'Approved']]); assert.equal(l.nextNumber, 'CO-05');
  const rv = await call('PUT', `/api/projects/${pid}/proposals/${r.body.id}`, form({ title: 'Soffit at lobby', trades: [{ tradeId: tDry, scope: 'Frame and hang soffit', price: 2500 }] }), owner); assert.equal(rv.body.rev, 1);
  l = await list(); assert.equal(l.proposals[0].status, 'Draft');
  const ok = await call('POST', `/api/projects/${pid}/proposals/${r.body.id}/approve`, { approvedDate: '2026-12-05' }, owner); assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.created.map((c) => [c.number, c.amount]), [['CO-04', 2500]]);
});

test('an archived trade that is still on the project can be on a proposal (new or revised); an archived trade not on the project cannot', async () => {
  const [{ id: tOld }] = await q(`INSERT INTO trades(name,sort,archived) VALUES ('Old Trade',9,true) RETURNING id`);
  await q('UPDATE trades SET archived=true WHERE id=$1', [tDry]);   // Framing & Drywall is on the project
  try {
    const one = (over = {}) => form({ number: 'CO-05', title: 'Bulkhead', trades: [{ tradeId: tDry, scope: 'Frame bulkhead', price: 900 }], ...over });
    assert.equal((await call('POST', `/api/projects/${pid}/proposals/preview`, one(), owner)).status, 200);
    const r = await call('POST', `/api/projects/${pid}/proposals`, one(), owner); assert.equal(r.status, 200, JSON.stringify(r.body));
    const rv = await call('PUT', `/api/projects/${pid}/proposals/${r.body.id}`, one({ trades: [{ tradeId: tDry, scope: 'Frame bulkhead', price: 950 }] }), owner); assert.equal(rv.status, 200, JSON.stringify(rv.body)); assert.equal(rv.body.rev, 1);
    const no = await call('POST', `/api/projects/${pid}/proposals`, one({ number: 'CO-06', trades: [{ tradeId: tOld, scope: 'x', price: 1 }] }), owner);
    assert.equal(no.status, 400); assert.match(no.body.error, /Choose a trade from the list/);
  } finally { await q('UPDATE trades SET archived=false WHERE id=$1', [tDry]); }
});

test('approving checks the number again: a change order added by hand with the same number since the proposal was saved stops it', async () => {
  const r = await call('POST', `/api/projects/${pid}/proposals`, form({ number: 'CO-07', title: 'Ceiling patch' }), owner); assert.equal(r.status, 200, JSON.stringify(r.body));
  const demoPt = (await proj()).changeOrders.find((c) => c.number === 'CO-01').projectTradeId;
  const m = await call('POST', `/api/projects/${pid}/change-orders`, { number: 'CO-07', description: 'By hand', projectTradeId: demoPt, status: 'Pending', amount: 100 }, owner); assert.equal(m.status, 200, JSON.stringify(m.body));
  const before = (await proj()).changeOrders.length;
  const a = await call('POST', `/api/projects/${pid}/proposals/${r.body.id}/approve`, { approvedDate: '2026-12-05' }, owner);
  assert.equal(a.status, 409); assert.match(a.body.error, /^CO-07 is already used by a change order on this project\. Rename that change order first/);
  assert.equal((await proj()).changeOrders.length, before); assert.equal((await list()).proposals.find((x) => x.id === r.body.id).status, 'Draft');
  // once the change order is renamed, approving works
  assert.equal((await call('PUT', `/api/projects/${pid}/change-orders/${m.body.id}`, { number: 'CO-08' }, owner)).status, 200);
  assert.equal((await call('POST', `/api/projects/${pid}/proposals/${r.body.id}/approve`, { approvedDate: '2026-12-05' }, owner)).status, 200);
});

test('the change order template from Admin, AI Estimating is used for proposals on a project; until one is loaded the byOther change order template is used', async () => {
  const fs = await import('node:fs'), info = async () => (await call('GET', '/api/estimating/co-template', null, owner)).body;
  let i = await info(); assert.deepEqual([i.custom, i.sameAsProposal, i.name], [false, false, 'byOther Change Order template.docx']);
  const z = await JSZip.loadAsync(fs.readFileSync(new URL('../server/estimator/co-template.docx', import.meta.url))); z.file('word/footer1.xml', (await z.file('word/footer1.xml').async('string')).replace('184', '777'));
  const up = (cookie, bytes, name) => fetch(`${base}/api/estimating/co-template`, { method: 'POST', headers: { cookie, 'x-file-name': name }, body: bytes });
  const bytes = await z.generateAsync({ type: 'nodebuffer' });
  assert.equal((await up(pm, bytes, 'CO template.docx')).status, 403); assert.equal((await up(owner, Buffer.from('nope'), 'CO template.docx')).status, 400);
  const ok = await up(owner, bytes, 'byOther Change Order.docx'); assert.equal(ok.status, 200); i = await info(); assert.deepEqual([i.custom, i.sameAsProposal, i.name], [true, false, 'byOther Change Order.docx']);
  const r = await call('POST', `/api/projects/${pid}/proposals`, form({ number: 'CO-21', title: 'Lobby soffit' }), owner); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok((await docxText(r.body.files.find((f) => f.name.endsWith('.docx')).id)).includes('777'));
  assert.equal((await call('DELETE', '/api/estimating/co-template', null, pm)).status, 403);
  const back = (await call('DELETE', '/api/estimating/co-template', null, owner)).body; assert.deepEqual([back.custom, back.sameAsProposal, back.name], [false, false, 'byOther Change Order template.docx']);
});
