// Demolition, as the Demolition tab of the estimating sheet prices it: at cost (no Overhead & Insurance), crew-days × the crew's day
// rate for ceiling, carpet and other day tasks (each task rounded up to whole days, as in the sheet's worked example), per-SF and
// per-count lines for walls, floors, fixtures and signs, and the rentals (floor scraper, lift) as their own lines.
import { below, inRow } from '../sheet.js';
import { line, n0, fmt, ceil } from '../common.js';

const S = 'Demolition';
export default {
  key: 'demolition', title: 'DEMOLITION', matches: /demo/i, sheet: S, overhead: false, takeoffNeeds: /demo|remov|\bexist/i,   // a takeoff line is demolition only when it says so
  inputs: [
    { key: 'deck', type: 'number', unit: 'ft', label: 'Height to deck', help: 'Blank: 20 ft is assumed and flagged, as the sheet says.' },
    { key: 'actSf', type: 'number', unit: 'SF', label: 'ACT ceiling to remove', takeoff: true, words: /\bact\b|acoustic|ceiling tile|lay-?in/i },
    { key: 'gwbSf', type: 'number', unit: 'SF', label: 'Drywall (GWB) ceiling to remove', takeoff: true, words: /gwb|gyp|drywall ceiling|hard ?lid/i },
    { key: 'gwbDays', type: 'number', unit: 'days', label: 'Or crew days for the drywall ceiling', help: 'A restroom or wet area is about 2 days. Used instead of the SF when filled in.' },
    { key: 'wallLf', type: 'number', unit: 'LF', label: 'Partition walls to remove', takeoff: true, words: /wall|partition/i },
    { key: 'wallHeight', type: 'number', unit: 'ft', label: 'Height of those walls', help: 'Blank: the height to deck.' },
    { key: 'tileSf', type: 'number', unit: 'SF', label: 'Tile or VCT flooring to remove', takeoff: true, words: /tile|vct|ceramic|porcelain/i },
    { key: 'otherFloorSf', type: 'number', unit: 'SF', label: 'Other hard flooring to remove (wood, laminate, rubber)', takeoff: true, words: /wood|laminate|rubber|lvt|lvp|floor/i },
    { key: 'carpetSf', type: 'number', unit: 'SF', label: 'Carpet and base to remove', takeoff: true, words: /carpet/i },
    { key: 'scraperDays', type: 'number', unit: 'days', label: 'Floor scraper days', help: 'Needed when tile or VCT is over 500 SF.' },
    { key: 'fixtures', type: 'number', unit: 'EA', label: 'Plumbing fixtures to remove', takeoff: true, words: /toilet|\bwc\b|lav|sink|urinal|fixture|shower/i },
    { key: 'signs', type: 'number', unit: 'EA', label: 'Signs to remove', takeoff: true, words: /sign/i },
    { key: 'rollups', type: 'number', unit: 'EA', label: 'Rear roll-up doors to remove', takeoff: true, words: /roll-?up/i },
    { key: 'gates', type: 'number', unit: 'EA', label: 'Store entry gates or security grilles', takeoff: true, words: /gate|grille|grid/i },
    { key: 'gateDays', type: 'number', unit: 'days', label: 'Days for each gate', help: 'Blank: 1 day.' },
    { key: 'storefrontDays', type: 'number', unit: 'days', label: 'Storefront removal crew days', help: '1 to 3 days, by length and scope.' },
    { key: 'conduit', type: 'check', label: 'Remove wiring and conduit to the panel (called out on the plans)', help: 'Adds 1 crew day.' },
    { key: 'duct', type: 'check', label: 'Ductwork removal, quantity not known', help: 'A 1-day allowance; say so on the proposal.' },
    { key: 'otherDays', type: 'number', unit: 'days', label: 'Other demo crew days' },
    { key: 'otherWhat', type: 'text', label: 'What the other days are for' },
  ],
  rates: [
    { key: 'crew', label: 'Demo crew day rate (Labor Rate)', read: below(S, /^labor rate$/i) },
    { key: 'actPerDay', label: 'ACT ceiling removal SF per day', read: below(S, /^act ceiling removal$/i) },
    { key: 'gwbPerDay', label: 'Drywall ceiling removal SF per day', read: below(S, /^drywall ceiling removal$/i) },
    { key: 'carpetPerDay', label: 'Carpet and base removal SF per day', read: inRow(S, /^carpet \+ base removal$/i, /([\d,]+)\s*SF\s*\/\s*day/i) },
    { key: 'carpetRate', label: 'Carpet and base removal per day', read: inRow(S, /^carpet \+ base removal$/i, /\$\s?([\d,]+)\s*\/\s*day/i) },
    { key: 'floor', label: 'Floor removal per SF', read: below(S, /^floor removal$/i) },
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
    const task = (what, sf, perDay, rate = r.crew) => {
      if (!sf) return; if (perDay === null) { out.push(line('Labor', `${what}: ${fmt(sf)} SF (SF per day not on the sheet)`, 0, 'day', null, src)); return; }
      const d = ceil(sf / perDay); days += d; out.push(line('Labor', `${what}: ${fmt(sf)} SF ÷ ${fmt(perDay)} SF/day, rounded up`, d, 'day', rate, src));
    };
    const dayTask = (what, d) => { if (!d) return; days += d; out.push(line('Labor', what, d, 'day', r.crew, src)); };
    task('ACT ceiling removal', n0(x.actSf), r.actPerDay);
    if (n0(x.gwbDays)) dayTask(`Drywall ceiling removal${n0(x.gwbSf) ? ` (${fmt(n0(x.gwbSf))} SF)` : ''}`, n0(x.gwbDays)); else task('Drywall ceiling removal', n0(x.gwbSf), r.gwbPerDay);
    task('Carpet and base removal', n0(x.carpetSf), r.carpetPerDay, r.carpetRate);   // the carpet row has its own day rate
    dayTask('Storefront removal', n0(x.storefrontDays));
    if (x.conduit) dayTask('Wiring and conduit to the panel', 1);
    if (x.duct) dayTask('Ductwork removal allowance (quantity not known; say so on the proposal)', 1);
    if (n0(x.otherDays)) dayTask(`Other: ${String(x.otherWhat || 'demo work').slice(0, 120)}`, n0(x.otherDays));
    const wallLf = n0(x.wallLf), wallH = n0(x.wallHeight) || deck;
    if (wallLf) out.push(line('Labor', `Partition wall removal: ${fmt(wallLf)} LF × ${fmt(wallH)} ft`, wallLf * wallH, 'SF', r.wall, src));
    const tile = n0(x.tileSf), floor = tile + n0(x.otherFloorSf);
    if (floor) out.push(line('Labor', `Floor removal${tile && n0(x.otherFloorSf) ? ` (${fmt(tile)} SF tile/VCT, ${fmt(n0(x.otherFloorSf))} SF other)` : ''}`, floor, 'SF', r.floor, src));
    if (n0(x.fixtures)) out.push(line('Labor', 'Plumbing fixtures and above-ground piping removal', n0(x.fixtures), 'EA', r.fixture, src));
    if (n0(x.signs)) out.push(line('Labor', 'Sign removal', n0(x.signs), 'EA', r.sign, src));
    if (n0(x.rollups)) out.push(line('Labor', 'Rear roll-up door removal', n0(x.rollups), 'EA', r.rollup, src));
    if (n0(x.gates)) out.push(line('Labor', `Entry gate removal: ${fmt(n0(x.gates))} × ${fmt(n0(x.gateDays) || 1)} day${(n0(x.gateDays) || 1) === 1 ? '' : 's'}`, n0(x.gates) * (n0(x.gateDays) || 1), 'day', r.gate, src));
    if (tile > 500) { let d = n0(x.scraperDays); if (!d) { d = 1; flag('Tile or VCT is over 500 SF, so a floor scraper is needed: 1 day is priced until the scraper days are entered.'); } out.push(line('Equipment', 'Floor scraper rental (tile/VCT over 500 SF)', d, 'day', r.scraper, src)); }
    if (n0(x.actSf) || deck > 14) { const w = Math.max(1, Math.ceil(days / 5)); out.push(line('Equipment', `Lift rental (${n0(x.actSf) ? 'ACT removal' : 'deck over 14 ft'}): ${fmt(days)} crew day${days === 1 ? '' : 's'}, rounded up to whole weeks`, w, 'week', r.lift, src)); }
    return out;
  },
};
