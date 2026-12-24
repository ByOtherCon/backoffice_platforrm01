// The Price Calculator's finishes trades (Carpentry, ACT, Paint) on the v3.1 wording of the estimating sheet, and on the older wording.
// Every number here is made up (test/calcbook.js), never the real prices.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { book, SHEETS } from './calcbook.js';
const { xlsxGrid } = await import('../server/xlsx.js');
const { Workbook, readRates } = await import('../server/calc/sheet.js');
const { TRADES, priceJob, guess } = await import('../server/calc/index.js');
const wbOf = async (sheets = SHEETS(), name = 'Estimating v9.9 - test.xlsx') => new Workbook(await xlsxGrid(await book(sheets)), name);
const lineOf = (t, re) => t.lines.find((l) => re.test(l.description));
const trade = (key) => TRADES.find((t) => t.key === key);
const ratesOf = async (key, sheets) => readRates(await wbOf(sheets), trade(key).rates);
const sumOf = (lines) => Math.round(lines.reduce((a, l) => a + (l.amount || 0), 0) * 100) / 100;

// The older wording of the three tabs (before v3.0 and v3.1), with made-up numbers.
const OLD = {
  Paint: [['Rules:'], ['Based on Coverage determine how many gallons of paint based on 4 coats (1 primer, 2 finish, 1 touch-up)'], ['Add Extra 10% for material waste, if you need 10 gal, account for 11 gallons'],
    ['Paint', 'Coverage'], ['$40/gal', '250 sq ft'], ['$60/gal', '250 sq ft', 'Benjamin Moore'], ['$55/gal', '250 sq ft', 'Sherwin-Williams'], ['Labor'], ['Walls', '0.90/sq ft'], ['Ceiling', '0.95/sq ft'], ['Doors', '$250/door'], ['Exterior', '$1.25/sq ft'],
    ['Open Deck Paint Labor'], ['$.80/sq ft — LABOR ONLY'], ['Add Ons to every Project'], ['5%', 'Return Trip for touch ups and Prep — 5% of TOTAL paint price'], ['$400', 'Tape/Paper Misc.'], ['Wall Paper'], ['$5.00/sq ft'],
    ['Lift Formula / Equipment'], ["Painting above 15'", 'Add 1 month lift = $1,100'], ["Exterior building >15' → add $2,500 boom lift"]],
  Carpentry: [['Rubber Base'], ['Material', '$1.00/ln ft', '(base and glue)'], ['Labor', '$.20/ln ft'], ['Wood base'], ['material', '$4.00/ ln ft'], ['Labor', '$2.50/ ln ft'], ['Corner Guards'], ['Labor', '$15/Corner guard'],
    ['Fire Ext'], ['Labor', '$25/ Extinguisher'], ['Restroom Accessories (Always only-install, client -provided)'], ['$1200/ Restroom (single or multi-user)'], ['Toilet Partitions install: $1,300/ Restroom'],
    ['FRP', '', 'formula to get # of panels needed'], ['material', '$70/Panel (incl. trim + adhesive)', 'Panels = ROUNDUP(total sq ft / 32) + 2 waste panels (every takeoff)'], ['Labor', '$40/panel'],
    ['Kitchennet Install Price'], ['$1,200, Cabinets and Countertops'], ['Lockers Install'], ['$150/bank'], ['Frames and Doors '], ['$300/Door (leaf)'], ['Truck Unload'], ['$800'], ['Fxture plan Dayly Rate'], ['$1,800'],
    ['Mirrors'], ['$60/mirror install'], ['Solid Surface Install'], ['$45/sq ft'], ['Plastic Laminate Install'], ['$2.50/sq ft'],
    ['Fixture-plan install durations (× $1,800/day)', 'Days'], ['Mgr office shelving/desk', 0.5], ['BOH shelving', 0.5], ['PIPP or rolling racks', 1.5], ['Safe', 'Included'], ['Cashwrap / backwrap', 1.5]],
  ACT: [['Grid', 'LIVE pricing / sq ft'], ['Labor (install grid + tile)', '3.00/sq ft'], ['Tiles', '$3.00/sq ft standard (Cortega); all others LIVE'], [''], ['Specialty grid', 'Live $/SF + 10% waste'], ['Seismic', '(sq ft / 4) × $40'], ['Lift', '$500'], ['Clips + hanger wire', '5% of material']],
};
const oldSheets = () => ({ ...SHEETS(), ...OLD });

