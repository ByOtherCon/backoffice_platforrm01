// Real production rates. Three pieces:
//  - askQuantities: the window that asks for the quantity really installed per trade when a project is closed (it can be skipped);
//  - quantitiesCard: the Quantities Installed card on a project's Labor tab, with each trade's real hours per unit;
//  - productionRatesCard: Admin, AI Estimating, Production Rates From Finished Jobs (the company average per trade and unit).
// Hours and quantities only: no pay rate, labor cost or price is shown or loaded here. The server works out every figure.
import { h, guard, modal, formModal, field } from '/ui.js';
const qty = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }));
const hrs = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 }));
const rate = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US', { maximumSignificantDigits: 4 }));   // four significant figures, the same digits the server keeps
const th = (t, n) => h('th', { class: n ? 'n' : '' }, t), td = (t, n) => h('td', { class: n ? 'n' : '' }, t);

// The form with one line per trade: Quantity Installed and its Unit. `skip` is the word on the button that leaves without saving.
function quantitiesForm({ api, projectId, title, intro, trades, skip, onSaved }) {
  const err = h('div'); let saving = false, bg;
  const lines = trades.map((t) => {
    const q = h('input', { type: 'number', step: '0.01', min: '0', value: t.quantity ?? '', 'aria-label': `Quantity Installed, ${t.name}`, style: 'width:9rem' });
    const u = h('select', { 'aria-label': `Unit, ${t.name}` }, t.units.map((x) => h('option', { value: x }, x))); u.value = t.unit && t.units.includes(t.unit) ? t.unit : t.units[0];
    return { t, q, u, was: `${t.quantity ?? ''}|${t.unit ?? ''}` };
  });
  const save = guard(err, async (e) => {
    e.preventDefault(); if (saving) return;
    // only the trades that were changed are sent; an emptied quantity clears that trade
    const changed = lines.filter((l) => `${l.q.value === '' ? '' : Number(l.q.value)}|${l.q.value === '' ? '' : l.u.value}` !== l.was).map((l) => ({ id: l.t.id, quantity: l.q.value, unit: l.u.value }));
    if (!changed.length) { bg.remove(); onSaved?.(false); return; }
    saving = true; try { await api('PUT', `/projects/${projectId}/quantities`, { trades: changed }); bg.remove(); onSaved?.(true); } finally { saving = false; }
  });
  bg = modal(title, h('form', { onsubmit: save },
    h('p', { class: 'muted', style: 'margin-top:0' }, intro),
    h('div', { class: 'scroll' }, h('table', { class: 'nostack' }, h('thead', {}, h('tr', {}, th('Trade'), th('Time Clock Hours', 1), th('Quantity Installed'), th('Unit'))),
      h('tbody', {}, lines.map((l) => h('tr', {}, td(l.t.name), td(l.t.worked > 0 ? hrs(l.t.worked) : h('span', { class: 'muted', title: 'No Time Clock hours on this trade, so it will have no rate. A quantity is optional.' }, 'None'), 1), h('td', {}, l.q), h('td', {}, l.u)))))),
    h('p', { class: 'muted', style: 'font-size:13px' }, 'The first units offered are the ones the Price Calculator uses for that trade; any unit on the list may be chosen. Leave a quantity empty when it is not known. A trade with no Time Clock hours (subcontractors only) gets no rate.'), err,
    h('div', { class: 'row', style: 'margin-top:1rem;justify-content:flex-end;gap:.5rem' }, h('button', { type: 'button', onclick: () => { bg.remove(); onSaved?.(false); } }, skip), h('button', { class: 'primary', type: 'submit' }, 'Save Quantities'))), { mode: 'edit' });
  return bg;
}

// Asked right after a project is marked inactive. Skipping is allowed: the Labor tab then shows Quantities Missing until they are typed.
export async function askQuantities({ api, projectId, projectName }) {
  const d = await api('GET', `/projects/${projectId}/quantities`);
  if (!d.missing) return;   // asked only while a trade our crew worked on has no quantity: nothing to ask on a job with no Time Clock hours, or one already filled in
  quantitiesForm({ api, projectId, title: `Quantities Installed · ${projectName}`, trades: d.trades, skip: 'Skip For Now',
    intro: 'This project is now closed. Type the real quantity installed for each trade, with its unit (for example LF of wall or SF of ceiling). With the Time Clock hours this gives the real hours per unit, used to check future estimates. You can skip this and fill it in later on the project\'s Labor tab.' });
}

