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

test('Demolition: at cost, crew days rounded up per task, floors priced by material, the scraper over 500 SF of tile, the lift by working week; night work and hotel', async () => {
  const wb = await wbOf(), x = { deck: 18, actSf: 2400, gwbSf: 500, tileSf: 600, scraperDays: 2, fixtures: 4, signs: 3, wallLf: 100, wallHeight: 10 };
  const d = priceJob(wb, { on: ['demolition'], trades: { demolition: x } }).trades[0];
  assert.deepEqual(d.lines.map((l) => [l.quantity, l.unit, l.rate, l.amount]), [[3, 'day', 1000, 3000], [2, 'day', 1000, 2000], [1000, 'SF', 1.5, 1500], [600, 'SF', 2, 1200], [4, 'EA', 100, 400], [3, 'EA', 10, 30], [2, 'day', 150, 300], [1, 'week', 400, 400]]);
  assert.equal(d.total, 8830); assert.equal(d.overhead, false); assert.ok(!lineOf(d, /overhead/i), 'no Overhead & Insurance on demolition'); assert.deepEqual(d.flags, []);
  assert.match(lineOf(d, /^ACT/).description, /2,400 SF ÷ 1,000 SF\/day, rounded up/);
  const far = priceJob(wb, { job: { mall: true, far: true }, on: ['demolition'], trades: { demolition: { ...x, hotelDays: 2 } } }).trades[0];
  assert.equal(lineOf(far, /night differential/i).amount, 2032.5); assert.deepEqual([lineOf(far, /hotel/i).quantity, lineOf(far, /hotel/i).amount], [6, 600]); assert.equal(far.total, 11463);   // on the labor only: not on the scraper or the lift
  // no deck height: 20 ft is assumed and flagged; no scraper days: 1 day and flagged
  const bare = priceJob(wb, { on: ['demolition'], trades: { demolition: { tileSf: 800 } } }).trades[0];
  assert.deepEqual(bare.flags.length, 2); assert.equal(lineOf(bare, /scraper/i).quantity, 1); assert.ok(lineOf(bare, /lift/i), 'deck over 14 ft');
  // v3.0: a drywall ceiling a little over a day rounds down, each floor has its own price, storefront by LF, allowances by store size, hauling, the shared lift, the minimum
  const v = priceJob(wb, { on: ['demolition'], trades: { demolition: { deck: 18, gwbSf: 440, carpetSf: 1000, residueSf: 100, otherFloorSf: 100, storefrontLf: 20, storeSf: 4500, duct: true, lights: true, haul: true, sharedLift: true } } }).trades[0];
  const a = (re) => lineOf(v, re).amount;
  assert.deepEqual([a(/^Drywall ceiling/), a(/^Hauling/), a(/^Carpet/), a(/^Residue/), a(/^Other floor/), a(/^Storefront/), a(/^Ductwork/), a(/^Light fixture/)], [1000, 500, 1100, 120, 190, 600, 1400, 2200]);
  assert.ok(!lineOf(v, /lift rental/i)); assert.equal(v.complete, true);
  const small = priceJob(wb, { on: ['demolition'], trades: { demolition: { deck: 10, signs: 2 } } }).trades[0];
  assert.equal(lineOf(small, /Minimum charge/).amount, 980); assert.equal(small.total, 1000);
  assert.equal(priceJob(wb, { on: ['demolition'], trades: { demolition: {} } }).trades[0].total, 0, 'nothing entered, nothing priced');
});