test('Carpentry (v3.1): FRP by panel size and brand-name FRP, single and double doors, solid surface per LF, VCT, casework, the install-only rates, days, the rental and the lift; the older wording still reads', async () => {
  const { v, missing } = await ratesOf('carpentry'); assert.deepEqual(missing, []);
  assert.deepEqual([v.frpMat, v.frpLab, v.frpLabBrand, v.frpSf8, v.frpSf9, v.frpWaste, v.door, v.door2, v.solid, v.kitchenette, v.casework, v.day, v.mirror, v.locker, v.truck],
    [90, 45, 55, 30, 34, 3, 310, 460, 70, 1200, 2600, 1700, 60, 150, 800]);
  assert.deepEqual([v.wainscot, v.chairRail, v.artPanel, v.ssChannel, v.splash, v.specTrim, v.millworkPanel, v.smallInstall, v.baysPerDay, v.equipRental, v.lift], [5, 2, 40, 15, 45, 2.5, 2.75, 250, 10, 150, 450]);
  // the older wording: the FRP row, the per-SF divisor and the day rate still read; a per-SF solid surface price is never used per LF
  const old = await ratesOf('carpentry', oldSheets());
  assert.deepEqual([old.v.frpMat, old.v.frpSf8, old.v.frpWaste, old.v.frpLab, old.v.day, old.v.door, old.v.solid, old.v.frpSf9], [70, 32, 2, 40, 1800, 300, null, null]);
  const owb = await wbOf(oldSheets());
  assert.deepEqual(priceJob(owb, { on: ['carpentry'], trades: { carpentry: { frpSf: 100, doors: 1 } } }).trades[0].missing, []);   // the v3.1 rates are not missing when not used
  const os = priceJob(owb, { on: ['carpentry'], trades: { carpentry: { solidSurfaceLf: 10 } } }).trades[0];
  assert.deepEqual([os.missing, lineOf(os, /^Solid surface/).amount, os.complete], [['Solid surface install per LF'], null, false]);

  const wb = await wbOf(), x = { rubberBaseLf: 100, woodBaseLf: 10, vct: true, frpSf: 100, frpSize: '4x9', frpBrand: 'Brand X', frpPanelRate: 120, doors: 2, doubleDoors: 1, casework: true, otherCabinetry: true,
    solidSurfaceLf: 10, wainscotSf: 20, specialtyTrimLf: 10, millworkPanelSf: 4, smallInstalls: 2, perimeterBays: 25, equipSetDays: 3, equipRentalDays: 2, lift: true, stripCurtains: true };
  const c = priceJob(wb, { job: { far: true }, on: ['carpentry'], trades: { carpentry: x } }).trades[0], flags = c.flags.join(' ');
  // VCT: no rubber base; the wood base stays
  assert.ok(!lineOf(c, /rubber base/i)); assert.match(flags, /VCT flooring: rubber\/vinyl base is by flooring/); assert.equal(lineOf(c, /^Install wood base/).amount, 25);
  // brand-name FRP, 4x9: 100 SF ÷ 34, rounded up, + 3 waste = 6 panels at the live price and the brand-name labor; the trim has no live price yet
  const panels = lineOf(c, /^FRP panels, Brand X/);
  assert.deepEqual([panels.quantity, panels.rate, panels.amount], [6, 120, 720]); assert.match(panels.description, /34 SF per 4x9 panel/);
  assert.equal(lineOf(c, /^FRP trim and adhesive/).amount, null); assert.equal(lineOf(c, /^Install brand-name FRP/).amount, 330); assert.match(flags, /enter the live price of the trim and adhesive/); assert.match(flags, /MF-26 still open/);
  assert.deepEqual([lineOf(c, /^Single door/).amount, lineOf(c, /^Double door/).amount, lineOf(c, /^Solid surface/).unit, lineOf(c, /^Solid surface/).amount], [620, 460, 'LF', 700]);
  assert.equal(lineOf(c, /casework/).amount, 2600); assert.match(lineOf(c, /casework/).description, /set only \(2 crew-days\)$/); assert.match(flags, /CA-08 still open/);
  // the crew-days in the casework text are read from the cell, not typed in
  const cw = SHEETS(); cw.Carpentry = cw.Carpentry.map((row) => row.map((c) => (typeof c === 'string' ? c.replace(/\b2 crew-days =/, '3 crew-days =') : c)));
  const c3 = priceJob(await wbOf(cw), { on: ['carpentry'], trades: { carpentry: { casework: true } } }).trades[0];
  assert.match(lineOf(c3, /casework/).description, /\(3 crew-days\)$/); assert.match(c3.flags.join(' '), /once per job \(3 crew-days\)/); assert.deepEqual(c3.missing, []); assert.match(flags, /Other cabinetry on the plans: not priced/);
  assert.deepEqual([lineOf(c, /wainscot/).amount, lineOf(c, /^Specialty trim/).amount, lineOf(c, /^Millwork wall/).amount], [100, 25, 11]);
  assert.equal(lineOf(c, /^Small installs/).amount, 500); assert.match(flags, /CA-15 still open/);
  // 25 bays ÷ 10 a crew-day, rounded up, at the daily rate; the equipment set at the daily rate; the rental is equipment, not labor
  assert.deepEqual([lineOf(c, /^Perimeter fixtures/).quantity, lineOf(c, /^Perimeter fixtures/).amount], [3, 5100]); assert.match(flags, /Perimeter fixture days are an estimate/);
  assert.equal(lineOf(c, /^Equipment set/).amount, 5100); assert.deepEqual([lineOf(c, /^Equipment rental/).group, lineOf(c, /^Equipment rental/).amount], ['Equipment', 300]);
  assert.deepEqual([lineOf(c, /^Lift/).group, lineOf(c, /^Lift/).amount], ['Extras', 450]);
  assert.match(flags, /Strip door curtains \/ barrier chain: ask the user \(CA-11\)/); assert.match(flags, /OR-08 still open/);
  // standard FRP, 4x8: the sheet price with trim and adhesive included
  const std = priceJob(wb, { on: ['carpentry'], trades: { carpentry: { frpSf: 100 } } }).trades[0];
  assert.deepEqual([lineOf(std, /^FRP panels/).quantity, lineOf(std, /^FRP panels/).rate, lineOf(std, /^Install FRP/).rate], [7, 90, 45]); assert.doesNotMatch(std.flags.join(' '), /OR-08/);
  // at night, the differential is on the labor lines only: never the material, the rental or the lift
  const n = priceJob(wb, { job: { mall: true, nightNote: 'Work after 10pm (note 3)' }, on: ['carpentry'], trades: { carpentry: x } }).trades[0];
  assert.equal(lineOf(n, /^Night/).quantity, sumOf(n.lines.filter((l) => l.group === 'Labor')));
});

