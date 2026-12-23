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
  assert.deepEqual(readRates(wb, COMMON_RATES).v, { overhead: 0.07, mall: 0.25, hotel: 100, rooms: 3 });
  // no permit on this sheet: the line is there, unpriced; the trade is not complete and says what is missing
  const s = SHEETS(); s.Plumbing = s.Plumbing.filter((r) => r[0] !== 'Permit');
  const p = priceJob(await wbOf(s), { on: ['plumbing'], trades: { plumbing: { fixtures: [{ tag: 'WC-1', count: 2, price: 400 }] } } }).trades[0];
  assert.equal(lineOf(p, /^Permit$/).amount, null); assert.equal(p.complete, false); assert.deepEqual(p.missing, ['Plumbing permit']); assert.deepEqual(p.unpriced, ['Permit']);
  assert.equal(priceJob(null, { on: ['concrete'], trades: { concrete: { trenchLf: 10 } } }).trades[0].complete, false);   // no sheet at all: nothing is guessed
});

test('Demolition: at cost, crew days rounded up per task, per-SF and per-count lines, the scraper over 500 SF of tile, the lift by working week; mall and hotel', async () => {
  const wb = await wbOf(), x = { deck: 18, actSf: 2400, gwbSf: 500, tileSf: 600, scraperDays: 2, fixtures: 4, signs: 3, wallLf: 100, wallHeight: 10 };
  const d = priceJob(wb, { on: ['demolition'], trades: { demolition: x } }).trades[0];
  assert.deepEqual(d.lines.map((l) => [l.quantity, l.unit, l.rate, l.amount]), [[3, 'day', 1000, 3000], [2, 'day', 1000, 2000], [1000, 'SF', 1.5, 1500], [600, 'SF', 2, 1200], [4, 'EA', 100, 400], [3, 'EA', 10, 30], [2, 'day', 150, 300], [1, 'week', 400, 400]]);
  assert.equal(d.total, 8830); assert.equal(d.overhead, false); assert.ok(!lineOf(d, /overhead/i), 'no Overhead & Insurance on demolition'); assert.deepEqual(d.flags, []);
  assert.match(lineOf(d, /^ACT/).description, /2,400 SF ÷ 1,000 SF\/day, rounded up/);
  const far = priceJob(wb, { job: { mall: true, far: true }, on: ['demolition'], trades: { demolition: { ...x, hotelDays: 2 } } }).trades[0];
  assert.equal(lineOf(far, /mall/i).amount, 2207.5); assert.deepEqual([lineOf(far, /hotel/i).quantity, lineOf(far, /hotel/i).amount], [6, 600]); assert.equal(far.total, 11638);
  // no deck height: 20 ft is assumed and flagged; no scraper days: 1 day and flagged
  const bare = priceJob(wb, { on: ['demolition'], trades: { demolition: { tileSf: 800 } } }).trades[0];
  assert.deepEqual(bare.flags.length, 2); assert.equal(lineOf(bare, /scraper/i).quantity, 1); assert.ok(lineOf(bare, /lift/i), 'deck over 14 ft');
});

