// The Price Calculator (no AI): the estimator enters the quantities, or loads a PlanSwift takeoff, and the platform prices each trade
// by the estimating sheet's rules, with every rate read from the sheet in SharePoint. The prices can then be put in the chat so the
// AI writes the scope around them.
import { h, notice, guard, modal } from '/ui.js';
import { checkBlock } from '/pastjobs.js';
let C;
export const init = (c) => { C = c; };
const api = (...a) => C.api(...a);
const money = (n, d = 2) => (n === null || n === undefined ? '—' : '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: Math.abs(n % 1) > 0.0001 ? 2 : 0, maximumFractionDigits: d }));
const qty = (n) => (n === null || n === undefined ? '?' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }));   // ? : the sheet does not give what it takes
// a label with its unit, unless the label already says it ("Floor scraper days", not "Floor scraper days (days)")
const withUnit = (label, unit) => (unit && !new RegExp(`\\b${unit.replace(/[$/]/g, '\\$&')}\\b`, 'i').test(label) ? `${label} (${unit})` : label);
const when = (d) => new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export async function calcModal(oppId, { canWrite, onSend }) {
  const d = await api('GET', `/opportunities/${oppId}/calc`), defs = d.defs, msg = h('div'), out = h('div'), takeoffBox = h('div');
  const saved = d.saved?.inputs || {};
  // what is entered: job answers, the trades priced, and each trade's boxes (defaults where nothing was saved)
  const st = { job: { ...(saved.job || {}) }, on: new Set(saved.on?.length ? saved.on : d.chosen), trades: {} };
  for (const t of defs.trades) { const s = saved.trades?.[t.key] || {}; st.trades[t.key] = {}; for (const i of t.inputs) st.trades[t.key][i.key] = s[i.key] ?? (i.type === 'rows' ? [] : i.default ?? (i.type === 'check' ? false : '')); }
  const field = (i, get, set) => {
    if (i.type === 'check') return h('label', { class: 'row', style: 'gap:.4rem;align-items:center;font-weight:400' }, h('input', { type: 'checkbox', checked: get() ? true : null, disabled: canWrite ? null : true, onchange: (e) => set(e.target.checked) }), i.label);
    const input = i.type === 'select' ? h('select', { disabled: canWrite ? null : true, onchange: (e) => set(e.target.value) }, i.options.map((o) => h('option', { value: o, selected: String(get()) === o ? true : null }, o)))
      : h('input', { type: i.type === 'number' ? 'number' : 'text', min: i.type === 'number' ? '0' : null, step: 'any', value: get() ?? '', disabled: canWrite ? null : true, oninput: (e) => set(e.target.value) });
    return h('div', { style: 'min-width:12rem;flex:1' }, h('label', {}, withUnit(i.label, i.unit)), input, i.help ? h('div', { class: 'muted', style: 'font-size:12px' }, i.help) : '');
  };
  const rowsField = (t, i) => {
    const wrap = h('div', { style: 'flex-basis:100%' });
    const draw = () => { const list = st.trades[t.key][i.key];
      wrap.replaceChildren(h('label', {}, i.label), h('div', { class: 'scroll' }, h('table', { class: 'nostack' }, h('thead', {}, h('tr', {}, i.columns.map((c) => h('th', {}, withUnit(c.label, c.unit))), h('th', {}, ''))),
        h('tbody', {}, list.map((r, k) => h('tr', {}, i.columns.map((c) => h('td', {}, c.type === 'check' ? h('input', { type: 'checkbox', checked: r[c.key] ? true : null, disabled: canWrite ? null : true, onchange: (e) => { r[c.key] = e.target.checked; } })
          : c.type === 'select' ? h('select', { disabled: canWrite ? null : true, onchange: (e) => { r[c.key] = e.target.value; } }, c.options.map((o) => h('option', { value: o, selected: String(r[c.key] ?? c.default) === o ? true : null }, o)))
          : h('input', { type: c.type === 'number' ? 'number' : 'text', min: '0', step: 'any', value: r[c.key] ?? '', style: c.type === 'number' ? 'width:6rem' : 'width:9rem', disabled: canWrite ? null : true, oninput: (e) => { r[c.key] = e.target.value; } }))),
          h('td', {}, canWrite ? h('button', { class: 'small danger', type: 'button', onclick: () => { list.splice(k, 1); draw(); } }, 'Remove') : '')))))),
        canWrite ? h('button', { class: 'small', type: 'button', style: 'margin-top:.3rem', onclick: () => { list.push(Object.fromEntries(i.columns.map((c) => [c.key, c.default ?? (c.type === 'check' ? false : '')]))); draw(); } }, 'Add A Row') : ''); };
    draw(); return wrap;
  };
  const tradeBox = (t) => {
    const body = h('div', { class: 'row', style: 'gap:.6rem;flex-wrap:wrap;margin-top:.5rem' });
    const fill = () => body.replaceChildren(...t.inputs.filter((i) => (!i.far || st.job.far) && (!i.mall || st.job.mall)).map((i) => (i.type === 'rows' ? rowsField(t, i) : field(i, () => st.trades[t.key][i.key], (v) => { st.trades[t.key][i.key] = v; }))));
    fill(); t.redraw = fill;
    return h('details', { class: 'card', style: 'margin:.5rem 0;padding:.6rem .8rem', open: st.on.has(t.key) ? true : null },
      h('summary', { style: 'cursor:pointer;font-weight:600' }, h('label', { style: 'display:inline-flex;gap:.4rem;align-items:center', onclick: (e) => e.stopPropagation() },
        h('input', { type: 'checkbox', checked: st.on.has(t.key) ? true : null, disabled: canWrite ? null : true, onchange: (e) => { if (e.target.checked) st.on.add(t.key); else st.on.delete(t.key); } }), t.title),
        h('span', { class: 'muted', style: 'font-weight:400' }, ` · ${t.sheet} tab${t.overhead ? '' : ' · at cost, no Overhead & Insurance'}`)), body);
  };
  // the takeoff: each row and the box it fills; a choice is kept for the whole company and used for the next takeoff with that name
  const targets = defs.trades.flatMap((t) => t.inputs.filter((i) => i.takeoff).map((i) => ({ v: `${t.key}.${i.key}`, label: `${t.title}: ${withUnit(i.label, i.unit)}` })));
  const drawTakeoff = (tk) => {
    if (!tk?.rows?.length) { takeoffBox.replaceChildren(); return; }
    takeoffBox.replaceChildren(h('p', { class: 'muted', style: 'margin:.4rem 0' }, `Takeoff: ${tk.name}. Choose what each line fills in; your choice is remembered for the next takeoff with the same names. A guess is marked Guess until you press Keep or choose another box.`),
      h('div', { class: 'scroll' }, h('table', { class: 'nostack' }, h('thead', {}, h('tr', {}, ['Takeoff Item', 'Quantity', 'Unit', 'Fills In'].map((x) => h('th', {}, x)))),
        h('tbody', {}, tk.rows.map((r) => {
          // a choice is saved for the company: picking a box, picking Nothing, or Keep on a guess that is right
          const keep = guard(msg, async (trade, input) => { await api('PUT', '/estimating/calc-matches', { name: r.name, trade, input }); r.match = input ? { trade, input, saved: true } : null; r.nothing = !input; drawTakeoff(tk); });
          return h('tr', {}, h('td', { style: 'white-space:normal' }, r.name), h('td', { class: 'n' }, qty(r.quantity)), h('td', {}, r.unit || ''),
            h('td', {}, h('select', { disabled: canWrite ? null : true, onchange: (e) => { const [trade, input] = e.target.value ? e.target.value.split('.') : ['', '']; keep(trade, input); } },
              h('option', { value: '' }, '— Nothing —'), targets.map((o) => h('option', { value: o.v, selected: r.match && `${r.match.trade}.${r.match.input}` === o.v ? true : null }, o.label))),
              r.match && !r.match.saved ? [h('span', { class: 'pill Pending', style: 'margin-left:.3rem' }, 'Guess'), canWrite ? h('button', { class: 'small', type: 'button', style: 'margin-left:.3rem', title: 'The guess is right: remember it for the next takeoff', onclick: () => keep(r.match.trade, r.match.input) }, 'Keep') : ''] : ''));
        })))),
      canWrite ? h('button', { class: 'small', type: 'button', style: 'margin-top:.4rem', onclick: () => fillFromTakeoff(tk) }, 'Fill In From The Takeoff') : '');
  };
  const fillFromTakeoff = (tk) => {
    const sums = {}, rows = {};
    for (const r of tk.rows) { if (!r.match) continue; const t = defs.trades.find((x) => x.key === r.match.trade), i = t?.inputs.find((x) => x.key === r.match.input); if (!i) continue;
      if (i.type === 'rows') (rows[`${t.key}.${i.key}`] ||= []).push(Object.fromEntries(i.columns.map((c) => [c.key, c.key === 'tag' ? r.name : c.key === i.takeoff ? r.quantity : c.default ?? (c.type === 'check' ? false : '')])));
      else sums[`${t.key}.${i.key}`] = (sums[`${t.key}.${i.key}`] || 0) + r.quantity; st.on.add(t.key); }
    for (const [k, v] of Object.entries(sums)) { const [t, i] = k.split('.'); st.trades[t][i] = Math.round(v * 100) / 100; }
    for (const [k, v] of Object.entries(rows)) { const [t, i] = k.split('.'); st.trades[t][i] = [...st.trades[t][i].filter((r) => !tk.rows.some((x) => x.name === r.tag)), ...v]; }
    tradesBox.replaceChildren(...defs.trades.map(tradeBox));
    notice(msg, `Filled in ${Object.keys(sums).length + Object.keys(rows).length} box${Object.keys(sums).length + Object.keys(rows).length === 1 ? '' : 'es'} from the takeoff. Check them, then press Work Out Prices.`, 'ok');
  };
  const pick = h('input', { type: 'file', accept: '.xlsx,.csv', style: 'display:none', onchange: guard(msg, async () => { const f = pick.files[0]; pick.value = ''; if (!f) return; notice(msg, `Reading ${f.name}…`, 'ok');
    const tk = await C.uploadFile(`/opportunities/${oppId}/calc/takeoff`, f); drawTakeoff(tk); notice(msg, `${tk.rows.length} line${tk.rows.length === 1 ? '' : 's'} read from ${f.name}.`, 'ok'); }) });
  document.body.append(pick);
  // the prices: each trade's lines like the preview's pricing method, what is flagged, and rates the sheet did not have
  let lastText = '';
  const drawResult = (res, pastJobs = null) => {
    if (!res) { out.replaceChildren(); return; }
    out.replaceChildren(h('h3', { style: 'margin:.8rem 0 .3rem' }, `Prices: ${money(res.total, 0)}${res.complete ? '' : ' (not complete)'}`),
      ...res.trades.map((t) => h('div', { class: 'card', style: 'margin:.4rem 0;padding:.6rem .8rem' },
        h('div', { class: 'row spread' }, h('strong', {}, t.title), h('strong', {}, money(t.total, 0) + (t.complete ? '' : ' (not complete)'))),
        t.lines.length ? h('div', { class: 'scroll' }, h('table', { class: 'nostack' }, h('thead', {}, h('tr', {}, ['Line', 'Qty', 'Unit', 'Rate', 'Amount', 'From'].map((x) => h('th', {}, x)))),
          h('tbody', {}, t.lines.map((l) => h('tr', {}, h('td', { style: 'white-space:normal' }, l.description), h('td', { class: 'n' }, qty(l.quantity)), h('td', {}, l.unit), h('td', { class: 'n' }, l.rate === null ? '—' : l.unit === '%' ? `${l.rate}%` : money(l.rate, 4)),
            h('td', { class: 'n' }, l.amount === null ? h('span', { class: 'bad' }, 'Not priced') : money(l.amount)), h('td', { style: 'white-space:normal' }, l.source)))))) : h('p', { class: 'muted' }, 'Nothing entered for this trade.'),
        t.flags.length || t.missing.length ? h('div', { class: 'notice warn', style: 'margin-top:.4rem' }, h('ul', { style: 'margin:0 0 0 1.1rem' }, [...t.flags, ...t.missing.map((m) => `Not found on the estimating sheet: ${m}`)].map((f) => h('li', {}, f)))) : '')),
      checkBlock(pastJobs));
  };
  const work = guard(msg, async () => {
    const r = await api('POST', `/opportunities/${oppId}/calc`, { inputs: { job: st.job, on: [...st.on], trades: Object.fromEntries([...st.on].map((k) => [k, st.trades[k]])) } });
    lastText = r.text; drawResult(r.result, r.pastJobs); sendBtn.disabled = false; notice(msg, 'Prices worked out and saved on the lead.', 'ok'); out.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  const sendBtn = h('button', { type: 'button', disabled: true, title: 'Puts these prices in the chat box, so the AI writes the scope around them. Nothing is sent until you press Send.', onclick: () => { onSend(lastText); bg.remove(); pick.remove(); } }, 'Put In The Chat');
  const tradesBox = h('div', {}, defs.trades.map(tradeBox));
  const sheet = d.sheet;
  const bg = modal('Price Calculator', h('div', {},
    h('p', { class: 'muted', style: 'margin-top:0' }, 'Prices a takeoff by the estimating sheet with no AI. Enter the quantities or load a PlanSwift takeoff, press Work Out Prices, then put the prices in the chat so the AI writes the scope.'),
    sheet.name ? h('p', { style: 'margin:.2rem 0' }, 'Rates from ', h('strong', {}, sheet.name), sheet.modified ? ` (changed ${when(sheet.modified)})` : '', ' in SharePoint.') : '',
    ...(sheet.problems || []).map((p) => h('p', { class: 'err' }, p)),
    h('div', { class: 'row', style: 'gap:1rem;flex-wrap:wrap;margin:.4rem 0' }, ...defs.job.map((i) => field(i, () => st.job[i.key], (v) => { st.job[i.key] = v; if (i.key === 'far' || i.key === 'mall') defs.trades.forEach((t) => t.redraw?.()); })),
      canWrite ? h('button', { class: 'small', type: 'button', onclick: () => pick.click() }, 'Load PlanSwift Takeoff') : ''),
    takeoffBox, tradesBox, msg,
    h('div', { class: 'row', style: 'gap:.5rem;justify-content:flex-end;margin-top:.6rem' }, canWrite ? h('button', { type: 'button', class: 'primary', onclick: work }, 'Work Out Prices') : '', canWrite ? sendBtn : ''),
    out));
  bg.querySelector('.modal').style.maxWidth = '1100px';
  drawTakeoff(d.saved?.takeoff); if (d.saved?.result) { drawResult(d.saved.result, d.saved.pastJobs); }
  if (d.saved?.updatedAt) notice(msg, `Last worked out ${when(d.saved.updatedAt)}${d.saved.updatedBy ? ' by ' + d.saved.updatedBy : ''}. Press Work Out Prices again after any change.`, 'ok');
}
