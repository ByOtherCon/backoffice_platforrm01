// Lien waivers on a project. Progress Billing: our waiver to the GC for an invoice (conditional before the payment, unconditional once
// the payment is recorded), with the list of the ones produced. Costs & Payables: the waiver on file for each payment to a
// subcontractor, and the blank form to send them. The server decides what may be produced and writes every warning; this page shows it.
import { h, usd, guard, notice, modal, formModal, field, todayStr, day, when, num } from '/ui.js';
const th = (t, n) => h('th', { class: n ? 'n' : '' }, t), td = (t, n) => h('td', { class: n ? 'n' : '' }, t);
const fileUrl = (id) => `/api/documents/${id}/file`;
// What changed since a waiver was produced, as the server found it: its invoice was removed (a reopened pay application, a deleted
// invoice), the invoice asks for another amount now, or the payment behind an unconditional waiver is no longer recorded in full.
const changed = (w) => (w.superseded ? 'For An Earlier Version Of This Invoice' : w.stale ? `For ${usd(w.amount)}, Invoice Changed` : w.paymentRemoved ? 'Payment No Longer Recorded In Full' : '');

// ------------------------------------------------------------------ ours, to the GC (Progress Billing)
// Loaded once for the tab. `tag(number)` is the line under an invoice number, `open(number)` the window, `gone()` the waivers whose
// invoice is no longer listed (a deleted invoice, or a pay application that was reopened).
export async function ourWaivers({ api, p, canEdit, reload }) {
  const base = `/projects/${p.project.id}/lien-waivers`;
  let o; try { o = await api('GET', base); } catch { return { tag: () => '', open: () => {}, gone: () => '', can: () => false }; }
  const of = (number) => o.waivers.filter((w) => w.invoiceNumber === number), inv = (number) => o.invoices.find((i) => i.number === number);
  const made = (list) => h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, th('Waiver'), th('Amount', 1), th('Through'), th('Dated'), th('Produced'), th('By'), th('File'))),
    h('tbody', {}, list.map((w) => h('tr', {}, h('td', { style: 'white-space:normal' }, h('span', { class: 'pill ' + (changed(w) ? 'Missing' : w.kind === 'Unconditional' ? 'Approved' : 'Pending') }, w.kind), changed(w) ? h('div', { class: 'pa-flag' }, changed(w) + (w.paymentRemoved && !w.stale ? `: ${usd(w.owedNow)} is owed on the invoice again.` : '.')) : ''), td(usd(w.amount), 1), td(day(w.throughDate)), td(day(w.dated)), td(when(w.at)), td(w.by),
      h('td', {}, w.documentId ? h('a', { href: fileUrl(w.documentId), target: '_blank', rel: 'noopener' }, 'Open PDF') : h('span', { class: 'muted' }, 'File Removed')))))));
  const open = (number) => {
    const i = inv(number), list = of(number), merr = h('div'); if (!i && !list.length) return;
    const f = { owner: h('input', { value: o.owner || '', maxlength: 200 }), through: h('input', { type: 'date', value: i?.throughDate || '' }), dated: h('input', { type: 'date', value: todayStr() }) };
    const produce = (kind) => guard(merr, async () => {
      const win = window.open('', '_blank');   // opened now, while the click still counts, so the browser does not block it; when it is blocked all the same, the waiver is in the list with Open PDF
      try { const r = await api('POST', base, { invoiceNumber: number, kind, ownerName: f.owner.value, throughDate: f.through.value || null, dated: f.dated.value || null }); if (win) win.location = fileUrl(r.documentId); }
      catch (e) { win?.close(); throw e; }
      bg.remove(); reload();
    });
    const can = canEdit && i && !i.retainageInvoice;
    const bg = modal(`Lien Waivers · Invoice ${number}`, h('div', {},
      i ? h('p', { class: 'muted', style: 'margin-top:0' }, `Invoice ${number}${i.payApplication ? ` (Pay Application ${i.payApplication})` : ''} asks for ${usd(i.amount)}. ${i.retainageInvoice ? 'It is the retainage invoice: the progress-payment waiver does not cover retention, so none is produced for it here.'
        : `The waiver is the Florida progress-payment form for that amount, with ${o.company.name || 'our company (not set yet, so the line is left blank)'} as lienor and ${o.customer} as customer. It is kept in this project's Documents. Print it and sign it by hand.`}`)
        : h('p', { class: 'muted', style: 'margin-top:0' }, `Invoice ${number} is no longer in Progress Billing. These waivers were produced for it earlier.`),
      list.length ? made(list) : h('p', { class: 'muted' }, 'No waiver has been produced for this invoice yet.'),
      can ? h('div', { style: 'margin-top:.9rem' }, h('h3', { style: 'margin:.2rem 0 .4rem' }, 'Produce A Waiver'),
        h('div', { class: 'form' }, field('Owner Of The Property', f.owner), field('Work Furnished Through', f.through), field('Date On The Waiver', f.dated)),
        h('p', { class: 'muted', style: 'font-size:13px;margin:.5rem 0' }, i.paidInFull ? 'The payment for this invoice is recorded in full, so the unconditional waiver can be produced.'
          : `Conditional: given before the payment, and only takes effect when the payment is received. Unconditional: only after the payment for the whole invoice is recorded here. ${usd(i.owed)} is still owed on it.`),
        merr, h('div', { class: 'row', style: 'gap:.5rem;flex-wrap:wrap;justify-content:flex-end' },
          h('button', { type: 'button', onclick: produce('Conditional') }, 'Produce Conditional Waiver'),
          h('button', { type: 'button', class: i.paidInFull ? 'primary' : '', disabled: !i.paidInFull, title: i.paidInFull ? '' : 'Record the payment for the whole invoice first.', onclick: produce('Unconditional') }, 'Produce Unconditional Waiver'))) : ''), { mode: can ? 'edit' : 'info' });
  };
  const tag = (number) => { const list = of(number); return list.length ? h('div', {}, h('button', { class: 'linklike', type: 'button', style: 'font-size:12.5px', onclick: () => open(number) }, `Lien Waivers: ${[...new Set(list.map((w) => w.kind + (changed(w) ? ` (${changed(w)})` : '')))].sort().join(', ')}`)) : ''; };
  const gone = () => { const lost = [...new Set(o.waivers.filter((w) => !inv(w.invoiceNumber)).map((w) => w.invoiceNumber))];
    return lost.length ? h('p', { class: 'muted', style: 'font-size:13px;margin:.6rem 0 0' }, 'Lien waivers were produced for invoices no longer listed here: ', lost.map((n, k) => [k ? ', ' : '', h('button', { class: 'linklike', type: 'button', onclick: () => open(n) }, `Invoice ${n}`)])) : ''; };
  return { tag, open, gone, can: (number) => { const i = inv(number); return !!i && !i.retainageInvoice; } };
}

