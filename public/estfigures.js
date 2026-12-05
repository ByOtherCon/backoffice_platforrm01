// The figures strip above the Estimating tabs. The server counts the figures (server/estfigures.js); this draws them small,
// folds them to one line, and lets each person choose which figures to show. Fold and choices are remembered per person on this device.
import { h } from '/ui.js';

// kind 'period': counted for the chosen period; kind 'now': open right now, whatever the period. on: shown until the person chooses otherwise.
export const FIGURES = [
  { key: 'accepted', label: 'Accepted', kind: 'period', on: true, title: 'Leads accepted (given a proposal number) in the period' },
  { key: 'submitted', label: 'Submitted', kind: 'period', on: true, title: 'Leads with a proposal submitted in the period' },
  { key: 'submittedValue', label: 'Submitted Value', kind: 'period', money: true, title: 'The last price submitted in the period, once per lead' },
  { key: 'awarded', label: 'Awarded', kind: 'period', on: true, tone: 'good', title: 'Leads awarded in the period' },
  { key: 'awardedValue', label: 'Awarded Value', kind: 'period', money: true, title: 'The submitted price of the leads awarded in the period' },
  { key: 'lost', label: 'Not Awarded', kind: 'period', title: 'Leads marked Not Awarded in the period' },
  { key: 'winRate', label: 'Win Rate', kind: 'period', on: true, pct: true, title: 'Awarded ÷ (Awarded + Not Awarded), both in the period' },
  { key: 'declined', label: 'Declined', kind: 'period', title: 'Leads declined or marked Decided Not To Submit in the period' },
  { key: 'openLeads', label: 'New', kind: 'now', on: true, title: 'New leads waiting on the Bid Opportunities tab now (whole company)' },
  { key: 'reviewing', label: 'Reviewing', kind: 'now', on: true, title: 'Leads in Reviewing now (whole company)' },
  { key: 'working', label: 'Working Now', kind: 'now', on: true, title: 'Leads in Accepted or Started now' },
  { key: 'awaitingFollowUp', label: 'Follow-Ups Due', kind: 'now', on: true, tone: 'warn', title: 'Follow-ups due today or earlier, and GC replies waiting on us' },
  { key: 'interested', label: 'Awaiting Award', kind: 'now', on: true, tone: 'good', title: 'Submitted leads the GC says are awaiting award or a contract' },
];
export const PERIOD_CHOICES = [['month', 'This Month'], ['lastMonth', 'Last Month'], ['quarter', 'This Quarter'], ['year', 'This Year'], ['all', 'All Time'], ['custom', 'Custom Dates']];

// ---------------------------------------------------------------- remembered on this device, per person (a private window may refuse: then nothing is remembered)
const prefKey = (userId) => `estFigures:${userId || 'me'}`;
export function loadPrefs(userId) {
  const fallback = { open: true, shown: FIGURES.filter((f) => f.on).map((f) => f.key) };
  try { const p = JSON.parse(localStorage.getItem(prefKey(userId)) || 'null'); if (!p || typeof p !== 'object') return fallback;
    return { open: p.open !== false, shown: Array.isArray(p.shown) ? p.shown.filter((k) => FIGURES.some((f) => f.key === k)) : fallback.shown }; } catch { return fallback; }
}
function savePrefs(userId, p) { try { localStorage.setItem(prefKey(userId), JSON.stringify(p)); } catch { /* private window: the choice lasts until the page is drawn again */ } }

// The query string for the chosen period. Custom dates are sent only when both are filled in and in order; otherwise This Month.
export function periodQuery(st) {
  const p = PERIOD_CHOICES.some(([k]) => k === st.estPeriod) ? st.estPeriod : 'month';
  if (p !== 'custom') return `period=${p}`;
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(st.estFrom || '') && /^\d{4}-\d{2}-\d{2}$/.test(st.estTo || '') && st.estFrom <= st.estTo;
  return ok ? `period=custom&from=${st.estFrom}&to=${st.estTo}` : 'period=month';
}

const show = (f, v) => (v == null ? '—' : f.money ? '$' + Math.round(v).toLocaleString('en-US') : f.pct ? v + '%' : String(v));

// A "Choose Figures" menu closes when you click anywhere outside it (one listener for the whole app).
let outsideHooked = false;
const hookOutside = () => { if (outsideHooked) return; outsideHooked = true; document.addEventListener('click', (e) => { for (const d of document.querySelectorAll('details.efig-menu[open]')) if (!d.contains(e.target)) d.open = false; }); };

