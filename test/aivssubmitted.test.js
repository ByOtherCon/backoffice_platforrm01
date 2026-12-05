// AI proposal vs submitted proposal: the comparison made at submission, what is shown on the lead, the report, and the summary the
// estimating chat learns from.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
process.env.ANTHROPIC_API_KEY = 'test-key';
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'bo-avs-'));
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const ai = await import('../server/ai.js');
const addr = await import('../server/address.js');
const ec = await import('../server/estimateChat.js');
const avs = await import('../server/aiVsSubmitted.js');
const { todayEastern, shift } = await import('../src/lib/estimating.ts');
const today = todayEastern();

// the AI reading an uploaded proposal PDF: answers with `aiReply`, or fails when it is null
let aiReply = null;
const claude = async () => (aiReply ? { ok: true, json: async () => ({ content: [{ type: 'tool_use', name: 'record_proposal', input: aiReply }], usage: { input_tokens: 900, output_tokens: 120 } }) } : { ok: false, status: 500, json: async () => ({}) });
const census = async (url) => { const u = new URL(url), c = (k) => u.searchParams.get(k); return { ok: true, json: async () => ({ result: { addressMatches: [{ matchedAddress: c('street'), addressComponents: { city: c('city'), state: c('state'), zip: c('zip'), fromAddress: c('street') } }] } }) }; };

let base, owner, est, pm, estId, estUser, tDemo, tDry, tPaint;
async function call(method, p, body, cookie, raw) {
  const r = await fetch(base + p, { method, headers: { ...(body && !raw ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(raw ? { 'x-file-name': raw } : {}) }, body: body ? (raw ? body : JSON.stringify(body)) : undefined });
  const t = await r.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: r.status, body: b };
}
const login = async (email) => (await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) })).headers.get('set-cookie').split(';')[0];
let n = 0; const pdf = () => Buffer.from(`%PDF-1.4\n% proposal ${++n}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF`);
// a lead, accepted (so it can be submitted)
const lead = async (name, gc = 'CW Hayes Construction') => {
  const v = (await call('POST', '/api/address/verify', { street: `${100 + n++} Main St`, city: 'Orlando', state: 'FL', zip: '32801', kind: 'project' }, est)).body;
  const r = await call('POST', '/api/opportunities', { name, client: name, gc, addr: { ...v.address, token: v.token }, sourceType: 'Referral', estimatorId: estId, due: shift(today, 7), type: 'Restaurant' }, est); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await call('POST', `/api/opportunities/${r.body.id}/status`, { status: 'Accepted' }, est)).status, 200); return r.body.id;
};
// a proposal from the AI (a preview), as the estimating chat saves it
const preview = async (oid, input) => {
  const [o] = await q('SELECT * FROM opportunities WHERE id=$1', [oid]); let [c] = await q('SELECT id FROM estimate_chats WHERE opportunity_id=$1', [oid]);
  c ||= (await q('INSERT INTO estimate_chats(opportunity_id, created_by) VALUES ($1,$2) RETURNING id', [oid, estId]))[0];
  return ec.createDraft(estUser, o, c.id, null, input);
};
const AI = (over = {}) => ({ projectName: 'Job', trades: [
  { name: 'Demolition', items: ['D-1: Remove and dispose of existing ACT ceiling, 2,400 SF.', 'D-2: Remove existing floor finish.'], total: 12500 },
  { name: 'Framing & Drywall', items: ['Type 1 partition: 3-5/8" 20 ga. studs — _____ LF'], total: 40000 }], ...over });
