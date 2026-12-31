// Compliance, Money Owed To Us: every invoice to a GC that is not paid in full, when it is due, how late it is, each time it was chased,
// and how long each GC takes to pay.
//
//  Open        the same number the project's Billing tab calls Still Owed: the invoice as it was sent, less the payments received.
//              Retainage the GC holds back is not part of an invoice (it is logged beside it), so it is never open or overdue here. It
//              becomes owed when it is billed on a retainage invoice, which is listed like any other invoice.
//  Due date    the invoice's own due date when it has one (from QuickBooks, or typed in); otherwise the invoice date plus the project's
//              Payment Terms, or plus 30 days when the project has none.
//  Overdue     the due date is before today (Eastern). An invoice due today is not overdue yet.
//  One invoice is kept as one row per trade; here its rows are added up, so the GC sees one line per invoice number on a project.
//  Check In QuickBooks   an invoice from QuickBooks that QuickBooks now shows as changed (a void makes its total 0) or with nothing left to
//              pay (a credit applied there), while the platform still holds it open. The platform never rewrites a project by itself, so
//              the invoice stays listed, but it is not chased by email and raises no reminder until a person brings the change in.
// Nothing here sends anything by itself: a reminder goes out only when a person presses Send.
import crypto from 'node:crypto';
import { q, tx } from './db.js';
import { bad, text, dateStr, HttpError } from './http.js';
import { APPROVERS } from './auth.js';
import { can } from './access.js';
import { paidRows, payRecord } from './gcRecord.js';
import * as R from '../src/lib/bidrules.ts';

export const DEFAULT_TERMS = 30, STEPS = [7, 30, 60], HOW = ['Email', 'Phone', 'Other'];
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
const r2 = (n) => Math.round(n * 100) / 100;
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const daysFrom = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
const usd = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const longDay = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
const keyOf = (projectId, number) => projectId + '\u0001' + number;
// When an invoice is due, and which rule gave the date.
export function dueOf({ invoiceDate, ownDue, terms }) {
  if (ownDue) return { due: ownDue, from: 'Invoice' };
  return terms == null ? { due: addDays(invoiceDate, DEFAULT_TERMS), from: 'Default' } : { due: addDays(invoiceDate, Number(terms)), from: 'Project' };
}
// The chases of the given projects' invoices, oldest first, by project and invoice number.
export async function chasesFor(projectIds, t = q) {
  const by = new Map(); if (!projectIds.length) return by;
  for (const c of await t(`SELECT c.id, c.project_id, c.invoice_number, c.chased_on, c.method, c.note, c.to_email, c.user_id, u.name AS by_name FROM invoice_chases c LEFT JOIN app_users u ON u.id=c.user_id
                           WHERE c.project_id = ANY($1::uuid[]) ORDER BY c.chased_on, c.created_at`, [projectIds])) {
    const k = keyOf(c.project_id, c.invoice_number); if (!by.has(k)) by.set(k, []);
    by.get(k).push({ id: c.id, date: c.chased_on, how: c.method, note: c.note, to: c.to_email, by: c.by_name ?? null, byId: c.user_id });
  }
  return by;
}
export const chasesOf = (by, projectId, number) => by.get(keyOf(projectId, number)) ?? [];

