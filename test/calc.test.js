import { test } from 'node:test';
import assert from 'node:assert/strict';
import { book, SHEETS } from './calcbook.js';
const { xlsxGrid } = await import('../server/xlsx.js');
const { Workbook, readRates } = await import('../server/calc/sheet.js');
const { COMMON_RATES } = await import('../server/calc/common.js');
const { TRADES, priceJob, chatText, takeoffRows, guess } = await import('../server/calc/index.js');
const { arithmetic } = await import('../server/mathCheck.js');
const wbOf = async (sheets = SHEETS(), name = 'Estimating v9.9 - test.xlsx') => new Workbook(await xlsxGrid(await book(sheets)), name);
const lineOf = (t, re) => t.lines.find((l) => re.test(l.description));

test('the Price Calculator reads every rate from the estimating sheet by its label, and leaves a rate it cannot find unpriced and flagged', async () => {
  const wb = await wbOf(); assert.equal(wb.version, 'v9.9');
  for (const t of TRADES) assert.deepEqual(readRates(wb, [...COMMON_RATES, ...t.rates]).missing, [], t.key);
  assert.deepEqual(readRates(wb, COMMON_RATES).v, { overhead: 0.07, oiExcept: ['Demolition', 'Concrete Cutting'], mall: 0.25, hotel: 100, rooms: 3, hotelMinDays: 3, farMiles: 50, farFrom: { text: 'Davenport, FL 33897' }, liftBy: { trade: 'FRAMING' } });
  // no permit on this sheet: the line is there, unpriced; the trade is not complete and says what is missing
  const s = SHEETS(); s.Plumbing = s.Plumbing.filter((r) => r[0] !== 'Permit');
  const p = priceJob(await wbOf(s), { on: ['plumbing'], trades: { plumbing: { fixtures: [{ tag: 'WC-1', count: 2, price: 400 }] } } }).trades[0];
  assert.equal(lineOf(p, /^Permit$/).amount, null); assert.equal(p.complete, false); assert.deepEqual(p.missing, ['Plumbing permit']); assert.deepEqual(p.unpriced, ['Permit']);
  assert.equal(priceJob(null, { on: ['concrete'], trades: { concrete: { trenchLf: 10 } } }).trades[0].complete, false);   // no sheet at all: nothing is guessed
});

// the Demolition tab in the older wording: carpet in SF per day at its own day rate, one floor rate, no v3.1 rows
const OLD_DEMO = [['Labor Rate'], ['$1,000/Day'], ['ACT Ceiling Removal'], ['1000 sq ft/ Day'], ['Drywall Ceiling Removal'], ['400 sq ft/ Day'], ['Floor Removal', 'Floor Removal Equipment'], ['$2.00/sq ft (own line)', '$150/day'],
  ['Wall Removal'], ['$1.50/Sq ft.', 'Walls with 1 or 2 Sides'], ['Lifts'], ['$400/ Working Week', 'Rounded Up'], ['RR Fixture Removal'], ['$100/Fixture'], ['Task', 'Basis', 'Rate'], ['Signs', 'Get Count', '$10/sign'],
  ['Roll-up door / mall gate', 'Per opening', '$300 roll-up · $1,200/day entry gate'], ['Carpet + base removal', '2,500 SF/day', '$1,000/day']];
test('Demolition (v3.1): at cost, crew days per task (drywall rounded down near a full day), per-SF and per-count lines, the scraper over the sheet\'s tile SF, the lift by working week; night on labor only and hotel nights = crew-days', async () => {
  const wb = await wbOf(), x = { deck: 18, actSf: 2400, gwbSf: 500, tileSf: 600, scraperDays: 2, fixtures: 4, signs: 3, wallLf: 100, wallHeight: 10 };
  const d = priceJob(wb, { on: ['demolition'], trades: { demolition: x } }).trades[0];
  assert.deepEqual(d.lines.map((l) => [l.quantity, l.unit, l.rate, l.amount]), [[3, 'day', 1000, 3000], [2, 'day', 1000, 2000], [1000, 'SF', 1.5, 1500], [600, 'SF', 2, 1200], [4, 'EA', 100, 400], [3, 'EA', 10, 30], [2, 'day', 150, 300], [1, 'week', 400, 400]]);
  assert.equal(d.total, 8830); assert.equal(d.overhead, false); assert.ok(!lineOf(d, /overhead/i), 'no Overhead & Insurance on demolition'); assert.equal(d.complete, true);
  assert.match(lineOf(d, /^ACT/).description, /2,400 SF ÷ 1,000 SF\/day, rounded up/); assert.match(lineOf(d, /^Walk-behind floor scraper/).description, /over 400 SF/);
  assert.equal(d.flags.length, 2); assert.match(d.flags[0], /DM-14\/05\/25\/23 still open/); assert.match(d.flags[1], /existing wall finishes: Treat as paint on GWB/);
  // night on the labor lines only (not the scraper or the lift); the hotel nights are the 5 crew-days × 3 rooms, after the night line
  const far = priceJob(wb, { job: { mall: true, far: true, nightNote: 'Work after 10pm (note 3)' }, on: ['demolition'], trades: { demolition: x } }).trades[0];
  assert.equal(lineOf(far, /night\/after-hours/i).amount, 2032.5); assert.deepEqual([lineOf(far, /hotel/i).quantity, lineOf(far, /hotel/i).amount], [15, 1500]); assert.equal(far.total, 12363);
  assert.match(far.flags.join(' '), /Hotel nights are the crew-days/);
  const typed = priceJob(wb, { job: { far: true }, on: ['demolition'], trades: { demolition: { ...x, hotelDays: 2 } } }).trades[0];
  assert.equal(lineOf(typed, /hotel/i).quantity, 6); assert.match(typed.flags.join(' '), /Hotel nights entered \(2\) are not the 5 crew-days/);
  // fewer crew-days than OVERALL RULES asks for: no hotel; part days count as whole nights
  assert.match(priceJob(wb, { job: { far: true }, on: ['demolition'], trades: { demolition: { deck: 10, gwbSf: 400 } } }).trades[0].flags.join(' '), /No hotel: this trade has 1 crew-day, fewer than the 3/);
  const part = priceJob(wb, { job: { far: true }, on: ['demolition'], trades: { demolition: { deck: 10, conduit: true, restaurantMisc: true, hoods: 1 } } }).trades[0];
  assert.deepEqual(lineOf(part, /hotel/i).quantity, 18); assert.match(part.flags.join(' '), /5\.25 crew-days, counted as 6 nights/);
  // no deck height: the sheet's height is assumed and flagged; no scraper days: the scraper is not priced and the trade not complete
  const bare = priceJob(wb, { on: ['demolition'], trades: { demolition: { tileSf: 800 } } }).trades[0];
  assert.match(bare.flags[0], /16 ft is assumed/); assert.equal(lineOf(bare, /scraper/i).amount, null); assert.equal(bare.complete, false); assert.match(lineOf(bare, /lift/i).description, /deck over 12 ft/);
  assert.match(bare.flags.join(' '), /enter the scraper days/);
  // the drywall ceiling rounds down within the sheet's 80 SF of a full day, otherwise up
  const gwb = (sf) => lineOf(priceJob(wb, { on: ['demolition'], trades: { demolition: { deck: 10, gwbSf: sf } } }).trades[0], /^Drywall/);
  assert.deepEqual([gwb(870).quantity, gwb(900).quantity], [2, 3]); assert.match(gwb(870).description, /rounded down \(within 80 SF of a full day\)/);
});

