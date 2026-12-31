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
//  Average Days To Pay   over the payments recorded in Job Costing (typed in or brought in from QuickBooks) on invoices of this
//              GC's projects: days from the invoice date to the payment date, weighted by dollars so a large payment counts for
//              more than a small one. Retainage releases are left out (retainage is held on purpose), and so are the December 2026
//              payouts, which closed old jobs without a real payment date.
import { q } from './db.js';
import { HttpError } from './http.js';
import * as R from '../src/lib/bidrules.ts';

export const SENT = ['Submitted', 'Awarded', 'Not Awarded', 'No Communication'];
// every GC a lead was pitched to; after an award the GCs that did not win are kept in additional_gcs
const pitchedTo = (o) => R.gcNames(o.gc_name, [...(Array.isArray(o.invitations) ? o.invitations : []), ...String(o.additional_gcs || '').split(';').map((g) => ({ gc: g.trim() }))]);

export async function forLead(id) {
  const [m] = await q('SELECT merged_into FROM opportunities WHERE id=$1', [id]); if (m?.merged_into) id = m.merged_into;   // a bundled lead answers for its main lead
  const [o] = await q('SELECT gc_name, invitations, additional_gcs FROM opportunities WHERE id=$1', [id]); if (!o) throw new HttpError(404, 'Opportunity not found.');
  const sent = await q('SELECT gc_name, invitations, additional_gcs, status FROM opportunities WHERE merged_into IS NULL AND status = ANY($1::text[])', [SENT]);
  const paid = await q(`SELECT g.name, COUNT(DISTINCT COALESCE(ci.qb_invoice_id, ci.id::text))::int AS invoices, SUM(cp.amount)::float8 AS amount, SUM(cp.amount * GREATEST(cp.paid_date - ci.invoice_date, 0))::float8 AS weighted
                        FROM client_payments cp JOIN client_invoices ci ON ci.id=cp.client_invoice_id JOIN projects p ON p.id=ci.project_id JOIN gcs g ON g.id=p.gc_id
                        WHERE cp.kind='Payment' AND (cp.qb_payment_id IS NULL OR cp.qb_payment_id NOT LIKE 'payout:%') GROUP BY g.name`);
  const gcs = pitchedTo(o).map((gc) => {
    const key = R.gcKey(gc), mine = sent.filter((s) => pitchedTo(s).some((g) => R.gcKey(g) === key)), won = mine.filter((s) => s.status === 'Awarded' && R.gcKey(s.gc_name) === key).length;
    const pay = paid.filter((p) => R.gcKey(p.name) === key), amount = pay.reduce((n, p) => n + p.amount, 0), invoices = pay.reduce((n, p) => n + p.invoices, 0);
    return { gc, sent: mine.length, won, winRate: mine.length ? Math.round((won / mine.length) * 100) : null, avgDaysToPay: amount > 0 ? Math.round(pay.reduce((n, p) => n + p.weighted, 0) / amount) : null, paidInvoices: invoices, hasHistory: mine.length > 0 || invoices > 0 };
  });
  return { gcs };
}