// Every invoice with something still open, each with its due date and its chases.
export async function openInvoices(asOf = today()) {
  const rows = await q(`SELECT ci.project_id, p.name AS project, p.payment_terms_days AS terms, g.id AS gc_id, g.name AS gc, g.contact_name, g.email AS gc_email, g.phone AS gc_phone, ci.number, MIN(ci.id::text) AS ref,
      MIN(ci.invoice_date) AS invoice_date, MIN(ci.due_date) AS own_due, BOOL_OR(ci.is_retainage) AS retainage_invoice, SUM(ci.amount - ci.retainage_held)::float8 AS amount,
      SUM(GREATEST(0, ci.amount - ci.retainage_held - COALESCE(pay.paid, 0)))::float8 AS open, COALESCE(BOOL_OR(qi.status = 'Changed' OR (qi.balance IS NOT NULL AND qi.balance <= 0.004)), false) AS qb_differs
    FROM client_invoices ci JOIN projects p ON p.id=ci.project_id JOIN gcs g ON g.id=p.gc_id LEFT JOIN qb_invoices qi ON qi.qb_id = ci.qb_invoice_id
    LEFT JOIN LATERAL (SELECT SUM(amount) AS paid FROM client_payments WHERE client_invoice_id=ci.id AND kind='Payment') pay ON true
    GROUP BY ci.project_id, p.name, p.payment_terms_days, g.id, ci.number
    HAVING SUM(GREATEST(0, ci.amount - ci.retainage_held - COALESCE(pay.paid, 0))) > 0.004`);
  const chases = await chasesFor([...new Set(rows.map((r) => r.project_id))]);
  return rows.map((r) => {
    const d = dueOf({ invoiceDate: r.invoice_date, ownDue: r.own_due, terms: r.terms }), late = daysFrom(d.due, asOf), log = chasesOf(chases, r.project_id, r.number), last = log.at(-1);
    return { ref: r.ref, projectId: r.project_id, project: r.project, gcId: r.gc_id, gc: r.gc, contactName: r.contact_name, gcEmail: r.gc_email, gcPhone: r.gc_phone, number: r.number, invoiceDate: r.invoice_date, dueDate: d.due, dueFrom: d.from,
      amount: r2(r.amount), open: r2(r.open), partPaid: r.amount - r.open > 0.004, retainageInvoice: r.retainage_invoice, overdue: late > 0, daysOverdue: Math.max(0, late), daysUntilDue: Math.max(0, -late),
      chases: log.length, lastChased: last?.date ?? null, lastHow: last?.how ?? null, log, checkQuickBooks: r.qb_differs };
  });
}

// One GC whatever "LLC" or "Construction" its name carries: the key leads already match GCs by (the row's own id when a name leaves none).
const gcKeyOf = (name, id) => R.gcKey(name) || id;
const gcLabel = (names) => [...names].sort((a, b) => a.length - b.length || a.localeCompare(b)).join(' / ');
// The card: open invoices by GC (overdue first, the oldest first, then the ones not due yet), and how long each GC takes to pay.
export async function moneyOwed(user, asOf = today()) {
  const { emailConnected } = await import('./compliance.js');
  const inv = await openInvoices(asOf), by = new Map();
  for (const i of inv) {
    const k = gcKeyOf(i.gc, i.gcId), g = by.get(k) ?? by.set(k, { gcId: i.gcId, names: [], contactName: i.contactName, email: i.gcEmail, phone: i.gcPhone, open: 0, overdue: 0, overdueCount: 0, invoices: [] }).get(k);
    if (!g.names.includes(i.gc)) g.names.push(i.gc);
    if (!g.email && i.gcEmail) { g.contactName = i.contactName; g.email = i.gcEmail; g.phone = i.gcPhone; }   // a GC entered twice: the entry that has a contact email answers for both
    g.open += i.open; if (i.overdue) { g.overdue += i.open; g.overdueCount++; }
    g.invoices.push({ projectId: i.projectId, project: i.project, number: i.number, invoiceDate: i.invoiceDate, dueDate: i.dueDate, dueFrom: i.dueFrom, amount: i.amount, open: i.open, partPaid: i.partPaid, retainageInvoice: i.retainageInvoice,
      overdue: i.overdue, daysOverdue: i.daysOverdue, daysUntilDue: i.daysUntilDue, chases: i.chases, lastChased: i.lastChased, lastHow: i.lastHow, log: i.log, checkQuickBooks: i.checkQuickBooks });
  }
  const gcs = [...by.entries()].map(([key, { names, ...g }]) => ({ key, ...g, gc: gcLabel(names), open: r2(g.open), overdue: r2(g.overdue),
    invoices: g.invoices.sort((a, b) => (b.overdue ? 1 : 0) - (a.overdue ? 1 : 0) || a.dueDate.localeCompare(b.dueDate) || a.invoiceDate.localeCompare(b.invoiceDate) || a.number.localeCompare(b.number)) }))
    .sort((a, b) => b.overdue - a.overdue || b.open - a.open || a.gc.localeCompare(b.gc));
  // Days To Pay By GC. The pay figures come from the same rows and the same sum as the GC Record on a lead, and GCs are joined the same
  // way as the list above and as leads, so the list, this table and the lead always show one GC and one number. Every GC in Admin, GCs
  // has a line, also one with no payment and nothing open (an archived GC only while it still has figures to show).
  const paid = await paidRows(), groups = new Map();
  const group = (key, name) => { const g = groups.get(key) ?? groups.set(key, { names: [], open: 0 }).get(key); if (!g.names.includes(name)) g.names.push(name); return g; };
  for (const p of paid) group(gcKeyOf(p.name, p.id), p.name);
  for (const i of inv) group(gcKeyOf(i.gc, i.gcId), i.gc).open += i.open;
  for (const g of await q('SELECT id, name FROM gcs WHERE NOT archived')) group(gcKeyOf(g.name, g.id), g.name);
  const daysToPay = [...groups.entries()].map(([k, g]) => ({ gc: gcLabel(g.names), ...payRecord(paid.filter((p) => gcKeyOf(p.name, p.id) === k)), open: r2(g.open) }))
    .sort((a, b) => (b.avgDaysToPay ?? -1) - (a.avgDaysToPay ?? -1) || b.open - a.open || a.gc.localeCompare(b.gc));
  return { asOf, defaultTerms: DEFAULT_TERMS, senderConnected: emailConnected(), maySend: APPROVERS.includes(user.role), totalOpen: r2(gcs.reduce((n, g) => n + g.open, 0)), totalOverdue: r2(gcs.reduce((n, g) => n + g.overdue, 0)), gcs: gcs.map(({ key, ...g }) => g), daysToPay };
}

