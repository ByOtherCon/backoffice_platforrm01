// Past jobs pricing check, with no AI. Each lead's latest submitted proposal of the last 24 months, on a lead whose size in square feet is
// known, gives a price per SF for each of its trades. A new price (an AI preview, the Price Calculator, or the trades of a lead before any
// takeoff) is set against the past jobs most like it: same building type and mall or not when there are at least 5 of them, else the
// same building type, else every past job. A price below 9 in 10 of those jobs, or above 9 in 10 of them, is flagged. The "most were"
// range is the middle half of them (25th to 75th percentile), and the rough price before a takeoff is the middle one times the size.
// The check informs the estimator; it never changes a price.
import { q } from './db.js';

export const MONTHS = 24, MIN_JOBS = 5;
const r2 = (n) => Math.round(n * 100) / 100;
const TYPE_NAME = { 'Office / Medical / Other': 'Medical / Office' };
const typeName = (t) => TYPE_NAME[t] || t || 'Other';
const usd = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const perSf = (n) => '$' + Number(n).toFixed(2);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// the value p (0 to 1) of the way through a sorted list, between neighbours
const pct = (s, p) => { if (!s.length) return null; const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
export function rangeOf(values) {
  const s = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  return { n: s.length, p10: pct(s, 0.1), low: pct(s, 0.25), mid: pct(s, 0.5), high: pct(s, 0.75), p90: pct(s, 0.9) };
}

// Past jobs: { id, group, name, gc, type, mall, sf, status, date, prices: Map(tradeId → amount) }. A job split by GC has a lead per GC
// with the same size and usually the same prices, so it counts once: the Awarded GC's lead when there is one, else the latest submitted.
export const groupOf = (o) => o.split_group || o.id;
export async function pastJobs({ months = MONTHS } = {}) {
  const rows = await q(`SELECT DISTINCT ON (s.opportunity_id) s.opportunity_id AS id, o.split_group, o.name, o.gc_name AS gc, o.project_type AS type, o.mall, o.size_sf::float AS sf, o.status,
      s.submitted_date::text AS date, s.trades
    FROM submissions s JOIN opportunities o ON o.id=s.opportunity_id
    WHERE s.voided_at IS NULL AND o.merged_into IS NULL AND o.size_sf > 0 AND s.submitted_date >= (now() AT TIME ZONE 'America/New_York')::date - make_interval(months => $1::int)
    ORDER BY s.opportunity_id, s.version DESC`, [months]);
  const jobs = rows.map((r) => {
    const prices = new Map();
    for (const t of Array.isArray(r.trades) ? r.trades : []) { const a = Number(t?.amount); if (t?.tradeId && a > 0) prices.set(t.tradeId, r2((prices.get(t.tradeId) || 0) + a)); }
    return { id: r.id, group: groupOf(r), name: r.name, gc: r.gc, type: r.type, mall: !!r.mall, sf: r.sf, status: r.status, date: r.date, prices };
  });
  const one = new Map();
  for (const j of jobs) { const k = one.get(j.group), won = (x) => x.status === 'Awarded';
    if (!k || (won(j) && !won(k)) || (won(j) === won(k) && j.date > k.date)) one.set(j.group, j); }
  return [...one.values()];
}

const gcKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// The past jobs to compare a lead's trade with, and how they are described.
export function comparables(jobs, lead, tradeId) {
  const own = groupOf(lead), has = jobs.filter((j) => j.group !== own && j.id !== lead.id && j.prices.has(tradeId));   // never the job itself, under any GC
  const levels = [
    [(j) => j.type === lead.type && j.mall === !!lead.mall, `${typeName(lead.type)} jobs ${lead.mall ? 'in a mall' : 'not in a mall'}`],
    [(j) => j.type === lead.type, `${typeName(lead.type)} jobs`],
    [() => true, 'jobs of every building type']];
  for (const [pick, label] of levels) { const c = has.filter(pick); if (c.length >= MIN_JOBS) return { jobs: c, label }; }
  return { jobs: has, label: 'jobs of every building type' };
}
// One trade's past jobs: the range per SF, and the same GC's middle when it has at least 2 of them.
function tradeRange(jobs, lead, tradeId) {
  const c = comparables(jobs, lead, tradeId), psf = (j) => j.prices.get(tradeId) / j.sf, r = rangeOf(c.jobs.map(psf));
  const same = c.jobs.filter((j) => lead.gc && gcKey(j.gc) === gcKey(lead.gc)), g = same.length >= 2 ? rangeOf(same.map(psf)) : null;
  const won = c.jobs.filter((j) => j.status === 'Awarded'), w = won.length >= 2 ? rangeOf(won.map(psf)) : null;
  return { ...r, label: c.label, enough: r.n >= MIN_JOBS, gc: g ? { n: g.n, mid: r2(g.mid) } : null, awarded: w ? { n: w.n, mid: r2(w.mid) } : null };
}
const money = (r) => ({ p10: r2(r.p10), low: r2(r.low), mid: r2(r.mid), high: r2(r.high), p90: r2(r.p90) });

// Checks prices against past jobs. trades: [{ trade, tradeId, amount }] (one per app trade; tradeId null for a price that matches no
// single trade). Returns { sf, needsSf, trades: [...], notCompared: [{ trade, why }] }: every trade given is either compared or listed.
export function check(jobs, lead, trades) {
  const sf = Number(lead.sf) || 0; if (!sf) return { sf: null, needsSf: true, trades: [], notCompared: [] };
  const out = [], notCompared = [];
  for (const t of trades) {
    if (!t.tradeId) { notCompared.push({ trade: t.trade, why: 'not matched to one trade' }); continue; }
    if (!(Number(t.amount) > 0)) { notCompared.push({ trade: t.trade, why: 'not priced yet' }); continue; }
    const r = tradeRange(jobs, lead, t.tradeId), price = r2(t.amount / sf);
    if (!r.enough) { notCompared.push({ trade: t.trade, why: `${r.n} of the ${MIN_JOBS} past jobs needed` }); out.push({ trade: t.trade, tradeId: t.tradeId, amount: t.amount, perSf: price, jobs: r.n, enough: false, flag: null, message: `${t.trade}: ${perSf(price)} per SF. Not enough past jobs to compare yet (${r.n} of the ${MIN_JOBS} needed).` }); continue; }
    const flag = price < r.p10 ? 'low' : price > r.p90 ? 'high' : null, most = `most were ${perSf(r.low)} to ${perSf(r.high)} per SF`;
    const message = flag ? `${t.trade}: ${perSf(price)} per SF is ${flag === 'low' ? 'lower' : 'higher'} than 9 in 10 of ${r.n} past ${r.label} (${most}).`
      : `${t.trade}: ${perSf(price)} per SF, in line with ${r.n} past ${r.label} (${most}).`;
    out.push({ trade: t.trade, tradeId: t.tradeId, amount: t.amount, perSf: price, jobs: r.n, enough: true, label: r.label, ...money(r), gc: r.gc, awarded: r.awarded, flag, message });
  }
  return { sf, needsSf: false, trades: out, notCompared };
}

// A rough price before any takeoff: for each trade, the middle price per SF of the past jobs times the size, with the middle half as the range.
export function rough(jobs, lead, trades) {
  const sf = Number(lead.sf) || 0; if (!sf) return { sf: null, needsSf: true, trades: [], total: null };
  const out = trades.map((t) => {
    const r = tradeRange(jobs, lead, t.tradeId);
    if (!r.enough) return { trade: t.trade, tradeId: t.tradeId, jobs: r.n, enough: false };
    return { trade: t.trade, tradeId: t.tradeId, jobs: r.n, enough: true, label: r.label, perSf: money(r), low: Math.round(r.low * sf), price: Math.round(r.mid * sf), high: Math.round(r.high * sf), gc: r.gc, awarded: r.awarded };
  });
  const ok = out.filter((t) => t.enough), all = ok.length === out.length && ok.length > 0;
  const sum = (k) => ok.reduce((n, t) => n + t[k], 0);
  return { sf, needsSf: false, trades: out, total: ok.length ? { low: sum('low'), price: sum('price'), high: sum('high'), complete: all } : null };
}

// The lead as the check needs it.
export async function leadOf(opportunityId) {
  const [o] = await q('SELECT id, split_group, gc_name AS gc, project_type AS type, mall, size_sf::float AS sf, size_from FROM opportunities WHERE id=$1', [opportunityId]);
  return o || null;
}
// The app trade a price's title is for, by whole words: the title's words must touch one trade only. FRAMING and DRYWALL both touch
// Framing & Drywall; DEMO is Demolition; PAINT is Painting. "DRYWALL & ACT" touches two trades and "IMPACT WINDOWS" none, so neither
// is compared: a price for more than one trade, or for none, would be checked against the wrong past jobs.
const words = (s) => String(s || '').toLowerCase().replace(/&/g, ' ').split(/[^a-z0-9]+/).filter((w) => w && !['and', 'the', 'of', 'work', 'scope'].includes(w));
const sameWord = (a, b) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));
export function tradeOfTitle(tradeList, title) {
  const tw = words(title); if (!tw.length) return null;
  const exact = tradeList.filter((t) => words(t.name).join(' ') === tw.join(' ')); if (exact.length === 1) return exact[0].id;
  const touch = tradeList.filter((t) => words(t.name).some((w) => tw.some((x) => sameWord(w, x))));
  return touch.length === 1 ? touch[0].id : null;
}
// AI or calculator trades ({ trade, amount }, named as on the proposal) as one entry per app trade, prices added together when two
// titles are the same trade; a title that matches no single trade stays as it is, with no tradeId, so it is listed as not compared.
export function byAppTrade(tradeList, rows) {
  const by = new Map(), none = [];
  for (const r of rows) {
    const id = tradeOfTitle(tradeList, r.trade), a = r.amount == null ? null : Number(r.amount);
    if (!id) { none.push({ trade: r.trade, tradeId: null, amount: a }); continue; }
    const e = by.get(id);
    if (!e) by.set(id, { trade: tradeList.find((t) => t.id === id)?.name || r.trade, tradeId: id, amount: a });
    else e.amount = e.amount == null || a == null ? null : r2(e.amount + a);
  }
  return [...by.values(), ...none];
}
export const tradeListNow = () => q('SELECT id, name FROM trades WHERE NOT archived ORDER BY sort, name');

