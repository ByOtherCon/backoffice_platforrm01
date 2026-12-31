// The suggested price on the Create Change Order form of an extra work ticket: worked out from the estimating sheet's own labor price by
// time and the rules on OVERALL RULES, shown line by line, empty with the exact reason when the sheet gives none, and never shown to the
// crew or printed on the ticket's PDF. The workbook, the names and every number here are made up (test/calcbook.js).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { applyAll } from '../db/migrate.js';
import { book, SHEETS } from './calcbook.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'bo-ewp-'));
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const xw = await import('../server/extraWork.js');
const { ticketPrice, MIN_WHEN } = await import('../server/calc/ticketPrice.js');
const { Workbook } = await import('../server/calc/sheet.js');
const { xlsxGrid } = await import('../server/xlsx.js');

const NAME = 'Estimating v9.9 - test.xlsx', CHANGED = '2026-12-24T15:00:00Z';
// the made-up sheet, with some rows changed: over = { tab: (rows) => rows }
const bookOf = async (over = {}) => { const s = SHEETS(); for (const [tab, f] of Object.entries(over)) s[tab] = f(s[tab]); return { wb: new Workbook(await xlsxGrid(await book(s)), NAME, CHANGED), connected: true, chosen: null }; };
const swap = (from, to) => (rows) => rows.map((r) => r.map((c) => (c === from ? to : c)));
const price = (b, labor, more = {}) => ticketPrice(b, { labor, materials: [], night: false, ...more });
const amounts = (p) => p.rows.filter((r) => r.amount !== null).map((r) => r.amount);

test('Demolition hours: the sheet\'s crew day rate divided by the people and hours it writes, at cost, rounded up to whole dollars', async () => {
  const b = await bookOf(), p = price(b, [{ trade: 'Demolition', people: 2, hours: 4 }]);
  // $1,000 per crew-day ÷ (4 people × 8 hours) = $31.25 per hour; 2 × 4 = 8 hours × $31.25 = $250; the sheet prices Demolition at cost
  assert.equal(p.suggested, 250); assert.deepEqual(amounts(p), [250, 250]); assert.equal(p.reason, null); assert.deepEqual(p.reasons, []);
  assert.match(p.rows[0].text, /^Demolition: \$1,000 per crew-day ÷ \(4 people × 8 hours\) = \$31\.25 per hour$/); assert.match(p.rows[0].source, /Estimating v9\.9 - test: Demolition, Labor Rate/);
  assert.match(p.rows[1].text, /^Demolition: 2 people × 4 hours each = 8 hours × \$31\.25$/); assert.match(p.rows[2].text, /^No Overhead & Insurance on Demolition: the sheet prices it at cost$/); assert.equal(p.rows.at(-1).total, true);
  assert.equal(p.sheet.name, NAME); assert.equal(p.sheetLine, `${NAME}, last changed Dec 24, 2026`, 'the sheet\'s name and date are shown');
  assert.match(p.text, /Estimating sheet: Estimating v9\.9 - test\.xlsx, last changed Dec 24, 2026\./); assert.match(p.text, /Suggested price: \$250\./);
  // quarter hours and one person
  const one = price(b, [{ trade: 'Demo', people: 1, hours: 0.75 }]); assert.match(one.rows[1].text, /1 person × 0\.75 hours each = 0\.75 hours/); assert.equal(one.rows[1].amount, 23.44); assert.equal(one.suggested, 24, 'rounded up, as the Price Calculator rounds a trade');
  // two lines of the same trade are one trade total
  const two = price(b, [{ trade: 'Demolition', people: 2, hours: 4 }, { trade: 'Demolition', people: 3, hours: 1 }]); assert.deepEqual(amounts(two), [250, 93.75, 344]); assert.equal(two.suggested, 344);
});

test('night or after-hours work on the ticket adds the sheet\'s night differential on labor only; without it nothing is added', async () => {
  const b = await bookOf(), labor = [{ trade: 'Demolition', people: 2, hours: 4 }], n = price(b, labor, { night: true });
  assert.deepEqual(amounts(n), [250, 62.5, 313]); assert.equal(n.suggested, 313); assert.match(n.rows[2].text, /^Night\/after-hours differential \(labor only\): 25% of \$250$/); assert.match(n.notes.join(' '), /night or after hours/);
  assert.equal(price(b, labor).rows.some((r) => /Night/.test(r.text)), false);
  // the sheet has no night rule: the price is left empty rather than finished without it
  const none = price(await bookOf({ 'OVERALL RULES': (rows) => rows.map((r) => r.map((c) => String(c).replace(/Night\/after-hours \+25%/, 'After dark'))) }), labor, { night: true });
  assert.equal(none.suggested, null); assert.match(none.reason, /Demolition: the percent for Night\/after-hours differential was not found on OVERALL RULES of Estimating v9\.9 - test/);
});