test('ACT (v3.1): seismic per SF of ceiling, tile replacement only by full cartons, the patch allowance, and the flags for small jobs, clouds and seismic at night; the older wording still reads', async () => {
  const { v, missing } = await ratesOf('act'); assert.deepEqual(missing, []);
  assert.deepEqual([v.labor, v.tile, v.clips, v.specialtyWaste, v.seismic, v.seismicBasis, v.patch, v.lift], [3, 3, 0.05, 0.1, 1.1, { perSf: true }, 0.15, 500]);
  const old = await ratesOf('act', oldSheets()); assert.deepEqual([old.v.seismic, old.v.seismicBasis, old.v.patch], [40, { sfPer: 4 }, null]);
  const wb = await wbOf(), owb = await wbOf(oldSheets()), base = { sf: 1000, gridRate: 2, tileName: 'Cortega' };
  // seismic: a complete package per SF; the older "(sq ft / 4) × $40" is still priced its way
  assert.deepEqual(['amount', 'unit'].map((k) => lineOf(priceJob(wb, { on: ['act'], trades: { act: { ...base, seismic: true } } }).trades[0], /^Seismic/)[k]), [1100, 'SF']);
  assert.deepEqual(['quantity', 'amount'].map((k) => lineOf(priceJob(owb, { on: ['act'], trades: { act: { ...base, seismic: true } } }).trades[0], /^Seismic/)[k]), [250, 10000]);
  // the patch allowance on the grid and tile, flagged; specialty grid waste flagged for MF-26; small job and clouds only flagged
  const p = priceJob(wb, { on: ['act'], trades: { act: { ...base, patch: true, specialtyGrid: true, smallJob: true, clouds: true } } }).trades[0], pf = p.flags.join(' ');
  assert.deepEqual([lineOf(p, /patch allowance/).quantity, lineOf(p, /patch allowance/).amount], [5200, 780]); assert.match(pf, /Patch allowance at 15% .* ask the user if it should be more/);
  assert.match(pf, /MF-26 still open/); assert.match(pf, /Small job: work out the live grid price from full cartons/); assert.match(pf, /Specialty clouds: ask the user/);
  assert.deepEqual(priceJob(owb, { on: ['act'], trades: { act: base } }).trades[0].missing, []);
  assert.deepEqual(priceJob(owb, { on: ['act'], trades: { act: { ...base, patch: true } } }).trades[0].missing, ['Salvaged tile / grid patch allowance (%)']);
  // tile replacement only: full cartons (at least one), the install labor, no grid, clips or wire
  const t = priceJob(wb, { on: ['act'], trades: { act: { sf: 100, tileOnly: true, tileCartonSf: 64 } } }).trades[0];
  assert.deepEqual(t.lines.map((l) => [l.group, l.quantity, l.amount]), [['Material', 128, 384], ['Labor', 100, 300], ['Extras', 684, 47.88]]);
  assert.deepEqual(t.flags, ['No tile or grid named on the plans: the standard tile is priced; say so on the proposal.']);   // tile replacement only, no tile named
  assert.deepEqual(priceJob(wb, { on: ['act'], trades: { act: { sf: 100, tileOnly: true, tileCartonSf: 64, tileName: 'Cortega' } } }).trades[0].flags, []);
  // the patch allowance is not taken on tile replacement only: flagged, not priced
  const tp = priceJob(wb, { on: ['act'], trades: { act: { sf: 100, tileOnly: true, tileCartonSf: 64, tileName: 'Cortega', patch: true } } }).trades[0];
  assert.ok(!lineOf(tp, /patch allowance/i)); assert.match(tp.flags.join(' '), /Patch allowance is not priced on tile replacement only/); assert.deepEqual(tp.missing, []);
  assert.equal(lineOf(priceJob(wb, { on: ['act'], trades: { act: { sf: 10, tileOnly: true, tileCartonSf: 64 } } }).trades[0], /^Tile replacement/).quantity, 64);
  const nc = priceJob(wb, { on: ['act'], trades: { act: { sf: 100, tileOnly: true } } }).trades[0];
  assert.equal(lineOf(nc, /^Tile replacement/).amount, null); assert.match(nc.flags.join(' '), /enter the SF per carton/);
  // at night: the differential on the install labor only; the seismic package is flagged, not marked up
  const n = priceJob(wb, { job: { mall: true, nightNote: 'Nights only' }, on: ['act'], trades: { act: { ...base, seismic: true } } }).trades[0];
  assert.equal(lineOf(n, /^Night/).quantity, 3000); assert.match(n.flags.join(' '), /not applied to the seismic package/);
});

