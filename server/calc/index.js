// The Price Calculator: prices a takeoff against the estimating sheet with no AI. The estimator (or a PlanSwift export) gives the
// quantities; each trade's rules from the estimating sheet are applied in code, with every rate read from the sheet workbook in
// SharePoint (see sheet.js). The result is the same kind of pricing lines the AI shows on a preview, and can be put into the
// estimating chat so the AI writes the scope around these prices.
import path from 'node:path';
import { q } from '../db.js';
import { bad, HttpError } from '../http.js';
import { Workbook, readRates } from './sheet.js';
import { COMMON_RATES, jobInputs, farFrom, HOTEL_INPUT, NIGHT_INPUT, nightOf, named, finish, fmt, usd, rateText } from './common.js';
import { xlsxGrid } from '../xlsx.js';
import { estimatingSheet, newestFirst } from '../estimateChat.js';
import * as H from '../priceHistory.js';
import demolition from './trades/demolition.js';
import framing from './trades/framing.js';
import act from './trades/act.js';
import concrete from './trades/concrete.js';
import carpentry from './trades/carpentry.js';
import painting from './trades/painting.js';
import plumbing from './trades/plumbing.js';

export const TRADES = [demolition, framing, act, concrete, carpentry, painting, plumbing];
const byKey = new Map(TRADES.map((t) => [t.key, t]));   // a Map: a key such as "constructor" is not a trade
const tradeKeys = (on) => [...new Set(Array.isArray(on) ? on.map(String) : [])].filter((k) => byKey.has(k));   // each trade once
export const MAX_ROWS = 300, MAX_TAKEOFF = 2000;
// every trade also has the night select and the hotel nights (a trade may word the hotel help its own way: hotelHelp)
const inputsOf = (t) => [...t.inputs, NIGHT_INPUT, t.hotelHelp ? { ...HOTEL_INPUT, help: t.hotelHelp } : HOTEL_INPUT];
// a saved trade's inputs in today's boxes: a trade with old boxes (legacy: true, never shown) moves their values into its new ones (upgrade)
const upgraded = (t, x) => (t?.upgrade && x && typeof x === 'object' ? t.upgrade(x) : x);

// The calculator's form, as the screen draws it. With the workbook, the far-job label gives the sheet's distance and each trade's
// "at cost" mark follows the trades OVERALL RULES names without Overhead & Insurance. Old boxes kept only for saved leads are not shown.
export const definitions = (wb = null) => { const v = wb ? readRates(wb, COMMON_RATES).v : {};
  return { job: jobInputs(v), trades: TRADES.map((t) => ({ key: t.key, title: t.title, sheet: t.sheet, overhead: overheadOf(t, v.oiExcept), inputs: inputsOf(t).filter((i) => !i.legacy).map(({ words, read, ...i }) => ({ ...i, takeoff: i.takeoff || false })) })) }; };

// The workbook in use: the sheet chosen in Admin, AI Estimating; with no choice, the Excel file in the Estimating Sheet folder that has the
// trade tabs (the newest version that has OVERALL RULES).
export async function workbookInUse(sheet = null) {
  const sh = sheet ?? await estimatingSheet();
  const list = [...(sh.workbooks || [])].sort(newestFirst), wb = list.find((w) => w.sheets.some((s) => /^overall rules$/i.test(s.name.trim()))) || list.find((w) => /estimat/i.test(w.name)) || list[0];
  return { wb: wb ? new Workbook(wb.sheets, wb.name, wb.modified) : null, connected: !!sh.connected, problems: sh.problems || [], files: (sh.files || []).map((f) => f.name), chosen: sh.choice?.name ?? null };
}
export const noBook = (chosen, connected) => (!connected ? 'SharePoint is not connected, so the estimating sheet cannot be read.' : chosen ? (/\.xlsx$/i.test(chosen) ? `The sheet chosen in Admin, AI Estimating (${chosen}) could not be read just now, so no rates can be read. Try again in a minute; the reason is in the problems listed for the sheet.` : `The sheet chosen in Admin, AI Estimating (${chosen}) is not an Excel workbook, so no rates can be read. Choose the Excel sheet there.`) : 'No Excel estimating sheet was found in the Estimating Sheet folder in SharePoint, so no rates can be read.');