test('Carpentry hours: priced only when the sheet writes the hours in its crew day; then Overhead & Insurance is added as OVERALL RULES says', async () => {
  const labor = [{ trade: 'Carpentry', people: 3, hours: 2.5 }];
  // the made-up sheet names a 4-man crew but not the hours in the day
  const short = price(await bookOf(), labor); assert.equal(short.suggested, null); assert.deepEqual(short.rows, []);
  assert.match(short.reason, /^Carpentry: the Carpentry tab gives \$1,700 per crew-day \(Fixture plan Daily Rate \(4-man crew\)\) but does not say how many hours are in that day, so a price per hour cannot be worked out and the 7\.5 hours are not priced\. Write the crew size and the hours in a day beside that rate on the sheet and it will be priced\.$/);
  // with the hours written: $1,700 ÷ (4 × 8) = $53.125; 7.5 hours = $398.44; 7% Overhead & Insurance = $27.89; $426.33 rounds up to $427
  const b = await bookOf({ Carpentry: swap('Fixture plan Daily Rate (4-man crew)', 'Fixture plan Daily Rate (4-man crew, 8 hrs)') }), p = price(b, labor);
  assert.deepEqual(amounts(p), [398.44, 27.89, 427]); assert.equal(p.suggested, 427); assert.match(p.rows[0].text, /\$1,700 per crew-day ÷ \(4 people × 8 hours\) = \$53\.125 per hour/); assert.match(p.rows[2].text, /^Overhead & Insurance: 7% of \$398\.44$/);
  // at night: 25% of the labor, then Overhead & Insurance on both: 398.44 + 99.61 = 498.05; 7% = 34.86; 532.91 rounds up to 533
  const n = price(b, labor, { night: true }); assert.deepEqual(amounts(n), [398.44, 99.61, 34.86, 533]); assert.equal(n.suggested, 533);
  // the Overhead & Insurance percent is not on the sheet: no price, with the reason
  const noOi = price(await bookOf({ Carpentry: swap('Fixture plan Daily Rate (4-man crew)', 'Fixture plan Daily Rate (4-man crew, 8 hrs)'), 'OVERALL RULES': (rows) => rows.map((r) => r.map((c) => String(c).replace('7% Overhead', 'Overhead'))) }), labor);
  assert.equal(noOi.suggested, null); assert.match(noOi.reason, /the percent for Overhead & Insurance was not found on OVERALL RULES/);
});

test('no price by the hour or the day on the sheet: Revenue Change is left empty with the exact reason, never a guessed rate', async () => {
  const b = await bookOf();
  const paint = price(b, [{ trade: 'Painting', people: 1, hours: 1.5 }]); assert.equal(paint.suggested, null); assert.deepEqual(paint.rows, []);
  assert.equal(paint.reason, 'Painting: the Paint tab prices labor by the amount of work (per square foot, linear foot or item), not by the hour or the day, so the 1.5 hours are not priced.');
  assert.match(price(b, [{ trade: 'Drywall', people: 2, hours: 4 }]).reason, /^Drywall: the Metal Framing and Drywall tab prices labor by the amount of work/);
  assert.equal(price(b, [{ trade: 'Electrical', people: 1, hours: 2 }]).reason, 'Electrical: the estimating sheet has no tab for this trade, so its 2 hours are not priced.');
  // one trade priced and one not: the working for the first is shown, but no total is offered (it would be short)
  const mixed = price(b, [{ trade: 'Demolition', people: 2, hours: 4 }, { trade: 'Painting', people: 1, hours: 1.5 }]); assert.equal(mixed.suggested, null); assert.deepEqual(amounts(mixed), [250, 250]); assert.match(mixed.reason, /^Painting: the Paint tab/);
  // an older sheet gives the day rate with no people or hours beside it
  const old = price(await bookOf({ Demolition: swap('$1,000/day (4 men × 8 hrs × $31.25/hr)', '$1,000/Day') }), [{ trade: 'Demolition', people: 2, hours: 4 }]);
  assert.equal(old.suggested, null); assert.match(old.reason, /gives \$1,000 per crew-day \(Labor Rate\) but does not say how many people and how many hours make that day/);
  // the rate is not on the sheet at all
  assert.match(price(await bookOf({ Demolition: swap('Labor Rate', 'Crew') }), [{ trade: 'Demolition', people: 2, hours: 4 }]).reason, /the crew day rate was not found on the Demolition tab of Estimating v9\.9 - test/);
  // the sheet cannot be read
  assert.equal(price({ wb: null, connected: false, chosen: null }, [{ trade: 'Demolition', people: 2, hours: 4 }]).reason, 'SharePoint is not connected, so the estimating sheet cannot be read.');
  assert.match(price({ wb: null, connected: true, chosen: null }, [{ trade: 'Demolition', people: 2, hours: 4 }]).reason, /No Excel estimating sheet was found/);
  // SharePoint is connected but the folder or the file could not be read: the reason is the one the read reported, not "no sheet was found"
  const unread = (chosen) => price({ wb: null, connected: true, chosen, problems: ['The Estimating Sheet folder in SharePoint could not be read (sample fault).'] }, [{ trade: 'Demolition', people: 2, hours: 4 }]);
  for (const chosen of [null, 'Sample.xlsx']) { const p = unread(chosen); assert.equal(p.suggested, null); assert.equal(p.reason, 'The Estimating Sheet folder in SharePoint could not be read (sample fault). So no price was worked out. Try again in a minute.'); assert.match(p.text, /No price was suggested: The Estimating Sheet folder in SharePoint could not be read \(sample fault\)/); }
});

