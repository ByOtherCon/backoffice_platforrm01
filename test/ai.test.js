import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
process.env.ANTHROPIC_API_KEY = 'test-key'; delete process.env.ANTHROPIC_WORKSPACE_ID;
const { pool, q } = await import('../server/db.js');
const ai = await import('../server/ai.js'); const { costUsd } = await import('../server/aiPrices.js');
before(async () => { await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool); });
after(async () => { await pool.end(); });
const TOOL = { name: 'record_thing', description: 'x', input_schema: { type: 'object', properties: { a: { type: 'string' } } } };
const reply = (content, usage = { input_tokens: 10, output_tokens: 5 }) => ({ ok: true, json: async () => ({ content, usage }) });
// a streamed answer, made up: the start (input and memory figures), some text, and the end (the final output count)
const sse = (events) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('');
const START = (usage) => ({ type: 'message_start', message: { model: 'claude-opus-5-6', usage } }), END = (out) => ({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: out } });
const TEXT = (text) => [{ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }];
const ask = (extra = {}) => ai.streamClaude({ userId: null, kind: 'estimate', label: 'Sample Job', followUp: false, system: 'Sample instructions.', messages: [{ role: 'user', content: [{ type: 'text', text: 'Hello.' }] }], ...extra });
// a stream that arrives in pieces: each piece is sent when the test says so, and `fail` drops the connection
const piped = () => { const waiting = [], ready = []; const give = (v) => (waiting.length ? waiting.shift()(v) : ready.push(v));
  return { res: { ok: true, status: 200, body: { getReader: () => ({ read: () => new Promise((ok, no) => { const next = (v) => (v.fail ? no(v.fail) : ok(v)); if (ready.length) next(ready.shift()); else waiting.push(next); }) }) } },
    send: (events) => give({ done: false, value: new TextEncoder().encode(sse(events)) }), end: () => give({ done: true }), fail: (e) => give({ fail: e }) }; };
const until = async (fn) => { for (let i = 0; i < 200; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 10)); } throw new Error('timed out waiting'); };
const quiet = async (fn) => { const real = console.error, said = []; console.error = (...a) => said.push(a.join(' ')); try { return { out: await fn(), said }; } finally { console.error = real; } };

test('the request works for models that refuse a forced tool choice, and never names a workspace, even when one is set for the reports', async () => {
  const seen = [];
  ai.setFetch(async (url, init) => { const b = JSON.parse(init.body); seen.push({ headers: init.headers, body: b });
    if (['tool', 'any'].includes(b.tool_choice?.type)) return { ok: false, status: 400, json: async () => ({ error: { type: 'invalid_request_error', message: 'tool_choice: type "tool" and "any" are not supported for this model.' } }) };
    return reply([{ type: 'tool_use', name: 'record_thing', input: { a: 'ok' } }]); });
  assert.deepEqual(await ai.callClaude({ userId: null, kind: 'receipt', prompt: 'p', tool: TOOL }), { a: 'ok' });
  assert.deepEqual(seen[0].body.tool_choice, { type: 'auto' }); assert.match(seen[0].body.system, /Answer only by calling the record_thing tool/); assert.equal(seen[0].headers['anthropic-workspace-id'], undefined);
  // the workspace setting only filters Anthropic's reports: sent with an AI call, a wrong value stopped every call ("Workspace not found")
  process.env.ANTHROPIC_WORKSPACE_ID = 'wrkspc_123'; await ai.callClaude({ userId: null, kind: 'receipt', prompt: 'p', tool: TOOL }); assert.equal(seen[1].headers['anthropic-workspace-id'], undefined); assert.equal(seen[1].headers['x-api-key'], 'test-key');
  const heads = []; ai.setFetch(async (url, init) => { heads.push(init.headers); return url.endsWith('/count_tokens') ? { ok: true, json: async () => ({ input_tokens: 7 }) } : { ok: true, status: 200, text: async () => sse([START({ input_tokens: 5, output_tokens: 1 }), END(3)]) }; });
  await ai.streamClaude({ userId: null, kind: 'estimate', system: 's', messages: [{ role: 'user', content: [{ type: 'text', text: 'Hello.' }] }] }); assert.deepEqual(await ai.countTokens({ system: 's', messages: [] }), { ok: true, tokens: 7 });
  assert.equal(heads.length, 2); for (const hd of heads) { assert.equal(hd['anthropic-workspace-id'], undefined); assert.ok(!JSON.stringify(hd).includes('wrkspc_123')); }
  delete process.env.ANTHROPIC_WORKSPACE_ID;
});

