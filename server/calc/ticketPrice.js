// The suggested price for the crew hours on an extra work ticket, for the office's Create Change Order form. It follows the estimating
// sheet the Price Calculator uses, and nothing else: the trade's own labor price by time (a crew day rate, turned into a price per hour
// only with the crew size and the hours in a day that the sheet itself writes beside it), then the rules on OVERALL RULES exactly as the
// calculator applies them (finish() in common.js): the night/after-hours differential on labor only when the ticket says the work was at
// night, Overhead & Insurance unless the sheet prices the trade at cost, and the trade's total rounded up to whole dollars.
// Nothing is built in and nothing is guessed. A trade whose tab prices labor by quantity (per square foot, linear foot or item), a crew
// day rate with no crew size or hours beside it, a rule missing from the sheet, or a sheet that cannot be read each leave the price
// empty with the exact reason. Materials on a ticket have no price on the sheet, so they are listed for the office to add.
// Office only: this is called from the project's change order routes, never from the Time Clock, and never reaches the ticket's PDF.
import { TRADES, overheadOf, noBook } from './index.js';
import { readRates, grab, num } from './sheet.js';
import { COMMON_RATES, line, finish, fmt, usd, rateText, r2 } from './common.js';

// the crew behind a day rate, in the sheet's own words: "4 men × 8 hrs", "4-man crew", "8-hour day"; and an hourly figure written beside it
const PEOPLE = /(\d+)\s*-?\s*(?:men|man|people|person|workers?)\b/i, HOURS = /(\d+(?:\.\d+)?)\s*-?\s*(?:hrs?|hours?)\b/i, PER_HOUR = /\$\s?(\d[\d,]*(?:\.\d+)?)\s*\/\s*(?:hr|hour)\b/i;
// every different number the cell writes for a crew size or for hours: more than one, and the price per hour would be a guess
const every = (text, re) => [...new Set([...String(text ?? '').matchAll(new RegExp(re.source, 'gi'))].map((m) => num(m[1])))];
const DAY_RATE = /\$\s?(\d[\d,]*(?:\.\d+)?)\s*(?:\/|per)\s*(?:crew-?\s?)?day\b/i;
const tradeFor = (name) => TRADES.find((t) => t.matches.test(String(name || ''))) || null;
const people = (n) => `${fmt(n)} ${n === 1 ? 'person' : 'people'}`;
const changed = (iso) => { const d = iso ? new Date(iso) : null; return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' }) : null; };
export const NOT_IN = 'Lifts, rentals, hotel nights and a trade\'s minimum charge are not in it.';

// book: { wb, connected, chosen, problems } as workbookInUse() gives it. ticket: { labor: [{ trade, people, hours }], materials, night, signed }.
// signed: false when the GC did not sign the ticket (saved Not Signed); the night work is then the supervisor's word only, and is said so.
// Returns { suggested (whole dollars, or null), sheet, sheetLine, rows: [{ text, amount, source, total }], reasons, notes, notIncluded, night, text }.
// rows are the working, line by line; text is the same as plain words, kept with the ticket when the change order is created.
export function ticketPrice(book, ticket) {
  const wb = book?.wb ?? null, labor = ticket.labor || [], materials = ticket.materials || [], night = !!ticket.night;
  const notIncluded = [materials.length ? `Materials are not in it. The sheet holds no price for the materials written on a ticket, so add them to the price: ${materials.map((m) => `${m.quantity} ${m.unit} ${m.description}`).join('; ')}.` : null, NOT_IN].filter(Boolean);
  const out = (o) => { const reason = o.suggested === null ? o.reasons.join(' ') : null;
    const text = [o.sheetLine ? `Estimating sheet: ${o.sheetLine}.` : null, ...o.rows.map((r) => `${r.text}${r.amount === null || r.amount === undefined ? '' : ` = ${usd(r.amount)}`}`), ...o.notes, o.suggested === null ? `No price was suggested: ${reason}` : `Suggested price: ${usd(o.suggested)}.`, ...notIncluded.map((n) => `Not in the price: ${n}`)].filter(Boolean).join('\n');
    return { ...o, reason, notIncluded, night, text }; };
  // SharePoint is connected but the sheet did not come: the reason is what the read itself reported (the folder could not be read, the file could not be downloaded)
  const problems = book?.connected && Array.isArray(book.problems) ? book.problems.filter(Boolean).map(String) : [];
  if (!wb) return out({ suggested: null, sheet: null, sheetLine: null, rows: [], reasons: problems.length ? [`${problems.join(' ')} So no price was worked out. Try again in a minute.`] : [noBook(book?.chosen ?? null, !!book?.connected)], notes: [] });
  const where = wb.name.replace(/\.xlsx$/i, ''), when = changed(wb.modified), sheet = { name: wb.name, version: wb.version, modified: wb.modified ?? null }, sheetLine = `${wb.name}${when ? `, last changed ${when}` : ''}`;
  const common = readRates(wb, COMMON_RATES), rows = [], reasons = [], notes = [], groups = [];
  // the ticket's lines by the calculator's trade, in the order written ("Drywall" and "Framing" are one trade on the sheet)
  for (const l of labor) { const t = tradeFor(l.trade), total = r2(l.people * l.hours);
    if (!t) { reasons.push(`${l.trade}: the estimating sheet has no tab for this trade, so its ${fmt(total)} hours are not priced.`); continue; }
    let g = groups.find((x) => x.t === t); if (!g) groups.push(g = { t, labor: [] }); g.labor.push({ ...l, total }); }
  if (!labor.length) reasons.push('The ticket has no crew hours to price.');
  let sum = 0;
  for (const { t, labor: ls } of groups) {
    const names = [...new Set(ls.map((l) => l.trade))].join(', '), hours = fmt(r2(ls.reduce((n, l) => n + l.total, 0)));
    if (!t.crewDay) { reasons.push(`${names}: the ${t.sheet} tab prices labor by the amount of work (per square foot, linear foot or item), not by the hour or the day, so the ${hours} hours are not priced.`); continue; }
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
    if (minDays > 0 && done.total < minDays * cd.rate) notes.push(`The ${t.sheet} tab has a minimum charge of ${fmt(minDays)} crew-day${minDays === 1 ? '' : 's'} (${usd(minDays * cd.rate)}); this suggestion is ${usd(done.total)} and does not apply it.`);
  }
  if (night && rows.length) notes.push(ticket.signed === false ? 'The GC did not sign this ticket, so the night work is the supervisor\'s word only: confirm it before charging the differential. The sheet\'s night/after-hours differential is in the suggestion, on labor only.'
    : 'The ticket says the work was done at night or after hours, so the sheet\'s night/after-hours differential is added, on labor only.');
  return out({ suggested: groups.length && !reasons.length ? sum : null, sheet, sheetLine, rows, reasons, notes });
}
