// Where the AI money goes: by person, by task, by day. Each call's dollars were worked out from list prices when it was made
// (server/aiPrices.js). The amount Anthropic actually billed comes from Anthropic's cost report, when an Admin API key is on the server.
import { q } from './db.js';
import { bad } from './http.js';
import { aiFetch } from './ai.js';
import { PRICES, priceFor } from './aiPrices.js';

export const TASKS = { receipt: 'Receipts and invoices', bids: 'Gmail bid emails', duedate: 'Finding missing bid due dates', proposal: 'Proposal PDFs', takeoff: 'Plan takeoff', contract: 'Contracts and work orders', estimate: 'Estimating chat (plans and proposals)' };
const r2 = (n) => (n == null ? null : Math.round(Number(n) * 100) / 100);
const WHO = `COALESCE(NULLIF(u.name,''), u.email, 'Automatic (scheduled)')`;
const DAY = `(a.created_at AT TIME ZONE 'America/New_York')::date`;
// A Cold Start: a call for a message after the first in an estimating conversation that saved more to memory than it read
// from memory. The plans were no longer in the AI service's memory (more than an hour had passed, or the service dropped them) and were
// read and paid for again. Not "nothing read": the instructions can still be in memory from another conversation. A message is "after the first" once the
// conversation has a finished answer, so a first message sent again after a failed try is not counted.
// Calls from before follow_up was recorded (migration 083) are never counted.
export const COLD = `a.kind = 'estimate' AND a.follow_up AND COALESCE(a.cache_write_tokens,0) > 0 AND COALESCE(a.cache_read_tokens,0) < a.cache_write_tokens`;
// What reading from memory saved: the tokens read from memory at the input price, less what they cost at the read-from-memory price.
// It does not take off what saving to memory cost (shown in the price list); a model with no price on file counts as nothing.
const savedUsd = (model, read) => { const p = priceFor(model); return p ? (Number(read) * (p.input - p.cacheRead)) / 1e6 : 0; };