test('if the model answers in plain text it is asked once more, and both calls are counted', async () => {
  let n = 0; await q('DELETE FROM ai_usage');
  ai.setFetch(async (url, init) => { n++; const b = JSON.parse(init.body);
    if (n === 1) return reply([{ type: 'text', text: 'Here you go: …' }], { input_tokens: 100, output_tokens: 20 });
    assert.equal(b.messages.length, 3); assert.match(b.messages.at(-1).content[0].text, /Call the record_thing tool now/);
    return reply([{ type: 'tool_use', name: 'record_thing', input: { a: 'second try' } }], { input_tokens: 110, output_tokens: 8 }); });
  assert.deepEqual(await ai.callClaude({ userId: null, kind: 'bids', label: '2 email threads', prompt: 'p', tool: TOOL }), { a: 'second try' });
  const [u] = await q('SELECT kind, label, input_tokens, output_tokens FROM ai_usage'); assert.deepEqual([u.kind, u.label, u.input_tokens, u.output_tokens], ['bids', '2 email threads', 210, 28]);
});

test('if it never uses the tool, the person is told to enter the details by hand; a rejection shows what Anthropic said', async () => {
  ai.setFetch(async () => reply([{ type: 'text', text: 'no' }]));
  await assert.rejects(() => ai.callClaude({ userId: null, kind: 'receipt', prompt: 'p', tool: TOOL }), /no readable result/);
  ai.setFetch(async () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'Your credit balance is too low' } }) }));
  await assert.rejects(() => ai.callClaude({ userId: null, kind: 'receipt', prompt: 'p', tool: TOOL }), /\(400: Your credit balance is too low\)/);
});

test('a document read records the model the service says it ran, not the name in the setting', async () => {
  await q('DELETE FROM ai_usage'); process.env.ANTHROPIC_MODEL = 'sample-short-name';   // a name with no price on file that stands for a real model
  ai.setFetch(async (url, init) => { assert.equal(JSON.parse(init.body).model, 'sample-short-name'); return { ok: true, json: async () => ({ model: 'claude-sonnet-5-5-20260929', content: [{ type: 'tool_use', name: 'record_thing', input: { a: 'ok' } }], usage: { input_tokens: 1000, output_tokens: 100 } }) }; });
  await ai.callClaude({ userId: null, kind: 'receipt', prompt: 'p', tool: TOOL }); delete process.env.ANTHROPIC_MODEL;
  const [u] = await q('SELECT model, cost_usd FROM ai_usage'); assert.equal(u.model, 'claude-sonnet-5-5-20260929'); assert.equal(Number(u.cost_usd), costUsd({ model: 'claude-sonnet-5-5', input: 1000, output: 100 }));   // priced, and under the name Anthropic reports
});

test('a key made for the whole organization is named as the cause, with the remedy that works, on every kind of AI call', async () => {
  await q('DELETE FROM ai_usage'); const plain = /The platform's Anthropic API key is made for the whole organization\. Replace ANTHROPIC_API_KEY on Render with a key made for one workspace \(Anthropic Console, API Keys, Create Key, Scope\)\./;
  ai.setFetch(async () => new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'This API key is not scoped to a workspace, so this request must include the anthropic-workspace-id header. Add the header, or use an API key that is scoped to a workspace.' } }), { status: 400 }));
  for (const go of [() => ai.callClaude({ userId: null, kind: 'receipt', prompt: 'p', tool: TOOL }), () => ask(), () => ai.uploadAiFile(new URL(import.meta.url).pathname, 'plans.pdf')])
    await assert.rejects(go, (e) => { assert.equal(e.status, 502); assert.match(e.message, plain); assert.ok(!/Add the header|Check the API key, credit balance/.test(e.message)); return true; });
  // any other 400 is still shown as Anthropic said it
  ai.setFetch(async () => new Response(JSON.stringify({ error: { message: 'max_tokens is too large' } }), { status: 400 })); await assert.rejects(() => ask(), /refused the request \(400: max_tokens is too large\)/);
});

