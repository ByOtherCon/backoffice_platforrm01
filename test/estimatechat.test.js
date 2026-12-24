import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
process.env.ANTHROPIC_API_KEY = 'test-key'; delete process.env.ANTHROPIC_ESTIMATE_MODEL;
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'bo-est-'));
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const ai = await import('../server/ai.js');
const ec = await import('../server/estimateChat.js');
const plans = await import('../server/plans.js');
const addr = await import('../server/address.js');
const { todayEastern, shift } = await import('../src/lib/estimating.ts');
const today = todayEastern();

// ---- a stand-in for the AI service: it keeps every request, takes file uploads, and answers a conversation with whatever `script` holds next
let uploads = [], requests = [], script = [], fileSeq = 0; const unreadable = new Set(), counted = [];
const sse = (events) => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
const startMsg = (usage = { input_tokens: 120, cache_creation_input_tokens: 9000, cache_read_input_tokens: 0, output_tokens: 1 }) => ({ type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], usage } });
const endMsg = (reason, out = 50) => [{ type: 'message_delta', delta: { stop_reason: reason }, usage: { output_tokens: out } }, { type: 'message_stop' }];
const textAnswer = (...pieces) => sse([startMsg(), { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig-abc' } }, { type: 'content_block_stop', index: 0 },
  { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }, ...pieces.map((t) => ({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: t } })), { type: 'content_block_stop', index: 1 }, ...endMsg('end_turn')]);
const toolAnswer = (input, lead = 'Saving it now.') => { const j = JSON.stringify(input), half = Math.floor(j.length / 2);
  return sse([startMsg(), { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: lead } }, { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_' + (++fileSeq), name: 'preview_proposal', input: {} } }, { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: j.slice(0, half) } }, { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: j.slice(half) } }, { type: 'content_block_stop', index: 1 }, ...endMsg('tool_use')]); };
const service = async (url, init = {}) => {
  if (String(url).endsWith('/v1/files')) { const f = init.body.get('file'); uploads.push({ name: f.name, size: f.size, head: Buffer.from(await f.arrayBuffer()).subarray(0, 5).toString() }); return { ok: true, status: 200, json: async () => ({ id: 'file_' + uploads.length }) }; }
  if (String(url).endsWith('/v1/messages/count_tokens')) { const b = JSON.parse(init.body), fid = b.messages[0].content[0]?.source?.file_id; counted.push(fid);
    return unreadable.has(fid) ? { ok: false, status: 400, json: async () => ({ error: { message: 'Could not process PDF' } }) } : { ok: true, status: 200, json: async () => ({ input_tokens: 1200 }) }; }
  const body = JSON.parse(init.body); requests.push({ body, headers: init.headers }); const next = script.shift();
  if (!next) return { ok: true, status: 200, text: async () => textAnswer('(nothing scripted)') };
  if (next.status) return { ok: false, status: next.status, json: async () => ({ error: { message: next.message } }) };
  return { ok: true, status: 200, text: async () => next };
};
let pending = Promise.resolve(); const settle = () => pending;

// a small zip made by hand: one entry stored, one deflated, plus things that are not plans
const zipOf = (entries) => { const parts = [], central = []; let off = 0;
  for (const [name, data, deflate] of entries) { const nm = Buffer.from(name), comp = deflate ? zlib.deflateRawSync(data) : data, crc = zlib.crc32 ? zlib.crc32(data) : 0;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(deflate ? 8 : 0, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nm.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(deflate ? 8 : 0, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    parts.push(lh, nm, comp); central.push(ch, nm); off += 30 + nm.length + comp.length; }
  const cd = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]); };
const pdf = (label) => Buffer.from(`%PDF-1.4\n% ${label}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF`);

let base, owner, est, pm, estId, oid;
const census = async (url) => { const u = new URL(url), c = (k) => u.searchParams.get(k); return { ok: true, json: async () => ({ result: { addressMatches: [{ matchedAddress: c('street'), addressComponents: { city: c('city'), state: c('state'), zip: c('zip'), fromAddress: c('street') } }] } }) }; };
async function call(method, p, body, cookie, raw) {
  const r = await fetch(base + p, { method, headers: { ...(body && !raw ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(raw ? { 'x-file-name': raw } : {}) }, body: body ? (raw ? body : JSON.stringify(body)) : undefined });
  const t = await r.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: r.status, body: b };
}
const login = async (email) => (await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) })).headers.get('set-cookie').split(';')[0];
const chat = async () => (await call('GET', `/api/opportunities/${oid}/estimate-chat`, null, est)).body;
const say = async (text, extra = {}) => { const r = await call('POST', `/api/opportunities/${oid}/estimate-chat`, { text, ...extra }, est); assert.equal(r.status, 200, JSON.stringify(r.body)); await settle(); return r.body; };
const PROPOSAL = { createdFor: 'CW Hayes Construction', projectName: 'Wingstop - St Cloud', projectAddress: '1200 13th St, St Cloud, FL 34769', permitSet: 'RDL Architects, Project #24-118, Issued 10/02/2026',
  trades: [{ name: 'Demolition', items: ['D-1: Remove and dispose of existing ACT ceiling.', 'D-2: Remove existing floor finish.'], total: 12500,
    methodology: { basis: 'Unit rates from the estimating sheet.', lines: [{ description: 'ACT ceiling removal', quantity: 2400, unit: 'SF', rate: 1.25, amount: 3000, source: 'Sheet: Demo ACT' }, { description: 'Dumpster, 30-yard', quantity: 1, unit: 'EA', rate: 950, amount: 950, source: 'Estimator' }] } },
    { name: 'Framing', items: ['Type 1 partition: 3-5/8" 20 ga. studs — _____ LF'], total: null }],
  flagged: [{ item: 'Slab cutting', reference: 'P-1.0 keynote 4' }], needsUpdate: [{ trade: 'Demolition', item: 'Compactor door removal', note: 'Priced at $450 lump sum from the estimator.' }] };
// the AI hands over a proposal; the id of the preview it made
const previewFrom = async (input, text) => { script = [toolAnswer(input, ''), textAnswer('Preview ready.')]; await say(text); const [d] = await q('SELECT id FROM estimate_drafts WHERE opportunity_id=$1 ORDER BY seq DESC LIMIT 1', [oid]); return d.id; };

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, n, r] of [['owner@x.net', 'Benny', 'Super Admin'], ['est@x.net', 'Juliana', 'Estimator'], ['pm@x.net', 'Pat', 'Project Manager']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4)', [e, n, r, h]);
  estId = (await q(`SELECT id FROM app_users WHERE email='est@x.net'`))[0].id;
  await q(`INSERT INTO trades(name,sort) VALUES ('Demolition',1),('Framing & Drywall',2)`);
  addr.setAddressFetch(census); ai.setFetch(service); ec.setRunner((fn) => { pending = fn(); });
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
  owner = await login('owner@x.net'); est = await login('est@x.net'); pm = await login('pm@x.net');
  const v = (await call('POST', '/api/address/verify', { street: '1200 13th St', city: 'St Cloud', state: 'FL', zip: '34769', kind: 'project' }, est)).body;
  const r = await call('POST', '/api/opportunities', { name: 'Wingstop - St Cloud', client: 'Wingstop', gc: 'CW Hayes Construction', addr: { ...v.address, token: v.token }, sourceType: 'Referral', estimatorId: estId, due: shift(today, 7), type: 'Other' }, est);
  assert.equal(r.status, 200, JSON.stringify(r.body)); oid = r.body.id;
});
after(async () => { server.close(); await pool.end(); fs.rmSync(process.env.UPLOAD_DIR, { recursive: true, force: true }); });

test('a lead can be a project type of Other and come from a Referral', async () => {
  const o = (await call('GET', `/api/opportunities/${oid}`, null, est)).body; assert.deepEqual([o.type, o.sourceType], ['Other', 'Referral']);
});

test('a zip is read from disk: PDFs are found (stored or compressed), other files and Mac leftovers are skipped', async () => {
  const z = path.join(process.env.UPLOAD_DIR, 't.zip'); fs.writeFileSync(z, zipOf([['A-1.0 Floor Plan.pdf', pdf('a1'), false], ['sub/A-2.0 RCP.pdf', pdf('a2'), true], ['notes.txt', Buffer.from('x'), false], ['__MACOSX/._A-1.0 Floor Plan.pdf', Buffer.from('junk'), false]]));
  const es = await plans.zipPdfEntries(z); assert.deepEqual(es.map((e) => e.name), ['A-1.0 Floor Plan.pdf', 'sub/A-2.0 RCP.pdf']);
  const out = path.join(process.env.UPLOAD_DIR, 'x.pdf'); await plans.zipExtract(z, es[1], out); assert.deepEqual(fs.readFileSync(out), pdf('a2')); fs.rmSync(z); fs.rmSync(out);
});

