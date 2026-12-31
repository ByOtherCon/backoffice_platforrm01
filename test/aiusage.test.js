import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const ai = await import('../server/ai.js'); const { costUsd, priceFor } = await import('../server/aiPrices.js'); const aiu = await import('../server/aiUsage.js');

let base, owner, sub, est, ids = {};
before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, n, r] of [['owner@x.net', 'Benny', 'Super Admin'], ['sub@x.net', 'Sub', 'Sub Admin'], ['est@x.net', 'Juliana', 'Estimator']]) ids[e] = (await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4) RETURNING id', [e, n, r, h]))[0].id;
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
});
after(async () => { server.close(); await pool.end(); });
async function call(method, path, body, cookie) {
  const res = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); return { status: res.status, body: t ? JSON.parse(t) : null };
}
const login = async (email) => { const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) }); return r.headers.get('set-cookie').split(';')[0]; };
const use = (who, kind, i, o, label = null, ago = '0 days') => q(`INSERT INTO ai_usage(user_id,kind,label,model,input_tokens,output_tokens,created_at) VALUES ($1,$2,$3,'claude-sonnet-5-5',$4,$5, now() - $6::interval)`, [who ? ids[who] : null, kind, label, i, o, ago]);

test('only the Super Admin sees AI spending', async () => {
  owner = await login('owner@x.net'); sub = await login('sub@x.net'); est = await login('est@x.net');
  assert.equal((await call('GET', '/api/ai/report', null, sub)).status, 403); assert.equal((await call('GET', '/api/ai/report', null, est)).status, 403); assert.equal((await call('GET', '/api/ai/report')).status, 401);
  assert.equal((await call('GET', '/api/ai/billed', null, sub)).status, 403); assert.equal((await call('PUT', '/api/settings/ai', { inputPerM: 3 }, owner)).status, 404);   // no prices or cap to set any more
  assert.equal((await call('POST', '/api/reports/run', { source: 'ai_usage' }, sub)).status, 403);
});

test('usage is read by person, by task and by day, with the scheduled refresh named as such', async () => {
  await use('est@x.net', 'receipt', 1000, 200, null, '1 day'); await use('est@x.net', 'proposal', 5000, 800, 'Proposal.pdf', '2 days'); await use('owner@x.net', 'takeoff', 40000, 6000, 'plans.pdf', '3 days');
  await use(null, 'bids', 20000, 3000, '4 email threads', '0 days'); await use('est@x.net', 'receipt', 2000, 300, null, '40 days');
  const r = (await call('GET', '/api/ai/report?days=30', null, owner)).body;
  assert.deepEqual([r.total.calls, r.total.input, r.total.output, r.total.tokens], [4, 66000, 10000, 76000]);                       // the 40-day-old call is outside the window
  assert.deepEqual(r.byUser.map((u) => [u.who, u.tokens]), [['Benny', 46000], ['Automatic (scheduled)', 23000], ['Juliana', 7000]]);
  assert.deepEqual(r.byTask.map((t) => [t.task, t.calls]), [['Plan takeoff', 1], ['Gmail bid emails', 1], ['Proposal PDFs', 1], ['Receipts and invoices', 1]]);
  assert.ok(r.byUserTask.some((x) => x.who === 'Juliana' && x.task === 'Proposal PDFs' && x.tokens === 5800)); assert.equal(r.byDay.length, 4);
  assert.deepEqual(r.recent.slice(0, 2).map((x) => [x.who, x.label]), [['Automatic (scheduled)', '4 email threads'], ['Juliana', null]]); assert.equal(r.byMonth.reduce((n, m) => n + m.calls, 0), 5);
  assert.equal((await call('GET', '/api/ai/report?days=7', null, owner)).body.days, 7); assert.equal((await call('GET', '/api/ai/report?days=999', null, owner)).body.days, 30);
});

