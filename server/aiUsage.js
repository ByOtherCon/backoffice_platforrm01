// Where the AI money goes: by person, by task, by day. Each call's dollars were worked out from list prices when it was made
// (server/aiPrices.js). The amount Anthropic actually billed comes from Anthropic's cost report, when an Admin API key is on the server.
import { q } from './db.js';
import { bad } from './http.js';
import { aiFetch, NOT_FINISHED, CUT_SHORT } from './ai.js';
import { PRICES, priceFor, costUsd } from './aiPrices.js';

export const TASKS = { receipt: 'Receipts and invoices', bids: 'Gmail bid emails', duedate: 'Finding missing bid due dates', proposal: 'Proposal PDFs', takeoff: 'Plan takeoff', contract: 'Contracts and work orders', estimate: 'Estimating chat (plans and proposals)' };
const r2 = (n) => (n == null ? null : Math.round(Number(n) * 100) / 100);
const WHO = `COALESCE(NULLIF(u.name,''), u.email, 'Automatic (scheduled)')`;
// One rule for every day and month on AI Usage: they are cut in UTC, the way Anthropic bills, so the platform's figures and Anthropic's
// cover the same hours. (They were cut in Eastern time on some tables and in UTC on others, so the last evening of a month landed in
// two different months on the same screen.) A call made in the evening Eastern time can fall on the next UTC day.
const DAY = `(a.created_at AT TIME ZONE 'UTC')::date`;
const MONTH_START = `date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`;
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
    q(`SELECT to_char(a.created_at AT TIME ZONE 'UTC','YYYY-MM') AS month, ${T} FROM ai_usage a GROUP BY 1 ORDER BY 1`),   // every month since the first recorded call
    q(`SELECT ${WHO} AS who, a.kind, ${T} FROM ai_usage a LEFT JOIN app_users u ON u.id=a.user_id WHERE ${since} GROUP BY 1,2 ${BY}`),
    q(`SELECT a.created_at, ${WHO} AS who, a.kind, a.label, a.model, COALESCE(a.input_tokens,0) AS input, COALESCE(a.output_tokens,0) AS output, a.cost_usd FROM ai_usage a LEFT JOIN app_users u ON u.id=a.user_id ORDER BY a.created_at DESC LIMIT 40`),
    q(`SELECT ${T} FROM ai_usage a WHERE ${since}`),
    q(`SELECT COALESCE(SUM(COALESCE(a.input_tokens,0)+COALESCE(a.output_tokens,0)),0)::bigint AS tokens, COALESCE(SUM(a.cost_usd),0) AS cost, COUNT(*) AS calls FROM ai_usage a WHERE a.created_at >= ${MONTH_START}`),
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
  return (await q(`SELECT ${DAY} AS day, ${WHO} AS who, a.kind, a.label, a.model, COALESCE(a.input_tokens,0) AS i, COALESCE(a.output_tokens,0) AS o, a.cost_usd FROM ai_usage a LEFT JOIN app_users u ON u.id=a.user_id ORDER BY a.created_at DESC`))
    .map((r) => ({ date: r.day, person: r.who, task: TASKS[r.kind] || r.kind, detail: r.label, model: r.model, inputTokens: Number(r.i), outputTokens: Number(r.o), totalTokens: Number(r.i) + Number(r.o), estCost: r.cost_usd == null ? null : Number(r.cost_usd) }));
}