// ------------------------------------------------------------------ theirs, from the subcontractors (Costs & Payables)
// The reminder that the waiver for the last payment is missing. It never stops anything.
export const waiverWarning = (text, cls = '') => (text ? h('div', { class: ('notice warn ' + cls).trim(), role: 'status', style: 'white-space:normal;font-size:13px;margin:.3rem 0' }, text) : '');

// `payments(v)` is the list of one subcontractor's payments with the waiver on each; `formButton(v)` prints the blank form to send.
export function subWaivers({ api, uploadFile, p, canEdit, reload, err }) {
  const base = `/projects/${p.project.id}`;
  const sendForm = (v, start = {}) => {
    const f = { kind: h('select', {}, h('option', { value: 'Conditional' }, 'Conditional (Before They Are Paid)'), h('option', { value: 'Unconditional' }, 'Unconditional (After They Are Paid)')), amount: num(start.amount ?? ''), through: h('input', { type: 'date', value: start.through || todayStr() }), owner: h('input', { value: p.project.client || '', maxlength: 200 }) };
    if (start.kind) f.kind.value = start.kind;
    formModal(`Lien Waiver Form For ${v.vendor}`, [h('p', { class: 'muted wide' }, `The Florida progress-payment waiver with ${v.vendor} as lienor and our company as their customer. Send it to them to sign; when it comes back, upload it against the payment. The form itself is not kept.`),
      field('Waiver', f.kind), field('Amount', f.amount), field('Work Furnished Through', f.through), field('Owner Of The Property', f.owner)],
      async () => { if (!(Number(f.amount.value) > 0)) throw new Error('Type the amount of the payment the waiver is for.'); if (!f.through.value) throw new Error('Choose the Through date.');
        window.open(`/api${base}/commitments/${v.id}/waiver-form?kind=${encodeURIComponent(f.kind.value)}&amount=${encodeURIComponent(f.amount.value)}&through=${encodeURIComponent(f.through.value)}&owner=${encodeURIComponent(f.owner.value)}`, '_blank', 'noopener'); }, 'Open PDF');
  };
  const notRequired = (pm) => { const why = h('input', { maxlength: 300, placeholder: 'For example: a credit, no money was paid' });
    formModal(`No Waiver Needed · ${usd(pm.amount)} Paid ${day(pm.date)}`, [field('Reason (Required)', why, 'wide')], async () => { await api('PUT', `${base}/sub-payments/${pm.id}/waiver`, { reason: why.value }); reload(); }, 'Mark Not Required'); };
  const upload = (pm) => { const pick = h('input', { type: 'file', accept: '.pdf,.png,.jpg,.jpeg', style: 'display:none', onchange: guard(err, async () => { const file = pick.files[0]; if (!file) return; await uploadFile(`${base}/sub-payments/${pm.id}/waiver`, file); reload(); }) });
    return [pick, h('button', { class: 'small', type: 'button', onclick: () => pick.click() }, pm.waiver?.status === 'On File' ? 'Replace' : 'Upload Signed Waiver')]; };
  const cell = (pm) => { const w = pm.waiver;
    if (!w) return h('span', { class: 'pill Missing' }, 'Missing');
    if (w.status === 'On File') return [h('span', { class: 'pill Valid' }, 'On File'), ' ', h('a', { href: fileUrl(w.documentId), target: '_blank', rel: 'noopener' }, 'Open'), h('div', { class: 'muted', style: 'font-size:12px' }, `${w.by}, ${when(w.at)}`)];
    return [h('span', { class: 'pill' }, 'Not Required'), h('div', { class: 'muted', style: 'font-size:12px;white-space:normal' }, `${w.reason} (${w.by}, ${when(w.at)})`)]; };
  const payments = (v) => {
    const rows = v.bills.flatMap((b) => b.payments.map((pm) => ({ ...pm, bill: b.number }))).sort((a, b) => String(a.date).localeCompare(String(b.date)));
    if (!rows.length) return '';
    return h('table', { class: 'minitable' }, h('thead', {}, h('tr', {}, th('Payment Date'), th('Bill #'), th('Paid', 1), th('Lien Waiver'), canEdit && th(''))),
      h('tbody', {}, rows.map((pm) => h('tr', {}, td(day(pm.date)), td(pm.bill), td(usd(pm.amount), 1), h('td', {}, cell(pm)),
        canEdit && h('td', { style: 'white-space:nowrap' }, upload(pm), ' ', pm.waiver?.status === 'Not Required' ? '' : h('button', { class: 'small', type: 'button', onclick: () => notRequired(pm) }, 'Not Required'), ' ',
          h('button', { class: 'small', type: 'button', title: 'The blank waiver for this payment, to send them', onclick: () => sendForm(v, { amount: pm.amount, through: String(pm.date).slice(0, 10), kind: 'Unconditional' }) }, 'Form'), ' ',
          pm.waiver ? h('button', { class: 'small danger', type: 'button', title: 'Take this waiver off the payment', onclick: guard(err, async () => { if (!confirm(pm.waiver.status === 'On File' ? 'Take the waiver off this payment? The file uploaded for it is removed from Documents. A file that was already in Documents before stays there.' : 'Take Not Required off this payment?')) return; await api('DELETE', `${base}/sub-payments/${pm.id}/waiver`); reload(); }) }, 'Remove') : '')))));
  };
  return { payments, formButton: (v) => h('button', { class: 'small', type: 'button', title: 'The blank lien waiver to send this subcontractor', onclick: () => sendForm(v) }, 'Lien Waiver Form') };
}
