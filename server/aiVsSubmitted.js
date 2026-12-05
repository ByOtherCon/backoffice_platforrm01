// AI proposal vs submitted proposal. When a proposal is submitted for a lead, the last proposal the AI wrote for that lead (for the
// same GC on a bundled lead) is set next to what was actually sent: per trade, the AI's price and the submitted price, the difference
// in dollars and percent, trades the estimator added or removed, and the scope lines that changed. The comparison is kept
// (ai_submission_comparisons) and shown on the lead.
//
// Learning: from the comparisons of the last 12 months, a short factual summary of what the estimators changed (per trade: how many
// times, the average price adjustment, the scope lines most often added or removed) is computed here, without the AI, and added to the
// estimating chat's instructions so later proposals start closer to what gets submitted.
//
// Nothing is recorded when the submitted PDF could not be read into trade prices, or when the AI never wrote a proposal for the lead.
import { q } from './db.js';
import { proposalSpec } from './proposalDoc.js';
import { matchTrades } from './estimating.js';
import * as R from '../src/lib/bidrules.ts';

const r2 = (n) => Math.round(n * 100) / 100;
const pctOf = (diff, base) => (base > 0 ? Math.round((diff / base) * 1000) / 10 : null);
const nameKey = (s) => String(s || '').toLowerCase().replace(/&/g, ' ').replace(/\band\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
// A scope line's key: item codes ("D-1:"), quantities, blanks and punctuation are left out, so filling in a quantity is not a scope change.
export const lineKey = (s) => String(s || '').replace(/^\s*[A-Za-z]{0,3}-?\d+[A-Za-z]?\s*[:.)]\s*/, '').toLowerCase().replace(/[\d_]+/g, ' ').replace(/[^a-z]+/g, ' ').trim();
const specOf = (o, input) => { try { return proposalSpec(input, { createdFor: o.gc_name || '', projectName: o.name || 'Project' }); } catch { return null; } };
// the GC a proposal from the AI was written for (the main GC unless it names one of the other GCs of a bundled lead)
const draftGc = (o, spec) => R.gcNames(o.gc_name, o.invitations).slice(1).find((g) => R.gcKey(g) === R.gcKey(spec.createdFor)) ?? o.gc_name;
const keyOf = (t) => (t.tradeId ? 'id:' + t.tradeId : 'n:' + nameKey(t.trade));

// Trades that match the same app trade (FRAMING and DRYWALL both match "Framing & Drywall") are one trade: their scope lines are put
// together, and so are their prices (no price when one of them has none, as for the proposal total).
function mergeByKey(list) {
  const by = new Map();
  for (const t of list) {
    const k = keyOf(t), e = by.get(k);
    if (!e) by.set(k, { ...t, items: [...t.items] });
    else { e.amount = e.amount == null || t.amount == null ? null : r2(e.amount + t.amount); e.items.push(...t.items); }
  }
  return [...by.values()];
}
// The AI's trades (from a preview) as { trade, tradeId, amount, items }, one per app trade.
async function aiTradesOf(spec) {
  const m = await matchTrades(spec.trades.map((t) => ({ trade: t.title, amount: t.total ?? 0 })));
  return mergeByKey(spec.trades.map((t, i) => ({ trade: t.title, tradeId: m[i].tradeId, amount: t.total, items: t.items })));
}

