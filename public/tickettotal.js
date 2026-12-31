// The last lines of the suggested price on a change order made from an extra work ticket: labor, materials, the trip charge, the
// minimum, and the total. One file used twice, so the two can never disagree: the server works the price out with it (and again when the
// change order is created, which is what is kept), and the office's Create Change Order form uses it to show the total again as the
// office types Materials or changes the Add Trip Charge tick. It imports nothing and holds no amount: every figure is handed in.
// The owner's rule: the Trip Charge is ADDED to labor and materials when we return to a job; the same amount is also the least any
// ticket in that trade starts at. On a return trip the trip charge alone already meets the minimum, so the two never stack.
export const MIN_LABEL = 'Minimum Ticket / Trip Charge', MIN_SOURCE = 'Admin, AI Estimating: Minimum Ticket And Trip Charge';
export const TRIP_WHEN = 'The Trip Charge is added when we return to a job for an add-on ticket or to fix something that is not our fault or not part of our scope.';
const r2 = (n) => Math.round(Number(n) * 100) / 100;
const usd = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: Math.abs(n % 1) > 0.0001 ? 2 : 0, maximumFractionDigits: 2 });

// parts (from the server, about the ticket): { mode, labor, amount, trade, trades, byHand, hours, night, returnTrip, signed, materialsList }
//   mode 'priced'   : every trade's hours were priced from the estimating sheet; labor is what they come to.
//   mode 'starting' : the sheet does not price some of the labor by the hour; labor is what the hours it could price come to (0 when none).
//   mode 'none'     : hours that should have been priced could not be (the sheet was not read, a rate is unclear): nothing is filled in.
//   amount, trade   : the owner's Minimum Ticket / Trip Charge used for this ticket (the highest among its trades), or null when none is set.
// typed (by the office on the form): { materials: dollars, trip: Add Trip Charge is ticked }.
// Returns { suggested (dollars or null), rows, notes, notIncluded, labor, materials, trip, minimum }.
export function ticketTotal(parts, typed = {}) {
  const p = parts || {}, m = Number(typed.materials) > 0 ? r2(typed.materials) : 0, fl = Number(p.amount) > 0 ? { amount: Number(p.amount), trade: p.trade } : null;
  const tc = typed.trip && fl ? fl.amount : 0, is = fl ? `${usd(fl.amount)} for ${fl.trade}` : '', rows = [], notes = [];
  const notIncluded = m > 0 || !p.materialsList ? [] : [`Materials are not in it until their price is typed in Materials. The sheet holds no price for the materials written on a ticket: ${p.materialsList}.`];
  if (m > 0 && p.materialsList) notes.push(`Materials written on the ticket: ${p.materialsList}.`);
  if (p.returnTrip && !fl) notes.push(`The ticket says Return Trip To The Job, but no Trip Charge is added: no amount is set for ${p.trades}. The owner sets it in ${MIN_SOURCE.replace(': ', ', ')}.`);
  else if (p.returnTrip && !typed.trip) notes.push('The ticket says Return Trip To The Job, but Add Trip Charge is not ticked, so no Trip Charge is in the suggestion.');
  // nothing is filled in: hours that should have been priced were not, or there is nothing at all to start from
  if (!(p.mode === 'priced' || (p.mode === 'starting' && (fl || m > 0)))) {
    if (p.mode === 'none' && fl) notes.push(`The ${MIN_LABEL} is ${is}. Nothing was filled in because the crew hours could not be priced and may come to more: price them, add the materials${tc ? ' and the Trip Charge' : ''}, and charge at least the minimum.`);
    if (p.mode === 'none' && m > 0) notes.push(`Materials of ${usd(m)} were typed. They are not filled in on their own, because the crew hours could not be priced.`);
    return { suggested: null, rows, notes, notIncluded, labor: null, materials: m, trip: null, minimum: fl ? { ...fl, applied: false, starting: false, worked: null } : null };
  }
  const starting = p.mode === 'starting', lab = Number(p.labor) > 0 ? r2(p.labor) : 0;
  if (!starting) rows.push({ text: 'Labor: the crew hours, from the estimating sheet', amount: lab, source: 'The lines above' });
  else if (lab > 0) rows.push({ text: 'Labor: only the hours the estimating sheet could price', amount: lab, source: 'The lines above' });
  if (m > 0) rows.push({ text: 'Materials: typed by the office', amount: m, source: 'Create Change Order: Materials' });
  if (tc) { rows.push({ text: `Trip Charge (${fl.trade}): we returned to the job for this work`, amount: tc, source: MIN_SOURCE });
    notes.push(p.returnTrip ? `The ticket says Return Trip To The Job, so the Trip Charge is added on top of labor and materials.${p.signed === false ? ' The GC did not sign this ticket, so the return trip is the supervisor\'s word only: confirm it before charging the Trip Charge.' : ''}`
      : 'Add Trip Charge was ticked in the office; the ticket itself does not say Return Trip To The Job.'); notes.push(TRIP_WHEN); }
  // the minimum: one comparison, on the whole ticket. A trip charge already equals it, so it can never be added twice.
  const worked = r2(lab + m + tc), raised = !!fl && worked < fl.amount, suggested = raised ? fl.amount : worked;
  if (raised) { rows.push({ text: `Minimum Ticket (${fl.trade})${worked > 0 ? `: the lines above come to ${usd(worked)}, which is below it` : ''}`, amount: fl.amount, source: MIN_SOURCE, total: true });
    notes.push(`The Minimum Ticket (${is}) is the least a ticket in this trade starts at, so the suggestion is raised to it.`);
  } else { rows.push({ text: starting ? 'Starting figure' : 'Total', amount: worked, total: true });
    if (fl) notes.push(tc ? 'The Trip Charge alone already meets the Minimum Ticket, so no minimum is added on top of it.' : `The Minimum Ticket (${is}) did not raise it: the lines above come to ${usd(worked)}, which is ${worked === fl.amount ? 'the same' : 'more'}.`); }
  if (starting) notes.push(`This is a starting figure. The estimating sheet does not price ${p.byHand} by the hour, so price the labor on the ticket yourself (${p.hours}) and add it.${p.night ? ' The ticket says the work was done at night or after hours: nothing is added for that on the hours the sheet does not price.' : ''}`);
  return { suggested, rows, notes, notIncluded, labor: !starting || lab > 0 ? lab : null, materials: m, trip: tc ? { amount: tc, trade: fl.trade } : null, minimum: fl ? { ...fl, applied: raised, starting, worked } : null };
}

// Revenue Change on the form follows the suggestion only until the office types its own figure there. Whether it follows is remembered
// as a fact (the office typed in the box), never guessed by comparing the box with the last suggestion: a typed figure that happens to
// equal a suggestion along the way would otherwise be overwritten by the next one. Emptying the box lets it follow again.
// typed(value): the office changed the box. next(current, suggestion): what the box holds after the suggestion was worked out again.
export function revenueFollower() {
  let own = false;
  return { typed: (value) => { own = String(value ?? '') !== ''; }, next: (current, suggestion) => (own ? current : suggestion ?? '') };
}