const label = (wb) => (wb ? wb.name.replace(/\.xlsx$/i, '') : 'the estimating sheet');

// Clean numbers and choices from what the screen sends.
const clean = (t, x) => {
  const o = {}; if (!x || typeof x !== 'object') x = {};
  for (const i of inputsOf(t)) {
    const v = x[i.key];
    if (i.type === 'rows') o[i.key] = (Array.isArray(v) ? v : []).slice(0, MAX_ROWS).map((r) => Object.fromEntries(i.columns.map((c) => [c.key, cleanOne(c, r?.[c.key])])));
    else o[i.key] = cleanOne(i, v);
  }
  return o;
};
const cleanOne = (i, v) => {
  if (i.type === 'check') return v === undefined || v === null ? i.default ?? false : !!v;
  if (i.type === 'number') { const n = Number(String(v ?? '').replace(/[$,\s]/g, '')); return v === '' || v === null || v === undefined || !Number.isFinite(n) ? null : Math.max(0, Math.min(n, 1e9)); }
  if (i.type === 'select') return i.options.includes(String(v)) ? String(v) : i.default ?? i.options[0];
  return String(v ?? '').slice(0, 200);
};

// The job-wide answers, cleaned: { mall (plan notes require night work), nightNote (the note), far, phased }.
const jobOf = (j) => ({ mall: !!j?.mall, nightNote: String(j?.nightNote ?? '').trim().slice(0, 200), far: !!j?.far, phased: !!j?.phased });
// Does the trade carry Overhead & Insurance? As OVERALL RULES says when it names the trades without it; otherwise as the trade file says.
export const overheadOf = (t, except) => (Array.isArray(except) ? !except.some((n) => named(t, n)) : t.overhead);
// A lift line: marked lift, or a lift rental or add-on by its words (a boom lift for exterior work is its own thing, not the shared lift).
const isLift = (l) => l.lift === true || (l.lift !== false && l.group !== 'Labor' && /\blift\b/i.test(l.description) && !/\bboom\b/i.test(l.description));
// OVERALL RULES: one shared lift, carried by the trade it names (Framing), when several trades work high; a trade lift only when that trade
// alone works high. When more than one trade has a lift, the carrier keeps its lift and the others' are taken out, each with a flag.
function shareLift(priced, by) {
  const high = priced.filter((p) => p.lines.some(isLift)); if (!by || high.length < 2) return;
  const carrier = high.find((p) => named(p.t, by)) || high[0], names = high.map((p) => p.t.title).join(', ');
  for (const p of high) if (p !== carrier) { p.lines = p.lines.filter((l) => !isLift(l)); p.flags.push(`No lift on this trade: ${names} work high, so one shared lift is carried by ${carrier.t.title} (OVERALL RULES).`); }
  carrier.flags.push(named(carrier.t, by) ? `This trade's lift is the one shared lift for ${names} (OVERALL RULES).` : `One shared lift for ${names} is carried here: OVERALL RULES says ${by} carries it, but ${by} has no lift on this job. Check it.`);
}
// Prices the job: { job: { mall, nightNote, far, phased }, on: [trade keys], trades: { key: inputs } } against a workbook. Each trade's own
// lines first, then the shared lift across trades, then each trade is finished (night differential, Overhead & Insurance, hotel).
export function priceJob(wb, inputs = {}) {
  const job = jobOf(inputs.job), where = label(wb);
  const common = readRates(wb, COMMON_RATES), priced = [];
  for (const key of tradeKeys(inputs.on)) {
    const t = byKey.get(key), given = inputs.trades?.[key], x = clean(t, given), own = readRates(wb, t.rates), r = { ...common.v, ...own.v }, flags = [];
    // more rows than the calculator takes: the rest are not priced, so the trade is not complete
    const cut = t.inputs.filter((i) => i.type === 'rows' && Array.isArray(given?.[i.key]) && given[i.key].length > MAX_ROWS);
    for (const i of cut) flags.push(`${i.label}: only the first ${MAX_ROWS} rows are priced; the other ${given[i.key].length - MAX_ROWS} are not.`);
    // ctx.night says whether the trade works at night; a trade may set ctx.crewDays (for the hotel minimum), ctx.hotelNights (its own nights)
    // and ctx.minimum (its minimum charge, { amount, label, crewDays }: worked out in finish(), after the shared lift is taken out)
    const night = nightOf(x, job), ctx = { flag: (m) => flags.push(m), src: `${where}: ${t.sheet}`, where, job, night };
    priced.push({ t, key, x, own, r, flags, cut, night, ctx, lines: t.price(x, r, ctx) });
  }
  shareLift(priced, common.v.liftBy?.trade);
  const trades = priced.map(({ t, key, x, own, r, flags, cut, night, ctx, lines }) => {
    const oi = overheadOf(t, common.v.oiExcept);
    if (oi !== t.overhead) flags.push(`OVERALL RULES ${oi ? 'adds' : 'leaves out'} Overhead & Insurance for this trade; the calculator followed the sheet.`);
    const done = finish(lines, { r, job, input: x, overhead: oi, night, crewDays: ctx.crewDays ?? null, hotelNights: ctx.hotelNights ?? null, minimum: ctx.minimum ? { source: ctx.src, ...ctx.minimum } : null, allInQuestion: t.allInQuestion || null, where, flag: ctx.flag });
    // a rate is reported missing only when it is used: the common ones by the rule that uses them, a trade's own unless its spec's when(x) says it is not used
    const used = { overhead: oi, mall: done.lines.some((l) => /^Night\/after-hours differential \(labor only\)/.test(l.description)), hotel: done.nights > 0, rooms: done.nights > 0 };
    const missing = [...own.missing.filter((m) => { const s = t.rates.find((s) => s.key === m.key); return !s?.when || s.when(x); }), ...common.missing.filter((m) => used[m.key])];
    const unpriced = done.lines.filter((l) => l.amount === null).map((l) => l.description);
    return { key, title: t.title, overhead: oi, night, lines: done.lines, total: done.total, complete: done.complete && !cut.length, flags, missing: missing.map((m) => m.label), unpriced };
  });
  const total = trades.reduce((n, t) => n + t.total, 0);
  return { sheet: wb ? { name: wb.name, version: wb.version, modified: wb.modified } : null, job, farMiles: common.v.farMiles, farFrom: farFrom(common.v), trades, total, complete: trades.every((t) => t.complete) };
}