// For a lead: checks of the given trade prices ({ trade, amount }, as on a proposal).
export async function checkFor(opportunityId, rows, { jobs = null, tradeList = null, lead = null } = {}) {
  lead = lead || await leadOf(opportunityId); if (!lead) return null;
  return check(jobs || await pastJobs(), lead, byAppTrade(tradeList || await tradeListNow(), rows));
}
// One short line for a preview or the calculator when nothing is flagged: the trades that are in line, by name (null when a price is flagged).
export function summaryLine(c) {
  if (!c) return null; if (c.needsSf) return 'Enter the Square Feet on the lead to compare these prices with past jobs.';
  const ok = c.trades.filter((t) => t.enough); if (!ok.length) return 'No trade could be compared with past jobs yet.';
  return ok.some((t) => t.flag) ? null : `In line with past jobs: ${ok.map((t) => t.trade).join(', ')}.`;
}
// The trades that were not compared, and why, so no one reads the check as covering them.
export function notComparedLine(c) {
  const n = c && !c.needsSf ? c.notCompared || [] : []; return n.length ? `Not compared: ${n.map((x) => `${x.trade} (${x.why})`).join(', ')}.` : null;
}

// The Past Jobs window: the lead's size and a rough price for its trades from past jobs.
export async function pageFor(opportunityId) {
  const lead = await leadOf(opportunityId); if (!lead) return null;
  const [jobs, tradeList] = [await pastJobs(), await tradeListNow()];
  let trades = await q('SELECT t.id AS "tradeId", t.name AS trade FROM opportunity_considered_trades c JOIN trades t ON t.id=c.trade_id WHERE c.opportunity_id=$1 ORDER BY t.sort, t.name', [opportunityId]);
  const chosen = trades.length > 0;
  if (!chosen) trades = tradeList.filter((t) => jobs.some((j) => j.prices.has(t.id))).map((t) => ({ tradeId: t.id, trade: t.name }));
  // other submitted jobs (one per split group, never this one) with no Square Feet yet
  const own = groupOf(lead), [{ n: noSize }] = await q(`SELECT count(DISTINCT COALESCE(o.split_group, o.id))::int AS n FROM submissions s JOIN opportunities o ON o.id=s.opportunity_id
    WHERE s.voided_at IS NULL AND o.merged_into IS NULL AND o.size_sf IS NULL AND COALESCE(o.split_group, o.id) <> $2 AND s.submitted_date >= (now() AT TIME ZONE 'America/New_York')::date - make_interval(months => $1::int)`, [MONTHS, own]);
  return { size: { sf: lead.sf, from: lead.size_from }, type: typeName(lead.type), mall: !!lead.mall, gc: lead.gc, months: MONTHS, minJobs: MIN_JOBS, jobs: jobs.filter((j) => j.group !== own && j.id !== lead.id).length, noSize,
    chosenTrades: chosen, rough: rough(jobs, lead, trades) };
}

export { usd, perSf, plural, typeName };