// st: the figures from the server; o.scope: 'mine' | 'all'; o.userId: whose choices to remember; o.state: the page state (estPeriod, estFrom, estTo);
// o.onScope(v) and o.onPeriod() draw the page again with new figures.
export function figuresStrip(st, o) {
  hookOutside();
  const prefs = loadPrefs(o.userId), root = h('div', { class: 'efig' });
  const set = (p) => { Object.assign(prefs, p); savePrefs(o.userId, prefs); draw(); };
  const periodLabel = st.period?.label || 'This Month';
  function draw() {
    const chosen = FIGURES.filter((f) => prefs.shown.includes(f.key));
    const fold = h('button', { type: 'button', class: 'small efig-fold', 'aria-expanded': String(prefs.open), title: prefs.open ? 'Fold the figures to one line' : 'Show the figures', onclick: () => set({ open: !prefs.open }) }, (prefs.open ? '▾ ' : '▸ ') + 'Figures');
    if (!prefs.open) {
      // folded: one line, the figures as text
      const line = chosen.map((f) => `${f.label} ${show(f, st[f.key])}`).join(' · ') || 'No figures chosen';
      root.className = 'efig closed';
      return root.replaceChildren(h('div', { class: 'efig-bar' }, fold, h('span', { class: 'efig-line', title: line }, `${periodLabel} · ${o.scope === 'mine' ? 'Mine' : 'All'} — ${line}`)));
    }
    const period = h('select', { class: 'efig-period', 'aria-label': 'Period for the figures', onchange: (e) => {
      o.state.estPeriod = e.target.value;
      if (e.target.value !== 'custom') return o.onPeriod();
      if (!o.state.estFrom || !o.state.estTo) { o.state.estFrom = st.period?.from || ''; o.state.estTo = st.period?.to || ''; }   // custom dates start from the period on screen
      draw();
    } }, PERIOD_CHOICES.map(([k, l]) => h('option', { value: k, selected: (o.state.estPeriod || 'month') === k }, l)));
    const custom = (o.state.estPeriod === 'custom') ? (() => {
      const f = h('input', { type: 'date', value: o.state.estFrom || '', 'aria-label': 'From date' }), t = h('input', { type: 'date', value: o.state.estTo || '', 'aria-label': 'To date' }), msg = h('span', { class: 'efig-err' });
      const apply = () => { if (!f.value || !t.value) return (msg.textContent = 'Fill in both dates.'); if (f.value > t.value) return (msg.textContent = 'From must be on or before To.'); o.state.estFrom = f.value; o.state.estTo = t.value; o.onPeriod(); };
      return h('span', { class: 'efig-custom' }, h('span', { class: 'efig-small' }, 'From'), f, h('span', { class: 'efig-small' }, 'To'), t, h('button', { type: 'button', class: 'small', onclick: apply }, 'Apply'), msg);
    })() : '';
    const scopeSeg = h('div', { class: 'seg', title: 'Mine: your accepted, submitted, awarded, working and follow-up figures. New and Reviewing are always for the whole company.' },
      [['mine', 'Mine'], ['all', 'All']].map(([v, l]) => h('button', { type: 'button', class: v === o.scope ? 'on' : '', onclick: () => o.onScope(v) }, l)));
    // Choose Figures: a tick for each figure, in the two groups
    const box = (f) => h('label', { class: 'efig-pick', title: f.title }, h('input', { type: 'checkbox', checked: prefs.shown.includes(f.key), onchange: (e) => { const keep = FIGURES.filter((x) => (x.key === f.key ? e.target.checked : prefs.shown.includes(x.key))).map((x) => x.key); prefs.shown = keep; savePrefs(o.userId, prefs); drawTiles(); } }), f.label);
    const menu = h('details', { class: 'efig-menu' }, h('summary', {}, 'Choose Figures'),
      h('div', { class: 'efig-pop' }, h('div', { class: 'efig-cap' }, 'For The Period'), FIGURES.filter((f) => f.kind === 'period').map(box), h('div', { class: 'efig-cap' }, 'Right Now'), FIGURES.filter((f) => f.kind === 'now').map(box),
        h('button', { type: 'button', class: 'small', onclick: () => set({ shown: FIGURES.filter((f) => f.on).map((f) => f.key) }) }, 'Reset To Default')));
    const tiles = h('div', { class: 'efig-groups' });
    function drawTiles() {
      const tile = (f) => h('div', { class: 'efig-tile ' + (f.tone && st[f.key] ? f.tone : ''), title: f.title }, h('span', { class: 'v' }, show(f, st[f.key])), h('span', { class: 'l' }, f.label));
      const group = (kind, cap) => { const fs = FIGURES.filter((f) => f.kind === kind && prefs.shown.includes(f.key)); return fs.length ? h('div', { class: 'efig-group' }, h('div', { class: 'efig-cap' }, cap), h('div', { class: 'efig-items' }, fs.map(tile))) : ''; };
      tiles.replaceChildren(group('period', `${periodLabel} · ${o.scope === 'mine' ? 'Yours' : 'Whole Company'}`), group('now', `Right Now (Not Affected By The Period)${o.scope === 'mine' ? ' · New And Reviewing Are Whole Company' : ''}`));
      if (!prefs.shown.length) tiles.replaceChildren(h('span', { class: 'efig-small' }, 'No figures chosen. Use Choose Figures to pick some.'));
    }
    drawTiles();
    root.className = 'efig';
    root.replaceChildren(h('div', { class: 'efig-bar' }, fold, period, custom, scopeSeg, menu), tiles);
  }
  draw();
  return root;
}
