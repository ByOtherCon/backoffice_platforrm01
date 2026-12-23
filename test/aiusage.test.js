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
