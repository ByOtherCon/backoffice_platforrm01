// The suggested price for the crew hours on an extra work ticket, for the office's Create Change Order form. It follows the estimating
// sheet the Price Calculator uses, and nothing else: the trade's own labor price by time (a crew day rate, turned into a price per hour
// only with the crew size and the hours in a day that the sheet itself writes beside it), then the rules on OVERALL RULES exactly as the
// calculator applies them (finish() in common.js): the night/after-hours differential on labor only when the ticket says the work was at
// night, Overhead & Insurance unless the sheet prices the trade at cost, and the trade's total rounded up to whole dollars.
// Nothing is built in and nothing is guessed. A trade whose tab prices labor by quantity (per square foot, linear foot or item), a crew
// day rate with no crew size or hours beside it, a rule missing from the sheet, or a sheet that cannot be read each leave the price
// empty with the exact reason. Materials on a ticket have no price on the sheet, so they are listed for the office to add.
// Materials have a price only when the office types one on the form (ticket.materialsAmount); it is added as its own line.
// The Minimum Ticket / Trip Charge is the one figure that does not come from the sheet or the form: the owner types it per trade in
// Admin, AI Estimating, and it is handed in with the ticket (ticket.minimums). One amount is used per ticket, the highest among the
// ticket's trades that have one, and it does two things (public/tickettotal.js, the same arithmetic the form shows):
//   Trip Charge    : when Add Trip Charge is ticked (it starts ticked on a ticket that says Return Trip To The Job), the amount is
//                    ADDED as its own line on top of labor and materials.
//   Minimum Ticket : the total of labor, materials and the trip charge never starts below the amount. A trip charge already equals it,
//                    so the two never stack into double the amount.
// A ticket whose trades the sheet does not price by the hour gets a starting figure, said as one: materials and the trip charge, raised
// to the minimum, with the hours listed for the office to price. When the hours should have been priced and could not be (the sheet
// was not read, a rate cell is unclear), the box stays empty as before and the amount is only named: a real price may be far above it.
// Office only: this is called from the project's change order routes, never from the Time Clock, and never reaches the ticket's PDF.
import { TRADES, overheadOf, noBook } from './index.js';
import { readRates, grab, num } from './sheet.js';
import { COMMON_RATES, line, finish, fmt, usd, rateText, r2 } from './common.js';
import { ticketTotal, MIN_LABEL, MIN_SOURCE, TRIP_WHEN } from '../../public/tickettotal.js';
export { MIN_LABEL, MIN_SOURCE, TRIP_WHEN };

