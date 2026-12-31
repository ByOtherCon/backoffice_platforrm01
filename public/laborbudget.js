// The Labor Budget card on a project's Labor tab: Budget Hours per trade, the hours worked against them, percent complete and the
// projected hours at finish. Hours only: no pay rate and no labor cost is shown or loaded here. The server works out every figure.
import { h, guard, formModal, field, day } from '/ui.js';
const hrs = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 }));
const th = (t, n) => h('th', { class: n ? 'n' : '' }, t), td = (t, n) => h('td', { class: n ? 'n' : '' }, t);

// `api` is the page's own request function, `p` the project, `reload` redraws the tab.
export async function laborBudgetCard({ api, p, canEdit, reload }) {
  const base = `/projects/${p.project.id}/labor-budget`, err = h('div');
  let o; try { o = await api('GET', base); } catch (e) { return h('div', { class: 'card' }, h('h2', {}, 'Labor Budget'), h('p', { class: 'muted' }, e.message)); }
  const R = o.rules;

  const edit = (t) => {
    const usingApp = t.percent?.source === 'payapp', was = { budget: t.budgetHours ?? '', pct: !usingApp && t.typedPercent ? t.typedPercent.value : '' };
    const f = { budget: h('input', { type: 'number', step: '0.01', min: '0', value: was.budget, placeholder: 'Empty = No Budget' }), pct: h('input', { type: 'number', step: '0.01', min: '0', max: '100', value: was.pct, placeholder: usingApp ? `Now ${t.percent.value}% from Pay Application ${t.percent.payApplication}` : '0 to 100' }) };
    formModal(`Labor Budget · ${t.name}`, [
      field('Budget Hours', f.budget), field('Percent Complete', f.pct),
      h('p', { class: 'muted wide', style: 'margin:0' }, `Budget Hours are the hours of our own crew this trade should take.${t.addedHours ? ` Approved change orders add ${hrs(t.addedHours)} hours on top.` : ' Added Hours on an approved change order are added on top.'} `
        + (usingApp ? `Percent Complete now comes from Pay Application ${t.percent.payApplication}, submitted ${day(t.percent.date)}. Type a number here to use yours instead, until the next pay application is submitted.` : 'Percent Complete is dated today when you save it. A pay application submitted after that replaces it, once it bills this trade.'))],
    async () => {
      const b = {}; if (String(f.budget.value) !== String(was.budget)) b.budgetHours = f.budget.value; if (String(f.pct.value) !== String(was.pct)) b.percentComplete = f.pct.value;
      if (!Object.keys(b).length) return;
      await api('PUT', `${base}/${t.id}`, b); reload();
    });
  };

  const bar = (t) => (t.budget == null ? (t.noBudget ? h('span', { class: 'pill lb-none' }, 'No Budget') : h('span', { class: 'muted' }, '—'))
    : h('div', { class: 'lb-used' }, h('div', { class: `lb-bar ${t.level}`, role: 'img', 'aria-label': `${t.percentUsed}% of budget hours used` }, h('i', { style: `width:${Math.min(100, Math.max(0, t.percentUsed))}%` })), h('span', { class: `lb-pct ${t.level}` }, `${t.percentUsed}%`)));
  const pctCell = (t) => (t.percent ? [`${t.percent.value}%`, h('div', { class: 'muted lb-note' }, t.percent.source === 'payapp' ? `From Pay Application ${t.percent.payApplication} · ${day(t.percent.date)}` : `Typed ${day(t.percent.date)}${t.percent.by ? ' by ' + t.percent.by : ''}`)] : h('span', { class: 'muted' }, '—'));
  const projected = (t) => (t.projected == null ? h('span', { class: 'muted', title: t.percent && t.percent.value < R.projectionFromPct ? `Shown once the trade is at least ${R.projectionFromPct}% complete` : '' }, '—') : hrs(t.projected));
  const overUnder = (t) => (t.overHours == null ? h('span', { class: 'muted' }, '—') : t.overHours > 0 ? h('span', { class: t.projectedOver ? 'lb-pct red' : 'lb-pct amber' }, `Over Budget: ${hrs(t.overHours)} h (${t.overPct}%)`)
    : t.overHours < 0 ? h('span', { class: 'lb-pct ok' }, `Under Budget: ${hrs(-t.overHours)} h (${-t.overPct}%)`) : 'On Budget');
  const budgetCell = (t) => (t.budget == null ? h('span', { class: 'muted' }, t.addedHours ? `Not Set (change orders add ${hrs(t.addedHours)})` : 'Not Set') : [hrs(t.budget), t.addedHours ? h('div', { class: 'muted lb-note' }, `${hrs(t.budgetHours)} + ${hrs(t.addedHours)} from change orders`) : '']);

  const rows = o.trades.map((t) => h('tr', {}, td(t.name), h('td', { class: 'n' }, budgetCell(t)), td(hrs(t.worked), 1), h('td', {}, bar(t)), h('td', { class: 'n' }, t.hoursLeft == null ? h('span', { class: 'muted' }, '—') : t.hoursLeft < 0 ? h('span', { class: 'lb-pct red' }, `${hrs(-t.hoursLeft)} over`) : hrs(t.hoursLeft)),
    h('td', {}, pctCell(t)), h('td', { class: 'n' }, projected(t)), h('td', {}, overUnder(t)), canEdit ? h('td', {}, h('button', { class: 'small', onclick: guard(err, () => edit(t)) }, 'Edit')) : ''));
  const extra = [[o.wholeJobHours, 'Whole Job (Supervisors)'], [o.projectLevelHours, 'Project-Level (No Trade)']].filter(([n]) => n > 0)
    .map(([n, name]) => h('tr', {}, h('td', { class: 'muted' }, name), td(''), td(hrs(n), 1), h('td', { class: 'muted', colspan: canEdit ? 6 : 5 }, 'Counts against no trade\'s budget')));
  // the total line never nets one trade's overrun against another's spare hours without saying so
  const left = o.totals.budget == null ? 0 : o.totals.budget - o.totals.workedOnBudget, over = o.totals.tradesOver || 0, overNote = over ? ` · ${over} ${over === 1 ? 'trade' : 'trades'} over ${over === 1 ? 'its' : 'their'} budget` : '';
  return h('div', { class: 'card' }, h('h2', {}, 'Labor Budget'),
    h('p', { class: 'muted' }, `Hours Worked are the Time Clock days costed to this project and trade. The bar turns amber at ${R.amberPct}% of the budget and red at ${R.redPct}%. Projected Hours At Finish is Hours Worked divided by Percent Complete, shown from ${R.projectionFromPct}% complete.`
      + (canEdit ? ' Press Edit to type a trade\'s Budget Hours or Percent Complete.' : '')), err,
    o.trades.length ? h('div', { class: 'scroll' }, h('table', { class: 'lb-table' }, h('thead', {}, h('tr', {}, th('Trade'), th('Budget Hours', 1), th('Hours Worked', 1), th('Percent Of Budget Used'), th('Hours Left', 1), th('Percent Complete'), th('Projected Hours At Finish', 1), th('Over Or Under Budget'), canEdit ? th('') : '')),
      h('tbody', {}, rows, extra),
      o.totals.budget == null ? '' : h('tfoot', {}, h('tr', { class: 'total' }, td('Trades With A Budget'), td(hrs(o.totals.budget), 1), td(hrs(o.totals.workedOnBudget), 1), h('td', { colspan: canEdit ? 6 : 5 }, left < 0 ? h('span', { class: 'lb-pct red' }, `${hrs(-left)} hours over across them${overNote}`) : [`${hrs(left)} hours left across them`, over ? h('span', { class: 'lb-pct red' }, overNote) : ''])))))
      : h('p', { class: 'muted' }, 'This project has no trades yet.'));
}
