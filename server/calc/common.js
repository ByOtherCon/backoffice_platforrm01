// What every trade in the Price Calculator shares: pricing lines, rounding, and the rules from OVERALL RULES on the estimating sheet
// (Overhead & Insurance on every trade except Demolition and Concrete Cutting; the night differential and the hotel for far jobs, per trade).
import { wholeUp } from '../proposalDoc.js';
import { inRow, inRowPct } from './sheet.js';

export const r2 = (n) => Math.round(Number(n) * 100) / 100;
export const ceil = (n) => Math.ceil(r2(n));   // round up, ignoring float dust (2.0000001 is 2)
export const n0 = (v) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : 0; };   // an input as a number; blank or negative is 0
export const fmt = (n, d = 2) => Number(n).toLocaleString('en-US', { maximumFractionDigits: d });
export const rateText = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: Math.abs(n % 1) > 0.0001 ? 2 : 0, maximumFractionDigits: 4 });
export const usd = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: Math.abs(n % 1) > 0.0001 ? 2 : 0, maximumFractionDigits: 2 });
// A pricing line. group: Material, Labor, Equipment or Extras. A rate not on the sheet leaves the line unpriced (amount null).
export const line = (group, description, quantity, unit, rate, source) => { const q = quantity === null || quantity === undefined ? null : r2(quantity), priced = rate !== null && rate !== undefined && q !== null;   // a quantity the sheet cannot give stays unknown, never 0
  return { group, description, quantity: q, unit, rate: rate === null || rate === undefined ? null : rate, amount: priced ? r2(q * rate) : null, source }; };   // the amount is the quantity shown times the rate
// how many units a total makes when the sheet gives the size of one unit, rounded up (a tape roll's LF, a bucket's SF); null when the
// sheet does not give it, so the line is left unpriced rather than counted with a number of our own
export const per = (total, size) => (size ? Math.ceil(r2(total / size)) : null);
export const known = (n) => (n === null || n === undefined ? '?' : fmt(n));
// A percentage line: quantity is the base in dollars, rate the percentage (5 = 5%).
export const pctLine = (group, description, base, pct, source) => ({ group, description, quantity: r2(base), unit: '%', rate: pct === null ? null : r2(pct * 100), amount: pct === null ? null : r2(base * pct), source });
export const sum = (lines) => r2(lines.reduce((a, l) => a + (l.amount || 0), 0));

// The rates every trade uses, from OVERALL RULES.
export const COMMON_RATES = [
  { key: 'overhead', label: 'Overhead & Insurance (OVERALL RULES)', read: inRowPct('OVERALL RULES', /overhead\s*&\s*insurance/i, /(\d+(?:\.\d+)?)\s*%/) },
  { key: 'mall', label: 'Night/after-hours differential (OVERALL RULES)', read: inRowPct('OVERALL RULES', /^night\/after-hours/i, /\+\s*(\d+(?:\.\d+)?)\s*%/) },
  { key: 'hotel', label: 'Hotel per room per night (OVERALL RULES)', read: inRow('OVERALL RULES', /travel: hotel when/i, /\$\s?(\d[\d,]*(?:\.\d+)?)\s*\/\s*(?:night|day)/i) },
  { key: 'rooms', label: 'Hotel rooms (OVERALL RULES)', read: inRow('OVERALL RULES', /travel: hotel when/i, /×\s*(\d+)\s*rooms?/i) },
];

// The job-wide answers every trade uses.
export const JOB_INPUTS = [
  { key: 'mall', type: 'check', label: 'Night work required by the plans', help: 'Only when a plan note restricts the work to nights or 3rd shift. Adds the night differential to every trade.' },
  { key: 'far', type: 'check', label: 'More than 60 driving miles from Davenport, FL 33897', help: 'Adds hotel nights per trade (enter them in each trade).' },
];
export const NIGHT_INPUT = { key: 'nightLabor', type: 'number', unit: '$', label: 'Labor inside the all-in prices, for the night differential', help: 'Night work only. The sheet gives one price for material and labor on some lines; enter how much of them is labor.', mall: true };
export const HOTEL_INPUT = { key: 'hotelDays', type: 'number', unit: 'nights', label: 'Hotel nights for this trade', help: 'Only when the job is more than 60 driving miles away and the trade is there 2 crew days or more. The rooms a night are as the sheet says.', far: true };

// Fixed-price extras a tab lists one by one: { key, unit, label, group?, find, pattern?, words? } → the box, the rate and the line.
export const extraInputs = (list) => list.map((e) => ({ key: e.key, type: 'number', unit: e.unit, label: e.label, ...(e.words ? { takeoff: true, words: e.words } : {}), ...(e.help ? { help: e.help } : {}) }));
export const extraRates = (sheet, list) => list.map((e) => ({ key: `x_${e.key}`, label: e.label, read: inRow(sheet, e.find, e.pattern || /\$\s?([\d,]*\.?\d+)/) }));
// A line whose one price holds material and labor together: the night differential cannot tell its labor by itself.
export const allIn = (l) => ({ ...l, allIn: true });
export const extraLines = (list, x, r, src) => list.filter((e) => n0(x[e.key])).map((e) => (e.allIn ? allIn : (l) => l)(line(e.group || 'Labor', e.label, n0(x[e.key]), e.unit, r[`x_${e.key}`], src)));

// Finishes a trade: the night differential, then Overhead & Insurance (not on Demolition or Concrete Cutting), then the hotel, which
// carries no Overhead & Insurance. The night differential is on labor only: never on material, rentals, lifts or add-ons. The labor
// inside an all-in price is what the estimator enters; until then that part is left unpriced.
// Returns the lines, the price (whole dollars, rounded up) and whether every line is priced.
export function finish(lines, { r, job = {}, input = {}, overhead = true, where }) {
  const kept = lines.filter((l) => l.amount === null || l.amount > 0), out = kept.map(({ allIn: _, ...l }) => l);
  if (job.mall) {
    const labor = sum(kept.filter((l) => l.group === 'Labor' && !l.allIn)), mixed = kept.some((l) => l.allIn), given = mixed ? n0(input.nightLabor) : 0;
    if (labor + given) out.push(pctLine('Extras', 'Night differential, on labor only', labor + given, r.mall, `${where}: OVERALL RULES`));
    if (mixed && !given) out.push(pctLine('Extras', 'Night differential on the labor inside the all-in prices (labor not entered)', 0, null, `${where}: OVERALL RULES`));
  }
  if (overhead) { const s = sum(out); if (s) out.push(pctLine('Extras', 'Overhead & Insurance', s, r.overhead, `${where}: OVERALL RULES`)); }
  const days = n0(input.hotelDays);
  if (job.far && days) out.push(line('Extras', `Hotel: ${fmt(days)} night${days === 1 ? '' : 's'} × ${r.rooms === null ? '?' : fmt(r.rooms, 0)} rooms (no Overhead & Insurance)`, days * (r.rooms ?? 0), 'room-night', r.rooms === null ? null : r.hotel, `${where}: OVERALL RULES`));
  const complete = out.every((l) => l.amount !== null);
  return { lines: out, total: out.length ? wholeUp(sum(out)) : 0, complete };
}