const upload = async (oid) => { const r = await call('POST', `/api/opportunities/${oid}/files?kind=Proposal`, pdf(), est, 'Proposal.pdf'); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const submit = (oid, fileId, prices) => call('POST', `/api/opportunities/${oid}/submissions`, { fileId, date: today, method: 'Email', prices }, est);
const compared = async (oid) => (await call('GET', `/api/opportunities/${oid}/ai-vs-submitted`, null, est)).body.comparisons;

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, nm, r] of [['owner@x.net', 'Benny', 'Super Admin'], ['est@x.net', 'Juliana', 'Estimator'], ['pm@x.net', 'Pat', 'Project Manager']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4)', [e, nm, r, h]);
  estId = (await q(`SELECT id FROM app_users WHERE email='est@x.net'`))[0].id; estUser = { id: estId, name: 'Juliana', email: 'est@x.net', role: 'Estimator' };
  [tDemo, tDry, tPaint] = (await q(`INSERT INTO trades(name,sort) VALUES ('Demolition',1),('Framing & Drywall',2),('Paint',3) RETURNING id`)).map((r) => r.id);
  addr.setAddressFetch(census); ai.setFetch(claude);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
  owner = await login('owner@x.net'); est = await login('est@x.net'); pm = await login('pm@x.net');
});
after(async () => { server.close(); await pool.end(); fs.rmSync(process.env.UPLOAD_DIR, { recursive: true, force: true }); });

test('a scope line is the same line when only its item code, quantity or blanks differ', () => {
  assert.equal(avs.lineKey('D-1: Remove and dispose of existing ACT ceiling, 2,400 SF.'), avs.lineKey('Remove and dispose of existing ACT ceiling, _____ SF'));
  assert.notEqual(avs.lineKey('Remove existing floor finish.'), avs.lineKey('Remove existing wall base.'));
});

test('at submission the uploaded PDF is compared with the AI\'s last proposal: prices, added and removed trades, and changed scope lines', async () => {
  const oid = await lead('Wingstop - Orlando');
  await preview(oid, AI({ trades: [{ name: 'Demolition', items: ['Old line'], total: 9000 }] }));   // an earlier preview: not the last one
  await preview(oid, AI());
  aiReply = { trades: [{ trade: 'Demolition', amount: 13000, items: ['D-1: Remove and dispose of existing ACT ceiling, 2,600 SF.', 'Haul-off of all demolition debris.'] }, { trade: 'Paint', amount: 4000, items: ['Paint all new walls.'] }], total: 17000, warnings: [] };
  const up = await upload(oid); assert.equal(up.parsed.scope.length, 2);
  const r = await submit(oid, up.fileId, [{ tradeId: tDemo, amount: 13000 }, { tradeId: tPaint, amount: 4000 }]); assert.equal(r.status, 200, JSON.stringify(r.body));
  const [c] = await compared(oid);
  assert.deepEqual([c.version, c.preview, c.gc, c.aiTotal, c.submittedTotal, c.diff, c.pct, c.scopeKnown], [1, 2, 'CW Hayes Construction', 52500, 17000, -35500, -67.6, true]);
  const by = Object.fromEntries(c.trades.map((t) => [t.trade, t]));
  assert.deepEqual([by.Demolition.ai, by.Demolition.submitted, by.Demolition.diff, by.Demolition.pct, by.Demolition.change], [12500, 13000, 500, 4, 'Price Changed']);
  assert.deepEqual([by.Demolition.added, by.Demolition.removed], [['Haul-off of all demolition debris.'], ['D-2: Remove existing floor finish.']]);   // the ACT line only changed its quantity
  assert.deepEqual([by['Framing & Drywall'].change, by['Framing & Drywall'].submitted, by['Framing & Drywall'].diff], ['Removed By Estimator', null, -40000]);
  assert.deepEqual([by.Paint.change, by.Paint.ai, by.Paint.submitted, by.Paint.added], ['Added By Estimator', null, 4000, ['Paint all new walls.']]);
  assert.equal((await call('GET', `/api/opportunities/${oid}/ai-vs-submitted`, null, pm)).status, 403);
});