// ------------------------------------------------------------------ every billed call is recorded (made-up numbers throughout)
test('a document read keeps a row for the try already paid for when the second try fails, and each try is priced on its own size', async () => {
  let n = 0; await q('DELETE FROM ai_usage');
  ai.setFetch(async () => { n++; if (n === 1) return reply([{ type: 'text', text: 'Here you go' }], { input_tokens: 100, output_tokens: 20 }); return { ok: false, status: 529, json: async () => ({ error: { type: 'overloaded_error', message: 'Overloaded' } }) }; });
  await assert.rejects(() => ai.callClaude({ userId: null, kind: 'receipt', label: 'Invoice.pdf', prompt: 'p', tool: TOOL }), /\(529: Overloaded\)/);
  let rows = await q('SELECT label, model, input_tokens, output_tokens, cost_usd FROM ai_usage'); assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].label, rows[0].input_tokens, rows[0].output_tokens, Number(rows[0].cost_usd)], ['Invoice.pdf', 100, 20, costUsd({ model: 'claude-sonnet-5-5', input: 100, output: 20 })]);
  // the second try never answers at all (the connection drops): the first try is still a row
  n = 0; await q('DELETE FROM ai_usage'); ai.setFetch(async () => { n++; if (n === 1) return reply([{ type: 'text', text: 'x' }], { input_tokens: 300, output_tokens: 40 }); throw new Error('socket hang up'); });
  await assert.rejects(() => ai.callClaude({ userId: null, kind: 'receipt', prompt: 'p', tool: TOOL }), /socket hang up/);
  rows = await q('SELECT input_tokens, output_tokens FROM ai_usage'); assert.deepEqual(rows, [{ input_tokens: 300, output_tokens: 40 }]);
  // a try that was refused outright gave no figures and is not a row
  await q('DELETE FROM ai_usage'); ai.setFetch(async () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'no' } }) }));
  await assert.rejects(() => ai.callClaude({ userId: null, kind: 'receipt', prompt: 'p', tool: TOOL })); assert.equal((await q('SELECT 1 FROM ai_usage')).length, 0);
  // two tries of 60,000 tokens each on a model whose price rises above a 100,000-token prompt: each is under the line, so neither pays the higher price
  n = 0; process.env.ANTHROPIC_MODEL = 'claude-haiku-5-5';
  ai.setFetch(async () => { n++; return n === 1 ? reply([{ type: 'text', text: 'x' }], { input_tokens: 60000, output_tokens: 1000 }) : reply([{ type: 'tool_use', name: 'record_thing', input: { a: 'ok' } }], { input_tokens: 60000, output_tokens: 1000 }); });
  await ai.callClaude({ userId: null, kind: 'receipt', prompt: 'p', tool: TOOL }); delete process.env.ANTHROPIC_MODEL;
  const [two] = await q('SELECT input_tokens, output_tokens, cost_usd FROM ai_usage'), each = costUsd({ model: 'claude-haiku-5-5', input: 60000, output: 1000 });
  assert.deepEqual([two.input_tokens, two.output_tokens], [120000, 2000]); assert.equal(Number(two.cost_usd), Math.round(each * 2 * 1e6) / 1e6);
  assert.ok(Number(two.cost_usd) < costUsd({ model: 'claude-haiku-5-5', input: 120000, output: 2000 }));   // priced as one prompt it would have been several times too high
});

