// Demolition, as the Demolition tab of the estimating sheet prices it: at cost (no Overhead & Insurance).
// - Crew-day tasks: ceilings (SF ÷ SF per day; ACT rounded up, a drywall ceiling rounded down when it is within the sheet's few SF of a
//   full day), wiring and conduit to the panel, walk-in coolers, kitchen hoods, restaurant miscellaneous, the strip-out allowance and other
//   days, × the crew's day rate; the haul adder when the dumpster cannot stage close by (so many crew-days per demo crew-day).
// - Per-SF, per-LF and per-count lines: walls, wall tile and FRP, column finishes, CMU openings, storefront, each floor by its material
//   (tile/VCT, carpet and base, other floors, residue, adhesive grinding), curbs, fixtures, signs (interior and exterior), roll-up doors,
//   entry gates (per day) and awnings; ductwork of unknown quantity and the light fixture pull-down per block of store SF (lift included).
// - The rentals (walk-behind and ride-on floor scrapers, the lift by working week) as their own lines. The sheet's minimum charge is passed
//   to finish() as ctx.minimum, which tops the trade up to it after the shared lift is taken out.
// The hotel nights are the crew-days (OVERALL RULES: "Demo = crew-days"), passed to finish() as ctx.crewDays and ctx.hotelNights.
// An older sheet that gives carpet as SF per day with its own day rate still prices carpet that way.
import { below, inRow, grab, num } from '../sheet.js';
import { line, n0, fmt, ceil, r2, usd, rateText, known } from '../common.js';

const S = 'Demolition';
// a rate captured from the cell under a label ("Tile / VCT / ceramic $3.50/SF · Carpet (incl. base) $1.50/SF ..." under Floor Removal);
// with fallback, the cell's number when the pattern is not there, but only when the cell gives one $ amount (an older sheet's one floor
// rate, "$2.00/sq ft (own line)"); a cell with several $ amounts and no match is left unread, so the rate is reported missing
const belowGrab = (label, re, fallback = false) => (wb) => {
  const s = wb.sheet(S), t = s?.below(s.find(label))?.text, got = grab(t, re);
  return got ?? (fallback && (String(t ?? '').match(/\$/g) || []).length === 1 ? num(t) : null);
};
// carpet and base: { perSf } as v3.1 gives it (the carpet row, or the Floor Removal cell), or { perDay, dayRate } on an older sheet
const carpet = (wb) => {
  const row = (re) => inRow(S, /^carpet \+ base removal$/i, re)(wb), perSf = row(/\$\s?([\d.,]+)\s*\/\s*SF/i);
  if (perSf !== null) return { perSf };
  const perDay = row(/([\d,]+)\s*SF\s*\/\s*day/i), dayRate = row(/\$\s?([\d,]+)\s*\/\s*day/i);
  if (perDay !== null || dayRate !== null) return { perDay, dayRate };
  const cell = belowGrab(/^floor removal$/i, /carpet[^$]*\$\s?([\d.,]+)/i)(wb); return cell === null ? null : { perSf: cell };
};
// text from the tab that goes on the proposal (not a price), as { text }
const saidRight = (label) => (wb) => { const s = wb.sheet(S), t = s?.right(s.find(label))?.text; return t ? { text: t.replace(/[.\s]+$/, '') } : null; };
const DC = /^day-count discipline$/i;
const used = (...keys) => (x) => keys.some((k) => n0(x[k]) || x[k] === true);

