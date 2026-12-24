// What every trade in the Price Calculator shares: pricing lines, rounding, and the rules from OVERALL RULES on the estimating sheet:
// Overhead & Insurance on every trade except the ones OVERALL RULES names (Demolition and Concrete Cutting in v3.1), the night/after-hours
// differential on labor only and only for a trade the plan notes restrict to night work, the phasing flag, and the hotel for far jobs
// (per night, a separate line with no Overhead & Insurance).
import { wholeUp } from '../proposalDoc.js';
import { inRowPct, grab } from './sheet.js';

export const r2 = (n) => Math.round(Number(n) * 100) / 100;
export const ceil = (n) => Math.ceil(r2(n));   // round up, ignoring float dust (2.0000001 is 2)
export const n0 = (v) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : 0; };   // an input as a number; blank or negative is 0
export const fmt = (n, d = 2) => Number(n).toLocaleString('en-US', { maximumFractionDigits: d });
export const rateText = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: Math.abs(n % 1) > 0.0001 ? 2 : 0, maximumFractionDigits: 4 });
export const usd = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: Math.abs(n % 1) > 0.0001 ? 2 : 0, maximumFractionDigits: 2 });
// A pricing line. group: Material, Labor, Equipment or Extras. A rate not on the sheet leaves the line unpriced (amount null).
// The night differential is taken on Labor lines only. A Labor line priced at an all-in rate (labor and material in one rate) is marked
// { ...line(...), allIn: true }; it gets the differential only on its labor share ({ laborShare: 0.6 }) when the sheet gives one.
// Lifts, rentals and add-ons go in Equipment or Extras, never Labor; a lift line can be marked { lift: true } for the shared-lift rule.
export const line = (group, description, quantity, unit, rate, source) => { const q = quantity === null || quantity === undefined ? null : r2(quantity), priced = rate !== null && rate !== undefined && q !== null;   // a quantity the sheet cannot give stays unknown, never 0
  return { group, description, quantity: q, unit, rate: rate === null || rate === undefined ? null : rate, amount: priced ? r2(q * rate) : null, source }; };   // the amount is the quantity shown times the rate
// how many units a total makes when the sheet gives the size of one unit, rounded up (a tape roll's LF, a bucket's SF); null when the
// sheet does not give it, so the line is left unpriced rather than counted with a number of our own
export const per = (total, size) => (size ? Math.ceil(r2(total / size)) : null);
export const known = (n) => (n === null || n === undefined ? '?' : fmt(n));
// A percentage line: quantity is the base in dollars, rate the percentage (5 = 5%).
export const pctLine = (group, description, base, pct, source) => ({ group, description, quantity: r2(base), unit: '%', rate: pct === null || pct === undefined ? null : r2(pct * 100), amount: pct === null || pct === undefined ? null : r2(base * pct), source });
export const sum = (lines) => r2(lines.reduce((a, l) => a + (l.amount || 0), 0));
// does a trade go by a name written on the sheet ("Concrete Cutting", "FRAMING", "Demo")? By its title, tab or key, ignoring case.
export const named = (t, name) => { const n = String(name || '').trim().toLowerCase(); return !!n && [t.title, t.sheet, t.key].some((s) => String(s || '').toLowerCase().includes(n)); };

// The rates every trade uses, from OVERALL RULES. v3.1 names the hotel in the Overhead & Insurance cell too ("no O&I on hotel"), so the
// hotel is read from the cell that names the hotel and gives a $ price. The keys marked optional are never reported as missing: without
// them the calculator does as the trade file says (oiExcept), has no crew-day minimum (hotelMinDays) or shares no lift (liftBy).
const OR = 'OVERALL RULES', HOTEL = /hotel.*\$\s?\d/i;
// the text of the hotel rule: the row of the cell that names the hotel with a $ price, or, when the price is in a cell of its own, the
// first row that names the hotel and then a $ price
const hotelText = (wb) => { const s = wb.sheet(OR); if (!s) return '';
  const at = s.find(HOTEL); if (at) return s.rowText(at);
  const r = s.rows.findIndex((row) => HOTEL.test(row.filter(Boolean).join(' '))); return r < 0 ? '' : s.rowText({ r }); };