// The prices as text for the estimating chat: the AI uses them as they are and writes the scope.
export function chatText(result) {
  // night work per trade with labor (and the plan note); the standard-hours proposal note once for the trades with labor not at night; far; phased
  const j = result.job || {}, hasLabor = (t) => t.lines.some((l) => l.group === 'Labor'), night = result.trades.filter((t) => t.night && hasLabor(t)), standard = result.trades.filter((t) => !t.night && hasLabor(t));
  const out = [`Use these prices from the Price Calculator (worked out by the platform from ${result.sheet ? result.sheet.name : 'the estimating sheet'}, no AI). Put each trade's lines in the preview's pricing method exactly as given, with the same totals; do not reprice them. A percentage line goes in as its base for the quantity, % for the unit and the percent for the rate. Write the scope for each trade from the plans.`
    + (night.length ? ` Night / 3rd-shift work for ${night.map((t) => t.title).join(', ')}${j.nightNote ? `; the plan note: "${j.nightNote}"` : ''}.` : '')
    + (standard.length ? ` ${standard.map((t) => t.title).join(', ')} ${standard.length === 1 ? 'is' : 'are'} priced at standard hours: note on the proposal that the labor rate may increase if the Landlord requires after-hours work (no % or $).` : '')
    + (j.far ? ` The job is ${result.farMiles ? `more than ${fmt(result.farMiles)} driving miles` : 'past the hotel distance on OVERALL RULES'} from ${result.farFrom || farFrom()}.` : '')
    + (j.phased ? ' The project is phased: the phasing differential is not priced; flag it to the user.' : '')];
  for (const t of result.trades) {
    out.push('', `${t.title}: ${usd(t.total)}${t.complete ? '' : ' (not complete: see below)'}${t.overhead ? '' : ' (at cost, no Overhead & Insurance)'}${t.night ? ' (night / 3rd shift)' : ''}`);
    for (const l of t.lines) out.push(`- ${l.description}: ${l.unit === '%' ? `${l.rate ?? '?'}% of ${usd(l.quantity)}` : `${l.quantity === null ? '?' : fmt(l.quantity)} ${l.unit} × ${l.rate === null ? 'no rate' : rateText(l.rate)}`} = ${l.amount === null ? 'not priced' : usd(l.amount)} (${l.source})`);
    for (const f of [...t.flags, ...t.missing.map((m) => `Not found on the sheet: ${m}`)]) out.push(`- FLAG: ${f}`);
  }
  return out.join('\n');
}

