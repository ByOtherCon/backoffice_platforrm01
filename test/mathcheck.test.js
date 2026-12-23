import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arithmetic, sheetRates, sheetNumbers, checkNote } from '../server/mathCheck.js';

const L = (description, quantity, unit, rate, amount, source = '') => ({ description, quantity, unit, rate, amount, source });
const trade = (title, total, lines) => ({ title, total, method: { basis: '', lines } });

test('the math check: quantity × rate on every line, and the lines against the price (whole dollars, rounded up)', () => {
  const good = trade('DEMOLITION', 3600, [L('ACT ceiling removal', 2400, 'SF', 1.25, 3000), L('Lift', 1, 'WK', 500, 500), L('Signs', 5, 'EA', 20, 100)]);
  assert.deepEqual(arithmetic([good]), []);
  const bad = trade('DEMOLITION', 3800, [L('ACT ceiling removal', 2400, 'SF', 1.25, 3200), L('Lift', 1, 'WK', 500, 500)]);
  assert.deepEqual(arithmetic([bad]).map((p) => p.message), ['ACT ceiling removal: 2,400 × $1.25 = $3,000, but the line says $3,200.', 'The lines add up to $3,700, but the price is $3,800.']);
  // a percentage line, a line with no amount (worked out), a subtotal line (not counted twice), cents rounded up to the next dollar
  const pctT = trade('FRAMING', 1050, [L('Studs', 100, 'LF', 9.995, null), L('Subtotal', null, '', null, 999.5), L('Overhead & Insurance', 999.5, '%', 5, 49.98)]);
  assert.deepEqual(arithmetic([pctT]), []);
  assert.equal(arithmetic([trade('PAINT', 1000, [L('Walls', 1000, 'SF', 1, 1000)]), trade('ACT', null, [L('Labor', 10, 'SF', 3.5, 35)]), trade('X', 500, [])]).length, 0);   // no price yet, or no lines: nothing to check
});

test('the math check: a rate said to come from the estimating sheet must be on the sheet; live, quoted and allowance lines are not checked', () => {
  const sheet = 'Labor Rate\n$1,500/Day\nACT\t3.50/sq ft\nGauge\t3-5/8"\n20\t1.705\nMaterial Procurement Add On\n0.1\nPlywood\t75';
  const nums = sheetNumbers(sheet); assert.ok(nums.has(1500) && nums.has(3.5) && nums.has(1.705) && nums.has(10) && nums.has(78.75));   // 10% either way; FRT plywood +5%
  const t = trade('FRAMING', 0, [L('Crew', 2, 'DAY', 1500, 3000, 'Sheet: Demolition labor rate'), L('ACT labor', 100, 'SF', 3.5, 350, 'Estimating sheet v2.3'), L('Studs 20ga 3-5/8"', 100, 'LF', 1.71, 171, 'Sheet: Metal Framing E8'),
    L('Studs 18ga', 100, 'LF', 2.95, 295, 'Sheet: Metal Framing'), L('Grid', 100, 'SF', 2.1, 210, 'Live price (sheet says live)'), L('Fixtures', 2, 'EA', 640, 1280, 'Vendor quote'), L('Procurement', 1000, '%', 10, 100, 'Sheet: Metal Framing add on')]);
  assert.deepEqual(sheetRates([t], sheet).map((p) => p.message), ['Studs 18ga: the rate $2.95 is not on the estimating sheet (the line says "Sheet: Metal Framing").']);
  assert.deepEqual(sheetRates([t], ''), []);   // no sheet in use: nothing to compare with
  assert.equal(checkNote([]), ''); assert.match(checkNote([{ trade: 'FRAMING', message: 'x.' }]), /^ The platform checked the math and found 1 problem: FRAMING: x\. Correct them and send preview_proposal again/);
});