test('each call is priced from list prices as it is made, cache reads and writes at their own prices; there is no cap', async () => {
  assert.equal(priceFor('claude-opus-5-6').input, 4); assert.equal(priceFor('claude-opus-5').input, 5); assert.equal(priceFor('global.anthropic.claude-sonnet-5-5').output, 10); assert.equal(priceFor('gpt-9'), null);
  // 10,000 plain input + 90,000 cache write at $5 + 400,000 cache read at $0.20 + 5,000 out at $20 = 0.04 + 0.45 + 0.08 + 0.10
  assert.equal(costUsd({ model: 'claude-opus-5-6', input: 100000, cacheWrite: 90000, cacheRead: 400000, output: 5000 }), 0.67);
  assert.equal(costUsd({ model: 'claude-sonnet-5-5', input: 66000, output: 10000 }), 0.232); assert.equal(costUsd({ model: 'unknown-model', input: 5 }), null);
  await q(`INSERT INTO ai_usage(user_id,kind,model,input_tokens,output_tokens,cost_usd) VALUES ($1,'estimate','claude-opus-5-6',100000,5000,0.67)`, [ids['owner@x.net']]);
  const r = (await call('GET', '/api/ai/report', null, owner)).body;
  assert.equal(r.byUser[0].who, 'Benny'); assert.equal(r.byUser[0].cost, 0.67); assert.equal(r.total.unpriced, 4); assert.ok(r.month.cost >= 0.67); assert.equal(r.month.cap, undefined);
  assert.ok(r.prices.some((p) => p.model === 'claude-opus-5-6' && p.cacheWrite === 5)); assert.equal(r.billingConnected, false);
  const u = (await call('GET', '/api/ai/usage', null, owner)).body; assert.equal(u.cap, undefined); assert.ok(u.cost >= 0.67);
  const su = (await call('GET', '/api/ai/usage', null, sub)).body; assert.ok(su.tokens > 0); assert.equal(su.cost, undefined);   // a Sub Admin sees the tokens, not the dollars
  // the cap that the migration removed is not read again, even if an old setting is still stored
  await q(`INSERT INTO app_settings(key,value) VALUES ('ai','{"monthlyTokenCap":1}') ON CONFLICT (key) DO UPDATE SET value='{"monthlyTokenCap":1}'`);
  let sent = 0; ai.setFetch(async () => { sent++; return new Response(JSON.stringify({ content: [{ type: 'tool_use', name: 'record_receipt', input: { merchant: 'X', number: null, date: null, subtotal: 1, tax: 0, total: 1, paid: true, jobHint: null, lines: [{ description: 'a', quantity: 1, amount: 1, kind: 'Materials' }], warnings: [] } }], usage: { input_tokens: 10, output_tokens: 5 } }), { status: 200 }); });
  process.env.ANTHROPIC_API_KEY = 'test-key'; const rec = await ai.readReceipt(ids['owner@x.net'], Buffer.from('%PDF-1.4'), 'application/pdf'); delete process.env.ANTHROPIC_API_KEY;
  assert.equal(rec.merchant, 'X'); assert.equal(sent, 1);
  const [row] = await q(`SELECT cost_usd FROM ai_usage WHERE kind='receipt' ORDER BY created_at DESC LIMIT 1`); assert.equal(Number(row.cost_usd), costUsd({ model: 'claude-sonnet-5-5', input: 10, output: 5 }));
});