test('nothing is recorded when the submitted PDF was not read into trade prices, or the AI wrote no proposal for the lead', async () => {
  const unread = await lead('Not read'); await preview(unread, AI()); aiReply = null;
  const up = await upload(unread); assert.equal(up.parsed, null);
  assert.equal((await submit(unread, up.fileId, [{ tradeId: tDemo, amount: 12000 }])).status, 200);   // the prices were typed by hand
  assert.deepEqual(await compared(unread), []);
  const noAi = await lead('No AI'); aiReply = { trades: [{ trade: 'Demolition', amount: 5000, items: ['Demo'] }], total: 5000, warnings: [] };
  assert.equal((await submit(noAi, (await upload(noAi)).fileId, [{ tradeId: tDemo, amount: 5000 }])).status, 200);
  assert.deepEqual(await compared(noAi), []);
  assert.equal((await q('SELECT count(*)::int AS n FROM ai_submission_comparisons WHERE opportunity_id = ANY($1::uuid[])', [[unread, noAi]]))[0].n, 0);
});

test('a final proposal made by the AI and submitted as it is: same prices, and its scope lines are the preview\'s', async () => {
  const oid = await lead('Final as is'); const d = await preview(oid, AI());
  const fin = await ec.finalFromDraft(estUser, d.id), file = fin.files.find((f) => f.kind === 'PDF');
  assert.equal((await submit(oid, file.id, [{ tradeId: tDemo, amount: 12500 }, { tradeId: tDry, amount: 40000 }])).status, 200);
  const [c] = await compared(oid);
  assert.deepEqual([c.scopeKnown, c.diff, c.trades.map((t) => [t.trade, t.change, t.added.length, t.removed.length])], [true, 0, [['Demolition', 'Same Price', 0, 0], ['Framing & Drywall', 'Same Price', 0, 0]]]);
});

test('a bundled lead: the submission for the main GC is compared with the AI\'s proposal for that GC, not another GC\'s', async () => {
  const oid = await lead('Bundled job'); await q(`UPDATE opportunities SET invitations=$2 WHERE id=$1`, [oid, JSON.stringify([{ gc: 'Other Builders' }])]);
  await preview(oid, AI({ trades: [{ name: 'Demolition', items: ['Demo for CW Hayes'], total: 10000 }] }));
  await preview(oid, AI({ createdFor: 'Other Builders', trades: [{ name: 'Demolition', items: ['Demo for Other Builders'], total: 20000 }] }));
  aiReply = { trades: [{ trade: 'Demolition', amount: 11000, items: ['Demo for CW Hayes'] }], total: 11000, warnings: [] };
  assert.equal((await submit(oid, (await upload(oid)).fileId, [{ tradeId: tDemo, amount: 11000 }])).status, 200);
  const [c] = await compared(oid); assert.deepEqual([c.preview, c.gc, c.trades[0].ai, c.trades[0].pct], [1, 'CW Hayes Construction', 10000, 10]);
});