test('a labor rate cell that can be read two ways gives no price: an hourly figure that disagrees, two crew sizes, two numbers of hours, a day rate that is not first', async () => {
  const CELL = '$1,000/day (4 men × 8 hrs × $31.25/hr)', labor = [{ trade: 'Demolition', people: 2, hours: 4 }], with_ = async (cell) => price(await bookOf({ Demolition: swap(CELL, cell) }), labor);
  // an hourly figure written beside the day rate that does not agree with it: Revenue Change stays empty
  const odd = await with_('$1,000/day (4 men × 8 hrs × $40/hr)'); assert.equal(odd.suggested, null); assert.deepEqual(odd.rows, []);
  assert.equal(odd.reason, 'Demolition: the Demolition tab (Labor Rate) gives $1,000 per crew-day for 4 people × 8 hours, which is $31.25 per hour, but also writes $40 per hour. The two do not agree, so the 8 hours are not priced. Correct the sheet.');
  const ot = await with_('$1,000 / 8 hr day / 4 men, OT after 8 hrs $46.88/hr'); assert.equal(ot.suggested, null); assert.match(ot.reason, /but also writes \$46\.88 per hour\. The two do not agree/);
  // two numbers of hours in the cell: the first one is not taken
  const mins = await with_('$1,000/day — 1 day minimum (4 hrs min), 4 men × 8 hrs'); assert.equal(mins.suggested, null); assert.deepEqual(mins.rows, []);
  assert.match(mins.reason, /^Demolition: the Demolition tab \(Labor Rate\) writes more than one number of hours beside its crew day rate, so a price per hour cannot be worked out with certainty and the 8 hours are not priced\./);
  // two crew sizes
  const crews = await with_('Crew of 4 men × 8 hrs: $1,000/day ($31.25/hr); 2 men crew $500/day'); assert.equal(crews.suggested, null); assert.match(crews.reason, /writes more than one crew size beside its crew day rate/);
  // the day rate is not the first number in the cell
  const late = await with_('Crew of 4 men × 8 hrs: $1,000/day'); assert.equal(late.suggested, null); assert.match(late.reason, /writes \$1,000 per day, but the first number in that cell is 4, so the crew day rate cannot be read with certainty/);
  // the same number written twice is one number: still priced
  assert.equal((await with_('$1,000/day (4 men × 8 hrs, 8 hr day, 4-man crew)')).suggested, 250);
});

test('the trade\'s minimum charge on the sheet is not applied to a ticket; a suggestion below it says so with the amount', async () => {
  const b = await bookOf(), small = price(b, [{ trade: 'Demolition', people: 2, hours: 1 }]);
  assert.equal(small.suggested, 63); assert.ok(small.notes.includes('The Demolition tab has a minimum charge of 1 crew-day ($1,000); the hours on this ticket come to $63 and that minimum is not applied.')); assert.match(small.text, /minimum charge of 1 crew-day \(\$1,000\)/);
  // at or above the minimum nothing is said
  assert.equal(price(b, [{ trade: 'Demolition', people: 4, hours: 8 }]).notes.some((n) => /minimum charge of/.test(n)), false);
});

test('night work on a ticket the GC did not sign is flagged for the office to confirm', async () => {
  const b = await bookOf(), labor = [{ trade: 'Demolition', people: 2, hours: 4 }];
  const not = price(b, labor, { night: true, signed: false }); assert.equal(not.suggested, 313);
  assert.ok(not.notes.some((n) => n.startsWith('The GC did not sign this ticket, so the night work is the supervisor\'s word only: confirm it before charging the differential.'))); assert.equal(not.notes.some((n) => /^The ticket says the work was done at night/.test(n)), false);
  assert.ok(price(b, labor, { night: true, signed: true }).notes.some((n) => /^The ticket says the work was done at night/.test(n)));
  assert.equal(price(b, labor, { night: false, signed: false }).notes.some((n) => /did not sign/.test(n)), false);
});

test('what is not in the suggested price is said plainly: the ticket\'s materials are listed for the office to add', async () => {
  const b = await bookOf(), p = price(b, [{ trade: 'Demolition', people: 2, hours: 4 }], { materials: [{ description: 'Plywood sheets', quantity: 6, unit: 'sheets' }, { description: 'Dump bags', quantity: 2, unit: 'boxes' }] });
  assert.equal(p.suggested, 250, 'materials add nothing to the suggestion');
  assert.deepEqual(p.notIncluded, ['Materials are not in it. The sheet holds no price for the materials written on a ticket, so add them to the price: 6 sheets Plywood sheets; 2 boxes Dump bags.', 'Lifts, rentals, hotel nights and the estimating sheet\'s own minimum charge for a trade are not in it.']);
  assert.match(p.text, /Not in the price: Materials are not in it/);
  assert.deepEqual(price(b, [{ trade: 'Demolition', people: 2, hours: 4 }]).notIncluded, ['Lifts, rentals, hotel nights and the estimating sheet\'s own minimum charge for a trade are not in it.']);
});

