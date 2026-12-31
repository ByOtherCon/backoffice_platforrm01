// Proposals and change order proposals on a live project (Change Orders tab). The form makes the company's official proposal document:
// a PDF preview first, then Save keeps the .docx and .pdf with the project. Edit makes a new revision; Mark Approved adds the change orders.
// Everything is inserted with textContent (never innerHTML).
import { h, usd, notice, guard, modal, field, todayStr, day, when } from '/ui.js';
let C;
export const init = (c) => { C = c; };
const api = (...a) => C.api(...a);

const TONE = { Draft: '', Sent: 'Pending', Approved: 'Approved', Rejected: 'Rejected' };
const pill = (s) => h('span', { class: 'pill ' + TONE[s] }, s);
const fileLink = (f, label) => (f ? h('a', { href: `/api/documents/${f.id}/file`, target: '_blank', rel: 'noopener', title: f.name }, label) : '');

// The form: new (no proposal) or a new revision of an existing one. Save works only after a preview of exactly what is in the form.
export function proposalForm(p, nextNumber, onSaved, existing = null) {
  const pid = p.project.id, last = existing?.latest?.input, onProject = new Set(p.trades.map((t) => t.tradeId));
  const all = C.state.trades.filter((t) => !t.archived || onProject.has(t.id));
  const f = { title: h('input', { value: last?.title ?? '', placeholder: 'What the work is, for example Added Walls At Suite 200' }), number: h('input', { value: existing ? existing.number : nextNumber, disabled: !!existing }), date: h('input', { type: 'date', value: todayStr() }) };
  const rows = h('div'), total = h('strong'), err = h('div'), previewBox = h('div'), saveBtn = h('button', { class: 'primary', type: 'button', disabled: true }, existing ? `Save As Rev ${(existing.latest?.rev ?? -1) + 1}` : 'Save Proposal');
  let previewed = null, previewUrl = null;
  const tradeRow = (t = {}) => {
    const sel = h('select', {}, h('option', { value: '' }, 'Choose trade…'),
      h('optgroup', { label: 'On This Project' }, all.filter((x) => onProject.has(x.id)).map((x) => h('option', { value: x.id }, x.name))),
      h('optgroup', { label: 'Other Trades' }, all.filter((x) => !onProject.has(x.id)).map((x) => h('option', { value: x.id }, x.name))));
    sel.value = t.tradeId || '';
    const scope = h('textarea', { rows: 5, placeholder: 'One scope line per bullet. Start a line with two spaces for a sub-bullet.' }); scope.value = t.scope ?? '';
    const excl = h('textarea', { rows: 2, placeholder: 'Optional. One per line.' }); excl.value = t.exclusions ?? '';
    const price = h('input', { type: 'number', step: '0.01', min: '0', value: t.price ?? '', style: 'max-width:10rem' });
    const row = h('div', { class: 'card', style: 'background:var(--surface-2,transparent);margin:.5rem 0;padding:.7rem;position:relative' },
      h('button', { type: 'button', class: 'small danger', style: 'position:absolute;top:.5rem;right:.5rem;z-index:1', onclick: () => { row.remove(); changed(); } }, 'Remove'),
      h('div', { class: 'form', style: 'padding-right:5.5rem' }, field('Trade', sel), field('Price', price)),
      h('div', { class: 'form', style: 'margin-top:.5rem' }, field('Scope', scope, 'wide'), field('Exclusions / Notes', excl, 'wide')));
    row._get = () => ({ tradeId: sel.value, scope: scope.value, exclusions: excl.value, price: price.value });
    rows.append(row); changed();
  };
  const body = () => ({ title: f.title.value, number: f.number.value, date: f.date.value, trades: [...rows.children].map((r) => r._get()), ...(existing ? { proposalId: existing.id } : {}) });
  // whole dollars, rounded up, as the document prints them
  function changed() {
    total.textContent = usd([...rows.children].reduce((n, r) => n + (Number(r._get().price) > 0 ? Math.ceil(Math.round(Number(r._get().price) * 100) / 100) : 0), 0));
    const same = previewed !== null && previewed === JSON.stringify(body()); saveBtn.disabled = !same;
    if (previewed !== null && !same) notice(previewBox, 'The form changed since the last preview. Press Preview PDF again before saving.', 'muted');
  }
  const preview = guard(err, async () => {
    const win = window.open('', '_blank');   // opened now, while the click still counts, so the browser does not block it
    try {
      const sent = body(), res = await fetch(`/api/projects/${pid}/proposals/preview`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sent) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'The preview could not be made.');
      if (previewUrl) URL.revokeObjectURL(previewUrl); previewUrl = URL.createObjectURL(await res.blob());
      if (win) win.location.href = previewUrl;
      previewed = JSON.stringify(sent); saveBtn.disabled = false;
      previewBox.replaceChildren(h('div', { class: 'ok' }, 'Preview ready. Check it, then press Save. ', h('a', { href: previewUrl, target: '_blank', rel: 'noopener' }, 'Open The Preview')));
    } catch (e) { if (win) win.close(); throw e; }
  });
  saveBtn.onclick = guard(err, async () => {
    saveBtn.disabled = true;
    try {
      const b = body(); delete b.proposalId;
      const r = existing ? await api('PUT', `/projects/${pid}/proposals/${existing.id}`, b) : await api('POST', `/projects/${pid}/proposals`, b);
      bg.remove(); onSaved(r);
    } finally { saveBtn.disabled = previewed !== JSON.stringify(body()); }
  });
  const content = h('div', { style: 'min-width:min(52rem,92vw)', oninput: changed, onchange: changed },
    h('p', { class: 'muted', style: 'font-size:13px;margin:.2rem 0 .6rem' }, `Made on the byOther change order template (Admin, AI Estimating) for ${p.project.gc}: ${p.project.name}. Prices print as whole dollars, rounded up.${existing ? ' Saving makes a new revision; the earlier files stay.' : ''}`),
    h('div', { class: 'form' }, field('Title', f.title, 'wide'), field('Number', f.number), field('Date', f.date)),
    h('h3', { style: 'margin:.9rem 0 .2rem' }, 'Trades'), rows,
    h('div', { class: 'row spread' }, h('button', { type: 'button', class: 'small', onclick: () => tradeRow() }, '+ Add Trade'), h('span', {}, 'Total: ', total)),
    err, previewBox,
    h('div', { class: 'row', style: 'margin-top:1rem;justify-content:flex-end;gap:.5rem' }, h('button', { type: 'button', onclick: () => bg.remove() }, 'Cancel'), h('button', { type: 'button', onclick: preview }, 'Preview PDF'), saveBtn));
  (last?.trades?.length ? last.trades : [{}]).forEach(tradeRow);
  const bg = modal(existing ? `Edit ${existing.number} (New Revision)` : 'New Proposal / Change Order', content, { mode: existing ? 'edit' : 'new' });
  new MutationObserver((_, ob) => { if (!document.body.contains(bg)) { ob.disconnect(); if (previewUrl) URL.revokeObjectURL(previewUrl); } }).observe(document.body, { childList: true });
  return bg;
}