// Compares one submission with the AI's last proposal and saves it. Returns the comparison, or null when there is nothing to compare.
// `before` (backfill only): use the AI's proposals made up to that time, so an older bid version is not compared with a later preview.
export async function compareSubmission(submissionId, { before = null } = {}) {
  const [s] = await q(`SELECT s.id, s.opportunity_id, s.trades, s.price::float AS price, f.version AS file_version, f.meta AS file_meta, f.parsed AS file_parsed
    FROM submissions s JOIN opportunity_files f ON f.id=s.file_id WHERE s.id=$1 AND s.voided_at IS NULL`, [submissionId]);
  if (!s) return null;
  // the submitted PDF must have been read into trade prices: a proposal made here carries them; an uploaded one only when the AI read it
  const madeHere = s.file_version != null;
  const read = madeHere ? (s.file_meta?.trades || []).some((t) => Number(t?.amount) > 0) : (s.file_parsed?.trades || []).some((t) => t && Number(t.amount) > 0);
  const sent = (Array.isArray(s.trades) ? s.trades : []).filter((t) => Number(t?.amount) > 0);
  if (!read || !sent.length) return null;
  const [o] = await q('SELECT id, name, gc_name, invitations FROM opportunities WHERE id=$1', [s.opportunity_id]);
  const gc = s.file_meta?.gc || o.gc_name;   // a proposal for one of the other GCs of a bundled lead carries that GC's name
  // the last proposal the AI wrote for this lead and this GC
  const drafts = await q(`SELECT id, seq, input, created_at FROM estimate_drafts WHERE opportunity_id=$1 AND ($2::timestamptz IS NULL OR created_at <= $2) ORDER BY seq DESC`, [o.id, before]);
  let draft = null, spec = null;
  for (const d of drafts) { const sp = specOf(o, d.input); if (sp && R.gcKey(draftGc(o, sp)) === R.gcKey(gc)) { draft = d; spec = sp; break; } }
  if (!draft) return null;
  const ai = await aiTradesOf(spec);
  // the scope lines that were sent: a proposal made here is the preview it came from; an uploaded PDF has them when the AI read them
  let sentScope = null;
  if (madeHere && s.file_meta?.preview) {
    const [d] = await q('SELECT input FROM estimate_drafts WHERE opportunity_id=$1 AND seq=$2', [o.id, s.file_meta.preview]); const sp = d && specOf(o, d.input);
    if (sp) sentScope = (await aiTradesOf(sp)).map((t) => ({ trade: t.trade, tradeId: t.tradeId, items: t.items }));
  } else if (!madeHere && Array.isArray(s.file_parsed?.scope)) {
    const sc = s.file_parsed.scope.filter((x) => x && x.trade), m = await matchTrades(sc.map((x) => ({ trade: x.trade, amount: 0 })));
    sentScope = mergeByKey(sc.map((x, i) => ({ trade: x.trade, tradeId: m[i].tradeId, amount: 0, items: Array.isArray(x.items) ? x.items.map(String) : [] })));
  }
  const names = new Map((await q('SELECT id, name FROM trades WHERE id = ANY($1::uuid[])', [[...ai, ...sent].map((t) => t.tradeId).filter(Boolean)])).map((t) => [t.id, t.name]));
  const scopeFor = (k) => sentScope?.find((x) => keyOf(x) === k)?.items ?? null;
  const rows = [], seen = new Set();
  const lineDiff = (aiItems, sentItems) => {
    if (!sentScope || !sentItems) return { added: [], removed: [] };
    const a = new Map(aiItems.map((x) => [lineKey(x), x]).filter(([k]) => k)), b = new Map(sentItems.map((x) => [lineKey(x), x]).filter(([k]) => k));
    return { added: [...b].filter(([k]) => !a.has(k)).map(([, v]) => v.slice(0, 300)).slice(0, 30), removed: [...a].filter(([k]) => !b.has(k)).map(([, v]) => v.slice(0, 300)).slice(0, 30) };
  };
  for (const t of ai) {
    const k = keyOf(t); if (seen.has(k)) continue; seen.add(k);
    const sub = sent.find((x) => keyOf({ tradeId: x.tradeId, trade: x.name }) === k), name = names.get(t.tradeId) || (sub?.name ?? t.trade);
    if (!sub) { rows.push({ trade: name, tradeId: t.tradeId, ai: t.amount, submitted: null, diff: t.amount == null ? null : r2(-t.amount), pct: t.amount ? -100 : null, change: 'Removed By Estimator', added: [], removed: [] }); continue; }
    const amt = r2(Number(sub.amount)), diff = t.amount == null ? null : r2(amt - t.amount);
    rows.push({ trade: name, tradeId: t.tradeId, ai: t.amount, submitted: amt, diff, pct: diff == null ? null : pctOf(diff, t.amount), change: t.amount == null ? 'AI Left Unpriced' : Math.abs(diff) < 0.5 ? 'Same Price' : 'Price Changed', ...lineDiff(t.items, scopeFor(k)) });
  }
  for (const x of sent) {
    const k = keyOf({ tradeId: x.tradeId, trade: x.name }); if (seen.has(k)) continue; seen.add(k);
    rows.push({ trade: names.get(x.tradeId) || x.name, tradeId: x.tradeId ?? null, ai: null, submitted: r2(Number(x.amount)), diff: r2(Number(x.amount)), pct: null, change: 'Added By Estimator', added: (scopeFor(k) || []).slice(0, 30), removed: [] });
  }
  // the AI's total only when it priced every trade (as the proposal's own total): otherwise a price the estimator filled in would count as a difference
  const aiTotal = ai.length && ai.every((t) => t.amount != null) ? r2(ai.reduce((n, t) => n + t.amount, 0)) : null;
  const subTotal = r2(sent.reduce((n, t) => n + Number(t.amount), 0));
  await q(`INSERT INTO ai_submission_comparisons(opportunity_id,submission_id,draft_id,draft_seq,draft_at,gc,ai_total,submitted_total,scope_known,trades) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    ON CONFLICT (submission_id) DO UPDATE SET draft_id=EXCLUDED.draft_id, draft_seq=EXCLUDED.draft_seq, draft_at=EXCLUDED.draft_at, gc=EXCLUDED.gc, ai_total=EXCLUDED.ai_total, submitted_total=EXCLUDED.submitted_total, scope_known=EXCLUDED.scope_known, trades=EXCLUDED.trades, created_at=now()`,
  [o.id, s.id, draft.id, draft.seq, draft.created_at, gc, aiTotal, subTotal, !!sentScope, JSON.stringify(rows)]);
  return { submissionId: s.id, preview: draft.seq, gc, aiTotal, submittedTotal: subTotal, scopeKnown: !!sentScope, trades: rows };
}