// The Minimum Ticket / Trip Charge is typed by the owner per trade and handed in with the ticket. The amounts here are made up.
const D = 'trade-demo', P = 'trade-paint', C = 'trade-carp', F = 'trade-frame';
const demo = (people, hours) => ({ tradeId: D, trade: 'Demolition', people, hours }), paint = (people, hours) => ({ tradeId: P, trade: 'Painting', people, hours });
test('minimum ticket / trip charge: hours that work out to less start at the minimum, with the line and the sentence; hours that work out to more stand', async () => {
  const b = await bookOf(), low = price(b, [demo(2, 1)], { minimums: { [D]: 180 } });
  // 2 hours × $31.25 = $62.50, rounded up to $63, which is below the $180 minimum
  assert.equal(low.suggested, 180); assert.deepEqual(low.minimum, { amount: 180, trade: 'Demolition', applied: true, starting: false, worked: 63 }); assert.equal(low.reason, null);
  assert.deepEqual(low.rows.at(-1), { text: 'Minimum Ticket / Trip Charge (Demolition): the crew hours work out to $63, which is below it', amount: 180, source: 'Admin, AI Estimating: Minimum Ticket And Trip Charge', total: true });
  assert.deepEqual(amounts(low), [62.5, 63, 180], 'the working for the hours is still shown above the minimum');
  assert.equal(MIN_WHEN, 'The Minimum Ticket / Trip Charge applies when we return to a job for an add-on ticket or to fix something that is not our fault or not part of our scope.'); assert.ok(low.notes.includes(MIN_WHEN));
  assert.match(low.text, /Minimum Ticket \/ Trip Charge \(Demolition\): the crew hours work out to \$63, which is below it = \$180/); assert.match(low.text, /Suggested price: \$180\./);
  // the sheet's own Demolition minimum (a crew-day) is still only a note
  assert.ok(low.notes.includes('The Demolition tab has a minimum charge of 1 crew-day ($1,000); the hours on this ticket come to $63 and that minimum is not applied.'));
  // above the minimum: the worked-out price stands and the working says the minimum did not apply
  const high = price(b, [demo(2, 4)], { minimums: { [D]: 180 } }); assert.equal(high.suggested, 250); assert.deepEqual(high.minimum, { amount: 180, trade: 'Demolition', applied: false, starting: false, worked: 250 });
  assert.ok(high.notes.includes('The Minimum Ticket / Trip Charge ($180 for Demolition) did not apply: the crew hours work out to $250, which is more.')); assert.equal(high.rows.some((r) => /Minimum Ticket/.test(r.text)), false); assert.equal(high.notes.includes(MIN_WHEN), false);
  const same = price(b, [demo(2, 2)], { minimums: { [D]: 125 } }); assert.equal(same.suggested, 125); assert.ok(same.notes.some((n) => /did not apply: the crew hours work out to \$125, which is the same\./.test(n)));
  // cents are kept as typed; night work is in the worked-out price before it is compared
  assert.equal(price(b, [demo(2, 1)], { minimums: { [D]: 180.5 } }).suggested, 180.5);
  const night = price(b, [demo(2, 4)], { night: true, minimums: { [D]: 300 } }); assert.equal(night.suggested, 313); assert.equal(night.minimum.applied, false);
  // no minimum for a trade on the ticket (none set, another trade's, zero, or not a number): everything is as it was
  for (const minimums of [undefined, {}, { [P]: 180 }, { [D]: 0 }, { [D]: 'abc' }]) { const p = price(b, [demo(2, 1)], { minimums }); assert.equal(p.suggested, 63); assert.equal(p.minimum, null); assert.equal(p.notes.some((n) => /Minimum Ticket/.test(n)), false); }
});

test('minimum ticket / trip charge: a trade the sheet does not price by the hour starts at the minimum as a starting figure, with the hours listed; without a minimum it stays empty', async () => {
  const b = await bookOf(), p = price(b, [paint(1, 1.5)], { minimums: { [P]: 180 } });
  assert.equal(p.suggested, 180); assert.deepEqual(p.minimum, { amount: 180, trade: 'Painting', applied: true, starting: true, worked: null });
  assert.deepEqual(p.rows, [{ text: 'Minimum Ticket / Trip Charge (Painting)', amount: 180, source: 'Admin, AI Estimating: Minimum Ticket And Trip Charge', total: true }]);
  assert.ok(p.notes.includes(MIN_WHEN)); assert.ok(p.notes.includes('The minimum is a starting figure. The estimating sheet does not price Painting by the hour, so price the labor on the ticket yourself (Painting: 1 person × 1.5 hours each = 1.5 hours) and charge more if it comes to more.'));
  assert.deepEqual(p.reasons, ['Painting: the Paint tab prices labor by the amount of work (per square foot, linear foot or item), not by the hour or the day, so the 1.5 hours are not priced.'], 'why the hours are not priced is still said');
  assert.match(p.text, /Not priced: Painting: the Paint tab/); assert.match(p.text, /Suggested price: \$180\./);
  // Framing & Drywall, and a trade with no tab on the sheet at all
  const fr = price(b, [{ tradeId: F, trade: 'Drywall', people: 2, hours: 4 }], { minimums: { [F]: 220 } }); assert.equal(fr.suggested, 220); assert.equal(fr.minimum.starting, true);
  const el = price(b, [{ tradeId: 'trade-el', trade: 'Electrical', people: 1, hours: 2 }], { minimums: { 'trade-el': 90 } }); assert.equal(el.suggested, 90); assert.match(el.notes.join(' '), /does not price Electrical by the hour.*Electrical: 1 person × 2 hours each = 2 hours/);
  // the sheet is not needed for a trade it never prices by the hour: with SharePoint off the minimum still fills the box
  const off = price({ wb: null, connected: false, chosen: null }, [paint(2, 3)], { minimums: { [P]: 180 }, night: true }); assert.equal(off.suggested, 180); assert.equal(off.sheet, null);
  assert.match(off.notes.join(' '), /Painting: 2 people × 3 hours each = 6 hours\) and charge more if it comes to more\. The ticket says the work was done at night or after hours: nothing is added to the minimum for that\./);
  // no minimum set for that trade: Revenue Change stays empty, as before
  const none = price(b, [paint(1, 1.5)], { minimums: { [D]: 180 } }); assert.equal(none.suggested, null); assert.equal(none.minimum, null);
});

