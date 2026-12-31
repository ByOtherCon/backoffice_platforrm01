// The business days of the daily alert email: Monday to Friday, never a United States bank holiday (the Federal Reserve's list and its
// observance rule), worked out for any year. Pure rules: no database and no clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bankHoliday, isBankBusinessDay, bankBusinessDayOnOrAfter, nextBankBusinessDay } from '../src/lib/workflow.ts';

const holidaysOf = (year) => { const out = {}; for (let d = new Date(Date.UTC(year, 0, 1)); d.getUTCFullYear() === year; d.setUTCDate(d.getUTCDate() + 1)) { const s = d.toISOString().slice(0, 10), h = bankHoliday(s); if (h) out[s] = h; } return out; };

test('the fixed-date holidays, every year', () => {
  for (const y of [2025, 2026, 2027, 2028, 2031, 2040]) {
    assert.equal(bankHoliday(`${y}-01-01`), "New Year's Day"); assert.equal(bankHoliday(`${y}-06-19`), 'Juneteenth'); assert.equal(bankHoliday(`${y}-07-04`), 'Independence Day');
    assert.equal(bankHoliday(`${y}-11-11`), 'Veterans Day'); assert.equal(bankHoliday(`${y}-12-25`), 'Christmas Day');
  }
});

test('the floating holidays fall on the right Monday or Thursday across several years', () => {
  // [Martin Luther King Jr. Day, Presidents Day, Memorial Day, Labor Day, Columbus Day, Thanksgiving Day]
  const known = { 2025: ['01-20', '02-17', '05-26', '09-01', '10-13', '11-27'], 2026: ['01-19', '02-16', '05-25', '09-07', '10-12', '11-26'], 2027: ['01-18', '02-15', '05-31', '09-06', '10-11', '11-25'],
    2028: ['01-17', '02-21', '05-29', '09-04', '10-09', '11-23'], 2029: ['01-15', '02-19', '05-28', '09-03', '10-08', '11-22'], 2030: ['01-21', '02-18', '05-27', '09-02', '10-14', '11-28'] };
  const names = ['Martin Luther King Jr. Day', 'Presidents Day', 'Memorial Day', 'Labor Day', 'Columbus Day', 'Thanksgiving Day'];
  for (const [y, days] of Object.entries(known)) days.forEach((d, i) => assert.equal(bankHoliday(`${y}-${d}`), names[i], `${y}-${d}`));
  // the Monday before and after each is an ordinary day, and so is the day after Thanksgiving
  for (const d of ['2027-01-11', '2027-01-25', '2027-05-24', '2027-09-13', '2027-10-04', '2027-10-18', '2027-11-18', '2027-11-26', '2030-05-20']) assert.equal(bankHoliday(d), null, d);
});

test('a holiday on a Sunday is kept on the Monday; a holiday on a Saturday is not moved to the Friday', () => {
  assert.equal(bankHoliday('2027-07-04'), 'Independence Day'); assert.equal(bankHoliday('2027-07-05'), 'Independence Day (observed)'); assert.equal(isBankBusinessDay('2027-07-05'), false);   // July 4, 2027 is a Sunday
  assert.equal(bankHoliday('2028-01-01'), "New Year's Day"); assert.equal(bankHoliday('2027-12-31'), null); assert.equal(isBankBusinessDay('2027-12-31'), true); assert.equal(isBankBusinessDay('2028-01-03'), true);   // January 1, 2028 is a Saturday: Friday and Monday are both business days
  assert.equal(bankHoliday('2027-06-21'), null); assert.equal(isBankBusinessDay('2027-06-18'), true);   // Juneteenth 2027 is a Saturday
  assert.equal(bankHoliday('2028-11-13'), null); assert.equal(isBankBusinessDay('2028-11-10'), true);   // Veterans Day 2028 is a Saturday
  assert.equal(bankHoliday('2033-12-26'), 'Christmas Day (observed)'); assert.equal(bankHoliday('2034-01-02'), "New Year's Day (observed)");   // Sundays
  assert.equal(bankHoliday('2032-06-21'), null); assert.equal(bankHoliday('2033-06-20'), 'Juneteenth (observed)');   // Juneteenth 2032 is a Saturday, 2033 a Sunday
});

test('each year has the eleven holidays, plus one observed Monday for each that falls on a Sunday', () => {
  assert.equal(Object.keys(holidaysOf(2026)).length, 11); assert.equal(Object.keys(holidaysOf(2030)).length, 11);
  assert.deepEqual(Object.entries(holidaysOf(2027)).filter(([, h]) => /observed/.test(h)), [['2027-07-05', 'Independence Day (observed)']]); assert.equal(Object.keys(holidaysOf(2027)).length, 12);
  assert.deepEqual(Object.keys(holidaysOf(2026)), ['2026-01-01', '2026-01-19', '2026-02-16', '2026-05-25', '2026-06-19', '2026-07-04', '2026-09-07', '2026-10-12', '2026-11-11', '2026-11-26', '2026-12-25']);
});

test('business days: weekends and holidays are skipped to the next working day', () => {
  assert.equal(isBankBusinessDay('2027-01-04'), true); assert.equal(isBankBusinessDay('2027-01-02'), false); assert.equal(isBankBusinessDay('2027-01-01'), false);
  assert.equal(bankBusinessDayOnOrAfter('2027-01-01'), '2027-01-04');   // New Year's Day on a Friday, then the weekend
  assert.equal(nextBankBusinessDay('2026-11-25'), '2026-11-27');        // the day after Thanksgiving is a business day
  assert.equal(nextBankBusinessDay('2027-01-15'), '2027-01-19');        // Friday, the weekend, Martin Luther King Jr. Day, then Tuesday
  assert.equal(bankBusinessDayOnOrAfter('2027-01-06'), '2027-01-06'); assert.equal(nextBankBusinessDay('2027-07-02'), '2027-07-06');   // over a Sunday holiday kept on the Monday
});