// Submissions made before this was added (or while it failed): compared once, each with the AI's proposals made before its PDF was saved.
export async function compareMissing() {
  const rows = await q(`SELECT s.id, f.created_at FROM submissions s JOIN opportunity_files f ON f.id=s.file_id
    WHERE s.voided_at IS NULL AND EXISTS (SELECT 1 FROM estimate_drafts d WHERE d.opportunity_id=s.opportunity_id)
      AND NOT EXISTS (SELECT 1 FROM ai_submission_comparisons c WHERE c.submission_id=s.id)`);
  let n = 0; for (const r of rows) if (await compareSubmission(r.id, { before: r.created_at })) n++;
  return { compared: n };
}

const view = (c) => ({ id: c.id, submissionId: c.submission_id, version: c.version, submittedDate: c.submitted_date, preview: c.draft_seq, previewAt: c.draft_at, previewDate: c.draft_date, gc: c.gc,
  aiTotal: c.ai_total, submittedTotal: c.submitted_total, diff: c.ai_total == null ? null : r2(c.submitted_total - c.ai_total), pct: c.ai_total == null ? null : pctOf(c.submitted_total - c.ai_total, c.ai_total), scopeKnown: c.scope_known, trades: c.trades });
// draft_date: the day the AI's preview was made, in Eastern time (draft_at is a timestamp)
const SELECT = `SELECT c.id, c.opportunity_id, c.submission_id, c.draft_seq, c.draft_at, (c.draft_at AT TIME ZONE 'America/New_York')::date::text AS draft_date, c.gc, c.ai_total::float AS ai_total, c.submitted_total::float AS submitted_total, c.scope_known, c.trades,
  s.version, s.submitted_date::text AS submitted_date FROM ai_submission_comparisons c JOIN submissions s ON s.id=c.submission_id AND s.voided_at IS NULL`;

// The lead's comparisons, newest bid version first (a removed submission's comparison is not shown).
export async function forLead(opportunityId) {
  return { comparisons: (await q(`${SELECT} WHERE c.opportunity_id=$1 ORDER BY s.version DESC`, [opportunityId])).map(view) };
}

// The latest bid version of each lead that has a comparison, with the lead's details (for the report and the summary).
async function latestPerLead({ months = null } = {}) {
  return q(`SELECT DISTINCT ON (x.opportunity_id) x.*, o.name, o.proposal_id, o.project_type AS type, u.name AS estimator, u.email AS estimator_email FROM (${SELECT}) x
    JOIN opportunities o ON o.id=x.opportunity_id LEFT JOIN app_users u ON u.id=o.estimator_id
    WHERE $1::int IS NULL OR x.submitted_date::date >= (now() AT TIME ZONE 'America/New_York')::date - make_interval(months => $1::int)
    ORDER BY x.opportunity_id, x.version DESC`, [months]);
}