export async function report(daysIn) {
  const days = [7, 30, 90, 365].includes(Number(daysIn)) ? Number(daysIn) : 30, since = `a.created_at >= now() - interval '${days} days'`;
  const agg = (rows) => rows.map((r) => ({ ...r, calls: Number(r.calls), input: Number(r.input), output: Number(r.output), tokens: Number(r.input) + Number(r.output), cost: r2(r.cost), unpriced: Number(r.unpriced || 0), memoryRead: Number(r.mem_read), memoryWritten: Number(r.mem_saved), coldStarts: Number(r.cold) }));
  const T = `COUNT(*) AS calls, COALESCE(SUM(a.input_tokens),0) AS input, COALESCE(SUM(a.output_tokens),0) AS output, COALESCE(SUM(a.cost_usd),0) AS cost, COUNT(*) FILTER (WHERE a.cost_usd IS NULL) AS unpriced, COALESCE(SUM(a.cache_read_tokens),0) AS mem_read, COALESCE(SUM(a.cache_write_tokens),0) AS mem_saved, COUNT(*) FILTER (WHERE ${COLD}) AS cold`;
  const BY = 'ORDER BY SUM(COALESCE(a.cost_usd,0)) DESC, SUM(COALESCE(a.input_tokens,0)+COALESCE(a.output_tokens,0)) DESC';
  const [byUser, byTask, byDay, byMonth, matrix, recent, [tot], [mon], reads] = await Promise.all([
    q(`SELECT ${WHO} AS who, ${T} FROM ai_usage a LEFT JOIN app_users u ON u.id=a.user_id WHERE ${since} GROUP BY 1 ${BY}`),
    q(`SELECT a.kind, ${T} FROM ai_usage a WHERE ${since} GROUP BY 1 ${BY}`),
    q(`SELECT ${DAY}::text AS day, ${T} FROM ai_usage a WHERE ${since} GROUP BY 1 ORDER BY 1`),
    q(`SELECT to_char(date_trunc('month', a.created_at AT TIME ZONE 'America/New_York'),'YYYY-MM') AS month, ${T} FROM ai_usage a WHERE a.created_at >= date_trunc('month', now()) - interval '11 months' GROUP BY 1 ORDER BY 1`),
    q(`SELECT ${WHO} AS who, a.kind, ${T} FROM ai_usage a LEFT JOIN app_users u ON u.id=a.user_id WHERE ${since} GROUP BY 1,2 ${BY}`),
    q(`SELECT a.created_at, ${WHO} AS who, a.kind, a.label, a.model, COALESCE(a.input_tokens,0) AS input, COALESCE(a.output_tokens,0) AS output, a.cost_usd FROM ai_usage a LEFT JOIN app_users u ON u.id=a.user_id ORDER BY a.created_at DESC LIMIT 40`),
    q(`SELECT ${T} FROM ai_usage a WHERE ${since}`),
    q(`SELECT COALESCE(SUM(COALESCE(a.input_tokens,0)+COALESCE(a.output_tokens,0)),0)::bigint AS tokens, COALESCE(SUM(a.cost_usd),0) AS cost, COUNT(*) AS calls FROM ai_usage a WHERE a.created_at >= date_trunc('month', now() AT TIME ZONE 'America/New_York') AT TIME ZONE 'America/New_York'`),
    q(`SELECT ${DAY}::text AS day, ${WHO} AS who, a.model, SUM(a.cache_read_tokens) AS read FROM ai_usage a LEFT JOIN app_users u ON u.id=a.user_id WHERE ${since} AND a.cache_read_tokens > 0 GROUP BY 1,2,3`)]);
  // dollars the memory saved, by person, by day and in all (each model has its own prices, so it is worked out per model and added up)
  const sv = { who: new Map(), day: new Map(), all: 0 }; for (const x of reads) { const v = savedUsd(x.model, x.read); sv.all += v; sv.who.set(x.who, (sv.who.get(x.who) || 0) + v); sv.day.set(x.day, (sv.day.get(x.day) || 0) + v); }
  const total = agg([tot])[0], tasks = agg(byTask).map((t) => ({ ...t, task: TASKS[t.kind] || t.kind }));
  return { days, prices: PRICES.map((p) => ({ model: p.id, input: p.input, output: p.output, cacheRead: p.cacheRead, cacheWrite: p.cacheWrite, cacheWrite1h: p.cacheWrite1h })), billingConnected: !!process.env.ANTHROPIC_ADMIN_KEY,
    total: { ...total, memorySavings: r2(sv.all), avgTokensPerCall: total.calls ? Math.round(total.tokens / total.calls) : 0 }, month: { tokens: Number(mon.tokens), cost: r2(mon.cost), calls: Number(mon.calls) },
    byUser: agg(byUser).map((u) => ({ ...u, memorySavings: r2(sv.who.get(u.who) || 0) })), byTask: tasks, byDay: agg(byDay).map((d) => ({ ...d, memorySavings: r2(sv.day.get(d.day) || 0) })), byMonth: agg(byMonth), byUserTask: agg(matrix).map((r) => ({ ...r, task: TASKS[r.kind] || r.kind })),
    recent: recent.map((r) => ({ at: r.created_at, who: r.who, task: TASKS[r.kind] || r.kind, label: r.label, model: r.model, input: Number(r.input), output: Number(r.output), cost: r.cost_usd == null ? null : Number(r.cost_usd) })) };
}
// For the Reports page (export, filter, group).
export async function rows() {
  return (await q(`SELECT (a.created_at AT TIME ZONE 'America/New_York')::date AS day, ${WHO} AS who, a.kind, a.label, a.model, COALESCE(a.input_tokens,0) AS i, COALESCE(a.output_tokens,0) AS o, a.cost_usd FROM ai_usage a LEFT JOIN app_users u ON u.id=a.user_id ORDER BY a.created_at DESC`))
    .map((r) => ({ date: r.day, person: r.who, task: TASKS[r.kind] || r.kind, detail: r.label, model: r.model, inputTokens: Number(r.i), outputTokens: Number(r.o), totalTokens: Number(r.i) + Number(r.o), estCost: r.cost_usd == null ? null : Number(r.cost_usd) }));
}