test('minimum ticket / trip charge on a ticket with several trades: the floor is used once, on the whole ticket, at the highest minimum among its trades', async () => {
  const b = await bookOf({ Carpentry: swap('Fixture plan Daily Rate (4-man crew)', 'Fixture plan Daily Rate (4-man crew, 8 hrs)') }), carp = { tradeId: C, trade: 'Carpentry', people: 3, hours: 2.5 };
  // Demolition $63 + Carpentry $427 = $490: below the highest minimum ($600, Carpentry), so $600 once, never $180 + $600
  const two = price(b, [demo(2, 1), carp], { minimums: { [D]: 180, [C]: 600 } }); assert.equal(two.suggested, 600); assert.deepEqual(two.minimum, { amount: 600, trade: 'Carpentry', applied: true, starting: false, worked: 490 });
  assert.equal(two.rows.filter((r) => /^Minimum Ticket/.test(r.text)).length, 1);
  // the total is what is compared, not each trade: $490 is above $180 and above $450
  assert.equal(price(b, [demo(2, 1), carp], { minimums: { [D]: 180, [C]: 450 } }).suggested, 490); assert.equal(price(b, [demo(2, 1), carp], { minimums: { [D]: 180 } }).suggested, 490);
  // one trade priced below the minimum and one the sheet does not price by the hour: the minimum, as a starting figure
  const mixed = price(b, [demo(2, 1), paint(1, 1.5)], { minimums: { [D]: 180, [P]: 300 } }); assert.equal(mixed.suggested, 300); assert.deepEqual(mixed.minimum, { amount: 300, trade: 'Painting', applied: true, starting: true, worked: 63 });
  assert.equal(mixed.rows.at(-1).text, 'Minimum Ticket / Trip Charge (Painting): the hours the sheet could price come to $63, which is below it');
  // the priced hours alone are already above the minimum: no total is offered (it would be short), and the form says the minimum did not apply
  const short = price(b, [demo(2, 4), paint(1, 1.5)], { minimums: { [P]: 180 } }); assert.equal(short.suggested, null); assert.match(short.reason, /^Painting: the Paint tab/); assert.equal(short.minimum.applied, false);
  assert.ok(short.notes.includes('The Minimum Ticket / Trip Charge ($180 for Painting) did not apply: the hours the sheet could price already come to $250, which is more.'));
});

test('minimum ticket / trip charge: when hours that the sheet should price could not be priced, the box stays empty and the minimum is only named', async () => {
  const named = 'The Minimum Ticket / Trip Charge is $180 for Demolition. It was not filled in because the crew hours could not be priced and may come to more: charge at least the minimum.';
  for (const p of [price({ wb: null, connected: false, chosen: null }, [demo(4, 8)], { minimums: { [D]: 180 } }), price({ wb: null, reason: 'Sample: the sheet did not come.' }, [demo(4, 8)], { minimums: { [D]: 180 } }),
    price(await bookOf({ Demolition: swap('$1,000/day (4 men × 8 hrs × $31.25/hr)', '$1,000/Day') }), [demo(4, 8)], { minimums: { [D]: 180 } }), price({ wb: null, connected: false, chosen: null }, [demo(4, 8), paint(1, 1)], { minimums: { [P]: 180, [D]: 180 } })]) {
    assert.equal(p.suggested, null); assert.deepEqual(p.minimum, { amount: 180, trade: 'Demolition', applied: false, starting: false, worked: null }); assert.deepEqual(p.notes.filter((n) => /Minimum Ticket/.test(n)), [named]); assert.match(p.text, /No price was suggested: /); }
  assert.equal(price({ wb: null, reason: 'Sample: the sheet did not come.' }, [demo(4, 8)]).reason, 'Sample: the sheet did not come.');
});

// ------------------------------------------------------------------ through the platform
let base, owner, office, est, pid, tDemo, ptDemo, sam, samC;
async function call(method, p, body, cookie) {
  const res = await fetch(base + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}
const file = async (p, cookie) => { const res = await fetch(base + p, { headers: { cookie } }); return { status: res.status, bytes: Buffer.from(await res.arrayBuffer()) }; };
const login = async (email) => (await call('POST', '/api/login', { email, password: 'correct horse battery' })).cookie;
const pdfText = (bytes) => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bo-ewp-pdf-')), 'x.pdf'); fs.writeFileSync(f, bytes); try { return execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }); } catch { return null; } };
// Nothing the crew is sent may name money, a rate or the suggestion, in any form (the ticket's own statement that it shows no price aside).
const STATEMENT_RE = /does not show or set a price\. The price is to follow by change order\./g;
const noPrices = (v) => { const keys = []; JSON.stringify(v, (k, x) => { keys.push(k); return x; }); assert.deepEqual(keys.filter((k) => /amount|price|pricing|rate|cost|pay|dollar|revenue|suggest|basis/i.test(k)), []);
  const s = JSON.stringify(v).replace(STATEMENT_RE, ''); assert.doesNotMatch(s, /\$\s?\d/); assert.doesNotMatch(s, /31\.25|crew-day|Suggested|Overhead|Estimating v9/i); };

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, r] of [['owner@x.net', 'Super Admin'], ['office@x.net', 'Exec Assistant'], ['est@x.net', 'Estimator']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$1,$2,$3)', [e, r, h]);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
  owner = await login('owner@x.net'); office = await login('office@x.net'); est = await login('est@x.net');
  tDemo = (await call('POST', '/api/admin/trades', { name: 'Demolition' }, office)).body.id;
  const gc = (await call('POST', '/api/admin/gcs', { name: 'Sample Builders' }, office)).body.id;
  pid = (await call('POST', '/api/projects', { name: 'Birch Court Unit 9', gcId: gc, client: 'C', address: '3 Test Way', trades: [{ tradeId: tDemo, amount: 20000 }] }, office)).body.id;
  ptDemo = (await call('GET', `/api/projects/${pid}`, null, office)).body.trades.find((t) => t.name === 'Demolition').id;
  sam = (await call('POST', '/api/admin/employees', { name: 'Sam Lead', position: 'Supervisor', hourly_rate: 41 }, owner)).body;
  assert.equal((await call('PUT', `/api/admin/employees/${sam.id}/pin`, { pin: '9153' }, office)).status, 200);
  samC = (await call('POST', '/api/clock/login', { employeeId: sam.id, pin: '9153', newPin: '4826' })).cookie;
});
after(async () => { server.close(); await pool.end(); fs.rmSync(process.env.UPLOAD_DIR, { recursive: true, force: true }); });

