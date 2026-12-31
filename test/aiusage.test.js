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
  // a later version of a family is not priced at the family's older price: it has no price on file until its own row is added
  for (const m of ['claude-fable-5-3', 'claude-opus-5-7', 'claude-sonnet-5-7-20270101', 'claude-opus-5-7@20270101']) { assert.equal(priceFor(m), null); assert.equal(costUsd({ model: m, input: 1000 }), null); }
  // a date or a cloud suffix after a model that has a price is still that model
  assert.equal(priceFor('claude-opus-5-6-20260901').id, 'claude-opus-5-6'); assert.equal(priceFor('claude-haiku-4-5-20251001').id, 'claude-haiku-4-5'); assert.equal(priceFor('us.anthropic.claude-opus-5-6-20260901-v1:0').id, 'claude-opus-5-6'); assert.equal(priceFor('claude-opus-5@20260101').id, 'claude-opus-5'); assert.equal(priceFor('claude-fable-5-20260101').id, 'claude-fable-5');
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

// Anthropic's two reports, made up, through the fetch seam (never the network). `usage` rows are tokens by day and model, `cost` rows
// dollars by day and model, `keys` the month's dollars by API key. `pageAfter` cuts the usage report into two pages.
const J = (o, status = 200) => new Response(JSON.stringify(o), { status });
const uRow = (day, model, [plain, w5, w1, read, out]) => ({ starting_at: day + 'T00:00:00Z', ending_at: 'x', group: { model }, usage: { uncached_input_tokens: plain, cache_creation: { ephemeral_5m_input_tokens: w5, ephemeral_1h_input_tokens: w1 }, cache_read_input_tokens: read, output_tokens: out, requests: 1 } });
const cRow = (day, model, list, billedAmt = list) => ({ starting_at: day + 'T00:00:00Z', ending_at: 'x', group: { model }, cost: { currency: 'USD', amount: (billedAmt * 100).toFixed(6), list_amount: (list * 100).toFixed(6), requests: 1 } });
function anthropic({ usage = [], cost = [], keys = [], refreshed, pageAfter = null }) {
  const seen = [];
  ai.setFetch(async (url, opt) => { seen.push({ url, opt }); const u = new URL(url), page = (data, more) => J({ data, has_more: !!more, next_page: more || null, data_refreshed_at: refreshed });
    if (u.pathname.endsWith('/usage')) return pageAfter == null ? page(usage) : u.searchParams.get('page') === 'p2' ? page(usage.slice(pageAfter)) : page(usage.slice(0, pageAfter), 'p2');
    return u.searchParams.get('time_bucket_width') ? page(cost) : page(keys); });
  return seen;
}
const ago = (n) => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - n, 1)).toISOString().slice(0, 7); };   // the UTC month n months back