// ------------------------------------------------------------------ what Anthropic billed (its Usage and Cost Analytics report)
// Needs ANTHROPIC_ADMIN_KEY (an Admin API key from the Anthropic Console, set on Render only). Anthropic's numbers arrive 4 to 24 hours
// after the calls and can still change a little later; the report says how current they are. Months and days are UTC, as Anthropic bills.
// With ANTHROPIC_WORKSPACE_ID set, only that workspace (this platform's) is counted; otherwise the whole Anthropic organization.
const billCache = new Map();   // month -> { at, value }: Anthropic asks callers not to ask more than about once a minute
const monthRange = (m) => { const [y, mo] = m.split('-').map(Number); return { start: new Date(Date.UTC(y, mo - 1, 1)), end: new Date(Date.UTC(y, mo, 1)) }; };
async function costReport(params) {
  const rows = []; let page = null, refreshed = null;
  for (let i = 0; i < 10; i++) {
    const u = new URL('https://api.anthropic.com/v1/organizations/analytics/cost');
    for (const [k, v] of params) u.searchParams.append(k, v);
    if (process.env.ANTHROPIC_WORKSPACE_ID) u.searchParams.append('workspace_ids[]', process.env.ANTHROPIC_WORKSPACE_ID);
    if (page) u.searchParams.append('page', page);
    const res = await aiFetch(u.toString(), { signal: AbortSignal.timeout(30000), headers: { 'x-api-key': process.env.ANTHROPIC_ADMIN_KEY, 'anthropic-version': '2026-10-21', 'anthropic-beta': 'analytics-usage-cost-2026-08-24', 'user-agent': 'ByOtherDesk/1.0' } });
    if (!res.ok) { const why = await res.json().then((j) => String(j?.error?.message || j?.error?.type || '').replace(/\s+/g, ' ').slice(0, 220)).catch(() => ''); const e = new Error(`Anthropic would not send the billed amounts (${res.status}${why ? ': ' + why : ''}). Check the ANTHROPIC_ADMIN_KEY on the server: it must be an Admin API key.`); e.status = res.status; throw e; }
    const j = await res.json(); rows.push(...(j.data || [])); refreshed = j.data_refreshed_at ?? refreshed;
    if (!j.has_more || !j.next_page) break; page = j.next_page;
  }
  return { rows, refreshed };
}
const dollars = (row) => Number(row?.cost?.amount || 0) / 100;   // Anthropic sends cents as a decimal string
export async function billed(monthIn) {
  const now = new Date(), thisMonth = now.toISOString().slice(0, 7), month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(monthIn || '')) ? String(monthIn) : thisMonth;
  if (month > thisMonth) throw bad('Pick this month or an earlier one.');
  const { start, end } = monthRange(month);
  // what the platform worked out for the same UTC month and days
  const est = await q(`SELECT (a.created_at AT TIME ZONE 'UTC')::date::text AS day, COALESCE(SUM(a.cost_usd),0)::float AS cost, COUNT(*)::int AS calls FROM ai_usage a WHERE a.created_at >= $1 AND a.created_at < $2 GROUP BY 1 ORDER BY 1`, [start, end]);
  const estimate = { total: r2(est.reduce((n, r) => n + r.cost, 0)), calls: est.reduce((n, r) => n + r.calls, 0) };
  const out = { month, connected: !!process.env.ANTHROPIC_ADMIN_KEY, scope: process.env.ANTHROPIC_WORKSPACE_ID ? 'workspace' : 'organization', estimate, billed: null, refreshedAt: null, days: [], byModel: [], error: null };
  const estDay = new Map(est.map((r) => [r.day, r.cost]));
  if (!out.connected) { out.days = est.map((r) => ({ day: r.day, estimate: r2(r.cost), billed: null })); return out; }
  const hit = billCache.get(month); if (hit && Date.now() - hit.at < 10 * 60000) return { ...out, ...hit.value };
  try {
    const tomorrow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)), stop = end < tomorrow ? end : tomorrow;
    const [daily, models] = await Promise.all([
      costReport([['starting_at', start.toISOString()], ['ending_at', stop.toISOString()], ['time_bucket_width', '1d'], ['order_by', 'time'], ['order', 'asc'], ['limit', '1000']]),
      costReport([['starting_at', start.toISOString()], ['ending_at', stop.toISOString()], ['group_by[]', 'model'], ['limit', '1000']])]);
    const byDay = new Map(); for (const r of daily.rows) { const d = String(r.starting_at).slice(0, 10); byDay.set(d, (byDay.get(d) || 0) + dollars(r)); }
    const allDays = [...new Set([...estDay.keys(), ...byDay.keys()])].sort();
    const value = { billed: r2([...byDay.values()].reduce((n, v) => n + v, 0)), refreshedAt: daily.refreshed ?? models.refreshed,
      days: allDays.map((d) => ({ day: d, estimate: estDay.has(d) ? r2(estDay.get(d)) : 0, billed: byDay.has(d) ? r2(byDay.get(d)) : null })),
      byModel: models.rows.map((r) => ({ model: r.group?.model || 'Other (search, tools)', billed: r2(dollars(r)) })).filter((r) => r.billed).sort((a, b) => b.billed - a.billed) };
    billCache.set(month, { at: Date.now(), value });
    return { ...out, ...value };
  } catch (e) {
    return { ...out, days: est.map((r) => ({ day: r.day, estimate: r2(r.cost), billed: null })), error: e.status ? e.message : 'Anthropic could not be reached for the billed amounts. Try again in a few minutes.' };
  }
}
export const clearBillCache = () => billCache.clear();