// `p` is the project, `canEdit` the office, `owner` the owner (the only one who leaves a job out of the company average).
export async function quantitiesCard({ api, p, canEdit, owner, reload }) {
  const id = p.project.id, err = h('div');
  let d; try { d = await api('GET', `/projects/${id}/quantities`); } catch (e) { return h('div', { class: 'card' }, h('h2', {}, 'Quantities Installed'), h('p', { class: 'muted' }, e.message)); }
  // an open project with nothing typed: nothing to show yet (the quantities are asked for when it is closed)
  if (!d.closed && !d.trades.some((t) => t.quantity != null)) return '';
  const editAll = () => quantitiesForm({ api, projectId: id, title: `Quantities Installed · ${p.project.name}`, trades: d.trades, skip: 'Cancel', onSaved: (saved) => { if (saved) reload(); },
    intro: 'The real quantity installed for each trade, with its unit. With the Time Clock hours this gives the real hours per unit.' });
  const leaveOut = (t) => { const why = h('input', { maxlength: '300', placeholder: 'For example: night work in an open store' });
    formModal(`Leave Out · ${t.name}`, [field('Reason', why, 'wide'), h('p', { class: 'muted wide', style: 'margin:0' }, 'This job\'s trade is left out of the company average. Its quantity and hours stay here and it can be put back at any time.')],
      async () => { await api('PUT', `/projects/${id}/quantities/${t.id}/leave-out`, { leftOut: true, reason: why.value }); reload(); }, 'Leave Out'); };
  const putBack = (t) => guard(err, async () => { await api('PUT', `/projects/${id}/quantities/${t.id}/leave-out`, { leftOut: false }); reload(); });
  const average = (t) => (t.leftOut ? [h('span', { class: 'pill Pending' }, 'Left Out'), h('div', { class: 'muted lb-note', style: 'white-space:normal' }, `${t.leftOutReason || ''}${t.leftOutBy ? ` · ${t.leftOutBy}` : ''}`)]
    : t.counted ? h('span', { class: 'pill Approved' }, 'Counted') : t.hoursPerUnit != null ? h('span', { class: 'muted', title: 'Counted once the project is closed' }, 'When Closed') : h('span', { class: 'muted' }, '—'));
  const noRate = (t) => (t.worked > 0 ? (d.closed ? h('span', { class: 'pill Missing' }, 'Quantity Missing') : h('span', { class: 'muted' }, '—')) : h('span', { class: 'muted' }, 'No Time Clock Hours: No Rate'));
  const rows = d.trades.map((t) => h('tr', {}, td(t.name), td(t.quantity == null ? h('span', { class: 'muted' }, 'Not Typed') : `${qty(t.quantity)} ${t.unit}`, 1), td(t.worked > 0 ? hrs(t.worked) : h('span', { class: 'muted' }, 'None'), 1),
    t.hoursPerUnit == null ? h('td', { colspan: 2 }, noRate(t)) : [td(`${rate(t.hoursPerUnit)} h per ${t.unit}`, 1), td(`${qty(t.unitsPerHour)} ${t.unit} per h`, 1)],
    h('td', {}, average(t)), owner ? h('td', {}, t.leftOut ? h('button', { class: 'small', type: 'button', onclick: putBack(t) }, 'Put Back') : t.hoursPerUnit != null ? h('button', { class: 'small', type: 'button', onclick: () => leaveOut(t) }, 'Leave Out') : '') : ''));
  return h('div', { class: 'card' }, h('div', { class: 'row spread', style: 'flex-wrap:wrap;gap:.5rem' }, h('h2', {}, 'Quantities Installed', d.missing ? h('span', { class: 'pill Missing', style: 'margin-left:.5rem' }, 'Quantities Missing') : ''),
    canEdit && d.trades.length ? h('button', { class: d.missing ? 'primary' : '', type: 'button', onclick: editAll }, d.trades.some((t) => t.quantity != null) ? 'Edit Quantities' : 'Type Quantities') : ''),
    h('p', { class: 'muted' }, 'The real quantity installed per trade, asked for when the project is closed. Hours Per Unit is the Time Clock hours costed to the trade divided by the quantity. Closed projects are counted in the company average in Admin, AI Estimating, unless the owner leaves one out.'
      + (d.closed ? '' : ' This project is open, so it is not counted yet.')), err,
    d.trades.length ? h('div', { class: 'scroll' }, h('table', { class: 'lb-table' }, h('thead', {}, h('tr', {}, th('Trade'), th('Quantity Installed', 1), th('Time Clock Hours', 1), th('Hours Per Unit', 1), th('Units Per Hour', 1), th('Company Average'), owner ? th('') : '')), h('tbody', {}, rows)))
      : h('p', { class: 'muted' }, 'This project has no trades.'));
}