// ------------------------------------------------------------------ chasing
// The invoices a chase names: all still open, all of one GC.
async function pick(list, asOf) {
  if (!Array.isArray(list) || !list.length) throw bad('Choose at least one invoice.');
  if (list.length > 50) throw bad('That is too many invoices for one chase.');
  const open = await openInvoices(asOf), out = [];
  for (const x of list) {
    const i = open.find((o) => o.projectId === x?.projectId && o.number === x?.number); if (!i) throw new HttpError(409, 'One of these invoices is no longer open. It may have been paid. Reload the page.');
    if (!out.includes(i)) out.push(i);
  }
  if (new Set(out.map((i) => gcKeyOf(i.gc, i.gcId))).size > 1) throw bad('One chase covers the invoices of one GC.');
  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.number.localeCompare(b.number));
}
// A reminder email is for an overdue invoice the platform and QuickBooks agree on (a chase can still be logged on any open invoice).
const overdueOnly = (inv) => {
  if (inv.some((i) => !i.overdue)) throw bad('A reminder is for overdue invoices. One of these is not due yet.');
  if (inv.some((i) => i.checkQuickBooks)) throw new HttpError(409, 'QuickBooks shows this invoice as changed or settled. Press Update From QuickBooks on it first.');
  return inv;
};
// The reminder, written and ready to read: to the GC's contact email as Admin, GCs holds it. Nothing is sent here.
export async function chaseDraft(user, b, asOf = today()) {
  const inv = overdueOnly(await pick(b?.invoices, asOf)), g = inv[0], one = inv.length === 1, first = String(g.contactName || '').trim().split(/\s+/)[0];
  const block = (i) => [`Project: ${i.project}`, `Invoice #: ${i.number}`, `Invoice Date: ${longDay(i.invoiceDate)}`, `Amount Open: ${usd(i.open)}`, `Days Overdue: ${i.daysOverdue}`].join('\n');
  const total = r2(inv.reduce((n, i) => n + i.open, 0));
  const body = [`Hello ${first || g.gc},`, '', one ? 'This is a friendly reminder that the invoice below is past due.' : `This is a friendly reminder that the ${inv.length} invoices below are past due.`, '',
    inv.map(block).join('\n\n'), ...(one ? [] : ['', `Total Open: ${usd(total)}`]), '',
    `Could you let us know when we can expect payment, or whether you need anything from us to release it? If it has already been sent, thank you, and please disregard this note.`, '',
    'Thank you,', user.name || 'Accounts Receivable', 'ByOther Construction'].join('\n');
  const subject = one ? `Past due: invoice ${g.number}, ${g.project} - ByOther Construction` : `Past due: ${inv.length} invoices (${usd(total)}) - ByOther Construction`;
  return { to: inv.find((i) => i.gcEmail)?.gcEmail || '', subject, body, gc: g.gc, contactName: g.contactName || null, phone: g.gcPhone || null, invoices: inv.map((i) => ({ projectId: i.projectId, project: i.project, number: i.number, open: i.open, daysOverdue: i.daysOverdue })) };
}
const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;
export const MAX_MESSAGE = 20000;
// The addresses typed in To, checked and joined; nothing when the box is empty.
function addresses(v) {
  const to = String(v ?? '').split(/[,;]/).map((s) => s.trim()).filter(Boolean); if (!to.length) return null;
  if (to.length > 5 || to.some((a) => a.length > 200 || !EMAIL.test(a))) throw bad('Enter a valid email address (up to 5, separated by commas).');
  return to.join(', ');
}
const record = (t, inv, { date, how, note, to, userId }) => Promise.all(inv.map((i) => t('INSERT INTO invoice_chases(project_id,invoice_number,chased_on,method,note,to_email,user_id) VALUES ($1,$2,$3,$4,$5,$6,$7)', [i.projectId, i.number, date, how, note, to, userId])));
// A person read the reminder and pressed Send. It goes out now, the way email to subcontractors goes out, and each invoice gets a chase
// on its log. With no mail account connected it is refused (never kept to send later): the person copies the text and logs the chase.
export async function sendChase(user, b, asOf = today()) {
  const inv = overdueOnly(await pick(b?.invoices, asOf));
  const to = addresses(b.to); if (!to) throw bad('Enter the email address to send to.');
  // 20,000 characters: Chase All for 50 invoices with the longest project names and invoice numbers is about 18,000
  const subject = text(b.subject, 'Subject', { max: 200 }).replace(/\s+/g, ' '), body = text(b.body, 'Message', { max: MAX_MESSAGE }), note = text(b.note, 'Note', { max: 2000, required: false }) || null;
  // two people chasing the same GC in the same minute: the second is told, so the GC does not get the reminder twice
  const [just] = await q(`SELECT u.name FROM invoice_chases c LEFT JOIN app_users u ON u.id=c.user_id WHERE c.method='Email' AND c.created_at > now() - interval '2 minutes'
                          AND (c.project_id, c.invoice_number) IN (SELECT * FROM unnest($1::uuid[], $2::text[])) LIMIT 1`, [inv.map((i) => i.projectId), inv.map((i) => i.number)]);
  if (just) throw new HttpError(409, `An email chase of ${inv.length === 1 ? 'this invoice' : 'one of these invoices'} was sent or logged in the last two minutes${just.name ? ` by ${just.name}` : ''}. Nothing was sent. Reload the page to see it, and wait two minutes if another reminder is still wanted.`);
  const { sendOutside } = await import('./compliance.js');
  // the chase is written first and the email goes out inside the same step: a send that fails takes the chase back off the log, and an
  // email that left is never missing from the log (which would invite a second send)
  await tx(async (t) => { await record(t, inv, { date: asOf, how: 'Email', note, to, userId: user.id }); await sendOutside({ to, subject, body, kind: 'gc_chase', replyTo: user.email }); });
  return { sent: true, to, invoices: inv.length };
}
// A chase written down without sending anything from here: a phone call, or a reminder sent from the person's own mail.
export async function logChase(user, b, asOf = today()) {
  const inv = await pick(b?.invoices, asOf);
  if (!HOW.includes(b.how)) throw bad('Choose how it was chased: Email, Phone or Other.');
  const date = dateStr(b.date, 'Date') || asOf; if (date > asOf) throw bad('The date cannot be in the future.');
  const note = text(b.note, 'Note', { max: 2000, required: false }) || null;
  const to = b.how === 'Email' ? addresses(b.to) : null;   // Log As Sent: where the person's own mail sent it, so the log shows the address like a chase the platform sent
  await tx((t) => record(t, inv, { date, how: b.how, note, to, userId: user.id }));
  return { logged: inv.length };
}
// A chase entered by mistake: the person who wrote it, or the owner or a Sub Admin, takes it off.
export async function deleteChase(user, id) {
  const [c] = await q('SELECT user_id FROM invoice_chases WHERE id=$1', [id]); if (!c) throw new HttpError(404, 'That chase was not found.');
  if (c.user_id !== user.id && !APPROVERS.includes(user.role)) throw new HttpError(403, 'Only the person who logged it, the owner or a Sub Admin removes a chase.');
  await q('DELETE FROM invoice_chases WHERE id=$1', [id]); return { ok: true };
}