// ------------------------------------------------------------------ the lead's calculator
const oppOk = async (id) => { const [o] = await q('SELECT id, merged_into FROM opportunities WHERE id=$1', [id]); if (!o) throw new HttpError(404, 'Opportunity not found.'); if (o.merged_into) throw new HttpError(409, 'This job was bundled into another lead. Open the main lead.'); };
const chosenKeys = async (id) => { const names = (await q('SELECT t.name FROM opportunity_considered_trades c JOIN trades t ON t.id=c.trade_id WHERE c.opportunity_id=$1', [id])).map((r) => r.name); return TRADES.filter((t) => names.some((n) => t.matches.test(n))).map((t) => t.key); };
// the calculator's prices against past jobs (a trade with a line left unpriced is not compared: its total is not the whole price)
const pastJobsOf = async (opportunityId, result) => {
  if (!result?.trades?.length) return null;
  const c = await H.checkFor(opportunityId, result.trades.map((t) => ({ trade: t.title, amount: t.complete ? t.total : null }))).catch(() => null);
  return c && { needsSf: c.needsSf, sf: c.sf, trades: c.trades.map((t) => ({ trade: t.trade, flag: t.flag, enough: t.enough, message: t.message })), summary: H.summaryLine(c), notCompared: H.notComparedLine(c) };
};
// the saved inputs as the screen shows them: old boxes moved into today's (plumbing piping saved before piping by size becomes piping rows)
const savedInputs = (inputs) => (inputs?.trades && typeof inputs.trades === 'object' ? { ...inputs, trades: Object.fromEntries(Object.entries(inputs.trades).map(([k, x]) => [k, upgraded(byKey.get(k), x)])) } : inputs);
export async function getCalc(opportunityId) {
  await oppOk(opportunityId);
  const [c] = await q('SELECT c.inputs, c.takeoff, c.result, c.updated_at, u.name AS updated_by FROM estimate_calcs c LEFT JOIN app_users u ON u.id=c.updated_by WHERE c.opportunity_id=$1', [opportunityId]);
  const { wb, connected, problems, chosen } = await workbookInUse();
  return { defs: definitions(wb), saved: c ? { inputs: savedInputs(c.inputs), takeoff: c.takeoff?.rows ? { ...c.takeoff, rows: await withMatches(c.takeoff.rows) } : c.takeoff, result: c.result, pastJobs: await pastJobsOf(opportunityId, c.result), updatedAt: c.updated_at, updatedBy: c.updated_by } : null, chosen: await chosenKeys(opportunityId),
    sheet: { connected, name: wb?.name || null, version: wb?.version || null, modified: wb?.modified || null, problems: wb ? problems : [...problems, noBook(chosen, connected)] } };
}
export async function saveCalc(user, opportunityId, inputs) {
  await oppOk(opportunityId);
  const { wb, chosen, connected } = await workbookInUse();
  if (!wb) throw bad(noBook(chosen, connected).replace('no rates can be read', 'nothing can be priced'));
  const keep = { job: jobOf(inputs?.job), on: tradeKeys(inputs?.on), trades: {} };
  for (const k of keep.on) keep.trades[k] = upgraded(byKey.get(k), clean(byKey.get(k), inputs.trades?.[k]));
  const result = priceJob(wb, { ...keep, trades: Object.fromEntries(keep.on.map((k) => [k, inputs.trades?.[k]])) });   // priced from what was sent, so rows over the limit are flagged
  await q(`INSERT INTO estimate_calcs(opportunity_id,inputs,result,updated_by,updated_at) VALUES ($1,$2,$3,$4,now())
    ON CONFLICT (opportunity_id) DO UPDATE SET inputs=$2, result=$3, updated_by=$4, updated_at=now()`, [opportunityId, JSON.stringify(keep), JSON.stringify(result), user.id]);
  return { result, text: chatText(result), pastJobs: await pastJobsOf(opportunityId, result) };
}