// Admin, AI Estimating. `owner` may leave a job out or put it back from the list of jobs behind a rate.
export async function productionRatesCard({ api, owner, render }) {
  const err = h('div'), title = 'Production Rates From Finished Jobs';
  let d; try { d = await api('GET', '/estimating/production-rates'); } catch (e) { return h('div', { class: 'card' }, h('h2', {}, title), h('p', { class: 'muted' }, e.message)); }
  const R = d.rules;
  const setOut = (j, leftOut, reason) => api('PUT', `/projects/${j.projectId}/quantities/${j.id}/leave-out`, { leftOut, reason });
  const jobs = (r) => { const list = h('table', { class: 'nostack' }, h('thead', {}, h('tr', {}, th('Project'), th(`Quantity (${r.unit})`, 1), th('Time Clock Hours', 1), th(`Hours Per ${r.unit}`, 1), th('Company Average'), owner ? th('') : '')),
    h('tbody', {}, r.jobList.map((j) => h('tr', { class: j.leftOut ? 'muted' : '' }, h('td', { style: 'white-space:normal' }, h('a', { href: `#/projects/${j.projectId}/labor` }, j.project)), td(qty(j.quantity), 1), td(hrs(j.worked), 1), td(rate(j.hoursPerUnit), 1),
      h('td', { style: 'white-space:normal' }, j.leftOut ? [h('span', { class: 'pill Pending' }, 'Left Out'), j.leftOutReason ? ` ${j.leftOutReason}` : ''] : h('span', { class: 'pill Approved' }, 'Counted')),
      owner ? h('td', {}, j.leftOut ? h('button', { class: 'small', type: 'button', onclick: guard(err, async () => { await setOut(j, false); bg.remove(); render(); }) }, 'Put Back')
        : h('button', { class: 'small', type: 'button', onclick: () => { const why = h('input', { maxlength: '300', placeholder: 'For example: night work in an open store' });
          formModal(`Leave Out · ${j.project} · ${r.trade}`, [field('Reason', why, 'wide'), h('p', { class: 'muted wide', style: 'margin:0' }, 'The job is left out of the company average. Its quantity and hours stay on the project and it can be put back at any time.')], async () => { await setOut(j, true, why.value); bg.remove(); render(); }, 'Leave Out'); } }, 'Leave Out')) : ''))));
    const bg = modal(`${r.trade} · Per ${r.unit}`, h('div', {}, h('p', { class: 'muted', style: 'margin-top:0' }, 'Every closed project behind this rate. A job left out stays here and is not in the average.'), h('div', { class: 'scroll' }, list)), { mode: 'info' }); };
  const range = (r) => (r.jobs < 2 ? h('span', { class: 'muted' }, '—') : [`${rate(r.best.hoursPerUnit)} to ${rate(r.worst.hoursPerUnit)}`, h('div', { class: 'muted lb-note', style: 'white-space:normal' }, `Best: ${r.best.project} · Worst: ${r.worst.project}`)]);
  const rows = d.rates.map((r) => h('tr', {}, td(r.trade), td(r.unit),
    td(r.jobs ? [`${rate(r.hoursPerUnit)} h per ${r.unit}`, h('div', { class: 'muted lb-note' }, `${qty(r.unitsPerHour)} ${r.unit} per h`)] : h('span', { class: 'muted' }, 'Every Job Left Out'), 1),
    td([String(r.jobs), r.leftOut ? h('div', { class: 'muted lb-note' }, `${r.leftOut} left out`) : ''], 1), h('td', {}, r.jobs ? range(r) : h('span', { class: 'muted' }, '—')),
    h('td', { style: 'white-space:normal' }, r.estimatingRate == null ? h('span', { class: 'muted' }, 'No Estimating Rate In This Unit') : `${rate(r.estimatingRate)} h per ${r.unit}`),
    h('td', {}, r.toldToAi ? h('span', { class: 'pill Approved' }, 'Yes') : h('span', { class: 'muted', title: `Told to the AI from ${R.minJobsForAi} finished jobs` }, `Not Yet (${r.jobs} of ${R.minJobsForAi})`)),
    h('td', {}, h('button', { class: 'small', type: 'button', onclick: () => jobs(r) }, 'Show Jobs'))));
  return h('div', { class: 'card' }, h('h2', {}, title),
    h('p', { class: 'muted', style: 'margin-top:0' }, `The real hours of our own crew per unit installed, from closed projects: the Time Clock hours costed to a trade over the quantity typed at close-out (project, Labor tab). The average is weighted by quantity: all the hours over all the quantity. Estimate With AI is given a rate once it has at least ${R.minJobsForAi} finished jobs behind it, only as a check: it flags a trade whose estimated labor hours per unit are more than ${R.aiFlagPct}% away, with both numbers. It never changes the estimating sheet or a price. Hours and quantities only.`), err,
    d.rates.length ? h('div', { class: 'scroll' }, h('table', { class: 'lb-table' }, h('thead', {}, h('tr', {}, th('Trade'), th('Unit'), th('Real Average', 1), th('Jobs', 1), th('Range (Best To Worst Job)'), th('Estimating Rate'), th('Told To The AI'), th(''))), h('tbody', {}, rows)))
      : h('p', { class: 'muted' }, 'No rates yet. A rate appears once a project is closed with a quantity typed for a trade that has Time Clock hours.'),
    owner ? '' : h('p', { class: 'muted' }, 'Only the owner leaves a job out of the average.'));
}