export default {
  key: 'demolition', title: 'DEMOLITION', matches: /demo/i, sheet: S, overhead: false, takeoffNeeds: /demo|remov|\bexist/i,   // a takeoff line is demolition only when it says so
  // The tab's labor price by time, for pricing crew hours on an extra work ticket: the crew's day rate and the cell's own words, which
  // say how many people and hours make that day ("$N/day (N men × N hrs × $N/hr)"). An older sheet gives only the day rate.
  crewDay: (wb) => { const s = wb.sheet(S), at = s?.find(/^labor rate$/i), cell = s?.below(at); return cell ? { rate: num(cell.text), label: 'Labor Rate', text: cell.text } : null; },
  // in the order a takeoff line is matched: the narrower words first (wall tile before tile, carpet and residue before other floors,
  // storefront before walls, exterior signs before signs)
  inputs: [
    { key: 'deck', type: 'number', unit: 'ft', label: 'Height to deck', help: 'Blank: the height the sheet assumes, flagged for you to check.' },
    { key: 'actSf', type: 'number', unit: 'SF', label: 'ACT ceiling to remove', takeoff: true, words: /\bact\b|acoustic|ceiling tile|lay-?in/i },
    { key: 'gwbSf', type: 'number', unit: 'SF', label: 'Drywall (GWB) ceiling to remove', help: 'Rounded down to whole days when it is within the sheet\'s few SF of a full day.', takeoff: true, words: /gwb|gyp|drywall ceiling|hard ?lid/i },
    { key: 'gwbDays', type: 'number', unit: 'days', label: 'Or crew days for the drywall ceiling', help: 'A restroom or wet area is about 2 days. Used instead of the SF when filled in.' },
    { key: 'storefrontLf', type: 'number', unit: 'LF', label: 'Storefront to remove', takeoff: true, words: /storefront/i },
    { key: 'wallTileSf', type: 'number', unit: 'SF', label: 'Wall tile and FRP to remove (in scope)', help: 'Blank: existing wall finishes are treated as paint on GWB, and the proposal says their removal is extra.', takeoff: true, words: /wall tile|\bfrp\b/i },
    { key: 'columnSf', type: 'number', unit: 'SF', label: 'Column finishes to remove', takeoff: true, words: /column/i },
    { key: 'wallLf', type: 'number', unit: 'LF', label: 'Partition walls to remove', takeoff: true, words: /wall|partition/i },
    { key: 'wallHeight', type: 'number', unit: 'ft', label: 'Height of those walls', help: 'Blank: the height to deck. New openings are the full wall height.' },
    { key: 'cmuOpeningSf', type: 'number', unit: 'SF', label: 'CMU saw-cut / new openings (SF of opening)', takeoff: true, words: /\b(?:cmu|masonry)\b.*(?:saw-?cut|opening)|(?:saw-?cut|opening).*\b(?:cmu|masonry)\b/i },
    { key: 'carpetSf', type: 'number', unit: 'SF', label: 'Carpet and base to remove', takeoff: true, words: /carpet/i },
    { key: 'residueSf', type: 'number', unit: 'SF', label: 'Floor residue only to remove', takeoff: true, words: /residue|mastic/i },
    { key: 'grindSf', type: 'number', unit: 'SF', label: 'Adhesive grinding', takeoff: true, words: /grind/i },
    { key: 'tileSf', type: 'number', unit: 'SF', label: 'Tile, VCT or ceramic flooring to remove', takeoff: true, words: /tile|vct|ceramic|porcelain/i },
    { key: 'otherFloorSf', type: 'number', unit: 'SF', label: 'Other floors to remove (wood, rubber, laminate)', takeoff: true, words: /wood|laminate|rubber|lvt|lvp/i },
    { key: 'scraperDays', type: 'number', unit: 'days', label: 'Walk-behind floor scraper days', help: 'Needed when tile or VCT is over the SF the sheet gives. Not priced until entered.' },
    { key: 'rideOnDays', type: 'number', unit: 'days', label: 'Ride-on floor scraper days', help: 'Only when the plans call for it.' },
    { key: 'fixtures', type: 'number', unit: 'EA', label: 'Plumbing fixtures to remove', takeoff: true, words: /^(?!.*\blight).*(?:toilet|\bwc\b|lav|sink|urinal|fixture|shower)/i },
    { key: 'extSigns', type: 'number', unit: 'EA', label: 'Exterior signs to remove', takeoff: true, words: /exterior sign|pylon|monument sign|channel letter/i },
    { key: 'signs', type: 'number', unit: 'EA', label: 'Interior signs to remove', takeoff: true, words: /sign/i },
    { key: 'rollups', type: 'number', unit: 'EA', label: 'Rear roll-up doors to remove', takeoff: true, words: /roll-?up/i },
    { key: 'extDoors', type: 'number', unit: 'EA', label: 'Exterior doors to remove', help: 'No demo rate on the sheet: flagged. Say how the opening is filled in (CMU is concrete scope; framed is 18ga heavy metal).', takeoff: true, words: /exterior door|ext\.? door/i },
    { key: 'gates', type: 'number', unit: 'EA', label: 'Store entry gates or security grilles', takeoff: true, words: /gate|grille|grid/i },
    { key: 'gateDays', type: 'number', unit: 'days', label: 'Days for each gate', help: 'The sheet prices a gate per day. Not priced until entered.' },
    { key: 'awnings', type: 'number', unit: 'EA', label: 'Awnings to remove', takeoff: true, words: /awning/i },
    { key: 'curbLf', type: 'number', unit: 'LF', label: 'Exterior curb and base to remove', takeoff: true, words: /curb/i },
    { key: 'coolers', type: 'number', unit: 'EA', label: 'Walk-in coolers or freezers to remove', takeoff: true, words: /walk-?in|cooler|freezer/i },
    { key: 'hoods', type: 'number', unit: 'EA', label: 'Kitchen hoods to remove', takeoff: true, words: /\bhoods?\b/i },
    { key: 'restaurantMisc', type: 'check', label: 'Restaurant miscellaneous demo', help: 'The crew-days the sheet gives for it.' },
    { key: 'storeSf', type: 'number', unit: 'SF', label: 'Store area', help: 'For ductwork of unknown quantity and the light fixture pull-down, priced per block of store SF.' },
    { key: 'duct', type: 'check', label: 'Ductwork removal, quantity not known', help: 'Priced per block of store SF, lift included (enter the store area); say so on the proposal.' },
    { key: 'pulldown', type: 'check', label: 'Light fixture / low-voltage pull-down', help: 'Priced per block of store SF, lift included (enter the store area).' },
    { key: 'conduit', type: 'check', label: 'Remove wiring and conduit to the panel', help: 'Only when called out on the plans, not general notes. Adds the crew days the sheet gives.' },
    { key: 'haul', type: 'check', label: 'The dumpster cannot stage as close to the work as the sheet asks', help: 'Adds the sheet\'s hauling crew-days for each demo crew-day. Only the crew-day tasks count, not the lines priced per SF, LF or each.' },
    { key: 'stripOut', type: 'check', label: 'Millwork, racking or fixture strip-out not shown on the plans', help: 'The sheet\'s crew-day allowance.' },
    { key: 'stripOutDays', type: 'number', unit: 'days', label: 'Strip-out crew days', help: 'Blank: the sheet\'s allowance.' },
    { key: 'ewh', type: 'check', label: 'Electric water heater (EWH) to remove', help: 'No rate on the sheet: flagged.' },
    { key: 'otherDays', type: 'number', unit: 'days', label: 'Other demo crew days', help: 'Not for mobilization or column protection: the sheet works those into the task days.' },
    { key: 'otherWhat', type: 'text', label: 'What the other days are for' },
  ],
  // a rate added in v3.1 is reported missing only when its box is used (an older sheet does not have it)
  rates: [
    { key: 'crew', label: 'Demo crew day rate (Labor Rate)', read: below(S, /^labor rate$/i) },
    { key: 'actPerDay', label: 'ACT ceiling removal SF per day', read: below(S, /^act ceiling removal$/i) },
    { key: 'gwbPerDay', label: 'Drywall ceiling removal SF per day', read: below(S, /^drywall ceiling removal$/i) },
    { key: 'gwbDown', label: 'Drywall ceiling: round down within this many SF of a full day (Day-count discipline)', read: inRow(S, DC, /within\s*~?\s*([\d,]+)\s*SF/i), when: (x) => n0(x.gwbSf) && !n0(x.gwbDays) },
    { key: 'carpet', label: 'Carpet and base removal per SF', read: carpet, when: used('carpetSf') },
    { key: 'floorTile', label: 'Tile / VCT / ceramic floor removal per SF', read: belowGrab(/^floor removal$/i, /tile[^$]*\$\s?([\d.,]+)/i, true) },
    { key: 'floorOther', label: 'Other floor removal per SF (wood, rubber, laminate)', read: belowGrab(/^floor removal$/i, /other floors[^$]*\$\s?([\d.,]+)/i, true) },
    { key: 'floorResidue', label: 'Floor residue-only removal per SF', read: belowGrab(/^floor removal$/i, /residue[^$]*\$\s?([\d.,]+)/i), when: used('residueSf') },
    { key: 'grinding', label: 'Adhesive grinding per SF', read: inRow(S, /^adhesive grinding$/i, /\$\s?([\d.,]+)\s*\/\s*SF/i), when: used('grindSf') },
    { key: 'scraper', label: 'Walk-behind floor scraper per day (Floor Removal Equipment)', read: below(S, /^floor removal equipment$/i) },
    { key: 'scraperOver', label: 'Tile / VCT SF over which a floor scraper is needed', read: (wb) => inRow(S, /^floor scraper rental$/i, />\s*([\d,]+)\s*SF/i)(wb) ?? inRow(S, /tile\/vct\s*>\s*[\d,]+\s*SF/i, /tile\/vct\s*>\s*([\d,]+)\s*SF/i)(wb), when: used('tileSf') },
    { key: 'scraperRideOn', label: 'Ride-on floor scraper per day', read: inRow(S, /^ride-on scraper/i, /\$\s?([\d,]+)\s*\/\s*day/i), when: used('rideOnDays') },
    { key: 'wall', label: 'Wall removal per SF', read: below(S, /^wall removal$/i) },
    { key: 'height', label: 'Height to deck assumed when it is not known', read: inRow(S, /assume\s*\d+\s*['’]/i, /assume\s*(\d+(?:\.\d+)?)\s*['’]/i), when: (x) => !n0(x.deck) },
    { key: 'lift', label: 'Lift per working week', read: below(S, /^lifts$/i) },
    { key: 'liftOverDeck', label: 'Deck height (ft) over which a lift is needed', read: inRow(S, /deck\s*>\s*\d+\s*['’]/i, /deck\s*>\s*(\d+(?:\.\d+)?)\s*['’]/i) },
    { key: 'fixture', label: 'Restroom fixture removal each', read: below(S, /^rr fixture removal$/i) },
    { key: 'sign', label: 'Interior sign removal each', read: inRow(S, /^signs$/i, /\$\s?([\d,.]+)\s*\/\s*sign/i) },
    { key: 'signExt', label: 'Exterior sign removal each', read: inRow(S, /^signs$/i, /\$\s?([\d,.]+)\s*\/\s*each exterior/i), when: used('extSigns') },
    { key: 'rollup', label: 'Roll-up door removal each', read: inRow(S, /^roll-up door \/ mall gate$/i, /\$\s?([\d,]+)\s*roll-up/i) },
    { key: 'gate', label: 'Entry gate removal per day', read: inRow(S, /^roll-up door \/ mall gate$/i, /\$\s?([\d,]+)\s*\/\s*day\s*entry gate/i) },
    { key: 'storefront', label: 'Storefront removal per LF', read: inRow(S, /^storefront\b/i, /\$\s?([\d,.]+)\s*\/\s*LF/i), when: used('storefrontLf') },
    { key: 'conduitDays', label: 'Wiring and conduit to the panel (crew days)', read: (wb) => inRow(S, /^electrical conduit \+ wiring to panel/i, /\+\s*(\d+(?:\.\d+)?)\s*day/i)(wb) ?? inRow(S, /wiring\/conduit to source/i, /\+\s*(\d+(?:\.\d+)?)\s*day/i)(wb), when: used('conduit') },
    { key: 'duct', label: 'Ductwork removal (quantity not known) per block of store SF', read: inRow(S, /^ductwork qty undeterminable$/i, /\$\s?([\d,]+)\s*per\s*[\d,]+\s*SF/i), when: used('duct') },
    { key: 'ductPer', label: 'Store SF in a ductwork block', read: inRow(S, /^ductwork qty undeterminable$/i, /per\s*([\d,]+)\s*SF/i), when: used('duct') },
    { key: 'pulldown', label: 'Light fixture / low-voltage pull-down per block of store SF', read: inRow(S, /^light fixture \/ low-voltage pull-down$/i, /\$\s?([\d,]+)/i), when: used('pulldown') },
    { key: 'pulldownPer', label: 'Store SF in a pull-down block', read: inRow(S, /^light fixture \/ low-voltage pull-down$/i, /per\s*([\d,]+)\s*SF/i), when: used('pulldown') },
    { key: 'minDays', label: 'Minimum charge (crew-days)', read: inRow(S, /^minimum charge$/i, /(\d+(?:\.\d+)?)\s*crew-day/i) },
    { key: 'haul', label: 'Haul adder (crew-days per demo crew-day)', read: inRow(S, /^haul adder/i, /([\d.]+)\s*crew-day per demo crew-day/i), when: used('haul') },
    { key: 'cooler', label: 'Walk-in cooler removal (crew-days each)', read: inRow(S, DC, /walk-in cooler\s*≈\s*([\d.]+)\s*day/i), when: used('coolers') },
    { key: 'hood', label: 'Kitchen hood removal (crew-days each)', read: inRow(S, DC, /kitchen hood\s*≈\s*([\d.]+)\s*day/i), when: used('hoods') },
    { key: 'restMisc', label: 'Restaurant miscellaneous demo (crew-days)', read: inRow(S, DC, /restaurant misc\s*≈\s*([\d.]+)\s*day/i), when: used('restaurantMisc') },
    { key: 'wallTile', label: 'Wall tile and FRP removal per SF', read: inRow(S, /^wall tile & frp removal/i, /\$\s?([\d.,]+)\s*\/\s*SF/i), when: used('wallTileSf') },
    { key: 'column', label: 'Column finish removal per SF', read: inRow(S, /^column finish removal/i, /\$\s?([\d.,]+)\s*\/\s*SF/i), when: used('columnSf') },
    { key: 'cmu', label: 'CMU saw-cut / new opening per SF of opening', read: inRow(S, /^cmu saw-cut/i, /\$\s?([\d.,]+)\s*\/\s*SF/i), when: used('cmuOpeningSf') },
    { key: 'curb', label: 'Exterior curb and base removal per LF', read: inRow(S, /^exterior curb & base/i, /\$\s?([\d.,]+)\s*\/\s*LF/i), when: used('curbLf') },
    { key: 'awning', label: 'Awning removal each', read: inRow(S, /^awning removal/i, /\$\s?([\d,.]+)\s*each/i), when: used('awnings') },
    { key: 'stripOut', label: 'Strip-out not shown on the plans (crew-day allowance)', read: inRow(S, /^millwork \/ racking/i, /([\d.]+)\s*crew-day allowance/i), when: (x) => x.stripOut && !n0(x.stripOutDays) },
    { key: 'wallFinishes', label: 'Existing wall finishes (proposal clarification)', read: saidRight(/^existing wall finishes/i), when: () => false },
  ],
  price(x, r, ctx) {
    const { flag, src, job = {} } = ctx, q = (k) => n0(x[k]), out = []; let days = 0;
    let deck = q('deck') || null;
    if (!deck) { deck = r.height; flag(deck === null ? 'Height to deck not entered, and the height the sheet assumes was not found: enter it.' : `Height to deck not entered: ${fmt(deck)} ft is assumed, as the sheet says. Check the plans.`); }
    // a crew-day task: SF ÷ SF per day, rounded up to whole days (or down, when it is within `down` SF of a full day)
    const task = (what, sf, perDay, { rate = r.crew, down = null } = {}) => {
      if (!sf) return; if (perDay === null || perDay === undefined) { out.push(line('Labor', `${what}: ${fmt(sf)} SF (SF per day not on the sheet)`, null, 'day', rate, src)); return; }
      const exact = sf / perDay, whole = Math.floor(r2(exact)), d = down !== null && whole >= 1 && r2(sf - whole * perDay) <= down ? whole : ceil(exact);
      days += d; out.push(line('Labor', `${what}: ${fmt(sf)} SF ÷ ${fmt(perDay)} SF/day, ${d < r2(exact) ? `rounded down (within ${fmt(down)} SF of a full day)` : 'rounded up'}`, d, 'day', rate, src));
    };
    // crew days; a number of days the sheet does not give leaves the line unpriced
    const dayTask = (what, d) => { if (d === null || d === undefined) { out.push(line('Labor', what, null, 'day', r.crew, src)); return; } if (!d) return; days += d; out.push(line('Labor', what, d, 'day', r.crew, src)); };
    const each = (n, per, what) => `${what}: ${fmt(n)} × ${known(per)} day${per === 1 ? '' : 's'}`;
    task('ACT ceiling removal', q('actSf'), r.actPerDay);
    if (q('gwbDays')) dayTask(`Drywall ceiling removal${q('gwbSf') ? ` (${fmt(q('gwbSf'))} SF)` : ''}`, q('gwbDays')); else task('Drywall ceiling removal', q('gwbSf'), r.gwbPerDay, { down: r.gwbDown });
    if (q('carpetSf') && r.carpet && r.carpet.perSf === undefined) task('Carpet and base removal', q('carpetSf'), r.carpet.perDay, { rate: r.carpet.dayRate });   // an older sheet: carpet days at the carpet row's own day rate
    if (x.conduit) dayTask('Wiring and conduit to the panel (called out on the plans)', r.conduitDays);
    if (q('coolers')) dayTask(each(q('coolers'), r.cooler, 'Walk-in cooler removal'), r.cooler === null ? null : q('coolers') * r.cooler);
    if (q('hoods')) dayTask(each(q('hoods'), r.hood, 'Kitchen hood removal'), r.hood === null ? null : q('hoods') * r.hood);
    if (x.restaurantMisc) dayTask('Restaurant miscellaneous demo', r.restMisc);
    if (x.stripOut) dayTask(`Millwork, racking or fixture strip-out not shown on the plans (${q('stripOutDays') ? 'days entered' : 'the sheet\'s allowance'})`, q('stripOutDays') || r.stripOut);
    if (q('otherDays')) dayTask(`Other: ${String(x.otherWhat || 'demo work').slice(0, 120)}`, q('otherDays'));
    // hauling: so many crew-days for each demo crew-day above
    let haulDays = 0;
    if (x.haul) {
      if (days) { const h = r.haul === null ? null : r2(days * r.haul); out.push(line('Labor', `Haul adder (the dumpster cannot stage close to the work): ${fmt(days)} crew-days × ${known(r.haul)}`, h, 'day', r.crew, src)); haulDays = h ?? 0; }
      else flag('Haul adder: there are no crew-day tasks, so no hauling is priced (the sheet counts it per demo crew-day). Check it.');
    }
    // ductwork of unknown quantity and the light fixture pull-down: per started block of store SF, lift included (an all-in rate)
    const store = q('storeSf');
    const byStore = (what, rate, size) => {
      const blocks = store && size ? Math.ceil(r2(store / size)) : null;
      out.push({ ...line('Labor', `${what}: ${store ? `${fmt(store)} SF of store` : 'store area not entered'}, per started ${known(size)} SF, lift included`, blocks, 'block', rate, src), allIn: true });
      if (!store) flag(`${what}: enter the store area; it is priced per ${known(size)} SF of store.`);
      else if (blocks !== null && rate !== null) flag(`${what}: ${usd(blocks * rate)} at ${rateText(rate)} per started ${fmt(size)} SF; pro-rata it would be ${usd(r2((store * rate) / size))} (DM-15 still open on the v3.0 CHANGES tab).`);
    };
    if (x.duct) byStore('Ductwork removal, quantity not known (say so on the proposal)', r.duct, r.ductPer);
    if (x.pulldown) byStore('Light fixture / low-voltage pull-down', r.pulldown, r.pulldownPer);
    // per SF, LF and count
    const unit = (what, n, u, rate) => { if (n) out.push(line('Labor', what, n, u, rate, src)); };
    unit('Storefront removal', q('storefrontLf'), 'LF', r.storefront);
    const wallLf = q('wallLf'), wallH = q('wallHeight') || deck;
    if (wallLf) out.push(line('Labor', `Partition wall removal: ${fmt(wallLf)} LF × ${known(wallH)} ft`, wallH ? wallLf * wallH : null, 'SF', r.wall, src));
    unit('Wall tile and FRP removal', q('wallTileSf'), 'SF', r.wallTile);
    unit('Column finish removal', q('columnSf'), 'SF', r.column);
    unit('CMU saw-cut / new opening (SF of opening)', q('cmuOpeningSf'), 'SF', r.cmu);
    if (q('cmuOpeningSf')) flag(`CMU saw-cut at ${r.cmu === null ? 'the sheet rate' : rateText(r.cmu)}/SF of opening, with no separate wall-saw rental: the sheet has not said whether the saw is included (DM-08 still open on the v3.0 CHANGES tab).`);
    const tile = q('tileSf');
    unit('Tile / VCT / ceramic floor removal', tile, 'SF', r.floorTile);
    if (q('carpetSf') && !(r.carpet && r.carpet.perSf === undefined)) unit('Carpet and base removal', q('carpetSf'), 'SF', r.carpet?.perSf ?? null);
    unit('Other floor removal (wood, rubber, laminate)', q('otherFloorSf'), 'SF', r.floorOther);
    if (q('otherFloorSf')) flag(`Other floors (wood, rubber, laminate) at ${r.floorOther === null ? 'the sheet rate' : rateText(r.floorOther)}/SF: the sheet has not confirmed this rate (DM-14 / DM-05 still open on the v3.0 CHANGES tab).`);
    unit('Floor residue-only removal', q('residueSf'), 'SF', r.floorResidue);
    unit('Adhesive grinding', q('grindSf'), 'SF', r.grinding);
    unit('Exterior curb and base removal', q('curbLf'), 'LF', r.curb);
    unit('Plumbing fixtures and above-ground piping removal', q('fixtures'), 'EA', r.fixture);
    unit('Interior sign removal', q('signs'), 'EA', r.sign);
    unit('Exterior sign removal', q('extSigns'), 'EA', r.signExt);
    unit('Rear roll-up door removal', q('rollups'), 'EA', r.rollup);
    if (q('gates')) { const g = q('gates'), gd = q('gateDays') || null;
      out.push(line('Labor', `Entry gate removal: ${fmt(g)} × ${gd ? `${fmt(gd)} day${gd === 1 ? '' : 's'}` : 'days not entered'}`, gd ? g * gd : null, 'day', r.gate, src));
      if (!gd) flag('Entry gates: enter the days for each gate (the sheet gives a rate per day, not the days); not priced until then.'); }
    unit('Awning removal', q('awnings'), 'EA', r.awning);
    // flags with no price
    if (q('extDoors')) flag(`Exterior doors to remove (${fmt(q('extDoors'))}): no demo rate on the sheet. Identify how each opening is filled in (CMU is concrete scope; framed is 18ga heavy metal).`);
    if (x.ewh) flag('Electric water heater (EWH) removal: no rate on the sheet; check it with the estimator (the sheet asks to flag it).');
    // rentals: the walk-behind scraper over the sheet's tile SF, the ride-on when the plans call for it, the lift by working week
    if (tile && r.scraperOver === null) flag('The tile SF over which the sheet calls for a floor scraper was not found: check whether a scraper is needed.');
    let scraped = false;
    if (r.scraperOver !== null && tile > r.scraperOver) { const d = q('scraperDays') || null; scraped = true;
      out.push(line('Equipment', `Walk-behind floor scraper rental (tile/VCT over ${fmt(r.scraperOver)} SF)`, d, 'day', r.scraper, src));
      if (!d) flag(`Tile or VCT is over ${fmt(r.scraperOver)} SF, so a floor scraper is needed: enter the scraper days (not priced until then).`); }
    if (q('rideOnDays')) { scraped = true; out.push(line('Equipment', 'Ride-on floor scraper rental (the plans call for it)', q('rideOnDays'), 'day', r.scraperRideOn, src)); }
    if (scraped) flag('Floor scraper rental priced on top of the tile removal rate per SF: the sheet has not confirmed this (DM-14/05/25/23 still open on the v3.0 CHANGES tab).');
    const act = q('actSf'), high = deck !== null && r.liftOverDeck !== null && deck > r.liftOverDeck;
    if (!act && deck !== null && r.liftOverDeck === null) flag('The deck height over which the sheet calls for a lift was not found: check whether a lift is needed.');
    if (act || high) { const w = Math.max(1, Math.ceil(r2(days / 5)));
      out.push(line('Equipment', `Lift rental (${act ? 'ACT removal' : `deck over ${fmt(r.liftOverDeck)} ft`}): ${fmt(days)} crew day${days === 1 ? '' : 's'}, rounded up to whole weeks`, w, 'week', r.lift, src));
      if (x.duct || x.pulldown) flag('The ductwork / light pull-down rate includes a lift: check that the lift is not counted twice (this trade\'s lift rental, or the one shared lift when another trade carries it).'); }
    // the minimum charge, the sheet's minimum crew-days: finish() tops the lines up to it after the shared lift is taken out (so a lift
    // carried by another trade does not count toward it), and the lines stay as the backup
    if (r.minDays !== null && r.crew !== null && r.minDays > 0) ctx.minimum = { amount: r.minDays * r.crew, label: `Minimum charge: ${fmt(r.minDays)} crew-day${r.minDays === 1 ? '' : 's'}`, crewDays: r.minDays };
    if (out.length && !q('wallTileSf') && r.wallFinishes) flag(`For the proposal, existing wall finishes: ${r.wallFinishes.text}.`);
    // the hotel: Demo's nights are its crew-days, whole nights (finish() prices none below the sheet's hotel minimum, and counts the
    // minimum charge's crew-days when the top-up applies)
    const crewDays = r2(days + haulDays), nights = Math.ceil(crewDays);
    ctx.crewDays = crewDays; ctx.hotelNights = nights;
    if (job.far) {
      const underMin = !!(r.hotelMinDays && crewDays < r.hotelMinDays);
      if (out.some((l) => l.group === 'Labor' && l.unit !== 'day')) flag('Hotel nights are the crew-days: the lines priced per SF, LF, each or block have no crew-days on the sheet, so they add no nights. Check the nights.');
      if (nights !== crewDays && !q('hotelDays') && !underMin) flag(`Hotel: ${fmt(crewDays)} crew-days, counted as ${fmt(nights)} night${nights === 1 ? '' : 's'} (rounded up).`);
      if (q('hotelDays') && q('hotelDays') !== nights && !underMin) flag(`Hotel nights entered (${fmt(q('hotelDays'))}) are not the ${fmt(nights)} crew-day${nights === 1 ? '' : 's'} OVERALL RULES uses for Demolition; the nights entered are priced.`);
    }
    return out;
  },
};