test('Paint (v3.1): 3 coats, the return trip on material, labor and tape (not the lifts), the open-deck surface factor, frames, stained doors, base and trim, lift and boom together; the older wording still reads', async () => {
  const { v, missing } = await ratesOf('painting'); assert.deepEqual(missing, []);
  assert.deepEqual([v.coats, v.waste, v.std, v.walls, v.hmFrame, v.stainLeaf, v.stainFrame, v.baseTrim, v.deckFactor, v.returnTrip, v.tapePaper, v.lift, v.boom], [3, 0.1, { price: 40, sf: 250 }, 0.9, 40, 240, 45, 1.25, 0.04, 0.05, 400, 1650, 2500]);
  const old = await ratesOf('painting', oldSheets()); assert.deepEqual([old.v.coats, old.v.lift, old.v.deckFactor, old.v.returnTrip], [4, 1100, 0, 0.05]);
  const owb = await wbOf(oldSheets()); assert.deepEqual(priceJob(owb, { on: ['painting'], trades: { painting: { wallSf: 100, high: true } } }).trades[0].missing, []);
  const wb = await wbOf(), x = { wallSf: 1000, ceilingSf: 500, exteriorSf: 200, doors: 2, hmFrames: 3, stainedDoors: 2, stainedFrames: 1, baseTrimLf: 100, openDeckSf: 1000, floorCoatSf: 100,
    wallpaperSf: 50, wallpaperOurs: true, intumescent: true, high: true, boom: true };
  const p = priceJob(wb, { job: { far: true }, on: ['painting'], trades: { painting: x } }).trades[0], flags = p.flags.join(' ');
  assert.deepEqual([lineOf(p, /^Paint:/).quantity, lineOf(p, /^Paint:/).amount], [23, 920]);   // 1,700 SF × 3 coats ÷ 250 + 10% = 22.44, rounded up
  assert.deepEqual(['HM frames', 'Stained doors', 'Stained door frames', 'base / trim'].map((d) => lineOf(p, new RegExp(d)).amount), [120, 480, 45, 125]);
  // open deck + the 4% surface factor; floor coatings at the same rate with no factor
  assert.deepEqual([lineOf(p, /^Open deck/).quantity, lineOf(p, /^Open deck/).amount, lineOf(p, /^Epoxy/).amount], [1040, 832, 80]);
  assert.deepEqual([lineOf(p, /^Lift/).amount, lineOf(p, /^Boom/).amount], [1650, 2500]);   // the inside lift and the boom on one job
  const trip = lineOf(p, /^Return trip/), tape = lineOf(p, /^Tape/);
  assert.equal(trip.quantity, sumOf([...p.lines.filter((l) => l.group === 'Material' || l.group === 'Labor'), tape])); assert.equal(trip.rate, 5);
  for (const re of [/MF-26 still open/, /Exterior paint material is priced/, /PT-02 still open/, /Wallpaper material is ours/, /Intumescent coating: no rate/, /OR-08 still open/]) assert.match(flags, re);
  // wallpaper furnished by us with no live price: an unpriced material line, so the trade is not complete; with a live price it is priced
  assert.deepEqual([lineOf(p, /^Wallpaper material/).group, lineOf(p, /^Wallpaper material/).quantity, lineOf(p, /^Wallpaper material/).amount, p.complete], ['Material', 50, null, false]);
  const wpp = priceJob(wb, { on: ['painting'], trades: { painting: { wallpaperSf: 50, wallpaperOurs: true, wallpaperRate: 3 } } }).trades[0];
  assert.deepEqual([lineOf(wpp, /^Wallpaper material/).amount, lineOf(wpp, /^Wallpaper install/).amount, wpp.complete], [150, 250, true]); assert.doesNotMatch(wpp.flags.join(' '), /Wallpaper material/);
  assert.ok(!lineOf(priceJob(wb, { on: ['painting'], trades: { painting: { wallpaperSf: 50, wallpaperRate: 3 } } }).trades[0], /^Wallpaper material/));   // by others: no material
  // at night the differential is on the labor lines only (not the paint, the lifts, the tape or the return trip)
  const n = priceJob(wb, { job: { mall: true, nightNote: 'Nights only' }, on: ['painting'], trades: { painting: x } }).trades[0];
  assert.equal(lineOf(n, /^Night/).quantity, sumOf(n.lines.filter((l) => l.group === 'Labor')));
  // several trades work high and Framing is not on the job: the first trade with a lift keeps it; the paint boom is not the shared lift
  const s = priceJob(wb, { on: ['act', 'carpentry', 'painting'], trades: { act: { sf: 100, gridRate: 2, tileName: 'x', lift: true }, carpentry: { lift: true, doors: 1 }, painting: { wallSf: 100, high: true, boom: true } } });
  assert.deepEqual(s.trades.map((t) => !!lineOf(t, /^Lift/)), [true, false, false]); assert.ok(lineOf(s.trades[2], /^Boom/));
});