test('the monthly bill: the platform figure always, and Anthropic\'s list and billed amounts once an Admin API key is on the server', async () => {
  let r = (await call('GET', '/api/ai/billed', null, owner)).body; assert.equal(r.connected, false); assert.equal(r.billed, null); assert.ok(r.estimate.total >= 0.67);
  assert.ok(r.rows.length && r.rows.every((x) => x.result === null && x.anthropic === null && x.diff === null));   // the platform's own count is shown without Anthropic
  assert.equal((await call('GET', '/api/ai/billed?month=2999-01', null, owner)).status, 400);
  process.env.ANTHROPIC_ADMIN_KEY = 'admin-test'; const today = new Date().toISOString().slice(0, 10);
  const seen = anthropic({ cost: [cRow(today, 'claude-opus-5-6', 120, 100), cRow(today, null, 3.45)], usage: [uRow(today, 'claude-opus-5-6', [1, 0, 0, 0, 1])], keys: [{ group: { api_key_id: 'apikey_made_up' }, cost: { amount: '10000.000000', list_amount: '12000.000000' } }, { group: { api_key_id: null }, cost: { amount: '345.000000', list_amount: '345.000000' } }], refreshed: today + 'T10:00:00Z' });
  r = (await call('GET', '/api/ai/billed', null, owner)).body;
  assert.deepEqual([r.billedList, r.billed, r.discount], [123.45, 103.45, 20]); assert.equal(r.scope, 'organization'); assert.deepEqual(r.byModel.map((m) => [m.model, m.list, m.billed]), [['claude-opus-5-6', 120, 100], ['Other (search, tools)', 3.45, 3.45]]);
  assert.deepEqual(r.byKey, [{ id: 'apikey_made_up', list: 120, billed: 100 }, { id: null, list: 3.45, billed: 3.45 }]);   // the split by API key shows use that is not the platform's
  const d = r.days.find((x) => x.day === today); assert.deepEqual([d.list, d.billed, d.result, d.diff], [123.45, 103.45, 'notIn', null]);   // Anthropic is only current to 10:00 today: today is not compared yet
  assert.equal(seen.length, 3); assert.deepEqual(seen.map((x) => new URL(x.url).pathname).sort(), ['/v1/organizations/analytics/cost', '/v1/organizations/analytics/cost', '/v1/organizations/analytics/usage']);
  for (const x of seen) { const hd = x.opt.headers, u = new URL(x.url); assert.equal(hd['x-api-key'], 'admin-test'); assert.equal(hd['anthropic-beta'], 'analytics-usage-cost-2026-08-24'); assert.equal(u.host, 'api.anthropic.com'); assert.equal(u.searchParams.get('workspace_ids[]'), null); assert.equal(u.searchParams.get('starting_at'), today.slice(0, 7) + '-01T00:00:00.000Z'); }
  assert.ok(seen.some((x) => { const u = new URL(x.url); return u.pathname.endsWith('/usage') && u.searchParams.get('time_bucket_width') === '1d' && u.searchParams.get('group_by[]') === 'model'; })); assert.ok(seen.some((x) => new URL(x.url).searchParams.get('group_by[]') === 'api_key_id'));
  assert.ok(!JSON.stringify(r).includes('admin-test'));   // the Admin key never reaches the browser
  const n = seen.length; await call('GET', '/api/ai/billed', null, owner); assert.equal(seen.length, n);   // asked again within 10 minutes: from memory, Anthropic is not asked again
  // a refused key says so instead of failing the page; anything else Anthropic refuses is shown as Anthropic said it, without blaming the key
  aiu.clearBillCache(); ai.setFetch(async () => J({ error: { type: 'authentication_error', message: 'invalid x-api-key' } }, 401));
  r = (await call('GET', '/api/ai/billed', null, owner)).body; assert.match(r.error, /401: invalid x-api-key.*ANTHROPIC_ADMIN_KEY/); assert.equal(r.billed, null); assert.ok(r.estimate.total > 0); assert.ok(r.rows.length);
  aiu.clearBillCache(); ai.setFetch(async () => J({ error: { type: 'permission_error', message: 'not an admin key' } }, 403)); assert.match((await aiu.billed()).error, /403: not an admin key.*ANTHROPIC_ADMIN_KEY/);
  aiu.clearBillCache(); ai.setFetch(async () => J({ error: { type: 'invalid_request_error', message: 'ending_at must be after starting_at' } }, 400));
  r = await aiu.billed(); assert.match(r.error, /^Anthropic would not send its report \(400: ending_at must be after starting_at\)\.$/); assert.ok(!/ADMIN_KEY/.test(r.error));
  aiu.clearBillCache(); ai.setFetch(async () => J({ error: { type: 'rate_limit_error', message: 'slow down' } }, 429)); r = await aiu.billed(); assert.match(r.error, /429: slow down.*try again in a minute/); assert.ok(!/ADMIN_KEY/.test(r.error));
  aiu.clearBillCache(); ai.setFetch(async () => { throw new Error('getaddrinfo ENOTFOUND'); }); r = await aiu.billed(); assert.equal(r.error, 'Anthropic could not be reached for its report. Try again in a few minutes.');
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

// ------------------------------------------------------------------ one month rule (UTC) and the check against Anthropic
const put = (when, model, { input = 0, out = 0, read = null, write = null, write1h = null, cost, label = null } = {}) => q(`INSERT INTO ai_usage(user_id,kind,label,model,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,cache_write_1h_tokens,cost_usd,created_at) VALUES ($1,'estimate',$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
  [ids['owner@x.net'], label, model, input, out, read, write, write1h, cost === undefined ? costUsd({ model, input, output: out, cacheRead: read || 0, cacheWrite: write || 0, cacheWrite1h: write1h || 0 }) : cost, when.length === 10 ? when + 'T12:00:00Z' : when]);
const OPUS = 'claude-opus-5-6';

test('one month rule: a call at 11:30 pm Eastern on the last day of a month is in the next month everywhere, the way Anthropic bills (UTC)', async () => {
  // Nov 30, 2026 at 11:30 pm Eastern is Dec 1, 2026 at 04:30 UTC
  const month = async (k) => { const rep = (await call('GET', '/api/ai/report?days=365', null, owner)).body, b = await aiu.billed(k); return { byMonth: rep.byMonth.find((x) => x.month === k)?.calls ?? 0, bill: b.estimate.calls, rep, b }; };
  const nov0 = await month('2026-11'), dec0 = await month('2026-12');
  await put('2026-11-30T23:30:00-05:00', OPUS, { input: 250000, out: 0, label: 'Last evening of November' });   // $1.00
  const nov = await month('2026-11'), dec = await month('2026-12');
  assert.deepEqual([nov.byMonth - nov0.byMonth, nov.bill - nov0.bill], [0, 0]); assert.deepEqual([dec.byMonth - dec0.byMonth, dec.bill - dec0.bill], [1, 1]);   // November gained nothing, December gained the call
  assert.ok(dec.rep.byDay.some((x) => x.day === '2026-12-01')); assert.ok(!dec.rep.byDay.some((x) => x.day === '2026-11-30')); assert.ok(!nov.b.days.some((x) => x.day === '2026-11-30'));
  assert.ok(dec.b.days.some((x) => x.day === '2026-12-01' && x.estimate === 1)); assert.ok(dec.b.rows.some((x) => x.day === '2026-12-01' && x.platform.plain === 250000));
  assert.ok((await call('POST', '/api/reports/run', { source: 'ai_usage' }, owner)).body.rows.some((x) => x.detail === 'Last evening of November' && String(x.date).slice(0, 10) === '2026-12-01'));
  // "this month" starts at midnight UTC on the 1st on every figure: a call 30 minutes after it (still the evening before in Florida) counts
  const first = new Date(); first.setUTCDate(1); first.setUTCHours(0, 30, 0, 0);
  const before = [(await aiu.report()).month, await ai.usageThisMonth(), (await aiu.billed()).estimate];
  await put(first.toISOString(), OPUS, { input: 500000, out: 0 });   // $2.00
  const after = [(await aiu.report()).month, await ai.usageThisMonth(), (await aiu.billed()).estimate];
  for (const i of [0, 1, 2]) assert.equal(after[i].calls - before[i].calls, 1);
  assert.equal(Math.round((after[0].cost - before[0].cost) * 100), 200); assert.equal(Math.round((after[1].cost - before[1].cost) * 100), 200); assert.equal(Math.round((after[2].total - before[2].total) * 100), 200);
  // the three "this month" figures are the same month: the same calls and the same dollars
  assert.deepEqual([after[0].calls, after[1].calls], [after[2].calls, after[2].calls]); assert.deepEqual([after[0].cost, after[1].cost], [after[2].total, after[2].total]);
  // and a month's total is the sum of its days, which are the sum of their models
  const b = await aiu.billed(); assert.equal(Math.round(b.days.reduce((n, x) => n + x.calls, 0)), b.estimate.calls); assert.ok(Math.abs(b.days.reduce((n, x) => n + x.estimate, 0) - b.estimate.total) < 0.01 * b.days.length);
});

test('every month since the first recorded call can be reached, not only the last 12', async () => {
  await put('2025-10-15', 'claude-sonnet-5-5', { input: 1000, out: 100, label: 'Fourteen months back' });
  const rep = (await call('GET', '/api/ai/report', null, owner)).body; assert.equal(rep.byMonth[0].month, '2025-10'); assert.equal(rep.byMonth[0].calls, 1);
  let r = (await call('GET', '/api/ai/billed?month=2025-10', null, owner)).body;
  assert.deepEqual([r.estimate.calls, r.days.length], [1, 1]); assert.ok(r.months.length > 12); assert.equal(r.months.at(-1), '2025-10'); assert.equal(r.months[0], new Date().toISOString().slice(0, 7));
  assert.equal(new Set(r.months).size, r.months.length); for (let i = 1; i < r.months.length; i++) assert.ok(r.months[i] < r.months[i - 1]);   // newest first, no month missing or twice
  assert.equal(r.months.length, (Number(r.months[0].slice(0, 4)) - 2025) * 12 + Number(r.months[0].slice(5)) - 10 + 1);
  // a month Anthropic cannot report (before January 2026, or more than 365 days back) says so plainly and Anthropic is not asked
  process.env.ANTHROPIC_ADMIN_KEY = 'admin-test'; const seen = anthropic({});
  r = (await call('GET', '/api/ai/billed?month=2025-10', null, owner)).body;
  assert.match(r.unavailable, /Anthropic cannot report this month: its reports start on January 1, 2026 and reach back 365 days/); assert.equal(r.error, null); assert.equal(r.billed, null); assert.equal(r.estimate.calls, 1); assert.equal(seen.length, 0);
  delete process.env.ANTHROPIC_ADMIN_KEY; aiu.clearBillCache();
});

test('check against Anthropic: per day and model, each kind of token beside Anthropic\'s, with the difference and the most likely reason', async () => {
  const M = ago(3), d = (n) => `${M}-0${n}`;   // a past month: Anthropic has reported every day of it
  await put(d(1), OPUS, { input: 51000, out: 100, read: 4000, write: 50000, write1h: 30000 });   // 1,000 plain, 20,000 saved 5 minutes, 30,000 saved 1 hour, 4,000 read: $0.3468
  await put(d(1), 'claude-sonnet-5-5', { input: 500, out: 5 });
  await put(d(2), OPUS, { input: 1000, out: 50 });                                               // Anthropic will show three times as much: other use of the account
  await put(d(3), OPUS, { input: 1000, out: 500, label: 'Sample Job' + ai.CUT_SHORT });          // an estimated output
  await put(d(4), 'claude-next-9', { input: 2000, out: 10, cost: null });                        // a model with no price on file
  await put(d(5), OPUS, { input: 1000000, out: 0 });                                             // $4.00; Anthropic will say $4.01
  await put(d(6), OPUS, { input: 30000, out: 10, read: 100, write: 20000, write1h: 5000 });      // 10,000 plain, 15,000 and 5,000 saved, 100 read
  await put(d(7), OPUS, { input: 1000, out: 10 });                                               // Anthropic will have nothing for it
  process.env.ANTHROPIC_ADMIN_KEY = 'admin-test'; process.env.ANTHROPIC_WORKSPACE_ID = 'wrkspc_made_up';
  const seen = anthropic({ refreshed: new Date().toISOString(), pageAfter: 3,
    usage: [uRow(d(1), 'claude-opus-5-6-20260901', [1000, 20000, 30000, 4000, 100]), uRow(d(1), 'claude-sonnet-5-5', [500, 0, 0, 0, 5]), uRow(d(2), OPUS, [3000, 0, 0, 0, 150]), uRow(d(3), OPUS, [1000, 0, 0, 0, 620]),
      uRow(d(4), 'claude-next-9', [2000, 0, 0, 0, 10]), uRow(d(5), OPUS, [1000000, 0, 0, 0, 0]), uRow(d(6), OPUS, [10000, 15005, 5007, 109, 10])],
    cost: [cRow(d(1), 'claude-opus-5-6-20260901', 0.3468), cRow(d(1), 'claude-sonnet-5-5', 0.00105), cRow(d(2), OPUS, 0.015), cRow(d(3), OPUS, 0.0164), cRow(d(4), 'claude-next-9', 0.5), cRow(d(5), OPUS, 4.01, 3.61), cRow(d(6), OPUS, 0.1553028), cRow(d(8), null, 0.3)] });
  let r = (await call('GET', '/api/ai/billed?month=' + M, null, owner)).body; const row = (day, model = OPUS) => r.rows.find((x) => x.day === day && x.model === model);
  // every page of the report is read, and the workspace filter is on every report request
  assert.equal(seen.length, 4); assert.ok(seen.some((x) => new URL(x.url).searchParams.get('page') === 'p2')); for (const x of seen) assert.equal(new URL(x.url).searchParams.get('workspace_ids[]'), 'wrkspc_made_up'); assert.equal(r.scope, 'workspace');
  // day 1: every kind agrees on both models (a dated model id from Anthropic is the same model): Matches
  let x = row(d(1)); assert.deepEqual([x.result, x.reason], ['match', null]); assert.deepEqual(x.platform, { plain: 1000, write5m: 20000, write1h: 30000, read: 4000, output: 100, cost: 0.35, calls: 1, unpriced: 0, rough: 0 });
  assert.deepEqual([x.anthropic.plain, x.anthropic.write5m, x.anthropic.write1h, x.anthropic.read, x.anthropic.output, x.anthropic.list], [1000, 20000, 30000, 4000, 100, 0.35]); assert.deepEqual(x.diff, { plain: 0, write5m: 0, write1h: 0, read: 0, output: 0, cost: 0 });
  assert.equal(row(d(1), 'claude-sonnet-5-5').result, 'match'); assert.deepEqual([r.days[0].day, r.days[0].result, r.days[0].diff], [d(1), 'match', 0]);
  // day 2: Anthropic has more plain input and more output: other use of the same account
  x = row(d(2)); assert.deepEqual([x.result, x.reason, x.diff.plain, x.diff.output, x.diff.cost], ['diff', 'other', 2000, 100, 0.01]); assert.equal(r.reasons.other, 'Other use of the same Anthropic account that is not this platform.');
  // day 3: only the output differs and the platform estimated one that day
  x = row(d(3)); assert.deepEqual([x.result, x.reason, x.diff.output, x.diff.plain, x.platform.rough], ['diff', 'cut', 120, 0, 1]); assert.match(r.reasons.cut, /cut short/);
  // day 4: the tokens agree, the dollars do not, and the call had no price on file
  x = row(d(4), 'claude-next-9'); assert.deepEqual([x.result, x.reason, x.platform.cost, x.platform.unpriced, x.diff.cost], ['diff', 'noPrice', 0, 1, 0.5]); assert.equal(r.estimate.unpriced, 1);
  // day 5: the tokens agree and the dollars are a cent apart: Matches, put down to rounding
  x = row(d(5)); assert.deepEqual([x.result, x.reason, x.diff.cost], ['match', 'rounding', 0.01]);
  // day 6: saved to memory (5 minutes and 1 hour) and read from memory each differ, and by how much
  x = row(d(6)); assert.deepEqual([x.result, x.reason, x.diff.plain, x.diff.write5m, x.diff.write1h, x.diff.read, x.diff.output], ['diff', 'other', 0, 5, 7, 9, 0]); assert.deepEqual([x.platform.plain, x.platform.write5m, x.platform.write1h, x.platform.read], [10000, 15000, 5000, 100]);
  // day 7: the platform recorded a call Anthropic does not show, long after its data should be in: no usual reason, so it says so
  x = row(d(7)); assert.deepEqual([x.result, x.reason, x.anthropic, x.diff.plain, x.diff.output], ['diff', 'unknown', null, -1000, -10]);
  // day 8: dollars at Anthropic with no call on the platform (search or tools on the account)
  x = row(d(8), 'Other (search, tools)'); assert.deepEqual([x.result, x.reason, x.platform.calls, x.diff.cost], ['diff', 'other', 0, 0.3]);
  // the month total row, and list price against list price: the discount on day 5 is shown beside it and is not part of the Difference
  assert.deepEqual(r.total.diff, { plain: 1000, write5m: 5, write1h: 7, read: 9, output: 210, cost: 0.81 }); assert.equal(r.total.platform.plain, 1000 + 500 + 1000 + 1000 + 2000 + 1000000 + 10000 + 1000);
  assert.deepEqual(r.compared, { through: d(8), days: 8, notIn: 0, platform: 4.53, list: 5.34, billed: 4.94, difference: 0.81, discount: 0.4 }); assert.deepEqual([r.estimate.total, r.billedList, r.billed, r.discount], [4.53, 5.34, 4.94, 0.4]);
  assert.deepEqual(r.days.map((y) => y.result), ['match', 'diff', 'diff', 'diff', 'match', 'diff', 'diff', 'diff']); assert.deepEqual(r.days[3].reasons, ['noPrice']);
  // asked again after a new call: Anthropic is not asked again, and the day rows are as fresh as the total above them (never an old day list under a new total)
  const n = seen.length; await put(d(1), OPUS, { input: 1000000, out: 0 });   // $4.00 more on day 1
  r = (await call('GET', '/api/ai/billed?month=' + M, null, owner)).body; assert.equal(seen.length, n);
  assert.equal(r.estimate.total, 8.53); assert.equal(r.days[0].estimate, 4.35); assert.equal(Math.round(r.days.reduce((s, y) => s + y.estimate, 0) * 100), 853); assert.equal(row(d(1)).platform.plain, 1001000);
  assert.deepEqual([row(d(1)).result, row(d(1)).diff.plain, r.compared.platform, r.compared.difference], ['diff', -1000000, 8.53, -3.19]);
  delete process.env.ANTHROPIC_ADMIN_KEY; delete process.env.ANTHROPIC_WORKSPACE_ID; aiu.clearBillCache();
});

test('days Anthropic has not reported in full are marked Not In Yet and left out of the Difference', async () => {
  process.env.ANTHROPIC_ADMIN_KEY = 'admin-test'; aiu.clearBillCache(); const today = new Date().toISOString().slice(0, 10);
  anthropic({ refreshed: today + 'T00:00:00Z' });   // Anthropic is current to the start of today (UTC): today is not in, every earlier day is
  const r = await aiu.billed(), mine = r.rows.filter((x) => x.day === today), earlier = r.days.filter((x) => x.day < today);
  assert.ok(mine.length); for (const x of mine) assert.deepEqual([x.result, x.reason, x.settled, x.diff], ['notIn', 'notIn', false, null]);
  const t = r.days.find((x) => x.day === today); assert.deepEqual([t.result, t.diff], ['notIn', null]); assert.ok(t.estimate > 0);
  for (const x of earlier) assert.notEqual(x.result, 'notIn');
  assert.equal(r.compared.days, earlier.length); assert.equal(r.compared.notIn, r.days.length - earlier.length); assert.equal(r.compared.through, earlier.at(-1)?.day ?? null);
  assert.ok(Math.abs(r.compared.platform - earlier.reduce((n, x) => n + x.estimate, 0)) < 0.01 * (earlier.length + 1));   // only the days that are in
  assert.ok(r.estimate.total >= r.compared.platform + t.estimate - 0.01); assert.match(r.reasons.notIn, /not in yet for this day: its data runs up to a day behind/);
  // the reason for a day that is in but where the platform still has more: Anthropic catching up while the day is recent, otherwise an estimated output, otherwise none of the usual ones
  const more = { plain: -500, write5m: 0, write1h: 0, read: 0, output: -20, cost: -0.01 }, calls = { calls: 1, unpriced: 0, rough: 0 };
  assert.deepEqual(aiu.judge(calls, more, true), { result: 'diff', reason: 'notIn' }); assert.deepEqual(aiu.judge(calls, more, false), { result: 'diff', reason: 'unknown' }); assert.deepEqual(aiu.judge({ ...calls, rough: 1 }, more, false), { result: 'diff', reason: 'cut' });
  assert.deepEqual(Object.keys(aiu.REASONS), ['notIn', 'other', 'cut', 'noPrice', 'rounding', 'unknown']);
  delete process.env.ANTHROPIC_ADMIN_KEY; aiu.clearBillCache();
});

test('a workspace ID Anthropic does not know (every report empty) names the setting instead of calling every day a Difference', async () => {
  const M = ago(3); process.env.ANTHROPIC_ADMIN_KEY = 'admin-test'; process.env.ANTHROPIC_WORKSPACE_ID = 'wrkspc_wrong'; aiu.clearBillCache();
  anthropic({});   // 200 with no rows and no refresh time, which is what Anthropic sends for a workspace it does not know
  let r = (await call('GET', '/api/ai/billed?month=' + M, null, owner)).body;
  assert.match(r.unavailable, /^Anthropic reports nothing for the workspace in ANTHROPIC_WORKSPACE_ID\. Check that it is the ID of the workspace the platform's API key was made in \(Anthropic Console, Settings, Workspaces\)\.$/);
  assert.equal(r.error, null); assert.equal(r.compared, null); assert.equal(r.total, null); assert.equal(r.billed, null); assert.ok(r.rows.length && r.rows.every((x) => x.result === null && x.diff === null)); assert.ok(r.days.every((x) => x.result === null)); assert.ok(r.estimate.total > 0);
  // the whole account with nothing reported is not put down to that setting: the days are judged as before
  delete process.env.ANTHROPIC_WORKSPACE_ID; aiu.clearBillCache(); r = await aiu.billed(M); assert.equal(r.unavailable, null); assert.ok(r.rows.some((x) => x.result === 'diff'));
  // and a workspace with something reported is compared as usual
  process.env.ANTHROPIC_WORKSPACE_ID = 'wrkspc_made_up'; aiu.clearBillCache(); anthropic({ cost: [cRow(M + '-02', OPUS, 0.015)] }); r = await aiu.billed(M); assert.equal(r.unavailable, null); assert.ok(r.compared);
  // a value that is not a workspace ID (a name, a pasted link) is caught before Anthropic is asked; spaces and quote marks from a paste are dropped
  process.env.ANTHROPIC_ADMIN_KEY = 'admin-test'; process.env.ANTHROPIC_WORKSPACE_ID = 'Front Office'; aiu.clearBillCache(); const seen = anthropic({}), before = seen.length; r = await aiu.billed(M);
  assert.match(r.error, /^ANTHROPIC_WORKSPACE_ID on the server is not a workspace ID, so Anthropic was not asked\./); assert.equal(seen.length, before);
  process.env.ANTHROPIC_WORKSPACE_ID = ' "wrkspc_made_up" '; assert.equal(aiu.workspaceId(), 'wrkspc_made_up');
  delete process.env.ANTHROPIC_ADMIN_KEY; delete process.env.ANTHROPIC_WORKSPACE_ID; aiu.clearBillCache();
});

test('a report that failed is not asked for again on every draw of the page, two opens share one request, and an expired page of a long report is read again from the start', async (t) => {
  const M = ago(3); process.env.ANTHROPIC_ADMIN_KEY = 'admin-test'; aiu.clearBillCache();
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  let sent = 0; ai.setFetch(async () => { sent++; return J({ error: { type: 'rate_limit_error', message: 'slow down' } }, 429); });
  let r = await aiu.billed(M); assert.match(r.error, /429: slow down/); const n = sent; assert.ok(n >= 1 && n <= 3);
  r = await aiu.billed(M); assert.match(r.error, /429: slow down/); assert.equal(sent, n);          // drawn again at once: the same answer, Anthropic is not asked
  t.mock.timers.tick(90000); await aiu.billed(M); assert.equal(sent, n);                               // still inside the two minutes Anthropic asked for
  t.mock.timers.tick(31000); await aiu.billed(M); assert.ok(sent > n);                                 // after them it is asked once more
  aiu.clearBillCache(); sent = 0; ai.setFetch(async () => { sent++; return J({ error: { type: 'api_error', message: 'internal' } }, 500); });
  r = await aiu.billed(M); assert.match(r.error, /500: internal.*Anthropic's side/); const n5 = sent; t.mock.timers.tick(30000); await aiu.billed(M); assert.equal(sent, n5); t.mock.timers.tick(31000); await aiu.billed(M); assert.ok(sent > n5);   // other failures: one minute
  // two opens of the page while nothing is in memory: one set of three requests, not two
  aiu.clearBillCache(); let seen = anthropic({ refreshed: new Date().toISOString(), cost: [cRow(M + '-02', OPUS, 0.015)] });
  const both = await Promise.all([aiu.billed(M), aiu.billed(M)]); assert.equal(seen.length, 3); assert.equal(both[0].billedList, 0.02); assert.deepEqual(both[0].compared, both[1].compared);
  // Anthropic's place in the report runs out between two pages (410): the report is read again from page one, and no row is counted twice
  aiu.clearBillCache(); let gone = 1; const usage = [uRow(M + '-02', OPUS, [3000, 0, 0, 0, 150]), uRow(M + '-03', OPUS, [1000, 0, 0, 0, 620])], pages = [];
  const paged = (always) => ai.setFetch(async (url) => { const u = new URL(url), page = (data, more) => J({ data, has_more: !!more, next_page: more || null, data_refreshed_at: new Date().toISOString() });
    if (!u.pathname.endsWith('/usage')) return page([]); pages.push(u.searchParams.get('page'));
    if (u.searchParams.get('page') === 'p2') return always || gone-- > 0 ? J({ error: { type: 'gone', message: 'page expired' } }, 410) : page(usage.slice(1)); return page(usage.slice(0, 1), 'p2'); });
  paged(false); r = await aiu.billed(M); assert.equal(r.error, null); assert.deepEqual(pages, [null, 'p2', null, 'p2']);
  assert.deepEqual([r.rows.find((x) => x.day === M + '-02').anthropic.plain, r.rows.find((x) => x.day === M + '-03').anthropic.output], [3000, 620]);
  // it restarts once only: a second 410 is shown as what it is
  aiu.clearBillCache(); pages.length = 0; paged(true); r = await aiu.billed(M); assert.match(r.error, /Anthropic would not send its report \(410: page expired\)/); assert.deepEqual(pages, [null, 'p2', null, 'p2']);
  delete process.env.ANTHROPIC_ADMIN_KEY; aiu.clearBillCache();
});

test('calls with no price on file are counted on the Monthly AI Bill, and are priced from their stored tokens once a price is on file', async () => {
  const M = ago(5), day = M + '-10';
  await put(day, OPUS, { input: 51000, out: 100, read: 4000, write: 50000, write1h: 30000, cost: null, label: 'No price then' });   // stored without a cost; its model has a price now
  await put(day, 'claude-next-9', { input: 2000, out: 10, cost: null, label: 'Still no price' });
  await put(day, OPUS, { input: 1000, out: 10, cost: 9.99, label: 'Already priced' });                                              // whatever it was priced at stays
  let r = (await call('GET', '/api/ai/billed?month=' + M, null, owner)).body; assert.deepEqual([r.estimate.calls, r.estimate.unpriced, r.estimate.total], [3, 2, 9.99]);
  const done = await aiu.repriceUnpriced(); assert.ok(done >= 1);
  const cost = async (label) => (await q('SELECT cost_usd FROM ai_usage WHERE label=$1', [label]))[0].cost_usd;
  assert.equal(Number(await cost('No price then')), 0.3468); assert.equal(await cost('Still no price'), null); assert.equal(Number(await cost('Already priced')), 9.99);
  r = (await call('GET', '/api/ai/billed?month=' + M, null, owner)).body; assert.deepEqual([r.estimate.unpriced, r.estimate.total], [1, 10.34]);
  assert.equal(await aiu.repriceUnpriced(), 0);   // nothing left that has a price: running it again changes nothing
  assert.equal((await call('GET', '/api/ai/billed', null, sub)).status, 403); assert.equal((await call('GET', '/api/ai/billed', null, est)).status, 403); assert.equal((await call('GET', '/api/ai/billed')).status, 401);   // still the owner's only
});
