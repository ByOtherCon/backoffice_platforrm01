// Lien waivers for progress payments (Florida).
//
//  Ours     From an invoice in Progress Billing (and so from the pay application that made it) the office produces our waiver to the GC:
//           Conditional for the amount billed, before the money arrives; Unconditional once the payment for the whole invoice is
//           recorded. Each one is a PDF kept on the project's documents and listed with the invoice: which, when, by whom. It is
//           signed by hand; nothing is signed here.
//  Theirs   Each payment to a subcontractor can have a waiver on file: the signed waiver the sub sent back, or Not Required with the
//           reason. Where the next payment to that sub is requested, approved and recorded, a missing waiver for the payment before
//           is said plainly. It warns and never stops the payment (the owner's choice).
//  Wording  The form is the one in section 713.20(4), Florida Statutes, word for word (read from the Florida Legislature's site,
//           leg.state.fl.us, on December 31, 2026). The conditional version adds a short paragraph: section 713.20(7) lets a lienor who
//           gives a waiver in exchange for a check condition it on payment of the check. That paragraph is ours, not the statute's, so
//           the conditional form says it is based on the statutory form and never that it is the statutory form. Final-payment
//           waivers are not made here.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { q, tx, lockProjects } from './db.js';
import { bad, money, text, dateStr, HttpError } from './http.js';
import { toCents, toDollars } from '../src/lib/costing.ts';
import { saveFile, reusedId, deleteDocument, DuplicateFile, UPLOAD_DIR } from './documents.js';
import * as folders from './folders.js';
import { company } from './payApps.js';