test('takeoff lines for the finishes trades are guessed to the right box: painted and stained doors to Paint (stainless doors are Carpentry\'s), wood base and painted base not to rubber base, door hardware to small installs', () => {
  const g = (name, unit) => { const m = guess({ name, unit }); return m && `${m.trade}.${m.input}`; };
  assert.deepEqual([g('Door', 'EA'), g('Double door', 'EA'), g('Paint doors', 'EA'), g('Stained door', 'EA'), g('Stained door frame', 'EA'), g('HM frame', 'EA')],
    ['carpentry.doors', 'carpentry.doubleDoors', 'painting.doors', 'painting.stainedDoors', 'painting.stainedFrames', 'painting.hmFrames']);
  assert.deepEqual([g('Rubber base', 'LF'), g('Wood base', 'LF'), g('Base paint', 'LF'), g('Chair rail', 'LF'), g('Solid surface', 'LF')],
    ['carpentry.rubberBaseLf', 'carpentry.woodBaseLf', 'painting.baseTrimLf', 'carpentry.chairRailLf', 'carpentry.solidSurfaceLf']);
  assert.deepEqual([g('Paint P1', 'SF'), g('Wallpaper WC-1', 'SF'), g('Exterior paint', 'SF'), g('Open deck', 'SF'), g('Epoxy floor', 'SF'), g('Marmoleum wainscot', 'SF')],
    ['painting.wallSf', 'painting.wallpaperSf', 'painting.exteriorSf', 'painting.openDeckSf', 'painting.floorCoatSf', 'carpentry.wainscotSf']);
  assert.deepEqual([g('Painted base', 'LF'), g('Base painting', 'LF'), g('Base - painted', 'LF'), g('Woodbase', 'LF'), g('Vinyl base', 'LF')],
    ['painting.baseTrimLf', 'painting.baseTrimLf', 'painting.baseTrimLf', 'carpentry.woodBaseLf', 'carpentry.rubberBaseLf']);
  assert.deepEqual([g('Stainless steel door', 'EA'), g('Stainless door frame', 'EA'), g('Staining door', 'EA'), g('Door hardware', 'EA'), g('Stainless corner guards', 'EA'), g('Corner guards', 'EA')],
    ['carpentry.doors', 'carpentry.doors', 'painting.stainedDoors', 'carpentry.smallInstalls', 'carpentry.ssChannel', 'carpentry.cornerGuards']);
  // no unit: a painted door or base is not a wall to paint
  assert.deepEqual([g('Paint doors'), g('Base paint'), g('Paint P1')], ['painting.doors', 'painting.baseTrimLf', 'painting.wallSf']);
});