// ------------------------------------------------------------------ reminders to chase
// When an invoice passes 7, 30 and 60 days overdue, the owner, the Sub Admins and the Exec Assistant get an alert in the platform and one alert email for
// the check that found it. A step is written in invoice_overdue_alerts only after they were told, so a server that stops in between tells
// them at the next check instead of never. Telling twice is still not possible: each alert carries its own key per person, invoice and
// step, and the email one per person and list, so a repeat, a second server or a check that failed half way adds nothing. (The key
// names the invoice by its first row, not its number, so an invoice deleted and entered again under the same number is a new invoice.) An invoice first
// seen when it is already past several steps is announced for the latest one only. An invoice paid in full is not in the list, so it
// raises nothing; neither does one QuickBooks shows as changed or settled. With nobody to tell, nothing is written and the next check tries again.
// More than MANY invoices found by one check (the first check after this was switched on) give each person one alert for all of them,
// not one each: the bell keeps 60 alerts, and a long run of them would push everything else out. The email still lists every invoice.
export const MANY = 10;
export async function overdueAlerts(asOf = today()) {
  const due = (await openInvoices(asOf)).filter((i) => i.overdue && i.daysOverdue >= STEPS[0] && !i.checkQuickBooks), found = [];
  for (const i of due) {
    const reached = STEPS.filter((s) => i.daysOverdue >= s), told = (await q('SELECT step FROM invoice_overdue_alerts WHERE project_id=$1 AND invoice_number=$2', [i.projectId, i.number])).map((r) => r.step);
    if (!told.includes(reached.at(-1))) found.push({ i, step: reached.at(-1), reached });
  }
  if (!found.length) return { raised: 0 };
  try {
    const { notifyUser, emailUser } = await import('./compliance.js'), link = '#/compliance';
    const people = (await q(`SELECT id, role, access FROM app_users WHERE active AND role IN ('Super Admin','Sub Admin','Exec Assistant')`)).filter((u) => can(u, 'compliance'));   // Sub Admin too: the person doing the executive assistant's work holds that role. Not someone whose Compliance area was switched off
    if (!people.length) return { raised: 0 };
    const say = ({ i, step }) => ({ title: `Invoice ${i.number} is ${step} days overdue: ${i.project}`,
      body: `${i.gc} owes ${usd(i.open)} on invoice ${i.number} of ${i.project} (invoice date ${longDay(i.invoiceDate)}, due ${longDay(i.dueDate)}, ${i.daysOverdue} days overdue). ${i.chases ? `Chased ${i.chases} time${i.chases === 1 ? '' : 's'}, last on ${longDay(i.lastChased)}.` : 'Not chased yet.'}` });
    const lines = found.map(say), tag = crypto.createHash('sha1').update(found.map(({ i, step }) => `${i.ref}:${step}`).join('|')).digest('hex').slice(0, 16), where = 'Open Compliance, Money Owed To Us to send a reminder or log a call.';
    for (const u of people) {
      if (found.length > MANY) await notifyUser(u.id, { kind: 'receivable', title: `${found.length} invoices are overdue`, body: `${usd(found.reduce((n, { i }) => n + i.open, 0))} is open on ${found.length} invoices that are 7 or more days overdue. ${where}`, link, dedupe: `overdue:summary:${tag}` });
      else for (let n = 0; n < found.length; n++) await notifyUser(u.id, { kind: 'receivable', title: lines[n].title, body: `${lines[n].body} ${where}`, link, dedupe: `overdue:${found[n].i.ref}:${found[n].step}` });
      await emailUser(u.id, { subject: lines.length === 1 ? lines[0].title : `${lines.length} invoices need chasing`, dedupe: `alert:overdue:${tag}:${u.id}`,
        text: (base) => `${lines.map((l) => l.body).join('\n\n')}\n\nNothing was sent to the GC. To send a reminder or log a call, open Compliance, Money Owed To Us${base ? `: ${base}/${link}` : '.'}` });
    }
    for (const { i, reached } of found) for (const s of reached) await q('INSERT INTO invoice_overdue_alerts(project_id,invoice_number,step) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [i.projectId, i.number, s]);
  } catch (e) { console.error('overdue invoice alerts', e.message); return { raised: 0 }; }   // no step was written: the next check tries again, and nobody already told is told twice
  return { raised: found.length };
}