test('the estimating instructions are byOther\'s own; only the owner can replace them, and can go back to the original', async () => {
  const d = (await call('GET', '/api/estimating/instructions', null, est)).body; assert.equal(d.custom, false); assert.match(d.text, /byOther Construction — Estimating Skill/); assert.match(d.text, /Pricing Guide/); assert.match(d.text, /FLAGGED ITEMS/);
  assert.equal((await call('PUT', '/api/estimating/instructions', { text: 'x' }, est)).status, 403);
  const s = (await call('PUT', '/api/estimating/instructions', { text: 'Version 2.42: always quote ACT by the square foot.' }, owner)).body; assert.equal(s.custom, true);
  assert.match(await ec.systemPrompt(), /Version 2\.42: always quote ACT by the square foot\./); assert.match(await ec.systemPrompt(), /call preview_proposal/); assert.match(await ec.systemPrompt(), /How byOther proposals are written/);
  // the version is named, and the chat page says which one is being followed
  const named = (await call('PUT', '/api/estimating/instructions', { text: 'Estimating rules 2.42: demo dumpster is now $1,050.', label: 'Estimating 2.42' }, owner)).body; assert.deepEqual([named.label, named.updatedBy], ['Estimating 2.42', 'Benny']);
  assert.deepEqual((({ label, updatedBy, custom }) => [label, updatedBy, custom])((await chat()).instructions), ['Estimating 2.42', 'Benny', true]);
  const back = (await call('PUT', '/api/estimating/instructions', { reset: true }, owner)).body; assert.deepEqual([back.custom, back.label], [false, 'Original (as set up)']);
});

test('the latest estimating file can be loaded from the file itself: text, Markdown, or a Word document; only by the owner', async () => {
  const up = (bytes, name, who = owner) => call('POST', '/api/estimating/instructions/file', bytes, who, name);
  assert.equal((await up(Buffer.from('x'), 'rules.md', est)).status, 403);
  const md = await up(Buffer.from('# Estimating 2.43\n\nDumpster, 30-yard: $1,100'), 'Estimating 2.43.md'); assert.equal(md.status, 200); assert.match(md.body.text, /Dumpster, 30-yard: \$1,100/);
  const xml = '<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:t>Estimating 2.44</w:t></w:r></w:p><w:p><w:r><w:t>Framing &amp; drywall: $9.50</w:t></w:r><w:r><w:tab/><w:t>per SF</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>ACT</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>$4.25</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>';
  const docx = await up(zipOf([['[Content_Types].xml', Buffer.from('<Types/>'), false], ['word/document.xml', Buffer.from(xml), true]]), 'Estimating 2.44.docx'); assert.equal(docx.status, 200, JSON.stringify(docx.body));
  assert.match(docx.body.text, /^Estimating 2\.44\nFraming & drywall: \$9\.50\tper SF\nACT/); assert.match(docx.body.text, /\$4\.25/);
  const JSZip = (await import('jszip')).default, x = new JSZip(); x.file('xl/workbook.xml', '<workbook><sheets><sheet name="Pricing 2.45" sheetId="1"/></sheets></workbook>');
  x.file('xl/sharedStrings.xml', '<sst><si><t>Item</t></si><si><t>Rate</t></si><si><t>ACT ceiling, per SF</t></si></sst>');
  x.file('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><f>4+0.25</f><v>4.25</v></c></row></sheetData></worksheet>');
  const xl = await up(await x.generateAsync({ type: 'nodebuffer' }), 'Estimating 2.45.xlsx'); assert.equal(xl.status, 200, JSON.stringify(xl.body)); assert.equal(xl.body.text, 'Sheet: Pricing 2.45\nItem\tRate\nACT ceiling, per SF\t4.25');   // the pricing workbook, formulas as their values
  assert.equal((await up(Buffer.from('%PDF-1.4'), 'rules.pdf')).status, 400); assert.equal((await up(Buffer.alloc(0), 'rules.md')).status, 400);
  assert.equal((await call('GET', '/api/estimating/instructions', null, est)).body.custom, false);   // reading a file changes nothing until it is saved
});

test('the plans already on the lead are used: nothing is asked for again, each file goes to the AI once, and the answer arrives as it is written', async () => {
  assert.equal((await call('POST', `/api/opportunities/${oid}/plans`, pdf('cover sheet'), est, 'G-0.0 Cover BID SET.pdf')).status, 200);
  assert.equal((await call('POST', `/api/opportunities/${oid}/plans`, zipOf([['A-1.0 Floor Plan.pdf', pdf('a1'), false], ['A-2.0 RCP.pdf', pdf('a2'), true]]), est, 'Bid Set.zip')).status, 200);
  let c = await chat(); assert.deepEqual(c.plans.map((p) => [p.name, p.zip]), [['G-0.0 Cover BID SET.pdf', false], ['Bid Set.zip', true]]); assert.equal(c.chatId, null); assert.equal(c.aiConnected, true);
  assert.deepEqual([c.model, c.effort], ['claude-opus-5-6', 'high']);
  assert.equal((await call('POST', `/api/opportunities/${oid}/estimate-chat`, { text: 'hi' }, pm)).status, 403);
  script = [textAnswer('Here is the ', 'demolition scope.')];
  const ids = await say('Read these plans and list the demolition scope.');
  assert.deepEqual(uploads.map((u) => [u.name, u.head]), [['G-0.0 Cover BID SET.pdf', '%PDF-'], ['A-1.0 Floor Plan.pdf', '%PDF-'], ['A-2.0 RCP.pdf', '%PDF-']]);
  const rq = requests[0].body, first = rq.messages[0].content;
  // the starting model and effort until the owner chooses others in Admin, thinking as much as it needs; no fallback model. Earlier thinking
  // that no longer matches the conversation (the sheet or instructions changed, or the chat began on another model) is left out instead of the answer being refused.
  assert.equal(rq.stream, true); assert.equal(rq.model, 'claude-opus-5-6'); assert.deepEqual(rq.output_config, { effort: 'high' }); assert.deepEqual(rq.thinking, { type: 'adaptive', block_binding: { prefix_mismatch_behavior: 'drop_block' } }); assert.equal(rq.fallbacks, undefined); assert.equal(requests[0].headers['anthropic-beta'], 'thinking-binding-controls-2026-08-01');
  process.env.ANTHROPIC_ESTIMATE_MODEL = 'claude-sonnet-5-5'; assert.equal(await ai.chatModel(), 'claude-opus-5-6'); delete process.env.ANTHROPIC_ESTIMATE_MODEL;
  assert.match(rq.system[0].text, /byOther Construction — Estimating Skill/); assert.match(rq.system[0].text, /How byOther proposals are written/); assert.deepEqual(rq.system[0].cache_control, { type: 'ephemeral' });
  assert.deepEqual(first.filter((b) => b.type === 'document').map((b) => [b.source.type, b.source.file_id, b.title]), [['file', 'file_1', 'G-0.0 Cover BID SET.pdf'], ['file', 'file_2', 'A-1.0 Floor Plan.pdf'], ['file', 'file_3', 'A-2.0 RCP.pdf']]);
  assert.deepEqual(first[2].cache_control, { type: 'ephemeral' });   // the plans are cached for the turns that follow
  const txt = first.at(-1).text; assert.match(txt, /Project: Wingstop - St Cloud/); assert.match(txt, /GC: CW Hayes Construction/); assert.match(txt, /Read these plans and list the demolition scope\./);
  assert.deepEqual(rq.tools.map((t) => t.name), ['preview_proposal']); assert.equal(rq.tool_choice, undefined);
  c = await chat(); assert.equal(c.chatId, ids.chatId); assert.deepEqual(c.messages.map((m) => [m.role, m.status, m.text]), [['user', 'done', 'Read these plans and list the demolition scope.'], ['assistant', 'done', 'Here is the demolition scope.']]);
  assert.equal(c.messages[0].who, 'Juliana'); assert.equal(c.working, false);
  const [use] = await q(`SELECT kind, model, input_tokens, output_tokens, cache_write_tokens FROM ai_usage WHERE kind='estimate'`); assert.deepEqual([use.model, use.input_tokens, use.output_tokens, use.cache_write_tokens], ['claude-opus-5-6', 9120, 50, 9000]);
  // the answer's cost (120 plain input at $4, 9,000 cache write at $5, 50 out at $20 per million) is kept; only the owner is shown it
  assert.equal(Number((await q(`SELECT cost_usd FROM estimate_messages WHERE id=$1`, [c.messages[1].id]))[0].cost_usd), 0.04648); assert.equal(c.messages[1].cost, undefined); assert.equal(c.chatCost, undefined);
  const oc = (await call('GET', `/api/opportunities/${oid}/estimate-chat`, null, owner)).body; assert.equal(oc.messages[1].cost, 0.04648); assert.equal(oc.messages[0].cost, null); assert.equal(oc.chatCost, 0.05);
});

