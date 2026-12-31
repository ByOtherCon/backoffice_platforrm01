import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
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
const pz = await import('../server/planZoom.js');
const sr = await import('../server/sheetRender.js');
const addr = await import('../server/address.js');
const { todayEastern, shift } = await import('../src/lib/estimating.ts');
const today = todayEastern();

// ---- a stand-in for the AI service: it keeps every request, takes file uploads, and answers a conversation with whatever `script` holds next
let uploads = [], requests = [], script = [], fileSeq = 0; const unreadable = new Set(), counted = [];
const sse = (events) => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
const startMsg = (usage = { input_tokens: 120, cache_creation_input_tokens: 9000, cache_read_input_tokens: 0, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 9000 }, output_tokens: 1 }) => ({ type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], usage } });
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
// the AI calls zoom_sheet (one or more calls in one answer)
const zoomAnswer = (...inputs) => zoomAnswerAt(undefined, ...inputs);
const zoomAnswerAt = (usage, ...inputs) => sse([startMsg(usage), ...inputs.flatMap((input, i) => [{ type: 'content_block_start', index: i, content_block: { type: 'tool_use', id: 'toolu_z' + (++fileSeq), name: 'zoom_sheet', input: {} } }, { type: 'content_block_delta', index: i, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }, { type: 'content_block_stop', index: i }]), ...endMsg('tool_use')]);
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
  assert.equal(r.status, 200, JSON.stringify(r.body)); oid = r.body.id; await tick(oid);
});
// Send is refused on a lead with no trade ticked, so a test lead gets one unless the test ticks its own
const tick = async (lead, name = 'Demolition') => q('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) SELECT $1, id FROM trades WHERE name=$2 ON CONFLICT DO NOTHING', [lead, name]);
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
  assert.match(rq.system[0].text, /byOther Construction — Estimating Skill/); assert.match(rq.system[0].text, /How byOther proposals are written/); assert.deepEqual(rq.system[0].cache_control, { type: 'ephemeral', ttl: '1h' });
  assert.deepEqual(first.filter((b) => b.type === 'document').map((b) => [b.source.type, b.source.file_id, b.title]), [['file', 'file_1', 'G-0.0 Cover BID SET.pdf'], ['file', 'file_2', 'A-1.0 Floor Plan.pdf'], ['file', 'file_3', 'A-2.0 RCP.pdf']]);
  assert.deepEqual(first[2].cache_control, { type: 'ephemeral', ttl: '1h' });   // the plans are cached for the turns that follow
  const txt = first.at(-1).text; assert.match(txt, /Project: Wingstop - St Cloud/); assert.match(txt, /GC: CW Hayes Construction/); assert.match(txt, /Read these plans and list the demolition scope\./);
  assert.deepEqual(rq.tools.map((t) => t.name), ['preview_proposal', 'zoom_sheet']); assert.equal(rq.tool_choice, undefined);
  c = await chat(); assert.equal(c.chatId, ids.chatId); assert.deepEqual(c.messages.map((m) => [m.role, m.status, m.text]), [['user', 'done', 'Read these plans and list the demolition scope.'], ['assistant', 'done', 'Here is the demolition scope.']]);
  assert.equal(c.messages[0].who, 'Juliana'); assert.equal(c.working, false);
  // what was saved to memory is kept one hour and priced at twice the input price; this is the first message of its conversation
  const [use] = await q(`SELECT kind, model, input_tokens, output_tokens, cache_write_tokens, cache_write_1h_tokens, follow_up FROM ai_usage WHERE kind='estimate'`); assert.deepEqual([use.model, use.input_tokens, use.output_tokens, use.cache_write_tokens, use.cache_write_1h_tokens, use.follow_up], ['claude-opus-5-6', 9120, 50, 9000, 9000, false]);
  // the answer's cost (120 plain input at $4, 9,000 cache write at $5, 50 out at $20 per million) is kept; only the owner is shown it
  assert.equal(Number((await q(`SELECT cost_usd FROM estimate_messages WHERE id=$1`, [c.messages[1].id]))[0].cost_usd), 0.07348); assert.equal(c.messages[1].cost, undefined); assert.equal(c.chatCost, undefined);
  const oc = (await call('GET', `/api/opportunities/${oid}/estimate-chat`, null, owner)).body; assert.equal(oc.messages[1].cost, 0.07348); assert.equal(oc.messages[0].cost, null); assert.equal(oc.chatCost, 0.07);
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
  const [later] = await q(`SELECT follow_up, cache_write_1h_tokens FROM ai_usage WHERE kind='estimate' ORDER BY created_at DESC LIMIT 1`); assert.deepEqual([later.follow_up, later.cache_write_1h_tokens], [true, 9000]);   // a later message of its conversation, marked so AI Usage can count cold starts
  // no trade ticked: the message is refused in plain words before the AI is called or a plan is sent; the conversation can still be read
  await call('PUT', `/api/opportunities/${oid}/estimate-chat/trades`, { tradeIds: [] }, est); const sentBefore = requests.length, upBefore = uploads.length, usedBefore = (await q('SELECT count(*)::int AS n FROM ai_usage'))[0].n;
  c = await chat(); assert.deepEqual(c.chosenTrades, []); const kept = c.messages.length, chatsBefore = c.chats.length; assert.ok(kept >= 2);
  for (const bodyOf of [{ text: 'And now?' }, { text: 'And now?', chatId: c.chatId }, { text: 'And now?', newChat: true }]) { const no = await call('POST', `/api/opportunities/${oid}/estimate-chat`, bodyOf, est); assert.deepEqual([no.status, no.body.error], [400, 'Tick at least one trade first.']); }
  assert.deepEqual([requests.length, uploads.length, (await q('SELECT count(*)::int AS n FROM ai_usage'))[0].n], [sentBefore, upBefore, usedBefore]);
  c = await chat(); assert.equal(c.messages.length, kept); assert.equal(c.working, false); assert.equal(c.chats.length, chatsBefore);   // nothing was added, and no empty conversation was started
  assert.ok((await call('GET', `/api/opportunities/${oid}`, null, est)).body.notes.some((n) => /Trades considered: Demolition, Framing & Drywall → — \(set in the estimating chat by Juliana\)/.test(n.body)));
  c = await chat(); assert.deepEqual(c.chosenTrades, []);
  await tick(oid);   // the tests that follow send messages on this lead
});

test('a PDF the AI service cannot read ("Could not process PDF") is found, left out with a note to the estimator, and never sent again; the answer still comes', async () => {
  const [{ id: lead }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ('Broken PDF Job','GC','Orlando','Accepted','broken1') RETURNING id`); await tick(lead);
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
  const [{ id: lead }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ('Big Set Job','GC','Bunnell','Accepted','bigset1') RETURNING id`); await tick(lead);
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
  const [{ id: lead }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ('Huge Set Job','GC','Bunnell','Accepted','hugeset1') RETURNING id`); await tick(lead);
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
  const [{ id: lead }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ('CK Bunnell','GC','Bunnell','Accepted','ckb1') RETURNING id`); await tick(lead);
  assert.equal((await call('POST', `/api/opportunities/${lead}/plans`, bytes, est, 'CK Combined BID SET.pdf')).status, 200);
  const r = await plans.preparePlans(lead);
  assert.deepEqual(r.docs.map((x) => x.name), ['CK Combined BID SET (pages 1-40 of 125).pdf', 'CK Combined BID SET (pages 41-80 of 125).pdf', 'CK Combined BID SET (pages 81-83 of 125).pdf']);
  assert.deepEqual(r.notes, ['CK Combined BID SET.pdf: pages 1-83 were sent (cover through the architectural and structural sheets); pages 84-125 (MEP, fire protection, specs and anything after) were left out, as byOther\'s rule for large sets says. If the estimate needs one of those sheets, look at it with zoom_sheet: give any file of this set, page 1 and the sheet number.']);
  // the sheets after the last one kept are remembered by number (on the first part), so one of them can be zoomed; nothing inside the pages kept is taken out
  assert.deepEqual([r.docs[0].out.length, r.docs[0].out[0], r.docs[0].out.at(-1), r.docs[1].out, r.docs[0].map, r.docs[0].total], [42, { page: 84, sheet: 'M-300' }, { page: 125, sheet: 'FP-1.0' }, undefined, undefined, 125]); assert.deepEqual(r.ghosts, []);
  for (const [docs, old] of [[r.docs, false], [r.docs.map(({ total, srcSha, out, note, ...x }) => x), true]]) {   // and as parts were kept before this (no list of the sheets after the last one kept): the sheet is looked for in the file
    const z = pz.zoomSession(lead, docs);
    try {
      let t = await z.sheet({ file: 'CK Combined BID SET (pages 41-80 of 125).pdf', page: 12 }); assert.match(t.text, /^Sheet A-149, page 12 of CK Combined BID SET \(pages 41-80 of 125\)\.pdf \(page 52 of the whole set\), /);
      t = await z.sheet({ file: 'CK Combined BID SET (pages 81-83 of 125).pdf', page: 1, sheet: 'E-1.0' });
      assert.match(t.text, old ? /^Sheet E-1\.0, page 124 of the whole set CK Combined BID SET\.pdf, which is not among the pages you were given, .*The page you gave \(page 1\) is sheet S-217; sheet E-1\.0 was found on page 124 of the whole set/
        : /^Sheet E-1\.0, page 124 of the whole set CK Combined BID SET\.pdf, which is not among the pages you were given, .*Sheet E-1\.0 is one of the sheets left out of what you were given: it is shown here from the plan file\./);
    } finally { await z.close(); }
  }
  script = [textAnswer('Noted.')]; const x = await call('POST', `/api/opportunities/${lead}/estimate-chat`, { text: 'Read the plans.' }, est); assert.equal(x.status, 200); await settle();
  assert.match(requests.at(-1).body.messages[0].content.at(-1).text, /\[About the plan files: CK Combined BID SET\.pdf: pages 1-83 were sent .* Mention this to the estimator once\.\]/);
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
  assert.deepEqual(rq.messages.at(-2).content.at(-1).cache_control, { type: 'ephemeral', ttl: '1h' });   // the cache mark stays on the estimator's message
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

// ---------------------------------------------------------------- sheet zoom
// made-up sheets, 36 x 24 inches: a border, a few dimension notes in small text, and the sheet number in the title block
const sheetSet = async (codes, { size = [2592, 1728], onlyCorner = [], each = false, title = null, note = 'GWB PARTITION TYPE P' } = {}) => {   // each: every page differs on its left side too; title(code): the sheet title printed on the page
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib'); const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica);
  for (const c of codes) { const [w, h] = size, p = d.addPage(size), corner = onlyCorner.includes(c);
    if (!corner) { p.drawRectangle({ x: 36, y: 36, width: w - 72, height: h - 72, borderColor: rgb(0, 0, 0), borderWidth: 2 }); for (let i = 0; i < 24; i++) p.drawText(`${10 + i}'-${i % 12}" ${note}${i % 5}`, { x: 80 + (i % 6) * (w / 6.5), y: h - 120 - Math.floor(i / 6) * (h / 4.6), size: 6.75, font: f }); }
    else p.drawText('GENERAL NOTES: SEE SPECIFICATIONS', { x: 60, y: h - 90, size: 9, font: f });
    if (each) p.drawText(`KEY PLAN ${c}`, { x: 80, y: 70, size: 11, font: f });
    if (title?.(c)) p.drawText(title(c), { x: w - 640, y: 112, size: 12, font: f });
    p.drawText(c, corner ? { x: 60, y: h - 60, size: 26, font: f } : { x: w - 260, y: 60, size: 30, font: f }); }
  return Buffer.from(await d.save()); };
const lastUser = () => requests.at(-1).body.messages.at(-1);

test('sheet zoom, how a sheet is cut: a whole sheet at 150 dots per inch in up to 6 close-ups, a part of it at up to 300, a very large sheet a little smaller', () => {
  const plan = (w, h, o) => { const p = sr.tilePlan(w, h, o); return p && [Math.round(p.ppi), p.cols, p.rows, p.tiles.length]; };
  assert.deepEqual(plan(36, 24), [150, 3, 2, 6]); assert.deepEqual(plan(24, 36), [150, 2, 3, 6]); assert.deepEqual(plan(11, 8.5), [150, 1, 1, 1]); assert.deepEqual(plan(17, 11), [150, 2, 1, 2]);
  const big = sr.tilePlan(42, 30); assert.equal(big.tiles.length, 6); assert.ok(big.ppi < 150 && big.ppi > 110, String(big.ppi));
  assert.deepEqual(plan(18, 12, { area: true }), [300, 3, 2, 6]); assert.deepEqual(plan(6, 4, { area: true }), [300, 1, 1, 1]);
  assert.equal(sr.tilePlan(36, 24, { maxTiles: 1 }), null); assert.equal(sr.tilePlan(200, 100), null);   // too few close-ups left, or too large, to be worth drawing
  // no close-up is over 1900 pixels a side, neighbours overlap, and together they cover the sheet edge to edge
  for (const p of [sr.tilePlan(36, 24), big, sr.tilePlan(18, 12, { area: true })]) { assert.ok(p.tiles.every((t) => t.w <= 1900 && t.h <= 1900 && t.x >= 0 && t.y >= 0 && t.x + t.w <= p.w && t.y + t.h <= p.h));
    const row = p.tiles.filter((t) => t.row === 0); assert.equal(row[0].x, 0); assert.equal(row.at(-1).x + row.at(-1).w, p.w); for (let i = 1; i < row.length; i++) assert.ok(row[i].x < row[i - 1].x + row[i - 1].w && row[i].x > row[i - 1].x); }
  // a part of the sheet is given in percent from the top-left; swapped ends are put right, a sliver is widened, the whole sheet is no part
  assert.deepEqual(sr.areaOf({ left: 50, top: 50 }), { left: 0.5, top: 0.5, right: 1, bottom: 1 }); assert.deepEqual(sr.areaOf({ left: 80, right: 20, top: 0, bottom: 100 }), { left: 0.2, top: 0, right: 0.8, bottom: 1 });
  assert.equal(sr.areaOf({ left: 0, top: 0, right: 100, bottom: 100 }), null); assert.equal(sr.areaOf(null), null); const sl = sr.areaOf({ left: 40, right: 41, top: 0, bottom: 100 }); assert.ok(Math.abs(sl.right - sl.left - 0.05) < 1e-9);
  assert.ok(sr.sameSheet('A2.1', 'a-2.1')); assert.ok(sr.sameSheet('A-2-1', 'A 2.1')); assert.ok(!sr.sameSheet('A-2.1', 'A-2.2')); assert.ok(!sr.sameSheet('', null));
  assert.ok(!sr.sameSheet('A-2.1', 'A-21')); assert.ok(!sr.sameSheet('A-1.10', 'A-11.0')); assert.ok(!sr.sameSheet('A-2.1', 'A-2.10'));   // the point inside the number counts
  // the plan file the AI names: its exact name, a revised set by its mark, the only close match, or the only file
  const docs = [{ name: 'Plans BID SET.pdf' }, { name: 'Plans BID SET.pdf', revision: true }, { name: 'Addendum 1 BID SET.pdf' }];
  assert.equal(pz.pickDoc(docs, 'plans bid set.pdf'), docs[0]); assert.equal(pz.pickDoc(docs, 'Plans BID SET.pdf (revised plans, added 12/24/2026)'), docs[1]); assert.equal(pz.pickDoc(docs, '"Addendum 1 BID SET"'), docs[2]);
  assert.equal(pz.pickDoc(docs, 'Specs.pdf'), null); assert.equal(pz.pickDoc([docs[2]], 'whatever.pdf'), docs[2]);
  const named = [{ name: 'Revised Plans BID SET.pdf' }, { name: 'Revised Plans BID SET.pdf', revision: true }]; assert.equal(pz.pickDoc(named, 'Revised Plans BID SET.pdf'), named[0]);   // "revised" in a file's own name is not the mark of a revised set
  // how many pixels a picture is, from its first bytes
  assert.deepEqual(sr.pictureSize(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.from([0, 0, 0x0f, 0xa0, 0, 0, 0x0b, 0xb8])])), { w: 4000, h: 3000 }); assert.equal(sr.pictureSize(Buffer.from('not a picture, only some words here')), null);
});