// ------------------------------------------------------------------ the check against Anthropic (its Usage and Cost Analytics reports)
// Needs ANTHROPIC_ADMIN_KEY (an Admin API key from the Anthropic Console, set on Render only). Two reports are read for the month:
// tokens by day and model (analytics/usage) and dollars by day and model (analytics/cost), plus the month's dollars by API key, so use
// of the account that is not this platform can be seen. Anthropic's numbers arrive 4 to 24 hours after the calls and can still change
// later; every answer says how current it is (data_refreshed_at). Months and days are UTC, as Anthropic bills.
// ANTHROPIC_WORKSPACE_ID is used here and only here: it filters the reports to one workspace. It is never sent with a call to the AI.
// month -> { until, value }: only what Anthropic sent is kept (10 minutes), never a platform figure. `value` is the request itself, so two
// people opening the page together share one request, and a request that failed is kept too, for a minute (two when Anthropic asked
// for fewer requests), so drawing the page again does not ask again at once.
const billCache = new Map();
const monthRange = (m) => { const [y, mo] = m.split('-').map(Number); return { start: new Date(Date.UTC(y, mo - 1, 1)), end: new Date(Date.UTC(y, mo, 1)) }; };
const DAY_MS = 86400000, MAX_PAGES = 200;
export const KINDS = ['plain', 'write5m', 'write1h', 'read', 'output'];   // Plain Input, Saved To Memory 5 Minutes, Saved To Memory 1 Hour, Read From Memory, Output
// The fixed list of plain reasons a difference is given; the most likely one is chosen per day and model (see `judge`).
export const REASONS = {
  notIn: 'Anthropic\'s figures are not in yet for this day: its data runs up to a day behind.',
  other: 'Other use of the same Anthropic account that is not this platform.',
  cut: 'An answer that was cut short: its output was estimated.',
  noPrice: 'A model with no price on file: its calls count as $0 in the platform figure.',
  rounding: 'Rounding.',
  unknown: 'None of the usual reasons fits. Ask for this day to be looked at.' };