test('the form starts with the suggestion and its working; the crew, the ticket and its PDF never show a price; the basis is kept with the ticket', async () => {
  const b = await bookOf(), u = `/api/projects/${pid}/extra-work`;
  const made = await call('POST', '/api/clock/tickets', { projectId: pid, request: 'Take out the old counter at the back wall.', askedByName: 'Pat Q. Example', askedByCompany: 'Sample Builders', night: true, labor: [{ tradeId: tDemo, people: 2, hours: 4 }], materials: [{ description: 'Dump bags', quantity: 2, unit: 'boxes' }] }, samC);
  assert.equal(made.status, 200); const k = made.body; assert.equal(k.night, true, 'night or after-hours work is a fact written on the ticket'); noPrices(k);
  assert.equal((await call('POST', `/api/clock/tickets/${k.id}/not-signed`, { reason: 'The superintendent had left the site.', version: k.version }, samC)).status, 200);
  // with SharePoint not connected (as in this test run) the form says so and Revenue Change starts empty
  const d0 = (await call('GET', `${u}/${k.id}`, null, office)).body.changeOrderDraft;
  assert.equal(d0.amount, null); assert.equal(d0.priceNote, 'Revenue Change starts empty: SharePoint is not connected, so the estimating sheet cannot be read. Type the price agreed with the GC.'); assert.equal(d0.pricing.suggested, null);
  assert.match(d0.description, /Night or after-hours work\. Not signed by the GC\.$/);
  // with the sheet read: 8 hours × $31.25 = $250, night 25% = $62.50, at cost, rounded up to $313
  const d = await xw.prefill(pid, k.id, { book: b });
  assert.equal(d.amount, 313); assert.equal(d.pricing.suggested, 313); assert.equal(d.projectTradeId, ptDemo); assert.equal(d.status, 'Pending');
  assert.equal(d.priceNote, `Revenue Change starts at the suggested price for the crew hours, worked out from ${NAME}, last changed Dec 24, 2026. It is a suggestion: change it to the price agreed with the GC.`);
  assert.deepEqual(d.pricing.rows.map((r) => r.amount), [null, 250, 62.5, null, 313]); assert.match(d.pricing.notIncluded[0], /add them to the price: 2 boxes Dump bags\./);
  assert.ok(d.pricing.notes.some((n) => /^The GC did not sign this ticket, so the night work is the supervisor's word only/.test(n)), 'the ticket was saved Not Signed: the night tick is flagged');
  // a slow SharePoint: the form does not wait for the sheet; Revenue Change starts empty with the reason
  const t0 = Date.now(), slow = await xw.prefill(pid, k.id, { book: new Promise(() => {}), waitMs: 60 }); assert.ok(Date.now() - t0 < 3000);
  assert.equal(slow.amount, null); assert.equal(slow.priceNote, 'Revenue Change starts empty: The estimating sheet took too long to read from SharePoint, so no price was worked out. Open the ticket again in a minute to see it. Type the price agreed with the GC.');
  // the crew's answers: the ticket and the list, before and after the change order
  const crew = async () => { noPrices((await call('GET', `/api/clock/tickets/${k.id}`, null, samC)).body); noPrices((await call('GET', '/api/clock/tickets', null, samC)).body); };
  await crew();
  assert.ok([401, 403].includes((await call('GET', `${u}/${k.id}`, null, est)).status), 'a role that does not create change orders is not shown the suggestion');
  assert.ok([401, 403].includes((await call('GET', `${u}/${k.id}`, null, samC)).status));
  // the PDF: the night work is on it, no price, rate or suggestion is
  const page = async () => { const pdf = await file(`${u}/${k.id}/pdf`, office); assert.equal(pdf.status, 200); const t = pdfText(pdf.bytes);
    if (t !== null) { const s = t.replace(/\s+/g, ' '); assert.ok(s.includes('Night Or After Hours')); assert.ok(s.includes('does not show or set a price')); assert.doesNotMatch(s, /\$|31\.25|313|62\.5|Suggested|crew-day|Overhead|Estimating v9/); } };
  await page();
  // the office changes the suggestion; the change order is created at what was entered, and how the price was suggested is kept
  const user = (await q(`SELECT id, name, email, role FROM app_users WHERE email='office@x.net'`))[0];
  const co = await xw.createChangeOrder(user, pid, k.id, { number: 'CO-21', projectTradeId: ptDemo, description: d.description, amount: 400 }, { book: b });
  const p = (await call('GET', `/api/projects/${pid}`, null, office)).body.changeOrders.find((c) => c.id === co.id); assert.equal(p.amount, 400); assert.equal(p.status, 'Pending');
  const after = (await call('GET', `${u}/${k.id}`, null, office)).body, kept = after.priceBasis;
  assert.equal(kept.suggested, 313); assert.equal(kept.entered, 400); assert.equal(kept.sheet.name, NAME); assert.equal(kept.night, true); assert.equal(kept.by, 'office@x.net');
  assert.match(kept.text, /Demolition: \$1,000 per crew-day ÷ \(4 people × 8 hours\) = \$31\.25 per hour/); assert.match(kept.text, /Suggested price: \$313\./); assert.deepEqual(kept.rows.map((r) => r.amount), [null, 250, 62.5, null, 313]);
  await crew(); await page();
  // through the platform with SharePoint not connected, the reason is what is kept
  const k2 = (await call('POST', u, { request: 'Remove the shelving in the stock room.', askedByName: 'Pat Q. Example', askedByCompany: 'Sample Builders', labor: [{ tradeId: tDemo, people: 1, hours: 2 }] }, office)).body; assert.equal(k2.night, false);
  assert.equal((await call('POST', `${u}/${k2.id}/not-signed`, { reason: 'Not on site.', version: k2.version }, office)).status, 200);
  assert.equal((await call('POST', `${u}/${k2.id}/change-order`, { number: 'CO-22', projectTradeId: ptDemo, description: 'Shelving removal', amount: '' }, office)).status, 400, 'with no suggestion the office must type the price');
  assert.equal((await call('POST', `${u}/${k2.id}/change-order`, { number: 'CO-22', projectTradeId: ptDemo, description: 'Shelving removal', amount: 150 }, office)).status, 200);
  const kept2 = (await call('GET', `${u}/${k2.id}`, null, office)).body.priceBasis; assert.equal(kept2.suggested, null); assert.equal(kept2.entered, 150); assert.match(kept2.reasons[0], /SharePoint is not connected/);
});

test('a ticket saved from a page loaded before the night tick existed keeps its tick; a tick that is not yes or no is refused', async () => {
  const body = { projectId: pid, request: 'Move the sample racks.', askedByName: 'Pat Q. Example', askedByCompany: 'Sample Builders', labor: [{ tradeId: tDemo, people: 1, hours: 1 }] };
  const k = (await call('POST', '/api/clock/tickets', { ...body, night: true }, samC)).body; assert.equal(k.night, true);
  const old = await call('PUT', `/api/clock/tickets/${k.id}`, { ...body, request: 'Move the sample racks to the back.' }, samC); assert.equal(old.status, 200, JSON.stringify(old.body));   // no night sent at all
  assert.equal(old.body.night, true); assert.equal(old.body.request, 'Move the sample racks to the back.');
  assert.equal((await call('PUT', `/api/clock/tickets/${k.id}`, { ...body, night: false }, samC)).body.night, false);   // unticked on purpose: saved
  assert.equal((await call('PUT', `/api/clock/tickets/${k.id}`, { ...body, night: 'yes' }, samC)).status, 400);
  assert.equal((await call('DELETE', `/api/clock/tickets/${k.id}`, null, samC)).status, 200);
});

test('minimum ticket and trip charge: only the owner sets it, per trade, checked; the form starts at it, the basis records it, the crew and the PDF never see it', async () => {
  const S = '/api/settings/ticket-minimums', u = `/api/projects/${pid}/extra-work`, b = await bookOf();
  // nothing is set until the owner types it; every trade on the Trades list is offered
  const tPaint = (await call('POST', '/api/admin/trades', { name: 'Painting' }, office)).body.id;
  const first = await call('GET', S, null, owner); assert.equal(first.status, 200); assert.deepEqual(first.body.trades.map((t) => [t.name, t.amount]), [['Demolition', null], ['Painting', null]]); assert.equal(first.body.setAt, null);
  assert.equal((await q(`SELECT count(*)::int AS n FROM app_settings WHERE key='ticket_minimums'`))[0].n, 0, 'no amount comes with the platform');
  // who: a stranger and the crew are refused; the office and an estimator neither read nor set it; only the owner sets it
  for (const m of ['GET', 'PUT']) { assert.equal((await call(m, S, m === 'PUT' ? { amounts: { [tDemo]: 180 } } : null)).status, 401); for (const who of [samC, office, est]) assert.ok([401, 403].includes((await call(m, S, m === 'PUT' ? { amounts: { [tDemo]: 180 } } : null, who)).status)); }
  assert.equal((await q(`SELECT count(*)::int AS n FROM app_settings WHERE key='ticket_minimums'`))[0].n, 0);
  // checked: not negative, at most two decimals, not above the limit, a number, a trade on the list
  const put = (amounts) => call('PUT', S, { amounts }, owner);
  for (const [bad, re] of [[{ [tDemo]: -1 }, /cannot be negative/], [{ [tDemo]: '180.555' }, /at most two decimals/], [{ [tDemo]: first.body.max + 0.01 }, /cannot be more than \$100,000/], [{ [tDemo]: 'lots' }, /valid amount/], [{ [tDemo]: true }, /must be a dollar amount/], [{ [sam.id]: 180 }, /no longer on the Trades list/]]) { const r = await put(bad); assert.equal(r.status, 400, JSON.stringify(bad)); assert.match(r.body.error, re); assert.match(r.body.error, /Minimum Ticket \/ Trip Charge for Demolition|Trades list/); }
  assert.equal((await call('PUT', S, { amounts: [180] }, owner)).status, 400); assert.equal((await call('PUT', S, {}, owner)).status, 400);
  const saved = await put({ [tDemo]: '180.50', [tPaint]: '' }); assert.equal(saved.status, 200); assert.deepEqual(saved.body.trades.map((t) => [t.name, t.amount]), [['Demolition', 180.5], ['Painting', null]]); assert.equal(saved.body.setBy, 'owner@x.net'); assert.ok(saved.body.setAt);
  // a trade that is not sent keeps its amount; 0 or an empty box takes a minimum away
  assert.deepEqual((await put({ [tPaint]: 95 })).body.trades.map((t) => t.amount), [180.5, 95]); assert.deepEqual((await put({ [tPaint]: 0 })).body.trades.map((t) => t.amount), [180.5, null]);
  // a small ticket: 1 person × 2 hours × $31.25 = $62.50, rounded up to $63, below the minimum
  const k = (await call('POST', u, { request: 'Take down one shelf bracket at the front.', askedByName: 'Pat Q. Example', askedByCompany: 'Sample Builders', labor: [{ tradeId: tDemo, people: 1, hours: 2 }] }, office)).body;
  assert.equal((await call('POST', `${u}/${k.id}/not-signed`, { reason: 'Not on site.', version: k.version }, office)).status, 200);
  const d = await xw.prefill(pid, k.id, { book: b }); assert.equal(d.amount, 180.5); assert.equal(d.pricing.minimum.applied, true); assert.equal(d.pricing.minimum.worked, 63);
  assert.equal(d.priceNote, `Revenue Change starts at the Minimum Ticket / Trip Charge of $180.50 (Demolition): the crew hours work out to $63 from ${NAME}, last changed Dec 24, 2026, which is below it. It is a suggestion: change it to the price agreed with the GC.`);
  // with SharePoint not connected (this test run) the Demolition hours cannot be priced: the box stays empty and the minimum is named
  const d0 = (await call('GET', `${u}/${k.id}`, null, office)).body.changeOrderDraft; assert.equal(d0.amount, null); assert.ok(d0.pricing.notes.some((n) => /^The Minimum Ticket \/ Trip Charge is \$180\.50 for Demolition\. It was not filled in/.test(n)));
  // a trade the sheet does not price by the hour: the form says the minimum is a starting figure
  await put({ [tPaint]: 95 });
  const kp = (await call('POST', u, { request: 'Touch up the wall behind the new shelf.', askedByName: 'Pat Q. Example', askedByCompany: 'Sample Builders', labor: [{ tradeId: tPaint, people: 1, hours: 3 }] }, office)).body;
  assert.equal((await call('POST', `${u}/${kp.id}/not-signed`, { reason: 'Not on site.', version: kp.version }, office)).status, 200);
  const dp = (await call('GET', `${u}/${kp.id}`, null, office)).body.changeOrderDraft; assert.equal(dp.amount, 95);
  assert.equal(dp.priceNote, 'Revenue Change starts at the Minimum Ticket / Trip Charge of $95 (Painting). It is a starting figure: the estimating sheet does not price this labor by the hour, so price the hours on the ticket yourself and change it to the price agreed with the GC if that is more.');
  // still a suggestion: the office enters another price, and the basis kept with the ticket records the minimum and its amount
  const user = (await q(`SELECT id, name, email, role FROM app_users WHERE email='office@x.net'`))[0];
  await xw.createChangeOrder(user, pid, k.id, { number: 'CO-31', projectTradeId: ptDemo, description: d.description, amount: 240 }, { book: b });
  const kept = (await call('GET', `${u}/${k.id}`, null, office)).body.priceBasis; assert.equal(kept.entered, 240); assert.equal(kept.suggested, 180.5); assert.deepEqual(kept.minimum, { amount: 180.5, trade: 'Demolition', applied: true, starting: false, worked: 63 });
  assert.match(kept.text, /Minimum Ticket \/ Trip Charge \(Demolition\): the crew hours work out to \$63, which is below it = \$180\.50/);
  // nothing about it reaches the crew or the ticket's PDF
  noPrices((await call('GET', '/api/clock/tickets', null, samC)).body);
  const pdf = await file(`${u}/${k.id}/pdf`, office), t = pdfText(pdf.bytes); assert.equal(pdf.status, 200); if (t !== null) assert.doesNotMatch(t.replace(/\s+/g, ' '), /\$|180\.5|Minimum Ticket|Trip Charge/);
  // an archived trade is listed only while it holds an amount
  await q('UPDATE trades SET archived=true WHERE id=$1', [tPaint]); assert.deepEqual((await call('GET', S, null, owner)).body.trades.map((x) => [x.name, x.archived]), [['Demolition', false], ['Painting', true]]);
  await put({ [tPaint]: '' }); assert.deepEqual((await call('GET', S, null, owner)).body.trades.map((x) => x.name), ['Demolition']);
});
