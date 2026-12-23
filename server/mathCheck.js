// The platform's own check of a preview's math, with no AI: every line's quantity × rate, the lines against the trade's price, and
// each rate the AI says came from the estimating sheet against the numbers that are really on the sheet. The estimator sees what does
// not match on the preview, and the AI is told so it can send a corrected preview.
import { wholeUp } from './proposalDoc.js';

const money = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: Math.abs(n % 1) > 0.0001 ? 2 : 0, maximumFractionDigits: 2 });
const qtyText = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 3 });
const isTotalLine = (l) => /^\s*(sub\s*-?\s*total|total|grand total|trade total)\b/i.test(l.description || '');
const pct = (l) => /%|percent/i.test(l.unit || '');
// what a line should come to: quantity × rate (a rate in a % unit is a percentage)
const expected = (l) => (l.quantity === null || l.rate === null ? null : Math.round(l.quantity * (pct(l) ? l.rate / 100 : l.rate) * 100) / 100);

// Line and total arithmetic for the trades of a proposal spec (proposalSpec(...).trades). Each problem: { trade, message }.
export function arithmetic(trades) {
  const out = [];
  for (const t of trades || []) {
    const lines = t.method?.lines || []; if (!lines.length) continue;
    let sum = 0, priced = 0;
    for (const l of lines) {
      if (isTotalLine(l)) continue;
      const e = expected(l);
      if (e !== null && l.amount !== null && Math.abs(e - l.amount) > Math.max(1, Math.abs(e) * 0.005)) out.push({ trade: t.title, message: `${l.description}: ${qtyText(l.quantity)} × ${pct(l) ? l.rate + '%' : money(l.rate)} = ${money(e)}, but the line says ${money(l.amount)}.` });
      const v = l.amount ?? e; if (v !== null) { sum += v; priced++; }
    }
    if (priced && t.total !== null && t.total !== undefined) {
      const due = wholeUp(sum);
      if (Math.abs(due - t.total) > Math.max(2, t.total * 0.005)) out.push({ trade: t.title, message: `The lines add up to ${money(Math.round(sum * 100) / 100)}, but the price is ${money(t.total)}.` });
    }
  }
  return out;
}

// Every number written on the estimating sheet, with the forms a rate is commonly used in (a percentage either way, the +5% fire-rated
// and +15% specialty prices the sheet describes).
export function sheetNumbers(text) {
  const set = new Set(), add = (n) => { if (Number.isFinite(n)) set.add(Math.round(n * 10000) / 10000); };
  for (const m of String(text || '').matchAll(/(?<![\w.])\$?\s?(\d{1,3}(?:,\d{3})+|\d+)?(\.\d+)?/g)) {
    if (!m[1] && !m[2]) continue; const n = Number(`${(m[1] || '0').replace(/,/g, '')}${m[2] || ''}`);
    for (const v of [n, n / 100, n * 100, n * 1.05, n * 1.15, n * 1.1]) add(v);
  }
  return set;
}
const onSheet = (set, r) => { for (const d of [0, 0.01, -0.01, 0.005, -0.005]) if (set.has(Math.round((r + d) * 10000) / 10000)) return true; return false; };
// Rates the AI says came from the estimating sheet but that are not on it. Lines priced live, from a quote, by the estimator, or as an
// allowance are not checked.
export function sheetRates(trades, sheetText) {
  if (!String(sheetText || '').trim()) return [];
  const set = sheetNumbers(sheetText), out = [];
  for (const t of trades || []) for (const l of t.method?.lines || []) {
    if (l.rate === null || l.rate === 0 || isTotalLine(l)) continue;
    const src = l.source || ''; if (!/sheet|estimating|v\d/i.test(src) || /live|quote|vendor|supplier|estimator|user|allowance|assum|market/i.test(src)) continue;
    if (!onSheet(set, l.rate)) out.push({ trade: t.title, message: `${l.description}: the rate ${pct(l) ? l.rate + '%' : money(l.rate)} is not on the estimating sheet (the line says "${src.slice(0, 80)}").` });
  }
  return out;
}

// The text the AI is given with the preview: what to fix, or nothing when everything adds up.
export function checkNote(problems) {
  if (!problems.length) return '';
  return ` The platform checked the math and found ${problems.length} problem${problems.length === 1 ? '' : 's'}: ${problems.map((p) => `${p.trade}: ${p.message}`).join(' ')} Correct them and send preview_proposal again, or tell the estimator why the numbers are right.`;
}