test('sheet zoom: the AI asks for a sheet and gets sharp close-ups after the result of its call; the same picture is sent to the AI service once; the answer shows which sheets were zoomed', async () => {
  const [{ id: lead }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ('Zoom Job','GC','Bunnell','Accepted','zoom1') RETURNING id`); await tick(lead);
  assert.equal((await call('POST', `/api/opportunities/${lead}/plans`, await sheetSet(['A-1.0', 'A-2.0', 'A-3.0'], { onlyCorner: ['A-3.0'] }), est, 'Zoom Set BID SET.pdf')).status, 200);
  const say2 = async (text, extra = {}) => { const x = await call('POST', `/api/opportunities/${lead}/estimate-chat`, { text, ...extra }, est); assert.equal(x.status, 200, JSON.stringify(x.body)); await settle(); return x.body; };
  const view = async () => (await call('GET', `/api/opportunities/${lead}/estimate-chat`, null, est)).body;
  let n = uploads.length; script = [zoomAnswer({ file: 'Zoom Set BID SET.pdf', page: 1, sheet: 'A-1.0' }), textAnswer('The partitions on A-1.0 are type P0 to P4.')]; await say2('Count the partitions on the floor plan.');
  // the plan PDF, then six pictures of sheet A-1.0
  assert.deepEqual(uploads.slice(n).map((u) => [u.name, u.head === '%PDF-' ? 'pdf' : u.head.slice(1, 4)]), [['Zoom Set BID SET.pdf', 'pdf'], ...[1, 2, 3, 4, 5, 6].map((k) => [`Sheet A-1.0 close-up ${k}.png`, 'PNG'])]);
  const first = requests.at(-2).body; assert.deepEqual(first.tools.map((t) => t.name), ['preview_proposal', 'zoom_sheet']); assert.match(first.tools[1].description, /6 pictures at about 150 dots per inch/);
  let u = lastUser(); assert.equal(u.role, 'user'); assert.deepEqual(u.content.map((b) => b.type), ['tool_result', ...Array(6).fill(['text', 'image']).flat()]);
  assert.equal(u.content[0].is_error, undefined);
  assert.match(u.content[0].content, /^Sheet A-1\.0, page 1 of Zoom Set BID SET\.pdf, 36 x 24 inches: the whole sheet as 6 close-ups at about 150 dots per inch, in reading order \(left to right, top to bottom\); neighbours overlap a little\. They follow these results\. For a part you still cannot read, call again with "area"\. Close-ups left: 30 in this answer\.$/);
  assert.match(u.content[1].text, /^Sheet A-1\.0, close-up 1 of 6: top left \(0% to 3\d(\.\d)?% across, 0% to 5\d(\.\d)?% down the sheet\)$/); assert.match(u.content[11].text, /^Sheet A-1\.0, close-up 6 of 6: bottom right \(6\d(\.\d)?% to 100% across, 4\d(\.\d)?% to 100% down the sheet\)$/);
  const ids = u.content.filter((b) => b.type === 'image').map((b) => b.source.file_id); assert.equal(new Set(ids).size, 6); assert.ok(u.content.filter((b) => b.type === 'image').every((b) => b.source.type === 'file'));
  assert.deepEqual(u.content.at(-1).cache_control, { type: 'ephemeral', ttl: '1h' });   // what follows in the conversation reads the close-ups from the cache
  let c = await view(); assert.deepEqual(c.messages.at(-1).files, [{ zoom: true, name: 'Sheet A-1.0', tiles: 6 }]); assert.equal(c.messages.at(-1).text, 'The partitions on A-1.0 are type P0 to P4.');
  assert.deepEqual(fs.readdirSync(path.join(process.env.UPLOAD_DIR, '.plans-tmp')).filter((x) => x.startsWith('zoom-')), []);   // nothing is left on the server
  // the next message still carries the close-ups (they stay in the conversation)
  // two calls in one answer: a page that turns out to be another sheet (the sheet named is found), and one part of a sheet at twice the detail
  n = uploads.length; script = [zoomAnswer({ file: 'Zoom Set BID SET.pdf', page: 1, sheet: 'A3.0' }, { file: 'zoom set bid set.pdf', page: 2, area: { left: 50, top: 50, right: 100, bottom: 100 } }), textAnswer('Done.')]; await say2('Now the notes sheet and the lower right of A-2.0.');
  u = lastUser(); assert.deepEqual(u.content.slice(0, 2).map((b) => b.type), ['tool_result', 'tool_result']); assert.ok(requests.at(-1).body.messages.some((m) => Array.isArray(m.content) && m.content.some((b) => b.type === 'image' && b.source.file_id === ids[0])));
  // sheet A-3.0 has only its notes in the top-left corner: the blank close-ups are not sent
  assert.match(u.content[0].content, /^Sheet A-3\.0, page 3 of Zoom Set BID SET\.pdf, 36 x 24 inches: the whole sheet as 1 close-up at about 150 dots per inch, in reading order[^.]*\. It follows these results\. 5 close-ups were blank paper and are not sent\. The page you gave \(page 1\) is sheet A-1\.0; sheet A-3\.0 was found on page 3 of Zoom Set BID SET\.pdf and that is what is shown\./);
  assert.match(u.content[1].content, /^Sheet A-2\.0, page 2 of Zoom Set BID SET\.pdf, 36 x 24 inches: the part from 50% to 100% across and 50% to 100% down as 6 close-ups at about 300 dots per inch/);
  assert.deepEqual(u.content.slice(2).map((b) => b.type), Array(7).fill(['text', 'image']).flat()); assert.match(u.content[2].text, /^Sheet A-3\.0, close-up 1 of 6: top left/); assert.match(u.content[4].text, /^Sheet A-2\.0, close-up 1 of 6: top left \(50% to 6\d/);
  assert.ok(uploads.length > n + 1 && uploads.length <= n + 7, String(uploads.length - n));   // two close-ups that look the same (a bare border line) are one picture
  c = await view(); assert.deepEqual(c.messages.at(-1).files, [{ zoom: true, name: 'Sheet A-3.0', tiles: 1 }, { zoom: true, name: 'Sheet A-2.0 (part)', tiles: 6 }]);
  assert.equal(await pz.zoomUsed(c.chatId), 13);
  // the same sheet asked for again: drawn again, but the pictures are already at the AI service and are not sent a second time
  n = uploads.length; script = [zoomAnswer({ file: 'Zoom Set BID SET.pdf', page: 1 }), textAnswer('Same.')]; await say2('Look at A-1.0 again.');
  assert.equal(uploads.length, n); assert.deepEqual(lastUser().content.filter((b) => b.type === 'image').map((b) => b.source.file_id), ids);
  // a mistake in the call is said back to the AI as the result, and the answer goes on
  assert.equal((await call('POST', `/api/opportunities/${lead}/plans`, await sheetSet(['A-9.0'], { size: [792, 612] }), est, 'Detail BID SET.pdf')).status, 200);
  script = [zoomAnswer({ file: 'Specs.pdf', page: 1 }, { file: 'Zoom Set BID SET.pdf', page: 9 }, { file: 'Detail BID SET.pdf', page: 1 }), textAnswer('Sorted.')]; await say2('Zoom the specs.');
  u = lastUser(); assert.deepEqual(u.content.slice(0, 3).map((b) => !!b.is_error), [true, true, false]);
  assert.equal(u.content[0].content, 'No plan file here is called "Specs.pdf". The plan files are: "Zoom Set BID SET.pdf"; "Detail BID SET.pdf".'); assert.equal(u.content[1].content, 'Zoom Set BID SET.pdf has 3 pages. Give a page from 1 to 3.');
  assert.match(u.content[2].content, /^Sheet A-9\.0, page 1 of Detail BID SET\.pdf, 11 x 8\.5 inches: the whole sheet as 1 close-up at about 150 dots per inch\. It follows these results\./); assert.equal(u.content.filter((b) => b.type === 'image').length, 1);
});

test('sheet zoom has limits, so a conversation does not fill up: per answer and per conversation; a file too large for the server, or a sheet too heavy to draw, is said plainly', async () => {
  const [{ id: lead }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ('Zoom Limits Job','GC','Bunnell','Accepted','zoom2') RETURNING id`); await tick(lead);
  assert.equal((await call('POST', `/api/opportunities/${lead}/plans`, await sheetSet(['A-1.0', 'A-2.0']), est, 'Limits BID SET.pdf')).status, 200);
  const docs = (await plans.preparePlans(lead)).docs; assert.equal(docs[0].src.startsWith('file:'), true);
  const msg = async (p) => { try { await p; return null; } catch (e) { return e.message; } };
  const keep = { ...pz.ZOOM };
  try {
    // per answer: 8 close-ups allowed here; the first sheet takes 6, the second is drawn smaller in the 2 that are left, the third is refused
    pz.ZOOM.perAnswer = 8; let z = pz.zoomSession(lead, docs, { used: 0 });
    let r = await z.sheet({ file: 'Limits BID SET.pdf', page: 1 }); assert.equal(r.entry.tiles, 6); assert.match(r.text, /Close-ups left: 2 in this answer\.$/);
    r = await z.sheet({ file: 'Limits BID SET.pdf', page: 2 }); assert.equal(r.entry.tiles, 2); assert.match(r.text, /as 2 close-ups at about 7\d dots per inch.*Only 2 close-ups were left, so this is less sharp than usual: use "area" for any part you cannot read\. Close-ups left: 0 in this answer\.$/);
    assert.equal(await msg(z.sheet({ file: 'Limits BID SET.pdf', page: 1 })), 'This answer has reached its limit of 8 close-ups. Finish the answer from what you have and say which sheets are still to be looked at closely; the estimator can ask you to go on.');
    assert.equal(z.count, 8); await z.close();
    // per conversation: counted across its answers
    pz.ZOOM.perAnswer = keep.perAnswer; z = pz.zoomSession(lead, docs, { used: keep.perChat - 1 });
    assert.equal(await msg(z.sheet({ file: 'Limits BID SET.pdf', page: 1 })), 'Only 1 close-up is left, too few to show this sheet sharply. Ask for a smaller "area", or go on without it.');
    r = await z.sheet({ file: 'Limits BID SET.pdf', page: 1, area: { left: 0, top: 0, right: 10, bottom: 20 } }); assert.equal(r.entry.tiles, 1); assert.equal(r.entry.name, 'Sheet A-1.0 (part)');
    assert.equal(await msg(z.sheet({ file: 'Limits BID SET.pdf', page: 1 })), `This conversation has reached its limit of ${keep.perChat} close-ups. Work from what you have. If more sheets must be zoomed, tell the estimator to press New Conversation and ask again there.`);
    await z.close();
    // a part of the sheet with nothing drawn on it
    z = pz.zoomSession(lead, docs);
    // a large part of a large sheet cannot be shown at twice the detail in 6 close-ups: it is shown as sharp as they allow, and the AI is told
    r = await z.sheet({ file: 'Limits BID SET.pdf', page: 1, area: { left: 0, top: 0, right: 100, bottom: 60 } }); assert.match(r.text, /the part from 0% to 100% across and 0% to 60% down as [3-6] close-ups at about 1\d\d dots per inch.*A part this large is shown at about 1\d\d dots per inch; ask for a smaller part to see it sharper\./);
    assert.match(await msg(z.sheet({ file: 'Limits BID SET.pdf', page: 1, area: { left: 40, top: 56, right: 50, bottom: 66 } })), /^Sheet A-1\.0 \(page 1 of Limits BID SET\.pdf\) is blank where you asked: nothing is drawn there\.$/);
    assert.equal(await msg(z.sheet({ file: 'Limits BID SET.pdf', page: 1.5 })), 'Give "page" as a whole number. The first page of a file is 1.');
    // the server has no room to hold the file: it is not tried
    const room = pz.roomToZoom; assert.deepEqual([room(1000).ok, room(1000).ever, room(1e13).ok, room(1e13).ever], [true, true, false, false]);   // a file larger than the server's memory can never be drawn
    pz.setRoomToZoom(() => ({ ok: false, spare: 0, ever: false }));
    try { assert.match(await msg(z.sheet({ file: 'Limits BID SET.pdf', page: 1 })), /^Limits BID SET\.pdf \(0 MB\) is too large for this server to draw a sheet from\. Work from the pages as attached, and tell the estimator: to zoom these sheets, upload them as a smaller PDF with BID SET in its name/);
      // room on this server, only not at this moment: said as that, not as a file that is too large
      pz.setRoomToZoom(() => ({ ok: false, spare: 0, ever: true })); assert.equal(await msg(z.sheet({ file: 'Limits BID SET.pdf', page: 1 })), 'The server is short of memory at the moment, so this sheet cannot be drawn right now. Work from the page as attached, and tell the estimator to ask again in a few minutes.');
    } finally { pz.setRoomToZoom(room); }
    // the drawing took more memory than the server has to spare and was stopped: the platform keeps running, and the AI is told
    pz.setDraw(async () => ({ error: 'memory' }));
    try { assert.match(await msg(z.sheet({ file: 'Limits BID SET.pdf', page: 1 })), /^That sheet is too heavy for this server to draw \(it ran out of memory\)\./); assert.equal(pz.zoomAvailable(), true);
      // the drawing library is missing on the server: said once, and zoom is not offered to the AI after that
      pz.setDraw(async () => ({ error: 'canvas', detail: 'not installed' })); const quiet = console.error; console.error = () => {};
      try { assert.match(await msg(z.sheet({ file: 'Limits BID SET.pdf', page: 1 })), /^Sheet zoom is not available on this server/); } finally { console.error = quiet; }
      assert.equal(pz.zoomAvailable(), false);
      script = [textAnswer('No zoom.')]; const x = await call('POST', `/api/opportunities/${lead}/estimate-chat`, { text: 'Hello.' }, est); assert.equal(x.status, 200); await settle(); assert.deepEqual(requests.at(-1).body.tools.map((t) => t.name), ['preview_proposal']);
    } finally { pz.setDraw(null); pz.setZoomAvailable(true); }
    await z.close();
    // nothing on the lead to zoom
    const [{ id: bare }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ('No Plans Job','GC','Bunnell','Accepted','zoom3') RETURNING id`); await tick(bare);
    assert.equal(await msg(pz.zoomSession(bare, []).sheet({ file: 'x.pdf', page: 1 })), 'There are no plan PDFs on this lead, so there is nothing to zoom into.');
  } finally { Object.assign(pz.ZOOM, keep); }
});

test('sheet zoom finds the sheet in the file it came from: a large set sent in parts (the page of the part is the right page of the whole set), and a PDF inside a zip', async () => {
  const codes = Array.from({ length: 120 }, (_, i) => `A-${101 + i}`);
  const [{ id: lead }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ('Zoom Parts Job','GC','Bunnell','Accepted','zoom4') RETURNING id`); await tick(lead);
  assert.equal((await call('POST', `/api/opportunities/${lead}/plans`, await sheetSet(codes, { size: [1224, 792] }), est, 'Parts BID SET.pdf')).status, 200);
  assert.equal((await call('POST', `/api/opportunities/${lead}/plans`, zipOf([['drawings/Inside.pdf', await sheetSet(['ID-1.0'], { size: [1224, 792] }), true], ['readme.txt', Buffer.from('x')]]), est, 'Zipped BID SET.zip')).status, 200);
  const docs = (await plans.preparePlans(lead)).docs; assert.deepEqual(docs.map((d) => d.name), ['Parts BID SET (pages 1-40 of 120).pdf', 'Parts BID SET (pages 41-80 of 120).pdf', 'Parts BID SET (pages 81-120 of 120).pdf', 'Inside.pdf']);
  const z = pz.zoomSession(lead, docs);
  try {
    // page 3 of the second part is page 43 of the set: sheet A-143
    let r = await z.sheet({ file: 'Parts BID SET (pages 41-80 of 120).pdf', page: 3, sheet: 'A-143' });
    assert.match(r.text, /^Sheet A-143, page 3 of Parts BID SET \(pages 41-80 of 120\)\.pdf \(page 43 of the whole set\), 17 x 11 inches: the whole sheet as 2 close-ups at about 150 dots per inch/); assert.equal(r.blocks.length, 4);
    // the AI is off by one: the sheet it named is found by its number, here in the same part
    r = await z.sheet({ file: 'Parts BID SET (pages 41-80 of 120).pdf', page: 4, sheet: 'A-143' }); assert.match(r.text, /The page you gave \(page 4\) is sheet A-144; sheet A-143 was found on page 3 of Parts BID SET \(pages 41-80 of 120\)\.pdf \(page 43 of the whole set\) and that is what is shown\./);
    // a page past the end of the part is refused before anything is drawn
    await assert.rejects(z.sheet({ file: 'Parts BID SET (pages 41-80 of 120).pdf', page: 41 }), /has 40 pages\. Give a page from 1 to 40\./);
    r = await z.sheet({ file: 'Inside.pdf', page: 1 }); assert.match(r.text, /^Sheet ID-1\.0, page 1 of Inside\.pdf, 17 x 11 inches/);
  } finally { await z.close(); }
  assert.deepEqual(fs.readdirSync(path.join(process.env.UPLOAD_DIR, '.plans-tmp')), []);   // the PDF taken out of the zip is removed again
});

test('sheet zoom, a call that cannot be answered as asked is said plainly: a sheet number on two pages, a page with no sheet number, an "area" in fractions, a file named wrong, a conversation that is nearly full, a scanned sheet too large for the server', async () => {
  const [{ id: lead }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ('Zoom Words Job','GC','Bunnell','Accepted','zoom5') RETURNING id`); await tick(lead);
  assert.equal((await call('POST', `/api/opportunities/${lead}/plans`, await sheetSet(['A-1.0', 'A-2.1', 'A-2.1', 'NOTES'], { size: [1224, 792] }), est, 'Twice BID SET.pdf')).status, 200);
  const docs = (await plans.preparePlans(lead)).docs, msg = async (p) => { try { await p; return null; } catch (e) { return e.message; } };
  const z = pz.zoomSession(lead, docs);
  try {
    // the sheet was issued twice in the set: neither is drawn, and the AI is told where they are
    assert.equal(await msg(z.sheet({ file: 'Twice BID SET.pdf', page: 1, sheet: 'A-2.1' })), 'Sheet A-2.1 is on more than one page: page 2 of Twice BID SET.pdf and page 3 of Twice BID SET.pdf. The page you gave (page 1) is sheet A-1.0. Call again with the page you want.');
    let r = await z.sheet({ file: 'Twice BID SET.pdf', page: 3, sheet: 'A2.1' }); assert.match(r.text, /^Sheet A-2\.1, page 3 of Twice BID SET\.pdf, 17 x 11 inches: the whole sheet as 2 close-ups/); assert.doesNotMatch(r.text, /The page you gave|you expected/);
    // a page with no sheet number is named by its page in the estimator's file, on the screen too
    r = await z.sheet({ file: 'Twice BID SET.pdf', page: 4 }); assert.match(r.text, /^Page 4 of Twice BID SET\.pdf, 17 x 11 inches: the whole sheet as 2 close-ups/); assert.equal(r.entry.name, 'Page 4 of Twice BID SET.pdf'); assert.match(r.blocks[0].text, /^Page 4 of Twice BID SET\.pdf, close-up 1 of 2: left /);
    r = await z.sheet({ file: 'Twice BID SET.pdf', page: 4, sheet: 'A-9.9' }); assert.match(r.text, /Note: you expected sheet A-9\.9, but this page has no sheet number that can be read, and no other page reads as that number: check you have the right page\./);
    r = await z.sheet({ file: 'Twice BID SET.pdf', page: 1, sheet: 'A-21' }); assert.match(r.text, /^Sheet A-1\.0, .*Note: you expected sheet A-21, but this page reads as sheet A-1\.0, and no other page reads as that number/);   // A-21 is not A-2.1
    // "area" is in percent: fractions, or words, are sent back with how to write it; an empty one is the whole sheet
    const help = 'Give "area" in percent of the sheet, from 0 to 100, measured from its top-left corner: for the right half, left 50 and right 100. Leave "area" out for the whole sheet.';
    assert.equal(await msg(z.sheet({ file: 'Twice BID SET.pdf', page: 1, area: { left: 0, top: 0, right: 0.5, bottom: 0.5 } })), help); assert.equal(await msg(z.sheet({ file: 'Twice BID SET.pdf', page: 1, area: 'top right' })), help); assert.equal(await msg(z.sheet({ file: 'Twice BID SET.pdf', page: 1, area: { left: 'a' } })), help);
    r = await z.sheet({ file: 'Twice BID SET.pdf', page: 1, area: {} }); assert.match(r.text, /the whole sheet as 2 close-ups/);
    r = await z.sheet({ file: 'Twice BID SET.pdf', page: 1, area: { left: 0, top: 0, right: 100, bottom: 60 } }); assert.match(r.text, /the part from 0% to 100% across and 0% to 60% down as 6 close-ups at about 300 dots per inch/); assert.doesNotMatch(r.text, /A part this large/);
    // the only plan file, named wrong: shown, and the AI is told which file it was
    r = await z.sheet({ file: 'Floor Plans.pdf', page: 2 }); assert.match(r.text, /You wrote "Floor Plans\.pdf"; the only plan file here is "Twice BID SET\.pdf", and that is what is shown\./);
    r = await z.sheet({ file: 'twice bid set', page: 2 }); assert.doesNotMatch(r.text, /You wrote/);
    // a sheet number written in a way that cannot be checked: the page is shown, and the AI is told it was not checked
    r = await z.sheet({ file: 'Twice BID SET.pdf', page: 1, sheet: 'A-1001' }); assert.match(r.text, /^Sheet A-1\.0, .*Note: "A-1001" is not a sheet number that can be checked here, so the page you gave is shown as it is/);
    assert.doesNotMatch(r.blocks[0].text, / of Twice BID SET/);   // one plan file: the pictures do not repeat its name
  } finally { await z.close(); }
  // how full the conversation is counts: close-ups are added only while there is room for them
  const full = pz.zoomSession(lead, docs);
  try { full.room(pz.ZOOM.fullAt - 2 * pz.ZOOM.tileTokens - 100); let r = await full.sheet({ file: 'Twice BID SET.pdf', page: 1 }); assert.match(r.text, /as 2 close-ups.*Close-ups left: 0 in this answer\.$/);
    assert.equal(await msg(full.sheet({ file: 'Twice BID SET.pdf', page: 2 })), 'This conversation is nearly full: the plans and what has been said take almost all the room there is, so no more close-ups can be added. Work from what you have. If more sheets must be zoomed, tell the estimator to press New Conversation and ask again there.');
    full.room(100000); r = await full.sheet({ file: 'Twice BID SET.pdf', page: 2 }); assert.match(r.text, /Close-ups left: 32 in this answer\.$/);   // measured again after the next answer: there is room
  } finally { await full.close(); }
  // a picture the drawing program says it wrote somewhere else is not sent anywhere
  const n = uploads.length; pz.setDraw(async (job) => (job.probe ? { pages: 4 } : { page: 1, pages: 4, sheet: 'A-1.0', asked: 1, askedSheet: 'A-1.0', widthIn: 17, heightIn: 11, ppi: 150, cols: 1, rows: 1, area: null, tiles: [{ row: 0, col: 0, left: 0, top: 0, right: 100, bottom: 100, file: path.join(process.env.UPLOAD_DIR, 'x.png'), mime: 'image/png' }] }));
  const odd = pz.zoomSession(lead, docs);
  try { assert.match(await msg(odd.sheet({ file: 'Twice BID SET.pdf', page: 1 })), /is blank where you asked/); assert.equal(uploads.length, n); } finally { pz.setDraw(null); await odd.close(); }
  // a scanned sheet: one large picture. With little memory to spare it is not attempted, and the AI is told it is a scan.
  const { createCanvas } = await import('@napi-rs/canvas'), { PDFDocument } = await import('pdf-lib');
  const cv = createCanvas(2400, 1600), cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, 2400, 1600); cx.fillStyle = '#000'; for (let i = 0; i < 60; i++) cx.fillRect(40 + i * 39, 40 + (i * 53) % 1500, 30, 3);
  const sd = await PDFDocument.create(), sp = sd.addPage([1224, 792]); sp.drawImage(await sd.embedJpg(cv.toBuffer('image/jpeg', 80)), { x: 0, y: 0, width: 1224, height: 792 });
  const [{ id: scanLead }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ('Zoom Scan Job','GC','Bunnell','Accepted','zoom6') RETURNING id`); await tick(scanLead);
  assert.equal((await call('POST', `/api/opportunities/${scanLead}/plans`, Buffer.from(await sd.save()), est, 'Scan BID SET.pdf')).status, 200);
  const sdocs = (await plans.preparePlans(scanLead)).docs, room = pz.roomToZoom, scan = pz.zoomSession(scanLead, sdocs);
  try { let r = await scan.sheet({ file: 'Scan BID SET.pdf', page: 1 }); assert.match(r.text, /^Page 1 of Scan BID SET\.pdf, 17 x 11 inches: the whole sheet as 2 close-ups/);   // with room, a scan is drawn like any sheet
    pz.setRoomToZoom(() => ({ ok: true, ever: true, spare: 170 * 1048576 }));   // room for a picture of about a million pixels; this one is 3.8 million
    assert.match(await msg(scan.sheet({ file: 'Scan BID SET.pdf', page: 1 })), /^This sheet is mostly one picture \(a scanned sheet, most likely\) too large for this server to draw, so it cannot be zoomed\. Work from the page as attached, and tell the estimator: this sheet looks like a scan/);
    pz.setRoomToZoom(() => ({ ok: true, ever: true, spare: 170 * 1048576, idle: 2000 * 1048576 }));   // the same, on a server that has the room when it is doing nothing else: not now, ask again
    assert.match(await msg(scan.sheet({ file: 'Scan BID SET.pdf', page: 1 })), /^This sheet is mostly one large picture \(a scanned sheet, most likely\), and the server does not have the memory free to draw it right now\. Work from the page as attached, and tell the estimator to ask again in a few minutes/);
  } finally { pz.setRoomToZoom(room); await scan.close(); }
  // a file left behind by a restart in the middle of an answer is cleared the next time the server zooms, once it is hours old
  const tmp = path.join(process.env.UPLOAD_DIR, '.plans-tmp'), stale = path.join(tmp, 'left-behind.pdf'), recent = path.join(tmp, 'in-use.pdf'); fs.writeFileSync(stale, 'x'); fs.writeFileSync(recent, 'x'); fs.utimesSync(stale, new Date(Date.now() - 7 * 3600000), new Date(Date.now() - 7 * 3600000));
  pz.setSwept(false); const sw = pz.zoomSession(lead, docs); try { await sw.sheet({ file: 'Twice BID SET.pdf', page: 1 }); } finally { await sw.close(); }
  assert.equal(fs.existsSync(stale), false); assert.equal(fs.existsSync(recent), true); fs.rmSync(recent);
});

test('an answer takes a limited number of steps and says so when it stops; a zoomed sheet does not lose the saved part of the conversation; a phone photo is made smaller before it is sent', async () => {
  const [{ id: lead }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ('Zoom Steps Job','GC','Bunnell','Accepted','zoom7') RETURNING id`); await tick(lead);
  assert.equal((await call('POST', `/api/opportunities/${lead}/plans`, await sheetSet(['A-1.0', 'A-2.0', 'A-3.0', 'A-4.0']), est, 'Steps BID SET.pdf')).status, 200);
  const send = async (text, extra = {}) => { const x = await call('POST', `/api/opportunities/${lead}/estimate-chat`, { text, ...extra }, est); assert.equal(x.status, 200, JSON.stringify(x.body)); await settle(); return x.body; };
  const view = async () => (await call('GET', `/api/opportunities/${lead}/estimate-chat`, null, est)).body;
  // a phone photo, 4000 x 3000: the AI reads at most 2,576 pixels on the longer side, so that is what is sent
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const cv = createCanvas(4000, 3000), cx = cv.getContext('2d'); cx.fillStyle = '#ddd'; cx.fillRect(0, 0, 4000, 3000); for (let i = 0; i < 4000; i++) { cx.fillStyle = `rgb(${i % 255},${(i * 7) % 255},${(i * 13) % 255})`; cx.fillRect((i * 37) % 4000, (i * 91) % 3000, 60, 60); }
  const photo = cv.toBuffer('image/jpeg', 92); assert.ok(photo.length < 5 * 1024 * 1024);
  const att = (await call('POST', `/api/opportunities/${lead}/estimate-chat/attachments?purpose=reference`, photo, est, 'Site photo.jpeg')).body; assert.ok(att.id);
  let n = uploads.length; script = [textAnswer('I see the storefront.')]; await send('Here is the storefront.', { attachments: [att.id] });
  const up = uploads.slice(n).find((u) => u.name === 'Site photo.jpg'); assert.ok(up, JSON.stringify(uploads.slice(n))); assert.ok(up.size < photo.length);
  const photoId = requests.at(-1).body.messages.at(-1).content.find((b) => b.type === 'image').source.file_id;
  // two sheets zoomed in one round add more blocks than the AI service looks back over: the place where the last request ended is marked too
  script = [zoomAnswer({ file: 'Steps BID SET.pdf', page: 1 }, { file: 'Steps BID SET.pdf', page: 2 }), zoomAnswer({ file: 'Steps BID SET.pdf', page: 3 }), textAnswer('Read.')]; await send('Zoom the plans.');
  const marks = (rq) => rq.body.messages.flatMap((m, i) => (Array.isArray(m.content) ? m.content.map((b, k) => (b.cache_control ? `${i}:${k === m.content.length - 1 ? 'last' : b.type}` : null)) : [])).filter(Boolean);
  const [r1, r2, r3] = requests.slice(-3), users = (rq) => rq.body.messages.map((m, i) => (m.role === 'user' ? i : -1)).filter((i) => i >= 0);
  assert.equal(marks(r1).length, 3); assert.equal(marks(r2).length, 3); assert.equal(marks(r3).length, 3);   // with the instructions: four, the most a request may carry
  assert.ok(marks(r2).includes(`${users(r2).at(-1)}:last`) && marks(r2).includes(`${users(r2).at(-2)}:last`)); assert.equal(users(r2).at(-2), users(r1).at(-1));   // the end of this request, and the end of the one before it
  assert.ok(marks(r3).includes(`${users(r3).at(-2)}:last`)); assert.equal(users(r3).at(-2), users(r2).at(-1));
  assert.equal(r2.body.messages[users(r2).at(-1)].content.filter((b) => b.type === 'image').length, 12);
  // a photo sent at full size before photos were made smaller: when the request has more than 20 pictures it is sent again smaller, and that copy takes its place for good
  const [a] = await q('SELECT storage_key, ai_file_id FROM estimate_attachments WHERE id=$1', [att.id]); assert.equal(a.ai_file_id, photoId);
  const pictures = (rq) => rq.body.messages.flatMap((m) => (Array.isArray(m.content) ? m.content.filter((b) => b.type === 'image').map((b) => b.source.file_id) : []));
  n = uploads.length; script = [zoomAnswer({ file: 'Steps BID SET.pdf', page: 4 }), textAnswer('Done.')]; await send('And the last sheet.');
  assert.equal(pictures(requests.at(-1)).length, 25); assert.ok(pictures(requests.at(-1)).includes(photoId)); assert.equal(uploads.filter((u, i) => i >= n && /photo/i.test(u.name)).length, 0);   // the AI already has the smaller copy: nothing is sent again
  await q('UPDATE ai_files SET size=$2 WHERE file_id=$1', [photoId, photo.length]);   // as it was when photos went out whole: the AI's copy is the file kept here
  n = uploads.length; script = [zoomAnswer({ file: 'Steps BID SET.pdf', page: 1, area: { left: 0, top: 0, right: 30, bottom: 30 } }), textAnswer('Closer.')]; await send('Closer on the corner of A-1.0.');
  const again = uploads.slice(n).filter((u) => u.name === 'Site photo.jpg'); assert.equal(again.length, 1); assert.ok(again[0].size < photo.length);
  const [a2] = await q('SELECT ai_file_id FROM estimate_attachments WHERE id=$1', [att.id]); assert.notEqual(a2.ai_file_id, photoId);
  for (const rq of requests.slice(-2)) { assert.ok(pictures(rq).includes(a2.ai_file_id)); assert.ok(!pictures(rq).includes(photoId)); }
  assert.equal((await q(`SELECT count(*)::int AS n FROM estimate_messages WHERE blocks::text LIKE '%"' || $1 || '"%'`, [photoId]))[0].n, 0); assert.equal((await q(`SELECT count(*)::int AS n FROM estimate_messages WHERE blocks::text LIKE '%"' || $1 || '"%'`, [a2.ai_file_id]))[0].n, 1);
  n = uploads.length; script = [textAnswer('Yes.')]; await send('Anything else?'); assert.equal(uploads.length, n); assert.ok(pictures(requests.at(-1)).includes(a2.ai_file_id));   // once only
  // a photo the server cannot make smaller (damaged here): it is left out of that request, which the AI service would refuse with it, and the estimator is told
  fs.writeFileSync(path.join(process.env.UPLOAD_DIR, a.storage_key), photo.subarray(0, 700)); await q('UPDATE ai_files SET size=(SELECT size FROM estimate_attachments WHERE id=$2) WHERE file_id=$1', [a2.ai_file_id, att.id]);
  n = uploads.length; script = [textAnswer('Without the photo.')]; await send('What about the photo?');
  assert.ok(!pictures(requests.at(-1)).includes(a2.ai_file_id)); assert.ok(pictures(requests.at(-1)).length > 20); assert.equal(uploads.length, n);   // nothing is sent again
  assert.equal(requests.at(-1).body.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === 'text' && b.text === '[Photo Site photo.jpeg: left out of this request. It is too large to send together with this many pictures and could not be made smaller.]').length, 1);
  assert.equal((await view()).messages.at(-1).text, '_One photo was left out of this answer: too large to send together with this many pictures, and the server could not make it smaller._ (Site photo.jpeg)\n\nWithout the photo.');
  assert.equal((await q('SELECT ai_file_id FROM estimate_attachments WHERE id=$1', [att.id]))[0].ai_file_id, a2.ai_file_id);   // the saved conversation keeps the photo
  fs.writeFileSync(path.join(process.env.UPLOAD_DIR, a.storage_key), photo); await q('UPDATE ai_files SET size=1 WHERE file_id=$1', [a2.ai_file_id]);   // as before: the AI has the smaller copy
  // steps: twelve rounds of calls and no answer. Before the last, the AI is told to write; when it still does not, the estimator is told the answer stopped.
  const area = (k) => zoomAnswer({ file: 'Steps BID SET.pdf', page: 1, area: { left: 0, top: 0, right: 10, bottom: 10 + k } });
  const before = requests.length; script = Array.from({ length: 12 }, (_, k) => area(k)); await send('Keep zooming.');
  assert.equal(requests.length - before, 12); const told = requests.at(-1).body.messages.at(-1).content.at(-1); assert.equal(told.type, 'text'); assert.match(told.text, /^\[That was the last round of calls this answer can make\. Write your answer now/);
  assert.equal(requests.at(-2).body.messages.at(-1).content.at(-1).type, 'image');   // only before the last round
  const c = await view(); assert.equal(c.messages.at(-1).text, '_The answer stopped here: it reached the number of steps one answer can take. Ask it to go on._'); assert.equal(c.messages.at(-1).files.filter((f) => f.zoom).length, 12);
  script = [textAnswer('Going on.')]; await send('Go on.'); assert.equal((await view()).messages.at(-1).text, 'Going on.');   // the conversation continues
  // a phone held upright records a picture lying on its side plus a note saying how it was held: the smaller photo is upright
  const exif = Buffer.concat([Buffer.from([0xff, 0xe1, 0x00, 0x22]), Buffer.from('Exif\0\0MM\0*\0\0\0\x08', 'latin1'), Buffer.from([0x00, 0x01, 0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, 0x06, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00])]);
  const turned = path.join(process.env.UPLOAD_DIR, 'turned-test.jpg'), out = path.join(process.env.UPLOAD_DIR, 'small-test.jpg'); fs.writeFileSync(turned, Buffer.concat([photo.subarray(0, 2), exif, photo.subarray(2)]));
  assert.deepEqual(sr.pictureSize(fs.readFileSync(turned)), { w: 4000, h: 3000 });
  const sm = await pz.shrinkPicture(turned, out, 2576); assert.deepEqual([sm.w, sm.h, sm.mime], [1932, 2576, 'image/jpeg']);
  const im = await loadImage(fs.readFileSync(out)); assert.deepEqual([im.width, im.height], [1932, 2576]); fs.rmSync(out); fs.rmSync(turned);
});

test('sheet zoom draws what a careful reader needs: text in a font the PDF does not carry, a sheet with one picture too large for the server, a sheet number on many pages; with several plan files each picture says which file; a plan file replaced since is read again', async () => {
  const msg = async (p) => { try { await p; return null; } catch (e) { return e.message; } };
  const newLead = async (key) => { const id = (await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ($1,'GC','Bunnell','Accepted',$2) RETURNING id`, ['Zoom ' + key, key]))[0].id; await tick(id); return id; };
  const plan = async (lead, bytes, name) => assert.equal((await call('POST', `/api/opportunities/${lead}/plans`, bytes, est, name)).status, 200);
  // Many PDF printers leave fonts like Century Gothic out of the file. The page here is nothing but text in such a font, all over a 36 x 24 inch sheet.
  const W = 2592, H = 1728; let content = 'BT /F1 9 Tf 0 0 0 rg\n';
  for (let i = 0; i < 40; i++) content += `1 0 0 1 ${100 + (i % 8) * 300} ${1600 - Math.floor(i / 8) * 300} Tm (${10 + i}'-${i % 12}" GWB PARTITION P${i % 5}) Tj\n`;
  content += '1 0 0 1 2300 60 Tm /F1 30 Tf (A-2.1) Tj ET\n';
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>`, `<< /Length ${content.length} >>\nstream\n${content}endstream`,
    `<< /Type /Font /Subtype /TrueType /BaseFont /CenturyGothic /FirstChar 32 /LastChar 126 /Widths [${Array(95).fill(556).join(' ')}] /Encoding /WinAnsiEncoding /FontDescriptor 6 0 R >>`, '<< /Type /FontDescriptor /FontName /CenturyGothic /Flags 32 /FontBBox [-200 -250 1200 950] /ItalicAngle 0 /Ascent 900 /Descent -200 /CapHeight 700 /StemV 80 >>'];
  let raw = '%PDF-1.4\n'; const at = []; objs.forEach((o, i) => { at.push(raw.length); raw += `${i + 1} 0 obj\n${o}\nendobj\n`; }); const xref = raw.length;
  raw += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((a) => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const fontLead = await newLead('zoom8'); await plan(fontLead, Buffer.from(raw, 'latin1'), 'Font BID SET.pdf');
  let z = pz.zoomSession(fontLead, (await plans.preparePlans(fontLead)).docs);
  try { const r = await z.sheet({ file: 'Font BID SET.pdf', page: 1 }); assert.match(r.text, /^Sheet A-2\.1, page 1 of Font BID SET\.pdf, 36 x 24 inches: the whole sheet as 6 close-ups at about 150 dots per inch/); assert.doesNotMatch(r.text, /blank|could not be drawn/); assert.equal(r.blocks.length, 12); }
  finally { await z.close(); }
  // A sheet drawn in lines and text with one large photo on it: with little memory the photo is left out, the drawing is still shown, and the AI is told.
  const { createCanvas } = await import('@napi-rs/canvas'), { PDFDocument, StandardFonts } = await import('pdf-lib');
  const cv = createCanvas(2400, 1600), cx = cv.getContext('2d'); cx.fillStyle = '#888'; cx.fillRect(0, 0, 2400, 1600);
  const pd = await PDFDocument.create(), pg = pd.addPage([1224, 792]), font = await pd.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < 30; i++) { pg.drawLine({ start: { x: 40 + i * 38, y: 60 }, end: { x: 40 + i * 38, y: 730 }, thickness: 1 }); pg.drawText(`P${i}`, { x: 44 + i * 38, y: 400, size: 8, font }); }
  pg.drawText('A-3.0', { x: 1100, y: 30, size: 24, font }); pg.drawText('N', { x: 1200, y: 40, size: 12, font }); pg.drawImage(await pd.embedJpg(cv.toBuffer('image/jpeg', 80)), { x: 500, y: 300, width: 240, height: 160 });
  const photoLead = await newLead('zoom9'); await plan(photoLead, Buffer.from(await pd.save()), 'Photo BID SET.pdf');
  const room = pz.roomToZoom; z = pz.zoomSession(photoLead, (await plans.preparePlans(photoLead)).docs);
  try { let r = await z.sheet({ file: 'Photo BID SET.pdf', page: 1 }); assert.match(r.text, /^Sheet A-3\.0, .*the whole sheet as 2 close-ups/); assert.doesNotMatch(r.text, /left out/);
    pz.setRoomToZoom(() => ({ ok: true, ever: true, spare: 170 * 1048576 }));
    r = await z.sheet({ file: 'Photo BID SET.pdf', page: 1 }); assert.match(r.text, /^Sheet A-3\.0, .*the whole sheet as 2 close-ups.*A picture on this sheet \(a photo, a rendering or a scanned part\) was too large for this server and is left out of the close-ups: where a close-up is empty, work from the page as attached\./);
    // a part of that sheet is shown as it is (half of it blank paper says nothing about the whole sheet), and a part where nothing is drawn says a picture may be why
    r = await z.sheet({ file: 'Photo BID SET.pdf', page: 1, area: { left: 96, top: 0, right: 100, bottom: 100 } }); assert.match(r.text, /^Sheet A-3\.0, .*the part from 95% to 100% across and 0% to 100% down as 1 close-up .*1 close-up had nothing that could be drawn and is not sent\. A picture on this sheet/);
    assert.match(await msg(z.sheet({ file: 'Photo BID SET.pdf', page: 1, area: { left: 0, top: 0, right: 50, bottom: 4 } })), /^Sheet A-3\.0 \(page 1 of Photo BID SET\.pdf\): nothing could be drawn where you asked\. A picture on this sheet \(a photo, a rendering or a scanned part\) is too large for this server and is left out/);
  } finally { pz.setRoomToZoom(room); await z.close(); }
  // A sheet number that reads on many pages: the search stops after four, and says there may be more. Two plan files: each result and each picture names its file.
  const manyLead = await newLead('zoom10'); await plan(manyLead, await sheetSet(['A-1.0', 'A-1.0', 'A-1.0', 'A-1.0', 'A-1.0', 'A-1.0', 'A-2.0'], { size: [1224, 792] }), 'Many BID SET.pdf'); await plan(manyLead, await sheetSet(['A-1.0', 'A-5.0'], { size: [1224, 792] }), 'Addendum BID SET.pdf');
  const docs = (await plans.preparePlans(manyLead)).docs; z = pz.zoomSession(manyLead, docs);
  try { assert.equal(await msg(z.sheet({ file: 'Many BID SET.pdf', page: 7, sheet: 'A-1.0' })), 'Sheet A-1.0 is on more than one page: page 3 of Many BID SET.pdf, page 4 of Many BID SET.pdf, page 5 of Many BID SET.pdf and page 6 of Many BID SET.pdf, and perhaps more. The page you gave (page 7) is sheet A-2.0. Call again with the page you want.');
    let r = await z.sheet({ file: 'Addendum BID SET.pdf', page: 1 }); assert.match(r.text, /^Sheet A-1\.0, page 1 of Addendum BID SET\.pdf, /); assert.match(r.blocks[0].text, /^Sheet A-1\.0 of Addendum BID SET\.pdf, close-up 1 of 2: left /);
    r = await z.sheet({ file: 'Many BID SET.pdf', page: 1 }); assert.match(r.blocks[0].text, /^Sheet A-1\.0 of Many BID SET\.pdf, close-up 1 of 2: left /); assert.equal(r.entry.name, 'Sheet A-1.0');
  } finally { await z.close(); }
  assert.equal((await q('SELECT count(*)::int AS n FROM ai_files WHERE close_up')).at(0).n > 0, true); assert.equal((await q(`SELECT count(*)::int AS n FROM ai_files WHERE close_up AND name !~ ' close-up [0-9]+[.](png|jpg)$'`))[0].n, 0);
  // The plan file is replaced after the conversation read it: its sheets are not drawn from another file than the AI has, and what was worked out for the old file is forgotten, so the next message reads the new one.
  const [f] = await q(`SELECT id, storage_key FROM opportunity_files WHERE opportunity_id=$1 AND name='Addendum BID SET.pdf'`, [manyLead]);
  fs.writeFileSync(path.join(process.env.UPLOAD_DIR, path.basename(f.storage_key)), await sheetSet(['A-9.0', 'A-9.1'], { size: [1224, 792] }));
  assert.equal((await q('SELECT count(*)::int AS n FROM plan_sources WHERE opportunity_id=$1', [manyLead]))[0].n, 2);
  z = pz.zoomSession(manyLead, docs);
  try { assert.equal(await msg(z.sheet({ file: 'Addendum BID SET.pdf', page: 1 })), 'Addendum BID SET.pdf has changed since the AI was given it, so its sheets cannot be zoomed from the copy you have. Work from the pages as attached, and tell the estimator: this plan file was replaced after the conversation read it; the new copy is read with their next message, and New Conversation starts clean with it.'); }
  finally { await z.close(); }
  assert.deepEqual((await q('SELECT source_key FROM plan_sources WHERE opportunity_id=$1', [manyLead])).map((r) => r.source_key.startsWith('file:')), [true]);   // only the other file's is kept
  const again = (await plans.preparePlans(manyLead)).docs; assert.equal(again.length, 2); assert.notEqual(again.find((d) => d.name === 'Addendum BID SET.pdf').sha256, docs.find((d) => d.name === 'Addendum BID SET.pdf').sha256);
  z = pz.zoomSession(manyLead, again); try { const r = await z.sheet({ file: 'Addendum BID SET.pdf', page: 1 }); assert.match(r.text, /^Sheet A-9\.0, page 1 of Addendum BID SET\.pdf, /); } finally { await z.close(); }
});

test('sheet zoom in a conversation: how full it is is measured from each answer; a close-up the AI service cannot read is named as a close-up; a failed answer lists no zoomed sheets, and close-ups the service lost are made again', async () => {
  const [{ id: lead }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ('Zoom Talk Job','GC','Bunnell','Accepted','zoom11') RETURNING id`); await tick(lead);
  assert.equal((await call('POST', `/api/opportunities/${lead}/plans`, await sheetSet(['T-1.0', 'T-2.0', 'T-3.0'], { size: [1224, 792], each: true }), est, 'Talk BID SET.pdf')).status, 200);
  const send = async (text, extra = {}) => { const x = await call('POST', `/api/opportunities/${lead}/estimate-chat`, { text, ...extra }, est); assert.equal(x.status, 200, JSON.stringify(x.body)); await settle(); return x.body; };
  const view = async () => (await call('GET', `/api/opportunities/${lead}/estimate-chat`, null, est)).body;
  const results = (rq) => rq.body.messages.at(-1).content.filter((b) => b.type === 'tool_result');
  // the AI service says how much the request held: with the conversation nearly full, the call is answered with that, and nothing is drawn
  let n = uploads.length; script = [zoomAnswerAt({ input_tokens: 2000, cache_creation_input_tokens: 0, cache_read_input_tokens: pz.ZOOM.fullAt - 3000, output_tokens: 1 }, { file: 'Talk BID SET.pdf', page: 1 }), textAnswer('No room.')]; await send('Zoom page 1.');
  assert.match(results(requests.at(-1))[0].content, /^This conversation is nearly full: /); assert.equal(results(requests.at(-1))[0].is_error, true); assert.equal(uploads.filter((u, i) => i >= n && /close-up/.test(u.name)).length, 0);
  // a close-up the AI service cannot read: found, left out, and named to the estimator as a close-up (not as a file of theirs to save again)
  n = uploads.length; unreadable.add(`file_${n + 1}`);   // the first picture made next
  script = [zoomAnswer({ file: 'Talk BID SET.pdf', page: 1 }), { status: 400, message: 'Could not process image' }, textAnswer('Read from the other one.')]; await send('Zoom page 1 now.');
  let c = await view(); assert.equal(c.messages.at(-1).text, '_One close-up could not be read by the AI service and was left out of this answer._ (Sheet T-1.0 close-up 1)\n\nRead from the other one.');
  const last = requests.at(-1).body.messages.at(-1).content; assert.equal(last.filter((b) => b.type === 'image').length, 1); assert.ok(last.some((b) => b.type === 'text' && /left out, the AI service could not read this file/.test(b.text)));
  assert.deepEqual((await q('SELECT close_up, unreadable IS NOT NULL AS bad FROM ai_files WHERE file_id=$1', [`file_${n + 1}`]))[0], { close_up: true, bad: true });
  assert.deepEqual(c.messages.at(-1).files.map((f) => [f.name, f.tiles]), [['Sheet T-1.0', 2]]);
  // the AI service lost files: the answer fails, it lists no zoomed sheets (their close-ups are not kept), and the close-ups it was sent are forgotten so they are made again
  const photoBytes = (await import('@napi-rs/canvas')).createCanvas(300, 200).toBuffer('image/png'), att = (await call('POST', `/api/opportunities/${lead}/estimate-chat/attachments?purpose=reference`, photoBytes, est, 'wall close-up 2.png')).body;   // a photo of the estimator's with a name like a close-up's
  n = uploads.length; script = [zoomAnswer({ file: 'Talk BID SET.pdf', page: 2 }), { status: 404, message: 'File file_9 not found' }]; await send('And page 2, with my photo.', { attachments: [att.id] });
  c = await view(); assert.equal(c.messages.at(-1).status, 'error'); assert.deepEqual(c.messages.at(-1).files, []);
  const made = uploads.slice(n).filter((u) => /^Sheet T-2\.0 close-up/.test(u.name)).length; assert.equal(made, 2);
  assert.equal((await q(`SELECT count(*)::int AS n FROM ai_files WHERE name LIKE 'Sheet T-2.0 close-up%'`))[0].n, 0); assert.equal((await q(`SELECT count(*)::int AS n FROM ai_files WHERE name = 'wall close-up 2.png'`))[0].n, 1);   // the estimator's photo is not one of them
  n = uploads.length; script = [zoomAnswer({ file: 'Talk BID SET.pdf', page: 2 }), textAnswer('Got it.')]; await send('Try page 2 again.');
  assert.equal(uploads.slice(n).filter((u) => /^Sheet T-2\.0 close-up/.test(u.name)).length, 2); assert.equal((await view()).messages.at(-1).text, 'Got it.');
});