const HERE = path.dirname(fileURLToPath(import.meta.url)), FONT = (f) => path.join(HERE, 'estimator', 'fonts', f);
const usd = (cents) => '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const longDay = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
const place = (street, city, state, zip) => [street, city, [state, zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
const fileSafe = (s) => String(s).replace(/[^\w .-]+/g, ' ').replace(/\s+/g, ' ').trim();
const KINDS = ['Conditional', 'Unconditional'];
const kindOf = (v) => { if (!KINDS.includes(v)) throw bad('Choose the waiver: Conditional (before the payment) or Unconditional (after the payment is recorded).'); return v; };

// ------------------------------------------------------------------ the form
// The words of the form, kept as data: the PDF prints exactly these, and the tests read them. Everything but `condition` and
// `conditionalTitle` is the statute's own text, with its "(insert ...)" places filled in. A place with nothing to fill it prints a
// line to write on.
const LINE = '____________________';
export const WORDING = {
  title: 'WAIVER AND RELEASE OF LIEN UPON PROGRESS PAYMENT',
  conditionalTitle: 'CONDITIONAL WAIVER AND RELEASE OF LIEN UPON PROGRESS PAYMENT',
  body: (m) => `The undersigned lienor, in consideration of the sum of ${m.amount || '$' + LINE}, hereby waives and releases its lien and right to claim a lien for labor, services, or materials furnished through ${m.through || LINE} to ${m.customer || LINE} on the job of ${m.owner || LINE} to the following property:`,
  retention: 'This waiver and release does not cover any retention or labor, services, or materials furnished after the date specified.',
  condition: 'This waiver and release is conditioned on the lienor\'s receipt of the sum stated above. If payment is made by check, it is conditioned on payment of the check by the bank on which it is drawn. Until then, this waiver and release has no effect.',
  dated: (m) => (m.dated ? `DATED on ${longDay(m.dated)}.` : `DATED on ${LINE}, ________.`),
  lienor: '(Lienor)', by: 'By:', nameAndTitle: 'Name And Title:',
  source: 'Form of section 713.20(4), Florida Statutes.',
  conditionalSource: 'Based on the form of section 713.20(4), Florida Statutes, with a condition added under section 713.20(7).',
};
// What one waiver says, top to bottom. m: { kind, amount (cents or null), through, dated, lienor, customer, owner, property: [lines], reference }
export function waiverText(m) {
  const f = { amount: m.amount ? usd(m.amount) : '', through: m.through ? longDay(m.through) : '', customer: m.customer, owner: m.owner, dated: m.dated };
  return { title: m.kind === 'Conditional' ? WORDING.conditionalTitle : WORDING.title, body: WORDING.body(f), property: m.property.filter(Boolean), retention: WORDING.retention,
    condition: m.kind === 'Conditional' ? WORDING.condition : null, dated: WORDING.dated(f), lienor: m.lienor || '', footer: [m.kind === 'Conditional' ? WORDING.conditionalSource : WORDING.source, m.reference].filter(Boolean).join('   ') };
}
export function waiverPdf(m) {
  const w = waiverText(m);
  return new Promise((resolve, reject) => {
    const M = 72, W = 612 - 2 * M;
    const doc = new PDFDocument({ size: 'LETTER', margins: { top: M, bottom: 54, left: M, right: M }, info: { Title: w.title, Author: m.lienor || w.title } });
    const chunks = []; doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    doc.registerFont('r', FONT('Carlito-Regular.ttf')); doc.registerFont('b', FONT('Carlito-Bold.ttf'));
    const para = (t, o = {}) => { doc.font(o.font || 'r').fontSize(o.size || 12).fillColor('#000').text(t, M + (o.indent || 0), doc.y, { width: W - (o.indent || 0), align: o.align || 'left', lineGap: 3 }); doc.moveDown(o.after ?? 0.9); };
    const rule = (x, y, len) => { doc.lineWidth(0.6).strokeColor('#000').moveTo(x, y).lineTo(x + len, y).stroke(); };
    para(w.title, { font: 'b', size: 14, align: 'center', after: 1.6 });
    para(w.body);
    if (w.property.length) para(w.property.join('\n'), { indent: 36 }); else { for (let i = 0; i < 2; i++) { rule(M + 36, doc.y + 14, W - 36); doc.y += 22; } doc.moveDown(0.9); }
    para(w.retention);
    if (w.condition) para(w.condition);
    doc.moveDown(0.6); para(w.dated, { after: 2.2 });
    // the places to sign: the lienor's name (printed when we know it), who signs for it, and their name and title, all signed by hand
    const X = M + W / 2 - 20, L = W / 2 + 20; let y = doc.y;
    if (w.lienor) doc.font('b').fontSize(12).fillColor('#000').text(w.lienor, X, y - 2, { width: L, lineBreak: false, ellipsis: true });
    rule(X, y + 14, L); doc.font('r').fontSize(10).text(WORDING.lienor, X, y + 17, { width: L }); y += 52;
    doc.font('r').fontSize(12).text(WORDING.by, X, y, { lineBreak: false }); rule(X + 24, y + 14, L - 24); y += 40;
    doc.fontSize(12).text(WORDING.nameAndTitle, X, y, { lineBreak: false }); rule(X + 86, y + 14, L - 86);
    doc.font('r').fontSize(8).fillColor('#555').text(w.footer, M, 792 - 54 - 12, { width: W, lineBreak: false, ellipsis: true });
    doc.end();
  });
}

// ------------------------------------------------------------------ ours, to the GC
// The invoices of a project as Progress Billing shows them: one invoice number can be several rows (one per trade); what it asks for
// is the sum of the rows, and it is paid in full when nothing is owed on any row.
async function invoicesOf(t, projectId) {
  const rows = await t(`SELECT ci.number, ci.invoice_date, ci.amount, ci.retainage_held, ci.is_retainage, ci.pay_application_id, pa.number AS app_number, pa.period_to,
      COALESCE((SELECT SUM(amount) FROM client_payments WHERE client_invoice_id=ci.id AND kind='Payment'),0) AS paid
    FROM client_invoices ci LEFT JOIN pay_applications pa ON pa.id=ci.pay_application_id WHERE ci.project_id=$1 ORDER BY ci.invoice_date, ci.number`, [projectId]);
  const by = new Map();
  for (const r of rows) {
    const x = by.get(r.number) ?? by.set(r.number, { number: r.number, date: r.invoice_date, cents: 0, owed: 0, retainage: false, appId: null, app: null, periodTo: null }).get(r.number), asks = toCents(r.amount) - toCents(r.retainage_held);
    x.cents += asks; x.owed += Math.max(0, asks - toCents(r.paid)); if (r.invoice_date < x.date) x.date = r.invoice_date; if (r.is_retainage) x.retainage = true;
    if (r.pay_application_id) { x.appId = r.pay_application_id; x.app = r.app_number; x.periodTo = r.period_to; }
  }
  return [...by.values()];
}
const projectOf = async (t, projectId) => { const [p] = await t(`SELECT p.name, p.client, p.address, p.city, p.state, p.zip, g.name AS gc FROM projects p JOIN gcs g ON g.id=p.gc_id WHERE p.id=$1`, [projectId]); if (!p) throw new HttpError(404, 'Project not found.'); return p; };
const RETAINAGE = (n) => `Invoice ${n} is the retainage invoice. The progress-payment waiver does not cover retention; retainage is released with the final-payment waiver, which is not produced here.`;

// What the Progress Billing tab shows: every invoice with whether each waiver can be produced, and every waiver produced so far.
export async function listOurs(projectId) {
  const p = await projectOf(q, projectId), inv = await invoicesOf(q, projectId);
  const made = await q(`SELECT w.*, u.name AS by_name, u.email AS by_email, (d.storage_key IS NOT NULL) AS has_file FROM lien_waivers w LEFT JOIN app_users u ON u.id=w.created_by LEFT JOIN documents d ON d.id=w.document_id WHERE w.project_id=$1 ORDER BY w.created_at DESC`, [projectId]);
  return { company: await company(), owner: p.client, customer: p.gc,
    invoices: inv.map((x) => ({ number: x.number, date: x.date, payApplicationId: x.appId, payApplication: x.app, throughDate: x.periodTo ?? x.date, amount: toDollars(x.cents), owed: toDollars(x.owed), paidInFull: x.owed === 0, retainageInvoice: x.retainage })),
    // A waiver is a record of what was produced then. What changed since is said beside it: its invoice was removed (a reopened pay
    // application, a deleted invoice), the invoice now asks for another amount, or the payment behind an unconditional one is gone.
    waivers: made.map((w) => { const now = w.superseded_at ? null : inv.find((x) => x.number === w.invoice_number); return { superseded: !!w.superseded_at, stale: !!now && now.cents !== toCents(w.amount), paymentRemoved: !!now && w.kind === 'Unconditional' && now.owed > 0, owedNow: now ? toDollars(now.owed) : null,
      id: w.id, invoiceNumber: w.invoice_number, payApplicationId: w.pay_application_id, kind: w.kind, amount: w.amount, throughDate: w.through_date, dated: w.dated, ownerName: w.owner_name, documentId: w.has_file ? w.document_id : null, at: w.created_at, by: w.by_name || w.by_email || 'Someone' }; }) };
}
// Checks one invoice for one kind of waiver, and says in plain words why not.
function eligible(x, kind, number) {
  if (!x) throw new HttpError(404, `Invoice ${number} is not in Progress Billing on this project.`);
  if (x.retainage) throw bad(RETAINAGE(x.number));
  if (!(x.cents > 0)) throw bad(`Invoice ${x.number} asks for no payment, so there is nothing to waive for it.`);
  if (kind === 'Unconditional' && x.owed > 0) throw new HttpError(409, `Invoice ${x.number} still has ${usd(x.owed)} owed on it. The unconditional waiver is produced once the payment for the whole invoice is recorded in Progress Billing. Until then, produce the conditional waiver.`);
}
// Produces one waiver for one invoice: the PDF is written, kept on the project's documents, and listed with the invoice.
// b: { invoiceNumber | payApplicationId, kind, throughDate?, dated?, ownerName? }
export async function produce(projectId, user, b) {
  const kind = kindOf(b?.kind), p = await projectOf(q, projectId), inv = await invoicesOf(q, projectId);
  if (!b?.payApplicationId && !String(b?.invoiceNumber ?? '').trim()) throw bad('Choose the invoice the waiver is for.');
  const x = b?.payApplicationId ? inv.find((i) => i.appId === b.payApplicationId) : inv.find((i) => i.number === String(b?.invoiceNumber ?? '').trim());
  if (b?.payApplicationId && !x) throw new HttpError(409, 'That pay application has no invoice yet. Mark it Submitted first: the waiver is for the invoice it makes.');
  eligible(x, kind, String(b?.invoiceNumber ?? ''));
  const through = dateStr(b.throughDate, 'Through Date') ?? x.periodTo ?? x.date, dated = dateStr(b.dated, 'Date On The Waiver') ?? today();
  const owner = b.ownerName === undefined ? p.client : text(b.ownerName, 'Owner Name', { max: 200, required: false }), lienor = (await company()).name;
  const property = [p.name, place(p.address, p.city, p.state, p.zip)].filter(Boolean);
  const bytes = await waiverPdf({ kind, amount: x.cents, through, dated, lienor, customer: p.gc, owner, property, reference: `Invoice # ${x.number}${x.app ? `, Application For Payment No. ${x.app}` : ''}` });
  const name = `${kind} Lien Waiver - Invoice ${fileSafe(x.number)} - ${fileSafe(p.name).slice(0, 60)}.pdf`, saved = await saveFile(bytes, name);
  let made;
  try {
    made = await tx(async (t) => {
      await lockProjects(t, [projectId]);
      // the invoice is read again under the project's lock: it must still be there, for the same amount, and still allow this waiver
      const now = (await invoicesOf(t, projectId)).find((i) => i.number === x.number); eligible(now, kind, x.number);
      if (now.cents !== x.cents) throw new HttpError(409, `Invoice ${x.number} changed while the waiver was being made. Try again.`);
      const [d] = await t(`INSERT INTO documents(category,name,storage_key,mime,size,project_id,created_by,sha256) VALUES ('Lien Waiver',$1,$2,$3,$4,$5,$6,$7) RETURNING id`, [name, saved.key, saved.mime, saved.size, projectId, user.id, saved.sha256]);
      const [w] = await t(`INSERT INTO lien_waivers(project_id,invoice_number,pay_application_id,kind,amount,through_date,dated,lienor,customer,owner_name,property,document_id,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
        [projectId, x.number, now.appId, kind, toDollars(x.cents), through, dated, lienor, p.gc, owner, property.join('\n'), d.id, user.id]);
      return { id: w.id, documentId: d.id };
    });
  } catch (e) { await fs.promises.rm(path.join(UPLOAD_DIR, saved.key), { force: true }).catch(() => {}); throw e; }
  // a copy goes to the project's folder in SharePoint when that is connected; a failure there never undoes the waiver
  const up = await folders.pushProjectFile(projectId, { category: 'Lien Waiver', filename: name, bytes, mime: saved.mime }).catch(() => null); if (up?.webUrl) await q('UPDATE documents SET sp_url=$2 WHERE id=$1', [made.documentId, up.webUrl]).catch(() => {});
  return { ...made, kind, invoiceNumber: x.number, amount: toDollars(x.cents), throughDate: through, dated, name };
}

// ------------------------------------------------------------------ theirs, from the subcontractors
const paymentOf = async (t, projectId, payId) => {
  const [p] = await t(`SELECT sp.id, sp.paid_date, sp.amount, si.number AS bill, s.name AS vendor FROM sub_payments sp JOIN sub_invoices si ON si.id=sp.sub_invoice_id JOIN sub_commitments sc ON sc.id=si.commitment_id JOIN subcontractors s ON s.id=sc.subcontractor_id
    WHERE sp.id=$1 AND sc.project_id=$2`, [payId, projectId]);
  if (!p) throw new HttpError(404, 'Payment not found.'); return p;
};
// A waiver file nobody points at any more is removed from the documents (a replaced or cleared one), but only a file a waiver upload
// saved (`own`). A file that was already on Documents when it was attached to the payment, and one of our own waivers to the GC,
// were not made here and are never deleted here.
const dropUnused = async (docId, own) => {
  if (!docId || !own || (await q('SELECT 1 FROM sub_payment_waivers WHERE document_id=$1 UNION ALL SELECT 1 FROM lien_waivers WHERE document_id=$1 LIMIT 1', [docId])).length) return;
  try { await deleteDocument(docId); } catch { /* still used elsewhere: it stays */ }
};
const SIGNED = { '.pdf': 1, '.png': 1, '.jpg': 1, '.jpeg': 1 };
// The signed waiver the subcontractor sent back, filed against one payment. The file goes through the same checks as every upload
// (its type, and that its contents are that type); it is kept on the project's documents. A new one replaces the one before.
export async function uploadSubWaiver(user, projectId, payId, bytes, filename) {
  const ext = path.extname(String(filename || '')).toLowerCase(); if (!SIGNED[ext]) throw bad('Upload the signed waiver as a PDF, or as a PNG or JPG picture of it.');
  const pay = await paymentOf(q, projectId, payId);
  const name = `Signed Lien Waiver - ${fileSafe(pay.vendor).slice(0, 60)} - Payment Of ${pay.paid_date}${ext}`;
  const f = await saveFile(bytes, filename, { reuse: true });
  // the same paper may cover two payments on this project; a file already saved as something else is not taken for a waiver
  if (f.duplicate && (f.duplicate.kind !== 'document' || f.duplicate.category !== 'Lien Waiver')) throw new DuplicateFile(f.duplicate);
  const again = reusedId(f, projectId);
  if (again && (await q('SELECT 1 FROM lien_waivers WHERE document_id=$1 LIMIT 1', [again])).length) throw new HttpError(409, 'This file is one of our own lien waivers to the general contractor, already kept in Documents. Upload the waiver the subcontractor signed.');
  let out;
  try {
    out = await tx(async (t) => {
      await lockProjects(t, [projectId]); await paymentOf(t, projectId, payId);
      const [old] = await t('SELECT document_id, own_file FROM sub_payment_waivers WHERE sub_payment_id=$1 FOR UPDATE', [payId]);
      // ours to remove later: saved by this upload, or by an earlier waiver upload (the same paper filed against two payments)
      const own = !again || (await t('SELECT 1 FROM sub_payment_waivers WHERE document_id=$1 AND own_file LIMIT 1', [again])).length > 0;
      const docId = again ?? (await t(`INSERT INTO documents(category,name,storage_key,mime,size,project_id,created_by,sha256) VALUES ('Lien Waiver',$1,$2,$3,$4,$5,$6,$7) RETURNING id`, [name, f.key, f.mime, f.size, projectId, user.id, f.sha256]))[0].id;
      await t(`INSERT INTO sub_payment_waivers(sub_payment_id,status,document_id,recorded_by,own_file) VALUES ($1,'On File',$2,$3,$4)
        ON CONFLICT (sub_payment_id) DO UPDATE SET status='On File', document_id=$2, reason=NULL, recorded_by=$3, recorded_at=now(), own_file=$4`, [payId, docId, user.id, own]);
      return { documentId: docId, replaced: old?.document_id && old.document_id !== docId ? old : null };
    });
  } catch (e) { if (!again && f.key) await fs.promises.rm(path.join(UPLOAD_DIR, f.key), { force: true }).catch(() => {}); throw e; }
  await dropUnused(out.replaced?.document_id, out.replaced?.own_file);
  if (!again) { const up = await folders.pushProjectFile(projectId, { category: 'Lien Waiver', filename: name, bytes, mime: f.mime }).catch(() => null); if (up?.webUrl) await q('UPDATE documents SET sp_url=$2 WHERE id=$1', [out.documentId, up.webUrl]).catch(() => {}); }
  return { ok: true, status: 'On File', documentId: out.documentId };
}
// No waiver is needed for this payment, and why (a credit where no money moved, a supplier of materials only...). The reason is required.
export async function markNotRequired(user, projectId, payId, b) {
  const reason = text(b?.reason, 'Reason', { max: 300 });
  const old = await tx(async (t) => {
    await lockProjects(t, [projectId]); await paymentOf(t, projectId, payId);
    const [o] = await t('SELECT document_id, own_file FROM sub_payment_waivers WHERE sub_payment_id=$1 FOR UPDATE', [payId]);
    await t(`INSERT INTO sub_payment_waivers(sub_payment_id,status,reason,recorded_by) VALUES ($1,'Not Required',$2,$3)
      ON CONFLICT (sub_payment_id) DO UPDATE SET status='Not Required', document_id=NULL, reason=$2, recorded_by=$3, recorded_at=now(), own_file=true`, [payId, reason, user.id]);
    return o ?? null;
  });
  await dropUnused(old?.document_id, old?.own_file);
  return { ok: true, status: 'Not Required' };
}
// Takes the answer off a payment again (the wrong file, or Not Required by mistake): the payment is back to "no waiver on file".
export async function clearSubWaiver(projectId, payId) {
  const old = await tx(async (t) => {
    await lockProjects(t, [projectId]); await paymentOf(t, projectId, payId);
    const [o] = await t('DELETE FROM sub_payment_waivers WHERE sub_payment_id=$1 RETURNING document_id, own_file', [payId]); if (!o) throw new HttpError(404, 'This payment has no waiver on file.');
    return o;
  });
  await dropUnused(old.document_id, old.own_file);
  return { ok: true, fileKept: !!old.document_id && !old.own_file };
}
// The words of the warning, in one place: which payment has no waiver, and that nothing is stopped.
const warningFor = (vendor, p) => `No lien waiver is on file for the last payment to ${vendor} on this project: ${usd(toCents(p.amount))} paid on ${longDay(p.date)}${p.bill ? ` (bill ${p.bill})` : ''}. Ask them for the signed waiver, or mark that payment Not Required with the reason. This is a reminder only: the payment is not stopped.`;
// The latest of a list of payments ({ id, date, amount, bill, waiver }). Of several on the same day, one with no waiver comes first.
const latest = (list) => list.reduce((a, p) => (!a || p.date > a.date || (p.date === a.date && !p.waiver && a.waiver) ? p : a), null);

// Costs & Payables: every payment gets its waiver (or none), and every subcontractor the warning about their last payment on this
// project, whichever of their subcontracts it was paid on.
export async function withWaivers(costs) {
  const ids = costs.vendors.flatMap((v) => v.bills.flatMap((b) => b.payments.map((p) => p.id)));
  const rows = ids.length ? await q(`SELECT w.sub_payment_id, w.status, w.document_id, w.reason, w.recorded_at, u.name, u.email FROM sub_payment_waivers w LEFT JOIN app_users u ON u.id=w.recorded_by WHERE w.sub_payment_id = ANY($1::uuid[])`, [ids]) : [];
  const by = new Map(rows.map((w) => [w.sub_payment_id, { status: w.status, documentId: w.document_id, reason: w.reason, at: w.recorded_at, by: w.name || w.email || 'Someone' }]));
  const bySub = new Map();
  const vendors = costs.vendors.map((v) => ({ ...v, bills: v.bills.map((b) => ({ ...b, payments: b.payments.map((p) => { const out = { ...p, waiver: by.get(p.id) ?? null }; (bySub.get(v.subcontractorId) ?? bySub.set(v.subcontractorId, []).get(v.subcontractorId)).push({ id: p.id, date: String(p.date).slice(0, 10), amount: p.amount, bill: b.number, waiver: out.waiver?.status ?? null }); return out; }) })) }));
  return { ...costs, vendors: vendors.map((v) => { const last = latest(bySub.get(v.subcontractorId) ?? []); return { ...v, lastPayment: last, waiverWarning: last && !last.waiver ? warningFor(v.vendor, last) : null }; }) };
}
// Compliance, Subcontractor Payment Approvals: a request that is waiting or approved carries the same warning, so the owner sees it
// before approving and the office before recording the payment.
export async function withPreviousWaiver(requests) {
  const open = requests.filter((r) => ['Requested', 'Approved'].includes(r.status) && r.subcontractorId); if (!open.length) return requests;
  const rows = await q(`SELECT sc.project_id, sc.subcontractor_id, sp.id, sp.paid_date AS date, sp.amount, si.number AS bill, w.status AS waiver
    FROM sub_payments sp JOIN sub_invoices si ON si.id=sp.sub_invoice_id JOIN sub_commitments sc ON sc.id=si.commitment_id LEFT JOIN sub_payment_waivers w ON w.sub_payment_id=sp.id
    WHERE sc.project_id = ANY($1::uuid[]) AND sc.subcontractor_id = ANY($2::uuid[])`, [[...new Set(open.map((r) => r.projectId))], [...new Set(open.map((r) => r.subcontractorId))]]);
  const key = (a, b) => a + ':' + b, by = new Map();
  for (const p of rows) (by.get(key(p.project_id, p.subcontractor_id)) ?? by.set(key(p.project_id, p.subcontractor_id), []).get(key(p.project_id, p.subcontractor_id))).push(p);
  return requests.map((r) => { if (!open.includes(r)) return r; const last = latest(by.get(key(r.projectId, r.subcontractorId)) ?? []); return { ...r, waiverWarning: last && !last.waiver ? warningFor(r.vendor, last) : null }; });
}
// The blank waiver to send a subcontractor: the same form, with the sub as lienor and our company as its customer, the amount and the
// through date filled in, and the date and signature left to them. It is not kept: the signed one they send back is.
export async function subForm(projectId, commitmentId, b) {
  const kind = kindOf(b?.kind), amount = money(b?.amount, 'Amount'); if (!(amount > 0)) throw bad('Amount must be greater than zero.');
  const through = dateStr(b?.throughDate, 'Through Date', true), p = await projectOf(q, projectId);
  const [c] = await q('SELECT s.name FROM sub_commitments sc JOIN subcontractors s ON s.id=sc.subcontractor_id WHERE sc.id=$1 AND sc.project_id=$2', [commitmentId, projectId]); if (!c) throw new HttpError(404, 'Subcontract not found.');
  const owner = b.ownerName === undefined ? p.client : text(b.ownerName, 'Owner Name', { max: 200, required: false });
  const bytes = await waiverPdf({ kind, amount: toCents(amount), through, dated: null, lienor: c.name, customer: (await company()).name, owner, property: [p.name, place(p.address, p.city, p.state, p.zip)].filter(Boolean), reference: '' });
  return { name: `${kind} Lien Waiver Form - ${fileSafe(c.name).slice(0, 60)} - ${fileSafe(p.name).slice(0, 60)}.pdf`, mime: 'application/pdf', bytes };
}