test('the monthly bill: the platform figure always, and what Anthropic billed once an Admin API key is on the server', async () => {
  let r = (await call('GET', '/api/ai/billed', null, owner)).body; assert.equal(r.connected, false); assert.equal(r.billed, null); assert.ok(r.estimate.total >= 0.67);
  assert.equal((await call('GET', '/api/ai/billed?month=2999-01', null, owner)).status, 400);
  process.env.ANTHROPIC_ADMIN_KEY = 'admin-test'; const seen = []; const today = new Date().toISOString().slice(0, 10);
  ai.setFetch(async (url, opt) => { seen.push({ url, opt }); const u = new URL(url);
    if (u.searchParams.get('time_bucket_width') === '1d') return new Response(JSON.stringify({ data: [{ starting_at: today + 'T00:00:00Z', ending_at: 'x', group: {}, cost: { amount: '12345.000000', currency: 'USD' } }], has_more: false, next_page: null, data_refreshed_at: today + 'T10:00:00Z' }), { status: 200 });
    return new Response(JSON.stringify({ data: [{ group: { model: 'claude-opus-5-6' }, cost: { amount: '12000.000000' } }, { group: { model: null }, cost: { amount: '345.000000' } }], has_more: false, data_refreshed_at: today + 'T10:00:00Z' }), { status: 200 }); });
  r = (await call('GET', '/api/ai/billed', null, owner)).body;
  assert.equal(r.billed, 123.45); assert.equal(r.scope, 'organization'); assert.deepEqual(r.byModel.map((m) => m.model), ['claude-opus-5-6', 'Other (search, tools)']); assert.ok(r.days.some((d) => d.day === today && d.billed === 123.45));
  const h1 = seen[0].opt.headers; assert.equal(h1['x-api-key'], 'admin-test'); assert.equal(h1['anthropic-beta'], 'analytics-usage-cost-2026-08-24'); assert.ok(seen[0].url.startsWith('https://api.anthropic.com/v1/organizations/analytics/cost?'));
  const n = seen.length; await call('GET', '/api/ai/billed', null, owner); assert.equal(seen.length, n);   // asked again within 10 minutes: from memory, Anthropic is not asked again
  // a wrong key says so instead of failing the page
  aiu.clearBillCache(); ai.setFetch(async () => new Response(JSON.stringify({ error: { type: 'authentication_error', message: 'invalid x-api-key' } }), { status: 401 }));
  r = (await call('GET', '/api/ai/billed', null, owner)).body; assert.match(r.error, /401: invalid x-api-key.*ANTHROPIC_ADMIN_KEY/); assert.equal(r.billed, null); assert.ok(r.estimate.total > 0);
  delete process.env.ANTHROPIC_ADMIN_KEY; aiu.clearBillCache();
});

test('the Reports page can filter and export the same usage', async () => {
  assert.ok((await call('GET', '/api/reports/sources', null, owner)).body.sources.some((s) => s.id === 'ai_usage'));
  const rows = (await call('POST', '/api/reports/run', { source: 'ai_usage' }, owner)).body.rows; assert.equal(rows.length, 7); assert.ok(rows.every((x) => x.totalTokens > 0)); assert.ok(rows.some((x) => x.person === 'Automatic (scheduled)'));
});