// How long a pending change order or proposal has been waiting, in plain words: "12 Days Since Sent", "Added Today". Empty when the date is not known.
export const ageText = (x) => { if (x.ageDays == null) return ''; const from = x.ageFrom[0].toUpperCase() + x.ageFrom.slice(1); return x.ageDays <= 0 ? `${from} Today` : `${x.ageDays} Day${x.ageDays === 1 ? '' : 's'} Since ${from}`; };
// Shown under the status once everyone has signed by e-signature and it is not approved yet.
export const signedNote = (x) => (x.signedDate ? h('div', { class: 'pos', style: 'font-size:12px' }, `Signed ${day(x.signedDate)}`) : '');
// Signed by everyone: Mark Approved right in the row with the signed date already filled in (one click; the date can be changed first).
// A proposal asks once more before it saves, because approving it adds change orders to the contract; a change order row does not ask.
// Nothing is approved until a person presses it. approve(date) does the saving.
export function signedApprove(x, err, approve) {
  const date = h('input', { type: 'date', value: x.signedDate, title: 'Approved date: filled in with the day it was signed. Change it if the approval is dated differently.', style: 'max-width:9.5rem' });
  return h('span', { class: 'row', style: 'display:inline-flex;gap:.35rem;flex-wrap:nowrap;vertical-align:middle' }, date, h('button', { class: 'small primary', type: 'button', onclick: guard(err, async () => { if (!date.value) throw new Error('Enter the approved date.'); await approve(date.value); }) }, 'Mark Approved'));
}
// Mark Approved: asks for the approved date, then adds one change order per trade.
function approveForm(p, x, reload) {
  const date = h('input', { type: 'date', value: todayStr() }), err = h('div');
  const n = x.latest?.input?.trades?.length ?? 0;
  const bg = modal(`Approve ${x.number}`, h('div', {},
    h('p', {}, `This adds ${n === 1 ? 'one approved change order' : `${n} approved change orders (one per trade)`} for ${usd(x.latest?.total)}, linked to the Rev ${x.latest?.rev} PDF.`),
    h('div', { class: 'form' }, field('Approved date', date)), err,
    h('div', { class: 'row', style: 'margin-top:1rem;justify-content:flex-end;gap:.5rem' }, h('button', { type: 'button', onclick: () => bg.remove() }, 'Cancel'),
      h('button', { class: 'primary', type: 'button', onclick: guard(err, async () => { await api('POST', `/projects/${p.project.id}/proposals/${x.id}/approve`, { approvedDate: date.value }); bg.remove(); reload(); }) }, 'Mark Approved'))), { mode: 'edit' });
}