test('a proposal shows as a preview first (nothing saved); Create Final Proposal makes the .pdf and .docx as version 1 in the template, prices in whole dollars rounded up', async () => {
  script = [toolAnswer(PROPOSAL), textAnswer('Preview 1 is ready. Framing still needs a price.')];
  await say('Looks right. Demolition is $12,500. Make the proposal.');
  assert.equal(uploads.length, 3);   // the plans were not sent again
  const second = requests[1].body.messages; assert.equal(second.length, 3); assert.equal(second[1].role, 'assistant'); assert.deepEqual(second[1].content.map((b) => b.type), ['thinking', 'text']); assert.equal(second[1].content[0].signature, 'sig-abc');   // the earlier answer goes back exactly as it came
  assert.ok(!second[2].content.some((b) => b.type === 'document'));
  const third = requests[2].body.messages, result = third.at(-1).content[0]; assert.equal(third.at(-2).content.at(-1).type, 'tool_use'); assert.equal(third.at(-2).content.at(-1).name, 'preview_proposal');
  assert.equal(result.type, 'tool_result'); assert.match(result.content, /^Preview 1 is on the estimator's screen, marked PREVIEW, with a Create Final Proposal button: DEMOLITION \$12,500; FRAMING \$_____\. No price yet: FRAMING\. 1 needs-update item was added to the company list\./);
  let c = await chat(), last = c.messages.at(-1); assert.equal(last.text, 'Saving it now.\n\nPreview 1 is ready. Framing still needs a price.'); assert.deepEqual(last.files.map((f) => [f.kind, f.name]), [['Preview', 'Preview 1']]);
  assert.equal(c.proposals.length, 0);   // nothing is saved until the estimator says so
  // the platform's math check: Demolition's two lines come to $3,950, not the $12,500 price; the AI is told and so is the estimator
  assert.deepEqual(c.drafts[0].checks, { problems: [{ trade: 'DEMOLITION', message: 'The lines add up to $3,950, but the price is $12,500.' }], lines: 2 });
  assert.match(result.content, /The platform checked the math and found 1 problem: DEMOLITION: The lines add up to \$3,950, but the price is \$12,500\. Correct them and send preview_proposal again, or tell the estimator why the numbers are right\./);
  const d = c.drafts[0]; assert.deepEqual([d.seq, d.final, d.total, d.trades.map((t) => [t.name, t.total])], [1, null, null, [['DEMOLITION', 12500], ['FRAMING', null]]]);
  assert.deepEqual(d.trades[0].method, { basis: 'Unit rates from the estimating sheet.', lines: [{ description: 'ACT ceiling removal', quantity: 2400, unit: 'SF', rate: 1.25, amount: 3000, source: 'Sheet: Demo ACT' }, { description: 'Dumpster, 30-yard', quantity: 1, unit: 'EA', rate: 950, amount: 950, source: 'Estimator' }] });
  assert.deepEqual(d.needsUpdate, [{ trade: 'Demolition', item: 'Compactor door removal', note: 'Priced at $450 lump sum from the estimator.' }]); assert.deepEqual(d.flagged, [{ item: 'Slab cutting', note: 'P-1.0 keynote 4' }]);
  // the preview PDF, marked PREVIEW, for anyone estimating
  const pv = await fetch(`${base}/api/estimate-drafts/${d.id}/preview.pdf`, { headers: { cookie: est } }); assert.equal(pv.status, 200); assert.equal(pv.headers.get('content-type'), 'application/pdf'); assert.equal(Buffer.from(await pv.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
  assert.equal((await call('POST', `/api/estimate-drafts/${d.id}/final`, null, pm)).status, 403);
  const fin = await call('POST', `/api/estimate-drafts/${d.id}/final`, null, est); assert.equal(fin.status, 200, JSON.stringify(fin.body));
  const stem = `byOther Proposal-CW Hayes Construction_Wingstop - St Cloud_St Cloud_${today.slice(5, 7)}-${today.slice(8, 10)}-${today.slice(0, 4)}`;   // byOther Proposal-P#_GC_Project Name_City_Date (no P# until the lead is accepted)
  assert.deepEqual([fin.body.version, fin.body.revision, fin.body.files.map((f) => f.name)], [1, null, [`${stem}.pdf`, `${stem}.docx`]]);
  assert.equal((await call('POST', `/api/estimate-drafts/${d.id}/final`, null, est)).status, 409);   // a second click does not make a second version
  c = await chat(); assert.deepEqual(c.drafts[0].final.version, 1); assert.deepEqual(c.proposals.map((p) => p.version), [1, 1]);
  const files = c.drafts[0].final.files;
  const dl = await fetch(`${base}/api/opportunity-files/${files[0].id}`, { headers: { cookie: est } }); assert.equal(dl.status, 200); assert.equal(Buffer.from(await dl.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
  const dx = await fetch(`${base}/api/opportunity-files/${files[1].id}`, { headers: { cookie: est } }); assert.equal(dx.status, 200); const word = Buffer.from(await dx.arrayBuffer()); assert.equal(word.subarray(0, 2).toString(), 'PK');
  // the Word file is the byOther proposal template, filled in: same logo, styles and footer; the blanks carry the GC, the project and its site, the trades and their scope
  const JSZip = (await import('jszip')).default, tpl = await JSZip.loadAsync(fs.readFileSync(new URL('../server/estimator/proposal-template.docx', import.meta.url))), made = await JSZip.loadAsync(word);
  const names = (z) => Object.keys(z.files).sort(); assert.deepEqual(names(made), names(tpl));
  for (const same of ['word/media/image1.png', 'word/styles.xml', 'word/numbering.xml', 'word/footer1.xml', 'word/theme/theme1.xml']) assert.ok((await made.file(same).async('nodebuffer')).equals(await tpl.file(same).async('nodebuffer')), same + ' is untouched');
  const xml = await made.file('word/document.xml').async('string'), words = xml.replace(/<[^>]+>/g, '\u0001').replace(/\u0001+/g, '|');
  assert.match(words, /\|Wingstop - St Cloud\|Demolition \/ Framing\|/); assert.match(words, /\|General contractor\|CW Hayes Construction\|Site address\|1200 13th St\|St Cloud, FL 34769\|/);
  assert.ok(!/\[[^\]|]*\]/.test(words), 'no placeholder is left'); assert.match(words, /\|Proposal \|/);   // no P number until the lead is accepted
  assert.match(words, /\|DEMOLITION\|D-1: Remove and dispose of existing ACT ceiling\.\|D-2: Remove existing floor finish\.\|\$12,500\|FRAMING\|Type 1 partition: 3-5\/8" 20 ga\. studs — _____ LF\|\$_____\|/);
  assert.match(words, /\*Any item not explicitly listed is not included in Scope or Price\./i);
  assert.ok(!/\$12,500\.00/.test(words)); assert.equal((xml.match(/<w:pStyle w:val="ScopeItem"\/>/g) || []).length, 3); assert.equal((xml.match(/<w:drawing>/g) || []).length, (await tpl.file('word/document.xml').async('string')).match(/<w:drawing>/g).length);   // three bullets; the logo is still there
  assert.ok(!/Slab cutting|Compactor door|ACT ceiling removal/.test(words));   // flagged items, needs-update items and the pricing method are for the estimator, not for the GC
  assert.match(words, new RegExp(`\\|${new Date(today + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' })}\\|`));   // the proposal's date on the cover
  const hdr = await made.file('word/header2.xml').async('string'); assert.ok(!/fldChar/.test(hdr)); assert.match(hdr.replace(/<[^>]+>/g, ''), /Wingstop - St Cloud, St Cloud, FL\s*CW Hayes Construction/);
  assert.match((await made.file('word/footer2.xml').async('string')).replace(/<[^>]+>/g, ''), /estimates@byother\.net\s*Page /);   // the footer of pages 2 on: no P number yet, so just the page
  const o = (await call('GET', `/api/opportunities/${oid}`, null, est)).body; assert.equal(o.files.filter((f) => f.kind === 'Proposal').length, 2); assert.ok(o.notes.some((n) => /Proposal version 1 made with the AI estimator by Juliana from Preview 1: DEMOLITION \$12,500, FRAMING \$_____\. Earlier versions are kept\. Permit set: RDL Architects, Project #24-118, Issued 10\/02\/2026\. Flagged for review before sending \(not printed on the proposal\): Slab cutting \(P-1\.0 keynote 4\)/.test(n.body)));
  const pr = (await call('GET', `/api/opportunity-files/${files[0].id}/prices`, null, est)).body; assert.deepEqual(pr.trades.map((t) => [t.trade, t.amount, !!t.tradeId]), [['DEMOLITION', 12500, true]]); assert.equal(pr.version, 1);   // matched to the app's Demolition trade, ready for the Submit window
  assert.equal((await call('GET', `/api/opportunity-files/${files[1].id}/prices`, null, est)).status, 400);
  // the AI hears about the final with the next message
  script = [textAnswer('Noted.')]; await say('Thanks.');
  assert.match(requests.at(-1).body.messages.at(-1).content.at(-1).text, /\[Since your last answer the estimator made the final proposal from Preview 1: version 1 \(byOther Proposal-.*\.pdf and byOther Proposal-.*\.docx\)\.\]/);
  script = [textAnswer('Noted again.')]; await say('Anything else?'); assert.ok(!/Since your last answer/.test(requests.at(-1).body.messages.at(-1).content.at(-1).text));   // told once
});

test('scope lines on three bullet levels with sub-headings, as in byOther proposals; prices are whole dollars, rounded up', async () => {
  const { priceText, proposalSpec, proposalDocx, proposalPdf } = await import('../server/proposalDoc.js');
  assert.deepEqual([priceText(4900), priceText(4900.01), priceText(4899.5), priceText(12499.999), priceText(null)], ['$4,900', '$4,901', '$4,900', '$12,500', '$_____']);
  const spec = proposalSpec({ projectName: 'HomeGoods', trades: [{ name: 'Framing', total: 196999.4, items: [{ text: 'Furnish and install interior partition type B', level: 1 }, { text: 'Height: 14’-6” AFF', level: 2 }, { text: 'Prep for new', level: 3 }, { text: 'Structural framing and blocking', heading: true }, { text: '■ Furnish and install 5/8” Plywood Strapping as required per detail B/C3' }, { text: 'Level 5 finish at Sales floor', level: 0 }] }] });
  assert.equal(spec.trades[0].total, 197000);
  assert.deepEqual(spec.trades[0].lines, [{ text: 'Furnish and install interior partition type B', level: 1 }, { text: 'Height: 14’-6” AFF', level: 2 }, { text: 'Prep for new', level: 3 }, { text: 'STRUCTURAL FRAMING AND BLOCKING', heading: true }, { text: 'Furnish and install 5/8” Plywood Strapping as required per detail B/C3', level: 1 }, { text: 'Level 5 finish at Sales floor', level: 0 }]);
  const JSZip = (await import('jszip')).default, z = await JSZip.loadAsync(await proposalDocx(spec)), xml = await z.file('word/document.xml').async('string');
  // each scope line: its bullet level (none: the first level of the Scope Item list; 0 with no list: a plain line) and its words
  const levels = (xml.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g) || []).filter((p) => /<w:pStyle w:val="ScopeItem"\/>/.test(p)).map((p) => [(p.match(/<w:ilvl w:val="(\d)"\/>/) || [])[1] ?? '-', (p.match(/<w:numId w:val="(\d+)"\/>/) || [])[1] ?? '-', p.replace(/<[^>]+>/g, '')]);
  assert.deepEqual(levels, [['-', '-', 'Furnish and install interior partition type B'], ['1', '90', 'Height: 14’-6” AFF'], ['2', '90', 'Prep for new'], ['-', '-', 'Furnish and install 5/8” Plywood Strapping as required per detail B/C3'], ['0', '0', 'Level 5 finish at Sales floor']]);
  assert.match(xml, /w:left="600" w:hanging="220"\/>[\s\S]*?Height: 14/); assert.match(xml, /\$197,000/); assert.match(xml, /<w:pStyle w:val="Trade"\/>(?:(?!<\/w:p>)[\s\S])*STRUCTURAL FRAMING AND BLOCKING/);
  assert.match(await z.file('word/numbering.xml').async('string'), /<w:lvl w:ilvl="2">/);   // the template's list gets its second and third levels
  const pdfBytes = await proposalPdf(spec); assert.equal(pdfBytes.subarray(0, 5).toString(), '%PDF-');
});

test('a final again adds version 2 and keeps version 1; once the lead has its P number the name starts with it', async () => {
  const id1 = await previewFrom({ ...PROPOSAL, trades: [PROPOSAL.trades[0], { ...PROPOSAL.trades[1], total: 30000 }] }, 'Framing is $30,000. Update it.');
  assert.equal((await call('POST', `/api/estimate-drafts/${id1}/final`, null, est)).status, 200);
  const c = await chat(); assert.deepEqual(c.proposals.map((p) => p.version), [2, 2, 1, 1]); assert.match(c.proposals[0].name, /^byOther Proposal-CW Hayes Construction_Wingstop - St Cloud_St Cloud_\d\d-\d\d-\d{4} \(2\)\.(pdf|docx)$/);   // a second one the same day is added beside the first
  await q(`UPDATE opportunities SET proposal_id='P26011' WHERE id=$1`, [oid]);
  const id2 = await previewFrom(PROPOSAL, 'Save it once more.'); assert.equal((await call('POST', `/api/estimate-drafts/${id2}/final`, null, est)).status, 200);
  assert.match((await chat()).proposals[0].name, /^byOther Proposal-P26011_CW Hayes Construction_Wingstop - St Cloud_St Cloud_\d\d-\d\d-\d{4}\.(pdf|docx)$/);
  assert.equal((await q('SELECT count(*)::int AS n FROM opportunity_files WHERE opportunity_id=$1 AND version=1', [oid]))[0].n, 2);
});

test('a proposal the AI sends incomplete makes no preview: it is told why and can try again; a service error is shown and the next message still works', async () => {
  const before = (await chat()).drafts.length;
  script = [toolAnswer({ projectName: 'Wingstop - St Cloud', trades: [], needsUpdate: [] }, ''), textAnswer('It needs at least one trade. What should it include?')];
  await say('Save a blank one.');
  const res = requests.at(-1).body.messages.at(-1).content[0]; assert.equal(res.is_error, true); assert.match(res.content, /^No preview made: The proposal needs at least one trade/);
  assert.equal((await chat()).drafts.length, before); assert.equal((await chat()).proposals.length, 6);
  script = [{ status: 500, message: 'overloaded' }]; await say('And the ceilings?');
  let c = await chat(); assert.deepEqual([c.messages.at(-1).status, c.messages.at(-1).role], ['error', 'assistant']); assert.match(c.messages.at(-1).error, /AI service refused the request \(500: overloaded\)/);
  script = [textAnswer('ACT ceiling: 2x2 grid.')]; await say('Try again: and the ceilings?');
  c = await chat(); assert.equal(c.messages.at(-1).text, 'ACT ceiling: 2x2 grid.');
  const roles = requests.at(-1).body.messages.map((m) => m.role); assert.deepEqual(roles.slice(-2), ['user', 'user']);   // the failed answer is left out; both questions are there
});

test('plans added later are attached to the next message only; a new conversation starts clean but uses the same plans without sending them again', async () => {
  assert.equal((await call('POST', `/api/opportunities/${oid}/plans`, pdf('addendum'), est, 'Addendum 1 BID SET.pdf')).status, 200);
  script = [textAnswer('Addendum noted.')]; await say('There is an addendum.');
  assert.equal(uploads.length, 4); const lastMsg = requests.at(-1).body.messages.at(-1).content; assert.deepEqual(lastMsg.filter((b) => b.type === 'document').map((b) => b.title), ['Addendum 1 BID SET.pdf']); assert.match(lastMsg.at(-1).text, /New plan files were added to the lead and are attached: Addendum 1 BID SET\.pdf/);
  assert.ok(!/revised plans/i.test(lastMsg.at(-1).text));
  script = [textAnswer('Fresh start.')]; const ids = await say('Start over on pricing.', { newChat: true });
  assert.equal(uploads.length, 4); const rq = requests.at(-1).body.messages; assert.equal(rq.length, 1); assert.equal(rq[0].content.filter((b) => b.type === 'document').length, 4);
  const c = await chat(); assert.equal(c.chatId, ids.chatId); assert.equal(c.chats.length, 2); assert.equal(c.messages.length, 2);
  const old = (await call('GET', `/api/opportunities/${oid}/estimate-chat?chat=${c.chats[1].id}`, null, est)).body; assert.ok(old.messages.length > 6);   // the first conversation is still there
});

test('revised plans: the AI is told to compare them; a revised proposal is saved as Rev 1 next to the original, says Revision 1, and the next one is Rev 2', async () => {
  assert.equal((await call('POST', `/api/opportunities/${oid}/plans?revision=1`, pdf('rev 1 floor plan'), est, 'A-1.0 Floor Plan Rev1 BID SET.pdf')).status, 200);
  assert.ok((await call('GET', `/api/opportunities/${oid}`, null, est)).body.notes.some((n) => /Revised plans "A-1\.0 Floor Plan Rev1 BID SET\.pdf"/.test(n.body)));
  script = [textAnswer('A-1.0: the cash room wall moved 4 feet. Revise the proposal?')]; await say('I added revised plans. Compare them with the earlier set and list what changed.');
  const m = requests.at(-1).body.messages.at(-1).content; assert.deepEqual(m.filter((b) => b.type === 'document').map((b) => b.title), [`A-1.0 Floor Plan Rev1 BID SET.pdf (revised plans, added ${today})`]);
  assert.match(m.at(-1).text, /These are revised plans\. Before anything else, compare them with the earlier set sheet by sheet/);
  const before = (await q(`SELECT count(*)::int AS n FROM opportunity_files WHERE opportunity_id=$1 AND kind='Proposal'`, [oid]))[0].n;
  const rev = { ...PROPOSAL, revision: { isRevision: true, changes: ['Cash room wall moved 4 feet (A-1.0)'] } };
  const id = await previewFrom(rev, 'Yes, revise it.'); const d = (await chat()).drafts.find((x) => x.id === id); assert.deepEqual(d.revision, { changes: ['Cash room wall moved 4 feet (A-1.0)'] });
  const r1 = (await call('POST', `/api/estimate-drafts/${id}/final`, null, est)).body; assert.equal(r1.revision, 1); assert.ok(r1.files.every((f) => / Rev 1\.(pdf|docx)$/.test(f.name)), r1.files[0].name);
  const JSZip = (await import('jszip')).default, made = await JSZip.loadAsync(Buffer.from(await (await fetch(`${base}/api/opportunity-files/${r1.files[1].id}`, { headers: { cookie: est } })).arrayBuffer()));
  assert.match((await made.file('word/document.xml').async('string')).replace(/<[^>]+>/g, ''), /Demolition \/ Framing – Revision 1/);
  assert.equal((await q(`SELECT count(*)::int AS n FROM opportunity_files WHERE opportunity_id=$1 AND kind='Proposal'`, [oid]))[0].n, before + 2);   // the original is kept
  assert.ok((await call('GET', `/api/opportunities/${oid}`, null, est)).body.notes.some((n) => /\(Revision 1\).*Changes in this revision: Cash room wall moved 4 feet \(A-1\.0\)/.test(n.body)));
  const id2 = await previewFrom({ ...rev, revision: { isRevision: true, changes: ['Added a door'] } }, 'One more change.'); assert.equal((await call('POST', `/api/estimate-drafts/${id2}/final`, null, est)).body.revision, 2);
});

test('files attached to a message: a PlanSwift takeoff (Excel or CSV) and a Word proposal are read as text, a photo goes to the AI once; a file is sent with one message only', async () => {
  const JSZip = (await import('jszip')).default, x = new JSZip();
  x.file('[Content_Types].xml', '<Types/>'); x.file('xl/workbook.xml', '<workbook><sheets><sheet name="Takeoff" sheetId="1" r:id="rId1"/></sheets></workbook>');
  x.file('xl/sharedStrings.xml', '<sst><si><t>Condition</t></si><si><t>Quantity</t></si><si><t>Wall Type 1D-6</t></si><si><r><t>ACT </t></r><r><t>2x2</t></r></si></sst>');
  x.file('xl/worksheets/sheet1.xml', '<worksheet><cols><col min="1" max="1"/></cols><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>316</v></c><c r="C2" t="inlineStr"><is><t>LF</t></is></c></row><row r="3"><c r="A3" t="s"><v>3</v></c><c r="C3" t="inlineStr"><is><t>SF</t></is></c><c r="B3"><v>2400.5</v></c></row><row r="4"><c r="A4" s="1"/></row></sheetData></worksheet>');
  const xlsx = await x.generateAsync({ type: 'nodebuffer' });
  assert.equal(await ec.xlsxText(xlsx), 'Sheet: Takeoff\nCondition\tQuantity\nWall Type 1D-6\t316\tLF\nACT 2x2\t2400.5\tSF');
  const up = (bytes, name, purpose, who = est) => call('POST', `/api/opportunities/${oid}/estimate-chat/attachments?purpose=${purpose}`, bytes, who, name);
  assert.equal((await up(xlsx, 'Takeoff.xlsx', 'takeoff', pm)).status, 403); assert.equal((await up(xlsx, 'Takeoff.xlsx', 'nonsense')).status, 400); assert.equal((await up(Buffer.from('MZ'), 'run.exe', 'reference')).status, 400);
  const a1 = (await up(xlsx, 'Takeoff.xlsx', 'takeoff')).body, a2 = (await up(Buffer.from('Condition,Qty\nPaint P-1,5200 SF\n'), 'Paint takeoff.csv', 'takeoff')).body;
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]), a3 = (await up(png, 'Existing storefront.png', 'reference')).body;
  const docXml = '<w:document><w:body><w:p><w:r><w:t>DEMOLITION</w:t></w:r></w:p><w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="15"/></w:numPr></w:pPr><w:r><w:t>Remove and dispose of:</w:t></w:r></w:p><w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="15"/></w:numPr></w:pPr><w:r><w:t>All flooring</w:t></w:r></w:p><w:p><w:r><w:t>$22,000</w:t></w:r></w:p></w:body></w:document>';
  const a4 = (await up(zipOf([['[Content_Types].xml', Buffer.from('<Types/>'), false], ['word/document.xml', Buffer.from(docXml), true]]), 'Old proposal.docx', 'proposal')).body;
  assert.deepEqual([a1.purpose, a3.purpose, a4.purpose], ['takeoff', 'reference', 'proposal']);
  const a5 = (await up(Buffer.from('notes'), 'notes.txt', 'reference')).body; assert.equal((await call('DELETE', `/api/estimate-attachments/${a5.id}`, null, est)).status, 200);   // taken off before sending
  assert.deepEqual((await chat()).attachments.map((a) => a.name), ['Takeoff.xlsx', 'Paint takeoff.csv', 'Existing storefront.png', 'Old proposal.docx']);   // still waiting after a reload
  const n = uploads.length; script = [textAnswer('Discrepancies: 1. Flooring is not in the plans.')];
  await say('Check this proposal and use the takeoff.', { chatId: (await chat()).chatId, attachments: [a1.id, a2.id, a3.id, a4.id] });
  const m = requests.at(-1).body.messages.at(-1).content, texts = m.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  assert.match(texts, /\[PlanSwift takeoff: Takeoff\.xlsx\]\n```\nSheet: Takeoff\nCondition\tQuantity\nWall Type 1D-6\t316\tLF/); assert.match(texts, /\[PlanSwift takeoff: Paint takeoff\.csv\]\n```\nCondition,Qty\nPaint P-1,5200 SF/);
  assert.match(texts, /\[Proposal to check: Old proposal\.docx\]\n```\nDEMOLITION\n- Remove and dispose of:\n  - All flooring\n\$22,000/);
  assert.deepEqual(m.filter((b) => b.type === 'image').map((b) => b.source), [{ type: 'file', file_id: `file_${n + 1}` }]); assert.equal(uploads.length, n + 1); assert.equal(uploads.at(-1).name, 'Existing storefront.png');
  assert.match(m.at(-1).text, /Files the estimator attached to this message: PlanSwift takeoff: Takeoff\.xlsx; PlanSwift takeoff: Paint takeoff\.csv; Photo or document: Existing storefront\.png; Proposal to check: Old proposal\.docx/);
  assert.match(m.at(-1).text, /Use the PlanSwift quantities for pricing/); assert.match(m.at(-1).text, /Check the attached proposal against the plans and the estimating sheet: list the discrepancies and ask which updates to accept/);
  const c = await chat(), mine = c.messages.at(-2); assert.deepEqual(mine.files.map((f) => f.name), ['Takeoff.xlsx', 'Paint takeoff.csv', 'Existing storefront.png', 'Old proposal.docx']); assert.equal(c.attachments.length, 0);
  const got = await fetch(`${base}/api/estimate-attachments/${a3.id}`, { headers: { cookie: est } }); assert.equal(got.status, 200); assert.equal(got.headers.get('content-type'), 'image/png');
  assert.equal((await call('POST', `/api/opportunities/${oid}/estimate-chat`, { text: 'again', chatId: c.chatId, attachments: [a1.id] }, est)).status, 400);   // already sent
  assert.equal((await call('DELETE', `/api/estimate-attachments/${a1.id}`, null, est)).status, 404);
  // a photo is sent to the AI service once, even in a later message: the conversation history refers to it
  script = [textAnswer('Using the same photo.')]; await say('And the storefront?', { chatId: c.chatId }); assert.equal(uploads.length, n + 1);
});

test('the Needs Update list: items the estimating sheet does not cover, from every preview, with a report; only the owner marks them updated', async () => {
  let list = (await call('GET', '/api/estimating/needs-update', null, est)).body; const it = list.find((r) => r.item === 'Compactor door removal');
  assert.ok(it); assert.equal(it.trade, 'Demolition'); assert.ok(it.seen >= 2); assert.match(it.job, /Wingstop - St Cloud/);   // the same item from several previews is one line
  const rep = await fetch(`${base}/api/estimating/needs-update/report.pdf`, { headers: { cookie: est } }); assert.equal(rep.status, 200); assert.equal(Buffer.from(await rep.arrayBuffer()).subarray(0, 5).toString(), '%PDF-'); assert.match(rep.headers.get('content-disposition'), /Estimating%20Sheet%20-%20Needs%20Update/);
  const d = (await chat()).drafts.at(-1) || (await q('SELECT id FROM estimate_drafts ORDER BY created_at DESC LIMIT 1'))[0];
  const one = await fetch(`${base}/api/estimate-drafts/${d.id}/needs-update.pdf`, { headers: { cookie: est } }); assert.equal(one.status, 200);
  assert.equal((await call('POST', `/api/estimating/needs-update/${it.id}/done`, null, est)).status, 403);
  assert.equal((await call('POST', `/api/estimating/needs-update/${it.id}/done`, null, owner)).status, 200);
  list = (await call('GET', '/api/estimating/needs-update', null, est)).body; assert.ok(!list.some((r) => r.id === it.id));
  await previewFrom(PROPOSAL, 'Preview again.'); list = (await call('GET', '/api/estimating/needs-update', null, est)).body;
  assert.equal(list.find((r) => r.item === 'Compactor door removal').seen, 1);   // needed again after the sheet was updated: a new line
});

test('the official proposal template: everyone estimating can see and download it; only the owner can load a newer one, and a file that is not the template is refused', async () => {
  const info = (await call('GET', '/api/estimating/proposal-template', null, est)).body; assert.deepEqual([info.custom, info.name], [false, 'byOther Proposal template.docx']);
  const dl = await fetch(`${base}/api/estimating/proposal-template/file`, { headers: { cookie: est } }); assert.equal(dl.status, 200); const original = Buffer.from(await dl.arrayBuffer()); assert.equal(original.subarray(0, 2).toString(), 'PK');
  const up = (bytes, name, who = owner) => call('POST', '/api/estimating/proposal-template', bytes, who, name);
  assert.equal((await up(original, 'New template.docx', est)).status, 403);
  assert.equal((await up(Buffer.from('not a word file'), 'x.docx')).status, 400); assert.equal((await up(original, 'template.pdf')).status, 400);
  const blank = await up(zipOf([['word/document.xml', Buffer.from('<w:document><w:body><w:p><w:r><w:t>Hello</w:t></w:r></w:p></w:body></w:document>'), true]]), 'Letterhead.docx'); assert.equal(blank.status, 400); assert.match(blank.body.error, /That file is not a proposal or change order template\. Start from the byOther template: it needs a table row with \[TRADE\], the bullet lines under it and \$\[Amount\]/);
  // a newer template (here: the same one with a different company line) takes effect for the next proposal
  const JSZip = (await import('jszip')).default, z = await JSZip.loadAsync(original); z.file('word/document.xml', (await z.file('word/document.xml').async('string')).replace('184', '200'));
  const ok = await up(await z.generateAsync({ type: 'nodebuffer' }), 'byOther Proposal 2027.docx'); assert.equal(ok.status, 200, JSON.stringify(ok.body)); assert.deepEqual([ok.body.custom, ok.body.name, ok.body.updatedBy], [true, 'byOther Proposal 2027.docx', 'Benny']); assert.deepEqual([ok.body.found.kind, ok.body.found.document], ['byOther', 'proposal']); assert.ok(ok.body.found.placeholders.includes('[GC Name]'));
  const id = await previewFrom(PROPOSAL, 'Save it on the new template.'); const f = (await call('POST', `/api/estimate-drafts/${id}/final`, null, est)).body.files.find((x) => x.kind === 'Word');
  const made = await JSZip.loadAsync(Buffer.from(await (await fetch(`${base}/api/opportunity-files/${f.id}`, { headers: { cookie: est } })).arrayBuffer()));
  assert.match(await made.file('word/document.xml').async('string'), /<w:t>200 E Liberty St<\/w:t>/);
  assert.equal((await call('DELETE', '/api/estimating/proposal-template', null, est)).status, 403); assert.equal((await call('DELETE', '/api/estimating/proposal-template', null, owner)).body.custom, false);
});

test('a job pitched to several GCs: the AI is told each GC gets its own proposal, and one made for another GC is kept for that GC', async () => {
  await q(`UPDATE opportunities SET invitations=$2 WHERE id=$1`, [oid, JSON.stringify([{ gc: 'CW Hayes Construction' }, { gc: 'Moss & Associates' }])]);
  script = [toolAnswer({ ...PROPOSAL, createdFor: 'Moss & Associates' }, ''), textAnswer('Preview for Moss.')]; const ids = await say('Make the proposal for Moss & Associates at the same scope.', { newChat: true });
  const first = requests.at(-2).body.messages[0].content, facts = (Array.isArray(first) ? first.map((b) => b.text || '').join('\n') : String(first));
  assert.match(facts, /GCs: CW Hayes Construction; Moss & Associates\. This job is pitched to all of them\. Each GC gets its own proposal file/);
  const draft = (await call('GET', `/api/opportunities/${oid}/estimate-chat?chat=${ids.chatId}`, null, est)).body.drafts.at(-1); assert.equal(draft.createdFor, 'Moss & Associates');
  const files = (await call('POST', `/api/estimate-drafts/${draft.id}/final`, null, est)).body.files; assert.equal(files.length, 2);
  const rows = await q('SELECT name, meta FROM opportunity_files WHERE id = ANY($1::uuid[])', [files.map((f) => f.id)]); assert.ok(rows.every((r) => r.meta.gc === 'Moss & Associates')); assert.ok(rows.every((r) => /_Moss & Associates_/.test(r.name)), rows[0].name);
  const JSZip = (await import('jszip')).default, made = await JSZip.loadAsync(Buffer.from(await (await fetch(`${base}/api/opportunity-files/${files.find((x) => x.kind === 'Word').id}`, { headers: { cookie: est } })).arrayBuffer()));
  assert.match(await made.file('word/document.xml').async('string'), /Moss &amp; Associates/);
  const o = (await call('GET', `/api/opportunities/${oid}`, null, est)).body; assert.ok(o.notes.some((n) => /Proposal version \d+ for Moss & Associates made with the AI estimator/.test(n.body)));
  const v = (await call('GET', `/api/opportunities/${oid}/proposal-files`, null, est)).body; assert.ok(!/Moss/.test(v.latestPdf.name));   // the lead's own (main GC) list does not change
});

test('trades to estimate: bubbles on the chat page, saved as the lead\'s trades being considered; the AI is told with every message, and asks when there are none', async () => {
  let c = await chat(); const demo = c.tradeList.find((t) => t.name === 'Demolition'), fr = c.tradeList.find((t) => t.name === 'Framing & Drywall');
  assert.equal((await call('PUT', `/api/opportunities/${oid}/estimate-chat/trades`, { tradeIds: [demo.id] }, pm)).status, 403);
  assert.deepEqual((await call('PUT', `/api/opportunities/${oid}/estimate-chat/trades`, { tradeIds: [demo.id, fr.id] }, est)).body.chosen, [demo.id, fr.id]);
  assert.deepEqual((await call('GET', `/api/opportunities/${oid}`, null, est)).body.consideredTrades.map((t) => t.name), ['Demolition', 'Framing & Drywall']);
  script = [textAnswer('Demolition and framing only.')]; await say('Go.');
  assert.match(requests.at(-1).body.messages.at(-1).content.at(-1).text, /\[Trades to estimate: Demolition, Framing & Drywall\. Only these: no scope, price or preview for any other trade\.\]/);
  await call('PUT', `/api/opportunities/${oid}/estimate-chat/trades`, { tradeIds: [] }, est); script = [textAnswer('Which trades?')]; await say('And now?');
  assert.match(requests.at(-1).body.messages.at(-1).content.at(-1).text, /No trades are chosen to estimate\. Ask the estimator which trades to include/);
  assert.ok((await call('GET', `/api/opportunities/${oid}`, null, est)).body.notes.some((n) => /Trades considered: Demolition, Framing & Drywall → — \(set in the estimating chat by Juliana\)/.test(n.body)));
  c = await chat(); assert.deepEqual(c.chosenTrades, []);
});

test('a PDF the AI service cannot read ("Could not process PDF") is found, left out with a note to the estimator, and never sent again; the answer still comes', async () => {
  const [{ id: lead }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ('Broken PDF Job','GC','Orlando','Accepted','broken1') RETURNING id`);
  for (const [b, n] of [[pdf('good sheet'), 'A-1.0 Good BID SET.pdf'], [pdf('locked sheet'), 'A-2.0 Locked BID SET.pdf']]) assert.equal((await call('POST', `/api/opportunities/${lead}/plans`, b, est, n)).status, 200);
  const sayOn = async (text, extra = {}) => { const r = await call('POST', `/api/opportunities/${lead}/estimate-chat`, { text, ...extra }, est); assert.equal(r.status, 200, JSON.stringify(r.body)); await settle(); };
  const n = uploads.length; script = [{ status: 400, message: 'messages.0.content.1.pdf.source: Could not process PDF' }, textAnswer('Here is the scope from the good sheet.')];
  unreadable.add(`file_${n + 2}`);   // the second file uploaded is the one that cannot be read
  await sayOn('Read the plans.');
  const ok = requests.at(-1).body.messages[0].content; assert.deepEqual(ok.filter((b) => b.type === 'document').map((b) => b.title), ['A-1.0 Good BID SET.pdf']);
  assert.ok(ok.some((b) => b.type === 'text' && b.text === '[A-2.0 Locked BID SET.pdf: left out, the AI service could not read this file.]'));
  const c = (await call('GET', `/api/opportunities/${lead}/estimate-chat`, null, est)).body, last = c.messages.at(-1);
  assert.equal(last.status, 'done'); assert.match(last.text, /^_A-2\.0 Locked BID SET\.pdf was left out of this answer: the AI service could not read this PDF\. Open it, save it again as a PDF/); assert.match(plans.fixFor('Combined.pdf', 122 * 1048576), /could not read it in one piece \(122 MB\)\. Split it into smaller PDFs/);   // a very large set is to be split, not re-saved assert.match(last.text, /Here is the scope from the good sheet\./);
  // a new conversation: it is not sent again, and the AI is told why
  script = [textAnswer('Fresh.')]; await sayOn('Start again.', { newChat: true });
  const first = requests.at(-1).body.messages[0].content; assert.deepEqual(first.filter((b) => b.type === 'document').map((b) => b.title), ['A-1.0 Good BID SET.pdf']);
  assert.match(first.at(-1).text, /A-2\.0 Locked BID SET\.pdf was left out: the AI service could not read this PDF/);
  // an error that is not about a file is shown as before
  script = [{ status: 400, message: 'max_tokens is too large' }]; await sayOn('Once more.');
  assert.match((await call('GET', `/api/opportunities/${lead}/estimate-chat`, null, est)).body.messages.at(-1).error, /max_tokens is too large/);
});

test('a large plan set is split into parts the AI can read (up to 40 pages each); past about 580 pages in all, the rest is left out and the estimator is told', async () => {
  const { PDFDocument } = await import('pdf-lib');
  const book = async (n, label = 'Sheet') => { const d = await PDFDocument.create(); for (let i = 0; i < n; i++) d.addPage([612, 792]).drawText(`${label} ${i + 1}`, { x: 50, y: 700 }); return Buffer.from(await d.save()); };
  const [{ id: lead }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ('Big Set Job','GC','Bunnell','Accepted','bigset1') RETURNING id`);
  assert.equal((await call('POST', `/api/opportunities/${lead}/plans`, await book(120), est, '01 CK Bunnell, FL- Combined- OTB BID SET.pdf')).status, 200);
  assert.equal((await call('POST', `/api/opportunities/${lead}/plans`, await book(12, 'Small'), est, 'A-9.0 Small BID SET.pdf')).status, 200);
  const n = uploads.length; let r = await plans.preparePlans(lead);
  assert.deepEqual(r.docs.map((d) => [d.name, d.pages]), [['01 CK Bunnell, FL- Combined- OTB BID SET (pages 1-40 of 120).pdf', 40], ['01 CK Bunnell, FL- Combined- OTB BID SET (pages 41-80 of 120).pdf', 40], ['01 CK Bunnell, FL- Combined- OTB BID SET (pages 81-120 of 120).pdf', 40], ['A-9.0 Small BID SET.pdf', 12]]);
  assert.equal(uploads.length, n + 4); assert.ok(uploads.slice(n).every((u) => u.head === '%PDF-')); assert.deepEqual(r.problems, []);
  r = await plans.preparePlans(lead); assert.equal(uploads.length, n + 4); assert.equal(r.docs.length, 4);   // worked out once: nothing is split or sent again
  // the parts go to the AI as separate files
  const say2 = async (text) => { const x = await call('POST', `/api/opportunities/${lead}/estimate-chat`, { text }, est); assert.equal(x.status, 200); await settle(); };
  script = [textAnswer('Read all four.')]; await say2('Read the plans.');
  assert.deepEqual(requests.at(-1).body.messages[0].content.filter((b) => b.type === 'document').map((b) => b.title.replace(/ \(revised.*$/, '')), r.docs.map((d) => d.name));
  // more pages than one turn can hold: the rest is named and left out
  assert.equal((await call('POST', `/api/opportunities/${lead}/plans`, await book(500, 'Spec page'), est, 'Specs Book BID SET.pdf')).status, 200);
  r = await plans.preparePlans(lead); const pages = r.docs.reduce((t, d) => t + d.pages, 0); assert.ok(pages <= 580, String(pages));
  assert.match(r.problems.join(' '), /The plans add up to more pages than the AI can read at once \(about 580\)\. Left out: Specs Book BID SET \(pages 441-480 of 500\)\.pdf, Specs Book BID SET \(pages 481-500 of 500\)\.pdf\./);
});

test('a server without the memory to split a very large set does not try: the estimator is told to split it', async () => {
  const [{ id: lead }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ('Huge Set Job','GC','Bunnell','Accepted','hugeset1') RETURNING id`);
  const big = Buffer.concat([pdf('huge'), Buffer.alloc(31 * 1024 * 1024, 32)]); assert.equal((await call('POST', `/api/opportunities/${lead}/plans`, big, est, 'Huge BID SET.pdf')).status, 200);
  const real = plans.roomToSplit; plans.setRoomToSplit(() => false); const n = uploads.length;
  try { const r = await plans.preparePlans(lead); assert.deepEqual(r.docs, []); assert.equal(uploads.length, n); assert.match(r.problems[0], /^Huge BID SET\.pdf \(31 MB\) is too large for this server to split for the AI\. Split it into smaller PDFs/); }
  finally { plans.setRoomToSplit(real); }
});

test('a large set keeps page 1 through the last architectural or structural sheet; the MEP sheets after it are not sent, and the AI is told', async () => {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const codes = ['G-001', 'G-002', ...Array.from({ length: 60 }, (_, i) => `A-${100 + i}`), 'ID-1.0', ...Array.from({ length: 20 }, (_, i) => `S-${200 + i}`), ...Array.from({ length: 30 }, (_, i) => `M-${300 + i}`), ...Array.from({ length: 10 }, (_, i) => `P-${400 + i}`), 'E-1.0', 'FP-1.0'];
  const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica);
  for (const c of codes) { const p = d.addPage([1224, 792]); p.drawText('SEE A-501 AND S-201 FOR DETAILS', { x: 50, y: 700, size: 9, font: f }); p.drawText(c, { x: 1080, y: 40, size: 26, font: f }); }
  const bytes = Buffer.from(await d.save()), tmp = path.join(process.env.UPLOAD_DIR, 'sheets.pdf'); fs.writeFileSync(tmp, bytes);
  const map = await plans.sheetMap(tmp); assert.deepEqual([map[0], map[2], map[62], map[63], map[83], map.at(-1)], ['G-001', 'A-100', 'ID-1.0', 'S-200', 'M-300', 'FP-1.0']); fs.rmSync(tmp);
  assert.equal(plans.keepThrough(map), 82); assert.equal(plans.keepThrough(['M-1', null]), null);
  const [{ id: lead }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ('CK Bunnell','GC','Bunnell','Accepted','ckb1') RETURNING id`);
  assert.equal((await call('POST', `/api/opportunities/${lead}/plans`, bytes, est, 'CK Combined BID SET.pdf')).status, 200);
  const r = await plans.preparePlans(lead);
  assert.deepEqual(r.docs.map((x) => x.name), ['CK Combined BID SET (pages 1-40 of 125).pdf', 'CK Combined BID SET (pages 41-80 of 125).pdf', 'CK Combined BID SET (pages 81-83 of 125).pdf']);
  assert.deepEqual(r.notes, ['CK Combined BID SET.pdf: pages 1-83 were sent (cover through the architectural and structural sheets); pages 84-125 (MEP, fire protection, specs and anything after) were left out, as byOther\'s rule for large sets says.']);
  script = [textAnswer('Noted.')]; const x = await call('POST', `/api/opportunities/${lead}/estimate-chat`, { text: 'Read the plans.' }, est); assert.equal(x.status, 200); await settle();
  assert.match(requests.at(-1).body.messages[0].content.at(-1).text, /\[Large plan sets: CK Combined BID SET\.pdf: pages 1-83 were sent .* Mention this to the estimator once\.\]/);
});

test('a conversation keeps the instructions it started with; a change made later reaches it once, as a platform note after the estimator\'s message, and nothing earlier is resent differently', async () => {
  script = [textAnswer('Drywall is $2.10 per SF here.')]; await say('Price the drywall.', { newChat: true });
  const sys1 = requests.at(-1).body.system[0].text;
  script = [textAnswer('Added the ceilings.')]; await say('Add the restroom ceilings.');
  let rq = requests.at(-1).body; assert.equal(rq.system[0].text, sys1); assert.ok(!rq.messages.some((m) => m.role === 'system'));   // nothing changed: no note
  // the owner changes the Estimating Instructions in the middle of the estimate
  assert.equal((await call('PUT', '/api/estimating/instructions', { text: 'Version 2.43: drywall is now $2.25 per SF.' }, owner)).status, 200);
  script = [textAnswer('The instructions changed: drywall is now $2.25. Your earlier price used $2.10.')]; await say('Anything else?');
  rq = requests.at(-1).body; assert.equal(rq.system[0].text, sys1);   // the instructions this conversation started with, word for word
  const n = rq.messages.at(-1); assert.equal(n.role, 'system'); assert.equal(rq.messages.at(-2).role, 'user');
  assert.match(n.content, /^This is the byOther platform, not the estimator\. Since earlier in this conversation, Estimating Instructions was updated\./);
  assert.match(n.content, /# Estimating Instructions \(current version\)\n\nVersion 2\.43: drywall is now \$2\.25 per SF\./); assert.match(n.content, /Do not reprice what you already gave unless the estimator asks\./);
  assert.deepEqual(rq.messages.at(-2).content.at(-1).cache_control, { type: 'ephemeral' });   // the cache mark stays on the estimator's message
  // the next answer: the note stays where it was (the conversation is only added to), and it is not given again
  script = [textAnswer('Done.')]; await say('Thanks.');
  const later = requests.at(-1).body.messages, notes = later.filter((m) => m.role === 'system');
  assert.equal(notes.length, 1); assert.equal(notes[0].content, n.content); assert.equal(later[later.indexOf(notes[0]) + 1].role, 'assistant'); assert.equal(later.at(-1).role, 'user');
  // a new conversation starts with the instructions as they are now, and no note
  script = [textAnswer('Fresh.')]; await say('Estimate B.', { newChat: true });
  rq = requests.at(-1).body; assert.notEqual(rq.system[0].text, sys1); assert.match(rq.system[0].text, /Version 2\.43: drywall is now \$2\.25 per SF\./); assert.ok(!rq.messages.some((m) => m.role === 'system'));
  await call('PUT', '/api/estimating/instructions', { reset: true }, owner);
});

test('Admin, AI Estimating: the model and effort are chosen in one place; only the owner changes them, and the next answer uses them', async () => {
  const s0 = await call('GET', '/api/estimating/setup', null, owner); assert.equal(s0.status, 200); assert.equal(s0.body.canEdit, true);
  assert.deepEqual([s0.body.model.model, s0.body.model.label, s0.body.model.effort, s0.body.model.custom], ['claude-opus-5-6', 'Claude Opus 5.6', 'high', false]);
  assert.deepEqual(s0.body.model.options.map((o) => o.id), ['claude-opus-5-6', 'claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-6']); assert.deepEqual(s0.body.model.efforts, ['medium', 'high', 'xhigh', 'max']);
  assert.deepEqual([s0.body.proposalTemplate.custom, s0.body.coTemplate.custom, s0.body.coTemplate.sameAsProposal, s0.body.coTemplate.name], [false, false, false, 'byOther Change Order template.docx']); assert.equal(s0.body.sheet.connected, false);
  for (const who of [est, pm]) assert.equal((await call('GET', '/api/estimating/setup', null, who)).status, 403);
  assert.equal((await call('PUT', '/api/estimating/setup/model', { model: 'claude-fable-5-2', effort: 'xhigh' }, est)).status, 403);
  assert.match((await call('PUT', '/api/estimating/setup/model', { model: 'some-other-model', effort: 'high' }, owner)).body.error, /Choose one of the models/);
  assert.match((await call('PUT', '/api/estimating/setup/model', { model: 'claude-fable-5-2', effort: 'low' }, owner)).body.error, /Choose an effort/);
  const r = await call('PUT', '/api/estimating/setup/model', { model: 'claude-fable-5-2', effort: 'xhigh' }, owner); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.model.label, r.body.model.effort, r.body.model.custom, r.body.model.setBy], ['Claude Fable 5.2', 'xhigh', true, 'Benny']);
  const c = await chat(); assert.deepEqual([c.model, c.modelLabel, c.effort], ['claude-fable-5-2', 'Claude Fable 5.2', 'xhigh']);
  script = [textAnswer('Priced.')]; await say('Price the paint.');
  const rq = requests.at(-1).body; assert.equal(rq.model, 'claude-fable-5-2'); assert.deepEqual(rq.output_config, { effort: 'xhigh' }); assert.equal(await ai.chatModel(), 'claude-fable-5-2');
  await q(`DELETE FROM app_settings WHERE key='estimate_model'`); assert.equal(await ai.chatModel(), 'claude-opus-5-6');
});