// One report, every page of it. `kind` is 'usage' or 'cost'. A page list that never ends is reported instead of being cut short quietly.
// The workspace ID as typed on the server, without the spaces or quote marks a paste can bring along.
export const workspaceId = () => String(process.env.ANTHROPIC_WORKSPACE_ID || '').trim().replace(/^["']+|["']+$/g, '').trim();
const WORKSPACE_WRONG = 'ANTHROPIC_WORKSPACE_ID on the server is not a workspace ID, so Anthropic was not asked. A workspace ID starts with wrkspc_ (Anthropic Console, Settings, Workspaces, the ID column). Paste only that value, or remove the setting to compare the whole Anthropic account.';
async function analytics(kind, params) {
  const ws = workspaceId();   // a name or a pasted link is refused by Anthropic with a message that does not say what to fix, so it is caught here
  if (ws && !/^wrkspc_[A-Za-z0-9_-]+$/.test(ws)) { const e = new Error(WORKSPACE_WRONG); e.shown = true; throw e; }
  const rows = []; let page = null, refreshed = null, again = false;
  for (let i = 0; ; i++) {
    if (i >= MAX_PAGES) { const e = new Error('Anthropic\'s report for this month has more pages than the platform reads, so nothing is shown instead of a part. Tell the developer.'); e.shown = true; throw e; }
    const u = new URL(`https://api.anthropic.com/v1/organizations/analytics/${kind}`);
    for (const [k, v] of params) u.searchParams.append(k, v);
    if (ws) u.searchParams.append('workspace_ids[]', ws);
    if (page) u.searchParams.append('page', page);
    const res = await aiFetch(u.toString(), { signal: AbortSignal.timeout(30000), headers: { 'x-api-key': process.env.ANTHROPIC_ADMIN_KEY, 'anthropic-version': '2026-10-21', 'anthropic-beta': 'analytics-usage-cost-2026-08-24', 'user-agent': 'ByOtherDesk/1.0' } });
    // Anthropic's place in a long report can run out when its data refreshes (410): the report is read once more from its first page.
    if (res.status === 410 && page && !again) { again = true; rows.length = 0; page = null; refreshed = null; i = -1; continue; }
    if (!res.ok) {
      // What Anthropic said is shown as it said it (it never contains the key). Only a refused key (401, 403) is put down to the key.
      const why = await res.json().then((j) => String(j?.error?.message || j?.error?.type || '').replace(/\s+/g, ' ').slice(0, 220)).catch(() => '');
      const tip = res.status === 401 || res.status === 403 ? ' Check the ANTHROPIC_ADMIN_KEY on the server: it must be an Admin API key.' : res.status === 429 ? ' Anthropic is asking for fewer requests: try again in a minute.' : res.status >= 500 ? ' The trouble is on Anthropic\'s side: try again in a few minutes.' : '';
      const e = new Error(`Anthropic would not send its report (${res.status}${why ? ': ' + why : ''}).${tip}`); e.shown = true; e.status = res.status; throw e;
    }
    const j = await res.json(); rows.push(...(j.data || [])); refreshed = j.data_refreshed_at ?? refreshed;
    if (!j.has_more || !j.next_page) break; page = j.next_page;
  }
  return { rows, refreshed };
}
const cents = (v) => Number(v || 0) / 100;   // Anthropic sends cents as a decimal string
// One name per model on both sides, so a dated id and its short id are the same line. No model at all on Anthropic's side is its
// use that belongs to no model (web search, code tools); on the platform's side it is a call from before the model was recorded.
const NO_MODEL = { anthropic: 'Other (search, tools)', platform: 'Model not recorded' };
const modelKey = (m, side) => (m ? priceFor(m)?.id ?? String(m) : NO_MODEL[side]);
const tokensZero = () => Object.fromEntries(KINDS.map((k) => [k, 0]));
// Everything Anthropic said about the month, in plain values that can be kept for 10 minutes.
async function fetchAnthropic(start, stop) {
  const range = [['starting_at', start.toISOString()], ['ending_at', stop.toISOString()]], daily = [...range, ['time_bucket_width', '1d'], ['group_by[]', 'model'], ['order_by', 'time'], ['order', 'asc'], ['limit', '1000']];
  const [usage, cost, keys] = await Promise.all([analytics('usage', daily), analytics('cost', daily), analytics('cost', [...range, ['group_by[]', 'api_key_id'], ['limit', '1000']])]);
  const cells = new Map(), cell = (r) => { const k = String(r.starting_at).slice(0, 10) + '|' + modelKey(r.group?.model, 'anthropic'); if (!cells.has(k)) cells.set(k, { ...tokensZero(), requests: 0, list: 0, billed: 0 }); return cells.get(k); };
  for (const r of usage.rows) { const c = cell(r), g = r.usage || {}; c.plain += Number(g.uncached_input_tokens || 0); c.write5m += Number(g.cache_creation?.ephemeral_5m_input_tokens || 0); c.write1h += Number(g.cache_creation?.ephemeral_1h_input_tokens || 0); c.read += Number(g.cache_read_input_tokens || 0); c.output += Number(g.output_tokens || 0); c.requests += Number(g.requests || 0); }
  // list_amount is the cost at list prices, amount the cost after discounts (before credits); a report without list_amount has no discount to show
  for (const r of cost.rows) { const c = cell(r); c.billed += cents(r.cost?.amount); c.list += cents(r.cost?.list_amount ?? r.cost?.amount); }
  const stamps = [usage.refreshed, cost.refreshed].filter(Boolean).sort();   // the older of the two: a day is compared only when both reports cover it
  return { refreshedAt: stamps[0] ?? null, cells: [...cells], keys: keys.rows.map((r) => ({ id: r.group?.api_key_id ?? null, list: cents(r.cost?.list_amount ?? r.cost?.amount), billed: cents(r.cost?.amount) })) };
}
// The verdict for one day and model that Anthropic has reported in full. Every kind of token agrees: Matches (a few cents either way
// in the dollars is rounding). Otherwise the most likely reason, in this order: only the output differs and the platform estimated an
// output that day; Anthropic has more of everything that differs (someone else used the account); the platform has more and the day is
// recent (Anthropic is still catching up); the platform has more and it estimated an output; no usual reason.
export function judge(p, diff, recent) {
  const off = KINDS.filter((k) => diff[k] !== 0), money = Math.abs(diff.cost);
  if (!off.length) {
    if (p.unpriced && money >= 0.005) return { result: 'diff', reason: 'noPrice' };
    if (money < 0.05) return { result: 'match', reason: money >= 0.005 ? 'rounding' : null };
    return { result: 'diff', reason: !p.calls && diff.cost > 0 ? 'other' : 'unknown' };   // dollars with no tokens behind them on the platform: not this platform's use
  }
  if (p.rough && off.length === 1 && off[0] === 'output') return { result: 'diff', reason: 'cut' };
  if (off.every((k) => diff[k] > 0)) return { result: 'diff', reason: 'other' };
  return { result: 'diff', reason: recent ? 'notIn' : p.rough ? 'cut' : 'unknown' };
}
export async function billed(monthIn) {
  const now = new Date(), thisMonth = now.toISOString().slice(0, 7), month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(monthIn || '')) ? String(monthIn) : thisMonth;
  if (month > thisMonth) throw bad('Pick this month or an earlier one.');
  const { start, end } = monthRange(month), ends = [NOT_FINISHED.trim(), CUT_SHORT.trim()];
  // what the platform recorded for the same UTC month, by day and model, split into the five kinds of token Anthropic reports
  const [mine, [first]] = await Promise.all([q(`SELECT ${DAY}::text AS day, COALESCE(a.model,'') AS model, COUNT(*)::int AS calls, COUNT(*) FILTER (WHERE a.cost_usd IS NULL)::int AS unpriced,
      COUNT(*) FILTER (WHERE right(a.label, length($3)) = $3 OR right(a.label, length($4)) = $4)::int AS rough, COALESCE(SUM(a.cost_usd),0)::float AS cost,
      COALESCE(SUM(GREATEST(COALESCE(a.input_tokens,0) - COALESCE(a.cache_write_tokens,0), 0)),0)::float AS plain,
      COALESCE(SUM(GREATEST(COALESCE(a.cache_write_tokens,0) - GREATEST(COALESCE(a.cache_write_1h_tokens,0), 0), 0)),0)::float AS write5m,
      COALESCE(SUM(LEAST(COALESCE(a.cache_write_tokens,0), GREATEST(COALESCE(a.cache_write_1h_tokens,0), 0))),0)::float AS write1h,
      COALESCE(SUM(a.cache_read_tokens),0)::float AS read, COALESCE(SUM(a.output_tokens),0)::float AS output
    FROM ai_usage a WHERE a.created_at >= $1 AND a.created_at < $2 GROUP BY 1,2`, [start, end, ...ends]),
    q(`SELECT to_char(MIN(created_at) AT TIME ZONE 'UTC','YYYY-MM') AS month FROM ai_usage`)]);
  // every month since the first recorded call, newest first, for the month picker
  const months = []; for (let d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), stopAt = first?.month && first.month < thisMonth ? first.month : thisMonth; ; d.setUTCMonth(d.getUTCMonth() - 1)) { const m = d.toISOString().slice(0, 7); months.push(m); if (m <= stopAt || months.length >= 600) break; }
  const plat = new Map(); for (const r of mine) { const k = r.day + '|' + modelKey(r.model, 'platform'), c = plat.get(k) || { ...tokensZero(), cost: 0, calls: 0, unpriced: 0, rough: 0 }; for (const f of [...KINDS, 'cost', 'calls', 'unpriced', 'rough']) c[f] += Number(r[f]); plat.set(k, c); }
  const sum = (f) => [...plat.values()].reduce((n, c) => n + c[f], 0);
  const out = { month, months, connected: !!process.env.ANTHROPIC_ADMIN_KEY, scope: workspaceId() ? 'workspace' : 'organization', reasons: REASONS,
    estimate: { total: r2(sum('cost')), calls: sum('calls'), unpriced: sum('unpriced') }, billed: null, billedList: null, discount: null, compared: null, refreshedAt: null, days: [], rows: [], total: null, byModel: [], byKey: [], unavailable: null, error: null };
  // the table from the platform's figures and whatever Anthropic sent (nothing, when it is not connected or could not be asked)
  const build = (theirs) => {
    const ant = new Map(theirs?.cells || []), refreshed = theirs?.refreshedAt ? new Date(theirs.refreshedAt).getTime() : null;
    // A day is compared once Anthropic's data covers all of it: it ended at or before data_refreshed_at. A month Anthropic sent nothing
    // for has no such time; its days count once they are more than a day old, which is as far behind as Anthropic says it runs.
    const settled = (day) => { const dayEnd = Date.parse(day + 'T00:00:00Z') + DAY_MS; return !!theirs && (refreshed != null ? dayEnd <= refreshed : dayEnd <= now.getTime() - DAY_MS); };
    const recent = (day) => now.getTime() - (Date.parse(day + 'T00:00:00Z') + DAY_MS) < 2 * DAY_MS;
    const rows = [...new Set([...plat.keys(), ...ant.keys()])].sort().map((k) => {
      const day = k.slice(0, 10), model = k.slice(11), p = plat.get(k) || { ...tokensZero(), cost: 0, calls: 0, unpriced: 0, rough: 0 }, a = ant.get(k) || null, a0 = a || { ...tokensZero(), list: 0 }, ok = settled(day);
      // the difference is Anthropic's figure less the platform's: above zero, Anthropic counted more
      const diff = { ...Object.fromEntries(KINDS.map((f) => [f, a0[f] - p[f]])), cost: r2(a0.list - p.cost) };
      const v = !theirs ? { result: null, reason: null } : !ok ? { result: 'notIn', reason: 'notIn' } : judge(p, diff, recent(day));
      return { day, model, settled: ok, platform: p, anthropic: a, diff: theirs && ok ? diff : null, result: v.result, reason: v.reason };
    });
    const add = (list) => { const t = { platform: { ...tokensZero(), cost: 0, calls: 0, unpriced: 0 }, anthropic: { ...tokensZero(), list: 0, billed: 0 } }; for (const r of list) { for (const f of [...KINDS, 'cost', 'calls', 'unpriced']) t.platform[f] += r.platform[f]; if (r.anthropic) for (const f of [...KINDS, 'list', 'billed']) t.anthropic[f] += r.anthropic[f]; }
      t.platform.cost = r2(t.platform.cost); t.anthropic.list = r2(t.anthropic.list); t.anthropic.billed = r2(t.anthropic.billed); t.diff = { ...Object.fromEntries(KINDS.map((f) => [f, t.anthropic[f] - t.platform[f]])), cost: r2(t.anthropic.list - t.platform.cost) }; return t; };
    // Each day is the sum of its models, and the month is the sum of its days, so the rows always add up to the figures above them.
    const days = [...new Set(rows.map((r) => r.day))].map((day) => { const mine2 = rows.filter((r) => r.day === day), t = add(mine2), has = mine2.some((r) => r.anthropic), ok = mine2[0].settled, bad2 = mine2.filter((r) => r.result === 'diff');
      return { day, settled: ok, estimate: t.platform.cost, calls: t.platform.calls, list: has ? t.anthropic.list : null, billed: has ? t.anthropic.billed : null, diff: theirs && ok ? t.diff.cost : null,
        result: !theirs ? null : !ok ? 'notIn' : bad2.length ? 'diff' : 'match', reasons: [...new Set(bad2.map((r) => r.reason))] }; });
    const inMonth = rows.filter((r) => r.settled), total = theirs ? add(inMonth) : null, all = add(rows), lastDay = days.filter((d) => d.settled).at(-1)?.day ?? null;
    const models = new Map(); for (const r of rows) if (r.anthropic) { const m = models.get(r.model) || { model: r.model, billed: 0, list: 0 }; m.billed += r.anthropic.billed; m.list += r.anthropic.list; models.set(r.model, m); }
    // dollars are added up unrounded and rounded to cents only here, on the way out, so many small calls do not round away
    const cent = (r) => ({ ...r, platform: { ...r.platform, cost: r2(r.platform.cost) }, anthropic: r.anthropic && { ...r.anthropic, list: r2(r.anthropic.list), billed: r2(r.anthropic.billed) } });
    return { rows: rows.map(cent), days, total, billed: theirs ? all.anthropic.billed : null, billedList: theirs ? all.anthropic.list : null, discount: theirs ? r2(all.anthropic.list - all.anthropic.billed) : null,
      // like with like: the platform and Anthropic over the same days, the ones Anthropic has reported in full; list price against list price
      compared: theirs ? { through: lastDay, days: days.filter((d) => d.settled).length, notIn: days.filter((d) => !d.settled).length, platform: total.platform.cost, list: total.anthropic.list, billed: total.anthropic.billed, difference: total.diff.cost, discount: r2(total.anthropic.list - total.anthropic.billed) } : null,
      refreshedAt: theirs?.refreshedAt ?? null, byModel: [...models.values()].map((m) => ({ model: m.model, billed: r2(m.billed), list: r2(m.list) })).filter((m) => m.billed || m.list).sort((x, y) => y.list - x.list),
      byKey: (theirs?.keys || []).map((k) => ({ id: k.id, list: r2(k.list), billed: r2(k.billed) })).filter((k) => k.list || k.billed).sort((x, y) => y.list - x.list) };
  };
  if (!out.connected) return { ...out, ...build(null) };
  // Anthropic's reports begin on January 1, 2026 and reach back 365 days; an older month is not asked for, and the page says why.
  if (month < '2026-01' || now.getTime() - start.getTime() > 365 * DAY_MS) return { ...out, ...build(null), unavailable: 'Anthropic cannot report this month: its reports start on January 1, 2026 and reach back 365 days. Only the platform\'s own figures are shown.' };
  try {
    // Anthropic is asked at most once in 10 minutes for a month. Only its answer is kept: the platform's side is read fresh every time and
    // the whole table is built again from both, so a day row can never be older than the total above it.
    let hit = billCache.get(month);
    if (!hit || Date.now() >= hit.until) {
      const tomorrow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)), asked = { until: Date.now() + 10 * 60000, value: fetchAnthropic(start, end < tomorrow ? end : tomorrow) };
      asked.value.catch((e) => { asked.until = Date.now() + (e?.status === 429 ? 120000 : 60000); }); hit = asked; billCache.set(month, hit);
    }
    const theirs = await hit.value;
    // A workspace ID Anthropic does not know is not an error to it: every report comes back empty. Judged as it stands, every day would be a
    // Difference with no usual reason, so the setting is named instead and no line is judged.
    if (out.scope === 'workspace' && !theirs.cells.length && !theirs.keys.length && [...plat.keys()].some((k) => Date.parse(k.slice(0, 10) + 'T00:00:00Z') + 2 * DAY_MS <= now.getTime()))
      return { ...out, ...build(null), unavailable: 'Anthropic reports nothing for the workspace in ANTHROPIC_WORKSPACE_ID. Check that it is the ID of the workspace the platform\'s API key was made in (Anthropic Console, Settings, Workspaces).' };
    return { ...out, ...build(theirs) };
  } catch (e) {
    return { ...out, ...build(null), error: e.shown ? e.message : 'Anthropic could not be reached for its report. Try again in a few minutes.' };
  }
}
export const clearBillCache = () => billCache.clear();
// A call on a model with no price on file is stored without a cost. Once a price for that model is on file (aiPrices.js), this prices
// such rows from their stored tokens, the same way a new call is priced. It runs when the server starts. A row that already has a cost
// is never touched: its amount was worked out when the call was made and stays.
export async function repriceUnpriced() {
  const rows = await q(`SELECT id, model, COALESCE(input_tokens,0) AS i, COALESCE(output_tokens,0) AS o, COALESCE(cache_read_tokens,0) AS r, COALESCE(cache_write_tokens,0) AS w, COALESCE(cache_write_1h_tokens,0) AS h FROM ai_usage WHERE cost_usd IS NULL AND model IS NOT NULL`); let done = 0;
  for (const x of rows) { const c = costUsd({ model: x.model, input: x.i, output: x.o, cacheRead: x.r, cacheWrite: x.w, cacheWrite1h: x.h }); if (c == null) continue; done += (await q('UPDATE ai_usage SET cost_usd=$2 WHERE id=$1 AND cost_usd IS NULL RETURNING id', [x.id, c])).length; }
  if (done) billCache.clear();
  return done;
}