// One row per lead and trade, for Reports: AI price vs submitted price.
export async function reportRows() {
  const out = [];
  for (const c of await latestPerLead()) for (const t of c.trades) out.push({ proposalId: c.proposal_id, name: c.name, gc: c.gc, type: c.type, estimator: c.estimator || c.estimator_email || null, submittedDate: c.submitted_date,
    version: c.version, preview: c.draft_seq, trade: t.trade, change: t.change, aiPrice: t.ai, submittedPrice: t.submitted, difference: t.diff, differencePct: t.pct,
    linesAdded: c.scope_known ? t.added.length : null, linesRemoved: c.scope_known ? t.removed.length : null, addedLines: t.added.join('; '), removedLines: t.removed.join('; ') });
  return out;
}

// ---- learning: what the estimators changed, as a few lines for the estimating chat's instructions
const MAX_TRADES = 12, MAX_LINES = 3, MAX_CHARS = 2400;
const clip = (s, n = 90) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const signed = (p) => `${p > 0 ? '+' : ''}${p.toFixed(1)}%`;
// Per trade: in how many leads, how often the price was kept or changed, the average adjustment, and the scope lines most often changed.
export function summarize(comparisons) {
  const by = new Map();
  for (const c of comparisons) for (const t of c.trades) {
    const k = t.tradeId ? 'id:' + t.tradeId : 'n:' + nameKey(t.trade), s = by.get(k) ?? by.set(k, { trade: t.trade, leads: 0, both: 0, changed: 0, pcts: [], removed: 0, added: 0, addLines: new Map(), dropLines: new Map() }).get(k);
    s.leads++;
    if (t.change === 'Removed By Estimator') s.removed++; else if (t.change === 'Added By Estimator') s.added++; else { s.both++; if (t.change === 'Price Changed') s.changed++; if (t.pct != null) s.pcts.push(t.pct); }
    if (c.scope_known) for (const [list, into] of [[t.added, s.addLines], [t.removed, s.dropLines]]) for (const l of new Map(list.map((x) => [lineKey(x), x]))) { if (!l[0]) continue; const e = into.get(l[0]) ?? into.set(l[0], { text: l[1], n: 0 }).get(l[0]); e.n++; }
  }
  return [...by.values()].sort((a, b) => b.leads - a.leads || a.trade.localeCompare(b.trade)).map((s) => {
    const top = (m) => [...m.values()].filter((e) => e.n >= 2).sort((a, b) => b.n - a.n || a.text.localeCompare(b.text)).slice(0, MAX_LINES).map((e) => ({ text: e.text, leads: e.n }));
    return { trade: s.trade, leads: s.leads, kept: s.both, priceChanged: s.changed, avgPct: s.pcts.length ? Math.round((s.pcts.reduce((a, b) => a + b, 0) / s.pcts.length) * 10) / 10 : null, removed: s.removed, added: s.added, linesAdded: top(s.addLines), linesRemoved: top(s.dropLines) };
  });
}
// The text added to the AI's instructions; empty when there is nothing to learn from yet.
export async function learnedNotes() {
  const cs = await latestPerLead({ months: 12 }); if (!cs.length) return { leads: 0, trades: [], text: '' };
  const trades = summarize(cs), lines = [];
  for (const t of trades.slice(0, MAX_TRADES)) {
    const parts = [];
    if (t.kept) parts.push(`kept in ${t.kept}, price changed in ${t.priceChanged}${t.avgPct != null ? `, average change ${signed(t.avgPct)} from your price` : ''}`);
    if (t.removed) parts.push(`removed by the estimator in ${t.removed}`);
    if (t.added) parts.push(`added by the estimator in ${t.added} (you did not include it)`);
    let line = `- ${t.trade} (${t.leads} lead${t.leads === 1 ? '' : 's'}): ${parts.join('; ')}.`;
    if (t.linesAdded.length) line += ` Lines often added: ${t.linesAdded.map((x) => `"${clip(x.text)}" (${x.leads})`).join(', ')}.`;
    if (t.linesRemoved.length) line += ` Lines often removed: ${t.linesRemoved.map((x) => `"${clip(x.text)}" (${x.leads})`).join(', ')}.`;
    lines.push(line);
  }
  const head = `# What the estimators changed before submitting (last 12 months)\n\nFrom ${cs.length} lead${cs.length === 1 ? '' : 's'} where you wrote a proposal and byOther submitted one. A percentage is the submitted price compared with your price for the same trade. Start your proposals closer to what gets submitted; the plans, the estimating instructions and the estimating sheet still come first.\n\n`;
  let text = head; for (const l of lines) { if (text.length + l.length + 1 > MAX_CHARS) break; text += l + '\n'; }
  return { leads: cs.length, trades, text: text.trimEnd() };
}