test('Framing & Drywall: studs by count and the length bought, track in 10 ft pieces with slip track to deck, board, finishing, lift, extra material and procurement, then Overhead & Insurance', async () => {
  const wb = await wbOf();
  const t = priceJob(wb, { on: ['framing'], trades: { framing: { bridging: false, walls: [{ tag: 'A', lf: 100, height: 17, top: 'Deck', openings: 1, corners: 2, sides: '2', board: '5/8"', finish: 'Level 4' }] } } }).trades[0];
  const got = (re) => { const l = lineOf(t, re); return [l.quantity, l.rate, l.amount]; };
  assert.deepEqual(got(/studs/), [1440, 1.5, 2160]); assert.match(lineOf(t, /studs/).description, /80 × 18'/);   // 75 + 1 + 2 per opening + 2 corners; 17 ft to deck buys 18 ft studs
  assert.deepEqual(got(/bottom track/), [100, 0.7, 70]); assert.deepEqual(got(/slip track/), [100, 1, 100]);
  assert.deepEqual(got(/^Wall A: framing/), [100, 50, 5000]);   // to deck: the higher labor rate
  assert.deepEqual(got(/board 4x12/), [71, 24, 1704]); assert.deepEqual(got(/^Hang/), [3400, 0.7, 2380]); assert.deepEqual(got(/^Finish Level 4/), [3400, 0.75, 2550]);
  assert.deepEqual(got(/Joint compound/), [14, 12, 168]); assert.deepEqual(got(/Joint tape/), [10, 4, 40]); assert.deepEqual(got(/Corner beads/), [1, 200, 200]); assert.deepEqual(got(/Drywall screws/), [1, 120, 120]); assert.deepEqual(got(/Framing screws/), [1, 120, 120]);
  assert.deepEqual(got(/^Lift/), [1, 1000, 1000]);   // walls over 12 ft, framing under $20,000
  assert.deepEqual(got(/Extra framing/), [2450, 10, 245]); assert.deepEqual(got(/procurement, framing/), [2695, 10, 269.5]); assert.deepEqual(got(/Extra drywall/), [2232, 10, 223.2]); assert.deepEqual(got(/procurement, drywall/), [2455.2, 10, 245.52]);
  assert.deepEqual(got(/Overhead/), [16595.22, 7, 1161.67]); assert.equal(t.total, 17757); assert.equal(t.complete, true);
  // a wall to the ceiling buys the next stud size above it, has top and bottom track and the lower labor rate; a missing height is flagged, not priced
  const c = priceJob(wb, { on: ['framing'], trades: { framing: { walls: [{ lf: 40, height: 10, top: 'Ceiling', sides: '0' }, { tag: 'B', lf: 20 }] } } }).trades[0];
  assert.match(lineOf(c, /studs/).description, /× 12'/); assert.deepEqual([lineOf(c, /top and bottom track/).quantity, lineOf(c, /framing 40 LF/).rate], [80, 40]);
  assert.ok(lineOf(c, /bridging allowance/), 'bridging is in unless it is unticked'); assert.deepEqual(c.flags, ['Wall B: height not entered, so it is not priced.']); assert.ok(!lineOf(c, /^Lift/));
  // the prices the calculator gives pass the platform's own math check
  assert.deepEqual(arithmetic([{ title: t.title, total: t.total, method: { lines: t.lines } }]), []);
});

test('the other trades follow their tabs: paint gallons with coats and waste, FRP panels, ACT live grid, plumbing live fixtures and rough-in, trenching', async () => {
  const wb = await wbOf();
  const r = priceJob(wb, { on: ['painting', 'carpentry', 'act', 'plumbing', 'concrete'], trades: {
    painting: { wallSf: 1000, doors: 2, brand: 'Benjamin Moore' }, carpentry: { frpSf: 100, restrooms: 1, pipp: true }, act: { sf: 1000, gridRate: 2, tileName: 'Cortega' },
    plumbing: { fixtures: [{ tag: 'LAV-1', count: 2, price: 300, lav: true }] }, concrete: { trenchLf: 20 } } });
  const [paint, carp, act, plumb, conc] = r.trades;
  assert.deepEqual([lineOf(paint, /^Paint \(/).quantity, lineOf(paint, /^Paint \(/).rate], [18, 60]);   // 1,000 SF × 4 coats ÷ 250 + 10%, rounded up
  assert.deepEqual([lineOf(paint, /Return trip/).quantity, lineOf(paint, /Return trip/).amount], [2480, 124]); assert.ok(lineOf(paint, /Tape, paper/));
  assert.equal(lineOf(carp, /FRP panels/).quantity, 6); assert.deepEqual([lineOf(carp, /PIPP/).quantity, lineOf(carp, /PIPP/).rate], [1.5, 1800]);
  assert.deepEqual(act.lines.slice(0, 4).map((l) => l.amount), [2000, 3000, 3000, 250]); assert.deepEqual(act.flags, []);
  assert.deepEqual(plumb.lines.map((l) => l.amount).slice(0, 4), [600, 600, 500, 1200]); assert.equal(conc.total, Math.ceil(2000 * 1.07));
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