test('Demolition (v3.1): the new lines, the minimum charge, ductwork and pull-down per started block of store SF (all-in, so no night on them), the open questions flagged, and the older wording', async () => {
  const wb = await wbOf();
  const x = { deck: 10, storefrontLf: 40, wallTileSf: 200, columnSf: 50, cmuOpeningSf: 30, carpetSf: 1000, residueSf: 100, grindSf: 100, otherFloorSf: 100, curbLf: 20, awnings: 2, extSigns: 1,
    coolers: 2, hoods: 1, restaurantMisc: true, stripOut: true, conduit: true, haul: true, duct: true, pulldown: true, storeSf: 7000, rideOnDays: 1, gates: 1 };
  const d = priceJob(wb, { on: ['demolition'], trades: { demolition: x } }).trades[0], amt = (re) => lineOf(d, re).amount;
  assert.deepEqual([amt(/^Wiring/), amt(/^Walk-in cooler/), amt(/^Kitchen hood/), amt(/^Restaurant/), amt(/^Millwork/)], [2000, 3000, 250, 3000, 1500]);   // crew-days: 2 + 2 × 1.5 + 0.25 + 3 + 1.5
  assert.deepEqual([lineOf(d, /^Haul adder/).quantity, amt(/^Haul adder/)], [3.9, 3900]);   // 9.75 crew-days × 0.4
  assert.deepEqual([lineOf(d, /^Ductwork/).quantity, amt(/^Ductwork/), lineOf(d, /^Light fixture/).quantity, amt(/^Light fixture/)], [2, 1600, 3, 2100]);   // 7,000 SF: started 4,000 and 3,000 SF blocks
  assert.deepEqual([amt(/^Storefront/), amt(/^Wall tile/), amt(/^Column/), amt(/^CMU/), amt(/^Carpet/), amt(/^Other floor/), amt(/^Floor residue/), amt(/^Adhesive/), amt(/^Exterior curb/), amt(/^Exterior sign/), amt(/^Awning/), amt(/^Ride-on/)],
    [1200, 250, 55, 900, 1250, 225, 175, 250, 300, 900, 1200, 350]);
  assert.equal(amt(/^Entry gate/), null); assert.equal(d.complete, false); assert.ok(!lineOf(d, /^Lift/), 'deck at 10 ft and no ACT: no lift');
  const f = d.flags.join(' ');
  for (const re of [/Ductwork.*\$1,600 at \$800 per started 4,000 SF; pro-rata it would be \$1,400 \(DM-15 still open/, /pull-down: \$2,100 .*pro-rata it would be \$1,633\.33/, /DM-08 still open/, /DM-14 \/ DM-05 still open/, /DM-14\/05\/25\/23 still open/, /enter the days for each gate/]) assert.match(f, re);
  assert.doesNotMatch(f, /existing wall finishes/, 'wall tile is in scope');
  assert.equal(priceJob(wb, { on: ['demolition'], trades: { demolition: { ...x, gateDays: 2 } } }).trades[0].total, 26805);
  // the minimum charge tops the lines up to the sheet's crew-days
  const small = priceJob(wb, { on: ['demolition'], trades: { demolition: { deck: 10, carpetSf: 100 } } }).trades[0];
  assert.match(lineOf(small, /^Minimum charge/).description, /1 crew-day \(the lines above come to \$125\)/); assert.equal(small.total, 1000);
  // night work: the ductwork rate includes the lift, so its night differential waits for the labor share; the minimum top-up is labor
  const night = priceJob(wb, { job: { mall: true, nightNote: 'Nights only' }, on: ['demolition'], trades: { demolition: { deck: 10, duct: true, storeSf: 4000 } } }).trades[0];
  assert.deepEqual([lineOf(night, /labor only/).amount, night.complete], [50, false]); assert.match(night.flags.join(' '), /Night differential not priced on the all-in rates \(Ductwork removal/);
  assert.match(priceJob(wb, { on: ['demolition'], trades: { demolition: { deck: 10, duct: true } } }).trades[0].flags.join(' '), /enter the store area/);
  // takeoff lines go to the narrower box first
  for (const [name, unit, input] of [['Demo carpet flooring', 'SF', 'carpetSf'], ['Demo VCT mastic residue', 'SF', 'residueSf'], ['Remove floor adhesive (grind)', 'SF', 'grindSf'], ['Demo wall tile', 'SF', 'wallTileSf'],
    ['Demo existing storefront', 'LF', 'storefrontLf'], ['Remove exterior sign', 'EA', 'extSigns'], ['Demo interior sign', 'EA', 'signs'], ['Demo VCT', 'SF', 'tileSf']]) assert.deepEqual(guess({ name, unit }), { trade: 'demolition', input }, name);
  // the older wording still reads: carpet by crew-days at its own day rate, the one floor rate for tile and other floors; the v3.1 rules it lacks are reported
  const s = SHEETS(); s.Demolition = OLD_DEMO;
  const o = priceJob(await wbOf(s), { on: ['demolition'], trades: { demolition: { deck: 10, carpetSf: 2600, tileSf: 300, otherFloorSf: 100, signs: 1 } } }).trades[0];
  assert.deepEqual([lineOf(o, /^Carpet/).description, lineOf(o, /^Carpet/).amount, lineOf(o, /^Tile/).amount, lineOf(o, /^Other floor/).amount, lineOf(o, /sign/).amount],
    ['Carpet and base removal: 2,600 SF ÷ 2,500 SF/day, rounded up', 2000, 600, 200, 10]);
  assert.deepEqual(o.missing, ['Tile / VCT SF over which a floor scraper is needed', 'Deck height (ft) over which a lift is needed', 'Minimum charge (crew-days)']);
});

test('Demolition (v3.1) review fixes: the minimum after the shared lift, the hotel flags, takeoff words, the floor fallback, the lift-included flag, the older rule rows and the flag-only boxes', async () => {
  const wb = await wbOf(), walls = { deck: 14, wallLf: 50, wallHeight: 10 }, framing = { sharedLift: true, liftMonths: 2, walls: [{ lf: 10, height: 10, top: 'Deck', sides: '0' }] };
  // alone, the lift brings the walls over the minimum; when Framing carries the shared lift, the walls are topped up to the minimum
  const alone = priceJob(wb, { on: ['demolition'], trades: { demolition: walls } }).trades[0];
  assert.deepEqual([alone.total, !!lineOf(alone, /^Minimum charge/)], [1150, false]);
  const shared = priceJob(wb, { on: ['demolition', 'framing'], trades: { demolition: walls, framing } }).trades[0];
  assert.ok(!lineOf(shared, /^Lift/)); assert.deepEqual([lineOf(shared, /^Minimum charge/).amount, shared.total], [250, 1000]);
  // under the hotel minimum: no hotel, and no flag that the nights entered are priced
  const few = priceJob(wb, { job: { far: true }, on: ['demolition'], trades: { demolition: { deck: 10, wallLf: 100, wallHeight: 10, hotelDays: 3 } } }).trades[0], ff = few.flags.join(' ');
  assert.ok(!lineOf(few, /hotel/i)); assert.match(ff, /No hotel: this trade has 0 crew-days/); assert.doesNotMatch(ff, /nights entered are priced/);
  // the minimum top-up is not a line priced per unit, so it does not call for the per-unit hotel flag
  const hood = priceJob(wb, { job: { far: true }, on: ['demolition'], trades: { demolition: { deck: 10, hoods: 1 } } }).trades[0];
  assert.ok(lineOf(hood, /^Minimum charge/)); assert.doesNotMatch(hood.flags.join(' '), /lines priced per SF/);
  // a line not priced: the minimum is not checked, and says so
  assert.match(priceJob(wb, { on: ['demolition'], trades: { demolition: { deck: 10, gates: 1 } } }).trades[0].flags.join(' '), /Minimum charge: 1 crew-day: not checked/);
  // the ductwork rate includes a lift: flagged also when the lift went to the shared lift
  const duct = priceJob(wb, { on: ['demolition', 'framing'], trades: { demolition: { deck: 10, actSf: 100, duct: true, storeSf: 4000 }, framing } }).trades[0], df = duct.flags.join(' ');
  assert.match(df, /No lift on this trade/); assert.match(df, /includes a lift: check that the lift is not counted twice \(this trade's lift rental, or the one shared lift/);
  // takeoff words: adhesive with tile is tile, lighting is never a plumbing fixture here, a CMU wall is not a CMU opening
  for (const [name, unit, input] of [['Demo VCT and adhesive', 'SF', 'tileSf'], ['Remove VCT incl. adhesive', 'SF', 'tileSf'], ['Demo toilet', 'EA', 'fixtures'], ['Demo CMU opening (saw-cut)', 'SF', 'cmuOpeningSf']]) assert.deepEqual(guess({ name, unit }), { trade: 'demolition', input }, name);
  for (const [name, unit, input] of [['Demo lighting fixtures', 'EA', 'fixtures'], ['Demo light fixtures', 'EA', 'fixtures'], ['Demo CMU wall', 'SF', 'cmuOpeningSf'], ['Demo slab saw-cut', 'SF', 'cmuOpeningSf']]) assert.notDeepEqual(guess({ name, unit }), { trade: 'demolition', input }, name);
  // a floor cell with several prices and no "Other floors": other floors are not given the first price, they are reported missing
  const s = SHEETS(), at = s.Demolition.findIndex((r) => /^Floor Removal$/.test(r[0])) + 1; s.Demolition[at] = ['Tile / VCT / ceramic $2.00/SF · Carpet (incl. base) $1.25/SF — own line', '$150/day'];
  const nf = priceJob(await wbOf(s), { on: ['demolition'], trades: { demolition: { deck: 10, otherFloorSf: 100, tileSf: 100 } } }).trades[0];
  assert.deepEqual([lineOf(nf, /^Other floor/).amount, lineOf(nf, /^Tile/).amount], [null, 200]); assert.ok(nf.missing.includes('Other floor removal per SF (wood, rubber, laminate)'));
  // the older rule rows still read: the scraper SF, the conduit days, the height assumed and the lift deck height
  const o = SHEETS(); o.Demolition = [...OLD_DEMO, ['Floor scraper', 'Tile/VCT >300 SF'], ['Electrical', 'wiring/conduit to source → +3 day'], ['Wall height', "Unknown: assume 15'"], ['Lift', "ACT or deck >11'"]];
  const demo = TRADES.find((t) => t.key === 'demolition'), v = readRates(await wbOf(o), demo.rates).v;
  assert.deepEqual([v.scraperOver, v.conduitDays, v.height, v.liftOverDeck], [300, 3, 15, 11]);
  // flag-only boxes, and the haul adder with no crew-day tasks
  const fo = priceJob(wb, { on: ['demolition'], trades: { demolition: { deck: 10, wallLf: 10, extDoors: 2, ewh: true, haul: true } } }).trades[0], fof = fo.flags.join(' ');
  for (const re of [/Exterior doors to remove \(2\): no demo rate on the sheet/, /Electric water heater \(EWH\) removal: no rate on the sheet/, /Haul adder: there are no crew-day tasks/]) assert.match(fof, re);
  assert.ok(!lineOf(fo, /^Haul/) && !lineOf(fo, /door|water heater/i));
});

test('Framing & Drywall (v3.1): studs by count and the length the sheet sells, track in 10 ft pieces with slip track to deck, board to 6" above the ceiling and finish to it, the lift per month, no extra material or procurement, then Overhead & Insurance', async () => {
  const wb = await wbOf();
  const t = priceJob(wb, { on: ['framing'], trades: { framing: { walls: [{ tag: 'A', lf: 100, height: 17, top: 'Deck', ceiling: 10, openings: 1, corners: 2, sides: '2', board: '5/8"', finish: 'Level 4' }] } } }).trades[0];
  const got = (re, o = t) => { const l = lineOf(o, re); return [l.quantity, l.rate, l.amount]; };
  // 75 + 1 + 2 per opening + 2 corners; 17 ft to deck buys 20 ft studs (no 18 ft stud on Rule 5); the stud grid's gauge is written "20.0"
  assert.deepEqual(got(/studs/), [1600, 1.5, 2400]); assert.match(lineOf(t, /studs/).description, /80 × 20'/);
  assert.deepEqual(got(/bottom track/), [100, 0.7, 70]); assert.deepEqual(got(/slip track/), [100, 1, 100]);
  assert.deepEqual(got(/^Wall A: framing/), [100, 47, 4700]);   // to deck: the higher labor rate
  // board and hang: 100 LF × (10 ft ceiling + 6") × 2 sides = 2,100 SF; finish, compound and tape: to the ceiling only, 2,000 SF
  assert.deepEqual(got(/board 4x12/), [44, 24, 1056]); assert.deepEqual(got(/^Hang/), [2100, 0.7, 1470]); assert.deepEqual(got(/^Finish Level 4/), [2000, 0.75, 1500]);
  assert.deepEqual(got(/Joint compound/), [8, 12, 96]); assert.deepEqual(got(/Joint tape/), [6, 4, 24]);   // 2,000 ÷ 48 = 42 sheets × 32 LF ÷ 250
  // corner beads and drywall screws by the LF of framing
  assert.deepEqual(got(/Corner beads/), [1, 200, 200]); assert.deepEqual(got(/Drywall screws/), [1, 120, 120]); assert.deepEqual(got(/Framing screws/), [1, 120, 120]);
  assert.deepEqual(got(/^Lift/), [1, 1000, 1000]); assert.equal(lineOf(t, /^Lift/).unit, 'month');   // walls over 12 ft: the monthly rate × the ~1 month on OVERALL RULES
  assert.ok(!t.lines.some((l) => /extra .*material|procurement|bridging|kicker/i.test(l.description)), 'no buffer or procurement (removed in v3.0); bridging is off by default; no kickers to deck');
  assert.deepEqual(got(/Overhead/), [12856, 7, 899.92]); assert.equal(t.total, 13756); assert.equal(t.complete, true); assert.deepEqual([t.flags, t.missing], [[], []]);
  // a wall to the ceiling buys the next stud size above it, has top and bottom track, the lower labor rate, board to 6" above it and kickers
  // to the deck (the unknown-height default when no deck height is entered); a missing height is priced at that default and flagged
  const c = priceJob(wb, { on: ['framing'], trades: { framing: { walls: [{ lf: 40, height: 10, top: 'Ceiling', sides: '1' }, { tag: 'B', lf: 20, sides: '0' }] } } }).trades[0];
  assert.match(lineOf(c, /studs/).description, /31 × 12'/); assert.deepEqual([lineOf(c, /top and bottom track/).quantity, lineOf(c, /framing 40 LF/).rate], [80, 38]);
  assert.deepEqual([lineOf(c, /board 4x12/).description, lineOf(c, /^Finish/).quantity], ['5/8" board 4x12: 420 SF ÷ 48 SF per sheet, rounded up', 400]);
  assert.match(lineOf(c, /kickers/).description, /kickers to the 18 ft deck, 10 × 9\.7 ft \(one every 4 ft\), 10 × 10' studs/); assert.deepEqual(got(/kicker labor/, c), [10, 7, 70]);
  assert.match(lineOf(c, /Wall B: studs/).description, /16 × 20'/); assert.ok(lineOf(c, /^Lift/));
  assert.deepEqual(c.flags, ['Deck height not entered: kickers priced to the 18 ft default on OVERALL RULES; confirm it.', 'Wall B: height not entered: priced at the 18 ft default on OVERALL RULES; confirm it.']);
  // bridging only when ticked; a furring wall and a 2-1/2" wall to deck (no slip track price for that size) get standard track top and bottom, and furring no kickers
  const b = priceJob(wb, { on: ['framing'], trades: { framing: { bridging: true, deckHeight: 20, walls: [{ tag: 'F', lf: 30, height: 10, top: 'Free-standing', furring: true, sides: '0' }, { tag: 'S', lf: 10, height: 9, size: '2-1/2"', sides: '0' }] } } }).trades[0];
  assert.deepEqual(got(/Wall F: bridging/, b), [75, 1.5, 112.5]); assert.deepEqual(got(/Wall S: top and bottom track/, b), [20, 0.9, 18]);
  assert.ok(!b.lines.some((l) => /slip|kicker/.test(l.description))); assert.deepEqual(b.flags, []);
  // the prices the calculator gives pass the platform's own math check
  assert.deepEqual(arithmetic([{ title: t.title, total: t.total, method: { lines: t.lines } }]), []);
});

test('Framing & Drywall (v3.1): the Kicker Calculator, gauge and size substitutions, sizes the sheet has no rate for, the open track question, and all-in lines kept out of the night differential', async () => {
  const wb = await wbOf();
  // the sheet's own example: a 10 ft wall under a 20 ft deck, 100 LF: 25 kickers of 11.8 ft, one 12 ft stud each, + labor per kicker
  const k = priceJob(wb, { on: ['framing'], trades: { framing: { deckHeight: 20, walls: [{ tag: 'K', lf: 100, height: 10, top: 'Free-standing', sides: '0' }] } } }).trades[0];
  assert.deepEqual([lineOf(k, /kickers to/).quantity, lineOf(k, /kickers to/).amount, lineOf(k, /kicker labor/).quantity, lineOf(k, /kicker labor/).amount], [300, 450, 25, 175]);
  assert.match(lineOf(k, /kickers to/).description, /25 × 11\.8 ft \(one every 4 ft\), 25 × 12' studs/);
  assert.ok(!lineOf(k, /^Lift/)); assert.match(k.flags.join(' '), /Kickers reach a 20 ft deck: a lift may be needed/);
  const walls = [{ tag: 'G', lf: 20, height: 10, gauge: '16', sides: '0' }, { tag: 'H', lf: 20, height: 10, size: '5-1/2"', gauge: '25', sides: '0' }, { tag: 'T', lf: 10, height: 10, size: '12"', sides: '0' }, { tag: 'E', lf: 10, height: 10, size: '8"', sides: '0' }];
  const d = priceJob(wb, { job: { mall: true, nightNote: 'Nights only' }, on: ['framing'], trades: { framing: { walls, ceilingSf: 100, insulationSf: 100 } } }).trades[0];
  // 16ga at 18ga (VE), 25ga at 20ga, 5-1/2" at the 6" rate and the 6"-10" labor
  assert.deepEqual([lineOf(d, /Wall G: studs/).rate, lineOf(d, /Wall H: studs/).rate, lineOf(d, /Wall H: framing/).rate], [2, 2, 52]);
  assert.match(lineOf(d, /Wall H: studs/).description, /25ga 5-1\/2" \(priced at 20ga 6"\)/);
  // 12": no rate on the sheet, so studs, track and labor are unpriced and the trade is not complete
  assert.deepEqual(['studs', 'track', 'framing'].map((w) => lineOf(d, new RegExp(`Wall T: .*${w}`)).amount), [null, null, null]); assert.equal(d.complete, false);
  // the GWB ceiling is all-in (no board, hang or finish added) and, with the insulation, kept out of the night differential (labor share not on the sheet)
  assert.deepEqual([lineOf(d, /GWB ceiling, all-in/).amount, lineOf(d, /GWB ceiling, all-in/).allIn], [900, true]); assert.ok(!lineOf(d, /board 4x12|^Finish ceiling/));
  assert.equal(lineOf(d, /^Night\/after-hours differential \(labor only\)/).quantity, 940 + 1040 + 520);
  for (const re of [/Wall G: 16ga priced at 18ga .*VE/, /16ga .*CRC rate.*disagree/, /12" studs and track: the sheet has no rate/, /MF-34 still open/, /Night differential not priced on the all-in rates \(GWB ceiling, all-in; Insulation/]) assert.match(d.flags.join('\n'), re);
  // a deck that is not above the wall: no kickers, flagged; a wall priced at the 18 ft default under the same default deck: no kickers, and no "priced to the default" flag
  const nd = priceJob(wb, { on: ['framing'], trades: { framing: { walls: [{ tag: 'N', lf: 10, top: 'Free-standing', sides: '0' }] } } }).trades[0];
  assert.ok(!lineOf(nd, /kickers to/)); assert.match(nd.flags.join('\n'), /Wall N: deck height not entered, and the 18 ft default .* is not above the 18 ft wall, so no kickers/); assert.doesNotMatch(nd.flags.join('\n'), /kickers priced to the/);
  const lo = priceJob(wb, { on: ['framing'], trades: { framing: { deckHeight: 9, walls: [{ tag: 'L', lf: 10, height: 12, top: 'Free-standing', sides: '0' }] } } }).trades[0];
  assert.ok(!lineOf(lo, /kickers to/)); assert.match(lo.flags.join('\n'), /Wall L: the 9 ft deck height is not above the 12 ft wall, so no kickers/);
  // board to deck on a wall that goes to the ceiling: priced to the default deck when none is entered (10 LF × 18 ft × 1 side), and the combination flagged
  const bd = priceJob(wb, { on: ['framing'], trades: { framing: { walls: [{ tag: 'B', lf: 10, height: 10, top: 'Ceiling', boardTo: 'Deck', sides: '1' }] } } }).trades[0];
  assert.equal(lineOf(bd, /^Hang 5\/8" board/).quantity, 180); assert.match(bd.flags.join('\n'), /Wall B: Board To is Deck but Goes To is Ceiling.*18 ft default/); assert.deepEqual(bd.missing, []);
});

test('Framing & Drywall (v3.1): soffits, blocking by the sheet\'s counts, patch and repair by job SF, safing, lead-lined and tile backer board, the shared lift, the hotel question, and the older wording still reads', async () => {
  const wb = await wbOf();
  const x = { walls: [{ tag: 'W', lf: 10, height: 10, ceiling: 9, board: 'Tile backer 5/8" (DensGlass/Dens-Shield)', sides: '1' }], soffits: [{ lf: 10, rise: 3, faces: '2' }], leadSf: 64, patch: true, jobSf: 5000, safingWalls: 2,
    singleRR: 1, multiRR: 1, millworkBlockingSf: 40, flatStockLf: 10, flatGauge: '18', cmuLf: 10, hotelDays: 3 };
  const e = priceJob(wb, { job: { far: true }, on: ['framing'], trades: { framing: x } }).trades[0];
  const got = (re) => { const l = lineOf(e, re); return [l.quantity, l.rate, l.amount]; };
  // soffit: the default 24" run, two faces of the rise boarded: 10 × (3 × 2 + 2) = 80 SF; studs for a 5 ft partition are 10 ft; the soffit labor rate
  assert.deepEqual(got(/^Soffit 1: framing/), [10, 45, 450]); assert.match(lineOf(e, /Soffit 1: studs/).description, /9 × 10'/); assert.deepEqual(got(/^5\/8" board/), [2, 24, 48]);
  // tile backer: standard price + 15%, hung only (not finished); lead-lined: its own sheet price, hang and finish; compound and tape by finish SF (80 + 64)
  assert.deepEqual(got(/^Tile backer .*board 4x12/), [2, 27.6, 55.2]); assert.ok(!e.lines.some((l) => /^Finish.*Tile/.test(l.description)));
  assert.deepEqual([got(/^Lead-lined board/), got(/^Hang lead-lined/)[2], got(/^Finish lead-lined/)[2]], [[2, 100, 200], 48, 44.8]); assert.match(lineOf(e, /Joint compound/).description, /144 finish SF/);
  // blocking: 2 sheets single-user + 4 multi-user (Rule 7) + millwork 40 SF ÷ 32 rounded up + 2; 18ga flat stock
  assert.deepEqual(got(/Fire-rated plywood blocking/), [10, 73.5, 735]); assert.deepEqual(got(/Flat stock blocking 18ga/), [10, 1.6, 16]);
  // patch and repair: the 4,001-7,000 SF tier; safing per wall where shown (flagged); CMU infill at any height (flagged)
  assert.deepEqual(got(/^Patch and repair/), [1, 1200, 1200]); assert.deepEqual(got(/^Safing/), [2, 700, 1400]);
  for (const re of [/run not given: the 24" default/, /MF-14 still open/, /Safing priced per wall/, /OR-08 still open.*about 1 crew-day \(20 LF ÷ 60 LF per day\), fewer than the 3/]) assert.match(e.flags.join('\n'), re);
  assert.equal(e.complete, true); assert.deepEqual(e.missing, []);
  // no job SF: the tier cannot be picked, so the allowance is unpriced and flagged; a ground-up job is flagged
  const p = priceJob(wb, { on: ['framing'], trades: { framing: { patch: true, groundUp: true } } }).trades[0];
  assert.equal(lineOf(p, /^Patch and repair/).amount, null); assert.match(p.flags.join(' '), /enter the job SF to pick the tier/); assert.match(p.flags.join(' '), /MF-27\/33 still open/);
  // one shared lift, carried by Framing: Painting's lift is taken out; with low walls, Framing carries it when the box says other trades work high
  const shared = priceJob(wb, { on: ['framing', 'painting'], trades: { framing: { walls: [{ lf: 10, height: 16, sides: '0' }] }, painting: { wallSf: 100, high: true } } });
  assert.ok(lineOf(shared.trades[0], /^Lift/)); assert.ok(!shared.trades[1].lines.some((l) => /\blift\b/i.test(l.description)));
  const low = priceJob(wb, { on: ['framing'], trades: { framing: { sharedLift: true, liftMonths: 2, walls: [{ lf: 10, height: 10, top: 'Deck', sides: '0' }] } } }).trades[0];
  assert.deepEqual([lineOf(low, /^Lift/).description, lineOf(low, /^Lift/).amount], ['Lift: the one shared lift for the trades working high, 2 months', 2000]);
  // the older wording: gauges written 18 and 20, the R-5 rigid label, the single patch fee, "fire rated", the drywall screws row, a framing-only ceiling
  const old = SHEETS(), swap = (tab, re, row) => { const i = old[tab].findIndex((r) => re.test(String(r[0]))); assert.ok(i >= 0, String(re)); old[tab][i] = row; };
  swap('Metal Framing', /^18\.0$/, ['18', 1, 1.1, 1.2, 2, 2.5, 3, 3.5]); swap('Metal Framing', /^20\.0$/, ['20', 0.5, 0.6, 0.8, 1.5, 2, 2.4, 2.8]);
  swap('Metal Framing', /^rigid insulation/i, ['R-5 1" Rigid Insulation']); swap('Metal Framing', /^\$9\/sq ft ALL-IN/, ['$8/sq ft — FRAMING ONLY.']);
  swap('Metal Framing', /^15\./, ['15. Patch and repair allowance will be a set fee - $1,200']); swap('Metal Framing', /^25\./, ['25. any 1hr fire rated wall noted on plans, add $800 for firestopping, mostly on demising walls.']);
  swap('Metal Framing', /^5\./, ["5. If wall partition goes to deck, automatically assume slip track will be used and Studs are sold, in 10', 12', 14', 16', 20', 24' or 25', 30', round up to decide the price of the stud that will be purchased, based on determined deck height.. deck heigh 17'"]);
  swap('Drywall', /^drywall \(8,000 ct\)/i, ['Drywall – 1 box per 200 LF', 120]);
  swap('Metal Framing', /^7\./, ['7. Fire rated plywood will be required for blocking at sinks and grab bars; if not discernible, assume 3 sheets per restroom, for a single user restroom. For a Multiple user Restroom, use 5 Sheets per RR']);
  swap('Metal Framing', /^26\./, ['26. Soffits will be priced as a partition, 2 tracks and studs at 16" o.c.; for labor we will use the $52/;n ft, as they are usually hanging + bracing']);
  const ow = await wbOf(old), ov = readRates(ow, TRADES.find((t) => t.key === 'framing').rates).v;
  assert.deepEqual([ov.studLengths, ov.rigid, ov.patch, ov.firestop, ov.dwScrews, ov.dwScrewLf, ov.ceiling], [[10, 12, 14, 16, 20, 24, 25, 30], 1.1, [{ max: Infinity, price: 1200 }], 800, 120, 200, { rate: 8, allIn: false }]);
  const o = priceJob(ow, { on: ['framing'], trades: { framing: { walls: [{ lf: 10, height: 10, top: 'Ceiling', sides: '0' }], ceilingSf: 48, patch: true } } }).trades[0];
  assert.deepEqual([lineOf(o, /studs/).amount, lineOf(o, /^Patch/).amount, lineOf(o, /GWB ceiling framing \(framing only\)/).amount, lineOf(o, /^Finish ceiling/).amount], [162, 1200, 384, 45.6]);
  // the older Rule 7 (sheets per restroom) and Rule 26 (soffit labor per ";n ft") still read: 1 single-user × 3 + 2 multi-user × 5 sheets
  const o2 = priceJob(ow, { on: ['framing'], trades: { framing: { singleRR: 1, multiRR: 2, soffits: [{ lf: 10, rise: 3, run: 2 }] } } }).trades[0];
  assert.deepEqual([ov.rrSheets, ov.soffitLabor, lineOf(o2, /Fire-rated plywood blocking/).quantity, lineOf(o2, /^Soffit 1: framing/).rate], [{ single: 3, multi: 5 }, 52, 13, 52]); assert.deepEqual(o2.missing, []);
  // a sheet without the lift rule reports it missing only when it is used (walls, or the shared lift)
  const nl = SHEETS(); nl['Metal Framing'] = nl['Metal Framing'].filter((r) => !/^MANDATORY for walls/i.test(String(r[0]))); const nw = await wbOf(nl);
  assert.ok(!priceJob(nw, { on: ['framing'], trades: { framing: { ceilingSf: 100 } } }).trades[0].missing.some((m) => /lift/i.test(m)));
  assert.ok(priceJob(nw, { on: ['framing'], trades: { framing: { walls: [{ lf: 10, height: 10, sides: '0' }] } } }).trades[0].missing.some((m) => /^Framing lift/.test(m)));
});

test('the other trades follow their tabs: paint gallons with coats and waste, FRP panels, ACT live grid, plumbing live fixtures and rough-in, trenching', async () => {
  const wb = await wbOf();
  const r = priceJob(wb, { on: ['painting', 'carpentry', 'act', 'plumbing', 'concrete'], trades: {
    painting: { wallSf: 1000, doors: 2, brand: 'Benjamin Moore' }, carpentry: { frpSf: 100, restrooms: 1, pipp: true }, act: { sf: 1000, gridRate: 2, tileName: 'Cortega' },
    plumbing: { fixtures: [{ tag: 'LAV-1', count: 2, price: 300, lav: true }] }, concrete: { trenchLf: 20 } } });
  const [paint, carp, act, plumb, conc] = r.trades;
  assert.deepEqual([lineOf(paint, /^Paint \(/).quantity, lineOf(paint, /^Paint \(/).rate], [14, 60]);   // 1,000 SF × 3 coats ÷ 250 + 10%, rounded up
  assert.deepEqual([lineOf(paint, /Return trip/).quantity, lineOf(paint, /Return trip/).amount], [2640, 132]); assert.ok(lineOf(paint, /Tape, paper/));   // paint 840 + labor 1,400 + tape 400
  assert.equal(lineOf(carp, /FRP panels/).quantity, 7); assert.deepEqual([lineOf(carp, /PIPP/).quantity, lineOf(carp, /PIPP/).rate], [1.5, 1700]);   // 100 SF ÷ 30 SF per 4x8 panel, rounded up, + 3 waste
  assert.deepEqual(act.lines.slice(0, 4).map((l) => l.amount), [2000, 3000, 3000, 250]); assert.deepEqual(act.flags, []);
  assert.deepEqual(plumb.lines.map((l) => l.amount), [600, 600, 500, 180, 1200, Math.round(3080 * 7) / 100]); assert.deepEqual([conc.total, conc.overhead], [2000, false]);   // set, TMV, permit, O&I; concrete at cost
  // a live price not given is flagged and left unpriced
  const live = priceJob(wb, { on: ['act'], trades: { act: { sf: 100 } } }).trades[0]; assert.equal(live.complete, false); assert.match(live.flags.join(' '), /grid needs a live price/);
  // the chat text gives every line with its source and the flags, and tells the AI not to reprice
  const text = chatText(r); assert.match(text, /do not reprice them/); assert.match(text, /^ACT: \$\d/m); assert.match(text, /Estimating v9\.9 - test: Paint\)/);
});

test('a PlanSwift takeoff is read with or without a header row (Name and Quantity, or Length, Area and Count); each line is guessed to a box by its words and unit', () => {
  assert.deepEqual(takeoffRows([[['Name', 'Quantity', 'Units'], ['Wall Type 1D-6', '316', 'LF'], ['ACT 2x2', '2,400.5', 'SQ FT'], ['Total', '2716.5', '']]]),
    [{ name: 'Wall Type 1D-6', quantity: 316, unit: 'LF' }, { name: 'ACT 2x2', quantity: 2400.5, unit: 'SF' }]);
  assert.deepEqual(takeoffRows([[['Item', 'Length', 'Area', 'Count'], ['Paint P1', '', '1200', ''], ['Doors', '', '', '6']]]), [{ name: 'Paint P1', quantity: 1200, unit: 'SF' }, { name: 'Doors', quantity: 6, unit: 'EA' }]);
  assert.deepEqual(takeoffRows([[['Condition', 'Quantity'], ['Wall Type 1D-6', '316', 'LF']], [['Demo ACT ceiling', '900', 'SF'], ['', 'note']]]), [{ name: 'Wall Type 1D-6', quantity: 316, unit: 'LF' }, { name: 'Demo ACT ceiling', quantity: 900, unit: 'SF' }]);
  assert.deepEqual(guess({ name: 'Wall Type 1D-6', unit: 'LF' }), { trade: 'framing', input: 'walls' });
  assert.deepEqual(guess({ name: 'ACT 2x2', unit: 'SF' }), { trade: 'act', input: 'sf' });   // new work, not demolition
  assert.deepEqual(guess({ name: 'Demo ACT ceiling', unit: 'SF' }), { trade: 'demolition', input: 'actSf' });
  assert.equal(guess({ name: 'ACT 2x2', unit: 'LF' }), null);   // the unit does not fit
});

test('the sheet is read as written: a % is a percent (1% is 0.01), small numbers in Excel\'s E form, a grid row of N/A, tabs by their own files, empty shared strings', async () => {
  const { num } = await import('../server/calc/sheet.js'), JSZip = (await import('jszip')).default;
  assert.deepEqual([num('5.0000000000000003E-2'), num('$1,234/Day'), num('1E-3')], [0.05, 1234, 0.001]);
  const s = SHEETS(); s['OVERALL RULES'][1] = ['1% Overhead & Insurance applies to every trade EXCEPT Demolition (priced at cost).'];
  s['Metal Framing'].splice(9, 0, ['25', 'N/A', 'N/A', 'N/A', 'N/A', 'N/A', 'N/A', 'N/A']);   // first row of the Metal Track grid
  const wb = await wbOf(s);
  assert.equal(readRates(wb, COMMON_RATES).v.overhead, 0.01);
  assert.equal(readRates(wb, TRADES.find((t) => t.key === 'framing').rates).v.track['20']['3-5/8"'], 0.7);
  // a chart sheet listed first, and an empty <si/>: each tab still gets its own rows
  const z = await JSZip.loadAsync(await book({ A: [['Labor Rate']], B: [['x']] }));   // the links point tab A at the second file and tab B at the first
  z.file('xl/workbook.xml', '<workbook><sheets><sheet name="Chart1" sheetId="9" r:id="rC"/><sheet name="A" sheetId="1" r:id="r1"/><sheet name="B" sheetId="2" r:id="r2"/></sheets></workbook>');
  z.file('xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rC" Target="chartsheets/sheet1.xml"/><Relationship Id="r1" Target="worksheets/sheet2.xml"/><Relationship Id="r2" Target="worksheets/sheet1.xml"/></Relationships>');
  z.file('xl/chartsheets/sheet1.xml', '<chartsheet/>');
  z.file('xl/sharedStrings.xml', '<sst><si/><si><t>shared</t></si></sst>');
  z.file('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>1</v></c><c r="B1" t="s"><v>0</v></c></row></sheetData></worksheet>');
  assert.deepEqual((await xlsxGrid(await z.generateAsync({ type: 'nodebuffer' }))).map((x) => [x.name, x.rows]), [['A', [['x']]], ['B', [['shared', '']]]]);
});

test('review fixes: hat channel takes no track, cement board is not taped, a soffit is not a tall wall, carpet has its own day rate, and a factor not on the sheet leaves its line unpriced', async () => {
  const s = SHEETS(); s.Demolition[17] = ['Carpet + base removal', '2,500 SF/day', '$800/day'];
  let wb = await wbOf(s);
  const f = priceJob(wb, { on: ['framing'], trades: { framing: { bridging: false, walls: [{ tag: 'F', lf: 50, height: 9, top: 'Ceiling', size: '7/8" Hat Ch.', sides: '1' }, { tag: 'C', lf: 30, height: 10, top: 'Ceiling', sides: '1', board: 'Cement board 1/2"' }], soffits: [{ lf: 20, rise: 2, run: 11 }] } } }).trades[0];
  assert.ok(!f.lines.some((l) => /Wall F: .*track/.test(l.description)), 'no track on hat channel');
  assert.match(lineOf(f, /Joint tape/).description, /^Joint tape: 15 sheets/);   // 450 SF + 260 SF of 5/8" = 710 SF ÷ 48 on 4x12; the 10 cement sheets are not taped
  assert.ok(!lineOf(f, /^Lift/), 'a soffit of rise 2 + run 11 is not a wall over 12 ft'); assert.equal(f.complete, true);
  assert.deepEqual(lineOf(priceJob(wb, { on: ['demolition'], trades: { demolition: { deck: 10, carpetSf: 2600 } } }).trades[0], /Carpet/).amount, 1600);
  // coverage, FRP formula and seismic divisor not on the sheet: those lines are unpriced, nothing is made up
  const t = SHEETS(); t.Paint[4] = ['$40/gal', 'see spec']; t.Carpentry[14] = ['material', '$70/Panel (incl. trim + adhesive)', 'Panels: see the takeoff']; t.ACT[5] = ['Seismic', 'per the engineer × $40'];
  wb = await wbOf(t);
  const r = priceJob(wb, { on: ['painting', 'carpentry', 'act'], trades: { painting: { wallSf: 1000 }, carpentry: { frpSf: 100 }, act: { sf: 100, gridRate: 2, tileName: 'x', seismic: true } } });
  for (const [k, re] of [[0, /^Paint/], [1, /^FRP panels/], [2, /^Seismic/]]) { assert.equal(lineOf(r.trades[k], re).amount, null, String(re)); assert.equal(r.trades[k].complete, false); }
  assert.match(r.trades[0].flags.join(' '), /coverage per gallon was not found/);
  // the amount is the quantity shown times the rate
  const { line } = await import('../server/calc/common.js'); assert.deepEqual([line('Extras', 'x', 3.999, 'EA', 100, '').quantity, line('Extras', 'x', 3.999, 'EA', 100, '').amount], [4, 400]);
});

test('review fixes: CSV and tab exports, cost columns, odd units, trade keys, blank trades and too many rows', async () => {
  const { csvRows } = await import('../server/calc/index.js');
  assert.deepEqual(takeoffRows([csvRows('Name\tQuantity\tUnit\nWall Type A\t1,200\tLF\nDoors, hollow metal\t6\tEA')]), [{ name: 'Wall Type A', quantity: 1200, unit: 'LF' }, { name: 'Doors, hollow metal', quantity: 6, unit: 'EA' }]);
  assert.deepEqual(takeoffRows([csvRows('Name,Quantity,Unit\n3-5/8" Stud Wall,120,LF\nACT Ceiling,300,SF\n"Wall, 5/8"" GWB",200,SF')]).map((r) => [r.name, r.quantity]), [['3-5/8" Stud Wall', 120], ['ACT Ceiling', 300], ['Wall, 5/8" GWB', 200]]);
  assert.deepEqual(takeoffRows([csvRows('Name,Length,Area,Count,Total Cost\nWall A,120,0,0,"$1,500"\nACT,0,900,0,"$2,700"')]), [{ name: 'Wall A', quantity: 120, unit: 'LF' }, { name: 'ACT', quantity: 900, unit: 'SF' }]);
  assert.equal(guess({ name: 'Wall A', unit: 'toString' }), null);
  const wb = await wbOf();
  assert.deepEqual(priceJob(wb, { on: ['constructor', '__proto__', 'act', 'act'], trades: { act: { sf: 100, gridRate: 2, tileName: 'x' } } }).trades.map((t) => t.key), ['act']);
  assert.equal(priceJob(wb, { on: ['framing'], trades: { framing: null } }).trades[0].total, 0);
  const many = priceJob(wb, { on: ['framing'], trades: { framing: { walls: Array.from({ length: 301 }, () => ({ lf: 10, height: 10, top: 'Ceiling' })) } } }).trades[0];
  assert.equal(many.complete, false); assert.match(many.flags.join(' '), /only the first 300 rows are priced; the other 1 are not/);
});

test('review fixes: PlanSwift "Qty 1" columns are quantities and a bare Total (the cost) never is; a quantity the sheet cannot give shows as unknown, not 0', async () => {
  assert.deepEqual(takeoffRows([[['Name', 'Qty 1', 'Units', 'Total'], ['Wall A', '120', 'LF', '$1,500']]]), [{ name: 'Wall A', quantity: 120, unit: 'LF' }]);
  assert.deepEqual(takeoffRows([[['Name', 'Height', 'Quantity1', 'Units'], ['Wall A', '10', '120', 'LF']]]), [{ name: 'Wall A', quantity: 120, unit: 'LF' }]);
  assert.deepEqual(takeoffRows([[['Name', 'Quantity (LF)', 'Price'], ['Wall A', '80', '$9']]]).map((r) => r.quantity), [80]);
  const { line } = await import('../server/calc/common.js'); assert.deepEqual([line('Material', 'x', null, 'box', 120, '').quantity, line('Material', 'x', null, 'box', 120, '').amount], [null, null]);
  const s = SHEETS(); s.Paint[4] = ['$40/gal', 'see spec'];
  const r = priceJob(await wbOf(s), { on: ['painting'], trades: { painting: { wallSf: 1000 } } });
  assert.equal(lineOf(r.trades[0], /^Paint/).quantity, null); assert.match(chatText(r), /SF per gallon[^\n]*: \? gal ×/);
});

// The rows of the older sheet wording (before v3.1), with made-up numbers: the readers still read them.
const OLD_OVERALL = [['RULES THAT APPLY TO ENTIRE PROJECT'], ['7% Overhead & Insurance applies to every trade EXCEPT Demolition (priced at cost).'],
  ['Mall/night differential (+25%) and travel (hotel ~$100/day × 3 rooms if >60 mi from Davenport, FL 33897) — evaluated PER TRADE.']];

test('OVERALL RULES (v3.1): night differential per trade on labor only, the plan note, phasing, Overhead & Insurance not on the hotel, hotel per night, and the older wording still reads', async () => {
  const { NIGHT, finish, line } = await import('../server/calc/common.js'), { definitions } = await import('../server/calc/index.js');
  const old = SHEETS(); old['OVERALL RULES'] = OLD_OVERALL;
  assert.deepEqual(readRates(await wbOf(old), COMMON_RATES).v, { overhead: 0.07, oiExcept: ['Demolition'], mall: 0.25, hotel: 100, rooms: 3, hotelMinDays: null, farMiles: 60, farFrom: { text: 'Davenport, FL 33897' }, liftBy: null });
  const wb = await wbOf(), plumbing = { fixtures: [{ tag: 'WC-1', count: 1, price: 400 }], piping: [{ kind: 'DWV (sanitary/vent)', size: '2"', lf: 20 }], hotelDays: 2 };
  const job = { mall: true, far: true, phased: true, nightNote: 'Work 10pm to 6am only (note 4, A-001)' };
  const r = priceJob(wb, { job, on: ['plumbing'], trades: { plumbing } }), p = r.trades[0];
  // the night differential on the labor lines only (rough-in 400 + set 250), not on the fixture, piping or permit
  assert.deepEqual([lineOf(p, /^Night/).quantity, lineOf(p, /^Night/).rate, lineOf(p, /^Night/).amount], [650, 25, 162.5]); assert.equal(p.night, true);
  // Overhead & Insurance on everything but the hotel; the hotel last, per night × rooms
  const oi = lineOf(p, /^Overhead/), hotel = p.lines.at(-1);
  assert.deepEqual([oi.quantity, oi.rate], [2430.5, 7]); assert.match(hotel.description, /^Hotel: 2 nights × 3 rooms/); assert.deepEqual([hotel.quantity, hotel.unit, hotel.amount], [6, 'room-night', 600]);
  assert.equal(p.total, Math.ceil(2430.5 + oi.amount + 600));
  assert.match(p.flags.join(' '), /Phased project: the phasing differential is not priced/); assert.match(p.flags.join(' '), /at least 3 crew-days/); assert.doesNotMatch(p.flags.join(' '), /quote the plan note/);
  const text = chatText(r); assert.match(text, /Night \/ 3rd-shift work for PLUMBING; the plan note: "Work 10pm/); assert.match(text, /more than 50 driving miles/); assert.match(text, /phased/);
  // a trade can say standard hours on a night job: no differential, and the proposal note on the labor rate goes in the chat; no plan note is flagged
  const std = priceJob(wb, { job: { mall: true }, on: ['plumbing', 'concrete'], trades: { plumbing: { ...plumbing, night: NIGHT.no }, concrete: { remobs: 1 } } });
  assert.ok(!lineOf(std.trades[0], /^Night/)); assert.equal(std.trades[0].night, false);
  assert.match(chatText(std), /PLUMBING is priced at standard hours: note on the proposal that the labor rate may increase if the Landlord requires after-hours work/);
  assert.ok(!lineOf(std.trades[1], /^Night/), 'remobilization is an add-on: no night differential'); assert.deepEqual(std.trades[1].flags, []);
  assert.match(priceJob(wb, { job: { mall: true }, on: ['plumbing'], trades: { plumbing } }).trades[0].flags.join(' '), /quote the plan note/);
  // the hotel rate is reported missing only when hotel nights are entered
  const s = SHEETS(); s['OVERALL RULES'][3] = ['Night/after-hours +25%: only when plan notes restrict the trade\'s work to night/3rd shift.'];
  const noHotel = await wbOf(s);
  assert.deepEqual(priceJob(noHotel, { job: { far: true }, on: ['plumbing'], trades: { plumbing: { ...plumbing, hotelDays: null } } }).trades[0].missing, []);
  assert.deepEqual(priceJob(noHotel, { job: { far: true }, on: ['plumbing'], trades: { plumbing } }).trades[0].missing, ['Hotel per room per night (OVERALL RULES)', 'Hotel rooms (OVERALL RULES)']);
  // a trade that knows its crew-days: fewer than the minimum, no hotel; enough, its own nights when none are entered. An all-in line by its labor share.
  const rates = readRates(wb, COMMON_RATES).v, flags = [], fin = (o) => finish([line('Labor', 'Crew', 2, 'day', 500, '')], { r: rates, job: { far: true }, where: 'x', flag: (m) => flags.push(m), ...o });
  assert.ok(!fin({ input: { hotelDays: 2 }, crewDays: 2 }).lines.some((l) => /^Hotel/.test(l.description))); assert.match(flags.join(' '), /No hotel: this trade has 2 crew-days, fewer than the 3/);
  assert.equal(fin({ crewDays: 4, hotelNights: 4 }).lines.at(-1).quantity, 12);
  const share = finish([{ ...line('Labor', 'All-in work', 10, 'LF', 100, ''), allIn: true, laborShare: 0.4 }], { r: rates, night: true, where: 'x' });
  assert.deepEqual([lineOf({ lines: share.lines }, /^Night/).quantity, share.complete], [400, true]);
  // the form: night work in every trade, the far label with the sheet's distance
  assert.ok(definitions().trades.every((t) => t.inputs.some((i) => i.key === 'night' && i.default === NIGHT.job)));
  assert.equal(definitions(wb).job.find((i) => i.key === 'far').label, 'More than 50 driving miles from Davenport, FL 33897');
});

test('OVERALL RULES (v3.1): which trades carry Overhead & Insurance comes from the sheet, and one shared lift when several trades work high', async () => {
  const wb = await wbOf(), old = SHEETS(); old['OVERALL RULES'] = OLD_OVERALL;
  // the older wording names only Demolition, so Concrete Cutting gets Overhead & Insurance there, with a flag that the sheet was followed
  const c = priceJob(await wbOf(old), { on: ['concrete'], trades: { concrete: { trenchLf: 20 } } }).trades[0];
  assert.deepEqual([c.overhead, c.total], [true, 2140]); assert.match(c.flags.join(' '), /OVERALL RULES adds Overhead & Insurance for this trade/);
  const job = { on: ['act', 'painting'], trades: { act: { sf: 100, gridRate: 2, tileName: 'x', lift: true }, painting: { wallSf: 100, high: true } } };
  const lifts = (res) => res.trades.flatMap((t) => t.lines.filter((l) => /\blift\b/i.test(l.description)).map(() => t.key));
  const shared = priceJob(wb, job);
  assert.deepEqual(lifts(shared), ['act']); assert.match(shared.trades[1].flags.join(' '), /one shared lift is carried by ACT/); assert.match(shared.trades[0].flags.join(' '), /OVERALL RULES says FRAMING carries it/);
  assert.deepEqual(lifts(priceJob(await wbOf(old), job)), ['act', 'painting']);   // no shared-lift rule on the sheet: each trade keeps its lift
});

test('OVERALL RULES review fixes: a trade the sheet leaves out of Overhead & Insurance, the minimum charge after the shared lift, the hotel price in its own cell, and the screen\'s at-cost mark', async () => {
  const { finish, line } = await import('../server/calc/common.js'), { definitions } = await import('../server/calc/index.js');
  // the except list names a trade whose file carries Overhead & Insurance: the sheet is followed, with a flag
  const s = SHEETS(); s['OVERALL RULES'][1] = ['7% Overhead & Insurance applies to every trade EXCEPT Demolition, Concrete Cutting and Plumbing (priced at cost).'];
  const wb = await wbOf(s), p = priceJob(wb, { on: ['plumbing'], trades: { plumbing: { fixtures: [{ tag: 'WC-1', count: 1, price: 400 }] } } }).trades[0];
  assert.equal(p.overhead, false); assert.ok(!lineOf(p, /^Overhead/)); assert.match(p.flags.join(' '), /OVERALL RULES leaves out Overhead & Insurance for this trade/);
  assert.deepEqual(definitions(wb).trades.filter((t) => !t.overhead).map((t) => t.key), ['demolition', 'concrete', 'plumbing']);
  // the minimum charge is worked out on the lines as they are when finish() gets them (after the shared lift is taken out)
  const rates = readRates(await wbOf(), COMMON_RATES).v, flags = [], fin = (lines, o = {}) => finish(lines, { r: rates, overhead: false, where: 'x', flag: (m) => flags.push(m), minimum: { amount: 900, label: 'Minimum charge: 1 crew-day', crewDays: 1 }, ...o });
  const m = fin([line('Labor', 'Walls', 100, 'SF', 3, '')]);
  assert.deepEqual([m.lines.at(-1).description, m.lines.at(-1).group, m.lines.at(-1).amount, m.total, m.minimum], ['Minimum charge: 1 crew-day (the lines above come to $300)', 'Labor', 600, 900, true]);
  assert.equal(fin([line('Labor', 'Walls', 400, 'SF', 3, '')]).lines.length, 1);
  assert.equal(fin([line('Labor', 'Walls', 100, 'SF', null, '')]).lines.length, 1); assert.match(flags.join(' '), /Minimum charge: 1 crew-day: not checked, because some lines are not priced/);
  // night on the minimum line too; and its crew-days count for the hotel (3 is the sheet's minimum here)
  assert.equal(lineOf(fin([line('Labor', 'Walls', 100, 'SF', 3, '')], { night: true }), /^Night/).quantity, 900);
  const h = fin([line('Labor', 'Walls', 100, 'SF', 3, '')], { job: { far: true }, crewDays: 0.5, hotelNights: 1, minimum: { amount: 900, label: 'Minimum', crewDays: 3 } });
  assert.deepEqual([h.nights, h.lines.at(-1).quantity], [3, 9]);
  // the hotel price in a cell of its own, and the place the miles are counted from as the sheet says it
  const t = SHEETS(); t['OVERALL RULES'][3] = ['Night/after-hours +25%: only when plan notes restrict the trade\'s work to night/3rd shift.'];
  t['OVERALL RULES'].push(['Travel: hotel when >45 DRIVING miles from Test Town, FL 00000 AND ≥4 crew-days —', '$90/night × 2 rooms, counted in nights']);
  const v = readRates(await wbOf(t), COMMON_RATES).v;
  assert.deepEqual([v.hotel, v.rooms, v.hotelMinDays, v.farMiles, v.farFrom], [90, 2, 4, 45, { text: 'Test Town, FL 00000' }]);
  assert.equal(definitions(await wbOf(t)).job.find((i) => i.key === 'far').label, 'More than 45 driving miles from Test Town, FL 00000');
});

test('Concrete Cutting (v3.1): at cost, all-in trenching by LF or by area, the v3.0 rates, GPR only when on the plans, the truck and the exclusion; night not priced on all-in rates', async () => {
  const { NIGHT } = await import('../server/calc/common.js'), wb = await wbOf();
  const x = { trenchLf: 30, trenchSf: 40, noImpactLf: 10, cores: 2, slabSf: 12, recessLf: 20, remobs: 1, gprScans: 2 };
  const c = priceJob(wb, { on: ['concrete'], trades: { concrete: x } }).trades[0];
  assert.deepEqual(c.lines.map((l) => [l.quantity, l.rate, l.amount, l.group, !!l.allIn]), [[30, 100, 3000, 'Labor', true], [20, 100, 2000, 'Labor', true], [10, 105, 1050, 'Labor', true], [2, 210, 420, 'Labor', true], [6, 90, 540, 'Labor', true], [20, 80, 1600, 'Labor', true], [1, 350, 350, 'Extras', false]]);
  assert.match(c.lines[1].description, /40 SF ÷ 2 = 20 LF/); assert.deepEqual([c.total, c.overhead, c.complete, c.missing], [8960, false, true, []]);
  const f = c.flags.join(' ');
  assert.match(f, /Exclusion for the proposal: Excavation & backfill NOT included — by the trade \(electrical\/plumbing\)/); assert.match(f, /CC-06 still open/); assert.match(f, /CC-10 still open/);
  assert.match(f, /Alternate, not included: GPR \/ slab X-ray, 2 scans × \$640 = \$1,280/); assert.doesNotMatch(f, /truck/);
  assert.equal(lineOf(priceJob(wb, { on: ['concrete'], trades: { concrete: { ...x, gprOnPlans: true } } }).trades[0], /^GPR/).amount, 1280);
  // 100 LF × 2 ft × 6" ÷ 27 = 3.7 CY, more than the 3 yards on the material list
  assert.match(priceJob(wb, { on: ['concrete'], trades: { concrete: { trenchLf: 100 } } }).trades[0].flags.join(' '), /About 3\.7 CY of pourback.*a truck is needed/);
  // night work: the labor share of the all-in rates is not on the sheet, so that differential is unpriced and the question named
  const n = priceJob(wb, { on: ['concrete'], trades: { concrete: { ...x, night: NIGHT.yes } } }).trades[0];
  assert.deepEqual([lineOf(n, /^Night/).quantity, lineOf(n, /^Night/).amount, n.complete, n.missing], [8610, null, false, []]); assert.match(n.flags.join(' '), /CC-09 still open/);
  // the older tab (trenching only): its rate still reads; a v3.0 rate is reported missing only when its box is used
  const old = SHEETS(); old['Concrete Cutting'] = [['Trenching Cost'], ['$100/ ln ft', 'ALL-INCLUSIVE: trench cutting, rebar, dowels, epoxy, prep and pourback']];
  const o = priceJob(await wbOf(old), { on: ['concrete'], trades: { concrete: { trenchLf: 10, cores: 1 } } }).trades[0];
  assert.deepEqual([lineOf(o, /^Trenching/).amount, lineOf(o, /^Core/).amount, o.missing], [1000, null, ['Core drilling per core']]); assert.doesNotMatch(o.flags.join(' '), /Exclusion/);
  assert.deepEqual([guess({ name: 'Core drill 4"', unit: 'EA' }), guess({ name: 'Trench', unit: 'SF' }), guess({ name: 'Trench - no impact tools', unit: 'LF' })],
    [{ trade: 'concrete', input: 'cores' }, { trade: 'concrete', input: 'trenchSf' }, { trade: 'concrete', input: 'noImpactLf' }]);
  // the words for the impact-tool trench and GPR are narrow: impact-rated glazing or an X-ray room is not concrete work
  assert.notEqual(guess({ name: 'Impact-rated storefront', unit: 'LF' })?.input, 'noImpactLf'); assert.notEqual(guess({ name: 'X-ray room', unit: 'EA' })?.input, 'gprScans'); assert.equal(guess({ name: 'GPR slab scan', unit: 'EA' })?.input, 'gprScans');
});

test('Plumbing (v3.1): the fixture set on every fixture, TMV per sink, piping at the sheet rate by size (live only for a size not on it), P-traps, return trips, and the open questions flagged', async () => {
  const wb = await wbOf();
  const p = priceJob(wb, { on: ['plumbing'], trades: { plumbing: { fixtures: [{ tag: 'LAV-1', count: 2, price: 300, lav: true }, { tag: 'EWH-1', count: 1, price: 500 }, { tag: 'Recirc pump', count: 1, price: 200 }],
    piping: [{ tag: '4" PVC sanitary', lf: 100 }, { kind: 'CPVC (water)', size: '1/2"', lf: 50 }, { kind: 'CPVC (water)', size: '3/4"', lf: 10, price: 0.8 }, { kind: 'DWV (sanitary/vent)', size: '3"', lf: 5 }], pTraps: 3, returnTrips: 1 } } }).trades[0];
  const got = (re) => { const l = lineOf(p, re); return [l.group, l.quantity, l.rate, l.amount]; };
  assert.deepEqual(got(/^Set fixtures/), ['Labor', 4, 250, 1000]); assert.deepEqual(got(/^TMV/), ['Material', 2, 90, 180]);
  assert.deepEqual(got(/^4" DWV piping \(4" PVC sanitary\)$/), ['Material', 100, 1.7, 170]); assert.deepEqual(got(/^1\/2" CPVC/), ['Material', 50, 0.6, 30]);
  assert.deepEqual(got(/^3\/4" CPVC piping, live price/), ['Material', 10, 0.8, 8]); assert.deepEqual(got(/^3" DWV/), ['Material', 5, null, null]);
  assert.deepEqual(got(/^P-traps/), ['Material', 3, 4, 12]); assert.deepEqual(got(/^Return trip/), ['Extras', 1, 275, 275]); assert.deepEqual(got(/^Permit/), ['Extras', 1, 1200, 1200]);
  assert.equal(p.complete, false); assert.deepEqual(p.missing, []);
  const f = p.flags.join(' ');
  for (const re of [/Fixture set applied to the water heater \(EWH-1\)/, /PL-06 still open.*Recirc pump/, /3" DWV piping: no rate on the sheet for this size/, /PL-05 still open/]) assert.match(f, re);
  assert.match(priceJob(wb, { on: ['plumbing'], trades: { plumbing: { fixtures: [{ tag: 'WC-1', count: 1, price: 400 }] } } }).trades[0].flags.join(' '), /No piping entered/);
  // the older tab: the set rate still reads; the piping and TMV rates are reported missing only when used, and a live price prices the piping
  const old = SHEETS(); old.Plumbing = [['Pricing'], ['Lav / sink install', '$250 each'], ['Permit', '$1,200']];
  const o = priceJob(await wbOf(old), { on: ['plumbing'], trades: { plumbing: { fixtures: [{ tag: 'WC-1', count: 1, price: 400 }], piping: [{ kind: 'DWV (sanitary/vent)', size: '4"', lf: 10, price: 2 }] } } }).trades[0];
  assert.deepEqual([lineOf(o, /^Set fixtures/).amount, lineOf(o, /DWV piping, live price/).amount, o.missing], [250, 20, ['DWV (sanitary/vent) piping per LF by size']]);
  assert.deepEqual(guess({ name: '4" PVC sanitary', unit: 'LF' }), { trade: 'plumbing', input: 'piping' }); assert.deepEqual(guess({ name: 'P-trap', unit: 'EA' }), { trade: 'plumbing', input: 'pTraps' });
});

test('Plumbing review fixes: mixed sizes such as 1 1/2", copper and PEX not priced at the CPVC rate, a material taken from the name flagged, and piping saved in the old boxes kept as piping rows', async () => {
  const { sizeKey, sizesInRow } = await import('../server/calc/sheet.js'), plumbing = TRADES.find((t) => t.key === 'plumbing'), { definitions } = await import('../server/calc/index.js');
  assert.deepEqual(['1 1/2"', '1-1/2 in', '1 - 1/2', '3/4', '11/2"'].map(sizeKey), ['1-1/2"', '1-1/2"', '1-1/2"', '3/4"', '11/2"']);
  const s = SHEETS(), w = s.Plumbing.findIndex((r) => r[0] === 'Water piping'); s.Plumbing[w] = ['Water piping', '1" CPVC $1.30/LF · 1 1/2" CPVC $1.90/LF · 1/2" CPVC $0.60/LF'];
  const wb = await wbOf(s);
  assert.deepEqual(sizesInRow('Plumbing', /^water piping$/i, 'CPVC')(wb), { '1"': 1.3, '1-1/2"': 1.9, '1/2"': 0.6 });
  const run = (piping, sheet = wb) => priceJob(sheet, { on: ['plumbing'], trades: { plumbing: { piping } } }).trades[0];
  // 1 1/2" is read as 1-1/2", never as 1/2"; on the main test sheet it has no rate, so it is unpriced and flagged
  assert.deepEqual(run([{ tag: '1 1/2" CPVC water', lf: 40 }]).lines[0].amount, 76);
  const no = run([{ tag: '1 1/2" CPVC water', lf: 40 }], await wbOf());
  assert.deepEqual([no.lines[0].description, no.lines[0].amount], ['1-1/2" CPVC piping (1 1/2" CPVC water), live price', null]); assert.match(no.flags.join(' '), /1-1\/2" CPVC piping: no rate on the sheet/);
  // copper and PEX are not on the sheet: no material, so not priced and flagged
  const cu = run([{ tag: 'PEX water 1"', lf: 30 }, { tag: '3/4" copper', lf: 10 }]);
  assert.deepEqual(cu.lines.filter((l) => /piping/i.test(l.description)).map((l) => l.amount), [null, null]); assert.match(cu.flags.join(' '), /copper and PEX are not on the sheet/);
  // a material from words that only say what the pipe is for is priced at the sheet rate and flagged to confirm; one named on the row is not
  const g = run([{ tag: '1" water line', lf: 10 }, { tag: '1" CPVC', lf: 10 }]);
  assert.deepEqual(g.lines.slice(0, 2).map((l) => l.amount), [13, 13]); assert.equal((g.flags.join(' ').match(/material was taken from the name/g) || []).length, 1);
  // piping saved in the old Sanitary and Water boxes: priced as before at its live price, as piping rows flagged for the material and size
  const old = { fixtures: [{ tag: 'WC-1', count: 1, price: 400 }], sanitaryLf: 40, sanitaryRate: 2.5, waterLf: 30 };
  const o = priceJob(wb, { on: ['plumbing'], trades: { plumbing: old } }).trades[0];
  assert.deepEqual(o.lines.filter((l) => /^Piping/.test(l.description)).map((l) => [l.quantity, l.rate, l.amount]), [[40, 2.5, 100], [30, null, null]]);
  assert.doesNotMatch(o.flags.join(' '), /No piping entered/); assert.match(o.flags.join(' '), /Piping Sanitary piping \(entered before piping by size\): choose the material/);
  const up = plumbing.upgrade(old);
  assert.deepEqual([up.piping.map((p) => [p.kind, p.lf, p.price]), up.sanitaryLf, up.waterLf], [[['DWV (sanitary/vent)', 40, 2.5], ['', 30, null]], null, null]);
  assert.ok(!definitions().trades.find((t) => t.key === 'plumbing').inputs.some((i) => /^(sanitary|water)(Lf|Rate)$/.test(i.key)), 'the old boxes are not shown');
});