test('a usage row that cannot be saved is written to the server log and never turns a paid call into an error', async () => {
  await q('DELETE FROM ai_usage'); const nobody = '00000000-0000-0000-0000-00000000dead';   // not a login: the database refuses the row
  ai.setFetch(async () => reply([{ type: 'tool_use', name: 'record_thing', input: { a: 'paid for' } }], { input_tokens: 111, output_tokens: 22 }));
  let r = await quiet(() => ai.callClaude({ userId: nobody, kind: 'receipt', prompt: 'p', tool: TOOL }));
  assert.deepEqual(r.out, { a: 'paid for' }); assert.equal(r.said.length, 1); assert.match(r.said[0], /AI usage row not saved \(receipt, claude-sonnet-5-5: 111 in, 22 out/); assert.ok(!r.said[0].includes('test-key'));
  ai.setFetch(async () => ({ ok: true, status: 200, text: async () => sse([START({ input_tokens: 500, cache_read_input_tokens: 40, cache_creation_input_tokens: 30, output_tokens: 1 }), ...TEXT('Yes.'), END(9)]) }));
  r = await quiet(() => ask({ userId: nobody }));
  assert.equal(r.out.content[0].text, 'Yes.'); assert.equal(r.out.usage.output, 9);
  assert.equal(r.said.length, 2); assert.match(r.said[0], /not saved at the start of the answer \(estimate, claude-opus-5-6: 500 in, 1 out, 40 read from memory, 30 saved to memory\)/); assert.match(r.said[1], /AI usage row not saved \(estimate, claude-opus-5-6: 500 in, 9 out/);
  assert.equal((await q('SELECT 1 FROM ai_usage')).length, 0);
});

test('a streamed answer whose first write fails is still one full row at the end; a failed completing write leaves the row marked not finished; a refused request is one row with no tokens', async () => {
  const real = console.error, said = []; console.error = (...a) => said.push(a.join(' '));
  try {
    // the row cannot be saved when the answer starts (the database refuses the person), and can by the time it ends
    await q('DELETE FROM ai_usage'); const late = '00000000-0000-0000-0000-0000000001a7'; let p = piped(); ai.setFetch(async () => p.res); let going = ask({ userId: late });
    p.send([START({ input_tokens: 500, cache_read_input_tokens: 40, cache_creation_input_tokens: 30, output_tokens: 1 }), ...TEXT('Yes.')]); await until(() => said.length);
    await q(`INSERT INTO app_users(id,email,name,role) VALUES ($1,'late@x.net','Late','Estimator')`, [late]);
    p.send([END(9)]); p.end(); await going;
    let rows = await q('SELECT label, input_tokens, output_tokens, cache_read_tokens, cost_usd FROM ai_usage'); assert.equal(rows.length, 1);
    assert.deepEqual([rows[0].label, rows[0].input_tokens, rows[0].output_tokens, rows[0].cache_read_tokens], ['Sample Job', 530, 9, 40]); assert.equal(Number(rows[0].cost_usd), costUsd({ model: 'claude-opus-5-6', input: 530, cacheWrite: 30, cacheWrite1h: 30, cacheRead: 40, output: 9 }));
    assert.equal(said.length, 1); assert.match(said[0], /not saved at the start of the answer/);
    // the row is saved at the start, and the write that completes it fails: the row stays, marked not finished, and the log says so
    await q('DELETE FROM ai_usage'); said.length = 0; p = piped(); ai.setFetch(async () => p.res); going = ask();
    p.send([START({ input_tokens: 700, output_tokens: 1 }), ...TEXT('Yes.')]); await until(async () => (await q('SELECT 1 FROM ai_usage')).length);
    await q('ALTER TABLE ai_usage RENAME COLUMN output_tokens TO output_tokens_x');
    try { p.send([END(9)]); p.end(); assert.equal((await going).usage.output, 9); } finally { await q('ALTER TABLE ai_usage RENAME COLUMN output_tokens_x TO output_tokens'); }
    rows = await q('SELECT label, input_tokens, output_tokens FROM ai_usage'); assert.deepEqual(rows, [{ label: 'Sample Job' + ai.NOT_FINISHED, input_tokens: 700, output_tokens: 1 }]);
    assert.equal(said.length, 1); assert.match(said[0], /AI usage row not completed \(it stays marked not finished\) \(estimate, claude-opus-5-6: 700 in, 9 out/);
    // a request the service refuses before any answer: the person is told it is busy, and there is exactly one row, with no tokens
    await q('DELETE FROM ai_usage'); said.length = 0; ai.setFetch(async () => ({ ok: false, status: 529, json: async () => ({ error: { type: 'overloaded_error', message: 'Overloaded' } }) }));
    await assert.rejects(() => ask(), (e) => e.status === 503 && /busy right now \(529\)/.test(e.message));
    rows = await q('SELECT label, input_tokens, output_tokens FROM ai_usage'); assert.deepEqual(rows, [{ label: 'Sample Job', input_tokens: null, output_tokens: null }]); assert.equal(said.length, 0);
  } finally { console.error = real; }
});

test('a streamed answer has its row as soon as it starts, so a restart or deploy keeps the input side; the row is completed when the answer ends', async () => {
  await q('DELETE FROM ai_usage'); const p = piped(); ai.setFetch(async () => p.res);
  const going = ask();
  p.send([START({ input_tokens: 1000, cache_read_input_tokens: 4000, cache_creation_input_tokens: 50000, cache_creation: { ephemeral_5m_input_tokens: 20000, ephemeral_1h_input_tokens: 30000 }, output_tokens: 1 }), ...TEXT('Working on it')]);
  // nothing has ended yet: this is all the database would hold if the server stopped now
  const [early] = await until(async () => { const r = await q('SELECT * FROM ai_usage'); return r.length ? r : null; });
  assert.deepEqual([early.model, early.input_tokens, early.cache_read_tokens, early.cache_write_tokens, early.cache_write_1h_tokens, early.output_tokens, early.follow_up], ['claude-opus-5-6', 51000, 4000, 50000, 30000, 1, false]);
  assert.equal(early.label, 'Sample Job' + ai.NOT_FINISHED); assert.equal(Number(early.cost_usd), costUsd({ model: 'claude-opus-5-6', input: 51000, cacheWrite: 50000, cacheWrite1h: 30000, cacheRead: 4000, output: 1 }));
  p.send([END(700)]); p.end(); const r = await going;
  const rows = await q('SELECT * FROM ai_usage'); assert.equal(rows.length, 1); assert.equal(rows[0].id, early.id);   // one row per request, the same row
  assert.deepEqual([rows[0].label, rows[0].output_tokens, rows[0].input_tokens, rows[0].cache_write_1h_tokens], ['Sample Job', 700, 51000, 30000]);
  assert.equal(Number(rows[0].cost_usd), r.usage.cost); assert.equal(r.usage.cost, costUsd({ model: 'claude-opus-5-6', input: 51000, cacheWrite: 50000, cacheWrite1h: 30000, cacheRead: 4000, output: 700 })); assert.equal(r.usage.outputEstimated, undefined);
});

test('an answer cut before the final count has its output estimated from the text received, and the row says so', async () => {
  await q('DELETE FROM ai_usage'); const text = 'A'.repeat(7000);   // 7,000 characters received: about 2,000 tokens
  let p = piped(); ai.setFetch(async () => p.res); let going = ask(); going.catch(() => {});
  p.send([START({ input_tokens: 1000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 1 }), ...TEXT(text)]); p.fail(new Error('terminated'));
  await assert.rejects(going, /terminated/);
  let rows = await q('SELECT label, input_tokens, output_tokens, cost_usd FROM ai_usage'); assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].label, rows[0].input_tokens, rows[0].output_tokens], ['Sample Job' + ai.CUT_SHORT, 1000, 2000]); assert.equal(Number(rows[0].cost_usd), costUsd({ model: 'claude-opus-5-6', input: 1000, output: 2000 }));
  // the service itself stops part way (an error in the stream): the same estimate and the same mark, also with no label
  await q('DELETE FROM ai_usage'); ai.setFetch(async () => ({ ok: true, status: 200, text: async () => sse([START({ input_tokens: 10, output_tokens: 1 }), ...TEXT('B'.repeat(35)), { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }]) }));
  await assert.rejects(() => ask({ label: null }), /stopped part way \(Overloaded\)/);
  rows = await q('SELECT label, output_tokens FROM ai_usage'); assert.deepEqual(rows, [{ label: ai.CUT_SHORT.trim(), output_tokens: 10 }]);
  // the estimate never goes above the most the request allowed: 7,000 characters would be 2,000 tokens, and this request allowed 1,000
  await q('DELETE FROM ai_usage'); p = piped(); ai.setFetch(async () => p.res); going = ask({ maxTokens: 1000 }); going.catch(() => {});
  p.send([START({ input_tokens: 1000, output_tokens: 1 }), ...TEXT(text)]); p.fail(new Error('terminated')); await assert.rejects(going, /terminated/);
  rows = await q('SELECT label, output_tokens FROM ai_usage'); assert.deepEqual(rows, [{ label: 'Sample Job' + ai.CUT_SHORT, output_tokens: 1000 }]);
  // an answer that ended properly is never marked, however short
  await q('DELETE FROM ai_usage'); ai.setFetch(async () => ({ ok: true, status: 200, text: async () => sse([START({ input_tokens: 10, output_tokens: 1 }), ...TEXT('Yes.'), END(4)]) }));
  await ask(); rows = await q('SELECT label, output_tokens FROM ai_usage'); assert.deepEqual(rows, [{ label: 'Sample Job', output_tokens: 4 }]);
});
