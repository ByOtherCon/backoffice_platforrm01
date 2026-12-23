// Past jobs pricing check (no AI): prices per square foot against byOther's own submitted proposals. The check block goes on a preview
// and on the Price Calculator's result; the Past Jobs window gives a rough price for the lead before any takeoff.
import { h, modal } from '/ui.js';
const usd0 = (n) => '$' + Math.round(Number(n)).toLocaleString('en-US');
const psf = (n) => '$' + Number(n).toFixed(2);

// "Past Jobs Check" under a preview's or the calculator's prices
export function checkBlock(p) {
  if (!p) return '';
  if (p.flags?.length || p.trades?.some((t) => t.flag)) {
    const flags = p.flags || p.trades.filter((t) => t.flag).map((t) => t.message);
    return h('div', { class: 'notice warn', style: 'margin-top:.5rem' }, h('strong', {}, `Past Jobs Check: ${flags.length} price${flags.length === 1 ? '' : 's'} out of the usual range`),
      h('ul', { style: 'margin:.3rem 0 0 1.1rem' }, flags.map((f) => h('li', {}, f))), p.notCompared ? h('div', { style: 'margin-top:.2rem' }, p.notCompared) : '',
      h('div', { class: 'muted', style: 'font-size:13px;margin-top:.2rem' }, 'Compared per square foot with byOther\'s submitted proposals. Check the scope and quantities; the price may still be right.'));
  }
  const text = [p.summary, p.notCompared].filter(Boolean).join(' ');
  return text ? h('p', { class: 'muted', style: 'margin:.4rem 0 0' }, 'Past Jobs Check: ' + text) : '';
}

export async function pastJobsModal(api, oppId) {
  const d = await api('GET', `/opportunities/${oppId}/past-jobs`), r = d.rough;
  const size = d.size.sf ? `${Number(d.size.sf).toLocaleString('en-US')} SF${d.size.from === 'Plans' ? ' (read from the plans by the AI)' : ''}` : null;
  const head = h('p', {}, `${d.type}${d.mall ? ', in a mall' : ''}, for ${d.gc}. `, size ? h('strong', {}, size) : h('strong', { class: 'bad' }, 'No Square Feet on the lead yet.'),
    size ? '' : ' Enter it on the lead (Edit) to get a rough price and to check prices against past jobs.');
  const note = h('p', { class: 'muted', style: 'font-size:13px' }, `From ${d.jobs} past job${d.jobs === 1 ? '' : 's'} with Square Feet entered, submitted in the last ${d.months} months: each lead's latest submitted proposal. A trade needs at least ${d.minJobs} past jobs to compare.`
    + (d.noSize ? ` ${d.noSize} other submitted lead${d.noSize === 1 ? ' has' : 's have'} no Square Feet; entering it adds ${d.noSize === 1 ? 'it' : 'them'}.` : ''));
  const table = r.needsSf ? '' : h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Trade', 'Past Jobs', 'Most Were (per SF)', 'Middle (per SF)', 'This GC (middle)', 'Awarded (middle)', 'Rough Price', 'Range'].map((x, i) => h('th', { class: i ? 'n' : '' }, x)))),
    h('tbody', {}, r.trades.map((t) => h('tr', {}, h('td', {}, t.trade),
      ...(t.enough ? [h('td', { class: 'n', title: 'Compared with ' + t.label }, String(t.jobs)), h('td', { class: 'n' }, `${psf(t.perSf.low)} to ${psf(t.perSf.high)}`), h('td', { class: 'n' }, psf(t.perSf.mid)),
        h('td', { class: 'n' }, t.gc ? `${psf(t.gc.mid)} (${t.gc.n})` : '—'), h('td', { class: 'n' }, t.awarded ? `${psf(t.awarded.mid)} (${t.awarded.n})` : '—'), h('td', { class: 'n', style: 'font-weight:700' }, usd0(t.price)), h('td', { class: 'n' }, `${usd0(t.low)} to ${usd0(t.high)}`)]
        : [h('td', { class: 'n' }, String(t.jobs)), h('td', { colspan: '6', class: 'muted' }, 'Not enough past jobs yet.')]))),
      r.total ? h('tr', {}, h('td', { colspan: '6', style: 'font-weight:700' }, r.total.complete ? 'Rough price, all trades' : 'Rough price, the trades with enough past jobs'), h('td', { class: 'n', style: 'font-weight:700' }, usd0(r.total.price)), h('td', { class: 'n' }, `${usd0(r.total.low)} to ${usd0(r.total.high)}`)) : '')));
  const bg = modal('Past Jobs', h('div', {}, head, d.chosenTrades ? '' : h('p', { class: 'muted' }, 'No trades are chosen on the lead, so every trade with past jobs is shown.'), table,
    r.needsSf ? '' : h('p', { class: 'muted', style: 'font-size:13px' }, 'Rough price: the middle price per SF of the past jobs times this job\'s Square Feet; the range is the middle half of them. It is a starting point to check a price against, not a price to send. The Price Calculator and the AI price from the plans.'),
    note, h('div', { class: 'row', style: 'margin-top:.8rem;justify-content:flex-end' }, h('button', { type: 'button', onclick: () => bg.remove() }, 'Close'))));
}