const meTitle = (c) => (/DEMO/.test(c) || c === 'E-200' ? 'ELECTRICAL DEMOLITION PLAN' : c.startsWith('M-') ? 'MECHANICAL PLAN' : c.startsWith('E-') ? 'ELECTRICAL POWER PLAN' : null);
const msgOf = async (p) => { try { await p; return null; } catch (e) { return e.message; } };
const shaOf = (b) => crypto.createHash('sha256').update(b).digest('hex');
const newLead = async (name, key, trade = 'Demolition') => { const id = (await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ($1,'GC','Bunnell','Accepted',$2) RETURNING id`, [name, key]))[0].id; if (trade) await tick(id, trade); return id; };   // trade null: the test ticks its own

test('which sheets count as mechanical and electrical: the number, the place in the set and what the page says must all agree; in doubt the page is sent', () => {
  const M = 'M-100 MECHANICAL PLAN', E = 'E-100 ELECTRICAL POWER PLAN', codes = ['G-001', 'A-100', 'A-101', 'M-1', 'M-2', 'E-1', 'P-1'], texts = [, , , M, M, E];
  assert.deepEqual(plans.meSheets(codes, texts), [3, 4, 5]);
  assert.deepEqual(plans.meSheets(codes), []); assert.deepEqual(plans.meSheets(codes, [, , , 'GWB PARTITION', M, 'E1 E2 INTERIOR FINISHES']), [4]);   // the page must say so itself
  assert.deepEqual(plans.meSheets(['A-1', 'E-1', 'A-2'], [, E]), []); assert.deepEqual(plans.meSheets(['A-1', 'E-1', 'E-2', 'A-2'], [, E, E]), []); assert.deepEqual(plans.meSheets(['A-1', 'M-1', 'S-1'], [, M]), []);   // an architectural or structural sheet follows
  assert.deepEqual(plans.meSheets(['T-1', 'A-1', 'E-1', 'E-2'], [, , 'EXTERIOR ELEVATIONS ELECTRICAL ENGINEER: XYZ', 'E-2 INTERIOR ELEVATIONS LIGHTING']), []);   // E for elevations
  assert.deepEqual(plans.meSheets(['A-1', 'M-1', 'M-2', 'M-3', 'E-1', 'E-2'], [, 'MILLWORK DETAILS MECHANICAL', 'MECHANICAL AND PLUMBING PLAN', 'MECHANICAL DEMOLITION PLAN', 'ELECTRICAL DEMOLITION NOTES', 'KITCHEN EQUIPMENT PLAN ELECTRICAL']), []);   // what byOther prices or needs
  assert.deepEqual(plans.meSheets(['A-1', 'M-1', 'E-1'], [, 'HVAC SCHEDULES', 'PANEL SCHEDULES AND ONE-LINE DIAGRAM']), [1, 2]);
  assert.deepEqual(plans.meSheets([null, null, null, 'E1', null, null], [, , , E]), []); assert.deepEqual(plans.meSheets([null, null, 'E1', 'E3', null], [, , E, E]), []); assert.deepEqual(plans.meSheets(['A-1', null, 'E-1'], [, , E]), [2]);   // too few numbers read to trust them
  // a title on the page that says demolition, plumbing, existing, elevations and the like keeps it, however it is worded; the same word in a note does not
  for (const title of ['ELECTRICAL DEMO PLAN', 'DEMOLITION LIGHTING PLAN - LEVEL 1', 'MECHANICAL DEMOLITION - LEVEL 1', 'PLUMBING AND MECHANICAL PLAN', 'EXISTING ELECTRICAL PLAN', 'ELEVATIONS NORTH AND SOUTH'])
    assert.deepEqual(plans.meSheets(['A-1', 'E-1'], [, { text: `${title} ELECTRICAL MECHANICAL LIGHTING NOTES`, title }]), [], title);
  assert.deepEqual(plans.meSheets(['A-1', 'E-1'], [, { text: 'ELECTRICAL POWER PLAN EXISTING PANEL TO REMAIN. DEMO EXISTING RECEPTACLE.', title: 'ELECTRICAL POWER PLAN' }]), [1]); assert.deepEqual(plans.meSheets(['A-1', 'E-1'], [, null]), []);
  // several plan files of one name: the one that was sent, unless the sheet asked for is among another's left-out sheets
  const sentDoc = { name: 'Drawings.pdf' }, ghostDoc = { name: 'Drawings.pdf', ghost: true, out: [{ page: 1, sheet: 'M-1' }] };
  assert.equal(pz.pickDoc([sentDoc, ghostDoc], 'Drawings.pdf'), sentDoc); assert.equal(pz.pickDoc([sentDoc, ghostDoc], 'Drawings.pdf', 'A-101'), sentDoc); assert.equal(pz.pickDoc([sentDoc, ghostDoc], 'Drawings.pdf', 'M1'), ghostDoc);
  const orig = { name: 'Plans BID SET.pdf', out: [{ page: 4, sheet: 'E-101' }] }, revd = { name: 'Plans BID SET.pdf', revision: true, ghost: true, out: [{ page: 4, sheet: 'E-101' }, { page: 5, sheet: 'E-102' }] };
  assert.equal(pz.pickDoc([orig, revd], 'Plans BID SET.pdf', 'E-102'), revd); assert.equal(pz.pickDoc([orig, revd], 'Plans BID SET.pdf', 'E-101'), orig); assert.equal(pz.pickDoc([orig, revd], 'Plans BID SET.pdf (revised plans, added 2026-12-24)', 'E-101'), revd); assert.equal(pz.pickDoc([orig, revd], 'Plans BID SET.pdf'), orig);
  assert.deepEqual(plans.meSheets(['A-1', 'EL-1', 'FP-1', 'FA-1', 'P-1'], [, E, E, E, M]), []); assert.deepEqual(plans.meSheets(['M-1', 'E-1'], [M, E]), [0, 1]); assert.deepEqual(plans.meSheets([], []), []); assert.deepEqual(plans.meSheets([null, null]), []);
});

test('the mechanical and electrical sheets are left out of a plan set: the AI is told which, once; a page it names is still the right page of the file; a left-out sheet can be zoomed by its number', async () => {
  const lead = await newLead('ME Job', 'me1');
  const bytes = await sheetSet(['G-001', 'A-100', 'A-101', 'M-100', 'M-101', 'E-100', 'P-100', 'FP-100', 'E-200'], { size: [1224, 792], each: true, title: meTitle });
  assert.equal((await call('POST', `/api/opportunities/${lead}/plans`, bytes, est, 'Small BID SET.pdf')).status, 200);
  let n = uploads.length, r = await plans.preparePlans(lead); assert.equal(uploads.length, n + 1); assert.ok(uploads.at(-1).size < bytes.length); assert.equal(uploads.at(-1).name, 'Small BID SET.pdf');
  const d = r.docs[0], fileSha = shaOf(bytes);
  assert.deepEqual([r.docs.length, d.name, d.pages, d.total, d.srcSha === fileSha, d.sha256 !== fileSha, d.srcSize], [1, 'Small BID SET.pdf', 6, 9, true, true, bytes.length]); assert.deepEqual(d.map, [1, 2, 3, 7, 8, 9]);   // E-200 is a demolition plan: sent
  assert.deepEqual(d.out, [{ page: 4, sheet: 'M-100' }, { page: 5, sheet: 'M-101' }, { page: 6, sheet: 'E-100' }]);
  const told = 'Small BID SET.pdf: the mechanical and electrical sheets were left out (M-100, M-101 and E-100; 3 of 9 pages), as byOther\'s rule says. If the estimate needs one of them (ductwork to take out, a slab to cut for a trench or a floor box), look at it with zoom_sheet: give this file, page 1 and the sheet number.';
  assert.deepEqual(r.notes, [told]); assert.deepEqual(r.ghosts, []);
  // worked out again more than a second later (the AI service lost its files, say), the same pages make the same file: it is not sent a second time
  await q('DELETE FROM plan_sources WHERE opportunity_id=$1', [lead]); await new Promise((ok) => setTimeout(ok, 1200)); n = uploads.length; r = await plans.preparePlans(lead); assert.equal(uploads.length, n); assert.equal(r.docs[0].sha256, d.sha256);
  // the AI is told once, with the plans
  script = [textAnswer('Noted.')]; let x = await call('POST', `/api/opportunities/${lead}/estimate-chat`, { text: 'Read the plans.' }, est); assert.equal(x.status, 200); await settle();
  assert.ok(requests.at(-1).body.messages[0].content.at(-1).text.includes(`[About the plan files: ${told} Mention this to the estimator once.]`)); assert.equal(requests.at(-1).body.messages[0].content.filter((b) => b.type === 'document').length, 1);
  const chatId = x.body.chatId;
  script = [textAnswer('Yes.')]; x = await call('POST', `/api/opportunities/${lead}/estimate-chat`, { text: 'And?', chatId }, est); assert.equal(x.status, 200); await settle(); assert.ok(!lastUser().content.at(-1).text.includes('About the plan files'));
  // zoom: page 4 of what the AI has is page 7 of the file; a sheet found by number is named by the page the AI has; a left-out sheet is opened from the file
  let z = pz.zoomSession(lead, r.docs);
  try {
    let t = await z.sheet({ file: 'Small BID SET.pdf', page: 4 }); assert.match(t.text, /^Sheet P-100, page 4 of Small BID SET\.pdf, 17 x 11 inches: the whole sheet as 2 close-ups/);
    t = await z.sheet({ file: 'Small BID SET.pdf', page: 1, sheet: 'FP-100' }); assert.match(t.text, /^Sheet FP-100, page 5 of Small BID SET\.pdf, .*The page you gave \(page 1\) is sheet G-001; sheet FP-100 was found on page 5 of Small BID SET\.pdf and that is what is shown\./);
    t = await z.sheet({ file: 'Small BID SET.pdf', page: 1, sheet: 'M-101' }); assert.match(t.text, /^Sheet M-101, page 5 of the file Small BID SET\.pdf, a sheet that was left out of what you were given, 17 x 11 inches: the whole sheet as 2 close-ups.*Sheet M-101 is one of the sheets left out of what you were given: it is shown here from the plan file\.(?! If you meant)/);
    assert.equal(t.entry.name, 'Sheet M-101'); assert.match(t.blocks[0].text, /^Sheet M-101, close-up 1 of 2/);
    t = await z.sheet({ file: 'Small BID SET.pdf', page: 3, sheet: 'E-100' }); assert.match(t.text, /^Sheet E-100, page 6 of the file .*it is shown here from the plan file\. If you meant page 3 of Small BID SET\.pdf as attached, call again without "sheet"\./);
    assert.equal(await msgOf(z.sheet({ file: 'Small BID SET.pdf', page: 7 })), 'Small BID SET.pdf has 6 pages. Give a page from 1 to 6.');
  } finally { await z.close(); }
  // a file that is nothing but mechanical and electrical sheets is not sent at all; its sheets can still be zoomed, by number
  assert.equal((await call('POST', `/api/opportunities/${lead}/plans`, await sheetSet(['M-1', 'M-2', 'E-1'], { size: [1224, 792], each: true, title: meTitle }), est, 'Mech BID SET.pdf')).status, 200);
  n = uploads.length; r = await plans.preparePlans(lead); assert.equal(uploads.length, n); assert.deepEqual(r.docs.map((y) => y.name), ['Small BID SET.pdf']); assert.deepEqual(r.ghosts.map((g) => [g.name, g.pages, g.total]), [['Mech BID SET.pdf', 0, 3]]);
  const ghostNote = 'Mech BID SET.pdf: all 3 of its pages are mechanical and electrical sheets (M-1, M-2 and E-1), so the file was not sent, as byOther\'s rule says. If the estimate needs one of them, look at it with zoom_sheet: give this file, page 1 and the sheet number.';
  assert.deepEqual(r.notes, [told, ghostNote]);
  const steps = [], r2 = await plans.preparePlans(lead, (m) => steps.push(m)); assert.deepEqual([r2.ghosts.length, r2.notes.length, steps], [1, 2, []]);   // kept, not worked out again, and not listed twice
  z = pz.zoomSession(lead, [...r.docs, ...r.ghosts]);
  try {
    assert.equal(await msgOf(z.sheet({ file: 'Mech BID SET.pdf', page: 1 })), 'Mech BID SET.pdf was not sent to you: all its pages are mechanical and electrical sheets. To look at one, give "sheet" as its number: M-1, M-2 and E-1.');
    const t = await z.sheet({ file: 'Mech BID SET.pdf', page: 1, sheet: 'M-2' }); assert.match(t.text, /^Sheet M-2, page 2 of the file Mech BID SET\.pdf, a sheet that was left out of what you were given, /); assert.match(t.blocks[0].text, /^Sheet M-2 of Mech BID SET\.pdf, close-up 1 of 2/);
    assert.match((await z.sheet({ file: 'Plans.pdf', page: 2 })).text, /^Sheet A-100, page 2 of Small BID SET\.pdf, .*You wrote "Plans\.pdf"; the only plan file here is "Small BID SET\.pdf"/);   // the one file that was sent
  } finally { await z.close(); }
  // a file added later: only what is new is said, and nothing is attached for it
  script = [textAnswer('I see.')]; x = await call('POST', `/api/opportunities/${lead}/estimate-chat`, { text: 'A file was added.', chatId }, est); assert.equal(x.status, 200); await settle();
  assert.ok(lastUser().content.at(-1).text.includes(`[About the plan files: ${ghostNote} Mention this to the estimator once.]`)); assert.equal(lastUser().content.filter((b) => b.type === 'document').length, 0);
  script = [textAnswer('Yes.')]; x = await call('POST', `/api/opportunities/${lead}/estimate-chat`, { text: 'Again.', chatId }, est); await settle(); assert.ok(!lastUser().content.at(-1).text.includes('About the plan files'));
  assert.deepEqual((await q('SELECT docs FROM estimate_chats WHERE id=$1', [chatId]))[0].docs.map((y) => y.sha256), [d.sha256, 'ghost:' + r.ghosts[0].srcSha]);
});

test('mechanical and electrical sheets: a number on two left-out pages, a file that differs from another only in those sheets, hidden layers, an unreadable set, a server short of room, and a conversation that already has the file whole', async () => {
  const { PDFDocument, PDFName, PDFString } = await import('pdf-lib'), small = { size: [1224, 792], each: true, title: meTitle };
  // the same number on two of the pages left out: "page" picks the page of the file
  const dup = await newLead('ME Dup Job', 'me5'); assert.equal((await call('POST', `/api/opportunities/${dup}/plans`, await sheetSet(['E-1', 'E-2', 'E-1'], { size: [1224, 792], title: meTitle }), est, 'Elec BID SET.pdf')).status, 200);
  let r = await plans.preparePlans(dup), z = pz.zoomSession(dup, [...r.docs, ...r.ghosts]);
  try {
    assert.equal(await msgOf(z.sheet({ file: 'Elec BID SET.pdf', page: 2, sheet: 'E-1' })), 'Sheet E-1 is on 2 of the pages left out of what you were given: pages 1 and 3 of the plan file. Call again with "sheet" E-1 and "page" as one of those numbers.');
    assert.match((await z.sheet({ file: 'Elec BID SET.pdf', page: 3, sheet: 'E-1' })).text, /^Sheet E-1, page 3 of the file Elec BID SET\.pdf, a sheet that was left out/);
    assert.match((await z.sheet({ file: 'Elec BID SET.pdf', page: 1, sheet: 'E-1' })).text, /^Sheet E-1, page 1 of the file Elec BID SET\.pdf, a sheet that was left out.* Sheet E-1 is also on page 3 of the plan file, left out too: to see that one, call again with "sheet" E-1 and that page\./);
    assert.equal(await msgOf(z.sheet({ file: 'Elec BID SET.pdf', page: 1 })), 'Elec BID SET.pdf was not sent to you: all its pages are mechanical and electrical sheets. To look at one, give "sheet" as its number: E-1 and E-2.');
  } finally { await z.close(); }
  // two files that differ only in their mechanical and electrical sheets: the second is not sent again, and the AI is told what it is
  const twin = await newLead('ME Twin Job', 'me6'), first = await sheetSet(['G-001', 'A-100', 'M-100'], small), doc2 = await PDFDocument.load(first); doc2.getPage(2).drawText('REVISED DUCT LAYOUT', { x: 300, y: 400, size: 14 });
  const second = Buffer.from(await doc2.save({ useObjectStreams: false })); assert.notEqual(shaOf(first), shaOf(second));
  assert.equal((await call('POST', `/api/opportunities/${twin}/plans`, first, est, 'Plans BID SET.pdf')).status, 200); assert.equal((await call('POST', `/api/opportunities/${twin}/plans`, second, est, 'Plans REV1 BID SET.pdf')).status, 200);
  r = await plans.preparePlans(twin);
  if (r.docs.length === 1) {   // the two rebuilt files are the same bytes
    const sameNote = `${r.ghosts[0].name}: apart from its mechanical and electrical sheets (M-100) it is the same as ${r.docs[0].name}, so it was not sent a second time. To look at one of its mechanical or electrical sheets, use zoom_sheet: give this file, page 1 and the sheet number.`;
    assert.deepEqual([r.ghosts.length, r.ghosts[0].same, r.ghosts[0].note, r.notes.length], [1, r.docs[0].name, sameNote, 2]); assert.notEqual(r.ghosts[0].srcSha, r.docs[0].srcSha);
    z = pz.zoomSession(twin, [...r.docs, ...r.ghosts]);
    try {
      assert.equal(await msgOf(z.sheet({ file: r.ghosts[0].name, page: 2 })), `${r.ghosts[0].name} was not sent to you: apart from its mechanical and electrical sheets it is the same as ${r.docs[0].name}. For its other sheets, zoom ${r.docs[0].name}. To look at one of its mechanical or electrical sheets, give "sheet" as its number: M-100.`);
      assert.match((await z.sheet({ file: r.ghosts[0].name, page: 1, sheet: 'M-100' })).text, new RegExp(`^Sheet M-100, page 3 of the file ${r.ghosts[0].name.replace(/[.]/g, '\\.')}, a sheet that was left out`));
    } finally { await z.close(); }
    assert.deepEqual((await plans.preparePlans(twin)).ghosts.length, 1);
    // a conversation that has the first file whole and was then given the second: the first stays whole, the second stays the document it was given
    await q(`INSERT INTO ai_files(sha256,file_id,name,size) VALUES ($1,'file_whole_twin','Plans BID SET.pdf',$2)`, [shaOf(first), first.length]);
    const both = await plans.preparePlans(twin, () => {}, new Map([[shaOf(first), 'Plans BID SET.pdf'], [r.docs[0].sha256, 'Plans REV1 BID SET.pdf']]));
    assert.deepEqual([both.docs.map((y) => [y.name, y.sha256, y.map?.length]), both.ghosts.length], [[['Plans BID SET.pdf', shaOf(first), undefined], ['Plans REV1 BID SET.pdf', r.docs[0].sha256, 2]], 0]);
  } else assert.fail('the two rebuilt files were expected to be the same bytes');
  // layers switched off in the file would come back on in a rebuilt copy: the file is sent as it is
  const lay = await PDFDocument.load(await sheetSet(['A-1', 'M-1', 'E-1'], small)), ocg = lay.context.register(lay.context.obj({ Type: 'OCG', Name: PDFString.of('Alternate 1') }));
  lay.catalog.set(PDFName.of('OCProperties'), lay.context.obj({ OCGs: [ocg], D: { OFF: [ocg] } }));
  const layBytes = Buffer.from(await lay.save()), layLead = await newLead('ME Layers Job', 'me7'); assert.equal((await call('POST', `/api/opportunities/${layLead}/plans`, layBytes, est, 'Layers BID SET.pdf')).status, 200);
  r = await plans.preparePlans(layLead); assert.deepEqual([r.docs[0].pages, r.docs[0].map, r.docs[0].sha256, r.docs[0].me, r.notes.length], [3, undefined, shaOf(layBytes), 1, 0]);
  // a sheet whose own number the rule does not know (MP-101, AE-101) is not taken for the M or E number in a detail bubble or a tag on it: it is sent
  const odd = await PDFDocument.load(await sheetSet(['G-001', 'A-100', 'A-101', 'MP-101', 'AE-121', 'E-100'], { ...small, title: (c) => (c === 'MP-101' ? 'MECHANICAL PIPING PLAN' : c === 'AE-121' ? 'REFLECTED CEILING PLAN - SEE ELECTRICAL FOR LIGHTING' : meTitle(c)) }));
  odd.getPage(3).drawText('M-501', { x: 500, y: 300, size: 10 }); odd.getPage(4).drawText('E2', { x: 500, y: 300, size: 14 });
  const oddBytes = Buffer.from(await odd.save()), oddFile = path.join(process.env.UPLOAD_DIR, 'odd.pdf'); fs.writeFileSync(oddFile, oddBytes);
  const oddTexts = [], oddCodes = await plans.sheetMap(oddFile, oddTexts); fs.rmSync(oddFile);
  assert.deepEqual(oddCodes, ['G-001', 'A-100', 'A-101', 'M-501', 'E2', 'E-100']); assert.deepEqual([oddTexts[3], oddTexts[4], typeof oddTexts[5].text, oddTexts[5].title.includes('ELECTRICAL POWER PLAN'), oddTexts[5].title.includes('GWB')], [null, null, 'string', true, true]);   // a page with little text: all of it counts as title
  assert.deepEqual(plans.meSheets(oddCodes, oddTexts), [5]);
  // a title one lettering size above the notes counts as a title (the notes do not): a demolition sheet is sent, a power plan whose notes say "existing" is left out
  const dense = await PDFDocument.create(), page = (code, title, bubble) => { const pg = dense.addPage([1224, 792]);
    for (let i = 0; i < 60; i++) pg.drawText(`${i + 1}. EXISTING PANEL TO REMAIN. DEMO RECEPTACLE AND CAP CONDUIT.`, { x: 60 + (i % 3) * 380, y: 740 - Math.floor(i / 3) * 14, size: 6.75 });
    pg.drawText(title, { x: 800, y: 110, size: 9 }); pg.drawText(code, { x: 1040, y: 50, size: 30 }); if (bubble) pg.drawText(bubble, { x: 400, y: 200, size: 9 }); return pg; };
  page('A-100', 'FLOOR PLAN'); page('E-100', 'ELECTRICAL POWER PLAN'); page('E-101', 'ELECTRICAL DEMO PLAN - LEVEL 1'); page('E-102', 'EXISTING ELECTRICAL PLAN'); page('E-103', 'LIGHTING PLAN'); page('E-104', 'ELECTRICAL DETAILS');
  // bookmarks: a discipline heading that points at its first sheet, and each sheet's own bookmark under it
  const ctx = dense.context, refs = dense.getPages().map((pg) => pg.ref), root = ctx.nextRef(), mark = (title, pageRef, parent) => { const ref = ctx.nextRef(); return { ref, d: { Title: PDFString.of(title), Parent: parent, Dest: [pageRef, 'Fit'] }, kids: [] }; };
  const arch = mark('ARCHITECTURAL', refs[0], root), elec = mark('ELECTRICAL', refs[1], root); arch.kids = [mark('A-100 FLOOR PLAN', refs[0], arch.ref)];
  elec.kids = [mark('E-100 POWER', refs[1], elec.ref), mark('E-101', refs[2], elec.ref), mark('E-102', refs[3], elec.ref), mark('E-103 LIGHTING', refs[4], elec.ref), mark('E-104 ELECTRICAL DEMOLITION DETAILS', refs[5], elec.ref)];
  const link = (list) => list.forEach((m, k) => { if (k) m.d.Prev = list[k - 1].ref; if (k < list.length - 1) m.d.Next = list[k + 1].ref; if (m.kids.length) { m.d.First = m.kids[0].ref; m.d.Last = m.kids.at(-1).ref; m.d.Count = m.kids.length; link(m.kids); } ctx.assign(m.ref, ctx.obj(m.d)); });
  link([arch, elec]); ctx.assign(root, ctx.obj({ Type: 'Outlines', First: arch.ref, Last: elec.ref, Count: 2 })); dense.catalog.set(PDFName.of('Outlines'), root);
  const denseFile = path.join(process.env.UPLOAD_DIR, 'dense.pdf'); fs.writeFileSync(denseFile, Buffer.from(await dense.save()));
  const dTexts = [], dCodes = await plans.sheetMap(denseFile, dTexts); fs.rmSync(denseFile);
  assert.deepEqual(dCodes, ['A-100', 'E-100', 'E-101', 'E-102', 'E-103', 'E-104']); assert.deepEqual(dTexts.slice(1).map((t) => [t.title.includes('EXISTING PANEL'), /DEMO|EXISTING/.test(t.title)]), [[false, false], [false, true], [false, true], [false, false], [false, true]]);
  assert.match(dTexts[1].title, /^ELECTRICAL E-100 POWER ELECTRICAL POWER PLAN/); assert.deepEqual(plans.meSheets(dCodes, dTexts), [1, 4]);   // E-104: its own bookmark says demolition, under the heading's
  // a set whose sheet numbers mostly cannot be read is sent whole, as it is, even when the few that can be read say E
  const blank = await PDFDocument.create(); for (let i = 0; i < 4; i++) blank.addPage([1224, 792]).drawLine({ start: { x: 50, y: 50 + i * 10 }, end: { x: 900, y: 700 }, thickness: 2 });
  for (const c of ['E-1', 'E-3']) { const pg = blank.addPage([1224, 792]); pg.drawText(c, { x: 1000, y: 60, size: 30 }); pg.drawText('ELECTRICAL POWER PLAN', { x: 600, y: 110, size: 12 }); }
  const blankBytes = Buffer.from(await blank.save()), scan = await newLead('ME Scan Job', 'me2');
  assert.equal((await call('POST', `/api/opportunities/${scan}/plans`, blankBytes, est, 'Scanned BID SET.pdf')).status, 200);
  r = await plans.preparePlans(scan); assert.deepEqual([r.docs.length, r.docs[0].pages, r.docs[0].map, r.docs[0].sha256, r.docs[0].me, r.notes.length], [1, 6, undefined, shaOf(blankBytes), 1, 0]);
  // when the server has no room to take pages out, the set is sent whole; it is looked at again when there is room. A conversation that
  // was given the file whole keeps it whole (its page numbers stay true, nothing is attached twice); a new conversation gets the smaller file.
  const tight = await newLead('ME Tight Job', 'me3'), tightBytes = await sheetSet(['A-1', 'M-1', 'E-1'], small), wholeSha = shaOf(tightBytes);
  assert.equal((await call('POST', `/api/opportunities/${tight}/plans`, tightBytes, est, 'Tight BID SET.pdf')).status, 200);
  const real = plans.roomToSplit; plans.setRoomToSplit(() => false);
  try { r = await plans.preparePlans(tight); assert.deepEqual([r.docs[0].pages, r.docs[0].map, r.docs[0].sha256, r.docs[0].me, r.notes.length], [3, undefined, wholeSha, undefined, 0]);
    script = [textAnswer('Noted.')]; const x = await call('POST', `/api/opportunities/${tight}/estimate-chat`, { text: 'Read the plans.' }, est); assert.equal(x.status, 200); await settle();
    var oldChat = x.body.chatId; assert.deepEqual((await plans.preparePlans(tight)).docs[0].sha256, wholeSha);   // still no room: not tried again
  } finally { plans.setRoomToSplit(real); }
  r = await plans.preparePlans(tight); assert.deepEqual([r.docs[0].pages, r.docs[0].map, r.docs[0].sha256 !== wholeSha, r.docs[0].srcSha, r.notes.length], [1, [1], true, wholeSha, 1]);
  const kept = await plans.preparePlans(tight, () => {}, new Map([[wholeSha, 'Tight BID SET.pdf']])); assert.deepEqual([kept.docs.length, kept.docs[0].sha256, kept.docs[0].pages, kept.docs[0].map, kept.docs[0].out, kept.notes.length, kept.ghosts.length], [1, wholeSha, 3, undefined, undefined, 0, 0]);
  z = pz.zoomSession(tight, kept.docs); try { assert.match((await z.sheet({ file: 'Tight BID SET.pdf', page: 2 })).text, /^Sheet M-1, page 2 of Tight BID SET\.pdf, /); } finally { await z.close(); }
  let n = requests.length; script = [textAnswer('Yes.')]; let x = await call('POST', `/api/opportunities/${tight}/estimate-chat`, { text: 'And the ceiling?', chatId: oldChat }, est); assert.equal(x.status, 200); await settle();
  assert.equal(requests.length, n + 1); assert.equal(lastUser().content.filter((b) => b.type === 'document').length, 0); assert.ok(!lastUser().content.at(-1).text.includes('New plan files')); assert.ok(!lastUser().content.at(-1).text.includes('About the plan files'));
  script = [textAnswer('Noted.')]; x = await call('POST', `/api/opportunities/${tight}/estimate-chat`, { text: 'Read the plans.', newChat: true }, est); assert.equal(x.status, 200); await settle();   // a new conversation
  assert.equal(requests.at(-1).body.messages[0].content.filter((b) => b.type === 'document').length, 1); assert.match(requests.at(-1).body.messages[0].content.at(-1).text, /\[About the plan files: Tight BID SET\.pdf: the mechanical and electrical sheets were left out \(M-1 and E-1; 2 of 3 pages\)/);
  // a file kept whole from before the rule (no mark that the rule looked at it) is looked at once; if that cannot be done, what is known is used
  await q(`UPDATE plan_sources SET docs=$2 WHERE opportunity_id=$1`, [tight, JSON.stringify([{ sha256: wholeSha, name: 'Tight BID SET.pdf', size: tightBytes.length, pages: 3 }])]);
  r = await plans.preparePlans(tight); assert.deepEqual([r.docs[0].pages, r.docs[0].srcSha], [1, wholeSha]);
  // the same for a file kept before its page count was kept; one that turns out to be a set that must be cut into parts stays as it is known
  await q(`UPDATE plan_sources SET docs=$2 WHERE opportunity_id=$1`, [tight, JSON.stringify([{ sha256: wholeSha, name: 'Tight BID SET.pdf', size: tightBytes.length }])]);
  r = await plans.preparePlans(tight); assert.deepEqual([r.docs[0].pages, r.docs[0].srcSha], [1, wholeSha]);
  const big = await newLead('ME Old Large Job', 'me9'), bigBytes = await sheetSet(['G-001', ...Array.from({ length: 104 }, (_, i) => `A-${100 + i}`)], { size: [612, 396] });
  assert.equal((await call('POST', `/api/opportunities/${big}/plans`, bigBytes, est, 'Old BID SET.pdf')).status, 200); r = await plans.preparePlans(big); assert.equal(r.docs.length, 3);
  await q(`INSERT INTO ai_files(sha256,file_id,name,size) VALUES ($1,'file_old_large','Old BID SET.pdf',$2)`, [shaOf(bigBytes), bigBytes.length]);
  await q(`UPDATE plan_sources SET docs=$2 WHERE opportunity_id=$1`, [big, JSON.stringify([{ sha256: shaOf(bigBytes), name: 'Old BID SET.pdf', size: bigBytes.length }])]);
  r = await plans.preparePlans(big); assert.deepEqual(r.docs.map((y) => [y.sha256, y.part, y.me]), [[shaOf(bigBytes), undefined, 1]]);
  const bsteps = []; r = await plans.preparePlans(big, (m) => bsteps.push(m)); assert.deepEqual([r.docs.length, r.docs[0].sha256, bsteps], [1, shaOf(bigBytes), []]);   // and it is not looked at a third time
  // a zip kept from before the rule is left as it is (working it out again would cut its large sets into new parts and attach them a second time)
  const zl = await newLead('ME Zip Job', 'me8'); assert.equal((await call('POST', `/api/opportunities/${zl}/plans`, zipOf([['Set/Tight.pdf', tightBytes, true]]), est, 'Zip BID SET.zip')).status, 200);
  r = await plans.preparePlans(zl); assert.deepEqual([r.docs[0].pages, r.docs[0].entry, r.docs[0].srcSha], [1, 'Set/Tight.pdf', wholeSha]);
  await q(`UPDATE plan_sources SET docs=$2 WHERE opportunity_id=$1`, [zl, JSON.stringify([{ sha256: wholeSha, name: 'Tight.pdf', size: tightBytes.length, pages: 3 }])]);
  const zsteps = []; r = await plans.preparePlans(zl, (m) => zsteps.push(m)); assert.deepEqual([r.docs[0].sha256, r.docs[0].pages, zsteps], [wholeSha, 3, []]);
});

test('the Plumbing sheets of a set of ordinary size are read only while Plumbing is one of the trades on the lead: kept as a file of their own, attached when it becomes one', async () => {
  // which pages: own sheet number P or PL, after the last architectural or structural sheet, the page says plumbing; in doubt the page stays
  const PL = 'P-100 PLUMBING FLOOR PLAN SANITARY RISER', codes0 = ['G-1', 'P-0', 'A-1', 'M-1', 'P-1', 'PL-2', 'FP-1', 'P-3', 'P-4'];
  assert.deepEqual(plans.plSheets(codes0, [, PL, , 'MECHANICAL PLAN', PL, PL, 'FIRE PROTECTION PLUMBING', 'GWB PARTITION', { text: 'PLUMBING DEMOLITION PLAN', title: 'PLUMBING DEMOLITION PLAN' }]), [4, 5]);   // P-0 is before the last A sheet; P-3 does not say plumbing; P-4 is a demolition plan
  assert.deepEqual(plans.plSheets(codes0), []); assert.deepEqual(plans.plSheets([null, null, null, 'P-1', null, null], [, , , PL]), []);   // too few sheet numbers read: not trusted
  assert.deepEqual(plans.meSheets(codes0, [, PL, , 'MECHANICAL PLAN', PL, PL]), [3]);   // the mechanical and electrical rule is as it was
  // the page's own title must say plumbing: a note about plumbing on a sheet numbered P for something else does not count, and such a title keeps the page
  const says = (text, title) => plans.plSheets(['A-1', 'P-1'], [, { text, title }]);
  assert.deepEqual([says('PLUMBING FLOOR PLAN NOTES', 'PLUMBING FLOOR PLAN'), says('PARTITION TYPES TYPE 4 PLUMBING CHASE WALL', 'PARTITION TYPES'), says('ENLARGED TOILET PLAN SANITARY NAPKIN DISPOSAL ALL PLUMBING FIXTURES BY OTHERS', 'ENLARGED TOILET PLAN'), says('PLUMBING AND PAVING PLAN', 'PLUMBING AND PAVING PLAN')], [[1], [], [], []]);
  await q(`INSERT INTO trades(name,sort) VALUES ('Plumbing',7),('Painting',6) ON CONFLICT (name) DO NOTHING`);
  const tradeId = async (name) => (await q('SELECT id FROM trades WHERE name=$1', [name]))[0].id, plumb = await tradeId('Plumbing'), paint = await tradeId('Painting');
  const title = (c) => (c === 'P-900' ? 'PLUMBING DEMOLITION PLAN' : /^P/.test(c) ? 'PLUMBING FLOOR PLAN' : meTitle(c));
  const codes = ['G-001', 'A-100', 'A-101', 'M-100', 'P-100', 'P-101', 'E-100', 'PL-200', 'FP-100', 'P-900'];
  const bytes = await sheetSet(codes, { size: [1224, 792], each: true, title, note: 'TYPE L COPPER RUN ' }), fileSha = shaOf(bytes), MAIN = 'Office BID SET.pdf', PLF = 'Office BID SET (Plumbing sheets).pdf';
  const TOLD = `${MAIN}: the mechanical and electrical sheets were left out (M-100 and E-100; 2 of 10 pages), as byOther's rule says. If the estimate needs one of them (ductwork to take out, a slab to cut for a trench or a floor box), look at it with zoom_sheet: give this file, page 1 and the sheet number. Its Plumbing sheets (P-100, P-101 and PL-200; 3 of 10 pages) are kept in a file of their own, which is attached only while Plumbing is one of the trades on this lead, as byOther's rule says. If the estimate needs one of them while it is not (fixtures or piping to take out, a slab to saw-cut or trench for piping under it), look at it with zoom_sheet: give this file, page 1 and the sheet number.`;
  const ADDED = `${MAIN}: its Plumbing sheets (P-100, P-101 and PL-200) are attached in a file of their own (${PLF}), because Plumbing is one of the trades on this lead.`;

  // a lead priced without Plumbing: the Plumbing sheets are not sent
  const lead = await newLead('Office Job', 'plo1', null); await q('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) VALUES ($1,$2)', [lead, paint]);
  assert.equal((await call('POST', `/api/opportunities/${lead}/plans`, bytes, est, MAIN)).status, 200);
  let n = uploads.length, r = await plans.preparePlans(lead); assert.equal(uploads.length, n + 2);   // the set without those sheets, and the Plumbing file: worked out once
  const d = r.docs[0];
  assert.deepEqual([r.docs.length, d.name, d.pages, d.total, d.srcSha === fileSha], [1, MAIN, 5, 10, true]); assert.deepEqual(d.map, [1, 2, 3, 9, 10]);   // P-900 is a demolition plan: sent
  assert.deepEqual(d.out, [{ page: 4, sheet: 'M-100' }, { page: 5, sheet: 'P-100', pl: 1 }, { page: 6, sheet: 'P-101', pl: 1 }, { page: 7, sheet: 'E-100' }, { page: 8, sheet: 'PL-200', pl: 1 }]);
  assert.deepEqual(r.notes, [TOLD]);
  const kept = (await q('SELECT docs FROM plan_sources WHERE opportunity_id=$1', [lead]))[0].docs; assert.deepEqual(kept.map((x) => [x.name, x.pages, !!x.pl]), [[MAIN, 5, false], [PLF, 3, true]]); assert.deepEqual(kept[1].map, [5, 6, 8]);
  // a left-out Plumbing sheet can still be looked at, by its number
  let z = pz.zoomSession(lead, r.docs);
  try { const t = await z.sheet({ file: MAIN, page: 1, sheet: 'P-101' }); assert.match(t.text, /^Sheet P-101, page 6 of the file Office BID SET\.pdf, a sheet that was left out of what you were given, .*Sheet P-101 is one of the sheets left out of what you were given: it is shown here from the plan file\./); } finally { await z.close(); }
  // the conversation gets one file; then Plumbing is selected: the Plumbing file is attached, nothing is worked out or sent again, and the AI is told once
  script = [textAnswer('Noted.')]; let x = await call('POST', `/api/opportunities/${lead}/estimate-chat`, { text: 'Read the plans.' }, est); assert.equal(x.status, 200); await settle(); const chatId = x.body.chatId;
  assert.equal(requests.at(-1).body.messages[0].content.filter((b) => b.type === 'document').length, 1); assert.ok(requests.at(-1).body.messages[0].content.at(-1).text.includes(`[About the plan files: ${TOLD} Mention this to the estimator once.]`));
  await q('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) VALUES ($1,$2)', [lead, plumb]);
  n = uploads.length; const steps = []; r = await plans.preparePlans(lead, (m) => steps.push(m), new Map([[d.sha256, d.name]])); assert.equal(uploads.length, n); assert.deepEqual(steps, []);
  assert.deepEqual(r.docs.map((y) => [y.name, y.pages]), [[MAIN, 5], [PLF, 3]]); assert.deepEqual(r.notes, [TOLD, ADDED]);
  script = [textAnswer('I have the Plumbing sheets now.')]; x = await call('POST', `/api/opportunities/${lead}/estimate-chat`, { text: 'Plumbing is in now.', chatId }, est); assert.equal(x.status, 200); await settle();
  assert.equal(lastUser().content.filter((b) => b.type === 'document').length, 1); assert.equal(lastUser().content.find((b) => b.type === 'document').title, PLF);
  const said = lastUser().content.at(-1).text; assert.ok(said.includes(`[About the plan files: ${ADDED} Mention this to the estimator once.]`)); assert.ok(!said.includes('New plan files were added'));
  script = [textAnswer('Yes.')]; x = await call('POST', `/api/opportunities/${lead}/estimate-chat`, { text: 'Again.', chatId }, est); await settle(); assert.equal(lastUser().content.filter((b) => b.type === 'document').length, 0); assert.ok(!lastUser().content.at(-1).text.includes('About the plan files'));
  // with the Plumbing file attached, a Plumbing sheet is a page the AI has, in that file; a mechanical sheet is still left out
  z = pz.zoomSession(lead, r.docs);
  try {
    let t = await z.sheet({ file: MAIN, page: 1, sheet: 'P-101' }); assert.match(t.text, /^Sheet P-101, page 2 of Office BID SET \(Plumbing sheets\)\.pdf, /); assert.ok(!/left out/.test(t.text.split('\n')[0]));
    t = await z.sheet({ file: PLF, page: 3 }); assert.match(t.text, /^Sheet PL-200, page 3 of Office BID SET \(Plumbing sheets\)\.pdf, /);
    t = await z.sheet({ file: PLF, page: 1, sheet: 'M-100' }); assert.match(t.text, /^Sheet M-100, page 4 of the file Office BID SET\.pdf, a sheet that was left out of what you were given, /);
    // the set and its Plumbing file are one plan file: a name written loosely, or wrongly, still means the set
    t = await z.sheet({ file: 'Office BID SET', page: 2 }); assert.match(t.text, /^Sheet A-100, page 2 of Office BID SET\.pdf, /); assert.ok(!/close-up 1 of \d+ of|of Office BID SET\.pdf, close-up/.test(t.blocks[0].text));
    assert.match((await z.sheet({ file: 'Plans', page: 1, sheet: 'PL-200' })).text, /^Sheet PL-200, page 3 of Office BID SET \(Plumbing sheets\)\.pdf, /);
  } finally { await z.close(); }
  // Plumbing unselected again: a conversation that has the Plumbing file keeps it; a new conversation does not get it
  await q('DELETE FROM opportunity_considered_trades WHERE opportunity_id=$1 AND trade_id=$2', [lead, plumb]);
  const pl = r.docs[1]; r = await plans.preparePlans(lead, () => {}, new Map([[d.sha256, d.name], [pl.sha256, pl.name]])); assert.deepEqual(r.docs.map((y) => y.name), [MAIN, PLF]);
  r = await plans.preparePlans(lead); assert.deepEqual(r.docs.map((y) => y.name), [MAIN]);
  // a conversation that was given the file whole (before this rule) keeps it whole: the Plumbing file is not attached on top of it
  await q(`INSERT INTO ai_files(sha256,file_id,name,size) VALUES ($1,'file_whole_office','Office BID SET.pdf',$2) ON CONFLICT (sha256) DO NOTHING`, [fileSha, bytes.length]);
  await q('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) VALUES ($1,$2)', [lead, plumb]);
  r = await plans.preparePlans(lead, () => {}, new Map([[fileSha, MAIN]])); assert.deepEqual(r.docs.map((y) => [y.name, y.sha256 === fileSha, y.pages]), [[MAIN, true, 10]]);

  // Plan files read before the Plumbing rule are looked at once more. A conversation that has the earlier form (without the mechanical
  // and electrical sheets only, Plumbing sheets still in it) keeps that form and is not given the pages twice; a new conversation gets the smaller set.
  const lead5 = await newLead('Old Plans Job', 'plo5', null); await q('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) VALUES ($1,$2)', [lead5, paint]);
  const bytes5 = Buffer.concat([bytes, Buffer.from(' ')]), sha5 = shaOf(bytes5); assert.equal((await call('POST', `/api/opportunities/${lead5}/plans`, bytes5, est, 'Older BID SET.pdf')).status, 200);
  r = await plans.preparePlans(lead5); const now5 = (await q('SELECT source_key, docs FROM plan_sources WHERE opportunity_id=$1', [lead5]))[0], m5 = now5.docs[0];
  assert.deepEqual([now5.docs.map((x) => [!!x.pl, x.plr, typeof x.was]), m5.was !== m5.sha256], [[[false, 1, 'string'], [true, 1, 'string']], true]);
  const oldForm = [{ sha256: m5.was, name: m5.name, size: 1000, pages: 8, map: [1, 2, 3, 5, 6, 8, 9, 10], total: 10, srcSha: sha5, srcSize: bytes5.length, out: [{ page: 4, sheet: 'M-100' }, { page: 7, sheet: 'E-100' }] }];
  await q(`INSERT INTO ai_files(sha256,file_id,name,size) VALUES ($1,'file_older_form','Older BID SET.pdf',1000) ON CONFLICT (sha256) DO NOTHING`, [m5.was]);
  const asRead = (docs5) => q('UPDATE plan_sources SET docs=$3 WHERE opportunity_id=$1 AND source_key=$2', [lead5, now5.source_key, JSON.stringify(docs5)]);
  await asRead(oldForm); await q('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) VALUES ($1,$2)', [lead5, plumb]);
  r = await plans.preparePlans(lead5, () => {}, new Map([[m5.was, m5.name]]));   // the conversation that has the earlier form, Plumbing now selected
  assert.deepEqual(r.docs.map((y) => [y.sha256 === m5.was, y.pages, y.fileId, y.map, y.out]), [[true, 8, 'file_older_form', [1, 2, 3, 5, 6, 8, 9, 10], [{ page: 4, sheet: 'M-100' }, { page: 7, sheet: 'E-100' }]]]); assert.deepEqual(r.notes, []);
  assert.deepEqual((await q('SELECT docs FROM plan_sources WHERE opportunity_id=$1', [lead5]))[0].docs.map((x) => [x.sha256, !!x.pl, x.plr]), now5.docs.map((x) => [x.sha256, !!x.pl, 1]));   // worked out again, once
  const steps5 = []; r = await plans.preparePlans(lead5, (m) => steps5.push(m)); assert.deepEqual([steps5, r.docs.map((y) => [y.sha256, y.pages])], [[], [[m5.sha256, 5], [now5.docs[1].sha256, 3]]]);   // a new conversation
  // the same for a file that was sent whole: looked at once more; the conversation that has it whole keeps it whole
  await asRead([{ sha256: sha5, name: m5.name, size: bytes5.length, pages: 10, me: 1 }]); await q(`INSERT INTO ai_files(sha256,file_id,name,size) VALUES ($1,'file_older_whole','Older BID SET.pdf',$2) ON CONFLICT (sha256) DO NOTHING`, [sha5, bytes5.length]);
  r = await plans.preparePlans(lead5, () => {}, new Map([[sha5, m5.name]])); assert.deepEqual(r.docs.map((y) => [y.sha256 === sha5, y.pages]), [[true, 10]]);
  await q('DELETE FROM opportunity_considered_trades WHERE opportunity_id=$1 AND trade_id=$2', [lead5, plumb]);
  r = await plans.preparePlans(lead5); assert.deepEqual(r.docs.map((y) => [y.sha256, y.pages]), [[m5.sha256, 5]]);

  // a file that is nothing but Plumbing sheets: not sent without Plumbing (its sheets can be zoomed), sent as the Plumbing file with it
  const lead2 = await newLead('Plumb Only Job', 'plo2', null); await q('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) VALUES ($1,$2)', [lead2, paint]);
  assert.equal((await call('POST', `/api/opportunities/${lead2}/plans`, await sheetSet(['P-1', 'P-2', 'P-3'], { size: [1224, 792], each: true, title, note: 'TYPE L COPPER RUN ' }), est, 'Pipes BID SET.pdf')).status, 200);
  r = await plans.preparePlans(lead2); assert.deepEqual([r.docs.length, r.ghosts.map((g) => [g.name, g.pages, g.total, g.what])], [0, [['Pipes BID SET.pdf', 0, 3, 'Plumbing sheets']]]);
  assert.deepEqual(r.notes, ['Pipes BID SET.pdf: all 3 of its pages are Plumbing sheets (P-1, P-2 and P-3), so the file itself was not sent, as byOther\'s rule says. Its Plumbing sheets are attached, in a file of their own, only while Plumbing is one of the trades on this lead. If the estimate needs a sheet that is not attached (fixtures or piping to take out, a slab to saw-cut or trench for piping under it), look at it with zoom_sheet: give this file, page 1 and the sheet number.']);
  z = pz.zoomSession(lead2, [...r.docs, ...r.ghosts]);
  try { assert.equal(await msgOf(z.sheet({ file: 'Pipes BID SET.pdf', page: 1 })), 'Pipes BID SET.pdf was not sent to you: all its pages are Plumbing sheets. To look at one, give "sheet" as its number: P-1, P-2 and P-3.');
    assert.match((await z.sheet({ file: 'Pipes BID SET.pdf', page: 1, sheet: 'P-2' })).text, /^Sheet P-2, page 2 of the file Pipes BID SET\.pdf, a sheet that was left out of what you were given, /); } finally { await z.close(); }
  await q('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) VALUES ($1,$2)', [lead2, plumb]);
  n = uploads.length; r = await plans.preparePlans(lead2); assert.equal(uploads.length, n); assert.deepEqual(r.docs.map((y) => [y.name, y.pages]), [['Pipes BID SET (Plumbing sheets).pdf', 3]]); assert.equal(r.ghosts.length, 1);
  // with its Plumbing file attached, a sheet asked for under the name of the file that was not sent is shown from the Plumbing file
  z = pz.zoomSession(lead2, [...r.docs, ...r.ghosts]);
  try { assert.match((await z.sheet({ file: 'Pipes BID SET.pdf', page: 1, sheet: 'P-2' })).text, /^Sheet P-2, page 2 of Pipes BID SET \(Plumbing sheets\)\.pdf, /);
    assert.equal(await msgOf(z.sheet({ file: 'Pipes BID SET.pdf', page: 1, sheet: 'A-9' })), 'Pipes BID SET.pdf was not sent to you: all its pages are Plumbing sheets. Its Plumbing sheets are attached as Pipes BID SET (Plumbing sheets).pdf: zoom that file for those.');
    assert.match((await z.sheet({ file: 'Pipes BID SET', page: 3 })).text, /^Sheet P-3, page 3 of Pipes BID SET \(Plumbing sheets\)\.pdf, /); } finally { await z.close(); }

  // a file that is nothing but mechanical, electrical and Plumbing sheets: not sent; with Plumbing its Plumbing file is attached, and each kind of sheet is found
  const lead4 = await newLead('MEP Only Job', 'plo4', null); await q('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) VALUES ($1,$2)', [lead4, paint]);
  assert.equal((await call('POST', `/api/opportunities/${lead4}/plans`, await sheetSet(['M-1', 'P-1', 'E-1'], { size: [1224, 792], each: true, title, note: 'TYPE L COPPER RUN ' }), est, 'MEP BID SET.pdf')).status, 200);
  r = await plans.preparePlans(lead4); assert.deepEqual([r.docs.length, r.ghosts.map((g) => [g.name, g.what])], [0, [['MEP BID SET.pdf', 'mechanical, electrical and Plumbing sheets']]]);
  assert.deepEqual(r.notes, ['MEP BID SET.pdf: all 3 of its pages are mechanical, electrical and Plumbing sheets (M-1, P-1 and E-1), so the file itself was not sent, as byOther\'s rule says. Its Plumbing sheets (P-1) are attached, in a file of their own, only while Plumbing is one of the trades on this lead. If the estimate needs a sheet that is not attached (ductwork, fixtures or piping to take out, a slab to saw-cut or trench for piping under it), look at it with zoom_sheet: give this file, page 1 and the sheet number.']);
  await q('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) VALUES ($1,$2)', [lead4, plumb]);
  r = await plans.preparePlans(lead4); assert.deepEqual(r.docs.map((y) => [y.name, y.pages, y.out]), [['MEP BID SET (Plumbing sheets).pdf', 1, [{ page: 1, sheet: 'M-1' }, { page: 3, sheet: 'E-1' }]]]);
  z = pz.zoomSession(lead4, [...r.docs, ...r.ghosts]);
  try { assert.match((await z.sheet({ file: 'MEP BID SET.pdf', page: 1, sheet: 'P-1' })).text, /^Sheet P-1, page 1 of MEP BID SET \(Plumbing sheets\)\.pdf, /);
    assert.match((await z.sheet({ file: 'MEP BID SET.pdf', page: 1, sheet: 'M-1' })).text, /^Sheet M-1, page 1 of the file MEP BID SET\.pdf, a sheet that was left out of what you were given, /);
    assert.equal(await msgOf(z.sheet({ file: 'MEP BID SET.pdf', page: 1 })), 'MEP BID SET.pdf was not sent to you: all its pages are mechanical, electrical and Plumbing sheets. Its Plumbing sheets are attached as MEP BID SET (Plumbing sheets).pdf: zoom that file for those. To look at one of the others, give "sheet" as its number: M-1 and E-1.'); } finally { await z.close(); }

  // a set with no Plumbing sheet the rule is sure of is sent as before
  const lead3 = await newLead('No Pipes Job', 'plo3');
  assert.equal((await call('POST', `/api/opportunities/${lead3}/plans`, await sheetSet(['G-001', 'A-100', 'P-100', 'A-200'], { size: [1224, 792], each: true, title, note: 'TYPE L COPPER RUN ' }), est, 'Plain BID SET.pdf')).status, 200);
  r = await plans.preparePlans(lead3); assert.deepEqual(r.docs.map((y) => [y.name, y.pages, y.me, y.srcSha]), [['Plain BID SET.pdf', 4, 1, undefined]]); assert.deepEqual(r.notes, []);   // P-100 is before the last architectural sheet
});

test('the Plumbing sheets of a large set are sent only while Plumbing is one of the trades on the lead: added when it becomes one, as files of their own', async () => {
  // which pages: the P- and PL- sheets after the last sheet kept, as runs of pages next to each other, none longer than a part
  assert.deepEqual(plans.plumbingRuns(['G-1', 'P-0', 'A-1', 'M-1', 'P-1', 'P-2', 'E-1', 'PL-3', 'FP-1', null, 'P-9'], 2), [[4, 5], [7, 7], [10, 10]]);
  assert.deepEqual(plans.plumbingRuns(['A-1', ...Array.from({ length: 45 }, (_, i) => `P-${i + 1}`)], 0), [[1, 40], [41, 45]]); assert.deepEqual(plans.plumbingRuns(['A-1', 'M-1'], 0), []);
  assert.deepEqual([plans.isPlumbing('Plumbing'), plans.isPlumbing('Rough plumbing & fixtures'), plans.isPlumbing('Painting')], [true, true, false]);
  await q(`INSERT INTO trades(name,sort) VALUES ('Plumbing',7),('Painting',6) ON CONFLICT (name) DO NOTHING`);
  const tradeId = async (name) => (await q('SELECT id FROM trades WHERE name=$1', [name]))[0].id, plumb = await tradeId('Plumbing'), paint = await tradeId('Painting');
  const codes = ['G-001', ...Array.from({ length: 60 }, (_, i) => `A-${100 + i}`), ...Array.from({ length: 10 }, (_, i) => `S-${200 + i}`), ...Array.from({ length: 20 }, (_, i) => `M-${300 + i}`), ...Array.from({ length: 5 }, (_, i) => `P-${400 + i}`), 'E-1.0', 'E-1.1', 'E-1.2', 'E-1.3', 'P-500', 'FP-1.0', 'FP-1.1', 'E-500', 'E-501'];
  assert.equal(codes.length, 105);
  const bytes = await sheetSet(codes, { size: [612, 396] }), P1 = 'Tower BID SET (pages 1-40 of 105).pdf', P2 = 'Tower BID SET (pages 41-71 of 105).pdf', PA = 'Tower BID SET (pages 92-96 of 105).pdf', PB = 'Tower BID SET (pages 101-101 of 105).pdf';
  const LEFT = 'Tower BID SET.pdf: pages 1-71 were sent (cover through the architectural and structural sheets); pages 72-105 (MEP, fire protection, specs and anything after) were left out, as byOther\'s rule for large sets says. If the estimate needs one of those sheets, look at it with zoom_sheet: give any file of this set, page 1 and the sheet number.';
  const ADDED = `Tower BID SET.pdf: its Plumbing sheets (P-400, P-401, P-402, P-403, P-404 and P-500) were sent as well, in files of their own (${PA} and ${PB}), because Plumbing is one of the trades on this lead.`;
  const copy = (k) => Buffer.concat([bytes, Buffer.from(' '.repeat(k))]);   // the same set as another file (a file is kept on one lead only)
  const cached = async (id) => (await q('SELECT docs FROM plan_sources WHERE opportunity_id=$1', [id]))[0].docs, names = (r) => r.docs.map((d) => d.name);

  // a lead priced without Plumbing: the Plumbing sheets are left out with the rest, as before
  const lead = await newLead('Plumb Later Job', 'pl1', null); await q('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) VALUES ($1,$2)', [lead, paint]);
  assert.equal((await call('POST', `/api/opportunities/${lead}/plans`, bytes, est, 'Tower BID SET.pdf')).status, 200);
  let r = await plans.preparePlans(lead); assert.deepEqual([names(r), r.notes, r.docs.some((d) => d.pl || d.plSeen)], [[P1, P2], [LEFT], false]);
  const first = r.docs.map((d) => d.sha256), outNos = r.docs[0].out.map((o) => o.sheet); assert.deepEqual([outNos.length, outNos.includes('P-402')], [34, true]);
  // the conversation reads the plans, and is told what was left out
  script = [textAnswer('Noted.')]; let x = await call('POST', `/api/opportunities/${lead}/estimate-chat`, { text: 'Read the plans.' }, est); assert.equal(x.status, 200); await settle();
  assert.deepEqual(requests.at(-1).body.messages[0].content.filter((c) => c.type === 'document').map((c) => c.title), [P1, P2]);
  let z = pz.zoomSession(lead, r.docs);
  try { assert.match((await z.sheet({ file: P1, page: 1, sheet: 'P-402' })).text, /^Sheet P-402, page 94 of the whole set Tower BID SET\.pdf, which is not among the pages you were given, .*Sheet P-402 is one of the sheets left out of what you were given/); } finally { await z.close(); }

  // Plumbing becomes one of the trades: its sheets are added (two runs of pages), the parts already sent stay as they are
  await q('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) VALUES ($1,$2)', [lead, plumb]);
  let n = uploads.length; const steps = []; r = await plans.preparePlans(lead, (m) => steps.push(m));
  assert.deepEqual([names(r), r.docs.slice(0, 2).map((d) => d.sha256), uploads.length - n, r.notes], [[P1, P2, PA, PB], first, 2, [LEFT, ADDED]]);
  assert.deepEqual(r.docs.map((d) => [d.pages, d.pl, d.plSeen, d.part, d.total]), [[40, undefined, 1, true, 105], [31, undefined, 1, true, 105], [5, 1, undefined, true, 105], [1, 1, undefined, true, 105]]);
  assert.ok(steps.includes('Adding the Plumbing sheets of Tower BID SET.pdf…')); assert.deepEqual((await cached(lead)).map((d) => d.name), [P1, P2, PA, PB]);
  // worked out once: the next time nothing is opened or sent
  n = uploads.length; steps.length = 0; r = await plans.preparePlans(lead, (m) => steps.push(m)); assert.deepEqual([names(r), uploads.length - n, steps], [[P1, P2, PA, PB], 0, []]);
  // a Plumbing sheet asked for by its number is shown from the part it is in (not as a sheet left out); an electrical sheet is still one left out
  z = pz.zoomSession(lead, r.docs);
  try {
    let t = await z.sheet({ file: P1, page: 1, sheet: 'P-402' });
    assert.match(t.text, /^Sheet P-402, page 3 of Tower BID SET \(pages 92-96 of 105\)\.pdf \(page 94 of the whole set\), .*Sheet P-402 is on page 3 of Tower BID SET \(pages 92-96 of 105\)\.pdf \(page 94 of the whole set\), and that is what is shown \(not the page you gave\)\. If you meant page 1 of Tower BID SET \(pages 1-40 of 105\)\.pdf as attached, call again without "sheet"\./); assert.doesNotMatch(t.text, /left out/);
    t = await z.sheet({ file: PA, page: 3, sheet: 'P-402' }); assert.match(t.text, /^Sheet P-402, page 3 of Tower BID SET \(pages 92-96 of 105\)\.pdf \(page 94 of the whole set\), /); assert.doesNotMatch(t.text, /not the page you gave|left out/);
    t = await z.sheet({ file: PB, page: 1 }); assert.match(t.text, /^Sheet P-500, page 1 of Tower BID SET \(pages 101-101 of 105\)\.pdf \(page 101 of the whole set\), /);
    t = await z.sheet({ file: PA, page: 1, sheet: 'E-1.2' }); assert.match(t.text, /^Sheet E-1\.2, page 99 of the whole set Tower BID SET\.pdf, which is not among the pages you were given, .*Sheet E-1\.2 is one of the sheets left out of what you were given/);
  } finally { await z.close(); }
  // the conversation under way gets only the two new files, and is told only about them
  script = [textAnswer('Got the plumbing sheets.')]; x = await call('POST', `/api/opportunities/${lead}/estimate-chat`, { text: 'Plumbing is in now.' }, est); assert.equal(x.status, 200); await settle();
  const last = requests.at(-1).body.messages.at(-1).content; assert.deepEqual(last.filter((c) => c.type === 'document').map((c) => c.title), [PA, PB]);
  assert.ok(last.at(-1).text.includes(`[About the plan files: ${ADDED} Mention this to the estimator once.]`)); assert.ok(!last.at(-1).text.includes('pages 1-71 were sent')); assert.doesNotMatch(last.at(-1).text, /New plan files were added|These are revised plans/);   // they are not new plan files
  // said once: nothing about the plans with the next message
  script = [textAnswer('Yes.')]; x = await call('POST', `/api/opportunities/${lead}/estimate-chat`, { text: 'Anything else?' }, est); assert.equal(x.status, 200); await settle();
  const next = requests.at(-1).body.messages.at(-1).content; assert.deepEqual([next.filter((c) => c.type === 'document').length, next.at(-1).text.includes('About the plan files')], [0, false]);

  // Plumbing is taken off: a new conversation gets the set without them; the conversation that has them keeps them (so they can still be zoomed there)
  await q('DELETE FROM opportunity_considered_trades WHERE opportunity_id=$1 AND trade_id=$2', [lead, plumb]);
  r = await plans.preparePlans(lead); assert.deepEqual([names(r), r.notes], [[P1, P2], [LEFT]]);
  const [{ docs: has }] = await q('SELECT docs FROM estimate_chats WHERE opportunity_id=$1 ORDER BY created_at DESC LIMIT 1', [lead]);
  r = await plans.preparePlans(lead, () => {}, new Map(has.map((d) => [d.sha256, d.name]))); assert.deepEqual(names(r), [P1, P2, PA, PB]);
  // a priced Plumbing trade on the proposal counts as well
  await q('INSERT INTO opportunity_trades(opportunity_id,trade_id,amount) VALUES ($1,$2,1500)', [lead, plumb]);
  n = uploads.length; r = await plans.preparePlans(lead); assert.deepEqual([names(r), uploads.length - n], [[P1, P2, PA, PB], 0]);

  // Plumbing chosen before the plans are first read: everything in one go
  const early = await newLead('Plumb First Job', 'pl2', null); await q('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) VALUES ($1,$2)', [early, plumb]);
  assert.equal((await call('POST', `/api/opportunities/${early}/plans`, copy(1), est, 'Tower BID SET.pdf')).status, 200);
  r = await plans.preparePlans(early); assert.deepEqual([names(r), r.notes, r.docs.map((d) => [d.pl, d.plSeen])], [[P1, P2, PA, PB], [LEFT, ADDED], [[undefined, 1], [undefined, 1], [1, undefined], [1, undefined]]]);

  // a set cut into parts before any of this was kept on them (no fingerprint of the file, no page count of the set): the same
  const older = await newLead('Plumb Older Job', 'pl3'); assert.equal((await call('POST', `/api/opportunities/${older}/plans`, copy(2), est, 'Tower BID SET.pdf')).status, 200);
  r = await plans.preparePlans(older); assert.deepEqual(names(r), [P1, P2]);
  const bare = (await cached(older)).map(({ total, srcSha, out, note, ...d }) => d); await q('UPDATE plan_sources SET docs=$2 WHERE opportunity_id=$1', [older, JSON.stringify(bare)]);
  await q('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) VALUES ($1,$2)', [older, plumb]);
  // a server short of room does not open the set: what is known is used, the estimator is told, and it is tried again
  const real = plans.roomToSplit; plans.setRoomToSplit(() => false);
  try { r = await plans.preparePlans(older); assert.deepEqual([names(r), r.problems], [[P1, P2], ['The Plumbing sheets of Tower BID SET.pdf could not be added now: the server is short of memory. They are tried again with the next message.']]); assert.equal((await cached(older)).some((d) => d.plSeen), false); }
  finally { plans.setRoomToSplit(real); }
  // the file cannot be opened just now: the same, and the estimator is told
  const [{ storage_key: key }] = await q(`SELECT storage_key FROM opportunity_files WHERE opportunity_id=$1 AND kind='Plans'`, [older]), at = path.join(process.env.UPLOAD_DIR, path.basename(key));
  fs.renameSync(at, at + '.away');
  try { r = await plans.preparePlans(older); assert.deepEqual([names(r), r.problems], [[P1, P2], ['The Plumbing sheets of Tower BID SET.pdf could not be added now. They are tried again with the next message.']]); } finally { fs.renameSync(at + '.away', at); }
  r = await plans.preparePlans(older); assert.deepEqual([names(r), r.problems, r.notes], [[P1, P2, PA, PB], [], [ADDED]]);
  // parts that are not this file's page 1 through the last sheet kept (the file was replaced since): nothing is added, and it is not looked at again
  const odd = await newLead('Plumb Changed Job', 'pl4'); assert.equal((await call('POST', `/api/opportunities/${odd}/plans`, copy(3), est, 'Tower BID SET.pdf')).status, 200);
  r = await plans.preparePlans(odd); await q('UPDATE plan_sources SET docs=$2 WHERE opportunity_id=$1', [odd, JSON.stringify((await cached(odd)).map((d, i) => (i ? { ...d, pages: 30 } : d)))]);
  await q('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) VALUES ($1,$2)', [odd, plumb]);
  // a conversation that has those parts keeps them and is told to start a new one; the file is not opened again for it
  const hasOdd = new Map((await cached(odd)).map((d) => [d.sha256, d.name])), NO_PL = 'The Plumbing sheets of Tower BID SET.pdf could not be added to the plans this conversation has. Press New Conversation: the plans are read again there, with the Plumbing sheets.';
  n = uploads.length; r = await plans.preparePlans(odd, () => {}, hasOdd); assert.deepEqual([names(r), r.problems, uploads.length - n, (await cached(odd)).every((d) => d.plSeen && d.plNo)], [[P1, P2], [NO_PL], 0, true]);
  steps.length = 0; r = await plans.preparePlans(odd, (m) => steps.push(m), hasOdd); assert.deepEqual([names(r), r.problems, steps], [[P1, P2], [NO_PL], []]);
  // a new conversation: the set is cut afresh, with its Plumbing sheets
  r = await plans.preparePlans(odd, () => {}, new Map()); assert.deepEqual([names(r), r.problems, r.notes, (await cached(odd)).some((d) => d.plNo)], [[P1, P2, PA, PB], [], [LEFT, ADDED], false]);
  // a SharePoint file renamed since it was read: the Plumbing parts are named as parts of the set the AI has
  const ren = await newLead('Plumb Renamed Job', 'pl6'); assert.equal((await call('POST', `/api/opportunities/${ren}/plans`, copy(5), est, 'Old Name BID SET.pdf')).status, 200);
  r = await plans.preparePlans(ren); assert.deepEqual(names(r), ['Old Name BID SET (pages 1-40 of 105).pdf', 'Old Name BID SET (pages 41-71 of 105).pdf']);
  await q(`UPDATE opportunity_files SET name='New Name BID SET.pdf' WHERE opportunity_id=$1 AND kind='Plans'`, [ren]); await q('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) VALUES ($1,$2)', [ren, plumb]);
  r = await plans.preparePlans(ren); assert.deepEqual(names(r).slice(2), ['Old Name BID SET (pages 92-96 of 105).pdf', 'Old Name BID SET (pages 101-101 of 105).pdf']);

  // room for pages (about 580 at a time): first what the conversation has, then the plans, last the Plumbing sheets added to a set
  assert.equal((await call('POST', `/api/opportunities/${early}/plans`, await sheetSet(['A-901', 'A-902'], { size: [612, 396] }), est, 'Addendum BID SET.pdf')).status, 200);
  r = await plans.preparePlans(early); assert.deepEqual(names(r), [P1, P2, PA, PB, 'Addendum BID SET.pdf']);
  for (const row of await q('SELECT source_key, docs FROM plan_sources WHERE opportunity_id=$1', [early])) await q('UPDATE plan_sources SET docs=$3 WHERE opportunity_id=$1 AND source_key=$2', [early, row.source_key, JSON.stringify(row.docs.map((d) => ({ ...d, pages: d.name === P1 ? 500 : d.name === P2 ? 70 : d.name.startsWith('Addendum') ? 9 : d.pages })))]);
  r = await plans.preparePlans(early); assert.deepEqual(names(r), [P1, P2, PB, 'Addendum BID SET.pdf']); assert.match(r.problems.at(-1), /^The plans add up to more pages than the AI can read at once \(about 580\)\. Left out: Tower BID SET \(pages 92-96 of 105\)\.pdf\./);
  // ...and a file the conversation already has is never the one left out
  const e0 = (await q('SELECT docs FROM plan_sources WHERE opportunity_id=$1', [early])).flatMap((x) => x.docs); assert.equal(e0.length, 5);
  r = await plans.preparePlans(early, () => {}, new Map(e0.filter((d) => d.name !== PB).map((d) => [d.sha256, d.name]))); assert.deepEqual(names(r), [P1, P2, PA, 'Addendum BID SET.pdf']);

  // a set inside a zip: its Plumbing sheets are added from the zip, and keep their place in it
  const zl = await newLead('Plumb Zip Job', 'pl5'); assert.equal((await call('POST', `/api/opportunities/${zl}/plans`, zipOf([['Sets/Tower BID SET.pdf', copy(4), true]]), est, 'Tower BID SET.zip')).status, 200);
  r = await plans.preparePlans(zl); assert.deepEqual([names(r), r.docs.map((d) => d.entry)], [[P1, P2], ['Sets/Tower BID SET.pdf', 'Sets/Tower BID SET.pdf']]);
  await q('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) VALUES ($1,$2)', [zl, plumb]);
  r = await plans.preparePlans(zl); assert.deepEqual([names(r), r.docs.map((d) => d.entry), r.docs.map((d) => d.pl)], [[P1, P2, PA, PB], Array(4).fill('Sets/Tower BID SET.pdf'), [undefined, undefined, 1, 1]]);
  z = pz.zoomSession(zl, r.docs);
  try { assert.match((await z.sheet({ file: P2, page: 2, sheet: 'P-500' })).text, /^Sheet P-500, page 1 of Tower BID SET \(pages 101-101 of 105\)\.pdf \(page 101 of the whole set\), /); } finally { await z.close(); }
});