test('Framing & Drywall: studs by count and the length bought, track in 10 ft pieces with slip track to deck, board, finishing, lift, then Overhead & Insurance; no buffer or procurement', async () => {
  const wb = await wbOf();
  const t = priceJob(wb, { on: ['framing'], trades: { framing: { walls: [{ tag: 'A', lf: 100, height: 17, ceiling: 10, top: 'Deck', openings: 1, corners: 2, sides: '2', board: '5/8"', finish: 'Level 4' }] } } }).trades[0];
  const got = (re) => { const l = lineOf(t, re); return [l.quantity, l.rate, l.amount]; };
  assert.deepEqual(got(/studs/), [1600, 1.5, 2400]); assert.match(lineOf(t, /studs/).description, /80 × 20'/);   // 75 + 1 + 2 per opening + 2 corners; 17 ft to deck buys 20 ft studs
  assert.deepEqual(got(/bottom track/), [100, 0.7, 70]); assert.deepEqual(got(/slip track/), [100, 1, 100]);
  assert.deepEqual(got(/^Wall A: framing/), [100, 55, 5500]);   // to deck: the higher labor rate
  // hung to 6" above the 10 ft ceiling, finished to the ceiling; compound and tape by the finished SF
  assert.deepEqual(got(/board 4x12/), [44, 24, 1056]); assert.deepEqual(got(/^Hang/), [2100, 0.7, 1470]); assert.deepEqual(got(/^Finish Level 4/), [2000, 0.75, 1500]);
  assert.deepEqual(got(/Joint compound/), [8, 12, 96]); assert.deepEqual(got(/Joint tape/), [6, 4, 24]); assert.deepEqual(got(/Corner beads/), [1, 200, 200]); assert.deepEqual(got(/Drywall screws/), [1, 110, 110]); assert.deepEqual(got(/Framing screws/), [1, 120, 120]);
  assert.deepEqual(got(/^Lift/), [1, 1000, 1000]);
  assert.ok(!t.lines.some((l) => /procurement|extra .*material|bridging|kicker/i.test(l.description)), 'no buffer, no procurement, no bridging unless ticked, no kickers on a wall to deck');
  assert.deepEqual(got(/Overhead/), [13646, 7, 955.22]); assert.equal(t.total, 14602); assert.equal(t.complete, true); assert.deepEqual(t.flags, []);
  // board to deck when the wall type calls for it: hung to 17 ft, still finished to 10
  const deep = priceJob(wb, { on: ['framing'], trades: { framing: { walls: [{ lf: 100, height: 17, ceiling: 10, top: 'Deck', boardTo: 'Deck' }] } } }).trades[0];
  assert.deepEqual([lineOf(deep, /^Hang/).quantity, lineOf(deep, /^Finish/).quantity], [3400, 2000]);
  // no ceiling height on a wall to deck: everything to the deck, and it says so
  const open = priceJob(wb, { on: ['framing'], trades: { framing: { walls: [{ tag: 'O', lf: 10, height: 17, top: 'Deck' }] } } }).trades[0];
  assert.deepEqual([lineOf(open, /^Hang/).quantity, lineOf(open, /^Finish/).quantity], [340, 340]); assert.match(open.flags.join(), /Wall O: no ceiling height/);
  // the prices the calculator gives pass the platform's own math check
  assert.deepEqual(arithmetic([{ title: t.title, total: t.total, method: { lines: t.lines } }]), []);
});

test('Framing: kickers on every wall that does not go to deck, walls hung from the deck, soffits, the all-in ceiling, patch by store size', async () => {
  const { kickerStuds } = await import('../server/calc/trades/framing.js');
  assert.deepEqual(kickerStuds(25, 11.824), { size: 12, studs: 25, lf: 300, each: 1 });
  assert.deepEqual(kickerStuds(25, 5.5), { size: 12, studs: 13, lf: 156, each: 2 }); assert.equal(kickerStuds(5, 21), null);   // two from a 12 ft stud
  const wb = await wbOf(), F = (x) => priceJob(wb, { on: ['framing'], trades: { framing: x } }).trades[0];
  const c = F({ deck: 20, walls: [{ lf: 100, height: 10, top: 'Ceiling' }, { tag: 'B', lf: 20 }] });
  assert.match(lineOf(c, /studs/).description, /× 12'/); assert.deepEqual([lineOf(c, /top and bottom track/).quantity, lineOf(c, /framing 100 LF/).rate], [200, 40]);
  const [mat, lab] = c.lines.filter((l) => /kickers/.test(l.description));   // one every 5 ft: 20 kickers, 10 ÷ cos 22.5° + 1 = 11.8 ft, a full 12 ft stud each
  assert.match(mat.description, /20 kickers 11\.8 ft long.*20 × 12' studs/); assert.deepEqual([mat.quantity, mat.amount, lab.quantity, lab.rate], [240, 360, 20, 12]);
  assert.deepEqual([lineOf(c, /^Hang/).quantity, lineOf(c, /^Finish/).quantity], [2100, 2000]);
  assert.deepEqual(c.flags, ['Wall B: height not entered, so it is not priced.']); assert.ok(!lineOf(c, /^Lift/));
  const noDeck = F({ walls: [{ lf: 40, height: 10, top: 'Ceiling', sides: '0' }] }); assert.equal(noDeck.complete, false); assert.match(noDeck.flags.join(), /enter the height to deck/);
  assert.match(F({ deck: 40, walls: [{ lf: 40, height: 10, top: 'Ceiling', sides: '0' }] }).flags.join(), /longer than a 20 ft stud/);
  // a 9 ft bulkhead hung from an 18 ft deck over a 10 ft ceiling: slip track, the hung rate, board to deck, 1 ft finished on each side, and the lift
  const h = F({ deck: 18, walls: [{ tag: 'A1', lf: 100, height: 9, ceiling: 10, top: 'Hung from deck', boardTo: 'Deck' }] });
  assert.deepEqual([lineOf(h, /slip track/).quantity, lineOf(h, /hung from the deck/).rate, lineOf(h, /^Hang/).quantity, lineOf(h, /^Finish/).quantity, lineOf(h, /^Lift/).amount], [100, 52, 1800, 200, 1000]);
  assert.equal(lineOf(F({ deck: 18, walls: [{ lf: 100, height: 9, ceiling: 10, top: 'Hung from deck' }] }), /^Hang/).quantity, 300);
  const s = F({ soffits: [{ lf: 20, rise: 4 }], ceilingSf: 100, patch: true, storeSf: 4500 });
  assert.match(s.flags.join(), /24 inches is used/); assert.deepEqual([lineOf(s, /soffit$/).rate, lineOf(s, /^Hang/).quantity], [51, 120]);
  assert.equal(lineOf(s, /GWB ceiling, all-in/).amount, 1250); assert.equal(lineOf(s, /^Patch/).amount, 1700); assert.equal(s.complete, true);
  assert.equal(F({ patch: true }).complete, false);
});

test('v3.0: Concrete Cutting is at cost, the hotel carries no Overhead & Insurance, and an older sheet is flagged', async () => {
  const wb = await wbOf();
  const c = priceJob(wb, { on: ['concrete'], trades: { concrete: { trenchLf: 20, cores: 3 } } }).trades[0]; assert.equal(c.total, 3050); assert.equal(c.complete, true);
  const n = priceJob(wb, { job: { mall: true }, on: ['concrete'], trades: { concrete: { trenchLf: 20 } } }).trades[0]; assert.equal(n.complete, false); assert.match(n.flags.join(), /on labor only/);
  const share = priceJob(wb, { job: { mall: true }, on: ['concrete'], trades: { concrete: { trenchLf: 20, nightLabor: 800 } } }).trades[0]; assert.deepEqual([share.total, share.complete, share.flags], [2200, true, []]);
  // framing at night: on the framing, hang and finish labor; not on studs, board, screws or the lift
  const night = (x) => priceJob(wb, { job: { mall: true }, on: ['framing'], trades: { framing: { walls: [{ lf: 100, height: 17, ceiling: 10, top: 'Deck' }], ...x } } }).trades[0];
  assert.deepEqual([lineOf(night({}), /Night/).quantity, lineOf(night({}), /Night/).amount], [8470, 2117.5]); assert.equal(night({}).complete, true);
  assert.equal(night({ insulationSf: 100 }).complete, false); assert.equal(lineOf(night({ insulationSf: 100, nightLabor: 100 }), /Night/).quantity, 8570);
  assert.ok(!night({ insulationSf: 100 }).lines.some((l) => 'allIn' in l));
  const h = priceJob(wb, { job: { far: true }, on: ['carpentry'], trades: { carpentry: { restrooms: 1, hotelDays: 2 } } }).trades[0]; assert.equal(h.total, 1200 + 84 + 600);
  assert.match(priceJob(await wbOf(SHEETS(), 'Estimating v2.4.1.xlsx'), { on: ['concrete'], trades: { concrete: { trenchLf: 1 } } }).trades[0].flags.join(), /sheet is v2\.4\.1/);
  assert.equal((await wbOf(SHEETS(), 'Estimating_v3_0_-_11282026.xlsx')).version, 'v3.0');
  // a Google Sheets export writes the gauges as 18.0 and 20.0
  const g = SHEETS(); g['Metal Framing'] = g['Metal Framing'].map((r) => (r[0] === '18' || r[0] === '20' ? [`${r[0]}.0`, ...r.slice(1)] : r));
  assert.deepEqual(readRates(await wbOf(g), TRADES.find((t) => t.key === 'framing').rates), readRates(wb, TRADES.find((t) => t.key === 'framing').rates));
});

test('the other trades follow their tabs: paint gallons with coats and waste, FRP panels, ACT live grid, plumbing live fixtures and rough-in, trenching', async () => {
  const wb = await wbOf();
  const r = priceJob(wb, { on: ['painting', 'carpentry', 'act', 'plumbing', 'concrete'], trades: {
    painting: { wallSf: 1000, doors: 2, brand: 'Benjamin Moore' }, carpentry: { frpSf: 100, restrooms: 1, pipp: true }, act: { sf: 1000, gridRate: 2, tileName: 'Cortega' },
    plumbing: { fixtures: [{ tag: 'LAV-1', count: 2, price: 300 }], piping: [{ tag: 'Hot', pipe: '1/2" CPVC', lf: 100 }, { tag: 'Vent', pipe: '2" DWV', lf: 10 }] }, concrete: { trenchLf: 20 } } });
  const [paint, carp, act, plumb, conc] = r.trades;
  assert.deepEqual([lineOf(paint, /^Paint \(/).quantity, lineOf(paint, /^Paint \(/).rate], [18, 60]);   // 1,000 SF × 4 coats ÷ 250 + 10%, rounded up
  assert.deepEqual([lineOf(paint, /Return trip/).quantity, lineOf(paint, /Return trip/).amount], [2880, 144]); assert.ok(lineOf(paint, /Tape, paper/));
  assert.equal(lineOf(carp, /FRP panels/).quantity, 6); assert.deepEqual([lineOf(carp, /PIPP/).quantity, lineOf(carp, /PIPP/).rate], [1.5, 1800]);
  assert.deepEqual(act.lines.slice(0, 4).map((l) => l.amount), [2000, 3000, 3000, 250]); assert.deepEqual(act.flags, []);
  assert.deepEqual(plumb.lines.map((l) => l.amount).slice(0, 6), [600, 600, 500, 90, 19, 1200]); assert.equal(conc.total, 2000);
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
  const s = SHEETS(); s['OVERALL RULES'][1] = ['1% Overhead & Insurance applies to every trade.'];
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

test('review fixes: hat channel takes no track, cement board is not taped, a soffit is not a tall wall, and a factor not on the sheet leaves its line unpriced', async () => {
  let wb = await wbOf();
  const f = priceJob(wb, { on: ['framing'], trades: { framing: { deck: 9.5, walls: [{ tag: 'F', lf: 50, height: 9, top: 'Ceiling', size: '7/8" Hat Ch.', sides: '1' }, { tag: 'C', lf: 30, height: 10, top: 'Ceiling', sides: '1', board: 'Cement board 1/2"' }], soffits: [{ lf: 20, rise: 2, run: 11 }] } } }).trades[0];
  assert.ok(!f.lines.some((l) => /Wall F: .*track/.test(l.description)), 'no track on hat channel');
  assert.match(lineOf(f, /Joint tape/).description, /^Joint tape: 15 finished sheets/);   // 450 SF + 260 SF of 5/8" = 710 SF ÷ 48; the cement board is not taped
  assert.ok(!lineOf(f, /^Lift/), 'a soffit of rise 2 + run 11 is not a wall over 12 ft'); assert.equal(f.complete, true);
  // coverage, FRP formula and seismic price not on the sheet: those lines are unpriced, nothing is made up
  const t = SHEETS(); t.Paint[4] = ['$40/gal', 'see spec']; t.Carpentry[14] = ['$70/panel standard', '$70/Panel', 'Panels: see the takeoff']; t.ACT[5] = ['Seismic', 'per the engineer'];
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
