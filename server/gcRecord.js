// The GC's record, shown on a lead where the estimator takes or declines it. Read only, counted from what the platform already holds.
//
// A GC is matched the way leads already match GCs (the same name once "Construction", "LLC", "Inc" and the like, spaces and
// punctuation are taken off), so "Harbor Build LLC" on a lead and "Harbor Build" on a project are one GC.
//
//  Bids Sent   leads pitched to this GC whose status is Submitted, Awarded, Not Awarded or No Communication From GC. A lead joined
//              into another one is not counted twice. Declined and Decided Not To Submit were never sent, so they are not counted.
//  Bids Won    of those, the leads that are Awarded with this GC as the one that awarded the job (on a job pitched to several GCs
//              only the GC that awarded it gets the win; the others still count it as sent).
//  Win Rate    Bids Won ÷ Bids Sent, in whole percent. Bids still waiting for an answer count as sent, not won.
//  Average Days To Pay   over the invoices of this GC's projects that are paid in full (nothing left open on them, the way Money Owed
//              To Us counts open): days from the invoice date to the payment that finished it, one invoice one count, whatever its size.
//              A part-paid invoice is not counted until it is paid off. Retainage is left out on both sides (retainage held is not part
//              of what the invoice asks for, and a retainage release is not a payment of it), and so is an invoice closed by a
//              December 2026 payout, which has no real payment date.
import { q } from './db.js';
import { HttpError } from './http.js';
import * as R from '../src/lib/bidrules.ts';

export const SENT = ['Submitted', 'Awarded', 'Not Awarded', 'No Communication'];
// every GC a lead was pitched to; after an award the GCs that did not win are kept in additional_gcs
const pitchedTo = (o) => R.gcNames(o.gc_name, [...(Array.isArray(o.invitations) ? o.invitations : []), ...String(o.additional_gcs || '').split(';').map((g) => ({ gc: g.trim() }))]);

// How each GC has paid, one row per GC in Admin, GCs. This and payRecord are the only place the pay figures are worked out: the GC Record
// on a lead and Compliance, Days To Pay By GC both read them, so the two never disagree.
//  invoices : invoices paid in full (one invoice is every row of one number on a project; every row must have nothing open)
//  days     : the days of all of them added up, each from the invoice date to its last payment
//  slowest  : the longest of them
export const paidRows = () => q(`SELECT g.id, g.name, COUNT(*)::int AS invoices, SUM(x.days)::int AS days, MAX(x.days)::int AS slowest
                                 FROM (SELECT ci.project_id, GREATEST(MAX(pay.last_paid) - MIN(ci.invoice_date), 0) AS days
                                       FROM client_invoices ci LEFT JOIN LATERAL (SELECT SUM(amount) AS paid, MAX(paid_date) AS last_paid, BOOL_OR(qb_payment_id LIKE 'payout:%') AS payout
                                                                                  FROM client_payments WHERE client_invoice_id=ci.id AND kind='Payment') pay ON true
                                       GROUP BY ci.project_id, ci.number
                                       HAVING COALESCE(SUM(pay.paid), 0) > 0 AND BOOL_AND(ci.amount - ci.retainage_held - COALESCE(pay.paid, 0) <= 0.004) AND NOT COALESCE(BOOL_OR(pay.payout), false)) x
                                 JOIN projects p ON p.id=x.project_id JOIN gcs g ON g.id=p.gc_id GROUP BY g.id, g.name`);
// The figures for one GC, from every row that is that GC (the same GC can be in the list under two spellings).
export function payRecord(rows) {
  const invoices = rows.reduce((n, p) => n + p.invoices, 0);
  return { avgDaysToPay: invoices ? Math.round(rows.reduce((n, p) => n + p.days, 0) / invoices) : null, paidInvoices: invoices, slowestDays: invoices ? Math.max(...rows.map((p) => p.slowest)) : null };
}

export async function forLead(id) {
  const [m] = await q('SELECT merged_into FROM opportunities WHERE id=$1', [id]); if (m?.merged_into) id = m.merged_into;   // a bundled lead answers for its main lead
  const [o] = await q('SELECT gc_name, invitations, additional_gcs FROM opportunities WHERE id=$1', [id]); if (!o) throw new HttpError(404, 'Opportunity not found.');
  const sent = await q('SELECT gc_name, invitations, additional_gcs, status FROM opportunities WHERE merged_into IS NULL AND status = ANY($1::text[])', [SENT]);
  const paid = await paidRows();
  const gcs = pitchedTo(o).map((gc) => {
    const key = R.gcKey(gc), mine = sent.filter((s) => pitchedTo(s).some((g) => R.gcKey(g) === key)), won = mine.filter((s) => s.status === 'Awarded' && R.gcKey(s.gc_name) === key).length;
    const pay = payRecord(paid.filter((p) => R.gcKey(p.name) === key));
    return { gc, sent: mine.length, won, winRate: mine.length ? Math.round((won / mine.length) * 100) : null, avgDaysToPay: pay.avgDaysToPay, paidInvoices: pay.paidInvoices, hasHistory: mine.length > 0 || pay.paidInvoices > 0 };
  });
  return { gcs };
}