test('learning: a short summary of what the estimators changed goes into the estimating chat\'s instructions', async () => {
  // a second lead where the estimator also added the haul-off line and raised Demolition
  const oid = await lead('Second lead'); await preview(oid, AI({ trades: [{ name: 'Demolition', items: ['D-1: Remove existing floor finish.'], total: 10000 }] }));
  aiReply = { trades: [{ trade: 'Demolition', amount: 10800, items: ['Remove existing floor finish.', 'Haul-off of all demolition debris.'] }], total: 10800, warnings: [] };
  assert.equal((await submit(oid, (await upload(oid)).fileId, [{ tradeId: tDemo, amount: 10800 }])).status, 200);
  const l = (await call('GET', '/api/estimating/ai-learning', null, est)).body;
  assert.equal(l.leads, 4);   // Wingstop, Final as is, Bundled job, Second lead
  const demo = l.trades.find((t) => t.trade === 'Demolition');
  assert.deepEqual([demo.leads, demo.kept, demo.priceChanged, demo.avgPct], [4, 4, 3, 5.5]);   // +4%, 0%, +10%, +8% → 5.5%
  assert.deepEqual(demo.linesAdded, [{ text: 'Haul-off of all demolition debris.', leads: 2 }]);
  assert.match(l.text, /^# What the estimators changed before submitting \(last 12 months\)/);
  assert.match(l.text, /- Demolition \(4 leads\): kept in 4, price changed in 3, average change \+5\.5% from your price\. Lines often added: "Haul-off of all demolition debris\." \(2\)\./);
  assert.match(l.text, /- Paint \(1 lead\): added by the estimator in 1 \(you did not include it\)\./);
  assert.ok(l.text.length <= 2400);
  const sys = await ec.systemPrompt({ files: [], problems: [], text: '' });
  assert.ok(sys.includes(l.text)); assert.ok(sys.indexOf(l.text) > sys.indexOf('# byOther estimating instructions') && sys.indexOf(l.text) < sys.lastIndexOf('How byOther proposals are written'));
  // only the last 12 months count
  await q(`UPDATE submissions SET submitted_date=$2 WHERE opportunity_id=$1`, [oid, shift(today, -400)]);
  assert.equal((await avs.learnedNotes()).leads, 3);
  await q(`UPDATE submissions SET submitted_date=$2 WHERE opportunity_id=$1`, [oid, today]);
});

test('a removed submission\'s comparison is not shown, and a submission made before this existed is compared once', async () => {
  const oid = (await q(`SELECT id FROM opportunities WHERE name='Second lead'`))[0].id, [s] = await q('SELECT id FROM submissions WHERE opportunity_id=$1', [oid]);
  assert.equal((await call('POST', `/api/opportunities/${oid}/submissions/${s.id}/void`, { reason: 'Wrong PDF' }, est)).status, 200);
  assert.deepEqual(await compared(oid), []); assert.equal((await avs.learnedNotes()).leads, 3);
  const wing = (await q(`SELECT id FROM opportunities WHERE name='Wingstop - Orlando'`))[0].id;
  await q('DELETE FROM ai_submission_comparisons WHERE opportunity_id=$1', [wing]); assert.deepEqual(await compared(wing), []);
  assert.deepEqual(await avs.compareMissing(), { compared: 1 });
  const [c] = await compared(wing); assert.deepEqual([c.preview, c.trades.length], [2, 3]);
  assert.deepEqual(await avs.compareMissing(), { compared: 0 });
});

test('report: AI price vs submitted price by lead and trade, with quick reports by trade and by estimator, for estimating roles', async () => {
  const src = (await call('GET', '/api/reports/sources', null, est)).body;
  assert.ok(src.sources.some((s) => s.id === 'ai_vs_submitted'));
  assert.deepEqual(src.presets.filter((p) => p.source === 'ai_vs_submitted').map((p) => p.name), ['AI vs submitted price by trade', 'AI vs submitted price by estimator']);
  assert.ok(!(await call('GET', '/api/reports/sources', null, pm)).body.sources.some((s) => s.id === 'ai_vs_submitted'));
  assert.equal((await call('POST', '/api/reports/run', { source: 'ai_vs_submitted' }, pm)).status, 403);
  const all = (await call('POST', '/api/reports/run', { source: 'ai_vs_submitted' }, est)).body;
  const w = all.rows.filter((r) => r.name === 'Wingstop - Orlando');
  assert.deepEqual(w.map((r) => [r.trade, r.change, r.aiPrice, r.submittedPrice, r.difference, r.differencePct, r.estimator, r.linesAdded, r.linesRemoved]),
    [['Demolition', 'Price Changed', 12500, 13000, 500, 4, 'Juliana', 1, 1], ['Framing & Drywall', 'Removed By Estimator', 40000, null, -40000, -100, 'Juliana', 0, 0], ['Paint', 'Added By Estimator', null, 4000, 4000, null, 'Juliana', 1, 0]]);
  assert.ok(!all.rows.some((r) => r.name === 'Second lead'));   // its submission was removed
  assert.equal(all.totals.differencePct, undefined);
  const preset = src.presets.find((p) => p.name === 'AI vs submitted price by trade');
  const g = (await call('POST', '/api/reports/run', preset, est)).body, demo = g.rows.find((r) => r.trade === 'Demolition');
  assert.deepEqual([demo.count, demo.sum_aiPrice, demo.sum_submittedPrice, demo.sum_difference, demo.avg_differencePct], [3, 35000, 36500, 1500, 4.67]);
  const e = (await call('POST', '/api/reports/run', src.presets.find((p) => p.name === 'AI vs submitted price by estimator'), owner)).body;
  assert.deepEqual(e.rows.map((r) => [r.estimator, r.count]), [['Juliana', 6]]);
});

test('two AI trades that match the same app trade are one trade, and so are two scope headings of the uploaded PDF', async () => {
  const oid = await lead('Two headings');   // FRAMING and DRYWALL both match "Framing & Drywall"
  await preview(oid, AI({ trades: [{ name: 'Framing', items: ['Metal stud framing.'], total: 10000 }, { name: 'Drywall', items: ['Hang and finish gypsum board.'], total: 30000 }] }));
  aiReply = { trades: [{ trade: 'Framing', amount: 11000, items: ['Metal stud framing.'] }, { trade: 'Drywall', amount: 30000, items: ['Hang and finish gypsum board.'] }], total: 41000, warnings: [] };
  assert.equal((await submit(oid, (await upload(oid)).fileId, [{ tradeId: tDry, amount: 41000 }])).status, 200);
  const [c] = await compared(oid);
  assert.deepEqual([c.aiTotal, c.submittedTotal, c.diff, c.pct], [40000, 41000, 1000, 2.5]);
  assert.deepEqual(c.trades.map((t) => [t.trade, t.ai, t.submitted, t.diff, t.pct, t.change, t.added, t.removed]), [['Framing & Drywall', 40000, 41000, 1000, 2.5, 'Price Changed', [], []]]);
});

test('when the AI left a trade unpriced, the AI total is not shown, so the price the estimator filled in is not a difference', async () => {
  const oid = await lead('Unpriced trade');
  await preview(oid, AI({ trades: [{ name: 'Demolition', items: ['Remove existing floor finish.'], total: 10000 }, { name: 'Paint', items: ['Paint all new walls.'], total: null }] }));
  aiReply = { trades: [{ trade: 'Demolition', amount: 10000, items: ['Remove existing floor finish.'] }, { trade: 'Paint', amount: 5000, items: ['Paint all new walls.'] }], total: 15000, warnings: [] };
  assert.equal((await submit(oid, (await upload(oid)).fileId, [{ tradeId: tDemo, amount: 10000 }, { tradeId: tPaint, amount: 5000 }])).status, 200);
  const [c] = await compared(oid);
  assert.deepEqual([c.aiTotal, c.submittedTotal, c.diff, c.pct], [null, 15000, null, null]);
  assert.deepEqual(c.trades.map((t) => [t.trade, t.ai, t.submitted, t.diff, t.change]), [['Demolition', 10000, 10000, 0, 'Same Price'], ['Paint', null, 5000, null, 'AI Left Unpriced']]);
});

test('the day of the AI\'s preview is the Eastern day, not the UTC day', async () => {
  const oid = (await q(`SELECT id FROM opportunities WHERE name='Unpriced trade'`))[0].id;
  await q(`UPDATE ai_submission_comparisons SET draft_at='2026-12-05T01:30:00Z' WHERE opportunity_id=$1`, [oid]);   // 8:30 pm on Dec 4 in Orlando
  const [c] = await compared(oid); assert.equal(c.previewDate, '2026-12-04');
});
