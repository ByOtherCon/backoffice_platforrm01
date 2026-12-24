// Painting, as the Paint tab of the estimating sheet prices it: labor per SF and per door, with the paint added on top: gallons for
// the coats the sheet names (primer and two finish) at the coverage per gallon and coat, plus the waste. Walls are measured to the
// ceiling, never to the deck. Then wallpaper install, the lift above 15 ft or the boom lift for exterior work, and the add-ons on
// every job (tape and paper, and the return trip on material, labor and tape).
import { below, right, left, leftPct, inRow, inRowPct, grab } from '../sheet.js';
import { line, pctLine, sum, n0, fmt, known, extraInputs, extraRates, extraLines } from '../common.js';

const S = 'Paint';
const EXTRAS = [
  { key: 'trimLf', unit: 'LF', label: 'Base and trim to paint', find: /^base \/ trim paint/i, words: /trim|paint.*base/i },
  { key: 'stainedDoors', unit: 'EA', label: 'Stained doors (leaf)', find: /^stained door/i },
  { key: 'stainedFrames', unit: 'EA', label: 'Stained door frames', find: /^stained door/i, pattern: /\+\s*\$\s?([\d,.]+)\s*per frame/i },
  { key: 'hmFrames', unit: 'EA', label: 'Hollow metal frames only (no door)', find: /^hm frame only/i },
];
// the paint rows: "$45/gal | 200 sq ft | (brand)"
const paint = (brand) => (wb) => { const s = wb.sheet(S); if (!s) return null; for (let r = 0; r < s.rows.length; r++) { const c = s.rows[r]; if (/^\$?\s?[\d.]+\s*\/\s*gal$/i.test(c[0] || '') && (brand ? new RegExp(brand, 'i').test(c[2] || '') : !(c[2] || ''))) return { price: grab(c[0], /([\d.]+)/), sf: grab(c[1], /([\d,]+)/) }; } return null; };
export default {
  key: 'painting', title: 'PAINTING', matches: /paint/i, sheet: S, overhead: true,
  inputs: [
    { key: 'wallSf', type: 'number', unit: 'SF', label: 'Interior walls to paint', takeoff: true, words: /wall|paint|\bpt-?\d/i, help: 'Length × ceiling height, not to the deck. Take out glass and openings. No ceiling: 20 ft.' },
    { key: 'ceilingSf', type: 'number', unit: 'SF', label: 'Ceilings to paint', takeoff: true, words: /ceil/i },
    { key: 'doors', type: 'number', unit: 'EA', label: 'Doors to paint', takeoff: true, words: /door/i },
    { key: 'exteriorSf', type: 'number', unit: 'SF', label: 'Exterior walls to paint', takeoff: true, words: /exterior|ext\b/i },
    { key: 'openDeckSf', type: 'number', unit: 'SF', label: 'Open deck or dryfall (labor only)', takeoff: true, words: /deck|dryfall/i, help: 'The sheet adds a surface factor for joists, fluting and ducts.' },
    { key: 'laborOnlySf', type: 'number', unit: 'SF', label: 'Epoxy, primer or floor sealer (labor only)', takeoff: true, words: /epoxy|sealer/i },
    ...extraInputs(EXTRAS),
    { key: 'wallpaperSf', type: 'number', unit: 'SF', label: 'Wallpaper to install (wallpaper by others)', takeoff: true, words: /wall ?paper|wallcovering|wc-?\d/i, help: 'Those walls get a Level 5 finish in Framing & Drywall.' },
    { key: 'brand', type: 'select', label: 'Paint', options: ['Standard', 'Benjamin Moore', 'Sherwin-Williams'], default: 'Standard' },
    { key: 'high', type: 'check', label: 'Painting above 15 ft inside (lift)', help: 'Leave off when Framing carries the one shared lift.' },
    { key: 'liftMonths', type: 'number', unit: 'months', label: 'Lift months', help: 'Blank: 1 month.' },
    { key: 'boom', type: 'check', label: 'Exterior building over 15 ft (boom lift)' },
  ],
  rates: [
    { key: 'std', label: 'Paint per gallon and coverage (standard)', read: paint(null) },
    { key: 'bm', label: 'Paint per gallon and coverage (Benjamin Moore)', read: paint('benjamin') },
    { key: 'sw', label: 'Paint per gallon and coverage (Sherwin-Williams)', read: paint('sherwin') },
    { key: 'coats', label: 'Coats (primer and finish)', read: inRow(S, /^price \d+ coats/i, /price\s*(\d+)\s*coats/i) },
    { key: 'waste', label: 'Paint waste (%)', read: inRowPct(S, /extra \d+(?:\.\d+)?% for material waste/i, /extra\s*(\d+(?:\.\d+)?)\s*%/i) },
    { key: 'walls', label: 'Wall painting labor per SF', read: right(S, /^labor$/i, /^walls$/i) },
    { key: 'ceilings', label: 'Ceiling painting labor per SF', read: right(S, /^labor$/i, /^ceiling$/i) },
    { key: 'doors', label: 'Door painting each', read: right(S, /^labor$/i, /^doors$/i) },
    { key: 'exterior', label: 'Exterior painting labor per SF', read: right(S, /^labor$/i, /^exterior$/i) },
    { key: 'openDeck', label: 'Open deck painting labor per SF', read: below(S, /^open deck paint labor$/i) },
    { key: 'deckFactor', label: 'Open deck surface factor (%)', read: inRowPct(S, /surface factor/i, /(\d+(?:\.\d+)?)\s*%\s*surface factor/i) },
    ...extraRates(S, EXTRAS),
    { key: 'returnTrip', label: 'Return trip for touch-ups (% of material, labor and tape)', read: leftPct(S, /^return trip/i) },
    { key: 'tapePaper', label: 'Tape, paper and misc. on every job', read: left(S, /^tape\/paper/i) },
    { key: 'wallpaper', label: 'Wallpaper install per SF', read: below(S, /^wall ?paper$/i) },
    { key: 'lift', label: 'Lift per month (painting above 15 ft)', read: inRow(S, /^interior painting above/i, /=\s*\$\s?([\d,]+)/) },
    { key: 'boom', label: 'Boom lift (exterior over 15 ft)', read: inRow(S, /boom lift/i, /\$\s?([\d,]+)/) },
  ],
  price(x, r, { flag, src }) {
    const out = [], brand = x.brand === 'Benjamin Moore' ? r.bm : x.brand === 'Sherwin-Williams' ? r.sw : r.std;
    const sf = n0(x.wallSf) + n0(x.ceilingSf) + n0(x.exteriorSf);
    if (sf) {
      // coats, waste and coverage all from the sheet; any of them missing leaves the paint unpriced
      const coats = r.coats, waste = r.waste, cover = brand?.sf || null, all = coats && waste !== null && cover;
      if (!all) flag('The paint coats, waste or coverage per gallon was not found on the sheet, so the paint material is not priced.');
      const gal = all ? Math.ceil(Math.round((sf * coats / cover) * (1 + waste) * 100) / 100) : null;
      out.push(line('Material', `Paint${x.brand && x.brand !== 'Standard' ? ` (${x.brand})` : ''}: ${fmt(sf)} SF × ${known(coats)} coats ÷ ${known(cover)} SF per gallon + ${waste === null ? '?' : fmt(waste * 100)}% waste, rounded up`, gal, 'gal', brand?.price ?? null, src));
    }
    if (n0(x.wallSf)) out.push(line('Labor', 'Paint walls', n0(x.wallSf), 'SF', r.walls, src));
    if (n0(x.ceilingSf)) out.push(line('Labor', 'Paint ceilings', n0(x.ceilingSf), 'SF', r.ceilings, src));
    if (n0(x.doors)) out.push(line('Labor', 'Paint doors', n0(x.doors), 'EA', r.doors, src));
    if (n0(x.exteriorSf)) out.push(line('Labor', 'Paint exterior', n0(x.exteriorSf), 'SF', r.exterior, src));
    if (n0(x.openDeckSf)) out.push(line('Labor', `Open deck / dryfall, labor only: ${fmt(n0(x.openDeckSf))} SF + ${r.deckFactor === null ? '?' : fmt(r.deckFactor * 100)}% for joists, fluting and ducts`, r.deckFactor === null ? null : n0(x.openDeckSf) * (1 + r.deckFactor), 'SF', r.openDeck, src));
    if (n0(x.laborOnlySf)) out.push(line('Labor', 'Epoxy / primer / floor sealer, labor only (no material priced)', n0(x.laborOnlySf), 'SF', r.openDeck, src));
    out.push(...extraLines(EXTRAS, x, r, src));
    if (n0(x.wallpaperSf)) out.push(line('Labor', 'Wallpaper install (wallpaper by others)', n0(x.wallpaperSf), 'SF', r.wallpaper, src));
    if (!out.length && !x.high && !x.boom) return out;
    // the return trip is on material, labor and tape, never on a lift
    const tape = line('Extras', 'Tape, paper and misc.', 1, 'EA', r.tapePaper, src);
    out.push(tape, pctLine('Extras', 'Return trip for touch-ups and prep (on material, labor and tape)', sum(out) + (tape.amount || 0), r.returnTrip, src));
    if (x.high) out.push(line('Extras', 'Lift for painting above 15 ft', n0(x.liftMonths) || 1, 'month', r.lift, src));
    if (x.boom) out.push(line('Extras', 'Boom lift, exterior over 15 ft', 1, 'EA', r.boom, src));
    return out;
  },
};