// the crew behind a day rate, in the sheet's own words: "4 men × 8 hrs", "4-man crew", "8-hour day"; and an hourly figure written beside it
const PEOPLE = /(\d+)\s*-?\s*(?:men|man|people|person|workers?)\b/i, HOURS = /(\d+(?:\.\d+)?)\s*-?\s*(?:hrs?|hours?)\b/i, PER_HOUR = /\$\s?(\d[\d,]*(?:\.\d+)?)\s*\/\s*(?:hr|hour)\b/i;
// every different number the cell writes for a crew size or for hours: more than one, and the price per hour would be a guess
const every = (text, re) => [...new Set([...String(text ?? '').matchAll(new RegExp(re.source, 'gi'))].map((m) => num(m[1])))];
const DAY_RATE = /\$\s?(\d[\d,]*(?:\.\d+)?)\s*(?:\/|per)\s*(?:crew-?\s?)?day\b/i;
const tradeFor = (name) => TRADES.find((t) => t.matches.test(String(name || ''))) || null;
const people = (n) => `${fmt(n)} ${n === 1 ? 'person' : 'people'}`;
const changed = (iso) => { const d = iso ? new Date(iso) : null; return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' }) : null; };
export const NOT_IN = 'Lifts, rentals, hotel nights and the estimating sheet\'s own minimum charge for a trade are not in it.';

// book: { wb, connected, chosen, problems } as workbookInUse() gives it; { wb: null, reason } when the read itself failed, with why.
// ticket: { labor: [{ tradeId, trade, people, hours }], materials, night, signed, minimums: { tradeId: dollars }, returnTrip, tripCharge, materialsAmount }.
// signed: false when the GC did not sign the ticket (saved Not Signed); the night work and the return trip are then the supervisor's word only, and are said so.
// returnTrip: the ticket says we came back to the job. tripCharge: Add Trip Charge on the form (when not sent, it follows returnTrip). materialsAmount: dollars typed by the office, or none.
// Returns { suggested (dollars, or null), sheet, sheetLine, rows: [{ text, amount, source, total }], reasons, notes, notIncluded, night, labor, materials, trip, minimum, parts, text }.
// labor: what the priced hours came to (null when none were); materials: the dollars typed; trip: { amount, trade } when the trip charge was added, else null.
// minimum: null when no trade on the ticket has an amount; else { amount, trade, applied (it raised the total), starting, worked (the total before it) }.
// parts: what the form needs to show the total again as the office types (see public/tickettotal.js); parts.headRows and parts.headNotes count the lines that come before the total's own.
// rows are the working, line by line; text is the same as plain words, kept with the ticket when the change order is created.
export function ticketPrice(book, ticket) {
  const wb = book?.wb ?? null, labor = ticket.labor || [], materials = ticket.materials || [], night = !!ticket.night;
  // one amount for the whole ticket: the highest among the ticket's trades that have one
  const mins = ticket.minimums || {}, floor = labor.reduce((best, l) => { const a = Number(mins[l.tradeId]); return a > 0 && (!best || a > best.amount) ? { amount: a, trade: l.trade } : best; }, null);
  const hoursOf = (l) => `${l.trade}: ${people(l.people)} × ${fmt(l.hours)} hours each = ${fmt(r2(l.people * l.hours))} hours`, tradesOf = (ls) => [...new Set(ls.map((l) => l.trade))].join(', ');
  // o.suggested: what every trade's hours came to, or null; o.sum: what the priced hours came to; o.byHand: the lines of trades the sheet does not price by the hour; o.failed: hours that should have been priced were not
  const out = ({ sum = 0, byHand = [], failed = false, ...o }) => {
    const mode = o.suggested !== null ? 'priced' : byHand.length && !failed ? 'starting' : 'none';
    const parts = { mode, labor: mode === 'priced' ? o.suggested : sum, amount: floor?.amount ?? null, trade: floor?.trade ?? null, trades: tradesOf(labor), byHand: tradesOf(byHand), hours: byHand.map(hoursOf).join('; '), night, returnTrip: !!ticket.returnTrip, signed: ticket.signed !== false,
      materialsList: materials.length ? materials.map((m) => `${m.quantity} ${m.unit} ${m.description}`).join('; ') : null, headRows: o.rows.length, headNotes: o.notes.length };
    const t = ticketTotal(parts, { materials: ticket.materialsAmount, trip: ticket.tripCharge ?? !!ticket.returnTrip });
    const suggested = t.suggested, rows = [...o.rows, ...t.rows], notes = [...o.notes, ...t.notes], notIncluded = [...t.notIncluded, NOT_IN], reason = suggested === null ? o.reasons.join(' ') : null;
    const text = [o.sheetLine ? `Estimating sheet: ${o.sheetLine}.` : null, ...rows.map((r) => `${r.text}${r.amount === null || r.amount === undefined ? '' : ` = ${usd(r.amount)}`}`), ...(suggested === null ? [] : o.reasons.map((r) => `Not priced: ${r}`)), ...notes, suggested === null ? `No price was suggested: ${reason}` : `Suggested price: ${usd(suggested)}.`, ...notIncluded.map((n) => `Not in the price: ${n}`)].filter(Boolean).join('\n');
    return { ...o, suggested, rows, notes, reason, notIncluded, night, labor: t.labor, materials: t.materials, trip: t.trip, minimum: t.minimum, parts, text }; };
  // SharePoint is connected but the sheet did not come: the reason is what the read itself reported (the folder could not be read, the file could not be downloaded)
  const problems = book?.connected && Array.isArray(book.problems) ? book.problems.filter(Boolean).map(String) : [];
  const rows = [], reasons = [], notes = [], groups = [], byHand = [];
  // the ticket's lines by the calculator's trade, in the order written ("Drywall" and "Framing" are one trade on the sheet)
  for (const l of labor) { const t = tradeFor(l.trade), total = r2(l.people * l.hours);
    if (!t) { reasons.push(`${l.trade}: the estimating sheet has no tab for this trade, so its ${fmt(total)} hours are not priced.`); byHand.push(l); continue; }
    let g = groups.find((x) => x.t === t); if (!g) groups.push(g = { t, labor: [] }); g.labor.push({ ...l, total }); }
  // No sheet. That matters only when a trade on the ticket is priced from it: a ticket of trades the sheet never prices by the hour
  // still gets its starting figure (materials, the trip charge, the minimum).
  if (!wb && !(labor.length && groups.every((g) => !g.t.crewDay))) return out({ suggested: null, sheet: null, sheetLine: null, rows: [], reasons: [book?.reason ? String(book.reason) : problems.length ? `${problems.join(' ')} So no price was worked out. Try again in a minute.` : noBook(book?.chosen ?? null, !!book?.connected)], notes: [], failed: true });
  const where = wb ? wb.name.replace(/\.xlsx$/i, '') : null, when = wb ? changed(wb.modified) : null, sheet = wb ? { name: wb.name, version: wb.version, modified: wb.modified ?? null } : null, sheetLine = wb ? `${wb.name}${when ? `, last changed ${when}` : ''}` : null;
  const common = wb ? readRates(wb, COMMON_RATES) : null;
  if (!labor.length) reasons.push('The ticket has no crew hours to price.');
  let sum = 0;
  for (const { t, labor: ls } of groups) {
    const names = [...new Set(ls.map((l) => l.trade))].join(', '), hours = fmt(r2(ls.reduce((n, l) => n + l.total, 0)));
    if (!t.crewDay) { reasons.push(`${names}: the ${t.sheet} tab prices labor by the amount of work (per square foot, linear foot or item), not by the hour or the day, so the ${hours} hours are not priced.`); byHand.push(...ls); continue; }
    let cd = null; try { cd = t.crewDay(wb); } catch { cd = null; }
    if (!cd || cd.rate === null || !(cd.rate > 0)) { reasons.push(`${names}: the crew day rate was not found on the ${t.sheet} tab of ${where}, so the ${hours} hours are not priced.`); continue; }
    const crew = grab(cd.text, PEOPLE), day = grab(cd.text, HOURS), crews = every(cd.text, PEOPLE), days = every(cd.text, HOURS), dayRate = grab(cd.text, DAY_RATE);
    if (crews.length > 1 || days.length > 1) { reasons.push(`${names}: the ${t.sheet} tab (${cd.label}) writes more than one ${crews.length > 1 && days.length > 1 ? 'crew size and more than one number of hours' : crews.length > 1 ? 'crew size' : 'number of hours'} beside its crew day rate, so a price per hour cannot be worked out with certainty and the ${hours} hours are not priced. Write one crew size and one number of hours in a day beside that rate on the sheet.`); continue; }
    if (dayRate !== null && Math.abs(dayRate - cd.rate) > 0.005) { reasons.push(`${names}: the ${t.sheet} tab (${cd.label}) writes ${usd(dayRate)} per day, but the first number in that cell is ${fmt(cd.rate)}, so the crew day rate cannot be read with certainty and the ${hours} hours are not priced. Write the day rate first in that cell.`); continue; }
    if (!(crew > 0) || !(day > 0)) { reasons.push(`${names}: the ${t.sheet} tab gives ${usd(cd.rate)} per crew-day (${cd.label}) but does not say ${!(crew > 0) && !(day > 0) ? 'how many people and how many hours make that day' : !(crew > 0) ? 'how many people are in the crew' : 'how many hours are in that day'}, so a price per hour cannot be worked out and the ${hours} hours are not priced. Write the crew size and the hours in a day beside that rate on the sheet and it will be priced.`); continue; }
    const perHour = cd.rate / (crew * day), src = `${where}: ${t.sheet}`, written = grab(cd.text, PER_HOUR);
    // an hourly figure written beside the day rate that does not agree with it: the sheet says two things, so no price is offered
    if (written !== null && Math.abs(written - perHour) > 0.005) { reasons.push(`${names}: the ${t.sheet} tab (${cd.label}) gives ${usd(cd.rate)} per crew-day for ${people(crew)} × ${fmt(day)} hours, which is ${rateText(perHour)} per hour, but also writes ${rateText(written)} per hour. The two do not agree, so the ${hours} hours are not priced. Correct the sheet.`); continue; }
    rows.push({ text: `${t.sheet}: ${usd(cd.rate)} per crew-day ÷ (${people(crew)} × ${fmt(day)} hours) = ${rateText(perHour)} per hour`, amount: null, source: `${src}, ${cd.label}` });
    const oi = overheadOf(t, common.v.oiExcept);
    // the same finish as the calculator; the plan-note flag does not apply (the night work is written on the ticket the GC signed)
    const done = finish(ls.map((l) => line('Labor', `${l.trade}: ${people(l.people)} × ${fmt(l.hours)} hours each`, l.total, 'hour', perHour, src)), { r: common.v, job: { nightNote: 'ticket' }, overhead: oi, night, where });
    for (const l of done.lines) rows.push(l.unit === '%' ? { text: `${l.description}: ${l.rate === null ? 'percent not found on the sheet' : `${fmt(l.rate)}%`} of ${usd(l.quantity)}`, amount: l.amount, source: l.source }
      : { text: `${l.description} = ${fmt(l.quantity)} hours × ${rateText(l.rate)}`, amount: l.amount, source: l.source });
    if (!oi) rows.push({ text: `No Overhead & Insurance on ${t.sheet}: the sheet prices it at cost`, amount: null, source: `${where}: OVERALL RULES` });
    const open = done.lines.filter((l) => l.amount === null).map((l) => l.description.split(' (')[0]);
    if (open.length) { reasons.push(`${names}: the percent for ${open.join(' and ')} was not found on OVERALL RULES of ${where}, so the price cannot be finished.`); continue; }
    rows.push({ text: `${t.sheet} total, rounded up to whole dollars as the Price Calculator does`, amount: done.total, source: src, total: true }); sum += done.total;
    // The trade's own minimum charge on the sheet (a number of crew-days) is for a whole estimate. It is not applied to a ticket, and a
    // suggestion below it says so with the amount, so the office decides.
    let minDays = null; try { minDays = (t.rates || []).some((s) => s.key === 'minDays') ? readRates(wb, t.rates).v.minDays : null; } catch { minDays = null; }
    if (minDays > 0 && done.total < minDays * cd.rate) notes.push(`The ${t.sheet} tab has a minimum charge of ${fmt(minDays)} crew-day${minDays === 1 ? '' : 's'} (${usd(minDays * cd.rate)}); the hours on this ticket come to ${usd(done.total)} and that minimum is not applied.`);
  }
  if (night && rows.length) notes.push(ticket.signed === false ? 'The GC did not sign this ticket, so the night work is the supervisor\'s word only: confirm it before charging the differential. The sheet\'s night/after-hours differential is in the suggestion, on labor only.'
    : 'The ticket says the work was done at night or after hours, so the sheet\'s night/after-hours differential is added, on labor only.');
  // hours that should have been priced and were not: every reason beyond "the sheet does not price this trade by the hour"
  const soft = byHand.filter((l) => !tradeFor(l.trade)).length + groups.filter((g) => !g.t.crewDay).length;
  return out({ suggested: groups.length && !reasons.length ? sum : null, sheet, sheetLine, rows, reasons, notes, sum, byHand, failed: reasons.length > soft });
}