// ------------------------------------------------------------------ PlanSwift takeoffs
const UNIT = [[/^(sf|sq\.?\s*ft\.?|ft2|ft²|square feet|sqft|area)$/i, 'SF'], [/^(lf|ln\.?\s*ft\.?|lin\.?\s*ft\.?|ft|feet|linear feet|length)$/i, 'LF'], [/^(ea|each|ct|count|#|qty|no\.?|pcs?)$/i, 'EA'], [/^(cy|cu\.?\s*yd\.?|yd3)$/i, 'CY']];
export const unitOf = (u) => { const s = String(u || '').trim(); for (const [re, v] of UNIT) if (re.test(s)) return v; return s.slice(0, 12); };
const isNum = (v) => /^-?\$?\s?[\d,]*\.?\d+\s*$/.test(String(v ?? '').trim()) && String(v).trim() !== '';
const toNum = (v) => Number(String(v).replace(/[$,\s]/g, ''));
// A CSV or tab-separated export. One separator per file (tabs when the first lines have them), so "1,200" stays one number in a
// tab-separated file; a quote starts a quoted cell only at the start of a cell, so an inch mark (3-5/8") is just a character.
export const csvRows = (text) => {
  const head = text.split(/\r?\n/).slice(0, 5).join('\n'), sep = head.includes('\t') ? '\t' : ',';
  const rows = []; let row = [], cell = '', inQ = false, quoted = false;
  for (let i = 0; i < text.length; i++) { const ch = text[i];
    if (inQ) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; } else cell += ch; }
    else if (ch === '"' && cell === '' && !quoted) { inQ = true; quoted = true; }
    else if (ch === sep) { row.push(cell); cell = ''; quoted = false; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; quoted = false; }
    else cell += ch; }
  if (cell || row.length) { row.push(cell); rows.push(row); } return rows.map((r) => r.map((c) => c.trim())); };
// The rows of a takeoff: { name, quantity, unit }. A header row (Name/Item/Condition + Quantity/Qty, or Length/Area/Count columns) is
// used when there is one; otherwise each row's first text is the name and the first number after it the quantity, with a unit after it.
// a quantity column: Qty, Quantity, "Qty 1", "Quantity (LF)", Total Qty; never a cost, price or $ column, and never a bare "Total" (usually the cost)
const QTY = /^(?:total\s+)?(?:qty|quantity)(?![a-z])(?!.*(?:cost|price|\$))|^quantity\s*total$/i, MEASURE = /^(length|area|count)\b(?!.*(cost|price|\$))/i;
export function takeoffRows(sheets) {
  const out = [];
  for (const rows of sheets) {
    const hi = rows.slice(0, 20).findIndex((r) => r.some((c) => /^(name|item|condition|description|takeoff item)s?$/i.test(c)) && r.some((c) => QTY.test(c) || MEASURE.test(c)));
    if (hi >= 0) {
      const h = rows[hi], nameCol = h.findIndex((c) => /^(name|item|condition|description|takeoff item)s?$/i.test(c)), unitCol = h.findIndex((c) => /^(unit|units|uom|u\/m|um)$/i.test(c));
      // Length / Area / Count columns when there are any (each with its unit); otherwise the quantity column. A cost or price column is never a quantity.
      const qtyCol = h.findIndex((c) => QTY.test(c)), byMeasure = h.some((c) => MEASURE.test(c));
      const measures = !byMeasure && qtyCol >= 0 ? [{ c: qtyCol, unit: null }] : h.map((c, i) => ({ c: i, unit: /^length/i.test(c) ? 'LF' : /^area/i.test(c) ? 'SF' : /^count/i.test(c) ? 'EA' : null })).filter((m) => m.unit);
      for (const r of rows.slice(hi + 1)) { const name = String(r[nameCol] || '').trim(); if (!name || /^(grand )?total\b/i.test(name)) continue;
        for (const m of measures) if (isNum(r[m.c]) && toNum(r[m.c]) > 0) out.push({ name, quantity: toNum(r[m.c]), unit: m.unit || (unitCol >= 0 ? unitOf(r[unitCol]) : unitOf(r[m.c + 1])) }); }
      continue;
    }
    for (const r of rows) { const ni = r.findIndex((c) => c && !isNum(c)); if (ni < 0) continue; const qi = r.findIndex((c, i) => i > ni && isNum(c)); if (qi < 0) continue;
      const name = r[ni].trim(); if (/^(grand )?total\b/i.test(name) || toNum(r[qi]) <= 0) continue; out.push({ name, quantity: toNum(r[qi]), unit: unitOf(r[qi + 1]) }); }
  }
  return out;
}
export const nameKey = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 200);
// what each row fills in: the match saved for that name, or a guess by the words and the unit (shown as a guess until it is kept)
const UNIT_OK = { SF: ['SF'], LF: ['LF'], EA: ['EA', 'banks', 'sheets'] };
export function guess(row) {
  const u = row.unit;
  for (const t of TRADES) for (const i of t.inputs) {
    if (!i.takeoff || !i.words || !i.words.test(row.name) || (t.takeoffNeeds && !t.takeoffNeeds.test(row.name))) continue;
    const want = i.type === 'rows' ? (i.takeoff === 'lf' ? 'LF' : 'EA') : i.unit;
    if (!u || (Object.hasOwn(UNIT_OK, u) ? UNIT_OK[u] : [u]).includes(want)) return { trade: t.key, input: i.key };
  }
  return null;
}
// what each takeoff line fills in: the company's saved choice for that name ("nothing" included), or a guess by its words and unit
async function withMatches(rows) {
  const saved = new Map((await q('SELECT name_key, trade, input FROM calc_matches WHERE name_key = ANY($1)', [rows.map((r) => nameKey(r.name))])).map((m) => [m.name_key, m]));
  return rows.map((r) => { const s = saved.get(nameKey(r.name)), t = s && byKey.get(s.trade), ok = t && t.inputs.some((i) => i.key === s.input && i.takeoff);
    return { name: r.name, quantity: r.quantity, unit: r.unit, match: ok ? { trade: s.trade, input: s.input, saved: true } : s && s.input === '' ? null : guess(r), ...(s && s.input === '' ? { nothing: true } : {}) }; });
}
export async function readTakeoff(opportunityId, filename, bytes) {
  await oppOk(opportunityId);
  const ext = path.extname(String(filename || '')).toLowerCase();
  if (!['.xlsx', '.csv', '.txt'].includes(ext)) throw bad('Load the PlanSwift takeoff as an Excel (.xlsx) or CSV file.');
  const sheets = ext === '.xlsx' ? (await xlsxGrid(bytes)).map((s) => s.rows) : [csvRows(bytes.toString('utf8').replace(/^﻿/, ''))];
  const all = takeoffRows(sheets); if (!all.length) throw bad('No quantities were found in that file. Export the takeoff from PlanSwift with the item names and quantities.');
  if (all.length > MAX_TAKEOFF) throw bad(`That takeoff has ${all.length} lines; the calculator reads up to ${MAX_TAKEOFF}. Export the takeoff by trade or by sheet.`);
  const takeoff = { name: String(filename).slice(0, 200), rows: (await withMatches(all.map(({ name, quantity, unit }) => ({ name, quantity, unit })))) };
  await q(`INSERT INTO estimate_calcs(opportunity_id,takeoff) VALUES ($1,$2) ON CONFLICT (opportunity_id) DO UPDATE SET takeoff=$2`, [opportunityId, JSON.stringify(takeoff)]);
  return takeoff;
}
// Keep what a takeoff name fills in, for the whole company (input '' means "nothing": do not guess for this name again).
export async function saveMatch(user, name, trade, input) {
  const key = nameKey(name); if (!key) throw bad('Which takeoff item?');
  if (input) { const t = byKey.get(trade); if (!t || !t.inputs.some((i) => i.key === input && i.takeoff)) throw bad('That is not a box the takeoff can fill.'); }
  await q(`INSERT INTO calc_matches(name_key,name,trade,input,updated_by,updated_at) VALUES ($1,$2,$3,$4,$5,now())
    ON CONFLICT (name_key) DO UPDATE SET name=$2, trade=$3, input=$4, updated_by=$5, updated_at=now()`, [key, String(name).slice(0, 200), input ? trade : '', input || '', user.id]);
  return { ok: true };
}
