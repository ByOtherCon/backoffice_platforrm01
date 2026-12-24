// Painting, as the Paint tab of the estimating sheet prices it: gallons for the coats the sheet names (1 primer, 2 finish; touch-ups are
// covered by the return trip) at the coverage per gallon plus the waste, labor per SF, per door, per frame and per LF of base or trim,
// open deck and floor coatings (labor only; open deck with the sheet's surface factor), wallpaper install (and the wallpaper at a live price when we furnish it), the lift above 15 ft inside
// and the boom lift for exterior work (both can be on one job), and the add-ons on every job (the return trip for touch-ups on the
// material, labor and tape, and the tape and paper).
import { below, right, left, leftPct, inRow, inRowPct, grab } from '../sheet.js';
import { line, pctLine, sum, n0, fmt, known } from '../common.js';

const S = 'Paint';
// the paint rows: "$N/gal | N sq ft per coat | (brand)"
const paint = (brand) => (wb) => { const s = wb.sheet(S); if (!s) return null; for (let r = 0; r < s.rows.length; r++) { const c = s.rows[r]; if (/^\$?\s?[\d.]+\s*\/\s*gal$/i.test(c[0] || '') && (brand ? new RegExp(brand, 'i').test(c[2] || '') : !(c[2] || ''))) return { price: grab(c[0], /([\d.]+)/), sf: grab(c[1], /([\d,]+)/) }; } return null; };
// "Open-deck SF + N% surface factor (joists, fluting, ducts)" → N/100; an open-deck cell with no factor (older sheets) is 0
const deckFactor = (wb) => { const s = wb.sheet(S), t = s?.below(s.findAfter([/^open deck paint labor$/i]))?.text; if (!t) return null; const m = grab(t, /\+\s*(\d+(?:\.\d+)?)\s*%\s*surface/i); return m === null ? 0 : m / 100; };
const used = (...keys) => (x) => keys.some((k) => n0(x[k]) > 0);
const live = 'Live price entered by the estimator';
export default {
  key: 'painting', title: 'PAINTING', matches: /paint/i, sheet: S, overhead: true,
  // Takeoff lines are guessed to the first box whose words match, so the wall words leave out the lines other boxes take, and the
  // stained doors and frames come before the painted doors. "Stain" is a whole word there, so a stainless steel door is not a stained
  // one (it is a Carpentry door install).
  inputs: [
    { key: 'wallSf', type: 'number', unit: 'SF', label: 'Interior walls to paint', takeoff: true, words: /^(?!.*(wall ?paper|wallcovering|exterior|\bext\b|ceil|deck|dryfall|epoxy|sealer|door|frame|\bbase\b|\btrim\b)).*(wall|paint|\bpt-?\d)/i, help: 'Wall SF by ceiling height. Open-ceiling areas: 20 ft default height.' },
    { key: 'ceilingSf', type: 'number', unit: 'SF', label: 'Ceilings to paint', takeoff: true, words: /^(?!.*(deck|dryfall)).*ceil/i },
    { key: 'hmFrames', type: 'number', unit: 'EA', label: 'Hollow metal (HM) frames to paint, no door', takeoff: true, words: /hm frame|hollow metal frame/i },
    { key: 'stainedFrames', type: 'number', unit: 'EA', label: 'Stained door frames', takeoff: true, words: /\bstain(ed|ing)?\b.*frame/i },
    { key: 'stainedDoors', type: 'number', unit: 'EA', label: 'Stained door leaves', takeoff: true, words: /\bstain(ed|ing)?\b.*door/i },
    { key: 'doors', type: 'number', unit: 'EA', label: 'Painted doors', takeoff: true, words: /door/i },
    { key: 'baseTrimLf', type: 'number', unit: 'LF', label: 'Base / trim to paint', takeoff: true, words: /\b(base|trim)\b.*paint|paint.*\b(base|trim)\b/i },
    { key: 'exteriorSf', type: 'number', unit: 'SF', label: 'Exterior walls to paint', takeoff: true, words: /exterior|\bext\b/i },
    { key: 'openDeckSf', type: 'number', unit: 'SF', label: 'Open deck / dryfall (labor only)', takeoff: true, words: /deck|dryfall/i, help: 'The sheet\'s surface factor (joists, fluting, ducts) is added to this SF.' },
    { key: 'floorCoatSf', type: 'number', unit: 'SF', label: 'Epoxy, primer or floor sealer (labor only)', takeoff: true, words: /epoxy|sealer/i },
    { key: 'wallpaperSf', type: 'number', unit: 'SF', label: 'Wallpaper to install', takeoff: true, words: /wall ?paper|wallcovering|wc-?\d/i, help: 'Install only; the client furnishes the wallpaper unless the box below is ticked. Those walls get a Level 5 finish in Framing & Drywall.' },
    { key: 'wallpaperOurs', type: 'check', label: 'Wallpaper furnished by us', help: 'The sheet has no wallpaper material rate: enter a live price below.' },
    { key: 'wallpaperRate', type: 'number', unit: '$/SF', label: 'Wallpaper material, live price per SF', help: 'Only when the wallpaper is furnished by us. Blank: the material is left unpriced and flagged.' },
    { key: 'intumescent', type: 'check', label: 'Intumescent coating on columns or steel', help: 'No rate on the sheet: flagged for the user to review.' },
    { key: 'brand', type: 'select', label: 'Paint', options: ['Standard', 'Benjamin Moore', 'Sherwin-Williams'], default: 'Standard' },
    { key: 'high', type: 'check', label: 'Painting above 15 ft inside (lift)', help: 'When several trades work high, the one shared lift is priced in the trade OVERALL RULES names (Framing).' },
    { key: 'liftMonths', type: 'number', unit: 'months', label: 'Lift months', help: 'Blank: 1 month.' },
    { key: 'boom', type: 'check', label: 'Exterior building over 15 ft (boom lift)', help: 'Can be on the same job as the inside lift.' },
  ],
  // the rates the v3.0 and v3.1 sheets added are reported missing only when their box is used (an older sheet does not have them)
  rates: [
    { key: 'std', label: 'Paint per gallon and coverage (standard)', read: paint(null) },
    { key: 'bm', label: 'Paint per gallon and coverage (Benjamin Moore)', read: paint('benjamin') },
    { key: 'sw', label: 'Paint per gallon and coverage (Sherwin-Williams)', read: paint('sherwin') },
    // "Price 3 coats on all walls (1 primer, 2 finish)" (older sheets: "... gallons of paint based on 4 coats ...")
    { key: 'coats', label: 'Coats (1 primer, 2 finish)', read: inRow(S, /^price \d+ coats|gallons of paint based on \d+ coats/i, /(?:price|based on)\s*(\d+)\s*coats/i) },
    { key: 'waste', label: 'Paint waste (%)', read: inRowPct(S, /extra \d+(?:\.\d+)?% for material waste/i, /extra\s*(\d+(?:\.\d+)?)\s*%/i) },
    { key: 'walls', label: 'Wall painting labor per SF', read: right(S, /^labor$/i, /^walls$/i) },
    { key: 'ceilings', label: 'Ceiling painting labor per SF', read: right(S, /^labor$/i, /^ceiling$/i) },
    { key: 'doors', label: 'Door painting each', read: right(S, /^labor$/i, /^doors$/i) },
    { key: 'exterior', label: 'Exterior painting labor per SF', read: right(S, /^labor$/i, /^exterior$/i) },
    { key: 'hmFrame', label: 'HM frame painting (no door) each', read: right(S, /^labor$/i, /^hm frame/i), when: used('hmFrames') },
    { key: 'stainLeaf', label: 'Stained door per leaf', read: inRow(S, /^stained door/i, /\$\s?([\d,]+)\s*per leaf/i), when: used('stainedDoors') },
    { key: 'stainFrame', label: 'Stained door frame each', read: inRow(S, /^stained door/i, /\+\s*\$\s?([\d,]+)\s*per frame/i), when: used('stainedFrames') },
    { key: 'baseTrim', label: 'Base / trim painting per LF', read: inRow(S, /^base\s*\/\s*trim paint/i, /\$\s?([\d.]+)\s*\/\s*LF/i), when: used('baseTrimLf') },
    { key: 'openDeck', label: 'Open deck painting labor per SF', read: below(S, /^open deck paint labor$/i) },
    { key: 'deckFactor', label: 'Open deck surface factor (%)', read: deckFactor, when: used('openDeckSf') },
    { key: 'returnTrip', label: 'Return trip for touch-ups (% of material, labor and tape)', read: leftPct(S, /^return trip/i) },
    { key: 'tapePaper', label: 'Tape, paper and misc. on every job', read: left(S, /^tape\/paper/i) },
    { key: 'wallpaper', label: 'Wallpaper install per SF', read: below(S, /^wall ?paper$/i) },
    // "Interior painting above 15' → add 1 month lift = $N" (older sheets: "Painting above 15' | Add 1 month lift = ...")
    { key: 'lift', label: 'Lift per month (interior painting above 15 ft)', read: inRow(S, /painting above/i, /=\s*\$\s?([\d,]+)/) },
    { key: 'boom', label: 'Boom lift (exterior over 15 ft)', read: inRow(S, /boom lift/i, /\$\s?([\d,]+)/) },
  ],
  price(x, r, { flag, src, job = {} }) {
    const out = [], brand = x.brand === 'Benjamin Moore' ? r.bm : x.brand === 'Sherwin-Williams' ? r.sw : r.std;
    const sf = n0(x.wallSf) + n0(x.ceilingSf) + n0(x.exteriorSf), L = (d, q, u, rate) => { if (q) out.push(line('Labor', d, q, u, rate, src)); };
    if (sf) {
      // coats, waste and coverage all from the sheet; any of them missing leaves the paint unpriced
      const coats = r.coats, waste = r.waste, cover = brand?.sf || null, all = coats && waste !== null && cover;
      if (!all) flag('The paint coats, waste or coverage per gallon was not found on the sheet, so the paint material is not priced.');
      const gal = all ? Math.ceil(Math.round((sf * coats / cover) * (1 + waste) * 100) / 100) : null;
      out.push(line('Material', `Paint${x.brand && x.brand !== 'Standard' ? ` (${x.brand})` : ''}: ${fmt(sf)} SF × ${known(coats)} coats ÷ ${known(cover)} SF per gallon + ${waste === null ? '?' : fmt(waste * 100)}% waste, rounded up`, gal, 'gal', brand?.price ?? null, src));
      if (waste) flag('Paint waste per the current sheet; MF-26 still open on the v3.0 CHANGES tab asks whether the v3.0 buffer removal also removes it.');
      if (n0(x.exteriorSf)) flag('Exterior paint material is priced at the coats and coverage of the interior walls; the Exterior row does not say whether paint is added: confirm.');
    }
    L('Paint walls', n0(x.wallSf), 'SF', r.walls);
    L('Paint ceilings', n0(x.ceilingSf), 'SF', r.ceilings);
    L('Paint doors', n0(x.doors), 'EA', r.doors);
    L('Paint HM frames (no door)', n0(x.hmFrames), 'EA', r.hmFrame);
    L('Stained doors (per leaf)', n0(x.stainedDoors), 'leaf', r.stainLeaf);
    L('Stained door frames', n0(x.stainedFrames), 'EA', r.stainFrame);
    L('Paint base / trim', n0(x.baseTrimLf), 'LF', r.baseTrim);
    L('Paint exterior', n0(x.exteriorSf), 'SF', r.exterior);
    // open deck SF + the surface factor (joists, fluting, ducts exist only on an open deck); floor coatings at the same rate, no factor
    const deck = n0(x.openDeckSf), floor = n0(x.floorCoatSf);
    if (deck) out.push(line('Labor', `Open deck / dryfall, labor only (no material priced): ${fmt(deck)} SF + ${r.deckFactor === null ? '?' : fmt(r.deckFactor * 100)}% surface factor`, r.deckFactor === null ? null : deck * (1 + r.deckFactor), 'SF', r.openDeck, src));
    L('Epoxy / primer / floor sealer, labor only (no material priced)', floor, 'SF', r.openDeck);
    if (deck || floor) flag('Open-deck / floor paint material is not priced (PT-02 still open on the v3.0 CHANGES tab).');
    // wallpaper furnished by us: the material at a live price (the sheet has no rate for it); with no price the line stays unpriced
    const wp = n0(x.wallpaperSf);
    L(`Wallpaper install (wallpaper ${x.wallpaperOurs ? 'by us' : 'by others'})`, wp, 'SF', r.wallpaper);
    if (x.wallpaperOurs && wp) {
      const wpRate = n0(x.wallpaperRate) || null;
      out.push(line('Material', 'Wallpaper material, furnished by us (live price)', wp, 'SF', wpRate, live));
      if (!wpRate) flag('Wallpaper material is ours on this job: there is no material rate on the sheet, so enter its live price.');
    }
    if (x.intumescent) flag('Intumescent coating: no rate on the sheet; review it with the user.');
    // the lifts are not in the return trip and never get the night differential; the boom (exterior) is not the shared lift
    if (x.high) out.push({ ...line('Extras', 'Lift for painting above 15 ft', n0(x.liftMonths) || 1, 'month', r.lift, src), lift: true });
    if (x.boom) out.push({ ...line('Extras', 'Boom lift, exterior over 15 ft', 1, 'EA', r.boom, src), lift: false });
    if (!out.length) return out;
    // the add-ons on every job: tape and paper, and the return trip on the material, labor and tape (not the lifts, not the hotel)
    const tape = line('Extras', 'Tape, paper and misc.', 1, 'EA', r.tapePaper, src);
    out.push(pctLine('Extras', 'Return trip for touch-ups and prep (on the material, labor and tape)', sum([...out.filter((l) => l.group === 'Material' || l.group === 'Labor'), tape]), r.returnTrip, src), tape);
    if (job.far) flag('Hotel nights entered by hand: the Paint percentage under "Hotel days per trade" on OVERALL RULES is not applied (OR-08 still open on the v3.0 CHANGES tab asks what it means).');
    return out;
  },
};