// The list on the Change Orders tab: every proposal (rejected ones too), its latest files, earlier revisions, and what can be done with it.
export function proposalsCard(p, canEdit, reload) {
  const box = h('div', { class: 'card' }), err = h('div'), pid = p.project.id;
  (async () => {
    let data; try { data = await api('GET', `/projects/${pid}/proposals`); } catch (e) { box.replaceChildren(h('h2', {}, 'Proposals And Change Order Proposals'), h('div', { class: 'err' }, e.message)); return; }
    const status = (x, s) => guard(err, async () => { if (s === 'Rejected' && !confirm(`Mark ${x.number} as rejected? It stays listed.`)) return; await api('POST', `/projects/${pid}/proposals/${x.id}/status`, { status: s }); reload(); });
    const actions = (x) => (!canEdit ? '' : x.status === 'Approved' ? h('span', { class: 'muted' }, `${x.changeOrders} change order${x.changeOrders === 1 ? '' : 's'} added`) : h('div', { class: 'row', style: 'gap:.35rem;flex-wrap:nowrap' },
      h('button', { class: 'small', onclick: () => proposalForm(p, data.nextNumber, reload, x) }, 'Edit'),
      x.status === 'Draft' ? h('button', { class: 'small', onclick: status(x, 'Sent') }, 'Mark Sent') : '',
      x.signedDate ? signedApprove(x, err, async (d) => { const n = x.latest?.input?.trades?.length ?? 0; if (!confirm(`This adds ${n} approved change order${n === 1 ? '' : 's'} for ${usd(x.latest?.total)}. Approve ${x.number}?`)) return; await api('POST', `/projects/${pid}/proposals/${x.id}/approve`, { approvedDate: d }); reload(); }) : h('button', { class: 'small', onclick: () => approveForm(p, x, reload) }, 'Mark Approved'),
      x.status !== 'Rejected' ? h('button', { class: 'small', onclick: status(x, 'Rejected') }, 'Mark Rejected') : ''));
    const files = (x) => h('td', { style: 'white-space:normal' }, x.latest ? h('span', { style: 'white-space:nowrap' }, fileLink(x.latest.pdf, 'PDF'), ' · ', fileLink(x.latest.docx, 'Word')) : '—',
      x.revisions.length > 1 ? h('details', {}, h('summary', { style: 'white-space:nowrap' }, `Earlier Revisions (${x.revisions.length - 1})`), x.revisions.slice(1).map((r) => h('div', { style: 'font-size:13px' }, `${r.rev ? 'Rev ' + r.rev : 'Original'} · ${usd(r.total)} · ${when(r.at)} `, fileLink(r.pdf, 'PDF'), ' · ', fileLink(r.docx, 'Word')))) : '');
    box.replaceChildren(
      h('div', { class: 'row spread' }, h('h2', {}, 'Proposals And Change Order Proposals'), canEdit ? h('button', { class: 'primary', onclick: () => proposalForm(p, data.nextNumber, reload) }, 'New Proposal / Change Order') : ''), err,
      data.proposals.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Number', 'Title', 'Trades', 'Status', 'Revision', 'Date'].map((t) => h('th', {}, t)), h('th', { class: 'n' }, 'Total'), h('th', {}, 'Files'), h('th'))),
        h('tbody', {}, data.proposals.map((x) => h('tr', {}, h('td', {}, x.number), h('td', { style: 'white-space:normal' }, x.title), h('td', { style: 'white-space:normal' }, (x.latest?.input?.trades || []).map((t) => t.name).join(', ')),
          h('td', {}, pill(x.status), x.status === 'Approved' ? h('div', { class: 'muted', style: 'font-size:12px' }, day(x.approvedDate)) : '', ageText(x) ? h('div', { class: 'muted', style: 'font-size:12px' }, ageText(x)) : '', signedNote(x)), h('td', {}, x.latest ? (x.latest.rev ? `Rev ${x.latest.rev}` : 'Original') : '—'),
          h('td', {}, day(x.latest?.input?.date)), h('td', { class: 'n' }, usd(x.latest?.total)), files(x), h('td', {}, actions(x)))))))
        : h('p', { class: 'muted' }, 'No proposals written on this project yet. New Proposal / Change Order makes one on the byOther change order template (Admin, AI Estimating); Mark Approved turns it into change orders.'));
  })();
  box.append(h('h2', {}, 'Proposals And Change Order Proposals'), h('p', { class: 'muted' }, 'Loading…'));
  return box;
}
