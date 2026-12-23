// What every trade in the Price Calculator shares: pricing lines, rounding, and the rules from OVERALL RULES on the estimating sheet
// (Overhead & Insurance on every trade except Demolition; the mall/night differential and the hotel for far jobs, per trade).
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
  { key: 'mall', label: 'Mall/night differential (OVERALL RULES)', read: inRowPct('OVERALL RULES', /mall\/night differential/i, /\+\s*(\d+(?:\.\d+)?)\s*%/) },
  { key: 'hotel', label: 'Hotel per room per day (OVERALL RULES)', read: inRow('OVERALL RULES', /hotel/i, /\$\s?(\d[\d,]*(?:\.\d+)?)/) },
  { key: 'rooms', label: 'Hotel rooms (OVERALL RULES)', read: inRow('OVERALL RULES', /hotel/i, /×\s*(\d+)\s*rooms?/i) },
];

// The job-wide answers every trade uses.
export const JOB_INPUTS = [
  { key: 'mall', type: 'check', label: 'Enclosed mall or night work', help: 'Adds the mall/night differential to every trade.' },
  { key: 'far', type: 'check', label: 'More than 60 miles from Davenport, FL 33897', help: 'Adds hotel days per trade (enter them in each trade).' },
];
export const HOTEL_INPUT = { key: 'hotelDays', type: 'number', unit: 'days', label: 'Hotel days for this trade', help: 'Only when the job is more than 60 miles away. The rooms a day are as the sheet says.', far: true };

// Finishes a trade: the mall/night differential and the hotel when they apply, then Overhead & Insurance (not on Demolition).
// Returns the lines, the price (whole dollars, rounded up) and whether every line is priced.
export function finish(lines, { r, job = {}, input = {}, overhead = true, where }) {
  const out = lines.filter((l) => l.amount === null || l.amount > 0);
  const base = sum(out);
  if (job.mall && base) out.push(pctLine('Extras', 'Mall/night differential', base, r.mall, `${where}: OVERALL RULES`));
  const days = n0(input.hotelDays);
  if (job.far && days) out.push(line('Extras', `Hotel: ${fmt(days)} day${days === 1 ? '' : 's'} × ${r.rooms === null ? '?' : fmt(r.rooms, 0)} rooms`, days * (r.rooms ?? 0), 'room-day', r.rooms === null ? null : r.hotel, `${where}: OVERALL RULES`));
  if (overhead) { const s = sum(out); if (s) out.push(pctLine('Extras', 'Overhead & Insurance', s, r.overhead, `${where}: OVERALL RULES`)); }
  const complete = out.every((l) => l.amount !== null);
  return { lines: out, total: out.length ? wholeUp(sum(out)) : 0, complete };
}