const inHotel = (re) => (wb) => grab(hotelText(wb), re);
export const COMMON_RATES = [
  { key: 'overhead', label: 'Overhead & Insurance (OVERALL RULES)', read: inRowPct(OR, /overhead\s*&\s*insurance/i, /(\d+(?:\.\d+)?)\s*%/) },
  // "... applies to every trade EXCEPT Demolition and Concrete Cutting (both priced at cost)" → ['Demolition', 'Concrete Cutting']
  { key: 'oiExcept', label: 'Trades without Overhead & Insurance (OVERALL RULES)', optional: true, read: (wb) => { const s = wb.sheet(OR), m = s?.rowText(s.find(/overhead\s*&\s*insurance/i)).match(/\bexcept\s+([^(.;:]+)/i);
    return m ? m[1].split(/\s*(?:,|&|\band\b)\s*/i).map((n) => n.trim()).filter(Boolean) : null; } },
  // "Night/after-hours +20%" in v3.1, "Mall/night differential (+25%)" before
  { key: 'mall', label: 'Night/after-hours differential (OVERALL RULES)', read: inRowPct(OR, /night\/after-hours|mall\/night differential/i, /\+\s*(\d+(?:\.\d+)?)\s*%/) },
  { key: 'hotel', label: 'Hotel per room per night (OVERALL RULES)', read: inHotel(/hotel[^$]*\$\s?(\d[\d,]*(?:\.\d+)?)/i) },
  { key: 'rooms', label: 'Hotel rooms (OVERALL RULES)', read: inHotel(/[×x]\s*(\d+)\s*rooms?/i) },
  { key: 'hotelMinDays', label: 'Hotel minimum crew-days (OVERALL RULES)', optional: true, read: inHotel(/(?:≥|>=|at least)\s*(\d+)\s*crew-?days?/i) },
  { key: 'farMiles', label: 'Hotel distance in miles (OVERALL RULES)', optional: true, read: inHotel(/>\s*(\d+)\s*(?:driving\s*)?mi/i) },
  // "... >60 DRIVING miles from Davenport, FL 33897 AND ..." → { text: 'Davenport, FL 33897' }: where the miles are counted from
  { key: 'farFrom', label: 'Hotel distance counted from (OVERALL RULES)', optional: true, read: (wb) => { const m = hotelText(wb).match(/\bmi(?:les?)?\.?\s+from\s+(.+?)\s*(?:\band\b|—|–|[()]|;|,\s*\$|\.\s|$)/i); return m && m[1].trim() ? { text: m[1].trim() } : null; } },
  // "Lifts: ONE shared lift (~1 month) carried by FRAMING when several trades work high" → { trade: 'FRAMING' }
  { key: 'liftBy', label: 'Shared lift carried by (OVERALL RULES)', optional: true, read: (wb) => { const s = wb.sheet(OR), m = s?.rowText(s.find(/shared lift/i)).match(/carried by\s+(.+?)\s+(?:when|if)\b/i); return m ? { trade: m[1].trim() } : null; } },
];

// The job-wide answers every trade uses. The distance in the far label is the one on the sheet when it is read (jobInputs).
export const JOB_INPUTS = [
  { key: 'mall', type: 'check', label: 'Plan notes require night / 3rd-shift work (mall or open-air center)', help: 'Sets every trade to night work unless a trade says otherwise. The night differential is added on labor only.' },
  { key: 'nightNote', type: 'text', label: 'The plan note that requires night work', help: 'Quote the note; it goes in the chat with the prices.' },
  { key: 'far', type: 'check', label: 'Past the hotel distance on OVERALL RULES (driving miles)', help: 'Hotel nights per trade (enter them in each trade), only for a trade with at least the crew-days OVERALL RULES asks for.' },
  { key: 'phased', type: 'check', label: 'Phased project', help: 'The phasing differential is not priced; each trade is flagged to review it.' },
];
// the place the driving miles are counted from: as OVERALL RULES says it, else the office the older sheets meant
export const farFrom = (r = {}) => r.farFrom?.text || 'Davenport, FL 33897';
export const jobInputs = (r = {}) => JOB_INPUTS.map((i) => (i.key === 'far' ? { ...i, label: r.farMiles ? `More than ${fmt(r.farMiles)} driving miles from ${farFrom(r)}` : `Past the hotel distance on OVERALL RULES (driving miles from ${farFrom(r)})` } : i));
export const HOTEL_INPUT = { key: 'hotelDays', type: 'number', unit: 'nights', label: 'Hotel nights for this trade', help: 'Only when this trade has at least the crew-days OVERALL RULES asks for. Per room per night × the rooms the sheet says, as a separate line with no Overhead & Insurance.', far: true };
// Night work is decided per trade: the plan notes restrict a trade's work to night or 3rd shift. The job box sets every trade; a trade can say otherwise.
export const NIGHT = { job: 'Same as the job', yes: 'Night / 3rd shift', no: 'Standard hours' };
export const NIGHT_INPUT = { key: 'night', type: 'select', label: 'Night work for this trade', options: Object.values(NIGHT), default: NIGHT.job, help: 'Night / 3rd shift only when the plan notes restrict this trade\'s work to night or 3rd shift. The night differential is added on labor only.' };
export const nightOf = (x = {}, job = {}) => (x.night === NIGHT.yes ? true : x.night === NIGHT.no ? false : !!job.mall);

// Finishes a trade, after its own lines:
// - the night/after-hours differential, when the trade works at night: on its Labor lines only (never material, rentals, lifts or add-ons);
//   an all-in Labor line only by its labor share, and when the sheet does not give the share, an unpriced line and a flag;
// - the phasing flag on a phased project;
// - Overhead & Insurance on everything above, when the trade carries it;
// - the hotel on a far job, last, so it carries no Overhead & Insurance: the nights entered (or the trade's own count, hotelNights) × the
//   rooms × the rate per room per night. When the trade knows its crew-days (crewDays) and they are fewer than the sheet's minimum, no hotel.
// allInQuestion: the open question on the sheet about the labor share, named in that flag. flag(message) adds a flag to the trade.
// minimum: the trade's minimum charge, { amount, label, crewDays, group, source } (a trade sets it as ctx.minimum in price()). It is
// worked out here, first, on the lines as they are after the shared lift is taken out, so a trade whose lift went to another trade is
// still topped up to its minimum. When every line is priced and they come to less than the amount, a line for the difference is added
// (group Labor unless it says otherwise, so the night differential is taken on it like the labor it stands for); when the minimum
// applies, its crewDays (when given) count as the trade's crew-days for the hotel.
// Returns the lines, the price (whole dollars, rounded up), whether every line is priced, the hotel nights and whether the minimum applied.
export function finish(lines, { r, job = {}, input = {}, overhead = true, night, crewDays = null, hotelNights = null, minimum = null, allInQuestion = null, where, flag = () => {} }) {
  const src = `${where}: OVERALL RULES`, out = lines.filter((l) => l.amount === null || l.amount > 0);
  let atMin = false;
  const minAmount = minimum && Number.isFinite(Number(minimum.amount)) ? Number(minimum.amount) : 0;
  if (minAmount > 0 && out.length) {
    const got = sum(out);
    if (!out.every((l) => l.amount !== null)) flag(`${minimum.label || 'Minimum charge'}: not checked, because some lines are not priced.`);
    else if (got < minAmount) {
      atMin = true;
      out.push(line(minimum.group || 'Labor', `${minimum.label || 'Minimum charge'} (the lines above come to ${usd(got)})`, 1, 'EA', r2(minAmount - got), minimum.source || src));
      const md = Number(minimum.crewDays);
      if (Number.isFinite(md) && md > 0) { crewDays = Math.max(Number(crewDays) || 0, md); if (hotelNights !== null && hotelNights !== undefined) hotelNights = Math.max(n0(hotelNights), Math.ceil(r2(md))); }
    }
  }
  const labor = out.filter((l) => l.group === 'Labor');
  if (night ?? nightOf(input, job)) {
    const share = (l) => (!l.allIn ? 1 : Number.isFinite(l.laborShare) ? l.laborShare : null);
    const base = r2(labor.reduce((a, l) => a + (share(l) === null ? 0 : (l.amount || 0) * share(l)), 0)), open = labor.filter((l) => share(l) === null);
    if (base) out.push(pctLine('Extras', 'Night/after-hours differential (labor only)', base, r.mall, src));
    if (open.length) {
      out.push(pctLine('Extras', 'Night/after-hours differential on all-in rates (the labor share is not on the sheet)', sum(open), null, src));
      flag(`Night differential not priced on the all-in rates (${open.map((l) => l.description.split(/[(:]/)[0].trim()).join('; ')}): the sheet does not give their labor share${allInQuestion ? ` (${allInQuestion})` : ''}.`);
    }
    if (labor.length && !String(job.nightNote || '').trim()) flag('Night work: quote the plan note that restricts this trade to night / 3rd shift (OVERALL RULES).');
  }
  if (job.phased && labor.length) flag('Phased project: the phasing differential is not priced by default (OVERALL RULES). Review it; if it is priced, it is field labor only, as a separate optional line.');
  if (overhead) { const s = sum(out); if (s) out.push(pctLine('Extras', 'Overhead & Insurance', s, r.overhead, src)); }
  let nights = 0;
  if (job.far && out.length) {
    const min = r.hotelMinDays, days = crewDays === null || crewDays === undefined ? null : Number(crewDays);
    if (days !== null && min && days < min) flag(`No hotel: this trade has ${fmt(days)} crew-day${days === 1 ? '' : 's'}, fewer than the ${fmt(min)} OVERALL RULES asks for.`);
    else {
      nights = n0(input.hotelDays) || n0(hotelNights);
      if (nights) {
        out.push(line('Extras', `Hotel: ${fmt(nights)} night${nights === 1 ? '' : 's'} × ${r.rooms === null ? '?' : fmt(r.rooms, 0)} rooms (no Overhead & Insurance)`, r.rooms === null ? null : nights * r.rooms, 'room-night', r.rooms === null ? null : r.hotel, src));
        if (days === null && min) flag(`Hotel only when this trade has at least ${fmt(min)} crew-days on site (OVERALL RULES): check it.`);
      }
    }
  }
  const complete = out.every((l) => l.amount !== null);
  return { lines: out, total: out.length ? wholeUp(sum(out)) : 0, complete, nights, minimum: atMin };
}
