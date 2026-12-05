// AI proposal vs submitted proposal: on the lead after a submission, what the AI proposed next to what was sent, trade by trade, with
// the scope lines the estimator added or removed. And the summary of what the AI learned from all submissions (on the chat page).
// Everything is inserted with textContent (never innerHTML).
import { h, usd, modal } from '/ui.js';

const fmtDay = (d) => (d ? new Date(String(d).slice(0, 10) + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');
const signedUsd = (n) => (n == null ? '—' : (n > 0 ? '+' : '') + usd(n));
const signedPct = (p) => (p == null ? '' : ` (${p > 0 ? '+' : ''}${p.toFixed(1)}%)`);

// One comparison: the totals line, the trades table, and the scope lines that changed.
function comparison(c) {
  const lines = c.trades.filter((t) => t.added.length || t.removed.length);
  return h('div', { style: 'margin-top:.6rem' },
    h('div', { class: 'muted', style: 'font-size:13px' }, `Bid version ${c.version}, submitted ${fmtDay(c.submittedDate)} · compared with AI Preview ${c.preview} (${fmtDay(c.previewDate)}) · for ${c.gc}`),
    h('p', { style: 'margin:.3rem 0' }, h('strong', {}, 'AI proposed '), usd(c.aiTotal), h('strong', {}, ' / Submitted '), usd(c.submittedTotal), h('strong', {}, ' / Difference '), signedUsd(c.diff) + signedPct(c.pct)),
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Trade', 'AI Proposed', 'Submitted', 'Difference', 'Change'].map((x, i) => h('th', { class: [1, 2, 3].includes(i) ? 'n' : '' }, x)))),
      h('tbody', {}, c.trades.map((t) => h('tr', {}, h('td', {}, t.trade), h('td', { class: 'n' }, usd(t.ai)), h('td', { class: 'n' }, usd(t.submitted)), h('td', { class: 'n' }, signedUsd(t.diff) + signedPct(t.pct)), h('td', {}, t.change)))))),
    !c.scopeKnown ? h('p', { class: 'muted', style: 'font-size:13px;margin:.3rem 0 0' }, 'The scope lines of the submitted PDF were not read, so only the prices are compared.')
      : lines.length ? h('details', { style: 'margin-top:.3rem' }, h('summary', { style: 'cursor:pointer' }, `Scope lines that changed (${lines.reduce((n, t) => n + t.added.length + t.removed.length, 0)})`),
        lines.map((t) => h('div', { style: 'margin:.3rem 0' }, h('strong', {}, t.trade),
          t.added.map((l) => h('div', { style: 'white-space:normal' }, h('span', { class: 'pill Approved' }, 'Added'), ' ', l)),
          t.removed.map((l) => h('div', { style: 'white-space:normal' }, h('span', { class: 'pill Rejected' }, 'Removed'), ' ', l)))))
        : h('p', { class: 'muted', style: 'font-size:13px;margin:.3rem 0 0' }, 'No scope lines were added or removed.'));
}

// The lead's card: empty until a submission has been compared (a lead with no AI proposal, or a PDF that was not read, shows nothing).
export function leadCard(api, oppId) {
  const box = h('div');
  api('GET', `/opportunities/${oppId}/ai-vs-submitted`).then((r) => { if (!r.comparisons.length) return;
    box.replaceChildren(h('div', { class: 'card', style: 'margin-top:.8rem;padding:.7rem 1rem' }, h('label', {}, 'AI Proposed vs Submitted'),
      h('p', { class: 'muted', style: 'margin:.2rem 0;font-size:14px' }, 'The last proposal the AI wrote for this lead next to the proposal that was sent. The AI learns from these differences.'),
      r.comparisons.map(comparison))); }).catch(() => {});
  return box;
}

// What the AI learned from past submissions: the same text that is added to its instructions, and the numbers behind it.
export async function learningModal(api) {
  const d = await api('GET', '/estimating/ai-learning');
  const pctText = (p) => (p == null ? '—' : `${p > 0 ? '+' : ''}${p.toFixed(1)}%`);
  const bg = modal('What The AI Learned From Submissions', h('div', {},
    h('p', { class: 'muted' }, 'Each time a proposal is submitted, the last proposal the AI wrote for that lead is compared with what was sent. This summary of the last 12 months is added to the AI\'s instructions so its next proposals start closer to what gets submitted. It is worked out from the numbers, not written by the AI.'),
    d.leads ? h('div', {}, h('p', {}, `From ${d.leads} lead${d.leads === 1 ? '' : 's'}.`),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Trade', 'Leads', 'Price Changed', 'Average Change', 'Removed By Estimator', 'Added By Estimator'].map((x, i) => h('th', { class: i ? 'n' : '' }, x)))),
        h('tbody', {}, d.trades.map((t) => h('tr', {}, h('td', {}, t.trade), h('td', { class: 'n' }, String(t.leads)), h('td', { class: 'n' }, `${t.priceChanged} of ${t.kept}`), h('td', { class: 'n' }, pctText(t.avgPct)), h('td', { class: 'n' }, String(t.removed)), h('td', { class: 'n' }, String(t.added))))))),
      h('details', { style: 'margin-top:.6rem' }, h('summary', { style: 'cursor:pointer' }, 'The text added to the AI\'s instructions'), h('pre', { style: 'white-space:pre-wrap;font-size:13px' }, d.text)))
      : h('p', {}, 'Nothing yet. The AI learns once a lead it wrote a proposal for is submitted.'),
    h('div', { class: 'row', style: 'margin-top:.8rem;justify-content:flex-end' }, h('button', { type: 'button', onclick: () => bg.remove() }, 'Close'))));
}