test('memory: saving for one hour is priced at twice the input price, and the report shows what was read from memory, saved to it, the cold starts and what the memory saved', async () => {
  // 10,000 plain input + 90,000 saved for one hour at $8 + 400,000 read at $0.20 + 5,000 out at $20 = 0.04 + 0.72 + 0.08 + 0.10
  assert.equal(costUsd({ model: 'claude-opus-5-6', input: 100000, cacheWrite: 90000, cacheWrite1h: 90000, cacheRead: 400000, output: 5000 }), 0.94);
  // a call that saved some for five minutes and some for one hour: 10,000 plain + 40,000 at $5 + 50,000 at $8
  assert.equal(costUsd({ model: 'claude-opus-5-6', input: 100000, cacheWrite: 90000, cacheWrite1h: 50000 }), 0.64);
  assert.equal(costUsd({ model: 'claude-opus-5-6', input: 100000, cacheWrite: 90000 }), 0.49);   // rows from before the change: all five-minute saves
  assert.equal(ai.CHAT_MEMORY_LIFE, '1h'); assert.deepEqual(ai.chatMemoryMark(), { type: 'ephemeral', ttl: '1h' });
  // the AI service splits what was saved by how long it is kept; without the split, everything was saved at the life asked for
  const sse = (usage) => [{ type: 'message_start', message: { model: 'claude-opus-5-6', usage } }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Yes.' } }, { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 100 } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join('');
  const sent = []; let reply = null; ai.setFetch(async (url, init) => { sent.push({ url, init }); return { ok: true, status: 200, text: async () => reply }; }); process.env.ANTHROPIC_API_KEY = 'test-key';
  const ask = (followUp) => ai.streamClaude({ userId: ids['sub@x.net'], kind: 'estimate', label: 'Sample Job', followUp, system: 'Sample instructions.', messages: [{ role: 'user', content: [{ type: 'text', text: 'Hello.' }] }] });
  reply = sse({ input_tokens: 1000, cache_read_input_tokens: 0, cache_creation_input_tokens: 50000, cache_creation: { ephemeral_5m_input_tokens: 20000, ephemeral_1h_input_tokens: 30000 }, output_tokens: 1 });
  let r = await ask(false); assert.deepEqual([r.usage.cacheWrite, r.usage.cacheWrite1h], [50000, 30000]); assert.equal(r.usage.cost, costUsd({ model: 'claude-opus-5-6', input: 51000, cacheWrite: 50000, cacheWrite1h: 30000, output: 100 }));
  const body = JSON.parse(sent[0].init.body); assert.deepEqual(body.system[0].cache_control, { type: 'ephemeral', ttl: '1h' }); assert.equal(sent[0].init.headers['anthropic-beta'], 'thinking-binding-controls-2026-08-01');   // one hour needs no header of its own
  reply = sse({ input_tokens: 1000, cache_read_input_tokens: 0, cache_creation_input_tokens: 50000, output_tokens: 1 });
  r = await ask(true); assert.equal(r.usage.cacheWrite1h, 50000);                                                                  // a later message that read nothing from memory: a cold start
  reply = sse({ input_tokens: 1000, cache_read_input_tokens: 4000, cache_creation_input_tokens: 50000, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 50000 }, output_tokens: 1 });
  await ask(true);                                                                                                                  // only the instructions were still in memory: a cold start too
  reply = sse({ input_tokens: 1000, cache_read_input_tokens: 60000, cache_creation_input_tokens: 2000, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 2000 }, output_tokens: 1 });
  await ask(true);                                                                                                                  // the plans were read from memory: not a cold start
  reply = sse({ input_tokens: 1000, cache_read_input_tokens: 5000, cache_creation_input_tokens: 50000, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 50000 }, output_tokens: 1 });
  await ask(true);                                                                                                                  // read a tenth of what it saved: the plans were still paid for again, a cold start
  delete process.env.ANTHROPIC_API_KEY;
  const rows = await q(`SELECT input_tokens, cache_read_tokens, cache_write_tokens, cache_write_1h_tokens, follow_up, cost_usd FROM ai_usage WHERE user_id=$1 ORDER BY created_at`, [ids['sub@x.net']]);
  assert.deepEqual(rows.map((x) => [x.input_tokens, x.cache_read_tokens, x.cache_write_tokens, x.cache_write_1h_tokens, x.follow_up]), [[51000, null, 50000, 30000, false], [51000, null, 50000, 50000, true], [51000, 4000, 50000, 50000, true], [3000, 60000, 2000, 2000, true], [51000, 5000, 50000, 50000, true]]);
  assert.equal(Number(rows[1].cost_usd), 0.406);   // 1,000 plain at $4 + 50,000 at $8 + 100 out at $20
  // a call from before the change (which message it was is not known) and one that is not the estimating chat are never cold starts
  await q(`INSERT INTO ai_usage(user_id,kind,model,input_tokens,output_tokens,cache_write_tokens) VALUES ($1,'estimate','claude-opus-5-6',50000,10,50000), ($1,'takeoff','claude-opus-5-6',50000,10,NULL)`, [ids['sub@x.net']]);
  const rep = (await call('GET', '/api/ai/report', null, owner)).body, me = rep.byUser.find((u) => u.who === 'Sub'), day = rep.byDay.at(-1);
  assert.deepEqual([me.calls, me.memoryRead, me.memoryWritten, me.coldStarts, me.memorySavings], [7, 69000, 252000, 3, 0.26]);   // 69,000 read from memory at $4.00 less $0.20 a million
  assert.deepEqual([day.memoryRead, day.memoryWritten, day.coldStarts, day.memorySavings], [69000, 252000, 3, 0.26]);
  assert.deepEqual([rep.total.memoryRead, rep.total.coldStarts, rep.total.memorySavings], [69000, 3, 0.26]);
  const other = rep.byUser.find((u) => u.who === 'Juliana'); assert.deepEqual([other.memoryRead, other.memoryWritten, other.coldStarts, other.memorySavings], [0, 0, 0, 0]);
  const price = rep.prices.find((p) => p.model === 'claude-opus-5-6'); assert.deepEqual([price.cacheRead, price.cacheWrite, price.cacheWrite1h], [0.2, 5, 8]);
});
