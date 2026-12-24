// Demolition, as the Demolition tab of the estimating sheet prices it: at cost (no Overhead & Insurance), crew-days × the crew's day
// rate for the ceilings and other day tasks (each task rounded up to whole days; a drywall ceiling a little over a whole day rounds
// down), per-SF lines for walls and floors by material, per-count lines for fixtures and signs, allowances by the size of the store,
// the hauling adder, the rentals (floor scraper, lift) as their own lines, and a minimum of one crew-day.
import { below, inRow, grab } from '../sheet.js';
import { line, sum, n0, fmt, extraInputs, extraRates, extraLines } from '../common.js';

const S = 'Demolition';
const EXTRAS = [
  { key: 'grindSf', unit: 'SF', label: 'Adhesive grinding', find: /^adhesive grinding$/i, words: /adhesive|grind/i },
  { key: 'extSigns', unit: 'EA', label: 'Exterior signs to remove', find: /^signs$/i, pattern: /\$\s?([\d,]+)\s*\/\s*each exterior/i, words: /exterior sign/i },
  { key: 'wallFinishSf', unit: 'SF', label: 'Wall tile, FRP or column finishes to remove', find: /^wall tile & frp removal/i, words: /wall tile|frp|column finish/i },
  { key: 'cmuSf', unit: 'SF', label: 'CMU saw-cut or new opening', find: /^cmu saw-cut/i, words: /cmu/i },
  { key: 'curbLf', unit: 'LF', label: 'Exterior curb and base to remove', find: /^exterior curb/i, words: /curb/i },
  { key: 'awnings', unit: 'EA', label: 'Awnings to remove', find: /^awning/i, words: /awning/i },
];
// a floor's price out of the Floor Removal cell: "Tile / VCT / ceramic $3.50/SF · Carpet (incl. base) $1.50/SF · ..."
const floor = (words) => (wb) => { const s = wb.sheet(S), t = s?.below(s.find(/^floor removal$/i))?.text; const part = t?.split('·').find((p) => words.test(p)); return part ? grab(part, /\$\s?([\d.]+)\s*\/\s*SF/i) : null; };
export default {
  key: 'demolition', title: 'DEMOLITION', matches: /demo/i, sheet: S, overhead: false, takeoffNeeds: /demo|remov|\bexist/i,   // a takeoff line is demolition only when it says so
  inputs: [
    ...extraInputs(EXTRAS),
    { key: 'residueSf', type: 'number', unit: 'SF', label: 'Glue or residue only to remove', takeoff: true, words: /residue|glue|mastic/i },
    { key: 'deck', type: 'number', unit: 'ft', label: 'Height to deck', help: 'Blank: 20 ft is assumed and flagged, as the sheet says.' },
    { key: 'actSf', type: 'number', unit: 'SF', label: 'ACT ceiling to remove', takeoff: true, words: /\bact\b|acoustic|ceiling tile|lay-?in/i },
    { key: 'gwbSf', type: 'number', unit: 'SF', label: 'Drywall (GWB) ceiling to remove', takeoff: true, words: /gwb|gyp|drywall ceiling|hard ?lid/i },
    { key: 'gwbDays', type: 'number', unit: 'days', label: 'Or crew days for the drywall ceiling', help: 'A restroom or wet area is about 2 days. Used instead of the SF when filled in.' },
    { key: 'wallLf', type: 'number', unit: 'LF', label: 'Partition walls to remove', takeoff: true, words: /wall|partition/i },
    { key: 'wallHeight', type: 'number', unit: 'ft', label: 'Height of those walls', help: 'Blank: the height to deck.' },
    { key: 'carpetSf', type: 'number', unit: 'SF', label: 'Carpet and base to remove', takeoff: true, words: /carpet/i },
    { key: 'tileSf', type: 'number', unit: 'SF', label: 'Tile or VCT flooring to remove', takeoff: true, words: /tile|vct|ceramic|porcelain/i },
    { key: 'otherFloorSf', type: 'number', unit: 'SF', label: 'Other hard flooring to remove (wood, laminate, rubber)', takeoff: true, words: /wood|laminate|rubber|lvt|lvp|floor/i },
    { key: 'scraperDays', type: 'number', unit: 'days', label: 'Floor scraper days', help: 'Needed when tile or VCT is over 500 SF.' },
    { key: 'fixtures', type: 'number', unit: 'EA', label: 'Plumbing fixtures to remove', takeoff: true, words: /toilet|\bwc\b|lav|sink|urinal|fixture|shower/i },
    { key: 'signs', type: 'number', unit: 'EA', label: 'Interior signs to remove', takeoff: true, words: /sign/i },
    { key: 'rollups', type: 'number', unit: 'EA', label: 'Rear roll-up doors to remove', takeoff: true, words: /roll-?up/i },
    { key: 'gates', type: 'number', unit: 'EA', label: 'Store entry gates or security grilles', takeoff: true, words: /gate|grille|grid/i },
    { key: 'gateDays', type: 'number', unit: 'days', label: 'Days for each gate', help: 'Blank: 1 day.' },
    { key: 'storefrontLf', type: 'number', unit: 'LF', label: 'Storefront to remove', takeoff: true, words: /storefront|glazing/i },
    { key: 'storeSf', type: 'number', unit: 'SF', label: 'Store size', help: 'For the light fixture and ductwork allowances.' },
    { key: 'lights', type: 'check', label: 'Light fixture and low-voltage pull-down' },
    { key: 'conduit', type: 'check', label: 'Remove wiring and conduit to the panel (called out on the plans)', help: 'Adds 1 crew day.' },
    { key: 'duct', type: 'check', label: 'Ductwork removal, quantity not known', help: 'An allowance by the store size; say so on the proposal.' },
    { key: 'haul', type: 'check', label: 'Dumpster more than 100 ft away', help: 'Adds hauling time to every crew day.' },
    { key: 'sharedLift', type: 'check', label: 'Framing carries the lift', help: 'Tick when Framing is on the job and prices the one shared lift.' },
    { key: 'otherDays', type: 'number', unit: 'days', label: 'Other demo crew days' },
    { key: 'otherWhat', type: 'text', label: 'What the other days are for' },
  ],
  rates: [
    { key: 'crew', label: 'Demo crew day rate (Labor Rate)', read: below(S, /^labor rate$/i) },
    { key: 'actPerDay', label: 'ACT ceiling removal SF per day', read: below(S, /^act ceiling removal$/i) },
    { key: 'gwbPerDay', label: 'Drywall ceiling removal SF per day', read: below(S, /^drywall ceiling removal$/i) },
    { key: 'gwbSlack', label: 'Drywall ceiling SF over a whole day that rounds down', read: inRow(S, /^day-count discipline$/i, /within\s*~?\s*(\d+)\s*SF/i) },
    { key: 'tile', label: 'Tile / VCT / ceramic removal per SF', read: floor(/tile/i) },
    { key: 'carpet', label: 'Carpet and base removal per SF', read: floor(/carpet/i) },
    { key: 'residue', label: 'Residue removal per SF', read: floor(/residue/i) },
    { key: 'otherFloor', label: 'Other floor removal per SF', read: floor(/other floors/i) },
    { key: 'storefront', label: 'Storefront removal per LF', read: inRow(S, /^storefront/i, /\$\s?([\d.]+)\s*\/\s*LF/i) },
    { key: 'lights', label: 'Light fixture pull-down allowance', read: inRow(S, /^light fixture \/ low-voltage/i, /\$\s?(\d,\d{3})/) },
    { key: 'lightsSf', label: 'Store SF per light fixture allowance', read: inRow(S, /^light fixture \/ low-voltage/i, /per\s*([\d,]+)\s*SF/i) },
    { key: 'duct', label: 'Ductwork removal allowance', read: inRow(S, /^ductwork removal/i, /\$\s?([\d,]+)/) },
    { key: 'ductSf', label: 'Store SF per ductwork allowance', read: inRow(S, /^ductwork removal/i, /per\s*([\d,]+)\s*SF/i) },
    { key: 'haul', label: 'Hauling crew-days per demo crew-day', read: inRow(S, /^haul adder/i, /(\d*\.\d+)\s*crew-day/i) },
    ...extraRates(S, EXTRAS),
    { key: 'scraper', label: 'Floor scraper per day (Floor Removal Equipment)', read: below(S, /^floor removal equipment$/i) },
    { key: 'wall', label: 'Wall removal per SF', read: below(S, /^wall removal$/i) },
    { key: 'lift', label: 'Lift per working week', read: below(S, /^lifts$/i) },
    { key: 'fixture', label: 'Restroom fixture removal each', read: below(S, /^rr fixture removal$/i) },
    { key: 'sign', label: 'Sign removal each', read: inRow(S, /^signs$/i, /\$\s?([\d,.]+)\s*\/\s*sign/i) },
    { key: 'rollup', label: 'Roll-up door removal each', read: inRow(S, /^roll-up door \/ mall gate$/i, /\$\s?([\d,]+)\s*roll-up/i) },
    { key: 'gate', label: 'Entry gate removal per day', read: inRow(S, /^roll-up door \/ mall gate$/i, /\$\s?([\d,]+)\s*\/\s*day\s*entry gate/i) },
  ],
  price(x, r, { flag, src }) {
    const out = []; let days = 0;
    let deck = n0(x.deck); if (!deck) { deck = 20; flag('Height to deck not entered: 20 ft is assumed, as the sheet says. Check the plans.'); }
    // a crew-day task: SF ÷ SF per day, rounded up to whole days
    const task = (what, sf, perDay, slack = 0) => {
      if (!sf) return; if (perDay === null) { out.push(line('Labor', `${what}: ${fmt(sf)} SF (SF per day not on the sheet)`, 0, 'day', null, src)); return; }
      const over = sf % perDay, down = sf > perDay && over > 0 && over <= slack, d = down ? Math.floor(sf / perDay) : Math.ceil(Math.round(sf / perDay * 1e4) / 1e4); days += d; out.push(line('Labor', `${what}: ${fmt(sf)} SF ÷ ${fmt(perDay)} SF/day, rounded ${down ? `down (within ${fmt(slack)} SF)` : 'up'}`, d, 'day', r.crew, src));
    };
    const dayTask = (what, d) => { if (!d) return; days += d; out.push(line('Labor', what, d, 'day', r.crew, src)); };
    task('ACT ceiling removal', n0(x.actSf), r.actPerDay);
    if (n0(x.gwbDays)) dayTask(`Drywall ceiling removal${n0(x.gwbSf) ? ` (${fmt(n0(x.gwbSf))} SF)` : ''}`, n0(x.gwbDays)); else task('Drywall ceiling removal', n0(x.gwbSf), r.gwbPerDay, r.gwbSlack ?? 0);
    if (x.conduit) dayTask('Wiring and conduit to the panel', 1);
    if (n0(x.otherDays)) dayTask(`Other: ${String(x.otherWhat || 'demo work').slice(0, 120)}`, n0(x.otherDays));
    if (x.haul && days) out.push(line('Labor', `Hauling, dumpster over 100 ft away: ${fmt(days)} crew days × ${r.haul === null ? '?' : fmt(r.haul)}`, r.haul === null ? null : days * r.haul, 'day', r.crew, src));
    // allowances by the size of the store: so much for every so many SF, rounded up
    const byStore = (what, rate, each) => { const sf = n0(x.storeSf); if (!sf) flag(`${what}: enter the store size to price it.`); out.push(line('Labor', `${what}${sf ? `: ${fmt(sf)} SF store ÷ ${each === null ? '?' : fmt(each)} SF, rounded up` : ''}`, sf && each ? Math.ceil(sf / each) : null, 'EA', rate, src)); };
    if (x.lights) byStore('Light fixture and low-voltage pull-down, lift included', r.lights, r.lightsSf);
    if (x.duct) byStore('Ductwork removal allowance, lift included (quantity not known; say so on the proposal)', r.duct, r.ductSf);
    if (n0(x.storefrontLf)) out.push(line('Labor', 'Storefront removal', n0(x.storefrontLf), 'LF', r.storefront, src));
    const wallLf = n0(x.wallLf), wallH = n0(x.wallHeight) || deck;
    if (wallLf) out.push(line('Labor', `Partition wall removal: ${fmt(wallLf)} LF × ${fmt(wallH)} ft`, wallLf * wallH, 'SF', r.wall, src));
    const tile = n0(x.tileSf);
    for (const [k, what, rate] of [['tileSf', 'Tile / VCT / ceramic floor removal', r.tile], ['carpetSf', 'Carpet and base removal', r.carpet], ['residueSf', 'Residue removal', r.residue], ['otherFloorSf', 'Other floor removal (wood, laminate, rubber)', r.otherFloor]]) if (n0(x[k])) out.push(line('Labor', what, n0(x[k]), 'SF', rate, src));
    if (n0(x.fixtures)) out.push(line('Labor', 'Plumbing fixtures and above-ground piping removal', n0(x.fixtures), 'EA', r.fixture, src));
    if (n0(x.signs)) out.push(line('Labor', 'Sign removal', n0(x.signs), 'EA', r.sign, src));
    if (n0(x.rollups)) out.push(line('Labor', 'Rear roll-up door removal', n0(x.rollups), 'EA', r.rollup, src));
    if (n0(x.gates)) out.push(line('Labor', `Entry gate removal: ${fmt(n0(x.gates))} × ${fmt(n0(x.gateDays) || 1)} day${(n0(x.gateDays) || 1) === 1 ? '' : 's'}`, n0(x.gates) * (n0(x.gateDays) || 1), 'day', r.gate, src));
    out.push(...extraLines(EXTRAS, x, r, src));
    // a minimum of one crew-day for the trade's work, before the rentals
    const work = sum(out); if (out.length && out.every((l) => l.amount !== null) && r.crew !== null && work < r.crew) out.push(line('Labor', `Minimum charge: up to 1 crew day (${fmt(r.crew)})`, 1, 'EA', Math.round((r.crew - work) * 100) / 100, src));
    if (tile > 500) { let d = n0(x.scraperDays); if (!d) { d = 1; flag('Tile or VCT is over 500 SF, so a floor scraper is needed: 1 day is priced until the scraper days are entered.'); } out.push(line('Equipment', 'Floor scraper rental (tile/VCT over 500 SF)', d, 'day', r.scraper, src)); }
    if (!x.sharedLift && out.length && (n0(x.actSf) || deck > 14)) { const w = Math.max(1, Math.ceil(days / 5)); out.push(line('Equipment', `Lift rental (${n0(x.actSf) ? 'ACT removal' : 'deck over 14 ft'}): ${fmt(days)} crew day${days === 1 ? '' : 's'}, rounded up to whole weeks`, w, 'week', r.lift, src)); }
    return out;
  },
};
