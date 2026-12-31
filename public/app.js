// by Other Desk Platform front end. All data is inserted with textContent (never innerHTML).
import { h, usd, pct, cls, notice, guard, oneAtATime, folderError, modal, formModal, field, todayStr, num, themeButton, when, day } from '/ui.js';
import * as estimating from '/estimating.js';
import * as proposals from '/proposals.js';
import * as estadmin from '/estadmin.js';
import { addressBlock } from '/address.js';
import { pickFromSharePoint } from '/spPicker.js';
import { makeClockUi } from '/clockui.js';
import { makeExtraWork, ticketPriceFields, ticketMinimumCard } from '/extrawork.js';
import { payAppsCard } from '/payapps.js';
import { laborBudgetCard } from '/laborbudget.js';
import { askQuantities, quantitiesCard, productionRatesCard } from '/production.js';
import { ourWaivers, subWaivers, waiverWarning } from '/lienwaivers.js';
import * as dashboardUi from '/dashboard.js';
import { phoneTabs, installMobile } from '/mobile.js';
const $app = document.getElementById('app');
const state = { user: null, trades: [], gcs: [] };
const MANAGERS = ['Super Admin', 'Sub Admin', 'Exec Assistant'];
const isManager = () => MANAGERS.includes(state.user?.role);
const isSuper = () => state.user?.role === 'Super Admin';


// A page left open keeps running the version it was opened with. Every answer from the server carries the live version: when it changes,
// a bar offers a refresh, and the page refreshes by itself the next time you go to another page (never in the middle of a form).
let liveVersion = null, staleVersion = false;
function seeVersion(v) {
  if (!v) return; if (!liveVersion) { liveVersion = v; return; } if (v === liveVersion || staleVersion) return; staleVersion = true;
  const bar = document.createElement('div'); bar.className = 'update-bar'; bar.setAttribute('role', 'status');
  const b = document.createElement('button'); b.textContent = 'Refresh Now'; b.onclick = () => location.reload(); bar.append('A newer version of the platform is ready.', b); document.body.append(bar);
}
async function api(method, path, body) {
  const res = await fetch('/api' + path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  seeVersion(res.headers.get('x-app-version'));
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/login') { state.user = null; render(); throw new Error('Please sign in again.'); }
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

// ------------------------------------------------------------------ shell
function shell(active, content) {
  const areas = state.user.areas || [], has = (a) => areas.includes(a), nav = [['dashboard', 'Dashboard']];
  if (has('estimating')) nav.push(['estimating', 'Estimating']); if (has('projects') || has('costs')) nav.push(['projects', 'Projects']); nav.push(['messages', 'Messages']); if (has('reports')) nav.push(['reports', 'Reports']);
  if (has('billing')) nav.push(['quickbooks', 'QuickBooks']); if (has('compliance')) nav.push(['compliance', 'Compliance']);
  if (has('projects') && isManager()) nav.push(['timepay', 'Time & Pay']);
  if (state.user.clock) nav.push(['timeclock', 'Time Clock']);
  if (isSuper() || state.user.role === 'Sub Admin' || has('lists')) nav.push(['admin', 'Admin']);
  return h('div', {},
    h('header', { class: 'top' },
      h('a', { href: '#/dashboard' }, h('img', { class: 'logo', src: '/logo.png', alt: 'ByOther Construction' })),
      h('nav', {}, nav.map(([id, label]) => h('a', { href: '#/' + id, class: active === id ? 'on' : '' }, label, id === 'messages' ? h('span', { class: 'bubble', id: 'msg-bubble', style: 'display:none' }) : ''))),
      h('button', { class: 'small', id: 'bell', onclick: openNotifications, title: 'Notifications' }, 'Alerts'), themeButton(),
      h('span', { class: 'who' }, `${state.user.name || state.user.email} · ${state.user.role}`),
      state.googleOnly ? '' : h('button', { class: 'small', onclick: changePasswordForm, title: 'Change your password' }, 'Password'),
      h('button', { class: 'small', onclick: async () => { await api('POST', '/logout', {}); state.user = null; render(); } }, 'Sign out')),
    h('main', {}, content),
    phoneTabs(nav, active, { alerts: openNotifications, password: state.googleOnly ? null : changePasswordForm, signOut: async () => { await api('POST', '/logout', {}); state.user = null; render(); } }));   // phones: a bar along the bottom
}

// Deleting a project from the platform: it is no longer shown or counted anywhere (lists, totals, reports, dashboards). Its files stay in
// SharePoint and its records are kept, so the owner can restore it from Admin, Company. The name is typed to confirm.
function deleteProjectForm(p) {
  const name = h('input', { autocomplete: 'off' });
  formModal(`Delete ${p.name}`, [h('p', { class: 'wide', style: 'margin:0' }, 'The project is removed from the platform: it is no longer shown or counted anywhere (project lists, money owed, reports, dashboards, alerts). Its files stay in SharePoint, and you can restore it from Admin, Company, Deleted Projects.'),
    h('p', { class: 'wide muted', style: 'margin:0' }, 'If the job is finished but money is still owed either way, mark it inactive instead: it then leaves the list but is still counted.'), field(`Type "${p.name}" To Confirm`, name, 'wide')],
  async () => { await api('POST', `/projects/${p.id}/delete`, { confirmName: name.value }); location.hash = '#/projects'; render(); }, 'Delete Project', { danger: true });
}
// Admin, Company: projects deleted from the platform, with Restore (they come back inactive, so they are counted but not listed as active).
async function deletedProjectsCard() {
  const list = await api('GET', '/projects/deleted').catch(() => []), err = h('div');
  return h('div', { class: 'card' }, h('h2', {}, 'Deleted Projects'), h('p', { class: 'muted', style: 'margin-top:0' }, 'Projects deleted from the platform. Their files are still in SharePoint. Restore brings one back as inactive.'), err,
    list.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Project', 'GC', 'Deleted', ''].map((t) => h('th', {}, t)))), h('tbody', {}, list.map((x) => h('tr', {}, h('td', { style: 'white-space:normal' }, x.name, x.code ? h('span', { class: 'muted' }, ' · ' + x.code) : ''), h('td', { class: 'muted', style: 'white-space:normal' }, x.gc || ''), h('td', { class: 'muted' }, `${when(x.deletedAt)}${x.deletedBy ? ' by ' + x.deletedBy : ''}`),
      h('td', {}, h('button', { class: 'small', onclick: guard(err, async () => { if (!confirm(`Restore ${x.name}? It comes back as inactive.`)) return; await api('POST', `/projects/${x.id}/restore`, {}); render(); }) }, 'Restore'))))))) : h('p', { class: 'muted' }, 'No deleted projects.'));
}
function changePasswordForm() {
  const cur = h('input', { type: 'password', autocomplete: 'current-password' }), n1 = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'At least 10 characters' }), n2 = h('input', { type: 'password', autocomplete: 'new-password' });
  formModal('Change your password', [field('Current password', cur), field('New password', n1), field('Type the new password again', n2)], async () => {
    if (n1.value !== n2.value) throw new Error('The two new passwords do not match.');
    await api('POST', '/me/password', { current: cur.value, next: n1.value }); alert('Your password was changed. Any other devices signed in as you were signed out.');
  }, 'Change password');
}
// Reset links by email are switched off (a link in a shared mailbox lets whoever reads it take over a login). An old link shows the sign-in page with this line.
const RESET_OFF = 'Password reset links are switched off. Sign in with Google, or ask the owner.';
const LOGIN_SAYS = [/^That sign-in (link is not valid|took too long|was not started in this browser)\. Try again\.$/, /^Google (did not allow the sign-in|did not finish the sign-in|did not accept the sign-in\. Try again|did not share an email address|says that email address is not verified)\.$/,
  /^Use your @[a-z0-9.-]{1,80} Google account\.$/i, /^[^\s@]{1,80}@[a-z0-9.-]{1,80} does not have a by Other Desk Platform login yet\. Ask the owner to add you\.$/i];
let loginMsg = null, chose = false;
// The first screen: pick the platform (office) or the time clock (field crews, PIN). A link to a page, a reset link or a sign-in message goes straight to the form.
function chooserView() {
  const tile = (title, text, props) => h(props.href ? 'a' : 'button', { ...props, class: 'tile' }, h('strong', {}, title), h('span', { class: 'muted' }, text));
  return h('div', { class: 'login' }, h('img', { src: '/logo.png', alt: 'ByOther Construction' }), h('p', { style: 'text-align:center;font-size:1.25rem;font-weight:300;color:var(--navy);margin:.4rem 0 1rem' }, 'by Other Desk Platform'),
    h('div', { class: 'card' }, h('p', { class: 'muted', style: 'margin-top:0;text-align:center' }, 'Where to?'),
      tile('Office Platform', `Estimating, projects, billing and reports. Sign in with ${state.googleOnly ? 'Google' : 'Google or a password'}.`, { onclick: () => { chose = true; render(); } }),
      tile('Time Clock', 'Clock in and out of a job with your name and PIN.', { href: '/clock' })));
}
function loginView() {
  const direct = chose || loginMsg || new URLSearchParams(location.search).has('login_error') || new URLSearchParams(location.search).has('reset') || (location.hash.length > 2 && location.hash !== '#/dashboard');
  if (!direct) return chooserView();
  if (new URLSearchParams(location.search).has('reset')) { loginMsg = RESET_OFF; history.replaceState(null, '', '/'); }   // an old reset link: the normal sign-in page, no password boxes
  const err = h('div'); const email = h('input', { type: 'email', autocomplete: 'username', required: true }); const pw = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const form = h('form', { onsubmit: guard(err, async (e) => { e.preventDefault(); const r = await api('POST', '/login', { email: email.value, password: pw.value }); state.user = r.user; location.hash = '#/dashboard'; await boot(); }) },
    h('img', { src: '/logo.png', alt: 'ByOther Construction' }), h('p', { style: 'text-align:center;font-size:1.25rem;font-weight:300;color:var(--navy);margin:.4rem 0 1rem' }, 'by Other Desk Platform'), h('div', { class: 'card' },
      h('div', {}, h('label', {}, 'Company email'), email), h('div', { style: 'margin-top:.8rem' }, h('label', {}, 'Password'), pw), err,
      h('button', { class: 'primary', style: 'width:100%;margin-top:.8rem', type: 'submit' }, 'Sign in'),
      h('p', { class: 'muted', style: 'font-size:13px;margin:.7rem 0 0' }, 'Forgot your password? Ask the owner to set a new one.')));
  const emergency = new URLSearchParams(location.search).has('password');   // /?password : the email and password form, kept for the owner in case Google sign-in is ever down
  // only the sentences the sign-in itself can send are shown: words put into a link by someone else never appear on the sign-in page
  const why = new URLSearchParams(location.search).get('login_error'); if (why) { loginMsg = LOGIN_SAYS.some((re) => re.test(why)) ? why : 'The sign-in did not finish. Try again.'; history.replaceState(null, '', '/'); }   // the page is drawn twice at start, so the message is kept
  if (loginMsg) notice(err, loginMsg);
  // With Google sign-in set up, that is the only way in: no email, no password.
  if (state.googleOnly && !emergency) return h('div', { class: 'login' }, h('img', { src: '/logo.png', alt: 'ByOther Construction' }), h('p', { style: 'text-align:center;font-size:1.25rem;font-weight:300;color:var(--navy);margin:.4rem 0 1rem' }, 'by Other Desk Platform'),
    h('div', { class: 'card' }, h('a', { class: 'gbtn', href: '/api/auth/google/start' }, 'Sign in with Google'), h('p', { class: 'muted', style: 'font-size:12px;text-align:center;margin:.5rem 0 0' }, `Use your @${state.auth?.domain || 'company'} account.`), err,
      h('p', { style: 'text-align:center;margin:.9rem 0 0;font-size:14px' }, h('a', { href: '/clock' }, 'Go to the Time Clock'))));
  if (state.auth?.google) form.querySelector('.card').append(h('div', { style: 'margin-top:1rem;border-top:1px solid var(--line);padding-top:.9rem' }, h('a', { class: 'gbtn', href: '/api/auth/google/start' }, 'Sign in with Google'), h('p', { class: 'muted', style: 'font-size:12px;text-align:center;margin:.5rem 0 0' }, `Use your @${state.auth.domain} account.`)));
  return h('div', { class: 'login' }, form);
}

// ------------------------------------------------------------------ dashboard
// The dashboard lives in /dashboard.js (widget grid, sizes, detail levels, Edit mode).
async function dashboardView() { return dashboardUi.dashboardView(); }

// ------------------------------------------------------------------ projects
// Projects and Receipts & Supplier Invoices live together: costs belong to projects.
const projectsTabs = (active) => h('div', { class: 'tabs' }, state.user.areas?.includes('projects') ? h('a', { class: active === 'projects' ? 'on' : '', href: '#/projects' }, 'Projects') : '', state.user.areas?.includes('costs') ? h('a', { class: active === 'receipts' ? 'on' : '', href: '#/projects/receipts' }, 'Receipts & Supplier Invoices') : '');
let projectsYear = null, projectsInactive = false, projectsFind = '';
async function projectsView() {
  const d = await api('GET', '/projects/home' + (projectsYear ? '?year=' + projectsYear : '')); projectsYear = d.year;
  const canAdd = isManager(), err = h('div'), sm = d.summary, money0 = (n) => usd(n).replace(/\.00$/, '');
  const tile = (label, value, note, tone = '') => h('div', { class: 'kpi ' + tone }, h('div', { class: 'l' }, label), h('div', { class: 'v' }, value), note ? h('div', { class: 'muted', style: 'font-size:12px' }, note) : '');
  const yearSel = h('select', { onchange: () => { projectsYear = Number(yearSel.value); render(); } }, d.years.map((y) => h('option', { value: y }, y))); yearSel.value = d.year;
  const summary = h('div', { class: 'grid kpis kpis-8', style: 'margin-bottom:1rem' },
    tile(`Active In ${d.year}`, sm.active, `${sm.inactive} inactive · ${sm.closedOut} closed out · ${sm.inactiveOwing} inactive still owing (any year)`), tile('Active Contract Value', money0(sm.contractActive), `${money0(sm.billedActive)} billed`),
    tile('Invoiced, Not Paid', money0(sm.dueNowAll), 'invoiced to GCs and not yet paid · every project, active or not', sm.dueNowAll > 0 ? 'warn' : ''),
    tile('Owed, Not Yet Invoiced', money0(sm.retainageHeldAll), 'retainage the GCs hold, to invoice at the end', sm.retainageHeldAll > 0 ? 'warn' : ''),
    tile('Still To Bill', money0(sm.stillToBillAll), 'contract not invoiced yet (closed-out jobs left out)'),
    tile('We Owe Subs And Vendors', money0(sm.weOweAll), `their bills not yet paid · ${money0(sm.subNotBilledAll)} of subcontracts not billed to us yet`, sm.weOweAll > 0 ? 'warn' : ''),
    tile('Projected Profit', money0(sm.profitActive), 'active projects', sm.profitActive < 0 ? 'bad' : 'good'),
    tile('Notices To Owner', `${sm.ntoNeeded} needed`, sm.ntoOverdue ? `${sm.ntoOverdue} overdue · ${sm.ntoSent} sent` : `${sm.ntoSent} sent`, sm.ntoOverdue ? 'bad' : ''));
  // alerts and deadlines: the serious ones first; the rest open on request
  let showAll = false; const alertErr = h('div'), alertBox = h('div'), dot = { high: '#c0392b', medium: '#d68910', info: '#8a8fa3' };
  const drawAlerts = () => { const list = showAll ? d.alerts : d.alerts.slice(0, 6); alertBox.replaceChildren(list.length ? h('div', {}, list.map((a) => h('div', { style: 'display:flex;gap:.6rem;align-items:baseline;padding:.3rem 0;border-bottom:1px solid var(--line)' }, h('span', { style: `width:.6rem;height:.6rem;border-radius:50%;background:${dot[a.severity]};flex:none;position:relative;top:1px`, title: a.severity }), h('div', { style: 'flex:1;min-width:0' }, h('a', { href: a.link }, a.title), h('div', { class: 'muted', style: 'font-size:13px' }, a.detail)), h('button', { class: 'small', title: 'Clear this alert. It comes back only if it becomes more serious.', onclick: guard(alertErr, async () => { await api('POST', '/projects/home/alerts/clear', { keys: [a.key] }); render(); }) }, 'Clear')))) : h('p', { class: 'muted' }, d.clearedCount ? 'All clear. You have cleared everything that was waiting.' : 'Nothing needs attention right now.'),
    d.alerts.length > 6 ? h('button', { class: 'small', style: 'margin-top:.5rem', onclick: () => { showAll = !showAll; drawAlerts(); } }, showAll ? 'Show Fewer' : `Show All ${d.alertCount}`) : ''); };
  drawAlerts();
  // the editable list
  const find = h('input', { type: 'search', placeholder: 'Find a project…', value: projectsFind, style: 'max-width:15rem', oninput: () => { projectsFind = find.value; draw(); } });
  const inactiveBox = h('input', { type: 'checkbox', onchange: () => { projectsInactive = inactiveBox.checked; draw(); } }); inactiveBox.checked = projectsInactive;
  const ntoCell = (r) => {
    if (!r.nto) return h('td', {}, '—'); const cell = h('td', { style: 'white-space:normal;min-width:11rem' });
    const send = (body) => guard(err, async () => { await api('PUT', `/projects/${r.id}/nto`, body); render(); });
    const sel = h('select', { disabled: canAdd ? null : true, onchange: () => { if (sel.value === 'Sent') { const dt = h('input', { type: 'date', value: todayStr() }); cell.replaceChildren(h('div', { class: 'row', style: 'gap:.3rem' }, dt, h('button', { class: 'small primary', onclick: send({ status: 'Sent', sentDate: dt.value }) }, 'Save'), h('button', { class: 'small', onclick: () => render() }, 'Cancel'))); } else send({ status: sel.value })(); } }, ['Needed', 'Sent', 'Not Required'].map((x) => h('option', { value: x }, x))); sel.value = r.nto.status;
    cell.append(sel, r.nto.status === 'Sent' && r.nto.sentDate ? h('div', { class: 'muted', style: 'font-size:12px' }, 'Sent ' + String(r.nto.sentDate).slice(0, 10)) : '', r.nto.status === 'Needed' && r.nto.due ? h('div', { class: r.nto.overdue ? 'neg' : 'muted', style: 'font-size:12px' }, r.nto.overdue ? `Overdue (was due ${r.nto.due})` : `Due ${r.nto.due} (${r.nto.daysLeft} days)`) : '', r.nto.status === 'Needed' && !r.nto.due ? h('div', { class: 'muted', style: 'font-size:12px' }, 'Due 45 days after work starts') : '');
    return cell;
  };
  const table = h('div', { class: 'scroll' }), count = h('span', { class: 'muted' });
  const codeOf = (r) => r.refCode || (r.proposalId ? 'C' + String(r.proposalId).slice(1) : '');   // a project carries its contract code (C), the lead's proposal code (P) is history
  function draw() {
    const t = projectsFind.trim().toLowerCase(); const rows = d.rows.filter((r) => (projectsInactive || r.active) && (!t || [r.name, r.gc, r.client, r.address, r.proposalId, r.refCode].some((v) => String(v || '').toLowerCase().includes(t))));
    count.textContent = `${rows.length} shown`;
    table.replaceChildren(rows.length ? h('table', {}, h('thead', {}, h('tr', {}, [['Project', ''], ['Start', 'lo2'], ['Notice To Owner', '']].map(([x, c]) => h('th', { class: c }, x)), [['Contract', ''], ['Billed', 'lo2'], ['Owed To Us', '']].map(([x, c]) => h('th', { class: 'n ' + c }, x)), h('th', {}, 'Active'))),
      h('tbody', {}, rows.map((r) => h('tr', { class: r.active ? '' : 'muted' },
        h('td', { style: 'white-space:normal;min-width:14rem' }, h('a', { href: '#/projects/' + r.id }, r.name), r.active ? '' : h('div', { style: 'margin:.15rem 0' }, r.state === 'Closed Out' ? h('span', { class: 'pill Approved', title: 'Inactive, nothing owed either way' }, 'Closed Out') : h('span', { class: 'pill Pending', title: 'Inactive: not shown in the active list, but still counted in what is owed' }, ['Inactive', r.owedToUs > 0.004 ? ` · GC owes ${money0(r.owedToUs)}` : '', r.weOwe > 0.004 ? ` · we owe ${money0(r.weOwe)}` : ''].join(''))), codeOf(r) ? h('div', { class: 'muted', style: 'font-size:12px' }, codeOf(r)) : '', r.gc ? h('div', { class: 'muted', style: 'font-size:13px' }, r.gc) : '', r.address ? h('div', { class: 'muted', style: 'font-size:13px' }, r.address) : ''),
        h('td', { class: 'lo2' }, canAdd ? h('input', { type: 'date', value: r.startDate || '', style: 'width:9.5rem', onchange: (e) => guard(err, async () => { await api('PUT', `/projects/${r.id}`, { startDate: e.target.value || null }); render(); })() }) : (r.startDate || '—')),
        ntoCell(r), h('td', { class: 'n' }, usd(r.contract)), h('td', { class: 'n lo2' }, usd(r.billed)), h('td', { class: 'n' }, usd(r.currentlyDue)),
        h('td', {}, h('input', { type: 'checkbox', checked: r.active, disabled: canAdd ? null : true, title: r.active ? 'Active: untick to close the project' : 'Inactive: tick to reopen', onchange: (e) => { const on = e.target.checked; if (!on && !confirm(`Mark ${r.name} inactive? It leaves the active list; nothing is deleted.`)) { e.target.checked = true; return; } guard(err, async () => { await api('PUT', `/projects/${r.id}`, { active: on }); await render(); if (!on) await askQuantities({ api, projectId: r.id, projectName: r.name }); })(); } }))))))
      : h('p', { class: 'muted' }, projectsInactive ? 'No projects match.' : 'No active projects match.'));
  }
  draw();
  return shell('projects', [h('div', { class: 'row spread' }, h('h1', {}, 'Projects'), h('div', { class: 'row', style: 'gap:.6rem' }, h('label', { style: 'margin:0' }, 'Year'), yearSel, canAdd && h('button', { onclick: () => signedDocModal().catch((e) => alert(e.message)), title: 'A signed PDF from DocuSign (or anywhere): it is read and saved in the project it belongs to' }, 'Add Signed Document'), canAdd && h('button', { class: 'primary', onclick: newProjectModal }, '+ New project'))), projectsTabs('projects'), summary,
    h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, `Alerts & Deadlines${d.alertCount ? ` (${d.alertCount})` : ''}`), h('div', { class: 'row', style: 'gap:.4rem' }, d.alerts.length ? h('button', { class: 'small', onclick: guard(alertErr, async () => { if (confirm(`Clear all ${d.alerts.length} alerts shown? An alert comes back only if it becomes more serious.`)) { await api('POST', '/projects/home/alerts/clear', { keys: d.alerts.map((a) => a.key) }); render(); } }) }, 'Clear All') : '', d.clearedCount ? h('button', { class: 'small', onclick: guard(alertErr, async () => { await api('POST', '/projects/home/alerts/clear', { restore: true }); render(); }) }, `Show ${d.clearedCount} Cleared`) : '')), alertErr, alertBox),
    h('div', { class: 'card' }, h('div', { class: 'row spread', style: 'flex-wrap:wrap;gap:.6rem' }, h('h2', {}, 'Projects'), h('div', { class: 'row', style: 'gap:.8rem;flex-wrap:wrap' }, find, h('label', { style: 'display:flex;gap:.35rem;align-items:center;margin:0;text-transform:none;letter-spacing:0;font-weight:400;font-size:14px' }, inactiveBox, 'Show Inactive'), count)), err, table)]);
}


// Edit a project's name, client, retainage, payment terms and address (the same checked address box as everywhere else).
function editProjectForm(pr) {
  const f = { name: h('input', { value: pr.name }), client: h('input', { value: pr.client }), ret: h('input', { type: 'number', min: '0', max: '100', step: '0.5', value: pr.retainagePct }),
    terms: h('input', { type: 'number', min: '0', max: '180', step: '1', value: pr.paymentTermsDays ?? '', placeholder: 'Blank = 30', title: 'Days the GC has to pay an invoice on this project. Leave blank for 30 days. An invoice with its own due date keeps that date.' }) };
  const addr = addressBlock(api, { kind: 'project', init: pr.addr, label: 'Project address (Florida)' });
  formModal(`Edit ${pr.name}`, [field('Project name', f.name), field('Client', f.client), field('GC retainage %', f.ret), field('Payment Terms (Days)', f.terms), h('div', { class: 'wide' }, addr.head, addr.el)],
    async () => { await api('PUT', `/projects/${pr.id}`, { name: f.name.value, client: f.client.value, retainagePct: f.ret.value, paymentTermsDays: f.terms.value, ...addr.payload() }); render(); }, 'Save');
}
async function newProjectModal() {
  const err = h('div'), note = h('div');
  const f = { name: h('input'), gc: h('select', {}, h('option', { value: '' }, 'Choose GC…'), state.gcs.filter((g) => !g.archived).map((g) => h('option', { value: g.id }, g.name))), client: h('input'), ret: h('input', { type: 'number', value: '0', min: '0', max: '100', step: '0.5' }) };
  const addr = addressBlock(api, { kind: 'project', init: null, label: 'Project address (Florida)' });
  const tradeRows = h('div'); const addRow = (tradeId = '', amount = '', hint = '') => {
    const sel = h('select', { class: tradeId || !hint ? '' : 'needs' }, h('option', { value: '' }, 'Trade…'), state.trades.filter((t) => !t.archived).map((t) => h('option', { value: t.id }, t.name)));
    const amt = h('input', { type: 'number', min: '0', step: '0.01', placeholder: 'Contract amount', value: amount });
    sel.value = tradeId; const row = h('div', { class: 'trade-row' }, sel, amt, hint ? h('span', { class: 'muted', style: 'font-size:12px;align-self:center' }, hint) : '', h('button', { class: 'small', type: 'button', onclick: () => row.remove() }, 'Remove')); row._get = () => ({ tradeId: sel.value, amount: amt.value }); tradeRows.append(row);
  };
  addRow();
  // Start from a document: the AI reads a proposal or signed contract and fills this form in. Nothing is saved until Create.
  let doc = null;   // { file } for an upload from this computer, or { itemId, name } for a SharePoint file; kind is Proposal / Contract / Work order
  const docBox = h('div'), pick = h('input', { type: 'file', accept: '.pdf,.png,.jpg,.jpeg', style: 'display:none' });
  const drawDoc = () => docBox.replaceChildren(doc ? h('div', { class: 'row', style: 'gap:.5rem' }, h('span', {}, '📄 ' + doc.name), h('span', { class: 'muted' }, `(kept as the project's ${doc.kind.toLowerCase()} file)`), h('button', { type: 'button', class: 'small', onclick: () => { doc = null; drawDoc(); } }, 'Remove')) : '');
  const fill = (d, source) => {
    doc = { ...source, kind: ['Proposal', 'Contract', 'Work order'].includes(d.documentType) ? d.documentType : 'Contract' }; drawDoc();
    if (d.name) f.name.value = d.name; if (d.gcId) f.gc.value = d.gcId; if (d.client) f.client.value = d.client; if (d.retainagePct != null) f.ret.value = d.retainagePct;
    addr.set(d.addr && d.addr.street ? { ...d.addr, verified: false } : null); if (d.addr?.street && d.addr?.city) addr.verifyNow?.();
    tradeRows.replaceChildren(); (d.lines.length ? d.lines : [{}]).forEach((l) => addRow(l.tradeId || '', l.amount ?? '', l.tradeId ? '' : (l.description || '').slice(0, 40))); if (!d.lines.length) addRow();
    notice(note, ''); if (d.warnings?.length) note.replaceChildren(h('div', { class: 'err' }, h('ul', { style: 'margin:0;padding-left:1.1rem' }, d.warnings.map((w) => h('li', {}, w)))));
    else note.replaceChildren(h('div', { class: 'ok' }, 'Read from the document. Check every field, then create the project.'));
  };
  pick.onchange = guard(note, async () => { const file = pick.files[0]; pick.value = ''; if (!file) return; notice(note, 'Reading the document with AI. This can take a minute…', 'ok'); const d = await uploadFile('/projects/draft', file); fill(d, { file, name: file.name }); });
  const spBtn = h('button', { type: 'button', class: 'small', style: 'display:none', onclick: guard(note, async () => { const it = await pickFromSharePoint(api); if (!it) return; notice(note, 'Reading the document with AI. This can take a minute…', 'ok'); const d = await api('POST', '/projects/draft-sharepoint', { itemId: it.id }); fill(d, { itemId: it.id, name: it.name }); }) }, 'Choose From SharePoint');
  api('GET', '/sharepoint/status').then((s) => { if (s.configured) spBtn.style.display = ''; }).catch(() => {});
  const bg = modal('New project', h('form', { onsubmit: guard(err, async (e) => {
    e.preventDefault();
    const trades = [...tradeRows.children].map((r) => r._get()).filter((t) => t.tradeId || t.amount);
    const r = await api('POST', '/projects', { name: f.name.value, gcId: f.gc.value, client: f.client.value, addr: (() => { if (!addr.ok()) throw new Error('Enter the project address and press "Verify address" (green check) first.'); return addr.get(); })(), retainagePct: f.ret.value, trades });
    let kept = '';
    if (doc) { try { if (doc.file) await uploadFile(`/projects/${r.id}/contract-file?kind=${encodeURIComponent(doc.kind)}`, doc.file); else await api('POST', `/projects/${r.id}/contract-file-sharepoint`, { itemId: doc.itemId, kind: doc.kind }); } catch (x) { kept = x.message; } }
    bg.remove(); location.hash = '#/projects/' + r.id; if (kept) setTimeout(() => alert('The project was created, but the document could not be kept: ' + kept + ' Add it under Contract And Work Order on the Documents tab.'), 300);
  }) }, h('div', { class: 'card', style: 'background:var(--navy-soft);margin-bottom:.8rem' }, h('label', {}, 'Start From A Document (Optional)'), h('div', { class: 'row', style: 'flex-wrap:wrap;gap:.5rem' }, pick, h('button', { type: 'button', class: 'small', onclick: () => pick.click() }, 'Upload Proposal Or Signed Contract'), spBtn),
    h('p', { class: 'muted', style: 'font-size:13px;margin:.3rem 0 0' }, 'AI fills in the name, GC, client, address, retainage and each trade with its amount. You check everything before anything is saved, and the document is kept as the project\'s contract file. Or skip this and type it all in.'), docBox, note),
    h('div', { class: 'form' },
    h('div', {}, h('label', {}, 'Project name'), f.name), h('div', {}, h('label', {}, 'GC'), f.gc), h('div', {}, h('label', {}, 'Client'), f.client), h('div', { class: 'wide' }, addr.head, addr.el),
    h('div', {}, h('label', {}, 'GC retainage %'), f.ret),
    h('div', { class: 'wide' }, h('label', {}, 'Trades and contract amounts'), tradeRows, h('button', { type: 'button', class: 'small', onclick: () => addRow() }, '+ Add trade'))),
    err, h('div', { class: 'row', style: 'margin-top:1rem;justify-content:flex-end' }, h('button', { class: 'primary', type: 'submit' }, 'Create project'))));
}

// The contract is in Documents (its own table at the top); an old link to a Contract tab opens Documents.
const TABS = [['trades', 'Trade Overview'], ['cos', 'Change Orders'], ['labor', 'Labor'], ['costs', 'Costs & Payables'], ['billing', 'Progress Billing'], ['docs', 'Documents'], ['origin', 'Bid History']];
// Under the GC and address: the project folder, the contract and the bid set plans, one row of links.
function projectLinks(p, canEdit, bidSet) {
  const plans = h('span');
  bidSet.then((b) => { if (b?.plans?.url) plans.replaceChildren(h('a', { class: 'small', href: b.plans.url, target: '_blank', rel: 'noopener', title: b.plans.name }, 'Bid Set Plans')); });
  const folder = p.project.folderUrl || canEdit ? estimating.folderButtons({ id: p.project.id, name: p.project.name, folderUrl: p.project.folderUrl, spPath: p.project.spPath }, canEdit, 'project', true) : '';
  return h('div', { class: 'row', style: 'flex-wrap:wrap;gap:.4rem 1.4rem;align-items:center;margin:0 0 .9rem' }, folder,
    p.project.contractUrl ? h('a', { class: 'small', href: p.project.contractUrl, target: '_blank', rel: 'noopener' }, 'Contract') : '', plans);
}
async function projectView(id, tab = 'trades') {
  if (tab === 'contract') { history.replaceState(null, '', `#/projects/${id}/docs`); tab = 'docs'; }
  if (!TABS.some(([k]) => k === tab)) tab = 'trades';   // a tab name that does not exist (an old or mistyped link) opens the first tab
  const p = await api('GET', '/projects/' + id);
  const bidSet = api('GET', `/projects/${id}/bid-set`).catch(() => null);   // looked up in SharePoint: the page does not wait for it
  const canEdit = isManager();
  const reload = () => render();
  let content;
  if (tab === 'trades') content = tradeOverview(p, canEdit, reload);
  else if (tab === 'cos') content = [changeOrders(p, reload), extraWorkCard(p, reload), proposals.proposalsCard(p, canEdit, reload)];
  else if (tab === 'billing') content = await billingTab(p, canEdit, reload);
  else if (tab === 'costs') content = await costsTab(p, canEdit, reload);
  else if (tab === 'labor') content = await laborTab(p, canEdit, reload);
  else if (tab === 'docs') content = await docsTab(p, canEdit, reload, bidSet);
  else if (tab === 'origin') content = await estimating.originCard(id);
  else content = h('div', { class: 'card soon' }, h('h2', {}, TABS.find((t) => t[0] === tab)[1]), h('p', {}, 'Coming in the next build step.'));
  return shell('projects', [
    h('p', {}, h('a', { href: '#/projects' }, '← All projects'), canEdit ? [' ', h('button', { class: 'small', onclick: () => editProjectForm(p.project) }, 'Edit Project')] : '', isSuper() ? [' ', h('button', { class: 'small danger', onclick: () => deleteProjectForm(p.project) }, 'Delete Project')] : ''),
    h('h1', {}, p.project.name, p.project.refCode ? h('span', { class: 'pill Approved', style: 'margin-left:.7rem;font-size:14px', title: 'Contract reference code: use it on every document' }, p.project.refCode) : '',
      p.project.state === 'Inactive' ? h('span', { class: 'pill Pending', style: 'margin-left:.5rem;font-size:14px', title: 'Inactive: not in the active list, but money is still owed on it and it is still counted' }, 'Inactive') : p.project.state === 'Closed Out' ? h('span', { class: 'pill Approved', style: 'margin-left:.5rem;font-size:14px', title: 'Inactive, nothing owed either way' }, 'Closed Out') : ''), h('p', { class: 'muted', style: 'margin-bottom:.3rem' }, `${p.project.gc} · ${p.project.client} · ${p.project.address}`), projectLinks(p, canEdit, bidSet),
    projectSummary(p),
    h('div', { class: 'tabs' }, TABS.map(([t, label]) => h('a', { class: t === tab ? 'on' : '', href: `#/projects/${id}/${t}` }, label))),
    content]);
}

// ------------------------------------------------------------------ the project summary: where the job stands, in plain numbers
// Paying an unverified subcontractor is stopped for everyone but the Super Admin, who is asked once and can go ahead (the payment is noted as made while unverified).
async function orProceed(fn) {
  try { return await fn({}); }
  catch (e) { if (isSuper() && /unverified subcontractor and cannot be paid/.test(e.message || '') && confirm(`${e.message}\n\nProceed anyway?`)) return fn({ confirmUnverified: true }); throw e; }
}
function projectSummary(p) {
  const T = p.totals, rd = (n) => Math.round(n * 100) / 100, pct = (a, b) => (b > 0 ? Math.max(0, Math.round((a / b) * 1000) / 10) : 0), fp = (n) => (n == null ? '—' : `${(Math.round(n * 10) / 10).toFixed(1)}%`);
  const contract = T.contract, billed = T.billed, received = T.received, unpaidBilled = rd(billed - received);   // billed and not yet paid, retainage included
  const original = rd(p.trades.reduce((n, t) => n + t.original, 0)), cos = rd(contract - original);
  const subs = T.subContract, vendors = T.supplierCost, labor = T.laborCost, cost = T.projectedCost, other = rd(cost - subs - vendors - labor);
  const profit = T.projectedProfit, margin = T.marginPct;
  const owedOut = rd(Math.max(0, subs - T.subPaid) + (vendors - T.supplierPaid));   // what we still have to pay subs and vendors, invoiced or not
  const health = margin == null ? ['gray', '#9aa0b4', 'No contract yet'] : margin >= 20 ? ['green', 'var(--green)', 'Strong'] : margin >= 10 ? ['amber', 'var(--amber)', 'Fair'] : margin >= 0 ? ['amber', '#d9632b', 'Thin'] : ['red', 'var(--red)', 'Loss'];
  const bar = (parts) => h('div', { class: 'pbar' }, parts.filter((x) => x[0] > 0).map(([v, c]) => h('i', { style: `width:${Math.min(100, v)}%;background:${c}` })));
  const card = (cls, label, value, sub, extra) => h('div', { class: 'pcard ' + cls }, h('div', { class: 'l' }, label), h('div', { class: 'v' }, value), sub ? h('div', { class: 's' }, sub) : '', extra || '');
  // the whole contract dollar, split into what it costs and what is left
  const seg = [['Subcontractors', subs, '#4c4aa8'], ['Vendors', vendors, '#d68910'], ['Labor', labor, '#2a9d8f'], ...(other > 0.005 ? [['Other', other, '#9aa0b4']] : [])];
  const denom = Math.max(contract, cost, 1), cents = (v) => `${Math.max(0, Math.round((v / (contract || 1)) * 100))}¢`;
  const split = h('div', { class: 'psplit' }, h('h3', {}, 'Where Each $1.00 Of The Contract Goes'), h('div', { class: 's muted', style: 'font-size:13px' }, `Contract ${usd(contract)} · total cost ${usd(cost)} (subcontracts, vendor invoices and labor, whether paid or not)`),
    h('div', { class: 'bar' }, [...seg.filter(([, v]) => v > 0.005).map(([n, v, c]) => h('i', { style: `width:${(Math.max(0, v) / denom) * 100}%;background:${c}`, title: `${n} ${usd(v)}` })), profit > 0 ? h('i', { style: `width:${(profit / denom) * 100}%;background:var(--green)`, title: `Profit ${usd(profit)}` }) : '']),
    h('div', { class: 'legend' }, [...seg.filter(([, v]) => v > 0.005).map(([n, v, c]) => h('span', {}, h('b', { style: `background:${c}` }), `${n} ${usd(v)} (${cents(v)})`)), h('span', {}, h('b', { style: `background:${profit >= 0 ? 'var(--green)' : 'var(--red)'}` }), `${profit >= 0 ? 'Profit' : 'Loss'} ${usd(Math.abs(profit))} (${cents(Math.abs(profit))})`)]));
  // the job's progress side by side: how much is billed, collected, and spent
  const prog = (label, v, color) => h('div', { class: 'mini' }, h('span', {}, label), h('div', { class: 't' }, h('i', { style: `width:${Math.min(100, v)}%;background:${color}` })), h('span', { class: 'n' }, `${v}%`));
  const billedPct = pct(billed, contract), costPct = pct(cost, contract), recvPct = pct(received, contract);
  const rated = p.trades.filter((t) => t.contract > 0 && t.marginPct != null && t.projectedCost > 0), best = [...rated].sort((a, b) => b.marginPct - a.marginPct)[0], worst = [...rated].sort((a, b) => a.marginPct - b.marginPct)[0], losing = rated.filter((t) => t.projectedProfit < 0);
  const notes = [];
  notes.push([billedPct >= 100 ? 'ok' : '', `Billed ${billedPct}% of the contract; ${usd(T.unbilled)} still to bill.`]);
  if (unpaidBilled > 0) notes.push(['warn', `${usd(unpaidBilled)} is billed and not paid yet (${usd(T.currentlyDue)} due now${T.retainageOutstanding ? ` plus ${usd(T.retainageOutstanding)} retainage held` : ''}).`]);
  if (costPct > billedPct + 10) notes.push(['warn', `Cost committed (${costPct}%) is running ahead of billing (${billedPct}%). Keep an eye on cash.`]);
  else if (billedPct > costPct + 10) notes.push(['ok', `Billing (${billedPct}%) is ahead of cost committed (${costPct}%).`]);
  if (owedOut > 0) notes.push(['', `${usd(owedOut)} still to pay out to subcontractors and vendors, invoiced or not.`]);
  if (T.subHeld > 0) notes.push(['', `${usd(T.subHeld)} of subcontractor payments is held until final.`]);
  const loose = Math.round(((T.unallocatedCost || 0) - (p.wholeJobLabor || 0)) * 100) / 100;   // a supervisor's whole-job labor is meant to have no trade
  if (loose > 0.005) notes.push(['warn', `${usd(loose)} of cost is not tied to a trade.`]);
  if (losing.length) notes.push(['bad', `Losing money on ${losing.map((t) => `${t.name} (${usd(t.projectedProfit)})`).join(', ')}.`]);
  const read = h('div', { class: 'pread' },
    h('div', { class: 'psplit' }, h('h3', {}, 'How Far Along'), prog('Billed', billedPct, 'var(--navy)'), prog('Collected', recvPct, 'var(--green)'), prog('Cost committed', costPct, '#d68910'),
      best && worst ? h('div', { class: 's muted', style: 'font-size:13px;margin-top:.5rem' }, `Best margin: ${best.name} ${fp(best.marginPct)}`, rated.length > 1 ? ` · Lowest: ${worst.name} ${fp(worst.marginPct)}` : '') : ''),
    h('div', { class: 'psplit' }, h('h3', {}, 'What Stands Out'), notes.length ? h('ul', {}, notes.map(([c, t]) => h('li', { class: c }, t))) : h('p', { class: 'muted' }, 'Nothing yet.')));
  return h('div', { class: 'psum' },
    h('div', { class: 'row-a' },
      card('', 'Contract Value', usd(contract), `Original ${usd(original)}${cos ? ` · approved change orders ${usd(cos)}` : ''}`),
      card('', 'Billed To Date', usd(billed), `${billedPct}% of the contract`, bar([[billedPct, 'var(--navy)']])),
      card('amber', 'Billed, Not Paid', usd(unpaidBilled), T.retainageOutstanding ? `Retainage held ${usd(T.retainageOutstanding)} · due now ${usd(T.currentlyDue)}` : `Due now ${usd(T.currentlyDue)}`),
      card('gray', 'Still To Bill', usd(T.unbilled), `${rd(100 - billedPct)}% of the contract remaining`),
      card('gray', 'Total Cost', usd(cost), `Subs ${usd(subs)} · Vendors ${usd(vendors)} · Labor ${usd(labor)}`, bar([[pct(subs, cost), '#4c4aa8'], [pct(vendors, cost), '#d68910'], [pct(labor, cost), '#2a9d8f']])),
      h('div', { class: 'pcard ' + health[0] }, h('div', { class: 'l' }, 'Projected Profit'), h('div', { class: 'pprofit' }, h('div', {}, h('div', { class: 'v' }, usd(profit)), h('div', { class: 's' }, `${health[2]} margin · contract minus total cost`)),
        h('div', { class: 'ring', style: `--p:${Math.max(0, Math.min(100, margin || 0))};--c:${health[1]}`, title: 'Projected margin' }, h('span', {}, fp(margin)))))),
    split, read);
}

// ------------------------------------------------------------------ contract / work order (a section of the Documents tab)
async function contractTab(p, canEdit, reload) {
  const c = await api('GET', `/projects/${p.project.id}/contract`); const err = h('div'); const pid = p.project.id;
  const kind = h('select', {}, ['Contract', 'Work order'].map((k) => h('option', { value: k }, k))), file = h('input', { type: 'file', accept: '.pdf,.png,.jpg,.jpeg', style: 'display:none' });
  file.onchange = guard(err, async () => { const f = file.files[0]; if (!f) return; notice(err, 'Reading the document with AI. This can take a minute…', 'ok'); const r = await uploadFile(`/projects/${pid}/contract?kind=${encodeURIComponent(kind.value)}`, f); if (r.error) throw new Error('Saved, but not read: ' + r.error); reload(); });
  const dollars = (v) => (v == null ? '—' : usd(v));
  const cf = (await api('GET', `/projects/${pid}/contract-file`)).file, swap = h('input', { type: 'file', accept: '.pdf,.png,.jpg,.jpeg', style: 'display:none' });
  swap.onchange = guard(err, async () => { const f = swap.files[0]; swap.value = ''; if (!f) return; if (cf && !confirm(`Replace ${cf.name} with ${f.name}?`)) return; await uploadFile(`/projects/${pid}/contract-file?kind=Contract`, f); reload(); });
  // the contract as one row of a table, like the other documents: its file, where it stands, and what can be done with it
  const where = c.applied ? [h('span', { class: 'pill Approved' }, 'Applied'), ` ${c.applied.contractNumber || ''}${c.applied.contractDate ? ' · dated ' + c.applied.contractDate : ''} · total ${dollars(c.applied.total)} · retainage ${c.applied.retainagePct ?? '—'}%${c.applied.netDays != null ? ' · net ' + c.applied.netDays + ' days' : ''}`,
      c.applied.documentId ? [' · ', h('a', { href: `/api/documents/${c.applied.documentId}/file`, target: '_blank', rel: 'noopener' }, 'Open the file it was read from')] : '']
    : c.review ? [h('span', { class: 'pill Pending' }, 'Read, Not Applied'), ' Until it is applied, the trade figures from the proposal stay in use.']
    : [h('span', { class: 'pill' }, 'Not Read'), ' The trade figures from the winning proposal are in use until a signed contract or work order is applied.'];
  const th = (t) => h('th', {}, t);
  const head = h('div', { class: 'card', id: 'contract' }, h('div', { class: 'row spread' }, h('h2', {}, 'Contract And Work Order')), err,
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, th('Type'), th('File'), th('Where It Stands'), canEdit && th(''))),
      h('tbody', {}, h('tr', {}, h('td', {}, c.applied?.kind || c.review?.kind || 'Contract'),
        h('td', { style: 'white-space:normal' }, cf ? h('a', { href: cf.url, target: '_blank', rel: 'noopener' }, cf.name) : h('span', { class: 'muted' }, 'No contract uploaded yet'), cf?.spUrl ? h('div', {}, h('a', { href: cf.spUrl, target: '_blank', rel: 'noopener', class: 'muted', style: 'font-size:13px' }, 'In SharePoint')) : ''),
        h('td', { style: 'white-space:normal;font-size:13px' }, where),
        canEdit && h('td', {}, h('div', { class: 'row', style: 'gap:.4rem;flex-wrap:wrap' }, swap, h('button', { class: 'small', title: 'Keep a different file without reading it', onclick: () => swap.click() }, cf ? 'Replace File' : 'Add File'),
          cf ? h('button', { class: 'small danger', onclick: guard(err, async () => { if (confirm(`Remove ${cf.name}? The file is deleted from the platform. A copy already in SharePoint stays there.`)) { await api('DELETE', `/projects/${pid}/contract-file`); reload(); } }) }, 'Remove File') : '')))))),
    canEdit ? h('div', { class: 'row', style: 'margin-top:.7rem;flex-wrap:wrap' }, kind, file, h('button', { class: 'primary', onclick: () => file.click() }, c.review ? 'Upload A Different One' : 'Upload And Read'), h('span', { class: 'muted', style: 'font-size:13px' }, 'PDF or photo, read by AI. The trades and amounts do not change until you press Apply To Project.')) : '',
    c.applied?.paymentTerms ? h('p', { style: 'margin:.5rem 0 0' }, h('b', {}, 'Payment terms: '), c.applied.paymentTerms) : '');
  const parts = [head];
  if (c.review) {
    const r = c.review, rerr = h('div');
    const hd = { no: h('input', { value: r.contractNumber ?? '' }), date: h('input', { type: 'date', value: r.contractDate ?? '' }), total: num(r.total ?? ''), ret: num(r.retainagePct ?? ''), net: h('input', { type: 'number', min: '0', max: '365', step: '1', value: r.netDays ?? '' }), terms: h('textarea', { rows: 2 }, r.paymentTerms ?? '') };
    const doHead = guard(rerr, async () => { await api('PUT', `/contract-runs/${r.id}`, { contractNumber: hd.no.value, contractDate: hd.date.value, total: hd.total.value, retainagePct: hd.ret.value, netDays: hd.net.value, paymentTerms: hd.terms.value }); notice(rerr, 'Saved.', 'ok'); });
    const tradeSel = (l) => { const s = h('select', { disabled: !canEdit ? true : null, class: l.tradeId ? '' : 'needs' }, h('option', { value: '' }, 'Choose trade…'), c.trades.map((t) => h('option', { value: t.id }, t.name))); s.value = l.tradeId || ''; s.onchange = guard(rerr, async () => { await api('PUT', `/contract-lines/${l.id}`, { tradeId: s.value }); reload(); }); return s; };
    const lineRow = (l) => { const d = h('input', { value: l.description, style: 'width:100%;min-width:18rem' }), a = h('input', { type: 'number', step: '0.01', min: '0', value: l.amount ?? '', class: l.amount == null ? 'needs' : '', style: 'width:9rem' }), inc = h('input', { type: 'checkbox' }); inc.checked = l.include;
      d.onchange = guard(rerr, async () => { await api('PUT', `/contract-lines/${l.id}`, { description: d.value }); }); a.onchange = guard(rerr, async () => { await api('PUT', `/contract-lines/${l.id}`, { amount: a.value }); reload(); }); inc.onchange = guard(rerr, async () => { await api('PUT', `/contract-lines/${l.id}`, { include: inc.checked }); reload(); });
      return h('tr', { class: l.include ? '' : 'muted' }, h('td', {}, inc), h('td', {}, d), h('td', {}, tradeSel(l)), h('td', { class: 'n' }, a), canEdit && h('td', {}, h('button', { class: 'small danger', onclick: guard(rerr, async () => { await api('DELETE', `/contract-lines/${l.id}`); reload(); }) }, 'Remove'))); };
    const addLine = guard(rerr, async () => { await api('POST', `/contract-runs/${r.id}/lines`, { description: 'New line' }); reload(); });
    const cmp = r.compare, stateLabel = { new: 'New trade', same: 'Same as proposal', changed: 'Changed' };
    parts.push(h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, `Review: ${r.kind} read by AI`), h('span', { class: 'muted', style: 'font-size:13px' }, `${r.by || ''} · ${new Date(r.createdAt).toLocaleString()}`)), rerr,
      (r.warnings || []).length ? h('div', { class: 'err' }, h('ul', { style: 'margin:0;padding-left:1.1rem' }, r.warnings.map((w) => h('li', {}, w)))) : '',
      h('div', { class: 'form' }, field('Contract / PO number', hd.no), field('Dated', hd.date), field('Total price', hd.total), field('Retainage %', hd.ret), field('Payment due (net days)', hd.net), field('Payment terms', hd.terms, 'wide')),
      canEdit && h('div', { class: 'row', style: 'margin:.5rem 0' }, h('button', { class: 'small', onclick: doHead }, 'Save these details')),
      h('h3', { style: 'margin:1rem 0 .3rem' }, 'Scope lines'), h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Use'), h('th', {}, 'Line as written'), h('th', {}, 'Trade'), h('th', { class: 'n' }, 'Price'), h('th'))), h('tbody', {}, r.lines.map(lineRow)))),
      canEdit && h('div', { class: 'row', style: 'margin-top:.5rem' }, h('button', { class: 'small', onclick: addLine }, '+ Add a line')),
      h('h3', { style: 'margin:1rem 0 .3rem' }, 'Compared with the proposal figures now on the project'),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Trade'), h('th', { class: 'n' }, 'On project now'), h('th', { class: 'n' }, 'This contract'), h('th', {}, ''))), h('tbody', {}, cmp.rows.map((x) => h('tr', {}, h('td', {}, x.name), h('td', { class: 'n' }, dollars(x.current)), h('td', { class: 'n' }, usd(x.contract)), h('td', {}, h('span', { class: 'pill ' + (x.state === 'same' ? 'Approved' : x.state === 'new' ? 'Pending' : 'Expiring') }, stateLabel[x.state])))), cmp.notInContract.map((x) => h('tr', { class: 'muted' }, h('td', {}, x.name), h('td', { class: 'n' }, usd(x.original)), h('td', { class: 'n' }, '—'), h('td', {}, 'Not on this contract: kept as is')))),
        h('tfoot', {}, h('tr', { class: 'total' }, h('td', {}, 'Contract lines included'), h('td'), h('td', { class: 'n' }, usd(cmp.total)), h('td'))))),
      canEdit && h('div', { class: 'row', style: 'margin-top:1rem' }, h('button', { class: 'primary', onclick: guard(rerr, async () => { if (!confirm('Apply this contract? The project trades and amounts, and the retainage, will be set from it.')) return; const a = await api('POST', `/contract-runs/${r.id}/apply`, {}); alert(`Applied. ${a.created} trade${a.created === 1 ? '' : 's'} added, ${a.changed} changed, contract total ${usd(a.total)}.${a.notInContract.length ? ' Not on the contract and left as they were: ' + a.notInContract.join(', ') + '.' : ''}`); reload(); }) }, 'Apply to project'), h('button', { onclick: guard(rerr, async () => { if (confirm('Discard this reading? The uploaded file stays in Documents.')) { await api('DELETE', `/contract-runs/${r.id}`); reload(); } }) }, 'Discard'))));
  }
  // tentative invoice schedule (from the applied contract, or the one under review)
  const rows = c.review ? c.review.schedule : c.schedule, serr = h('div');
  if (rows.length || canEdit) parts.push(h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, 'Tentative invoice schedule'), canEdit && h('button', { class: 'small', onclick: () => { const f = { label: h('input'), amount: num(''), date: h('input', { type: 'date' }) }; formModal('Add a billing line', [field('What is being billed', f.label), field('Amount', f.amount), field('Expected date', f.date)], async () => { await api('POST', `/projects/${pid}/invoice-schedule`, { label: f.label.value, amount: f.amount.value, expectedDate: f.date.value }); reload(); }, 'Add'); } }, '+ Add line')), serr,
    h('p', { class: 'muted', style: 'margin-top:0' }, c.review ? 'Drafted from the contract under review. It becomes the schedule when you apply it.' : 'What the contract says will be billed. Invoices are matched to these lines later; nothing is invoiced from here.'),
    rows.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['What', 'Basis', '%', 'Amount', 'Expected', 'Status'].map((t, i) => h('th', { class: i === 2 || i === 3 ? 'n' : '' }, t)), h('th'))),
      h('tbody', {}, rows.map((s) => { const amt = h('input', { type: 'number', step: '0.01', min: '0', value: s.amount ?? '', placeholder: 'by progress', style: 'width:9rem', disabled: s.status === 'Invoiced' || !canEdit ? true : null }), dt = h('input', { type: 'date', value: s.expectedDate ?? '', disabled: s.status === 'Invoiced' || !canEdit ? true : null });
        amt.onchange = guard(serr, async () => { await api('PUT', `/invoice-schedule/${s.id}`, { amount: amt.value }); reload(); }); dt.onchange = guard(serr, async () => { await api('PUT', `/invoice-schedule/${s.id}`, { expectedDate: dt.value }); reload(); });
        return h('tr', { class: s.status === 'Skipped' ? 'muted' : '' }, h('td', {}, s.label, s.note ? h('div', { class: 'muted', style: 'font-size:12px' }, s.note) : ''), h('td', {}, s.basis || ''), h('td', { class: 'n' }, s.percent != null ? s.percent + '%' : ''), h('td', { class: 'n' }, amt), h('td', {}, dt), h('td', {}, h('span', { class: 'pill ' + (s.status === 'Invoiced' ? 'Approved' : s.status === 'Skipped' ? '' : 'Pending') }, s.status === 'Invoiced' && s.invoiceNumber ? 'Invoiced #' + s.invoiceNumber : s.status)),
          canEdit && s.status !== 'Invoiced' && h('td', {}, h('button', { class: 'small', onclick: guard(serr, async () => { await api('PUT', `/invoice-schedule/${s.id}`, { status: s.status === 'Skipped' ? 'Tentative' : 'Skipped' }); reload(); }) }, s.status === 'Skipped' ? 'Restore' : 'Skip'), ' ', h('button', { class: 'small danger', onclick: guard(serr, async () => { await api('DELETE', `/invoice-schedule/${s.id}`); reload(); }) }, 'Remove'))); })))) : h('p', { class: 'muted' }, 'No billing lines yet. Upload and apply a contract to draft them.')));
  return h('div', {}, ...parts);
}

// A trade's description, small under its name: what the trade covers on this job, or the change order that brought it in ("CO 1").
function tradeNote(t) {
  if (!t.description && !t.documentId) return '';
  return h('div', { class: 'muted trade-note', style: 'font-size:12px;white-space:pre-line;font-weight:400;max-width:24rem;line-height:1.3' }, t.description || '',
    t.documentId ? [t.description ? ' · ' : '', h('a', { href: `/api/documents/${t.documentId}/file`, target: '_blank', rel: 'noopener', title: 'The document this trade came from' }, t.documentName || 'File')] : '');
}
// A list of the company's trades, with "New trade name…" for the office: a trade this job needs that is not in the list yet is added to it.
function tradePicker(exclude = new Set(), { blank = 'Choose trade…', cls = '' } = {}) {
  const opts = () => [h('option', { value: '' }, blank), ...state.trades.filter((t) => !t.archived && !exclude.has(t.id)).map((t) => h('option', { value: t.id }, t.name)), isManager() ? h('option', { value: '__new' }, '+ New Trade Name…') : ''];
  const sel = h('select', { class: cls }, opts()); let last = '';
  sel.addEventListener('focus', () => { if (sel.value !== '__new') last = sel.value; });
  sel.addEventListener('change', async () => {
    if (sel.value !== '__new') { last = sel.value; return; }
    const name = (prompt('Name of the new trade (it is added to the trade list for every project):') || '').trim(); sel.value = last; if (!name) return;
    try { const t = await api('POST', '/admin/trades', { name }); state.trades = [...state.trades, t]; sel.replaceChildren(...opts()); sel.value = last = t.id; sel.dispatchEvent(new Event('change')); }
    catch (e) { alert(e.message); }
  });
  return sel;
}
const tradeDescPlaceholder = 'What this trade covers on this job, one task per line (for example: Metal stud walls at the corridor, Soffits at the lobby). For a trade brought in by a change order, the CO #, such as CO 1.';

function tradeOverview(p, canEdit, reload) {
  const err = h('div'), pid = p.project.id;
  const th = (t, n, extra = '') => h('th', { class: (n ? 'n ' : '') + extra }, t);
  const editAmount = (t) => h('span', { class: canEdit ? 'edit' : '', title: canEdit ? 'Click to edit' : '', onclick: canEdit ? guard(err, async () => {
    const v = prompt(`Original contract amount for ${t.name}`, t.original); if (v === null) return;
    await api('PUT', `/projects/${pid}/trades/${t.id}`, { amount: v }); reload();
  }) : null }, usd(t.original));
  const editTrade = (t) => {
    const f = { desc: h('textarea', { rows: 4, placeholder: tradeDescPlaceholder }, t.description || ''), amount: num(t.original) };
    formModal(`Edit ${t.name}`, [field('Description (shown small under the trade)', f.desc, 'wide'), field('Original contract', f.amount)],
      async () => { await api('PUT', `/projects/${pid}/trades/${t.id}`, { description: f.desc.value, amount: f.amount.value }); reload(); });
  };
  const addTrade = () => {
    const f = { trade: tradePicker(new Set(p.trades.map((t) => t.tradeId))), amount: num('', { placeholder: '0.00' }), desc: h('textarea', { rows: 3, placeholder: tradeDescPlaceholder }) };
    formModal('Add A Trade', [h('p', { class: 'muted wide', style: 'margin-top:0' }, 'A change order that brings in a trade this job did not have can be added here as its own trade, described as the change order (for example CO 1). The next change order for that trade then goes against it, not on top of another change order. To read the trade, description and amount from the document, use From A Document.'),
      field('Trade', f.trade), field('Original contract', f.amount), field('Description (shown small under the trade)', f.desc, 'wide')],
      async () => { await api('POST', `/projects/${pid}/trades`, { tradeId: f.trade.value, amount: f.amount.value, description: f.desc.value }); reload(); }, 'Add Trade');
  };
  const newProposal = guard(err, async () => { const d = await api('GET', `/projects/${pid}/proposals`); proposals.proposalForm(p, d.nextNumber, reload); });
  const sum = (k) => Math.round(p.trades.reduce((n, t) => n + Math.round(t[k] * 100), 0)) / 100;
  return h('div', { class: 'card' }, h('div', { class: 'row spread', style: 'flex-wrap:wrap;gap:.5rem' }, h('h2', {}, 'Trade performance'),
    canEdit ? h('div', { class: 'row', style: 'gap:.5rem;flex-wrap:wrap' }, h('button', { class: 'primary', onclick: addTrade }, '+ Add Trade'), h('button', { title: 'Read a change order (or proposal) with AI: add it as a change order, or as a new trade', onclick: () => coFromDocument(p, reload) }, 'From A Document'),
      h('button', { onclick: () => coEditForm(p, reload, null) }, '+ Change Order'), h('button', { title: 'Make a proposal or change order proposal to send the GC', onclick: newProposal }, '+ Proposal')) : ''), err,
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, th('Trade'), th('Original Contract', 1), th('Approved COs', 1, 'lo'), th('Contract Total', 1), th('Work Billed', 1, 'lo3'), th('Retainage Held', 1, 'lo2'), th('Received', 1, 'lo3'), th('Owed To Us Now', 1), th('Actual Cost', 1, 'lo3'), th('Projected Profit', 1), th('Profit %', 1), canEdit && th(''))),
      h('tbody', {}, p.trades.map((t) => h('tr', {}, h('td', { style: 'white-space:normal' }, t.name, tradeNote(t)), h('td', { class: 'n' }, editAmount(t)), h('td', { class: 'n lo' }, usd(t.approvedCOs)), h('td', { class: 'n' }, usd(t.contract)), h('td', { class: 'n lo3' }, usd(t.billed)), h('td', { class: 'n lo2' }, usd(t.retainageOutstanding)), h('td', { class: 'n lo3' }, usd(t.received)), h('td', { class: 'n' }, usd(t.currentlyDue)), h('td', { class: 'n lo3' }, usd(t.actualCost)), h('td', { class: 'n ' + cls(t.projectedProfit) }, usd(t.projectedProfit)), h('td', { class: 'n ' + cls(t.projectedProfit) }, t.marginPct == null ? '—' : `${t.marginPct.toFixed(1)}%`),
        canEdit && h('td', { style: 'white-space:nowrap' }, h('button', { class: 'small', title: 'Change the description or the original contract', onclick: () => editTrade(t) }, 'Edit'), ' ', h('button', { class: 'small', title: `Add a change order to ${t.name}`, onclick: () => coEditForm(p, reload, null, t.id) }, '+ CO'), ' ',
          h('button', { class: 'small danger', onclick: guard(err, async () => { if (confirm(`Remove ${t.name} from this project?`)) { await api('DELETE', `/projects/${pid}/trades/${t.id}`); reload(); } }) }, 'Remove'))))),
      h('tfoot', {}, h('tr', { class: 'total' }, h('td', {}, 'Project'), h('td', { class: 'n' }, usd(sum('original'))), h('td', { class: 'n lo' }, usd(sum('approvedCOs'))), h('td', { class: 'n' }, usd(p.totals.contract)), h('td', { class: 'n lo3' }, usd(p.totals.billed)), h('td', { class: 'n lo2' }, usd(p.totals.retainageOutstanding)), h('td', { class: 'n lo3' }, usd(p.totals.received)), h('td', { class: 'n' }, usd(p.totals.currentlyDue)), h('td', { class: 'n lo3' }, usd(p.totals.actualCost)), h('td', { class: 'n ' + cls(p.totals.projectedProfit) }, usd(p.totals.projectedProfit)), h('td', { class: 'n ' + cls(p.totals.projectedProfit) }, p.totals.marginPct == null ? '—' : `${p.totals.marginPct.toFixed(1)}%`), canEdit && h('td'))))),
    p.trades.length ? '' : h('p', { class: 'muted' }, 'No trades on this project yet. Press Add Trade, or apply the contract under Documents.'),
    h('p', { class: 'muted', style: 'margin-top:.8rem' }, 'Projected profit = contract minus actual cost minus unbilled subcontract commitments. Only approved change orders change the contract. Work Billed is the invoices plus the retainage the GC is holding back; Retainage Held is logged beside the invoices and never taken off them.'));
}

// Add or edit one change order (the same window on Trade Overview and Change Orders). tradeId picks the trade for a new one.
// ticket: the same window opened by Create Change Order on an extra work ticket, filled in from the ticket. Revenue Change starts at the
// price the server suggests: labor from the estimating sheet for the crew hours, the trip charge on a return trip, never below the
// minimum ticket, with its working shown (or empty with the reason when the sheet gives none). The office types the price of the
// materials and may untick the trip charge; the working follows. The office can change Revenue Change to any figure. The change order
// is added as Pending, and the signed ticket goes on it as a PDF.
function coEditForm(p, reload, co, tradeId = '', ticket = null) {
  const d = ticket?.changeOrderDraft;
  const f = { number: h('input', { value: co?.number ?? d?.number ?? '' }), desc: d ? h('textarea', { rows: 5, maxlength: 1000, value: d.description }) : h('input', { value: co?.description ?? '' }), trade: h('select', {}, p.trades.map((t) => h('option', { value: t.id }, t.name + (t.description ? ` (${t.description.split('\n')[0].slice(0, 40)})` : '')))), status: h('select', {}, ['Pending', 'Approved', 'Rejected'].map((s) => h('option', { value: s }, s))), date: h('input', { type: 'date', value: co?.approvedDate ?? '' }), amount: h('input', { type: 'number', step: '0.01', value: co?.amount ?? d?.amount ?? '' }),
    hours: h('input', { type: 'number', step: '0.01', min: '0', value: co?.addedHours ?? '', placeholder: 'Optional' }) };   // Added Hours: crew hours this change order adds to its trade's labor budget once approved (office only)
  if (co) { f.trade.value = co.projectTradeId; f.status.value = co.status; } else if (d?.projectTradeId) f.trade.value = d.projectTradeId; else if (tradeId) f.trade.value = tradeId;
  // none of the ticket's trades is on this project: the list starts on no trade, so the first one is never taken without anyone choosing it
  const noTrade = d && !d.projectTradeId; if (noTrade) { f.trade.prepend(h('option', { value: '' }, 'Choose the trade…')); f.trade.value = ''; }
  if (!p.trades.length) { alert('This project has no trades yet. Add a trade first (or read the change order From A Document to add it as a new trade).'); return; }
  const tp = d ? ticketPriceFields(d, ticket, f.amount) : null;
  if (d) return formModal('Add Change Order', [h('p', { class: 'muted wide', style: 'margin:0' }, `From extra work ticket ${ticket.number}. Change anything below. It is added as Pending, with the ticket attached as a PDF. ${d.priceNote}${noTrade ? ' The ticket\'s trade is not on this project: choose the trade.' : ''}`),
    field('CO #', f.number), field('Trade', f.trade), field('Description', f.desc, 'wide'), ...tp.fields, field('Revenue Change', f.amount)], async () => {
    if (!f.trade.value) throw new Error('Choose the trade.');
    await api('POST', `/projects/${p.project.id}/extra-work/${ticket.id}/change-order`, { number: f.number.value, description: f.desc.value, projectTradeId: f.trade.value, amount: f.amount.value, ...tp.values() }); reload();
  }, 'Create Change Order');
  formModal(co ? `Edit ${co.number}` : 'Add Change Order', [field('CO #', f.number), field('Trade', f.trade), field('Description', f.desc, 'wide'), field('Status', f.status), field('Approved date', f.date), field('Revenue change', f.amount), isManager() ? field('Added Hours (Labor Budget)', f.hours) : ''], async () => {
    const body = { number: f.number.value, description: f.desc.value, projectTradeId: f.trade.value, status: f.status.value, approvedDate: f.date.value || null, amount: f.amount.value };
    if (isManager() && String(f.hours.value) !== String(co?.addedHours ?? '')) body.addedHours = f.hours.value;   // sent only when changed; counts toward the budget only while the change order is Approved
    await api(co ? 'PUT' : 'POST', `/projects/${p.project.id}/change-orders${co ? '/' + co.id : ''}`, body); reload();
  });
}
// Extra work tickets written in the field (or here): what the GC asked for outside the contract, signed on the supervisor's phone.
// Opening one shows everything on it; Create Change Order turns it into one pending change order.
function extraWorkCard(p, reload) {
  const box = h('div', {}, h('p', { class: 'muted' }, 'Loading…')), root = `/projects/${p.project.id}/extra-work`;
  const draw = () => api('GET', root).then((rows) => box.replaceChildren(ew.list(rows))).catch((e) => notice(box, e.message));
  const ew = makeExtraWork({ api, root, trades: state.trades.filter((t) => !t.archived), changed: () => draw(), office: { createChangeOrder: (t) => coEditForm(p, reload, null, '', t) } });
  draw();
  return h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, 'Extra Work Tickets'), h('button', { onclick: () => ew.start() }, '+ Extra Work Ticket')),
    h('p', { class: 'muted', style: 'margin:.2rem 0 .6rem;font-size:13px' }, 'Work the GC asked for on site that is not in the contract, written by a supervisor on the Time Clock or here, and signed by the GC on the phone. A ticket carries no price. Open a signed ticket and press Create Change Order to price it.'), box);
}
// From a document: AI reads the change order, a person checks it, then each line is added either as a change order to its trade or, for a
// trade the job did not have, as a NEW TRADE on the project (its amount the original contract, its description the CO #).
function coFromDocument(p, reload) {
  const pid = p.project.id, note = h('div'), body = h('div'), pick = h('input', { type: 'file', accept: '.pdf,.png,.jpg,.jpeg', style: 'display:none' }); let draft = null, added = false;
  const onProject = new Set(p.trades.map((t) => t.tradeId));
  const bg = modal('From A Document', h('div', { style: 'min-width:min(52rem,90vw)' }, h('div', { class: 'row', style: 'flex-wrap:wrap;gap:.5rem' }, pick, h('button', { type: 'button', class: 'small', onclick: () => pick.click() }, 'Upload Change Order PDF'), spBtn()),
    h('p', { class: 'muted', style: 'font-size:13px' }, 'AI reads it; you check it and can change anything; then each line is added as a change order to its trade, or as a new trade on this project. The file is kept on the project. If the AI cannot read it, type the lines in by hand.'), note, body), { mode: 'edit' });   // only Close shuts it: a stray click must not throw away the reading
  const discard = () => { if (draft && !added) api('DELETE', `/projects/${pid}/change-orders/draft/${draft.documentId}`).catch(() => {}); };
  new MutationObserver((_, ob) => { if (!document.body.contains(bg)) { ob.disconnect(); discard(); } }).observe(document.body, { childList: true });
  function spBtn() { const b = h('button', { type: 'button', class: 'small', style: 'display:none', onclick: guard(note, async () => { const it = await pickFromSharePoint(api, { title: 'Choose a change order from SharePoint' }); if (!it) return; read(() => api('POST', `/projects/${pid}/change-orders/read-sharepoint`, { itemId: it.id })); }) }, 'Choose From SharePoint'); api('GET', '/sharepoint/status').then((s) => { if (s.configured) b.style.display = ''; }).catch(() => {}); return b; }
  const read = async (get) => { discard(); notice(note, 'Reading the change order with AI. This can take a minute…', 'ok'); try { draft = await get(); } catch (e) { notice(note, e.message); return; } notice(note, ''); show(); };
  pick.onchange = () => { const f = pick.files[0]; pick.value = ''; if (f) read(() => uploadFile(`/projects/${pid}/change-orders/read`, f)); };
  function show() {
    const d = draft, e2 = h('div'); const f = { no: h('input', { value: d.number }), status: h('select', {}, ['Pending', 'Approved', 'Rejected'].map((x) => h('option', { value: x }, x))), date: h('input', { type: 'date', value: d.approvedDate || '' }), desc: h('input', { value: d.description || '' }) }; f.status.value = d.status;
    const rows = h('tbody'), upds = []; f.status.addEventListener('change', () => upds.forEach((u) => u())); const lineRow = (l) => {
      const sel = tradePicker(new Set(), { cls: l.tradeId ? '' : 'needs' }); sel.value = l.tradeId || '';
      const amt = h('input', { type: 'number', step: '0.01', value: l.amount ?? '', class: l.amount == null ? 'needs' : '', style: 'width:9rem' }), ds = h('input', { value: l.description || '', style: 'width:100%;min-width:14rem' });
      const as = h('select', {}, h('option', { value: 'co' }, 'Change Order'), h('option', { value: 'trade' }, 'New Trade')); let asTouched = false; as.onchange = () => { asTouched = true; upd(); };
      const hint = h('div', { class: 'muted', style: 'font-size:12px;max-width:16rem;white-space:normal' });
      const upd = () => {
        const isNew = !!sel.value && !onProject.has(sel.value), approved = f.status.value === 'Approved'; if (!asTouched) as.value = isNew && approved && !(Number(amt.value) < 0) ? 'trade' : 'co';
        const wrong = as.value === 'trade' && sel.value && (!isNew || !approved);
        hint.textContent = !sel.value ? '' : as.value === 'trade' ? (!isNew ? 'Already on this project: add it as a change order instead.' : !approved ? 'Only an approved change order can become a new trade (its amount goes straight into the contract). Mark it Approved, or add it as a change order.' : 'Added as a new trade: this amount is its original contract and the line (with the CO #) is its description.') : isNew ? `New on this project: added with a zero original contract and this change order${approved ? '' : ' (in the contract once approved)'}.` : '';
        hint.className = wrong ? 'neg' : 'muted'; sel.classList.toggle('needs', !sel.value);
      };
      sel.addEventListener('change', upd); amt.addEventListener('input', upd); upds.push(upd); upd();
      const tr = h('tr', {}, h('td', {}, ds), h('td', {}, sel, hint), h('td', {}, as), h('td', { class: 'n' }, amt), h('td', {}, h('button', { type: 'button', class: 'small', onclick: () => tr.remove() }, 'Remove'))); tr._get = () => ({ tradeId: sel.value, description: ds.value, amount: amt.value, asTrade: as.value === 'trade' }); rows.append(tr);
    };
    (d.lines.length ? d.lines : [{}]).forEach(lineRow);
    body.replaceChildren(h('p', { class: 'muted', style: 'margin:.3rem 0' }, `File kept: ${d.fileName}`),
      d.error ? h('div', { class: 'err' }, d.error) : '', d.warnings?.length ? h('div', { class: 'err' }, h('ul', { style: 'margin:0;padding-left:1.1rem' }, d.warnings.map((w) => h('li', {}, w)))) : '',
      h('div', { class: 'form' }, field('CO #', f.no), field('Status', f.status), field('Approved date', f.date), field('What changed', f.desc, 'wide')),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Line'), h('th', {}, 'Trade'), h('th', {}, 'Add As'), h('th', { class: 'n' }, 'Amount'), h('th'))), rows)),
      h('button', { type: 'button', class: 'small', onclick: () => lineRow({}) }, '+ Add line'), e2,
      h('div', { class: 'row', style: 'margin-top:1rem;justify-content:flex-end' }, h('button', { type: 'button', class: 'primary', onclick: guard(e2, async () => {
        const lines = [...rows.children].map((r) => r._get()).filter((l) => l.tradeId || l.amount);
        await api('POST', `/projects/${pid}/change-orders/from-document`, { documentId: d.documentId, number: f.no.value, status: f.status.value, approvedDate: f.date.value || null, description: f.desc.value, lines }); added = true; bg.remove(); reload();
      }) }, 'Add To Project')));
  }
}

function changeOrders(p, reload) {
  const err = h('div');
  const edit = (co) => coEditForm(p, reload, co), fromDoc = () => coFromDocument(p, reload);
  const fileCell = (c) => { const pick = h('input', { type: 'file', accept: '.pdf,.png,.jpg,.jpeg', style: 'display:none', onchange: guard(err, async () => { const f = pick.files[0]; pick.value = ''; if (!f) return; await uploadFile(`/projects/${p.project.id}/change-orders/${c.id}/file`, f); reload(); }) });
    return h('td', { style: 'white-space:normal' }, c.documentId ? h('a', { href: `/api/documents/${c.documentId}/file`, target: '_blank', rel: 'noopener' }, c.documentName) : h('span', { class: 'muted' }, '—'), ' ', pick, h('button', { class: 'small', onclick: () => pick.click() }, c.documentId ? 'Replace' : 'Add File'),
      c.documentId ? [' ', h('button', { class: 'small danger', onclick: guard(err, async () => { if (confirm(`Remove ${c.documentName} from ${c.number}?`)) { await api('DELETE', `/projects/${p.project.id}/change-orders/${c.id}/file`); reload(); } }) }, 'Remove')] : ''); };
  // everyone signed its file and it is not approved yet: Mark Approved in the row, the signed date already filled in (a person still presses it)
  const signedApprove = (c) => proposals.signedApprove(c, err, async (d) => { await api('PUT', `/projects/${p.project.id}/change-orders/${c.id}`, { status: 'Approved', approvedDate: d }); reload(); });
  return h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, 'Change orders'), h('div', { class: 'row', style: 'gap:.5rem' }, h('button', { onclick: fromDoc }, 'From A Document'), h('button', { class: 'primary', onclick: () => edit(null) }, '+ Add change order'))), err,
    p.changeOrders.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['CO #', 'Description', 'Trade', 'Approved date', 'Status'].map((t) => h('th', {}, t)), h('th', { class: 'n' }, 'Revenue change'), h('th', {}, 'File'), h('th'))),
      h('tbody', {}, p.changeOrders.map((c) => h('tr', { id: 'co-' + c.id }, h('td', {}, c.number), h('td', { style: 'white-space:normal' }, c.description, c.addedHours ? h('div', { class: 'muted', style: 'font-size:12px' }, `Added Hours: ${c.addedHours}${c.status === 'Approved' ? '' : ' (count once approved)'}`) : ''), h('td', {}, c.trade), h('td', {}, c.approvedDate || '—'), h('td', {}, h('span', { class: 'pill ' + c.status }, c.status), proposals.ageText(c) ? h('div', { class: 'muted', style: 'font-size:12px' }, proposals.ageText(c)) : '', proposals.signedNote(c)), h('td', { class: 'n ' + cls(c.amount) }, usd(c.amount)), fileCell(c),
        h('td', {}, c.signedDate ? [signedApprove(c), ' '] : '', h('button', { class: 'small', onclick: () => edit(c) }, 'Edit'), ' ', h('button', { class: 'small danger', onclick: guard(err, async () => { if (confirm(`Delete ${c.number}?`)) { await api('DELETE', `/projects/${p.project.id}/change-orders/${c.id}`); reload(); } }) }, 'Delete'))))),
      h('tfoot', {}, h('tr', { class: 'total' }, h('td', { colspan: 5 }, 'Approved total (updates Trade Overview)'), h('td', { class: 'n' }, usd(p.coTotals.approved)), h('td'), h('td')), h('tr', {}, h('td', { colspan: 5, class: 'muted' }, 'Pending (not yet in contract)'), h('td', { class: 'n muted' }, usd(p.coTotals.pending)), h('td'), h('td'))))) : h('p', { class: 'muted' }, 'No change orders yet.'));
}


// ------------------------------------------------------------------ shared bits for billing and costs
const tradeSelect = (p, { project = false, value = '' } = {}) => { const s = h('select', {}, project ? h('option', { value: '' }, 'Project-level (no trade)') : '', p.trades.map((t) => h('option', { value: t.id }, t.name))); if (value) s.value = value; return s; };
const SVGNS = 'http://www.w3.org/2000/svg';
function pie(slices) {
  const total = slices.reduce((n, s) => n + Math.max(0, s.value), 0);
  const svg = document.createElementNS(SVGNS, 'svg'); svg.setAttribute('viewBox', '-1 -1 2 2'); svg.setAttribute('width', '190'); svg.setAttribute('height', '190'); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Contract breakdown: ' + slices.map((s) => `${s.label} ${usd(s.value)}`).join(', '));
  if (total <= 0) { const c = document.createElementNS(SVGNS, 'circle'); c.setAttribute('r', '1'); c.style.fill = 'var(--surface-3)'; svg.append(c); return svg; }
  let a = -Math.PI / 2;
  for (const s of slices.filter((x) => x.value > 0)) {
    const f = s.value / total, b = a + f * 2 * Math.PI;
    if (f >= 0.9999) { const c = document.createElementNS(SVGNS, 'circle'); c.setAttribute('r', '1'); c.style.fill = s.color; svg.append(c); break; }
    const path = document.createElementNS(SVGNS, 'path');
    path.setAttribute('d', `M0 0 L${Math.cos(a)} ${Math.sin(a)} A1 1 0 ${f > 0.5 ? 1 : 0} 1 ${Math.cos(b)} ${Math.sin(b)} Z`); path.style.fill = s.color;
    const t = document.createElementNS(SVGNS, 'title'); t.textContent = `${s.label}: ${usd(s.value)} (${(f * 100).toFixed(1)}%)`; path.append(t); svg.append(path); a = b;
  }
  return svg;
}
const legend = (slices) => h('div', {}, slices.map((s) => h('div', { class: 'row', style: 'gap:.5rem;margin:.25rem 0' }, h('span', { style: `width:12px;height:12px;border-radius:3px;background:${s.color};display:inline-block` }), h('span', {}, s.label), h('strong', { style: 'margin-left:auto;padding-left:1.5rem' }, usd(s.value)))));

// ------------------------------------------------------------------ tracking numbers on purchases
// A package's status as a pill: delivered green, a problem red, anything else amber.
const shipPill = (s) => h('span', { class: 'pill ' + (s.status === 'Delivered' ? 'Approved' : /^Problem|Cancelled/.test(s.status) ? 'Rejected' : s.status === 'Not checked' ? '' : 'Pending') }, s.status);
const shipWhen = (s) => (s.deliveredAt ? 'Delivered ' + new Date(s.deliveredAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : s.estDelivery ? 'Expected ' + new Date(s.estDelivery + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '');
const shipNumber = (s) => h('span', {}, s.link ? h('a', { href: s.link, target: '_blank', rel: 'noopener' }, s.number) : s.number, s.carrier ? h('span', { class: 'muted' }, ' · ' + s.carrier) : '');
const NOT_CONNECTED = 'The tracking service is not connected yet, so delivery alerts are off. The numbers are kept and open on the carrier\'s site. To turn alerts on, the owner adds the EasyPost key (EASYPOST_API_KEY) on Render.';
// Adds tracking numbers to a vendor invoice or receipt (or to a project). Several can be typed, one per line.
const addTracking = async (where, numbers, description = '') => (String(numbers || '').trim() ? api('POST', '/shipments', { ...where, numbers, description }) : null);
// Edits a tracking number: a different number starts tracking again from the start.
const editShipment = (s, after) => { const f = { number: h('input', { value: s.number }), desc: h('input', { value: s.description || '' }) };
  formModal('Edit Tracking Number', [field('Tracking Number', f.number), field('What Is Being Delivered', f.desc, 'wide')], async () => { await api('PUT', `/shipments/${s.id}`, { number: f.number.value, description: f.desc.value }); await after(); }, 'Save changes'); };
const trackClass = (n, done) => (!n ? 'track-none' : done >= n ? 'track-done' : '');
const trackTitle = (n, done) => (!n ? 'No tracking number yet' : done >= n ? `Delivered (${n} package${n === 1 ? '' : 's'})` : `${n - done} of ${n} package${n === 1 ? '' : 's'} on the way`);
const trackingField = () => h('textarea', { rows: 2, placeholder: 'Optional. One per line, or separated by commas: UPS 1Z…, FedEx, USPS, DHL…' });
// The tracking numbers on one vendor invoice or receipt: add more, check one now, remove one.
async function trackingModal(invoiceId, title, after = () => {}) {
  const err = h('div'), list = h('div'), nums = trackingField();
  const draw = async () => { const d = await api('GET', `/supplier-invoices/${invoiceId}/shipments`);
    list.replaceChildren(d.connected ? '' : h('p', { class: 'muted', style: 'font-size:13px' }, NOT_CONNECTED), d.shipments.length ? h('table', { class: 'nostack' }, h('tbody', {}, d.shipments.map((s) => h('tr', {}, h('td', {}, shipNumber(s)), h('td', {}, shipPill(s), s.detail ? h('div', { class: 'muted', style: 'font-size:12px' }, s.detail) : ''), h('td', { class: 'muted', style: 'font-size:13px' }, shipWhen(s)),
      h('td', {}, d.connected ? h('button', { class: 'small', type: 'button', onclick: guard(err, async () => { await api('POST', `/shipments/${s.id}/check`); await draw(); }) }, 'Check Now') : '', ' ', h('button', { class: 'small', type: 'button', onclick: () => editShipment(s, draw) }, 'Edit'), ' ', h('button', { class: 'small danger', type: 'button', onclick: guard(err, async () => { if (!confirm(`Remove tracking number ${s.number}?`)) return; await api('DELETE', `/shipments/${s.id}`); await draw(); }) }, 'Remove')))))) : h('p', { class: 'muted' }, 'No tracking numbers yet.')); };
  await draw();
  const bg = modal(`Tracking: ${title}`, h('div', {}, list, h('label', { style: 'margin-top:.8rem' }, 'Add Tracking Numbers'), nums, err,
    h('div', { class: 'row', style: 'justify-content:flex-end;gap:.5rem;margin-top:.6rem' }, h('button', { type: 'button', onclick: () => { bg.remove(); after(); } }, 'Close'), h('button', { class: 'primary', type: 'button', onclick: guard(err, async () => { await addTracking({ supplierInvoiceId: invoiceId }, nums.value); nums.value = ''; await draw(); }) }, 'Add'))));
}
// The project's packages, on Costs & Payables: every tracking number on its vendor invoices and any added to the project directly.
async function deliveriesCard(p, canAdd, reload) {
  const d = await api('GET', `/projects/${p.project.id}/shipments`), err = h('div');
  const addToProject = () => { const nums = trackingField(), desc = h('input', { placeholder: 'What it is, for example: Doors from Masonite' });
    formModal('Add A Tracking Number', [field('Tracking Numbers', nums, 'wide'), field('What Is Being Delivered', desc, 'wide'), h('p', { class: 'muted wide', style: 'margin:0;font-size:13px' }, 'For a purchase entered as a vendor invoice, use the Tracking button on the invoice instead, so the package is tied to it.')],
      async () => { await addTracking({ projectId: p.project.id }, nums.value, desc.value); reload(); }, 'Add'); };
  return h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, `Deliveries${d.shipments.length ? ` (${d.shipments.filter((s) => !s.deliveredAt).length} on the way)` : ''}`), canAdd ? h('button', { class: 'primary', onclick: addToProject }, '+ Tracking Number') : ''),
    h('p', { class: 'muted', style: 'margin:0 0 .4rem;font-size:13px' }, d.connected ? 'Checked every hour. When a package is delivered, ready for pickup, or has a problem, the project\'s managers and the office get an alert that opens this project.' : NOT_CONNECTED), err,
    d.shipments.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Purchase', 'Tracking #', 'Status', 'When', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, d.shipments.map((s) => h('tr', {}, h('td', { style: 'white-space:normal' }, s.vendor ? [s.vendor, s.reference ? ' #' + s.reference : '', s.description ? h('div', { class: 'muted', style: 'font-size:12px' }, s.description) : ''] : s.description || '—'),
        h('td', {}, shipNumber(s)), h('td', {}, shipPill(s), s.detail ? h('div', { class: 'muted', style: 'font-size:12px' }, s.detail) : ''), h('td', { class: 'muted', style: 'font-size:13px' }, shipWhen(s)),
        h('td', {}, canAdd && d.connected && !s.deliveredAt ? h('button', { class: 'small', onclick: guard(err, async () => { await api('POST', `/shipments/${s.id}/check`); reload(); }) }, 'Check Now') : '', ' ', canAdd ? h('button', { class: 'small', onclick: () => editShipment(s, reload) }, 'Edit') : '', ' ', canAdd ? h('button', { class: 'small danger', onclick: guard(err, async () => { if (confirm(`Remove tracking number ${s.number}?`)) { await api('DELETE', `/shipments/${s.id}`); reload(); } }) }, 'Remove') : '')))))) : h('p', { class: 'muted' }, 'No tracking numbers on this project yet. Add them when you enter a vendor invoice or receipt, or later with the Tracking button on the invoice.'));
}

// ------------------------------------------------------------------ progress billing
// Notes on the billing: newest first, with who wrote them and when. The writer (or an admin) can edit or remove a note.
async function billingNotesCard(pid) {
  const err = h('div'), list = h('div'), box = h('textarea', { rows: 3, placeholder: 'Add a note about billing on this job: pay app dates, what the GC said, retainage, anything to remember…' });
  const stamp = (d) => new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const lines = (t) => String(t).split('\n').flatMap((x, k) => (k ? [h('br'), x] : [x]));
  const draw = async () => {
    const notes = await api('GET', `/projects/${pid}/billing-notes`);
    list.replaceChildren(...(notes.length ? notes.map((n) => {
      const body = h('div', { style: 'margin-top:.2rem;white-space:normal' }, lines(n.body));
      const edit = () => { const ta = h('textarea', { rows: 3 }); ta.value = n.body;
        body.replaceChildren(ta, h('div', { class: 'row', style: 'gap:.4rem;margin-top:.3rem' }, h('button', { class: 'primary small', type: 'button', onclick: guard(err, async () => { await api('PUT', `/projects/${pid}/billing-notes/${n.id}`, { body: ta.value }); await draw(); }) }, 'Save'), h('button', { class: 'small', type: 'button', onclick: () => draw() }, 'Cancel'))); ta.focus(); };
      return h('div', { class: 'billing-note' }, h('div', { class: 'row spread', style: 'gap:.5rem' }, h('span', { class: 'muted', style: 'font-size:13px' }, h('strong', { style: 'color:var(--ink)' }, n.by), ` · ${stamp(n.at)}${n.editedAt ? ' · edited ' + stamp(n.editedAt) : ''}`),
        n.canChange ? h('span', { class: 'row', style: 'gap:.3rem' }, h('button', { class: 'linklike', type: 'button', onclick: edit }, 'Edit'), h('button', { class: 'linklike', type: 'button', onclick: guard(err, async () => { if (!confirm('Delete this note?')) return; await api('DELETE', `/projects/${pid}/billing-notes/${n.id}`); await draw(); }) }, 'Delete')) : ''), body);
    }) : [h('p', { class: 'muted', style: 'margin:.3rem 0 0' }, 'No notes yet.')]));
  };
  await draw();
  return h('div', { class: 'card' }, h('h2', {}, 'Billing Notes'), box, h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:.4rem' }, h('button', { class: 'primary', type: 'button', onclick: guard(err, async () => { if (!box.value.trim()) return; await api('POST', `/projects/${pid}/billing-notes`, { body: box.value }); box.value = ''; await draw(); }) }, 'Add Note')), err, list);
}
// The whole job on one screen, like the owner's spreadsheet: each trade's original contract, the approved change orders and the new total on the left,
// then one column per invoice with the amount billed to each trade, colored by whether it has been paid. Totals run along the bottom and to the right.
function billingMatrix(p, inv, canEdit, openInvoice) {
  const today = todayStr(), cents = (n) => Math.round(Number(n || 0) * 100), money2 = (c) => usd(c / 100);
  const baseNo = (c) => { const suffix = ` - ${c.trade}`; return c.number.endsWith(suffix) ? c.number.slice(0, -suffix.length) : c.number; };
  const cos = new Map(); for (const c of p.changeOrders.filter((x) => x.status === 'Approved')) { const k = baseNo(c); const g = cos.get(k) || { no: k, date: c.approvedDate, desc: c.description, byTrade: new Map() }; g.byTrade.set(c.projectTradeId, (g.byTrade.get(c.projectTradeId) || 0) + cents(c.amount)); cos.set(k, g); }
  const coCols = [...cos.values()].sort((a, b) => a.no.localeCompare(b.no, undefined, { numeric: true }));
  const status = (i) => { const net = cents(i.amount) - cents(i.retainageHeld), paid = i.payments.filter((x) => x.kind === 'Payment').reduce((n, x) => n + cents(x.amount), 0); return { net, paid, st: net <= 0 || paid >= net ? 'Paid' : paid > 0 ? 'Partial' : (i.dueBy || i.dueDate) && (i.dueBy || i.dueDate) < today ? 'Overdue' : 'Unpaid' }; };   // dueBy: the date the invoice is due by the project's terms when none was typed, the same as the list below and Compliance
  const groups = new Map(); for (const i of inv) { const k = `${i.number}|${i.date}`; const g = groups.get(k) || { no: i.number, date: i.date, rows: [] }; g.rows.push(i); groups.set(k, g); }
  const cols = [...groups.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.no.localeCompare(b.no, undefined, { numeric: true }));
  for (const g of cols) { const sts = g.rows.map(status); g.owed = sts.reduce((n, x) => n + Math.max(0, x.net - x.paid), 0); g.total = g.rows.reduce((n, r) => n + cents(r.amount) - cents(r.retainageHeld), 0); g.ret = g.rows.every((r) => r.retainageInvoice); g.st = sts.every((x) => x.st === 'Paid') ? 'Paid' : sts.some((x) => x.st === 'Overdue') ? 'Overdue' : sts.some((x) => x.st === 'Partial' || x.st === 'Paid') ? 'Partial' : 'Unpaid'; }
  const mon = (d) => new Date(String(d).slice(0, 10) + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
  const tradeRow = (t) => { const tr = [h('td', { class: 'bm-name' }, t.name), h('td', { class: 'n' }, usd(t.original))];
    for (const c of coCols) { const v = c.byTrade.get(t.id); tr.push(h('td', { class: 'n' }, v ? money2(v) : '')); }
    tr.push(h('td', { class: 'n bm-tot' }, usd(t.contract)), h('td', { class: 'bm-gap' }));
    for (const g of cols) { const r = g.rows.find((x) => x.projectTradeId === t.id); if (!r) { tr.push(h('td', { class: 'n' })); continue; } const s2 = status(r);
      tr.push(h('td', { class: `n bm-${s2.st.toLowerCase()}${canEdit ? ' bm-click' : ''}`, title: `${s2.st}: ${r.retainageInvoice ? 'retainage invoice' : 'invoice'} ${money2(s2.net)}${r.retainageInvoice ? '' : `, retainage held back and logged ${usd(r.retainageHeld)} (not taken off the invoice)`}, payments received ${money2(s2.paid)}${r.dueBy || r.dueDate ? ', due ' + (r.dueBy || r.dueDate) : ''}`, onclick: canEdit ? () => openInvoice(r) : null }, money2(s2.net))); }
    tr.push(h('td', { class: 'bm-gap' }), h('td', { class: 'n bm-tot' }, usd(t.invoiced)), h('td', { class: 'n lo2' }, usd(t.retainageOutstanding)), h('td', { class: 'n lo2' }, usd(t.received)), h('td', { class: 'n lo3' }, usd(t.unbilled)), h('td', { class: 'n bm-owed' }, usd(t.currentlyDue)));
    return h('tr', {}, tr); };
  const T = p.totals, coSum = (c) => [...c.byTrade.values()].reduce((n, v) => n + v, 0);
  const totalRow = h('tr', { class: 'total' }, h('td', { class: 'bm-name' }, 'Project'), h('td', { class: 'n' }, usd(p.trades.reduce((n, t) => n + t.original, 0))), ...coCols.map((c) => h('td', { class: 'n' }, money2(coSum(c)))), h('td', { class: 'n bm-tot' }, usd(T.contract)), h('td', { class: 'bm-gap' }),
    ...cols.map((g) => h('td', { class: 'n' }, money2(g.total))), h('td', { class: 'bm-gap' }), h('td', { class: 'n bm-tot' }, usd(T.invoiced)), h('td', { class: 'n lo2' }, usd(T.retainageOutstanding)), h('td', { class: 'n lo2' }, usd(T.received)), h('td', { class: 'n lo3' }, usd(T.unbilled)), h('td', { class: 'n bm-owed' }, usd(T.currentlyDue)));
  const statusRow = h('tr', { class: 'bm-status' }, h('td', { class: 'bm-name' }, 'Paid?'), h('td'), ...coCols.map(() => h('td')), h('td'), h('td', { class: 'bm-gap' }), ...cols.map((g) => h('td', { class: 'n' }, h('span', { class: `bm-pill bm-${g.st.toLowerCase()}` }, g.st === 'Paid' ? 'Paid' : g.st === 'Partial' ? `Owed ${money2(g.owed)}` : g.st === 'Overdue' ? `Overdue ${money2(g.owed)}` : `Unpaid ${money2(g.owed)}`))), h('td', { class: 'bm-gap' }), h('td'), h('td', { class: 'lo2' }), h('td', { class: 'lo2' }), h('td', { class: 'lo3' }), h('td', { class: 'n bm-owed' }, usd(T.currentlyDue)));
  const head = h('thead', {}, h('tr', {}, h('th', { class: 'bm-name' }, 'Trade'), h('th', { class: 'n' }, 'Original Contract'), ...coCols.map((c) => h('th', { class: 'n', title: `${c.desc || ''}${c.date ? ' · approved ' + c.date : ''}` }, c.no)), h('th', { class: 'n' }, 'Contract Total'), h('th', { class: 'bm-gap' }),
    ...cols.map((g) => h('th', { class: 'n' }, h('div', {}, g.date ? mon(g.date) : ''), h('div', { class: 'bm-inv' }, '#' + g.no), g.ret ? h('div', { class: 'bm-inv' }, 'Retainage') : '')), h('th', { class: 'bm-gap' }), h('th', { class: 'n' }, 'Invoiced To Date'), h('th', { class: 'n lo2' }, 'Retainage Held'), h('th', { class: 'n lo2' }, 'Received'), h('th', { class: 'n lo3' }, 'Left To Invoice'), h('th', { class: 'n' }, 'Owed To Us Now')));
  const legend = h('div', { class: 'row', style: 'gap:.9rem;flex-wrap:wrap;font-size:13px;margin:.2rem 0 .6rem' }, [['paid', 'Paid'], ['partial', 'Partly Paid'], ['unpaid', 'Unpaid, Not Due Yet'], ['overdue', 'Unpaid, Past Due']].map(([k, l]) => h('span', {}, h('span', { class: `bm-swatch bm-${k}` }), ' ' + l)));
  return h('div', { class: 'card' }, h('h2', {}, 'Billing Matrix'), h('p', { class: 'muted', style: 'margin:0 0 .3rem;font-size:13px' }, `Each trade's contract with approved change orders, then every invoice as it was sent and what it billed to each trade.${canEdit ? ' Click an amount to open that invoice.' : ''} "Owed To Us Now" is what was invoiced minus payments received. Retainage Held is what the GC is holding back: it is logged beside the invoices, never taken off them, and is billed on the retainage invoice at the end. Invoiced + Retainage Held + Left To Invoice = the contract.`), legend,
    p.trades.length ? h('div', { class: 'scroll bm-wrap' }, h('table', { class: 'bm' }, head, h('tbody', {}, p.trades.map(tradeRow)), h('tfoot', {}, totalRow, statusRow))) : h('p', { class: 'muted' }, 'No trades on this project yet.'));
}
async function billingTab(p, canEdit, reload) {
  const inv = await api('GET', `/projects/${p.project.id}/billing`); const err = h('div'); const base = `/projects/${p.project.id}`;
  const T = p.totals;
  const slices = [{ label: 'Received', value: T.received, color: '#15803d' }, { label: 'Owed to us now', value: T.currentlyDue, color: '#b45309' }, { label: 'Retainage held', value: T.retainageOutstanding, color: '#6366f1' }, { label: 'Unbilled', value: Math.max(0, T.unbilled), color: 'var(--line-strong)' }];
  const th = (t, n) => h('th', { class: n ? 'n' : '' }, t);
  const sov = h('div', { class: 'card' }, h('h2', {}, 'Billing By Trade'), h('div', { class: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, th('Trade'), th('Contract (orig + COs)', 1), th('Work billed (invoices + retainage)', 1), th('% billed', 1), th('Retainage held', 1), th('Received', 1), th('Owed To Us Now', 1), th('Balance to finish', 1))),
    h('tbody', {}, p.trades.map((t) => h('tr', {}, h('td', {}, t.name), h('td', { class: 'n' }, usd(t.contract)), h('td', { class: 'n' }, usd(t.billed)), h('td', { class: 'n' }, t.contract > 0 ? pct((t.billed / t.contract) * 100) : '—'), h('td', { class: 'n' }, usd(t.retainageOutstanding)), h('td', { class: 'n' }, usd(t.received)), h('td', { class: 'n' }, usd(t.currentlyDue)), h('td', { class: 'n' }, usd(t.unbilled))))),
    h('tfoot', {}, h('tr', { class: 'total' }, h('td', {}, 'Project'), h('td', { class: 'n' }, usd(T.contract)), h('td', { class: 'n' }, usd(T.billed)), h('td', { class: 'n' }, T.contract > 0 ? pct((T.billed / T.contract) * 100) : '—'), h('td', { class: 'n' }, usd(T.retainageOutstanding)), h('td', { class: 'n' }, usd(T.received)), h('td', { class: 'n' }, usd(T.currentlyDue)), h('td', { class: 'n' }, usd(T.unbilled)))))),
    h('div', { class: 'row', style: 'gap:2rem;margin-top:1.2rem;align-items:center' }, pie(slices), h('div', { style: 'min-width:260px' }, h('h2', {}, 'Where the contract stands'), legend(slices))));

  const qbErr = h('div'); let qbSug = []; if (canEdit) { try { qbSug = await api('GET', `${base}/qb-suggestions`); } catch { /* QuickBooks is not connected, or this person may not match invoices */ } }
  const qbCard = qbSug.length ? h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, `QuickBooks invoices that may belong here (${qbSug.length})`), h('a', { class: 'small', href: '#/quickbooks', style: 'text-decoration:none' }, 'Open the QuickBooks page')),
    h('p', { class: 'muted', style: 'margin-top:0' }, 'Waiting for someone to confirm. Nothing is billed until they are imported. Press Review And Import to confirm one right here.'), qbErr,
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Invoice', 'Date', 'QuickBooks customer', 'Total', 'Why it matches'].map((t, i) => h('th', { class: i === 3 ? 'n' : '' }, t)), h('th'))),
      h('tbody', {}, qbSug.map((x) => h('tr', {}, h('td', {}, x.number || ''), h('td', {}, x.date || ''), h('td', {}, x.customer || ''), h('td', { class: 'n' }, usd(x.total)), h('td', {}, x.why || '', x.message ? h('div', { class: 'muted', style: 'font-size:12px' }, x.message) : ''),
        // the same review window as the QuickBooks page, with this project already chosen; the page reloads when it is imported
        h('td', { style: 'white-space:nowrap' }, h('button', { class: 'small primary', onclick: guard(qbErr, async () => {
          const full = (await api('GET', '/quickbooks/invoices?status=New&search=' + encodeURIComponent(x.number || ''))).find((i) => i.id === x.id);
          if (!full) throw new Error('That invoice is no longer waiting. It may have been imported or ignored from the QuickBooks page.');
          await qboReview({ ...full, projectId: p.project.id });
        }) }, 'Review And Import')))))))) : '';
  const pctNow = Number(p.project.retainagePct) || 0, retOf = (v) => (pctNow > 0 && Number(v) > 0 ? Math.round(Number(v) * 100 * pctNow / (100 - pctNow)) / 100 : 0);
  const retHint = () => h('div', { class: 'muted wide', style: 'font-size:13px' }, pctNow > 0 ? `The invoice amount is what will be paid. Retainage is what the GC is holding back on top of it (${pctNow}% of the work, filled in for you). It is logged and never taken off the invoice.` : 'The invoice amount is what will be paid. This project is set to no retainage; type an amount only if the GC is holding some back on this invoice. It is logged and never taken off the invoice.');
  const newInvoice = () => {
    const f = { trade: tradeSelect(p), number: h('input'), date: h('input', { type: 'date', value: todayStr() }), due: h('input', { type: 'date' }), amount: num(), ret: num('', { placeholder: 'Blank = none' }) };
    let touched = false; f.ret.oninput = () => { touched = true; }; f.amount.oninput = () => { if (!touched) f.ret.value = retOf(f.amount.value) ? retOf(f.amount.value).toFixed(2) : ''; };
    formModal('New invoice', [field('Trade', f.trade), field('Invoice #', f.number), field('Invoice date', f.date), field('Due date', f.due), field('Invoice amount (what will be paid)', f.amount), field('Retainage held by GC (logged, not deducted)', f.ret), retHint()],
      async () => { await api('POST', `${base}/invoices`, { projectTradeId: f.trade.value, number: f.number.value, date: f.date.value, dueDate: f.due.value || null, payable: f.amount.value, retainageHeld: f.ret.value }); reload(); }, 'Add invoice');
  };
  // the invoice sent at the end for the retainage held back along the way: one invoice for the whole project
  const newRetainageInvoice = () => {
    const f = { number: h('input'), date: h('input', { type: 'date', value: todayStr() }), due: h('input', { type: 'date' }), amount: num(T.retainageOutstanding > 0 ? T.retainageOutstanding.toFixed(2) : '') };
    formModal('New retainage invoice', [h('p', { class: 'muted wide' }, `This is the invoice for retainage the GC held back earlier. It is not new work: it uses up the retainage logged on this project (${usd(T.retainageOutstanding)} held now) and is owed until it is paid. It is shared across the trades by the retainage each one has held.`),
      field('Invoice #', f.number), field('Invoice date', f.date), field('Due date', f.due), field('Invoice amount', f.amount)],
      async () => { await api('POST', `${base}/invoices`, { retainageInvoice: true, number: f.number.value, date: f.date.value, dueDate: f.due.value || null, payable: f.amount.value }); reload(); }, 'Add retainage invoice');
  };
  const editInvoice = (i) => {
    // an invoice a pay application made is locked: the application is its record, and only the due date is changed here
    if (i.payApplication) { const due = h('input', { type: 'date', value: i.dueDate || '' });
      return formModal(`Invoice ${i.number} · Pay Application ${i.payApplication}`, [h('p', { class: 'muted wide' }, `This invoice was made by Pay Application ${i.payApplication} and is locked. It is corrected with the next pay application; the owner can reopen the application while the invoice has no payment and is not matched to QuickBooks. Only the due date is changed here.`), field('Due Date', due)],
        async () => { await api('PUT', `${base}/invoices/${i.id}`, { dueDate: due.value || null }); reload(); }); }
    const f = { number: h('input', { value: i.number }), date: h('input', { type: 'date', value: i.date }), due: h('input', { type: 'date', value: i.dueDate || '' }), amount: num(i.payable), ret: num(i.retainageHeld || '') };
    formModal(`Edit ${i.number}`, [field('Invoice #', f.number), field('Invoice date', f.date), field('Due date', f.due), field(i.retainageInvoice ? 'Invoice amount' : 'Invoice amount (what will be paid)', f.amount),
      ...(i.retainageInvoice ? [h('p', { class: 'muted wide' }, `This is a retainage invoice (${i.trade} share). It bills retainage held back earlier and is not new work.`)] : [field('Retainage held by GC (logged, not deducted)', f.ret), retHint()])],
      async () => { await api('PUT', `${base}/invoices/${i.id}`, { number: f.number.value, date: f.date.value, dueDate: f.due.value || null, payable: f.amount.value, ...(i.retainageInvoice ? {} : { retainageHeld: f.ret.value }) }); reload(); });
  };
  // ---- retainage: the project's percent, what is held, and bringing older invoices in line
  let retCheck = null; if (canEdit) { try { retCheck = await api('GET', `${base}/retainage-check`); } catch { /* shown without the check */ } }
  const retErr = h('div');
  const reviewRetainage = () => {
    const c = retCheck, merr = h('div');
    const bg = modal('Update Retainage On These Invoices', h('div', {},
      h('p', {}, `This project is set to ${c.pct}% retainage. ${c.pct > 0 ? `Each invoice is what will be paid, and the GC holds back ${c.pct}% of the work on top of it.` : 'No retainage is logged.'} These invoices do not match that yet. Nothing changes until you press Apply.`),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Invoice'), h('th', {}, 'Trade'), h('th', {}, 'Date'), h('th', { class: 'n' }, 'Owed On It Now'), h('th', { class: 'n' }, 'Retainage Logged Now'), h('th', { class: 'n' }, 'Will Be Owed'), h('th', { class: 'n' }, 'Retainage Will Be'), h('th', {}, 'Why'))),
        h('tbody', {}, c.rows.map((r) => h('tr', {}, h('td', {}, r.number), h('td', {}, r.trade || ''), h('td', {}, r.date || ''), h('td', { class: 'n' }, usd(r.owedNow)), h('td', { class: 'n' }, usd(r.loggedNow)), h('td', { class: 'n' }, h('strong', {}, usd(r.owedAfter))), h('td', { class: 'n' }, h('strong', {}, usd(r.loggedAfter))), h('td', { style: 'white-space:normal;font-size:13px' }, r.note || (r.loggedAfter > r.loggedNow ? 'Retainage was not logged yet.' : 'Follows the project percent.'))))),
        h('tfoot', {}, h('tr', { class: 'total' }, h('td', { colspan: 3 }, 'Total'), h('td', { class: 'n' }, usd(c.totals.owedNow)), h('td', { class: 'n' }, usd(c.totals.loggedNow)), h('td', { class: 'n' }, usd(c.totals.owedAfter)), h('td', { class: 'n' }, usd(c.totals.loggedAfter)), h('td'))))),
      c.unclear.length ? h('div', { style: 'margin-top:.6rem' }, h('label', {}, 'Left as they are (check by hand)'), c.unclear.map((u) => h('div', { class: 'muted', style: 'font-size:13px' }, `${u.number}${u.trade ? ' · ' + u.trade : ''}: ${u.note}`))) : '',
      merr, h('div', { class: 'row', style: 'margin-top:1rem;justify-content:flex-end;gap:.5rem' }, h('button', { type: 'button', onclick: () => bg.remove() }, 'Cancel'),
        h('button', { type: 'button', class: 'primary', onclick: guard(merr, async () => { await api('POST', `${base}/retainage-apply`, {}); bg.remove(); reload(); }) }, `Apply To ${c.rows.length} Invoice${c.rows.length === 1 ? '' : 's'}`))), { mode: 'edit' });
  };
  const changePct = guard(retErr, async () => {
    const v = prompt('GC retainage % for this project (0 if the GC holds none). It applies to every trade.', String(pctNow)); if (v === null) return;
    await api('PUT', `/projects/${p.project.id}`, { retainagePct: v }); reload();
  });
  const retCard = h('div', { class: 'card', style: 'padding:.8rem 1rem' }, h('div', { class: 'row spread', style: 'flex-wrap:wrap;gap:.5rem' },
    h('div', {}, h('strong', {}, `GC retainage: ${pctNow}%`), h('span', { class: 'muted' }, pctNow > 0 ? `  Every invoice is what will be paid. The retainage is logged beside it and billed on the retainage invoice at the end.` : '  No retainage is logged on this project.'),
      h('div', { style: 'margin-top:.25rem' }, `Held by the GC now: `, h('strong', {}, usd(T.retainageOutstanding)), T.retainageInvoiced ? ` · already on a retainage invoice: ${usd(T.retainageInvoiced)}` : '')),
    canEdit ? h('div', { class: 'row', style: 'gap:.4rem' }, h('button', { class: 'small', onclick: changePct }, 'Change %'), h('button', { class: 'small', onclick: newRetainageInvoice }, '+ Retainage Invoice')) : ''), retErr,
    retCheck && retCheck.rows.length ? h('div', { class: 'row spread', style: 'margin-top:.6rem;padding:.5rem .7rem;border:1px solid var(--navy);border-radius:8px;flex-wrap:wrap;gap:.5rem' }, h('span', {}, h('strong', {}, `${retCheck.rows.length} invoice${retCheck.rows.length === 1 ? ' does' : 's do'} not match the ${retCheck.pct}% yet.`), ' See what would change before anything is changed.'), h('button', { class: 'small primary', onclick: reviewRetainage }, 'Review And Update')) : '');
  const addPayment = (i, kind) => {
    const f = { date: h('input', { type: 'date', value: todayStr() }), amount: num() };
    formModal(kind === 'Payment' ? `Payment received · ${i.number}` : `Retainage received · ${i.number}`, [field('Date', f.date), field('Amount received', f.amount)],
      async () => { await api('POST', `${base}/invoices/${i.id}/payments`, { date: f.date.value, amount: f.amount.value, kind }); reload(); }, 'Record');
  };
  const lw = await ourWaivers({ api, p, canEdit, reload });   // our lien waivers to the GC, by invoice
  const list = h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, 'Invoices to the GC'), canEdit && h('button', { class: 'primary', onclick: newInvoice }, '+ New invoice')), err,
    inv.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Invoice', 'Trade', 'Date', 'Due', 'Status'].map((t) => h('th', {}, t)), th('Invoice Amount', 1), th('Retainage Held (Logged)', 1), th('Collected', 1), th('Still Owed', 1), canEdit && th(''))),
      h('tbody', {}, inv.map((i) => [h('tr', {}, h('td', {}, i.number, i.retainageInvoice ? h('div', {}, h('span', { class: 'pill' }, 'Retainage Invoice')) : '', i.payApplication ? h('div', {}, h('span', { class: 'pill' }, `Pay Application ${i.payApplication}`)) : '', lw.tag(i.number)), h('td', {}, i.trade), h('td', {}, i.date), h('td', { title: i.dueFrom === 'Invoice' ? 'The due date on the invoice.' : i.dueFrom === 'Project' ? 'Invoice date plus this project\'s Payment Terms.' : 'Invoice date plus 30 days (this project has no Payment Terms set).' }, i.dueBy || '—'), h('td', {}, h('span', { class: 'pill' }, i.aging), i.chases?.length ? h('div', {}, h('button', { class: 'small', type: 'button', style: 'margin-top:.25rem', onclick: () => chaseLogWindow(i.number, i.chases) }, `Chased ${i.chases.length} Time${i.chases.length === 1 ? '' : 's'}`)) : ''), h('td', { class: 'n' }, usd(i.payable)), h('td', { class: 'n' }, i.retainageInvoice ? '—' : usd(i.retainageHeld)), h('td', { class: 'n' }, usd(i.collected)), h('td', { class: 'n' }, usd(i.owed)),
        canEdit && h('td', {}, h('button', { class: 'small', onclick: () => addPayment(i, 'Payment') }, '+ Payment'), ' ', !i.retainageInvoice && i.retainageOutstanding > 0 && h('button', { class: 'small', title: 'Only when the GC paid this retainage without a separate retainage invoice.', onclick: () => addPayment(i, 'Retainage Release') }, 'Retainage Received'), ' ', h('button', { class: 'small', onclick: () => editInvoice(i) }, i.payApplication ? 'Due Date' : 'Edit'), ' ', lw.can(i.number) && h('button', { class: 'small', title: 'Our waiver to the GC for this invoice: conditional before the payment, unconditional once it is recorded', onclick: () => lw.open(i.number) }, 'Lien Waiver'), ' ',
          !i.payApplication && h('button', { class: 'small danger', onclick: guard(err, async () => { if (confirm(`Delete invoice ${i.number} and its payments?`)) { await api('DELETE', `${base}/invoices/${i.id}`); reload(); } }) }, 'Delete'))),
        ...i.payments.map((pm) => h('tr', { class: 'muted' }, h('td', { colspan: 2, style: 'padding-left:1.5rem' }, pm.kind === 'Payment' ? '↳ Payment' : '↳ Retainage received'), h('td', {}, pm.date), h('td', { colspan: 5 }), h('td', { class: 'n' }, usd(pm.amount)),
          canEdit && h('td', {}, h('button', { class: 'small', onclick: () => { const f = { date: h('input', { type: 'date', value: String(pm.date).slice(0, 10) }), amount: num(pm.amount) };
            formModal(`Edit ${pm.kind === 'Payment' ? 'payment' : 'retainage received'} on invoice ${i.number}`, [field('Date received', f.date), field('Amount', f.amount)], async () => { await api('PUT', `${base}/invoices/${i.id}/payments/${pm.id}`, { date: f.date.value, amount: f.amount.value }); reload(); }, 'Save changes'); } }, 'Edit'), ' ',
            h('button', { class: 'small danger', onclick: guard(err, async () => { await api('DELETE', `${base}/invoices/${i.id}/payments/${pm.id}`); reload(); }) }, 'Remove'))))])))) : h('p', { class: 'muted' }, 'No invoices yet.'), lw.gone());
  return h('div', {}, qbCard, retCard, await payAppsCard({ api, p, canEdit, reload, waivers: lw }), billingMatrix(p, inv, canEdit, editInvoice), sov, list, await billingNotesCard(p.project.id));
}

// ------------------------------------------------------------------ costs & payables
async function costsTab(p, canEdit, reload) {
  const c = await api('GET', `/projects/${p.project.id}/costs`); const err = h('div'); const base = `/projects/${p.project.id}`;
  const th = (t, n, extra = '') => h('th', { class: ((n ? 'n ' : '') + extra).trim() }, t);
  const run = (fn) => guard(err, async () => { await fn(); reload(); });
  const sw = subWaivers({ api, uploadFile, p, canEdit, reload, err });   // the lien waiver on file for each payment to a subcontractor
  const toReceipts = state.user.areas?.includes('costs') ? h('p', { style: 'margin:.2rem 0 .8rem' }, h('a', { href: '#/projects/receipts' }, 'Receipts & Supplier Invoices'), h('span', { class: 'muted' }, '  (upload a receipt or invoice and split it across projects and trades)')) : '';

  const addVendor = async () => {
    const subs = (await api('GET', '/admin/subcontractors')).filter((s) => !s.archived);
    const f = { trade: tradeSelect(p, { project: true }), vendor: h('select', {}, h('option', { value: '' }, 'Choose subcontractor…'), subs.map((s) => h('option', { value: s.id }, s.name))), amount: num(), hold: num('', { placeholder: 'e.g. 500 or 1000' }), reason: h('input', { placeholder: 'Inspection, punch list…' }), mat: h('input', { type: 'checkbox' }), scope: h('input', { maxlength: 300, placeholder: 'What they are doing, for example: paint, stucco, or drywall finishing' }) };
    // Unverified, or insurance missing or expired: said as soon as they are chosen and asked once more on Add. It warns and does not stop the add
    // (the owner chose that); the same check as payment, so what is warned here is what stops the payment later.
    const CANNOT_PAY = 'You can still add them, but they cannot be paid until this is fixed in Admin, Lists, Subcontractors.';
    const warnOf = () => { const s = subs.find((x) => x.id === f.vendor.value); return s && s.verified === false ? `${s.name} is an unverified subcontractor: ${(s.blockers || []).join('; ')}.` : ''; };
    const warn = h('div', { class: 'wide', hidden: true }); f.vendor.onchange = () => { const w = warnOf(); warn.hidden = !w; warn.replaceChildren(w ? h('div', { class: 'notice warn', role: 'status' }, h('strong', {}, w), ' ', CANNOT_PAY) : ''); };
    formModal('Add subcontractor to this project', [field('Trade', f.trade), field('Subcontractor (from Admin)', f.vendor), warn, field('Scope Or Description', f.scope, 'wide'), field('Subcontract amount', f.amount), field('Final-payment hold', f.hold), field('Hold reason', f.reason), field('Materials included', f.mat)],
      async () => { const w = warnOf(); if (w && !confirm(`${w}\n\n${CANNOT_PAY}\n\nAdd them to this project anyway?`)) throw new Error(`Not added. ${w}`);
        const r = await api('POST', `${base}/commitments`, { projectTradeId: f.trade.value || null, subcontractorId: f.vendor.value, contractAmount: f.amount.value, scope: f.scope.value, holdAmount: f.hold.value, holdReason: f.reason.value, materialsIncluded: f.mat.checked });
        if (r?.warning && !w) alert(`Added. ${r.warning}\n\n${CANNOT_PAY}`);   // their papers lapsed after this form was opened: still said, once
        reload(); }, 'Add subcontractor');
  };
  const editVendor = (v) => {
    const f = { amount: num(v.contract), hold: num(v.holdAmount), reason: h('input', { value: v.holdReason || '' }), scope: h('input', { maxlength: 300, value: v.scope || '', placeholder: 'What they are doing, for example: paint, stucco, or drywall finishing' }) };
    formModal(`Edit ${v.vendor}`, [field('Scope Or Description', f.scope, 'wide'), field('Subcontract amount', f.amount), field('Final-payment hold', f.hold), field('Hold reason', f.reason)],
      async () => { await api('PUT', `${base}/commitments/${v.id}`, { contractAmount: f.amount.value, scope: f.scope.value, holdAmount: f.hold.value, holdReason: f.reason.value }); reload(); });
  };
  // Edits a bill, and the payments made on it (owner and Sub Admin: a payment is recorded again through the same rules as a new one).
  // Only the owner changes a payment's amount; a Sub Admin corrects its date, so the amount box is read only for them.
  const editBill = (v, b) => {
    const f = { number: h('input', { value: b.number }), date: h('input', { type: 'date', value: b.date ? String(b.date).slice(0, 10) : '' }), amount: num(b.amount) }, perr = h('div');
    const approver = ['Super Admin', 'Sub Admin'].includes(state.user.role), owner = state.user.role === 'Super Admin';
    const pays = (b.payments || []).map((pm) => { const d = h('input', { type: 'date', value: String(pm.date).slice(0, 10) }), a = num(pm.amount); if (!owner) { a.readOnly = true; a.title = 'Only the owner changes the amount of a recorded payment.'; }
      return h('div', { style: 'display:grid;grid-template-columns:minmax(150px,200px) minmax(110px,150px) auto auto;gap:.4rem;margin-bottom:.3rem;align-items:center;justify-content:start' }, d, a, approver ? h('button', { class: 'small', type: 'button', onclick: guard(perr, async () => { await api('PUT', `${base}/sub-payments/${pm.id}`, { date: d.value, amount: a.value }); notice(perr, 'Payment saved.', 'ok'); }) }, 'Save Payment') : '', approver ? h('button', { class: 'small danger', type: 'button', onclick: guard(perr, async () => { if (confirm(`Remove the ${usd(pm.amount)} payment?`)) { await api('DELETE', `${base}/sub-payments/${pm.id}`); reload(); } }) }, 'Remove') : ''); });
    formModal(`Edit bill from ${v.vendor}`, [field('Bill #', f.number), field('Bill date', f.date), field('Amount billed', f.amount),
      pays.length ? field(owner ? 'Payments on this bill (change one and press Save Payment)' : approver ? 'Payments On This Bill (Correct A Date And Press Save Payment; Only The Owner Changes An Amount)' : 'Payments on this bill', h('div', {}, pays, perr), 'wide') : ''],
      async () => { await api('PUT', `${base}/commitments/${v.id}/bills/${b.id}`, { number: f.number.value, date: f.date.value, amount: f.amount.value }); reload(); }, 'Save changes');
  };
  const addBill = (v) => {
    const f = { number: h('input'), date: h('input', { type: 'date', value: todayStr() }), amount: num('', { placeholder: `Up to ${usd(v.remaining)} remaining` }) };
    formModal(`Bill from ${v.vendor}`, [field('Bill #', f.number), field('Bill date', f.date), field('Amount billed', f.amount)], async () => { await api('POST', `${base}/commitments/${v.id}/bills`, { number: f.number.value, date: f.date.value, amount: f.amount.value }); reload(); }, 'Add bill');
  };
  const payVendor = (v, direct) => {
    const open = v.bills.filter((b) => b.amount - b.paid > 0.001);
    if (!open.length) { notice(err, 'This subcontractor has no unpaid bills.'); return; }
    const f = { bill: h('select', {}, open.map((b) => h('option', { value: b.id }, `${b.number} · ${usd(b.amount - b.paid)} unpaid`))), date: h('input', { type: 'date', value: todayStr() }), note: h('input', { maxlength: 500, placeholder: 'Anything the owner should know before approving' }), amount: num('', { placeholder: `Up to ${usd(v.availableToPay)} available` }) };
    formModal(direct ? `Pay ${v.vendor}` : `Request payment to ${v.vendor}`, [waiverWarning(v.waiverWarning, 'wide'), field('Bill', f.bill), direct ? field('Payment date', f.date) : '', field('Amount', f.amount), direct ? '' : field('Note For The Approver', f.note, 'wide')], async () => { if (direct) await orProceed((x) => api('POST', `${base}/sub-bills/${f.bill.value}/payments`, { date: f.date.value, amount: f.amount.value, ...x })); else await api('POST', `${base}/sub-bills/${f.bill.value}/payment-requests`, { amount: f.amount.value, note: f.note.value }); reload(); }, direct ? 'Record payment' : 'Send for approval');
  };
  // A payment with no invoice (cash, Zelle, a credit where no money moved...). The reason is required. The owner records it at once; anyone else sends it to the owner for approval.
  const NO_INV_METHODS = ['Cash', 'Zelle', 'Check', 'Card', 'Credit / Offset (no money paid)', 'Other'];
  const payNoInvoice = (v, direct) => {
    const f = { method: h('select', {}, NO_INV_METHODS.map((m) => h('option', { value: m }, m))), date: h('input', { type: 'date', value: todayStr() }), amount: num('', { placeholder: `Up to ${usd(Math.max(0, v.contract - v.invoiced))} not yet invoiced` }), why: h('textarea', { rows: 3, placeholder: 'Explain: for example, "Paid cash on site for demo labor, no invoice" or "Credit for materials we supplied; no payment made"' }) };
    formModal(direct ? `Pay ${v.vendor} Without An Invoice` : `Request A Payment To ${v.vendor} Without An Invoice`, [waiverWarning(v.waiverWarning, 'wide'), field('How Was It Paid?', f.method), field('Payment Date', f.date), field('Amount', f.amount), field('Explanation (Required)', f.why, 'wide'),
      h('p', { class: 'muted wide', style: 'font-size:13px' }, 'It is kept as a bill marked "No invoice" with your explanation, counts against the subcontract, and shows in what the subcontractor was paid (and on the 1099 totals).' + (direct ? '' : ' The owner has to approve it first.'))],
      async () => { await orProceed((x) => api('POST', `${base}/commitments/${v.id}/${direct ? 'pay-without-invoice' : 'request-without-invoice'}`, { method: f.method.value, date: f.date.value, amount: f.amount.value, explanation: f.why.value, ...x })); reload(); }, direct ? 'Record Payment' : 'Send For Approval');
  };
  // One block per subcontractor: the summary numbers (invoiced to us, paid, what is owed on invoices, what is not invoiced yet, and the total still owed),
  // then every bill they have sent with its payment status, and the actions.
  const subBlock = (v) => {
    const owedTotal = Math.max(0, Math.round((v.contract - v.paid) * 100) / 100);
    const bills = v.bills.length ? h('table', { class: 'minitable' }, h('thead', {}, h('tr', {}, th('Bill #'), th('Bill Date'), th('Amount', 1), th('Paid', 1), th('Unpaid', 1), canEdit && th(''))),
      h('tbody', {}, v.bills.map((b) => h('tr', {}, h('td', { style: 'white-space:normal' }, b.noInvoice ? [h('span', { class: 'pill' }, 'No invoice'), ' ', b.number] : b.number, b.memo ? h('div', { class: 'muted', style: 'font-size:12px' }, b.memo) : ''), h('td', {}, b.date || '—'), h('td', { class: 'n' }, usd(b.amount)), h('td', { class: 'n' }, usd(b.paid)), h('td', { class: 'n' }, b.amount - b.paid > 0.001 ? usd(b.amount - b.paid) : h('span', { class: 'pill Valid' }, 'Paid')),
        canEdit && h('td', {}, h('button', { class: 'small', onclick: () => editBill(v, b) }, 'Edit'), ' ', h('button', { class: 'small danger', onclick: guard(err, async () => { if (confirm(`Delete bill ${b.number} (${usd(b.amount)})?`)) { await api('DELETE', `${base}/commitments/${v.id}/bills/${b.id}`); reload(); } }) }, 'Delete')))))) : h('div', { class: 'muted', style: 'font-size:13px' }, 'No bills from this subcontractor yet.');
    const actions = canEdit ? h('div', { class: 'row', style: 'gap:.4rem;flex-wrap:wrap;margin:.4rem 0' }, h('button', { class: 'small primary', onclick: () => addBill(v) }, '+ Bill'), h('button', { class: 'small', onclick: () => payVendor(v, false) }, 'Request Payment'), state.user.role === 'Super Admin' && h('button', { class: 'small', onclick: () => payVendor(v, true) }, 'Pay Now'), h('button', { class: 'small', title: 'Cash, Zelle, a credit where no payment was made... explain why there is no invoice', onclick: () => payNoInvoice(v, state.user.role === 'Super Admin') }, 'Pay Without Invoice'),
      v.holdAmount > 0 && h('button', { class: 'small', onclick: run(() => api('PUT', `${base}/commitments/${v.id}`, { holdReleased: !v.holdReleased })) }, v.holdReleased ? 'Re-hold' : 'Release Hold'), h('button', { class: 'small', onclick: () => editVendor(v) }, 'Edit'), sw.formButton(v),
      h('button', { class: 'small danger', onclick: guard(err, async () => { if (confirm(`Remove ${v.vendor} and all its bills from this project?`)) { await api('DELETE', `${base}/commitments/${v.id}`); reload(); } }) }, 'Remove')) : '';
    return [h('tr', { class: 'sub-main' }, h('td', {}, v.trade || 'Project-level'), h('td', {}, h('strong', {}, v.vendor), v.compliance && v.compliance.canPay === false ? h('span', { class: 'pill Expired', style: 'margin-left:.5rem', title: (v.compliance.reasons || []).join('; ') }, 'Unverified: Cannot Pay') : v.compliance?.status === 'Expiring' ? h('span', { class: 'pill Expiring', style: 'margin-left:.5rem' }, 'Insurance expiring') : '',
        v.compliance?.canPay === false && v.compliance.reasons?.length ? h('div', { style: 'font-size:12px;color:var(--red);white-space:normal' }, 'Missing Or Expired: ' + v.compliance.reasons.join('; ')) : '',   // stays on the row until their papers are fixed
        v.scope ? h('div', { style: 'font-size:13px;white-space:normal' }, v.scope) : '',
        v.contact ? h('div', { class: 'muted', style: 'font-size:12px' }, 'Contact: ' + v.contact + (v.contactPhone ? ' · ' + v.contactPhone : '')) : '', v.holdReason ? h('div', { class: 'muted', style: 'font-size:12px' }, `Hold: ${v.holdReason}${v.holdReleased ? ' (released)' : ''}`) : ''),
      h('td', { class: 'n' }, usd(v.contract)), h('td', { class: 'n' }, usd(v.invoiced)), h('td', { class: 'n' }, usd(v.paid)), h('td', { class: 'n' }, usd(v.balance)), h('td', { class: 'n' }, usd(v.remaining)), h('td', { class: 'n bm-owed' }, usd(owedTotal)), h('td', { class: 'n lo' }, usd(v.held)), h('td', { class: 'n lo2' }, usd(v.availableToPay))),
      h('tr', { class: 'sub-bills' }, h('td'), h('td', { colspan: 9 }, actions, waiverWarning(v.waiverWarning), bills, sw.payments(v)))];
  };
  const vendors = h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, '1. Subcontractors'), canEdit && h('button', { class: 'primary', onclick: guard(err, addVendor) }, '+ Add subcontractor')),
    h('p', { class: 'muted', style: 'margin:0 0 .4rem;font-size:13px' }, '"Owed On Invoices" is billed to us and not paid yet. "Not Yet Invoiced" is the rest of their contract. "Total Still Owed" is both together: the contract minus what we have paid.'),
    c.vendors.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, th('Trade'), th('Subcontractor'), th('Subcontract', 1), th('Invoiced To Us', 1), th('Paid', 1), th('Owed On Invoices', 1), th('Not Yet Invoiced', 1), th('Total Still Owed', 1), th('Held', 1, 'lo'), th('Available To Pay', 1, 'lo2'))),
      h('tbody', {}, c.vendors.flatMap(subBlock)),
      h('tfoot', {}, h('tr', { class: 'total' }, h('td', {}, 'All Subcontractors'), h('td'), h('td', { class: 'n' }, usd(c.vendors.reduce((n, v) => n + v.contract, 0))), h('td', { class: 'n' }, usd(c.vendors.reduce((n, v) => n + v.invoiced, 0))), h('td', { class: 'n' }, usd(c.vendors.reduce((n, v) => n + v.paid, 0))), h('td', { class: 'n' }, usd(c.vendors.reduce((n, v) => n + v.balance, 0))), h('td', { class: 'n' }, usd(c.vendors.reduce((n, v) => n + v.remaining, 0))), h('td', { class: 'n bm-owed' }, usd(c.vendors.reduce((n, v) => n + Math.max(0, v.contract - v.paid), 0))), h('td', { class: 'lo' }), h('td', { class: 'lo2' }))))) : h('p', { class: 'muted' }, 'No subcontractors on this project yet. They are created in Admin (with a W-9 and COI or exemption), then added here.'));

  const addSupplier = async () => {
    const sups = (await api('GET', '/admin/suppliers')).filter((s) => !s.archived);
    const lines = h('div'); const addLine = () => { const sel = tradeSelect(p, { project: true }), amt = num('', { placeholder: 'Amount' }); const row = h('div', { class: 'trade-row' }, sel, amt, h('button', { class: 'small', type: 'button', onclick: () => row.remove() }, 'Remove')); row._get = () => ({ projectId: p.project.id, projectTradeId: sel.value || null, amount: amt.value }); lines.append(row); }; addLine();
    const paid = h('input', { type: 'checkbox' }), paidDate = h('input', { type: 'date', value: todayStr() }); paidDate.parentElement; const paidBox = h('div', { style: 'display:none' }, field('Date Paid', paidDate)); paid.onchange = () => { paidBox.style.display = paid.checked ? '' : 'none'; };
    const f = { sup: h('select', {}, h('option', { value: '' }, 'Choose vendor…'), sups.filter((s) => !s.one_time).map((s) => h('option', { value: s.id }, s.name))), newSup: h('input', { placeholder: 'Or type a new vendor' }), ref: h('input'), date: h('input', { type: 'date', value: todayStr() }), total: num(), desc: h('input', { placeholder: 'What was bought (for example: drywall screws and 2 boxes of mud)' }) };
    const keepVendor = vendorKeepChoice(f.sup, f.newSup), track = trackingField();
    formModal('Vendor invoice', [field('Vendor (from Admin)', f.sup), field('…or a new vendor', f.newSup), keepVendor.el, field('Invoice #', f.ref), field('Invoice date', f.date), field('Invoice total', f.total), field('Description Of The Purchase', f.desc, 'wide'), field('Tracking Numbers', track, 'wide'), h('label', { class: 'wide', style: 'text-transform:none;letter-spacing:0;font-weight:400;display:flex;gap:.5rem;align-items:center' }, paid, 'Already paid (a website purchase or card charge)'), h('div', { class: 'wide' }, paidBox), field('Allocate to trades (must add up to the total)', h('div', {}, lines, h('button', { class: 'small', type: 'button', onclick: addLine }, '+ Split to another trade')), 'wide')],
      async () => { const made = await api('POST', '/supplier-invoices', { supplierId: f.sup.value || undefined, supplierName: f.newSup.value, saveVendor: keepVendor.save(), reference: f.ref.value, description: f.desc.value, paid: paid.checked, paidDate: paidDate.value, date: f.date.value, total: f.total.value, allocations: [...lines.children].map((r) => r._get()) }); await addTracking({ supplierInvoiceId: made.id }, track.value, f.desc.value); reload(); }, 'Add invoice');
  };
  const paySupplier = (s) => {
    const f = { date: h('input', { type: 'date', value: todayStr() }), amount: num('', { placeholder: `Invoice total ${usd(s.invoiceTotal)}` }) };
    formModal(`Pay ${s.supplier} · ${s.reference}`, [field('Payment date', f.date), field('Amount paid (whole invoice)', f.amount)], async () => { await api('POST', `/supplier-invoices/${s.invoiceId}/payments`, { date: f.date.value, amount: f.amount.value }); reload(); }, 'Record payment');
  };
  // 2. Vendors: one fold for the whole section (closed, it shows only the totals), then each vendor with its tally, each vendor's trades
  // with theirs, and the invoice lines under each trade. Vendors stay closed until opened; what is open is remembered in this browser.
  const supSum = (rows) => ({ amount: rows.reduce((n, s) => n + s.amount, 0), paid: rows.reduce((n, s) => n + s.paid, 0), balance: rows.reduce((n, s) => n + s.balance, 0), n: new Set(rows.map((s) => s.invoiceId)).size });
  const supAll = supSum(c.suppliers), vOpen = costsOpen();
  const figs = (t, tag = 'td', extra = '') => [h(tag, { class: 'n' + extra }, usd(t.amount)), h(tag, { class: 'n' + extra }, usd(t.paid)), h(tag, { class: 'n' + extra + (t.balance > 0.004 ? ' bm-owed' : '') }, usd(t.balance))];
  const invoiceRow = (s) => h('tr', {}, h('td', { style: 'padding-left:2.4rem;white-space:normal' }, s.reference, s.description ? h('div', { class: 'muted', style: 'font-size:12px' }, s.description) : ''), h('td', {}, s.date ? day(s.date) : '—'), ...figs(s),
    canEdit ? h('td', {}, h('button', { class: 'small', onclick: () => paySupplier(s) }, 'Pay'), ' ', h('button', { class: 'small', onclick: guard(err, () => editVendorInvoice(s.invoiceId, reload)) }, 'Edit'), ' ', h('button', { class: 'small ' + trackClass(s.shipments?.n, s.shipments?.delivered), title: trackTitle(s.shipments?.n, s.shipments?.delivered), onclick: guard(err, () => trackingModal(s.invoiceId, `${s.supplier} ${s.reference}`, reload)) }, s.shipments?.n ? `Tracking (${s.shipments.n})` : 'Tracking'), ' ', h('button', { class: 'small danger', onclick: guard(err, async () => { if (confirm(`Delete invoice ${s.reference} (all of its allocations, on every project)?`)) { await api('DELETE', `/supplier-invoices/${s.invoiceId}`); reload(); } }) }, 'Delete')) : null);
  const groupBy = (xs, f) => { const m = new Map(); for (const x of xs) { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };   // Map.groupBy is too new for older phones
  const groups = [...groupBy(c.suppliers, (s) => s.supplier)].map(([name, rows]) => ({ name, rows, t: supSum(rows), trades: [...groupBy(rows, (s) => s.trade || 'Project-level')].map(([trade, tr]) => ({ trade, rows: tr, t: supSum(tr) })).sort((x, y) => y.t.amount - x.t.amount) }))
    .sort((x, y) => y.t.balance - x.t.balance || y.t.amount - x.t.amount || x.name.localeCompare(y.name));
  const supBody = h('tbody');
  for (const g of groups) {
    const key = `${p.project.id}:${g.name}`, kids = [];
    const head = h('tr', { class: 'grp-vendor', style: 'cursor:pointer', title: 'Show or hide this vendor’s trades and invoices' }, h('td', {}, h('span', { class: 'caret' }, '▸'), ' ', h('strong', {}, g.name), h('span', { class: 'muted', style: 'font-size:12px;margin-left:.4rem' }, `${g.t.n} invoice${g.t.n === 1 ? '' : 's'}`)), h('td'), ...figs(g.t, 'td', ' strong'), canEdit ? h('td') : null);
    for (const tr of g.trades) { kids.push(h('tr', { class: 'grp-trade' }, h('td', { style: 'padding-left:1.3rem' }, tr.trade), h('td'), ...figs(tr.t), canEdit ? h('td') : null)); for (const s of tr.rows) kids.push(invoiceRow(s)); }
    const show = (on) => { kids.forEach((k) => { k.hidden = !on; }); head.classList.toggle('open', on); };
    head.onclick = () => { const on = !vOpen.has(key); if (on) vOpen.add(key); else vOpen.delete(key); saveCostsOpen(vOpen); show(on); };
    supBody.append(head, ...kids); show(vOpen.has(key));
  }
  const supSecKey = `${p.project.id}:section`;
  const suppliers = h('details', { class: 'card fold-card', open: vOpen.has(supSecKey), ontoggle: (e) => { if (e.target.open) vOpen.add(supSecKey); else vOpen.delete(supSecKey); saveCostsOpen(vOpen); } },
    h('summary', {}, h('span', { class: 'fold-title' }, '2. Vendors (Materials, Lodging, Equipment, Purchases)'),
      h('span', { class: 'fold-figs' }, h('span', {}, h('span', { class: 'muted' }, 'Allocated'), usd(supAll.amount)), h('span', {}, h('span', { class: 'muted' }, 'Paid'), usd(supAll.paid)), h('span', {}, h('span', { class: 'muted' }, 'Balance'), h('strong', { class: supAll.balance > 0.004 ? 'neg' : '' }, usd(supAll.balance)))),
      canEdit ? h('button', { class: 'primary small', onclick: (e) => { e.preventDefault(); guard(err, addSupplier)(); } }, '+ Vendor Invoice') : ''),
    c.suppliers.length ? [h('p', { class: 'muted', style: 'margin:.2rem 0 .4rem;font-size:13px' }, 'By vendor, then by trade, with the total for each. Click a vendor to see its trades and invoices. An invoice split across trades shows under each trade with the amount put on it.'),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, th('Vendor / Trade / Invoice'), th('Date'), th('Allocated', 1), th('Paid', 1), th('Balance', 1), canEdit ? th('') : null)), supBody,
        h('tfoot', {}, h('tr', { class: 'total' }, h('td', {}, `All Vendors (${groups.length})`), h('td'), ...figs(supAll), canEdit ? h('td') : null))))] : h('p', { class: 'muted' }, 'No vendor invoices yet.'));

  const labor = h('div', { class: 'card' }, h('h2', {}, '3. Labor (1099 crew, from the time clock)'), h('p', { class: 'muted' }, 'Hours and pay come from the time clock.'),
    c.labor.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, th('Trade'), th('Employee'), th('Hours', 1), th('Pay', 1))), h('tbody', {}, c.labor.map((l) => h('tr', {}, h('td', {}, l.trade || 'Project-level'), h('td', {}, l.employee), h('td', { class: 'n' }, l.hours.toFixed(2)), h('td', { class: 'n' }, l.pay == null ? '—' : usd(l.pay))))))) : h('p', { class: 'muted' }, 'No labor posted yet.'));

  // The whole cost picture by trade, at the top: what subcontractors are owed (their contract minus what we paid, invoiced or not), what vendors are owed
  // (invoices not paid), labor, and the totals.
  const T = p.totals, rd = (n) => Math.round(n * 100) / 100;
  const cols = ['subContract', 'subInvoiced', 'subPaid', 'supplierCost', 'supplierPaid', 'laborCost'];
  const rowsOf = p.trades.map((t) => ({ name: t.name, ...Object.fromEntries(cols.map((k) => [k, t[k] || 0])) }));
  const rest = Object.fromEntries(cols.map((k) => [k, rd((T[k] || 0) - rowsOf.reduce((n, r) => n + r[k], 0))]));   // costs not tied to a trade
  const wj = rd(p.wholeJobLabor || 0); if (wj > 0.004) { rest.laborCost = rd(rest.laborCost - wj); rowsOf.push({ name: 'Whole Job (Supervisors)', ...Object.fromEntries(cols.map((k) => [k, k === 'laborCost' ? wj : 0])) }); }
  if (cols.some((k) => Math.abs(rest[k]) > 0.004)) rowsOf.push({ name: 'Project-level (no trade)', ...rest });
  const sumRow = (r) => ({ ...r, subOwed: Math.max(0, rd(r.subContract - r.subPaid)), vendOwed: rd(r.supplierCost - r.supplierPaid), committed: rd(r.subContract + r.supplierCost + r.laborCost), owed: rd(Math.max(0, r.subContract - r.subPaid) + (r.supplierCost - r.supplierPaid)) });
  const sumRows = rowsOf.map(sumRow), tot = sumRow(Object.fromEntries([['name', 'Whole Project'], ...cols.map((k) => [k, rd(rowsOf.reduce((n, r) => n + r[k], 0))])]));
  const sc = (r, tag = 'td') => [h(tag, {}, r.name), h(tag, { class: 'n' }, usd(r.subContract)), h(tag, { class: 'n lo' }, usd(r.subInvoiced)), h(tag, { class: 'n lo' }, usd(r.subPaid)), h(tag, { class: 'n bm-owed' }, usd(r.subOwed)), h(tag, { class: 'n' }, usd(r.supplierCost)), h(tag, { class: 'n lo' }, usd(r.supplierPaid)), h(tag, { class: 'n bm-owed' }, usd(r.vendOwed)), h(tag, { class: 'n' }, usd(r.laborCost)), h(tag, { class: 'n bm-tot' }, usd(r.committed)), h(tag, { class: 'n bm-owed' }, usd(r.owed))];
  const tally = h('div', { class: 'card' }, h('h2', {}, 'Cost Summary By Trade'),
    h('p', { class: 'muted', style: 'margin:0 0 .4rem;font-size:13px' }, '"Still Owed" for subcontractors is their whole contract minus what we have paid, whether or not they have invoiced us yet. For vendors it is invoices not paid yet. "Total Cost" counts the full subcontracts, vendor invoices and labor.'),
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, th('Trade'), th('Sub Contracts', 1), th('Sub Invoiced', 1, 'lo'), th('Sub Paid', 1, 'lo'), th('Sub Still Owed', 1), th('Vendor Invoiced', 1), th('Vendor Paid', 1, 'lo'), th('Vendor Still Owed', 1), th('Labor Cost', 1), th('Total Cost', 1), th('Total Still Owed', 1))),
      h('tbody', {}, sumRows.map((r) => h('tr', {}, sc(r)))), h('tfoot', {}, h('tr', { class: 'total' }, sc(tot))))));
  return h('div', {}, err, tally, toReceipts, vendors, suppliers, await deliveriesCard(p, canEdit || state.user.role === 'Project Manager', reload), labor);
}


// Which folds are open on a project's Costs & Payables tab (the Vendors section and each vendor), remembered in this browser.
const COSTS_OPEN_KEY = 'byother.costs.open';
const costsOpen = () => { try { return new Set(JSON.parse(localStorage.getItem(COSTS_OPEN_KEY) || '[]')); } catch { return new Set(); } };
const saveCostsOpen = (set) => { try { localStorage.setItem(COSTS_OPEN_KEY, JSON.stringify([...set].slice(-300))); } catch { /* private window: not remembered */ } };

// ------------------------------------------------------------------ labor (from the time clock) and clock settings
const localInput = (iso) => { if (!iso) return ''; const d = new Date(iso), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
async function laborTab(p, canEdit, reload) {
  const base = `/projects/${p.project.id}`; const err = h('div'); const th = (t, n) => h('th', { class: n ? 'n' : '' }, t);
  const c = await api('GET', `${base}/costs`);
  const pay = new Map(c.laborByTrade.map((l) => [l.trade || '', l.pay]));
  let body;
  if (canEdit) {
    const entries = await api('GET', `/time/entries?projectId=${p.project.id}`);
    const edit = (e) => {
      const tradeOpts = (v) => { const s = h('select', {}, h('option', { value: '' }, 'Project-level'), p.trades.map((t) => h('option', { value: t.id }, t.name))); s.value = v || ''; return s; };
      const lines = h('div'); const add = (l) => { const sel = tradeOpts(l?.projectTradeId), amt = num(l?.hours ?? '', { placeholder: 'Hours' }); const row = h('div', { class: 'trade-row' }, sel, amt, h('button', { class: 'small', type: 'button', onclick: () => row.remove() }, 'Remove')); row._get = () => ({ projectTradeId: sel.value || null, hours: amt.value }); lines.append(row); };
      (e.lines.length ? e.lines : [{}]).forEach(add);
      const f = { cin: h('input', { type: 'datetime-local', value: localInput(e.clockIn) }), cout: h('input', { type: 'datetime-local', value: localInput(e.clockOut) }), hours: num(e.totalHours), date: h('input', { type: 'date', value: e.date }), lunch: num(e.lunchHours), notes: h('input', { value: e.notes || '' }) };
      const manual = e.method === 'Manual';
      formModal(`Edit time · ${e.employee} · ${e.date}`, [manual ? field('Date', f.date) : field('Clock in', f.cin), manual ? field('Hours', f.hours) : field('Clock out', f.cout), field('Lunch hours', f.lunch), field('Notes', f.notes),
        field('Hours by trade (must add up to the day)', h('div', {}, lines, h('button', { class: 'small', type: 'button', onclick: () => add() }, '+ Another trade')), 'wide')],
      async () => { const b = { lunchHours: f.lunch.value, notes: f.notes.value, lines: [...lines.children].map((r) => r._get()) }; if (manual) { b.totalHours = f.hours.value; b.date = f.date.value; } else { b.clockIn = new Date(f.cin.value).toISOString(); if (f.cout.value) b.clockOut = new Date(f.cout.value).toISOString(); } await api('PUT', `/time/entries/${e.id}`, b); reload(); });
    };
    body = entries.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, th('Date'), th('Employee'), th('Trades'), th('Source'), th('Hours', 1), th(''))),
      h('tbody', {}, entries.map((e) => h('tr', {}, h('td', {}, e.date), h('td', {}, e.employee), h('td', {}, e.lines.map((l) => `${l.trade || (e.wholeJob ? 'Whole Job' : 'Project-level')} ${l.hours.toFixed(2)}h`).join(', ') || (e.status === 'open' ? 'Clocked in' : '—')),
        h('td', {}, e.method, e.lateIn ? h('span', { class: 'pill Pending', style: 'margin-left:.4rem' }, 'Late') : '', e.injured ? h('span', { class: 'pill Rejected', style: 'margin-left:.4rem' }, 'Injury') : '', e.modified ? h('span', { class: 'pill', style: 'margin-left:.4rem' }, 'Edited') : ''), h('td', { class: 'n' }, e.status === 'open' ? 'open' : e.totalHours.toFixed(2)),
        h('td', {}, e.status === 'complete' ? [h('button', { class: 'small', onclick: () => edit(e) }, 'Edit'), ' '] : '', h('button', { class: 'small danger', onclick: guard(err, async () => { if (confirm('Delete this time entry? Labor cost updates automatically.')) { await api('DELETE', `/time/entries/${e.id}`); reload(); } }) }, 'Delete'))))))) : h('p', { class: 'muted' }, 'No time has been clocked on this project yet.');
  } else body = c.labor.length ? h('table', {}, h('thead', {}, h('tr', {}, th('Trade'), th('Employee'), th('Hours', 1), th('Pay', 1))), h('tbody', {}, c.labor.map((l) => h('tr', {}, h('td', {}, l.trade || 'Project-level'), h('td', {}, l.employee), h('td', { class: 'n' }, l.hours.toFixed(2)), h('td', { class: 'n' }, l.pay == null ? '—' : usd(l.pay)))))) : h('p', { class: 'muted' }, 'No labor yet.');
  const sum = h('div', { class: 'grid kpis', style: 'margin-bottom:1rem' }, h('div', { class: 'kpi' }, h('div', { class: 'l' }, 'Labor cost'), h('div', { class: 'v' }, usd(p.totals.laborCost))), h('div', { class: 'kpi' }, h('div', { class: 'l' }, 'Hours'), h('div', { class: 'v' }, p.totals.hours.toFixed(1))));
  const labCard = h('div', { class: 'card' }, h('h2', {}, 'Labor from the time clock'), h('p', { class: 'muted' }, 'Crew clock in on the Time Clock page and pick this project and a trade. Hours and pay post here automatically, with overtime figured across the whole week. Fix a punch here and cost updates everywhere.'), err, sum, body,
    c.labor.length ? h('p', { class: 'muted', style: 'margin-top:.8rem' }, 'Labor cost by trade: ' + [...pay].map(([k, v]) => `${k || 'Project-level'} ${usd(v)}`).join(' · ')) : '');
  let loc = '';
  if (canEdit) {
    const f = { lat: h('input', { type: 'number', step: 'any', value: p.project.lat ?? '' }), lng: h('input', { type: 'number', step: 'any', value: p.project.lng ?? '' }), miles: h('input', { type: 'number', step: '0.05', value: p.project.geofenceMiles }), req: h('input', { type: 'checkbox' }) };
    f.req.checked = p.project.geofenceRequired; const e2 = h('div');
    loc = h('div', { class: 'card' }, h('h2', {}, 'Jobsite location for the time clock'), h('p', { class: 'muted' }, 'Optional. When required, crew can only clock in within the radius of these coordinates.'),
      h('div', { class: 'form' }, field('Latitude', f.lat), field('Longitude', f.lng), field('Radius (miles)', f.miles), field('', h('label', { style: 'text-transform:none;letter-spacing:0;font-size:15px;font-weight:400' }, f.req, ' Require location to clock in'))), e2,
      h('div', { class: 'row', style: 'margin-top:.8rem' }, h('button', { onclick: guard(e2, async () => { const g = await api('POST', base + '/locate', { enable: true }); f.lat.value = g.lat; f.lng.value = g.lng; f.req.checked = true; notice(e2, 'Set from the project address, and clock-ins are now limited to the radius.', 'ok'); }) }, 'Set From Project Address'), h('button', { onclick: () => navigator.geolocation?.getCurrentPosition((g) => { f.lat.value = g.coords.latitude.toFixed(6); f.lng.value = g.coords.longitude.toFixed(6); }, () => notice(e2, 'Could not read your location.')) }, 'Use my current location'),
        h('button', { class: 'primary', onclick: guard(e2, async () => { await api('PUT', base, { lat: f.lat.value, lng: f.lng.value, geofenceMiles: f.miles.value, geofenceRequired: f.req.checked }); notice(e2, 'Saved.', 'ok'); }) }, 'Save location')));
  }
  return h('div', {}, await laborBudgetCard({ api, p, canEdit, reload }), await quantitiesCard({ api, p, canEdit, owner: isSuper(), reload }), labCard, loc);
}

async function bidFeedCard() {
  const f = await api('GET', '/bids/status'); const regions = await api('GET', '/regions'); const err = h('div'); const can = ['Super Admin', 'Sub Admin'].includes(state.user.role);
  const label = h('input', { value: f.label || '', placeholder: 'Optional, e.g. Building Connected', disabled: !can ? true : null });
  const region = (r) => { const c = h('input', { value: r?.city ?? '', disabled: r ? true : null }), t = h('select', {}, [1, 2, 3, 4].map((n) => h('option', { value: n }, `Tier ${n}`))); if (r) t.value = r.tier; formModal(r ? `Edit ${r.city}` : 'Add a city', [field('City', c), field('Region tier', t)], async () => { await api('PUT', '/regions', { city: c.value, tier: t.value }); render(); }); };
  return h('div', { class: 'card' }, h('h2', {}, 'Bid invitations from Gmail'), err,
    f.connected ? h('div', {}, h('p', { class: 'ok' }, `Connected to ${f.email}. It reads BuildingConnected invitations and sends the daily alert email (one per person each business morning). It never deletes or changes mail.`), f.canSend ? '' : h('p', { class: 'err' }, 'This connection was made before the platform sent emails, so it cannot send the daily alert email yet. Press Disconnect, then Connect Gmail again and allow sending.')) : h('p', { class: f.googleSetUp ? 'muted' : 'err' }, f.googleSetUp ? 'Not connected yet. Press Connect and sign in with the Gmail account that receives the BuildingConnected invitations.' : 'Google is not set up on the server yet (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET). See the setup steps.'),
    h('div', { class: 'row' }, isSuper() ? (f.connected ? h('button', { onclick: guard(err, async () => { if (confirm('Disconnect Gmail? Leads already in the list stay.')) { await api('DELETE', '/gmail'); render(); } }) }, 'Disconnect') : h('button', { class: 'primary', disabled: !f.googleSetUp ? true : null, onclick: guard(err, async () => { location.href = (await api('GET', '/gmail/connect')).url; }) }, 'Connect Gmail')) : '', f.connected ? h('button', { onclick: guard(err, async () => { await api('POST', '/bids/refresh', {}); location.hash = '#/estimating/bids'; }) }, 'Refresh now') : '', f.connected && isSuper() ? h('button', { title: 'Reads every BuildingConnected email of the last 30 days that has not been read yet, for example after the feed was disconnected', onclick: guard(err, async () => { await api('POST', '/bids/refresh', { days: 30 }); location.hash = '#/estimating/bids'; }) }, 'Look Back 30 Days') : ''),
    f.connected ? (() => { const snd = h('input', { value: (f.senders || []).join(', '), placeholder: 'powerhousenow.com', disabled: !can ? true : null, style: 'min-width:18rem' }); return h('div', { class: 'row', style: 'margin-top:.8rem;flex-wrap:wrap;gap:.5rem' }, h('label', { style: 'margin:0' }, 'GCs that email invitations directly'), snd, can && h('button', { class: 'small', onclick: guard(err, async () => { await api('PUT', '/bids/settings', { senders: snd.value }); notice(err, 'Saved. The next refresh reads their emails too.', 'ok'); }) }, 'Save'), h('span', { class: 'muted', style: 'font-size:13px' }, 'Domains or addresses, separated by commas. Their invitations are read even when they do not come through BuildingConnected; onboarding, purchase orders and insurance emails are left out.')); })() : '',
    f.connected ? (() => { const box = h('input', { value: (f.inboxes || []).join(', '), placeholder: 'estimates@byother.net', disabled: !can ? true : null, style: 'min-width:18rem' }); return h('div', { class: 'row', style: 'margin-top:.8rem;flex-wrap:wrap;gap:.5rem' }, h('label', { style: 'margin:0' }, 'Estimating inbox (every email is read)'), box, can && h('button', { class: 'small', onclick: guard(err, async () => { await api('PUT', '/bids/settings', { inboxes: box.value }); notice(err, 'Saved. The next refresh reads every email sent to it.', 'ok'); }) }, 'Save'), h('span', { class: 'muted', style: 'font-size:13px' }, `Every email sent to these addresses (to or cc) is checked by the AI; real requests to bid or price a job become opportunities, everything else is left alone. The mail has to reach ${f.email || 'the connected mailbox'} (an alias, group or forward).`)); })() : '',
    f.connected ? h('div', { class: 'row', style: 'margin-top:.8rem' }, h('label', { style: 'margin:0' }, 'Gmail label to read'), label, can && h('button', { class: 'small', onclick: guard(err, async () => { await api('PUT', '/bids/settings', { label: label.value }); notice(err, 'Saved. The next refresh uses it.', 'ok'); }) }, 'Save'), h('span', { class: 'muted', style: 'font-size:13px' }, 'Blank reads everything from buildingconnected.com.')) : '',
    f.runs.length ? h('div', { class: 'scroll', style: 'margin-top:.8rem' }, h('table', {}, h('thead', {}, h('tr', {}, ['When', 'How', 'Result', 'Emails read', 'New', 'Updated', 'Skipped (not FL)', 'Auto-declined'].map((t) => h('th', {}, t)))), h('tbody', {}, f.runs.map((r) => h('tr', {}, h('td', {}, new Date(r.started_at).toLocaleString()), h('td', {}, r.trigger), h('td', {}, h('span', { class: 'pill ' + (r.status === 'Done' ? 'Approved' : r.status === 'Error' ? 'Rejected' : 'Pending'), title: r.error || '' }, r.status)), h('td', {}, r.threads), h('td', {}, r.added), h('td', {}, r.updated), h('td', {}, r.skipped), h('td', {}, r.declined)))))) : '',
    h('div', { class: 'row spread', style: 'margin-top:1.2rem' }, h('h2', { style: 'margin:0' }, 'Region tiers (ranking)'), can && h('button', { class: 'small', onclick: () => region(null) }, '+ Add city')),
    h('p', { class: 'muted' }, 'Leads are ranked by tier, then shopping centers, then project type. Cities not listed here are Tier 3.'),
    regions.length ? h('table', {}, h('tbody', {}, regions.map((r) => h('tr', {}, h('td', {}, r.city), h('td', {}, 'Tier ' + r.tier), can && h('td', {}, h('button', { class: 'small', onclick: () => region(r) }, 'Change tier'), ' ', h('button', { class: 'small danger', onclick: guard(err, async () => { await api('DELETE', '/regions/' + encodeURIComponent(r.city)); render(); }) }, 'Remove')))))) : h('p', { class: 'muted' }, 'No cities yet.'));
}

async function clockSettingsCard() {
  const s = await api('GET', '/settings/timeclock'); const err = h('div'); const canSave = isSuper() || state.user.role === 'Sub Admin';
  const f = { ot: h('input', { type: 'checkbox' }), after: num(s.otAfter), mult: num(s.otMult), full: num(s.dailyFullDayHours), lunch: num(s.lunchMinutes), lunchAfter: num(s.lunchAfterHours), start: h('input', { type: 'time', value: s.dayStart }), grace: num(s.lateGraceMinutes), round: num(s.roundMinutes) }; f.ot.checked = s.otEnabled;
  return h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, 'Time clock rules'), h('a', { href: '/clock', target: '_blank', rel: 'noopener' }, 'Open the time clock page ↗')), err,
    h('div', { class: 'row', style: 'gap:.6rem;flex-wrap:wrap;align-items:center;margin:.2rem 0 .8rem' }, h('label', { style: 'margin:0' }, 'Time clock link'), h('code', {}, location.origin + '/clock'),
      h('button', { class: 'small', onclick: async (e) => { try { await navigator.clipboard.writeText(location.origin + '/clock'); e.target.textContent = 'Copied'; setTimeout(() => (e.target.textContent = 'Copy Link'), 1500); } catch { prompt('Copy this link:', location.origin + '/clock'); } } }, 'Copy Link'),
      h('span', { class: 'muted', style: 'font-size:13px' }, 'Send this to the crew. It opens the time clock by itself (name and PIN), without the office sign-in.')),
    h('div', { class: 'form' }, field('', h('label', { style: 'text-transform:none;letter-spacing:0;font-size:15px;font-weight:400' }, f.ot, ' Pay overtime')), field('Overtime after (hours/week)', f.after), field('Overtime multiplier', f.mult), field('Daily-rate: full day at (hours)', f.full), field('Auto lunch (minutes, 0 = off)', f.lunch), field('Lunch applies after (hours)', f.lunchAfter), field('Workday starts', f.start), field('Late grace (minutes)', f.grace), field('Round hours to (minutes, 0 = exact)', f.round)),
    canSave ? h('div', { class: 'row', style: 'margin-top:.8rem' }, h('button', { class: 'primary', onclick: guard(err, async () => { await api('PUT', '/settings/timeclock', { otEnabled: f.ot.checked, otAfter: f.after.value, otMult: f.mult.value, dailyFullDayHours: f.full.value, lunchMinutes: f.lunch.value, lunchAfterHours: f.lunchAfter.value, dayStart: f.start.value, lateGraceMinutes: f.grace.value, roundMinutes: f.round.value }); notice(err, 'Saved. New punches use these rules.', 'ok'); }) }, 'Save rules'),
      h('button', { onclick: guard(err, async () => { if (confirm('Recalculate all labor cost from the clock using the current rules and rates?')) { const r = await api('POST', '/time/recalculate', {}); notice(err, `Recalculated ${r.weeks} employee-weeks.`, 'ok'); } }) }, 'Recalculate past labor')) : h('p', { class: 'muted' }, 'Only the Super Admin and Sub Admin can change pay rules.'));
}


// The number on the Messages tab: unread messages, plus to-dos that are new to you, due today or overdue.
async function updateMessagesBadge() {
  const els = [...document.querySelectorAll('#msg-bubble, .msg-b')]; if (!els.length) return;
  try {
    const b = await api('GET', '/messages/badge'); state.badge = b;
    for (const el of els) { el.textContent = b.total > 99 ? '99+' : String(b.total); el.style.display = b.total ? 'inline-block' : 'none'; el.classList.toggle('hot', b.overdue > 0);
    el.title = [b.unread ? `${b.unread} unread message${b.unread === 1 ? '' : 's'}` : '', b.newTodos ? `${b.newTodos} new to-do${b.newTodos === 1 ? '' : 's'}` : '', b.dueToday ? `${b.dueToday} due today` : '', b.overdue ? `${b.overdue} overdue` : ''].filter(Boolean).join(' · ');
    }
  } catch { for (const el of els) el.style.display = 'none'; }
}
setInterval(() => { if (state.user && !document.hidden) updateMessagesBadge(); }, 60000);   // a tab nobody is looking at does not keep asking
document.addEventListener('visibilitychange', () => { if (state.user && !document.hidden) updateMessagesBadge(); });
installMobile();

// ------------------------------------------------------------------ alerts bell
async function updateBell() {
  const el = document.getElementById('bell'); if (!el) return;
  try { const n = await api('GET', '/notifications'); const unread = n.filter((x) => !x.read_at).length; el.textContent = unread ? `Alerts (${unread})` : 'Alerts'; el.style.fontWeight = unread ? '700' : '600'; el.style.borderColor = unread ? 'var(--amber)' : ''; } catch { /* ignore */ }
}
async function openNotifications() {
  const n = await api('GET', '/notifications'); const err = h('div');
  const bg = modal('Alerts', h('div', {}, err, n.length ? n.map((x) => h('div', { style: 'padding:.6rem 0;border-bottom:1px solid var(--line);' + (x.read_at ? 'opacity:.6' : '') }, h('div', { style: 'font-weight:600;font-family:Calibri,Carlito,sans-serif' }, x.title), x.body ? h('div', { class: 'muted' }, x.body) : '', h('div', { class: 'row', style: 'gap:.8rem' }, h('span', { class: 'muted', style: 'font-size:12px' }, new Date(x.created_at).toLocaleString()), x.link ? h('a', { href: x.link, onclick: () => bg.remove() }, 'Open') : '', h('button', { class: 'small', style: 'margin-left:auto', onclick: guard(err, async () => { await api('POST', '/notifications/clear', { ids: [x.id] }); bg.remove(); await updateBell(); openNotifications(); }) }, 'Clear')))) : h('p', { class: 'muted' }, 'Nothing new.'),
    n.length ? h('div', { class: 'row', style: 'margin-top:1rem;justify-content:flex-end;gap:.5rem' }, n.some((x) => !x.read_at) ? h('button', { onclick: guard(err, async () => { await api('POST', '/notifications/read', { all: true }); bg.remove(); updateBell(); }) }, 'Mark All Read') : '', h('button', { class: 'danger', onclick: guard(err, async () => { await api('POST', '/notifications/clear', { all: true }); bg.remove(); updateBell(); }) }, 'Clear All')) : ''));
}

// ------------------------------------------------------------------ project documents tab: notice to owner (files and links come next)
// Bid Set: the plans the submitted price was based on and the proposal that was submitted (server: folders.projectBidSet).
async function bidSetCard(bidSet) {
  const b = await bidSet; if (!b || (!b.plans && !b.submitted)) return '';
  const link = (x, label) => h('a', { href: x.url, target: '_blank', rel: 'noopener', title: x.name }, label || x.name);
  const s = b.submitted;
  return h('div', { class: 'card' }, h('h2', {}, 'Bid Set'),
    h('p', { class: 'muted' }, 'The plans the bid was priced from, and the proposal that was submitted.'),
    h('div', { style: 'display:grid;gap:.5rem' },
      h('div', {}, h('strong', {}, 'Bid Set Plans: '), b.plans ? [link(b.plans), b.plans.from === 'Lead' ? h('span', { class: 'muted' }, ' · uploaded on the lead') : ''] : h('span', { class: 'muted' }, 'Not found. Save the plans in the job folder\'s 01. DL with BID SET in the file name, or upload them on the lead.')),
      s ? h('div', {}, h('strong', {}, 'Submitted Bid: '), `Version ${s.version} · ${day(s.date)} · ${usd(s.price)} · ${s.method}`, s.file ? [' · ', link(s.file)] : h('span', { class: 'muted' }, ' · no proposal file saved')) : ''),
    b.problem ? h('p', { class: 'muted', style: 'font-size:13px' }, `SharePoint was not checked: ${b.problem}`) : '');
}
async function docsTab(p, canEdit, reload, bidSet = Promise.resolve(null)) {
  const n = await api('GET', `/projects/${p.project.id}/nto`); const err = h('div');
  const edit = () => {
    const f = { status: h('select', {}, ['Needed', 'Sent', 'Not Required'].map((s) => h('option', { value: s }, s))), first: h('input', { type: 'date', value: n.firstFurnishedSet ? n.firstFurnished : '' }), sent: h('input', { type: 'date', value: n.sentDate || '' }), method: h('input', { value: n.method || '', placeholder: 'Certified mail, tracking #…' }), to: h('input', { value: n.recipient || '' }), url: h('input', { type: 'url', value: n.documentUrl || '', placeholder: 'https://… link to the notice' }), year: num(n.year, { step: '1', min: '2000' }), notes: h('input', { value: n.notes || '' }) };
    f.status.value = n.status;
    formModal('Notice to Owner', [field('Status', f.status), field('First furnished labor/materials', f.first), field('Date sent', f.sent), field('How sent', f.method), field('Sent to (owner)', f.to), field('Year', f.year), field('Document link', f.url, 'wide'), field('Notes', f.notes, 'wide')],
      async () => { await api('PUT', `/projects/${p.project.id}/nto`, { status: f.status.value, firstFurnished: f.first.value || null, sentDate: f.sent.value || null, method: f.method.value, recipient: f.to.value, documentUrl: f.url.value, year: f.year.value, notes: f.notes.value }); reload(); });
  };
  return h('div', {}, await contractTab(p, canEdit, reload), h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, 'Notice to Owner'), canEdit && h('button', { class: 'primary', onclick: edit }, 'Update notice')), err,
    h('div', { class: 'grid kpis' }, h('div', { class: 'kpi ' + (n.overdue ? 'bad' : n.status === 'Needed' ? 'warn' : '') }, h('div', { class: 'l' }, 'Status'), h('div', { class: 'v' }, n.overdue ? 'Overdue' : n.status)),
      h('div', { class: 'kpi' }, h('div', { class: 'l' }, 'First furnished'), h('div', { class: 'v', style: 'font-size:1.2rem' }, n.firstFurnished || 'Not set')), h('div', { class: 'kpi' }, h('div', { class: 'l' }, 'Deadline (45 days)'), h('div', { class: 'v', style: 'font-size:1.2rem' }, n.due || '—')),
      h('div', { class: 'kpi' }, h('div', { class: 'l' }, 'Days left'), h('div', { class: 'v' }, n.status === 'Sent' ? 'Sent' : n.daysLeft ?? '—'))),
    n.status === 'Sent' ? h('p', { class: 'muted' }, `Sent ${n.sentDate}${n.method ? ' by ' + n.method : ''}${n.recipient ? ' to ' + n.recipient : ''}.`, n.documentUrl ? [' ', h('a', { href: n.documentUrl, target: '_blank', rel: 'noopener' }, 'View notice')] : '') : h('p', { class: 'muted' }, 'The deadline counts 45 days from the first day labor or materials were furnished. Confirm the rule for your situation with your attorney.')),
    await bidSetCard(bidSet), await leadDocsCard(p), await projectDocs(p, canEdit, reload));
}
// Everything gathered while this job was a lead (plans, proposal, submittals), kept with the project so the whole job's paperwork is in one place.
async function leadDocsCard(p) {
  const id = p.project.id, lead = await api('GET', `/projects/${id}/lead-files`).catch(() => null); if (!lead) return '';
  const live = h('div'), KINDS = ['Plans', 'Proposal', 'Submittal', 'Other'];
  api('GET', `/projects/${id}/lead-folder-files`).then((r) => { const rows = [...(r.plans || []).map((x) => ['Plans', x]), ...(r.proposals || []).map((x) => ['Proposal', x])]; if (rows.length) live.replaceChildren(h('label', { style: 'margin-top:.6rem' }, 'In the job folder in SharePoint'), ...rows.map(([k, x]) => h('div', {}, h('a', { href: x.webUrl, target: '_blank', rel: 'noopener' }, x.name), ' ', h('span', { class: 'pill' }, k)))); }).catch(() => {});
  const link = (f) => h('a', { href: f.local === false ? f.spUrl || '#' : `/api/projects/${id}/lead-files/${f.id}`, target: '_blank', rel: 'noopener' }, f.name);
  return h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, 'From the lead'), lead.folderUrl ? h('a', { href: `/api/projects/${encodeURIComponent(id)}/folder/open`, target: '_blank', rel: 'noopener', class: 'small' }, 'Open The Job Folder') : ''),
    h('p', { class: 'muted' }, `Files from estimating${lead.proposalId ? ` (proposal ${lead.proposalId})` : ''}. They stay with the job from the first bid to the finished project.`),
    lead.files.length ? h('table', {}, h('tbody', {}, KINDS.flatMap((k) => lead.files.filter((f) => f.kind === k).map((f) => h('tr', {}, h('td', {}, h('span', { class: 'pill' }, f.kind)), h('td', {}, link(f), f.local === false ? h('span', { class: 'muted', style: 'font-size:12px' }, '  (in SharePoint)') : ''), h('td', { class: 'muted' }, String(f.at).slice(0, 10))))))) : h('p', { class: 'muted' }, 'No files were added to the lead.'), live);
}

// ------------------------------------------------------------------ compliance page
// ------------------------------------------------------------------ Compliance, Vendor Balances
const VB_STATE = { Active: 'Approved', Inactive: 'Pending', Deleted: 'Expired' };
const PAY_METHODS = ['Check', 'ACH', 'Card', 'Cash', 'Other'];
const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const openReport = (source) => { state.report = { source, columns: null, filters: [], groupBy: '', measures: [], sort: { col: '', dir: 'desc' }, dateRange: { col: '', from: '', to: '' } }; state.reportResult = null; location.hash = '#/reports'; };
// Every chase of one invoice, oldest first. remove: a way to take one off (Compliance only), or nothing.
function chaseLogWindow(number, log, remove) {
  return modal(`Chase Log · Invoice ${number}`, h('div', {}, log.length ? h('div', { class: 'scroll' }, h('table', { style: 'font-size:13px' }, h('thead', {}, h('tr', {}, ['Date', 'How', 'By', 'What The GC Said'].map((t) => h('th', {}, t)), remove ? h('th') : '')),
    h('tbody', {}, log.map((c) => h('tr', {}, h('td', {}, day(c.date)), h('td', {}, c.how), h('td', {}, c.by || '—'), h('td', { style: 'white-space:pre-wrap;min-width:14rem' }, c.note || '', c.to ? h('div', { class: 'muted' }, `To ${c.to}`) : ''), remove ? h('td', {}, remove(c)) : ''))))) : h('p', { class: 'muted' }, 'Not chased yet.')), { mode: 'info' });
}
// Compliance, Money Owed To Us: one fold per GC (closed until opened) with what it owes and how much of that is overdue; inside, each open
// invoice with its due date, days overdue and chases. Chase opens the reminder already written: nothing goes out until Send is pressed.
function moneyOwedCard(mo, err) {
  const th = (t, n) => h('th', { class: n ? 'n' : '' }, t), open = state.moOpen ||= new Set(), top = ['Super Admin', 'Sub Admin'].includes(state.user.role);
  const ids = (list) => list.map((i) => ({ projectId: i.projectId, number: i.number }));
  const logForm = (g, list, how = 'Phone') => {
    const f = { how: h('select', {}, ['Phone', 'Email', 'Other'].map((x) => h('option', { value: x }, x))), date: h('input', { type: 'date', value: mo.asOf, max: mo.asOf }), note: h('textarea', { rows: 4, maxlength: 2000, placeholder: 'Who you reached and what they said' }) }; f.how.value = how;
    formModal(`Log A Chase · ${g.gc}`, [h('p', { class: 'muted wide' }, list.length === 1 ? `Invoice ${list[0].number}, ${list[0].project}. Nothing is sent from here: this writes down a chase you made.` : `${list.length} invoices. Nothing is sent from here: this writes down a chase you made.`),
      field('How', f.how), field('Date', f.date), field('What The GC Said', f.note, 'wide')], async () => { await api('POST', '/compliance/receivables/chases', { invoices: ids(list), how: f.how.value, date: f.date.value, note: f.note.value }); render(); }, 'Log Chase');
  };
  const chase = (g, list) => guard(err, async () => {
    const d = await api('POST', '/compliance/receivables/draft', { invoices: ids(list) }), merr = h('div');
    const f = { to: h('input', { type: 'text', value: d.to, maxlength: 400, placeholder: 'name@company.com' }), subject: h('input', { value: d.subject, maxlength: 200 }), body: h('textarea', { rows: 16, maxlength: 20000, style: 'width:100%;font-family:inherit', value: d.body }), note: h('input', { maxlength: 2000, placeholder: 'Optional, kept on the chase log' }) };
    const pick = { invoices: ids(list) }, whole = () => `To: ${f.to.value}\nSubject: ${f.subject.value}\n\n${f.body.value}`;
    const can = mo.senderConnected && mo.maySend;
    const bg = modal(`Payment Reminder · ${g.gc}`, h('div', {},
      h('p', { class: 'muted', style: 'margin-top:0' }, 'Read it and change anything you want. Nothing is sent until you press Send.'),
      !mo.senderConnected ? h('p', { class: 'err' }, 'No mail account is connected on the server, so the platform cannot send this email. Press Copy Text, send it from your own mail, then press Log As Sent.')
        : !mo.maySend ? h('p', { class: 'muted' }, 'Only the owner or a Sub Admin sends email from the platform. Press Copy Text, send it from your own mail, then press Log As Sent.') : '',
      d.to ? '' : h('p', { class: 'err' }, `${g.gc} has no contact email on file. Type the address here, and add it in Admin, GCs so it is filled in next time.`),
      h('div', { class: 'form' }, field('To', f.to, 'wide'), field('Subject', f.subject, 'wide'), field('Message', f.body, 'wide'), field('Note For The Chase Log', f.note, 'wide')), merr,
      h('div', { class: 'row', style: 'margin-top:1rem;justify-content:flex-end;gap:.5rem;flex-wrap:wrap' }, h('button', { type: 'button', onclick: () => bg.remove() }, 'Cancel'),
        h('button', { type: 'button', onclick: guard(merr, async () => { try { await navigator.clipboard.writeText(whole()); notice(merr, 'Copied. Paste it into your own mail.', 'ok'); } catch { f.body.select(); notice(merr, 'Select the message and copy it.'); } }) }, 'Copy Text'),
        h('button', { type: 'button', title: 'Writes this chase on the log as an email. Nothing is sent from here.', onclick: guard(merr, async () => { await api('POST', '/compliance/receivables/chases', { ...pick, how: 'Email', to: f.to.value, note: f.note.value }); bg.remove(); render(); }) }, 'Log As Sent'),
        can ? h('button', { type: 'button', class: 'primary', onclick: guard(merr, async () => { if (!f.to.value.trim()) throw new Error('Enter the email address to send to.'); await api('POST', '/compliance/receivables/send', { ...pick, to: f.to.value, subject: f.subject.value, body: f.body.value, note: f.note.value }); bg.remove(); render(); }) }, 'Send') : '')), { mode: 'edit' });
  });
  const removeChase = (c) => (top || c.byId === state.user.id ? h('button', { class: 'small danger', type: 'button', onclick: guard(err, async () => { if (!confirm('Remove this chase from the log?')) return; await api('DELETE', `/compliance/receivables/chases/${c.id}`); document.querySelectorAll('.modal-bg').forEach((m) => m.remove()); render(); }) }, 'Remove') : '');
  const row = (g, i) => h('tr', {}, h('td', { style: 'white-space:normal' }, h('a', { href: `#/projects/${i.projectId}/billing` }, i.project)), h('td', {}, i.number, i.retainageInvoice ? h('div', {}, h('span', { class: 'pill' }, 'Retainage Invoice')) : ''),
    h('td', { class: 'n' }, h('strong', {}, usd(i.open)), i.partPaid ? h('div', { class: 'muted', style: 'font-size:12px' }, `Of ${usd(i.amount)}`) : ''), h('td', {}, day(i.invoiceDate)),
    h('td', { title: i.dueFrom === 'Invoice' ? 'The due date on the invoice.' : i.dueFrom === 'Project' ? 'Invoice date plus the project\'s Payment Terms.' : `Invoice date plus ${mo.defaultTerms} days (the project has no Payment Terms set).` }, day(i.dueDate)),
    h('td', {}, i.overdue ? h('span', { class: 'pill Expired' }, `${i.daysOverdue} Day${i.daysOverdue === 1 ? '' : 's'} Overdue`) : h('span', { class: 'pill' }, 'Not Due Yet'),
      i.checkQuickBooks ? h('div', {}, h('span', { class: 'pill', title: 'QuickBooks shows this invoice as changed or with nothing left to pay, but the platform still holds it open. Open QuickBooks in Admin and press Update From QuickBooks on it. Until then it is not chased by email and raises no reminder.' }, 'Check In QuickBooks')) : ''),
    h('td', {}, i.chases ? h('button', { class: 'small', type: 'button', title: 'Open the chase log', onclick: () => chaseLogWindow(i.number, i.log, removeChase) }, `${day(i.lastChased)} · ${i.chases} Time${i.chases === 1 ? '' : 's'}`) : h('span', { class: 'muted' }, 'Not Chased')),
    h('td', { style: 'white-space:nowrap' }, i.overdue && !i.checkQuickBooks ? [h('button', { class: 'small primary', type: 'button', onclick: chase(g, [i]) }, 'Chase'), ' '] : '', h('button', { class: 'small', type: 'button', onclick: () => logForm(g, [i]) }, 'Log Chase')));
  // Chase All: one reminder carries up to 50 invoices, the oldest first.
  const fold = (g) => { const late = g.invoices.filter((i) => i.overdue && !i.checkQuickBooks).slice(0, 50); return h('details', { class: 'vb', open: open.has(g.gcId), ontoggle: (e) => { if (e.target.open) open.add(g.gcId); else open.delete(g.gcId); } },
    h('summary', {}, h('span', { class: 'vb-name' }, g.gc),
      h('span', { class: 'vb-fig' }, h('span', { class: 'muted' }, 'Open'), h('strong', {}, usd(g.open))),
      h('span', { class: 'vb-fig' }, h('span', { class: 'muted' }, 'Overdue'), h('strong', { class: g.overdue > 0.004 ? 'neg' : '' }, usd(g.overdue))),
      g.overdueCount ? h('span', { class: 'pill Expired' }, `${g.overdueCount} Overdue`) : ''),
    h('div', { class: 'vb-body' },
      h('div', { class: 'row', style: 'margin:.7rem 0 .4rem;flex-wrap:wrap;gap:.5rem' }, h('span', { class: 'muted', style: 'font-size:13px' }, 'Contact: ', [g.contactName, g.email, g.phone].filter(Boolean).join(' · ') || 'None on file. Add the contact in Admin, GCs.'),
        late.length > 1 ? h('button', { class: 'small primary', type: 'button', title: 'One reminder for every overdue invoice of this GC', onclick: chase(g, late) }, `Chase All (${late.length})`) : ''),
      h('div', { class: 'scroll' }, h('table', { style: 'font-size:13px' }, h('thead', {}, h('tr', {}, th('Project'), th('Invoice #'), th('Amount Open', 1), th('Invoice Date'), th('Due Date'), th('Status'), th('Last Chased'), th(''))),
        h('tbody', {}, g.invoices.map((i) => row(g, i))),
        h('tfoot', {}, h('tr', { class: 'total' }, h('td', {}, 'Total'), h('td', {}, ''), h('td', { class: 'n' }, usd(g.open)), h('td', { colspan: 5 }, g.overdue > 0.004 ? `${usd(g.overdue)} Overdue` : '')))))) ); };
  const dtp = mo?.daysToPay ?? [];
  return h('div', { class: 'card' },
    h('div', { class: 'row spread' }, h('h2', {}, 'Money Owed To Us'), mo ? h('strong', {}, `Total Open: ${usd(mo.totalOpen)} · Overdue: ${usd(mo.totalOverdue)}`) : ''),
    h('p', { class: 'muted' }, `Every invoice to a GC that is not paid in full, by GC: overdue first with the oldest at the top, then the ones not due yet. An invoice is due on its own due date when it has one; otherwise on the project's Payment Terms (set with Edit on the project), or ${mo?.defaultTerms ?? 30} days from the invoice date. Retainage the GC is holding is not listed until it is billed on a retainage invoice. Chase opens a reminder already written; nothing is sent until you press Send.`),
    !mo ? h('p', { class: 'err' }, 'Could not load the money owed to us.') : mo.gcs.length ? mo.gcs.map(fold) : h('p', { class: 'muted' }, 'No open invoices. Every invoice on the platform is paid in full.'),
    mo ? [h('h3', { style: 'margin:1.1rem 0 .3rem' }, 'Days To Pay By GC'),
      h('p', { class: 'muted', style: 'font-size:13px;margin:.2rem 0 .5rem' }, 'From the invoices paid in full on the platform (payments typed in or from QuickBooks): days from the invoice date to the payment that finished it. A part-paid invoice is not counted until it is paid off. It is the same number as Average Days To Pay on the GC Record of a lead. Retainage and invoices closed by the December 2026 payouts are left out.'),
      dtp.length ? h('div', { class: 'scroll' }, h('table', { style: 'font-size:13px' }, h('thead', {}, h('tr', {}, th('GC'), th('Invoices Paid', 1), th('Average Days To Pay', 1), th('Slowest Invoice (Days)', 1), th('Amount Open Now', 1))),
        h('tbody', {}, dtp.map((d) => h('tr', {}, h('td', { style: 'white-space:normal' }, d.gc), h('td', { class: 'n' }, d.paidInvoices), h('td', { class: 'n' }, d.avgDaysToPay == null ? h('span', { class: 'muted' }, 'No Paid Invoices On File') : d.avgDaysToPay), h('td', { class: 'n' }, d.slowestDays ?? '—'), h('td', { class: 'n' }, usd(d.open))))))) : h('p', { class: 'muted' }, 'No GCs on the platform yet.')] : '');
}
function vendorBalancesCard(vb, err) {
  const th = (t, n) => h('th', { class: n ? 'n' : '' }, t), top = ['Super Admin', 'Sub Admin'].includes(state.user.role);
  const act = (fn) => guard(err, async () => { await fn(); render(); });
  const open = state.vbOpen ||= new Set();   // vendors left open stay open when the page redraws after an action
  const fold = (v) => h('details', { class: 'vb', open: open.has(v.id), ontoggle: (e) => { if (e.target.open) open.add(v.id); else open.delete(v.id); } },
    h('summary', {}, h('span', { class: 'vb-name' }, v.name),
      h('span', { class: 'vb-fig' }, h('span', { class: 'muted' }, 'Credit Limit'), v.creditLimit == null ? h('span', { class: 'muted' }, 'Not Set') : usd(v.creditLimit)),
      h('span', { class: 'vb-fig' }, h('span', { class: 'muted' }, 'Current Balance'), h('strong', { class: v.overLimit || v.balance < 0 ? 'neg' : '' }, usd(v.balance))),
      v.overLimit ? h('span', { class: 'pill Expired' }, `Over Limit By ${usd(v.balance - v.creditLimit)}`) : '',
      v.statementDue ? h('span', { class: 'pill Pending', title: `The statement that closed ${day(v.statementDue.closeDate)} is not uploaded yet.` }, 'Statement Due') : '',
      v.statements.some((x) => x.open) ? h('span', { class: 'pill Pending' }, 'Statement To Review') : ''),
    h('div', { class: 'vb-body' },
      h('div', { class: 'row', style: 'margin:.7rem 0 .2rem;flex-wrap:wrap' },
        h('button', { class: 'small', onclick: () => vendorPaymentForm(v) }, 'Record Payment'),
        h('button', { class: 'small', onclick: guard(err, () => vendorReceipt(v, true)) }, 'Upload Receipt'),
        h('button', { class: 'small', onclick: guard(err, () => vendorReceipt(v, false)) }, 'Enter Receipt'),
        h('button', { class: 'small', onclick: () => vendorStatementUpload(v) }, 'Upload Statement')),
      h('p', { class: 'muted', style: 'font-size:13px;margin:.4rem 0' }, v.statementDay ? `Statement closes on the ${ordinal(v.statementDay)} of each month. A reminder to upload it goes out two days later until it is uploaded.` : 'No statement day set. Set it in Admin, Vendors to get a monthly reminder to upload the statement.',
        v.credit > 0.004 ? ` Credit on account: ${usd(v.credit)} (applied to the next bills entered).` : ''),
      h('h3', {}, 'By Project'),
      v.byProject.length ? h('div', { class: 'scroll' }, h('table', { style: 'font-size:13px' }, h('thead', {}, h('tr', {}, th('Project'), th(''), th('Billed', 1), th('Paid', 1), th('Owed', 1))),
        h('tbody', {}, v.byProject.map((w) => h('tr', {}, h('td', { style: 'white-space:normal' }, w.projectId && w.state !== 'Deleted' ? h('a', { href: `#/projects/${w.projectId}` }, w.name) : w.projectId ? w.name : h('strong', {}, w.name)),
          h('td', {}, w.state ? h('span', { class: 'pill ' + (VB_STATE[w.state] || '') }, w.state) : ''), h('td', { class: 'n' }, usd(w.billed)), h('td', { class: 'n' }, usd(w.paid)), h('td', { class: 'n' + (w.owed > 0.004 ? '' : ' muted') }, w.owed > 0.004 ? h('strong', {}, usd(w.owed)) : usd(0))))),
        h('tfoot', {}, h('tr', { class: 'total' }, h('td', {}, 'Total'), h('td', {}, ''), h('td', { class: 'n' }, usd(v.byProject.reduce((n, w) => n + w.billed, 0))), h('td', { class: 'n' }, usd(v.byProject.reduce((n, w) => n + w.paid, 0))), h('td', { class: 'n' }, usd(v.owed)))))) : h('p', { class: 'muted' }, 'No bills entered for this vendor yet.'),
      v.payments.length ? [h('h3', {}, 'Recent Payments'), h('div', { class: 'scroll' }, h('table', { style: 'font-size:13px' }, h('thead', {}, h('tr', {}, th('Date'), th('Amount', 1), th('Paid By'), th('Check / Ref #'), th('Not Yet Applied', 1), th('Receipt'), th(''))),
        h('tbody', {}, v.payments.map((p) => h('tr', {}, h('td', {}, day(p.date)), h('td', { class: 'n' }, usd(p.amount)), h('td', {}, p.method || '—'), h('td', { style: 'white-space:normal' }, p.reference || '', p.note ? h('div', { class: 'muted' }, p.note) : ''),
          h('td', { class: 'n' }, p.credit > 0.004 ? usd(p.credit) : ''), h('td', {}, p.documentId ? h('a', { href: `/api/documents/${p.documentId}/file`, target: '_blank', rel: 'noopener' }, 'View') : ''),
          h('td', {}, top ? h('button', { class: 'small danger', title: 'Delete this payment', onclick: act(async () => { if (!confirm(`Delete the ${usd(p.amount)} payment of ${day(p.date)}? The bills it paid show as open again.`)) return; await api('DELETE', `/vendor-payments/${p.id}`); }) }, 'Delete') : ''))))))] : '',
      v.statements.length ? [h('h3', {}, 'Statements'), h('div', { class: 'scroll' }, h('table', { style: 'font-size:13px' }, h('thead', {}, h('tr', {}, th('Statement Date'), th('Statement Balance', 1), th('Lines', 1), th('To Review', 1), th(''))),
        h('tbody', {}, v.statements.map((x) => h('tr', {}, h('td', {}, day(x.date)), h('td', { class: 'n' }, x.closingBalance == null ? '—' : usd(x.closingBalance)), h('td', { class: 'n' }, x.lines), h('td', { class: 'n' }, x.open ? h('strong', {}, x.open) : x.lines ? h('span', { class: 'pill Approved' }, 'Done') : h('span', { class: 'muted' }, 'No Lines Yet')),
          h('td', {}, h('button', { class: 'small', onclick: () => statementModal(x.id) }, x.open ? 'Reconcile' : 'Open')))))))] : ''));
  return h('div', { class: 'card' },
    h('div', { class: 'row spread' }, h('h2', {}, 'Vendor Balances'), vb ? h('strong', {}, `Total Owed: ${usd(vb.totalOwed)}`) : ''),
    h('p', { class: 'muted' }, 'Each vendor’s credit limit and current balance (open bills less any payment not yet applied). Open a vendor to see the balance by project (General is what is not on a project), record a payment, add a receipt, or upload and reconcile its monthly statement. Vendors, credit limits and statement days are set in Admin, Vendors.'),
    state.user.areas?.includes('reports') ? h('div', { class: 'row', style: 'margin-bottom:.6rem;flex-wrap:wrap' }, h('button', { class: 'small', onclick: () => openReport('vendor_projects') }, 'Detailed Report: By Project'), h('button', { class: 'small', onclick: () => openReport('supplier_lines') }, 'Detailed Report: Every Bill Line'), h('button', { class: 'small', onclick: () => openReport('vendor_payments') }, 'Detailed Report: Payments'), h('button', { class: 'small', onclick: () => openReport('vendor_statement_lines') }, 'Detailed Report: Statement Lines')) : '',
    !vb ? h('p', { class: 'err' }, 'Could not load vendor balances.') : vb.vendors.length ? vb.vendors.map(fold) : h('p', { class: 'muted' }, 'No vendor balances yet. Add vendors and their credit limits in Admin, Vendors.'));
}
function vendorPaymentForm(v) {
  let uploaded = null;
  const f = { date: h('input', { type: 'date', value: todayStr() }), amount: num(), method: h('select', {}, h('option', { value: '' }, '—'), PAY_METHODS.map((m) => h('option', { value: m }, m))), ref: h('input', { maxlength: 80 }), note: h('input', { maxlength: 500 }), file: h('input', { type: 'file', accept: '.pdf,.png,.jpg,.jpeg' }) };
  formModal(`Enter Payment · ${v.name}`, [field('Payment Date', f.date), field('Amount', f.amount), field('Paid By', f.method), field('Check / Reference #', f.ref), field('Note (optional)', f.note, 'wide'), field('Receipt Or Check Copy (optional)', f.file, 'wide'),
    h('p', { class: 'muted wide' }, `Current balance ${usd(v.balance)}. The payment is applied to the oldest open bills first; anything left over stays as a credit on the account and is applied to the next bills entered.`)], async () => {
    if (!(Number(f.amount.value) > 0)) throw new Error('Enter the amount paid.');
    if (!f.date.value) throw new Error('Enter the payment date.');
    if (f.file.files[0] && uploaded?.file !== f.file.files[0]) uploaded = { file: f.file.files[0], id: (await uploadFile(`/documents/upload?category=Receipt&name=${encodeURIComponent(`Payment to ${v.name} ${f.date.value}`)}`, f.file.files[0])).id };   // saved once, even when the payment is saved again after an error
    const documentId = f.file.files[0] ? uploaded.id : undefined;
    await api('POST', `/vendors/${v.id}/payments`, { date: f.date.value, amount: f.amount.value, method: f.method.value || null, reference: f.ref.value, note: f.note.value, documentId }); render();
  }, 'Record Payment');
}
async function vendorReceipt(v, upload) {
  const load = () => Promise.all([api('GET', '/trade-options'), api('GET', '/admin/suppliers')]).then(([projects, suppliers]) => ({ projects, suppliers: suppliers.filter((s) => !s.archived || s.id === v.id) }));
  if (!upload) return receiptReview({ parsed: null, supplierId: v.id }, await load(), render);
  const file = h('input', { type: 'file', accept: '.pdf,.png,.jpg,.jpeg' });   // opened while the click is fresh, so the browser shows the picker
  file.onchange = async () => { const f = file.files[0]; if (!f) return; try { const [res, opts] = await Promise.all([uploadFile('/receipts/parse', f), load()]); receiptReview({ ...res, supplierId: v.id }, opts, render); } catch (e) { alert(e.message); } };
  file.click();
}
function vendorStatementUpload(v) {
  const f = { file: h('input', { type: 'file', accept: '.pdf,.png,.jpg,.jpeg' }), date: h('input', { type: 'date' }), bal: h('input', { type: 'number', step: '0.01' }) };
  formModal(`Upload Statement · ${v.name}`, [field('Statement File', f.file, 'wide'), field('Statement Date (optional)', f.date), field('Statement Balance (optional)', f.bal),
    h('p', { class: 'muted wide' }, 'The AI reads the statement date, balance and every line, and each line is matched to the bills and payments already entered. Leave the date and balance empty to use what is read from the statement. Then review the lines that did not match.')], async () => {
    if (!f.file.files[0]) throw new Error('Choose the statement file.');
    const res = await uploadFile(`/vendors/${v.id}/statements?statementDate=${encodeURIComponent(f.date.value)}&closingBalance=${encodeURIComponent(f.bal.value)}`, f.file.files[0]);
    render(); statementModal(res.id, res.aiError);
  }, 'Upload And Match');
}
// One statement: its balance against the platform's, and each line matched to a bill or payment, or waiting to be added, matched or explained.
function statementModal(id, aiError = null) {
  const box = h('div'), err = h('div'); let opts = null;
  const bg = modal('Reconcile Statement', h('div', {}, err, box), { mode: 'info' });
  const th = (t, n) => h('th', { class: n ? 'n' : '' }, t);
  const save = (fn) => async () => { await fn(); await load(); render(); };   // a form's save: an error stays in the form
  const run = (fn) => guard(err, save(fn));
  const resolve = (l, body) => api('POST', `/vendor-statement-lines/${l.id}`, body);
  const whereSel = (projects) => h('select', {}, h('optgroup', { label: 'General (not on a project)' }, ['Other', 'Tools', 'Vehicles & fuel', 'Office', 'Software', 'Insurance', 'Personal'].map((c) => h('option', { value: 'o:' + c }, c === 'Personal' ? 'Personal · not a company cost' : `General · ${c}`))),
    h('optgroup', { label: 'Projects' }, projects.map((p) => h('option', { value: 'p:' + p.id }, p.name))));
  const addBill = async (l) => {
    opts ||= await api('GET', '/trade-options');
    const where = whereSel(opts), trade = h('select', {}), kind = h('select', {}, ['Materials', 'Tools', 'Equipment', 'Other'].map((k) => h('option', { value: k }, k))), desc = h('input', { value: l.description || '', maxlength: 300 });
    const fillTrades = () => { const p = opts.find((x) => 'p:' + x.id === where.value); trade.replaceChildren(h('option', { value: '' }, p ? 'Not set' : '—'), ...(p ? p.trades.map((t) => h('option', { value: t.id }, t.name)) : [])); trade.disabled = !p; };
    if (l.kind === 'Finance Charge') kind.value = 'Other';
    const hint = (l.jobHint || l.description || '').toLowerCase(), guess = opts.find((p) => hint && hint.includes(p.name.toLowerCase())); if (guess) where.value = 'p:' + guess.id;
    where.onchange = fillTrades; fillTrades();
    formModal(`Add As Bill · ${l.reference || 'Statement Line'} · ${usd(l.amount)}`, [field('Project Or General', where, 'wide'), field('Trade', trade), field('Kind', kind), field('Description', desc, 'wide'),
      l.jobHint ? h('p', { class: 'muted wide' }, `The statement says: ${l.jobHint}`) : ''], save(async () => {
      const [t, val] = [where.value.slice(0, 1), where.value.slice(2)];
      await resolve(l, { action: 'bill', projectId: t === 'p' ? val : null, overheadCategory: t === 'o' ? val : null, projectTradeId: trade.value || null, itemKind: kind.value, description: desc.value });
    }), 'Add Bill');
  };
  const match = (l, bills) => { const sel = h('select', {}, bills.map((b) => h('option', { value: b.id }, `${b.date ? day(b.date) : '—'} · ${b.reference} · ${usd(b.total)}`))), note = h('input', { maxlength: 500 });
    formModal(`Match · ${l.reference || 'Statement Line'} · ${usd(l.amount)}`, [field('Bill Already Entered', sel, 'wide'), field('Note (optional)', note, 'wide')], save(() => resolve(l, { action: 'match', supplierInvoiceId: sel.value, note: note.value })), 'Match'); };
  const matchPay = (l, pays) => { const sel = h('select', {}, pays.map((p, i) => h('option', { value: i }, `${day(p.date)} · ${usd(p.amount)}${p.label ? ' · ' + p.label : ''}`))), note = h('input', { maxlength: 500 });
    formModal(`Match · ${l.reference || 'Statement Payment'} · ${usd(l.amount)}`, [field('Payment Already Entered', sel, 'wide'), field('Note (optional)', note, 'wide')], save(() => { const p = pays[Number(sel.value)]; return resolve(l, { action: 'match', vendorPaymentId: p.vendorPaymentId, supplierPaymentId: p.supplierPaymentId, note: note.value }); }), 'Match'); };
  const explain = (l) => { const note = h('textarea', { rows: 3, maxlength: 500, placeholder: 'Why this line needs no bill or payment here (for example: return already netted into invoice 1234; late fee waived).' });
    formModal(`Explain · ${l.reference || 'Statement Line'} · ${usd(l.amount)}`, [field('Explanation', note, 'wide')], save(() => resolve(l, { action: 'explain', note: note.value })), 'Save'); };
  const payment = (l) => { const m = h('select', {}, h('option', { value: '' }, '—'), PAY_METHODS.map((x) => h('option', { value: x }, x)));
    formModal(`Record Payment · ${l.reference || 'Statement Line'} · ${usd(l.amount)}`, [field('Paid By', m), h('p', { class: 'muted wide' }, `Records a ${usd(l.amount)} payment dated ${l.date ? day(l.date) : 'the statement date'}, applied to the oldest open bills first.`)], save(() => resolve(l, { action: 'payment', method: m.value || null })), 'Record Payment'); };
  const addLine = () => { const f = { kind: h('select', {}, ['Charge', 'Credit', 'Payment', 'Finance Charge'].map((k) => h('option', { value: k }, k))), date: h('input', { type: 'date' }), ref: h('input', { maxlength: 80 }), amount: num(), desc: h('input', { maxlength: 300 }), job: h('input', { maxlength: 200 }) };
    formModal('Add Statement Line', [field('Kind', f.kind), field('Date', f.date), field('Number', f.ref), field('Amount', f.amount), field('Description', f.desc, 'wide'), field('Job / PO / Ship-To', f.job, 'wide')],
      save(() => api('POST', `/vendor-statements/${id}/lines`, { lines: [{ kind: f.kind.value, date: f.date.value || null, reference: f.ref.value, amount: f.amount.value, description: f.desc.value, jobHint: f.job.value }] })), 'Add Line'); };
  const edit = (st) => { const date = h('input', { type: 'date', value: st.date }), bal = h('input', { type: 'number', step: '0.01', value: st.closingBalance ?? '' });
    formModal('Statement Date And Balance', [field('Statement Date', date), field('Statement Balance', bal)], save(() => api('PUT', `/vendor-statements/${id}`, { statementDate: date.value, closingBalance: bal.value })), 'Save'); };
  async function load() {
    const d = await api('GET', `/vendor-statements/${id}`), st = d.statement, top = ['Super Admin', 'Sub Admin'].includes(state.user.role);
    bg.querySelector('h2').textContent = `Reconcile Statement · ${st.supplier} · ${day(st.date)}`;
    const fig = (label, val, cls2 = '') => h('div', {}, h('div', { class: 'muted', style: 'font-size:12px' }, label), h('strong', { class: cls2 }, val));
    const done = (l) => l.status === 'Explained' ? h('span', {}, h('span', { class: 'pill Valid' }, 'Explained'), h('div', { class: 'muted', style: 'white-space:normal' }, l.note))
      : l.bill ? h('span', {}, h('span', { class: 'pill Approved' }, l.status === 'Added' ? 'Added' : 'Matched'), ` ${l.bill.reference} · ${usd(l.bill.total)}`, l.bill.where ? h('div', { class: 'muted', style: 'white-space:normal' }, l.bill.where) : '', l.note ? h('div', { class: 'muted' }, l.note) : '')
      : l.payment ? h('span', {}, h('span', { class: 'pill Approved' }, l.status === 'Added' ? 'Recorded' : 'Matched'), ` Payment ${day(l.payment.date)} · ${usd(l.payment.amount)}`) : '';
    const actions = (l) => l.status !== 'Open' ? h('button', { class: 'small', onclick: run(() => resolve(l, { action: 'reopen' })) }, 'Open Again') : h('div', { class: 'row', style: 'gap:.3rem;flex-wrap:wrap' },
      l.kind === 'Charge' || l.kind === 'Finance Charge' ? h('button', { class: 'small', onclick: guard(err, () => addBill(l)) }, 'Add As Bill') : '',
      l.kind === 'Payment' ? h('button', { class: 'small', onclick: () => payment(l) }, 'Record Payment') : '',
      l.kind !== 'Payment' && d.bills.length ? h('button', { class: 'small', onclick: () => match(l, d.bills) }, 'Match') : '',
      l.kind === 'Payment' && d.payments.length ? h('button', { class: 'small', onclick: () => matchPay(l, d.payments) }, 'Match') : '',
      h('button', { class: 'small', onclick: () => explain(l) }, 'Explain'));
    box.replaceChildren(
      aiError ? h('p', { class: 'err' }, `${aiError} Add the lines by hand with Add Line.`) : '',
      h('div', { class: 'stmt-sum' }, fig('Statement Balance', st.closingBalance == null ? 'Not Read' : usd(st.closingBalance)), fig('Platform Balance On That Date', usd(d.platformBalance)),
        fig('Difference', d.difference == null ? '—' : usd(d.difference), d.difference && Math.abs(d.difference) > 0.004 ? 'neg' : ''), fig('Lines To Review', String(d.open), d.open ? 'neg' : '')),
      st.warnings.length ? h('ul', { class: 'muted', style: 'font-size:13px' }, st.warnings.map((w) => h('li', {}, w))) : '',
      h('div', { class: 'row', style: 'flex-wrap:wrap;margin-bottom:.5rem' }, st.documentId ? h('a', { href: `/api/documents/${st.documentId}/file`, target: '_blank', rel: 'noopener', style: 'align-self:center' }, 'View Statement') : '',
        h('button', { class: 'small', onclick: addLine }, 'Add Line'), h('button', { class: 'small', onclick: run(() => api('POST', `/vendor-statements/${id}/rematch`)) }, 'Match Again'), h('button', { class: 'small', onclick: () => edit(st) }, 'Edit Date And Balance'),
        top ? h('button', { class: 'small danger', title: 'Delete this statement', onclick: guard(err, async () => { if (!confirm('Delete this statement and its lines? Bills and payments added from it stay.')) return; await api('DELETE', `/vendor-statements/${id}`); bg.remove(); render(); }) }, 'Delete') : ''),
      d.lines.length ? h('div', { class: 'scroll' }, h('table', { style: 'font-size:13px' }, h('thead', {}, h('tr', {}, th('Date'), th('Number'), th('Kind'), th('Amount', 1), th('Job / Description'), th('Result'), th(''))),
        h('tbody', {}, d.lines.map((l) => h('tr', { style: l.status === 'Open' ? 'background:var(--warn-row)' : '' }, h('td', {}, l.date ? day(l.date) : '—'), h('td', {}, l.reference || '—'), h('td', {}, l.kind), h('td', { class: 'n' + (l.signed < 0 ? ' neg' : '') }, usd(l.signed)),
          h('td', { style: 'white-space:normal;min-width:10rem' }, l.jobHint || '', l.description ? h('div', { class: 'muted' }, l.description) : ''), h('td', { style: 'white-space:normal;min-width:10rem' }, l.status === 'Open' ? h('span', { class: 'pill Pending' }, 'Not Matched') : done(l)), h('td', {}, actions(l))))))) : h('p', { class: 'muted' }, 'No lines yet. Add them with Add Line.'),
      h('p', { class: 'muted', style: 'font-size:13px' }, 'Matched lines are already on the platform. For each line that is not matched: Add As Bill puts a charge on a project and trade (or General), Record Payment enters a payment the vendor received, Match ties it to a bill already entered under another number, and Explain records why nothing needs to be entered.'));
  }
  load().catch((e) => notice(err, e.message));
}

async function complianceView() {
  const err = h('div'); const parts = [];
  const [reqs, vendors, ntos, outbox] = await Promise.all([api('GET', '/payment-requests'), api('GET', '/compliance/vendors'), api('GET', `/ntos?year=${state.ntoYear || new Date().getFullYear()}`), api('GET', '/outbox')]);
  const th = (t, n) => h('th', { class: n ? 'n' : '' }, t); const canApprove = state.user.role === 'Super Admin';   // only the owner approves or declines
  const mayCancel = (r) => r.requestedById === state.user.id || ['Super Admin', 'Sub Admin'].includes(state.user.role);   // what the server allows: your own request, or the owner or a Sub Admin
  const act = (fn) => guard(err, async () => { await fn(); render(); });

  const payForm = (r) => { const f = { date: h('input', { type: 'date', value: r.payDate ? String(r.payDate).slice(0, 10) : todayStr() }),   // the date typed on a request with no invoice is offered again
     ref: h('input', { placeholder: 'Check or ACH #' }) }; formModal(`Record payment · ${r.vendor}`, [waiverWarning(r.waiverWarning, 'wide'), field('Payment date', f.date), field('Check / reference #', f.ref)], async () => { await orProceed((x) => api('POST', `/payment-requests/${r.id}/pay`, { date: f.date.value, reference: f.ref.value, ...x })); render(); }, 'Mark paid'); };
  const rejectForm = (r) => { const why = h('input'); formModal('Decline payment', [field('Reason', why, 'wide')], async () => { await api('POST', `/payment-requests/${r.id}/reject`, { reason: why.value }); render(); }, 'Decline'); };
  parts.push(h('div', { class: 'card' }, h('h2', {}, 'Subcontractor payment approvals'), h('p', { class: 'muted' }, 'A payment is requested, approved by the owner, then recorded as paid. Only the owner approves or declines; the owner\'s own payments are recorded directly. Subcontractors without a W-9 and valid insurance are blocked at every step.'),
    reqs.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, th('Project'), th('Subcontractor'), th('Trade'), th('Bill'), th('Amount', 1), th('Requested by'), th('Status'), th(''))),
      h('tbody', {}, reqs.map((r) => h('tr', {}, h('td', {}, r.project), h('td', { style: r.waiverWarning ? 'white-space:normal;min-width:16rem' : '' }, r.vendor, waiverWarning(r.waiverWarning)), h('td', {}, r.trade || '—'), h('td', { style: 'white-space:normal' }, r.bill, r.memo ? h('div', { class: 'muted', style: 'font-size:12px' }, `${r.method}: ${r.memo}`) : r.note ? h('div', { class: 'muted', style: 'font-size:12px' }, `Note: ${r.note}`) : ''), h('td', { class: 'n' }, usd(r.amount)), h('td', {}, r.requestedBy), h('td', {}, h('span', { class: 'pill ' + r.status }, r.status), r.rejectReason ? h('div', { class: 'muted', style: 'font-size:12px;white-space:normal' }, r.rejectReason) : '', r.reference ? h('div', { class: 'muted', style: 'font-size:12px' }, r.reference) : ''),
        h('td', {}, r.status === 'Requested' && canApprove ? [h('button', { class: 'small', onclick: act(() => orProceed((x) => api('POST', `/payment-requests/${r.id}/approve`, x))) }, 'Approve'), ' ', h('button', { class: 'small danger', onclick: () => rejectForm(r) }, 'Decline'), ' '] : r.status === 'Requested' ? [h('span', { class: 'muted', style: 'font-size:13px' }, 'Waiting For The Owner'), ' '] : '', r.status === 'Approved' ? [h('button', { class: 'small primary', onclick: () => payForm(r) }, 'Record payment'), ' '] : '', ['Requested', 'Approved'].includes(r.status) && mayCancel(r) ? h('button', { class: 'small', onclick: act(() => api('DELETE', `/payment-requests/${r.id}`)) }, 'Cancel') : '')))))) : h('p', { class: 'muted' }, 'No payment requests yet. Request a payment from a project\'s Costs & Payables tab.')));

  const docForm = (v) => {
    const f = { cat: h('select', {}, ['W-9', 'COI', 'Exemption'].map((c) => h('option', { value: c }, c === 'COI' ? 'COI (certificate of insurance)' : c === 'Exemption' ? 'Workers comp exemption' : c))), file: h('input', { type: 'file', accept: '.pdf,.png,.jpg,.jpeg' }), url: h('input', { type: 'url', placeholder: 'or paste a link (https://…)' }), exp: h('input', { type: 'date' }) };
    f.cat.onchange = () => { f.exp.required = f.cat.value === 'COI'; };
    formModal(`Documents · ${v.name}`, [field('Document', f.cat), field('File', f.file, 'wide'), field('Link', f.url, 'wide'), field('Expires', f.exp), h('p', { class: 'muted wide' }, 'A COI needs an expiration date. Adding a new one replaces the old one on file.')], async () => { if (f.file.files[0]) await uploadFile(`/documents/upload?category=${encodeURIComponent(f.cat.value)}&subcontractorId=${v.id}${f.exp.value ? '&expiresOn=' + f.exp.value : ''}`, f.file.files[0]); else await api('POST', `/admin/subcontractors/${v.id}/documents`, { category: f.cat.value, url: f.url.value, expiresOn: f.exp.value || null }); render(); }, 'Save document');
  };
  // Verified = a W-9 and unexpired insurance (or exemption) on file, or verified by the owner. Only a verified subcontractor can be paid.
  const verifyCell = (v) => h('td', { style: 'white-space:normal;min-width:12rem' }, h('span', { class: 'pill ' + (v.verified ? 'Valid' : 'Expired'), title: v.blockers.join('; ') }, v.verified ? 'Verified' : 'Unverified'), v.override ? h('div', { class: 'muted', style: 'font-size:12px' }, 'Verified by the owner') : '',
    v.verified ? '' : h('ul', { style: 'margin:.3rem 0 0;padding-left:1.1rem;font-size:12px' }, v.blockers.map((b) => h('li', {}, b))));
  const docCell = (v, cat) => { const d = v.docs[cat]; return d ? h('span', {}, d.url ? h('a', { href: d.url, target: '_blank', rel: 'noopener' }, 'On file') : 'On file', d.expires ? ` · ${d.expires}` : '', ' ', h('button', { class: 'small danger', title: 'Remove', onclick: act(() => api('DELETE', `/admin/subcontractors/${v.id}/documents/${encodeURIComponent(cat)}`)) }, '×')) : h('span', { class: 'muted' }, '—'); };
  parts.push(h('div', { class: 'card' }, h('h2', {}, 'Subcontractor W-9 and insurance'), vendors.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, th('Subcontractor'), th('Verified'), th('Status'), th('W-9'), th('COI'), th('Exemption'), h('th', { title: 'The jobs this subcontractor works on, so you know which projects an expiring insurance affects. The documents themselves are kept in the subcontractor\'s own folder, not on these projects.' }, 'Jobs They Work On'), th(''))),
    h('tbody', {}, vendors.filter((v) => !v.archived).map((v) => h('tr', {}, h('td', {}, v.name, v.folderUrl ? h('div', {}, h('a', { href: v.folderUrl, target: '_blank', rel: 'noopener', style: 'font-size:12px' }, 'SharePoint Folder')) : ''), verifyCell(v), h('td', {}, h('span', { class: 'pill ' + v.status, title: v.reasons.join('; ') }, v.status), v.daysLeft != null && v.status !== 'Valid' ? h('span', { class: 'muted', style: 'margin-left:.4rem;font-size:12px' }, `${v.daysLeft} days`) : ''), h('td', {}, docCell(v, 'W-9')), h('td', {}, docCell(v, 'COI')), h('td', {}, docCell(v, 'Exemption')), h('td', { style: 'white-space:normal' }, v.activeProjects.join(', ') || '—'), h('td', {}, h('button', { class: 'small', onclick: () => docForm(v) }, 'Add / Update')))))) ) : h('p', { class: 'muted' }, 'No subcontractors yet. Add them in Admin.')));

  // Vendor balances: one fold per vendor (closed until opened) with its credit limit and current balance; inside, by project, payments,
  // receipts and the monthly statement. The line-by-line detail is a report (Reports, Vendor balances by project / Vendor payments).
  // Money owed to us: open invoices by GC with chasing, and how long each GC takes to pay.
  parts.push(moneyOwedCard(await api('GET', '/compliance/receivables').catch(() => null), err));
  const vb = await api('GET', '/compliance/vendor-balances').catch(() => null);
  parts.push(vendorBalancesCard(vb, err));
  // 1099 readiness: what each crew member and subcontractor was paid in a year, and whether the information for their 1099 is complete.
  const taxYear = state.taxYear || new Date().getFullYear(), tax = await api('GET', `/tax/1099?year=${taxYear}`), sup = isSuper();
  const taxSel = h('select', { onchange: (e) => { state.taxYear = Number(e.target.value); render(); } }, [taxYear + 1, taxYear, taxYear - 1, taxYear - 2, taxYear - 3].map((y) => h('option', { value: y }, y))); taxSel.value = taxYear;
  const taxLine = (a) => [a?.street, a?.city, [a?.state, a?.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const readyCount = tax.rows.filter((r) => r.over600 && !r.ready).length;
  parts.push(h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, '1099 Information'), h('div', { class: 'row' }, h('label', { style: 'margin:0' }, 'Year'), taxSel, h('a', { class: 'small', href: `/api/tax/1099/export?year=${taxYear}` }, 'Export For Excel'))),
    h('p', { class: 'muted' }, `Everyone who is paid as a 1099 (crew and subcontractors) needs a verified address and a W-9 whose address matches. The tax number stays on the W-9 file. ${readyCount ? `${readyCount} paid $600 or more but ${readyCount === 1 ? 'is' : 'are'} not ready.` : 'Everyone paid $600 or more is ready.'}${sup ? '' : ' Crew pay is shown to the owner only.'}`),
    tax.rows.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Payee', 'Type', 'Name On The W-9', 'Address On File'].map((t) => h('th', {}, t)), h('th', { class: 'n' }, 'Paid'), h('th', {}, '1099 Information'))),
      h('tbody', {}, tax.rows.map((r) => h('tr', {}, h('td', {}, r.name), h('td', {}, r.type), h('td', { style: 'white-space:normal' }, r.w9Name || h('span', { class: 'muted' }, '—'), r.nameNote ? h('div', { class: 'muted', style: 'font-size:12px' }, r.nameNote) : ''), h('td', { style: 'white-space:normal;min-width:14rem' }, r.addressLine || h('span', { class: 'muted' }, 'None'), r.w9Address ? h('div', { class: 'muted', style: 'font-size:12px' }, 'W-9: ' + taxLine(r.w9Address)) : ''),
        h('td', { class: 'n' }, r.paid == null ? h('span', { class: 'muted' }, '—') : usd(r.paid), r.over600 && r.paid != null ? '' : ''),
        h('td', { style: 'white-space:normal;min-width:14rem' }, h('span', { class: 'pill ' + (r.ready ? 'Valid' : 'Expired') }, r.ready ? 'Ready' : 'Not Ready'), r.ready ? '' : h('ul', { style: 'margin:.3rem 0 0;padding-left:1.1rem;font-size:12px' }, r.blockers.map((b) => h('li', {}, b))),
          r.addressChecked && r.w9 && ['Unread', 'Mismatch'].includes(r.addressMatch) ? h('button', { class: 'small', style: 'margin-top:.3rem', onclick: act(async () => { if (confirm(`Compare the address on the W-9 with ${r.addressLine}. Are they the same place?`)) await api('POST', `/admin/${r.type === 'Subcontractor' ? 'subcontractors' : 'employees'}/${r.id}/confirm-address`, {}); }) }, 'The W-9 Shows This Address') : '')))))) : h('p', { class: 'muted' }, 'Nobody was paid in that year.')));

  const ntoForm = (n) => { const f = { status: h('select', {}, ['Needed', 'Sent', 'Not Required'].map((s) => h('option', { value: s }, s))), first: h('input', { type: 'date', value: n.firstFurnishedSet ? n.firstFurnished : '' }), sent: h('input', { type: 'date', value: n.sentDate || '' }), method: h('input', { value: n.method || '' }) }; f.status.value = n.status;
    formModal(`Notice to Owner · ${n.project}`, [field('Status', f.status), field('First furnished', f.first), field('Date sent', f.sent), field('How sent', f.method)], async () => { await api('PUT', `/projects/${n.projectId}/nto`, { status: f.status.value, firstFurnished: f.first.value || null, sentDate: f.sent.value || null, method: f.method.value }); render(); }); };
  const yr = state.ntoYear || new Date().getFullYear(); const yearSel = h('select', { onchange: (e) => { state.ntoYear = Number(e.target.value); render(); } }, [yr + 1, yr, yr - 1, yr - 2].map((y) => h('option', { value: y }, y))); yearSel.value = yr;
  parts.push(h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, 'Notices to Owner'), h('div', { class: 'row' }, h('label', { style: 'margin:0' }, 'Year'), yearSel)), h('p', { class: 'muted' }, 'Each year starts fresh. Projects still open with an unsent notice roll forward automatically.'),
    ntos.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, th('Project'), th('GC'), th('Year'), th('First furnished'), th('Deadline'), th('Days left', 1), th('Status'), th(''))),
      h('tbody', {}, ntos.map((n) => h('tr', {}, h('td', {}, n.project, n.rolledOver ? h('span', { class: 'pill', style: 'margin-left:.5rem' }, 'Rolled over') : ''), h('td', {}, n.gc), h('td', {}, n.year), h('td', {}, n.firstFurnished || h('span', { class: 'muted' }, 'Not set')), h('td', {}, n.due || '—'), h('td', { class: 'n ' + (n.overdue ? 'neg' : '') }, n.status === 'Sent' ? '' : n.daysLeft ?? '—'), h('td', {}, h('span', { class: 'pill ' + (n.overdue ? 'Expired' : n.status === 'Sent' ? 'Paid' : 'Pending') }, n.overdue ? 'Overdue' : n.status)), h('td', {}, h('button', { class: 'small', onclick: () => ntoForm(n) }, 'Update'))))))) : h('p', { class: 'muted' }, 'No notices for this year.')));

  parts.push(h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, 'Email to subcontractors'), h('div', { class: 'row' }, h('button', { onclick: act(async () => { const r = await api('POST', '/compliance/scan', {}); notice(err, `Checked insurance and notices. ${r.notified} new alerts, ${r.emails} emails queued.`, 'ok'); }) }, 'Run expiry check now'), canApprove && h('button', { onclick: act(() => api('POST', '/outbox/send', {})) }, 'Send queued emails'))),
    outbox.connected ? '' : h('p', { class: 'err' }, 'Email is not connected yet. Insurance requests are queued here and will send as soon as a mail account (SMTP) is connected on the server.'),
    outbox.emails.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, th('To'), th('Subject'), th('Status'), th('When'), th(''))), h('tbody', {}, outbox.emails.map((m) => h('tr', {}, h('td', {}, m.to_email), h('td', {}, m.subject), h('td', {}, h('span', { class: 'pill ' + (m.status === 'Sent' ? 'Paid' : m.status === 'Failed' ? 'Expired' : 'Pending') }, m.status), m.error ? h('div', { class: 'muted', style: 'font-size:12px' }, m.error) : ''), h('td', {}, new Date(m.sent_at || m.created_at).toLocaleDateString()), h('td', {}, m.status === 'Failed' && canApprove ? h('button', { class: 'small', onclick: act(() => api('POST', `/outbox/${m.id}/retry`, {})) }, 'Retry') : '')))))) : h('p', { class: 'muted' }, 'Nothing queued.')));
  return shell('compliance', [h('h1', {}, 'Compliance & approvals'), err, ...parts]);
}


// ------------------------------------------------------------------ files, receipts, overhead, AI
async function uploadFile(path, file) {
  const res = await fetch('/api' + path, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(file.name) }, body: file });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Upload failed.');
  return data;
}
const DOC_CATS = ['Contract', 'Proposal', 'Approved CO', 'Client Invoice', 'Vendor Invoice', 'Receipt', 'Plans', 'Notice to Owner', 'Lien Waiver', 'Other'];
// A signed document (the completed PDF downloaded from DocuSign, or any signed PDF): the AI reads it and the project it belongs to is
// suggested with the reasons; the person confirms the project, type and name, and it is saved in that project's Documents and its
// SharePoint folder. Nothing is saved until Save is pressed.
async function signedDocModal() {
  const all = await api('GET', '/projects'), err = h('div'), body = h('div');
  const file = h('input', { type: 'file', accept: '.pdf,application/pdf' });
  const bg = modal('Add Signed Document', h('div', {}, h('p', { class: 'muted', style: 'margin-top:0' }, 'Download the completed PDF from DocuSign, then choose it here. It is read, the project it belongs to is suggested, and you confirm before it is saved in that project\'s Documents and SharePoint folder.'), file, err, body));
  let seq = 0;
  file.onchange = guard(err, async () => {
    const f = file.files[0]; if (!f) return; const mine = ++seq; body.replaceChildren(h('p', { class: 'muted' }, `Reading ${f.name}…`));
    let r; try { r = await uploadFile('/documents/signed/read', f); } catch (e) { if (mine === seq) throw e; return; }
    if (mine !== seq) return;   // another file was chosen meanwhile: only the newest one is shown
    if (r.duplicate) { body.replaceChildren(h('p', {}, `This file is already saved${r.duplicate.name ? ` as "${r.duplicate.name}"` : ''}${r.duplicate.project ? ` in ${r.duplicate.project}` : r.duplicate.lead ? ` on the lead ${r.duplicate.lead}` : ''}. Nothing was added.`), r.duplicate.projectId ? h('a', { href: `#/projects/${r.duplicate.projectId}/docs`, onclick: () => bg.remove() }, 'Open it') : ''); return; }
    const d = r.read, pick = h('select', {}, h('option', { value: '' }, 'Choose the project…'),
      r.matches.length ? h('optgroup', { label: 'Suggested' }, r.matches.map((m) => h('option', { value: m.projectId }, `${m.code ? m.code + ' · ' : ''}${m.name} · ${m.gc} (${Math.round(m.score * 100)}% match)`))) : '',
      h('optgroup', { label: 'All projects' }, all.filter((p) => !r.matches.some((m) => m.projectId === p.id)).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name)).map((p) => h('option', { value: p.id }, `${p.proposalId ? p.proposalId + ' · ' : ''}${p.name} · ${p.gc}${p.active ? '' : ' (inactive)'}`))));
    if (r.sure) pick.value = r.matches[0].projectId;
    const cat = h('select', {}, DOC_CATS.map((c) => h('option', { value: c }, c))), name = h('input', { value: r.name, style: 'width:100%' }); cat.value = r.category;
    const asContract = h('input', { type: 'checkbox', checked: true }), contractRow = h('label', { class: 'wide', style: 'text-transform:none;letter-spacing:0;font-size:14px;font-weight:400' }, asContract, ' This is the signed contract for the project (it becomes the project\'s contract file when it has none yet)');
    const showContract = () => { contractRow.style.display = cat.value === 'Contract' ? '' : 'none'; }; cat.onchange = showContract; showContract();
    const line = (l, v) => (v ? h('div', {}, h('span', { class: 'muted' }, l + ': '), v) : '');
    body.replaceChildren(h('div', { class: 'card', style: 'margin:.6rem 0;padding:.6rem .8rem' },
      line('Document', [d.title || d.kind, d.completed ? '' : ' (not every signature line is signed)'].join('')), line('Project on it', [d.projectName, d.client && d.client !== d.projectName ? d.client : ''].filter(Boolean).join(' · ')),
      line('GC', d.gc), line('Job address', [d.street, d.city, d.zip].filter(Boolean).join(', ')), line('Numbers on it', d.codes.join(', ')), line('Signed by', d.signers.join(', ')), line('Signed on', d.signedDate)),
      r.matches.length ? h('div', { style: 'font-size:14px;margin-bottom:.4rem' }, r.sure ? h('strong', {}, `Best match: ${r.matches[0].name}`) : h('strong', {}, 'More than one project could fit. Pick the right one.'), r.matches[0] ? h('span', { class: 'muted' }, ` (${r.matches[0].why.join(', ')})`) : '')
        : h('p', { class: 'err' }, 'No project matched what is on the document. Pick it from the list.'),
      h('div', { class: 'form' }, field('Project', pick, 'wide'), field('Type', cat), field('Save as', name, 'wide'), contractRow),
      h('div', { class: 'row', style: 'justify-content:flex-end;gap:.5rem;margin-top:.6rem' }, h('button', { type: 'button', onclick: () => bg.remove() }, 'Cancel'),
        h('button', { class: 'primary', type: 'button', onclick: guard(err, oneAtATime(async () => {
          if (mine !== seq || file.files[0] !== f) throw new Error('Another file was chosen. Check it, then save.');
          if (!pick.value) throw new Error('Choose the project it belongs to.'); const nm = name.value.trim() || r.name;
          await uploadFile(`/documents/upload?category=${encodeURIComponent(cat.value)}&projectId=${pick.value}&name=${encodeURIComponent(nm)}${cat.value === 'Contract' && asContract.checked ? '&contractFile=1' : ''}`, f);
          body.replaceChildren(h('p', {}, h('span', { class: 'pill Approved' }, 'Saved'), ` ${nm} is in ${pick.selectedOptions[0].textContent.split(' (')[0]}: its Documents and its SharePoint folder.`), h('a', { href: `#/projects/${pick.value}/docs`, onclick: () => bg.remove() }, 'Open the project documents'));
        })) }, 'Save To Project')));
  });
}
async function projectDocs(p, canEdit, reload) {
  const docs = await api('GET', `/documents?projectId=${p.project.id}`); const err = h('div');
  const es = await api('GET', `/projects/${p.project.id}/esign`).catch(() => ({ connected: false, envelopes: [] }));
  const day = (d) => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const signForm = (d) => {
    const row = () => ({ name: h('input', { placeholder: 'Full name' }), email: h('input', { type: 'email', placeholder: 'email@company.com' }) }), sg = [row(), row(), row()];
    const f = { cc: h('input', { type: 'email', placeholder: 'Optional' }), subject: h('input', { value: `Please sign: ${d.name.replace(/\.pdf$/i, '')} · ${p.project.name}`.slice(0, 100), maxlength: 100 }), msg: h('textarea', { rows: 3, placeholder: 'Optional note shown in the email' }) };
    formModal(`Send For Signature · ${d.name}`, [h('p', { class: 'muted wide' }, 'DocuSign emails each signer in order: the second one gets it after the first has signed. Each person places their own signature and date on the page. When everyone has signed, the signed PDF is saved in this list.'),
      ...sg.flatMap((r, i) => [field(i === 0 ? 'First signer' : i === 1 ? 'Second signer (optional)' : 'Third signer (optional)', r.name), field('Email', r.email)]),
      field('Send a copy to', f.cc), field('Email subject', f.subject), field('Message', f.msg, 'wide')], async () => {
      await api('POST', `/documents/${d.id}/esign`, { signers: sg.map((r) => ({ name: r.name.value, email: r.email.value })), cc: f.cc.value, subject: f.subject.value, message: f.msg.value }); reload();
    }, 'Send');
  };
  const signLines = (d) => es.envelopes.filter((e) => e.documentId === d.id).map((e) => h('div', { style: 'font-size:13px;margin-top:.15rem' }, h('span', { class: 'pill ' + (e.status === 'completed' ? 'Approved' : e.open ? 'Pending' : 'Rejected') }, e.statusLabel), ` sent ${day(e.sentAt)} to ${e.signers.map((x) => x.name).join(', ')}${e.completedAt ? ` · signed ${day(e.completedAt)}` : ''}${e.signedDocumentId ? ' · the signed copy is in this list' : ''} `,
    canEdit && e.open ? [h('button', { class: 'small', onclick: guard(err, async () => { await api('POST', `/esign/${e.id}/refresh`, {}); reload(); }) }, 'Check Now'), ' ', h('button', { class: 'small', onclick: guard(err, async () => { if (confirm('Cancel this signature request? The signers can no longer sign it.')) { await api('POST', `/esign/${e.id}/cancel`, {}); reload(); } }) }, 'Cancel Request')] : '', e.error ? h('div', { class: 'neg' }, e.error) : ''));
  const add = () => {
    const f = { cat: h('select', {}, DOC_CATS.map((c) => h('option', { value: c }, c))), name: h('input', { placeholder: 'Optional' }), file: h('input', { type: 'file', accept: '.pdf,.png,.jpg,.jpeg,.docx,.xlsx,.csv,.txt' }), url: h('input', { type: 'url', placeholder: 'or paste a OneDrive / iCloud link (https://…)' }) };
    formModal('Add a document', [field('Type', f.cat), field('Name', f.name), field('File', f.file, 'wide'), field('Link', f.url, 'wide')], async () => {
      if (f.file.files[0]) await uploadFile(`/documents/upload?category=${encodeURIComponent(f.cat.value)}&projectId=${p.project.id}&name=${encodeURIComponent(f.name.value)}`, f.file.files[0]);
      else if (f.url.value) await api('POST', '/documents', { category: f.cat.value, name: f.name.value, url: f.url.value, projectId: p.project.id });
      else throw new Error('Choose a file or paste a link.');
      reload();
    }, 'Add');
  };
  const th = (t) => h('th', {}, t);
  return h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, 'Project documents'), canEdit && h('button', { class: 'primary', onclick: add }, '+ Add document')), err,
    h('p', { class: 'muted', style: 'margin-top:0' }, 'Everything uploaded for this project is kept here for later review: its contract, change orders, receipts and invoices, and plans. The same file is never saved twice. Subcontractor W-9s, insurance and exemptions are not project documents: they are on the Compliance page and in each subcontractor\'s own folder under Subcontractors.'),
    docs.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, th('Type'), th('Name'), th('Added'), th('By'), th(''))), h('tbody', {}, docs.map((d) => h('tr', {}, h('td', {}, d.category), h('td', { style: 'white-space:normal' }, d.has_file ? h('a', { href: `/api/documents/${d.id}/file`, target: '_blank', rel: 'noopener' }, d.name) : h('a', { href: d.url, target: '_blank', rel: 'noopener' }, d.name), signLines(d)), h('td', {}, new Date(d.created_at).toLocaleDateString()), h('td', {}, d.uploaded_by || ''),
      h('td', {}, canEdit && es.connected && d.has_file && d.mime === 'application/pdf' && d.project_id === p.project.id ? [h('button', { class: 'small', title: 'Email this PDF to be signed through DocuSign', onclick: () => signForm(d) }, 'Send For Signature'), ' '] : '', d.has_file && hasFolderAccess() ? [h('button', { class: 'small', title: 'Save a copy into a folder on this computer', onclick: guard(err, oneAtATime(async () => { try { notice(err, 'Saved to ' + (await saveDocToFolder(d)), 'ok'); } catch (e) { throw folderError(e); } })) }, 'Save to my folder'), ' '] : '', canEdit ? [h('button', { class: 'small', onclick: () => { const f = { name: h('input', { value: d.name }), cat: h('select', {}, [...new Set([d.category, ...DOC_CATS])].map((c) => h('option', { value: c }, c))), exp: h('input', { type: 'date', value: d.expires_on ? String(d.expires_on).slice(0, 10) : '' }) }; f.cat.value = d.category; formModal('Edit document', [field('Name', f.name, 'wide'), field('Type', f.cat), field('Expires (optional)', f.exp)], async () => { await api('PUT', `/documents/${d.id}`, { name: f.name.value, category: f.cat.value, expiresOn: f.exp.value }); reload(); }, 'Save changes'); } }, 'Edit'), ' ', h('button', { class: 'small danger', onclick: guard(err, async () => { if (confirm(`Delete ${d.name}?`)) { await api('DELETE', `/documents/${d.id}`); reload(); } }) }, 'Delete')] : ''))))) ) : h('p', { class: 'muted' }, 'No documents yet. Add the signed contract, proposals, approved change orders, invoices and plans here.'));
}

// For a vendor typed in new: keep it for next time, or treat the purchase as a one-time one (kept on the invoice, out of the vendor dropdowns).
function vendorKeepChoice(select, newName) {
  const keep = h('input', { type: 'radio', name: 'vk' + Math.random().toString(36).slice(2), checked: true }), once = h('input', { type: 'radio', name: keep.name });
  const lab = (inp, text) => h('label', { style: 'display:flex;gap:.5rem;align-items:center;text-transform:none;letter-spacing:0;font-weight:400;font-size:14px;margin:.15rem 0' }, inp, text);
  const el = h('div', { class: 'wide' }, lab(keep, 'Save this vendor for future purchases'), lab(once, 'One-time purchase (do not add it to the vendor list)'));
  const show = () => { el.style.display = select.value ? 'none' : ''; }; select.addEventListener('change', show); show();
  return { el, save: () => (select.value ? undefined : keep.checked) };
}
const CATS_OVERHEAD = ['Tools', 'Insurance', 'Vehicles & fuel', 'Office', 'Software', 'Other'];
// Opens the Edit form of a vendor invoice or receipt from any list.
async function editVendorInvoice(id, done) {
  const [inv, projects, suppliers] = await Promise.all([api('GET', `/supplier-invoices/${id}`), api('GET', '/trade-options'), api('GET', '/admin/suppliers')]);
  receiptReview({ edit: inv }, { projects, suppliers: suppliers.filter((s) => !s.archived || s.id === inv.supplierId) }, done);
}
// Also the Edit form of a saved vendor invoice or receipt (res.edit): the same fields, filled in, with its lines as saved (tax already in them).
function receiptReview(res, opts, done) {
  const ed = res.edit || null;
  const parsed = ed ? { merchant: '', number: ed.reference, date: ed.date || todayStr(), tax: ed.tax, paid: false, lines: ed.lines, warnings: [] } : res.parsed || { merchant: '', number: '', date: todayStr(), tax: 0, paid: false, lines: [{ description: '', amount: '', kind: 'Materials' }], warnings: [] };
  const sup = h('select', {}, h('option', { value: '' }, 'Type a new vendor →'), opts.suppliers.filter((s) => !s.one_time || (ed && s.id === ed.supplierId)).map((s) => h('option', { value: s.id }, s.name)));
  if (ed && ![...sup.options].some((o) => o.value === ed.supplierId)) sup.append(h('option', { value: ed.supplierId }, ed.supplier)); if (ed) sup.value = ed.supplierId; else if (res.supplierId) sup.value = res.supplierId;
  const newSup = h('input', { value: res.supplierId ? '' : parsed.merchant || '', placeholder: 'New vendor name' });
  const keepVendor = vendorKeepChoice(sup, newSup);
  const f = { ref: h('input', { value: parsed.number || '' }), date: h('input', { type: 'date', value: parsed.date || todayStr() }), tax: num(parsed.tax || 0), paid: h('input', { type: 'checkbox' }) }; f.paid.checked = !!parsed.paid;
  const lines = h('div'); const targets = () => [h('option', { value: '' }, 'Where does it go…'), ...opts.projects.map((p) => h('option', { value: 'p:' + p.id }, p.name)), ...CATS_OVERHEAD.map((c) => h('option', { value: 'o:' + c }, `Company overhead · ${c}`)), h('option', { value: 'o:Personal' }, 'Personal · not a company cost')];
  const addLine = (l) => {
    const desc = h('input', { value: l.description || '', placeholder: 'Item' }), amt = num(l.amount ?? '', { placeholder: 'Amount' }), kind = h('select', {}, ['Materials', 'Tools', 'Equipment', 'Other'].map((k) => h('option', { value: k }, k))), where = h('select', {}, targets()), trade = h('select', { disabled: true }, h('option', { value: '' }, 'Trade'));
    kind.value = l.kind || 'Materials'; if (res.suggestedProjectId) where.value = 'p:' + res.suggestedProjectId;
    // an edited line goes back where it was saved (a project that is no longer active, or an overhead category, is still offered)
    if (l.projectId) { if (!opts.projects.some((x) => x.id === l.projectId)) opts.projects.push({ id: l.projectId, name: l.project || 'Project', trades: l.projectTradeId ? [{ id: l.projectTradeId, name: l.trade || 'Trade' }] : [] }); if (![...where.options].some((o) => o.value === 'p:' + l.projectId)) where.append(h('option', { value: 'p:' + l.projectId }, l.project || 'Project')); where.value = 'p:' + l.projectId; }
    else if (l.overhead) { if (![...where.options].some((o) => o.value === 'o:' + l.overhead)) where.append(h('option', { value: 'o:' + l.overhead }, `Company overhead · ${l.overhead}`)); where.value = 'o:' + l.overhead; }
    const fill = () => { const pr = where.value.startsWith('p:') ? opts.projects.find((x) => x.id === where.value.slice(2)) : null; trade.replaceChildren(h('option', { value: '' }, pr ? 'Project-level' : 'Trade'), ...(pr ? pr.trades.map((t) => h('option', { value: t.id }, t.name)) : [])); trade.disabled = !pr; };
    where.onchange = fill; fill(); if (l.projectTradeId) trade.value = l.projectTradeId;
    const row = h('div', { style: 'display:grid;grid-template-columns:2fr 90px 110px 1.6fr 1.2fr auto;gap:.4rem;margin-bottom:.4rem' }, desc, amt, kind, where, trade, h('button', { class: 'small', type: 'button', onclick: () => row.remove() }, '×'));
    row._get = () => ({ description: desc.value, amount: amt.value, itemKind: kind.value, projectId: where.value.startsWith('p:') ? where.value.slice(2) : null, projectTradeId: trade.value || null, overheadCategory: where.value.startsWith('o:') ? where.value.slice(2) : null });
    lines.append(row);
  };
  parsed.lines.forEach(addLine);
  const rTrack = trackingField(), desc = h('input', { value: ed?.description || '', placeholder: 'What was bought' });
  const warn = (parsed.warnings || []).concat(res.aiError ? [res.aiError] : []);
  if (ed) {
    const payRow = (pm) => { if (pm.fromVendorPayment) { const row = h('div', { class: 'muted', style: 'margin-bottom:.3rem;font-size:13px' }, `${day(pm.date)} · ${usd(pm.amount)} · from a payment to the vendor (change it in Compliance, Vendor Balances)`); row._get = () => null; return row; }
      const d = h('input', { type: 'date', value: pm.date ? String(pm.date).slice(0, 10) : todayStr() }), a = num(pm.amount); const row = h('div', { style: 'display:grid;grid-template-columns:minmax(150px,200px) minmax(110px,150px) auto;gap:.4rem;margin-bottom:.3rem;justify-content:start' }, d, a, h('button', { class: 'small', type: 'button', onclick: () => row.remove() }, '×')); row._get = () => ({ id: pm.id || undefined, date: d.value, amount: a.value }); return row; };
    const pays = h('div', {}, (ed.payments || []).map(payRow));
    return formModal(`Edit ${ed.supplier}${ed.reference ? ' · ' + ed.reference : ''}`, [
      field('Vendor', sup), field('…or new vendor', newSup), keepVendor.el, field('Receipt / invoice #', f.ref), field('Date', f.date), field('Tax (already in the line amounts)', f.tax),
      field('Description Of The Purchase', desc, 'wide'), field('Payments (the total of them cannot be more than the invoice)', h('div', {}, pays, h('button', { class: 'small', type: 'button', onclick: () => pays.append(payRow({ date: todayStr(), amount: '' })) }, '+ Payment')), 'wide'),
      h('p', { class: 'muted wide', style: 'margin:0;font-size:13px' }, 'Tracking numbers are on the Tracking button.'),
      field('Lines: what it was, and where it goes (amounts include tax)', h('div', {}, lines, h('button', { class: 'small', type: 'button', onclick: () => addLine({}) }, '+ Add line')), 'wide')],
    async () => { await api('PUT', `/supplier-invoices/${ed.id}`, { supplierId: sup.value || undefined, supplierName: newSup.value, saveVendor: keepVendor.save(), reference: f.ref.value, date: f.date.value, tax: f.tax.value, description: desc.value, payments: [...pays.children].map((r) => r._get()).filter(Boolean), lines: [...lines.children].map((r) => r._get()) }); done(); }, 'Save changes');
  }
  formModal(res.parsed ? 'Review receipt' : 'Enter receipt', [
    ...(warn.length ? [h('div', { class: 'err wide' }, warn.map((w) => h('div', {}, w)))] : []),
    field('Vendor', sup), field('…or new vendor', newSup), keepVendor.el, field('Receipt / invoice #', f.ref), field('Date', f.date), field('Tax', f.tax), field('', h('label', { style: 'text-transform:none;letter-spacing:0;font-size:15px;font-weight:400' }, f.paid, ' Paid at purchase')),
    field('Tracking Numbers', rTrack, 'wide'),
    field('Lines: what it was, and where it goes (tax is shared across the lines)', h('div', {}, lines, h('button', { class: 'small', type: 'button', onclick: () => addLine({}) }, '+ Add line')), 'wide')],
  async () => { const made = await api('POST', '/receipts', { supplierId: sup.value || undefined, supplierName: newSup.value, saveVendor: keepVendor.save(), reference: f.ref.value, date: f.date.value, tax: f.tax.value, paid: f.paid.checked, documentId: res.documentId, source: res.parsed ? 'AI' : 'Manual', total: parsed.total ?? undefined, lines: [...lines.children].map((r) => r._get()) }); await addTracking({ supplierInvoiceId: made.id }, rTrack.value); done(); }, 'Save receipt');
}
async function receiptsView() {
  const [list, opts, use] = await Promise.all([api('GET', '/receipts'), Promise.all([api('GET', '/trade-options'), api('GET', '/admin/suppliers')]).then(([projects, suppliers]) => ({ projects, suppliers: suppliers.filter((s) => !s.archived) })), api('GET', '/ai/usage')]);
  const err = h('div'); const file = h('input', { type: 'file', accept: '.pdf,.png,.jpg,.jpeg', style: 'display:none', onchange: guard(err, async () => { const f = file.files[0]; if (!f) return; notice(err, 'Reading the receipt…', 'ok'); const res = await uploadFile('/receipts/parse', f); notice(err, ''); receiptReview(res, opts, render); file.value = ''; }) });
  const th = (t, n) => h('th', { class: n ? 'n' : '' }, t);
  return shell('projects', [h('div', { class: 'row spread' }, h('h1', {}, 'Receipts & Supplier Invoices'), h('div', { class: 'row' }, file, h('button', { class: 'primary', onclick: () => file.click() }, 'Upload receipt or invoice'), h('button', { onclick: () => receiptReview({ parsed: null }, opts, render) }, 'Enter by hand'))),
    projectsTabs('receipts'),
    h('p', { class: 'sub' }, use.connected ? 'Upload a Home Depot (or any) receipt or invoice. It is read for you, then you choose the project and trade for each line, or send tools to company overhead. Nothing posts until you save.' : 'AI reading is not connected yet, so receipts are entered by hand. Uploaded files are still saved.'), err,
    h('div', { class: 'card' }, list.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, th('Date'), th('Vendor'), th('Invoice #'), th('Where it went'), th('Total', 1), th('Paid', 1), th(''))),
      h('tbody', {}, list.map((r) => h('tr', {}, h('td', {}, r.invoice_date || '—'), h('td', {}, r.supplier, r.source === 'AI' ? h('span', { class: 'pill', style: 'margin-left:.4rem' }, 'Read by AI') : ''), h('td', {}, r.reference.startsWith('NO-NUMBER') ? '—' : r.reference),
        h('td', { style: 'white-space:normal' }, (r.lines || []).map((l) => `${l.description || l.kind || 'Item'} → ${l.overhead ? 'Overhead: ' + l.overhead : l.project + (l.trade ? ' / ' + l.trade : '')} ${usd(l.amount)}`).join('  ·  ')), h('td', { class: 'n' }, usd(r.total)), h('td', { class: 'n' }, usd(r.paid)),
        h('td', {}, r.document_id ? h('a', { href: `/api/documents/${r.document_id}/file`, target: '_blank', rel: 'noopener' }, 'Receipt') : '', ' ', h('button', { class: 'small', onclick: guard(err, () => editVendorInvoice(r.id, render)) }, 'Edit'), ' ', h('button', { class: 'small ' + trackClass(r.shipments, r.shipments_delivered), title: trackTitle(r.shipments, r.shipments_delivered), onclick: guard(err, () => trackingModal(r.id, `${r.supplier} ${r.reference.startsWith('NO-NUMBER') ? '' : r.reference}`.trim(), render)) }, r.shipments ? `Tracking (${r.shipments})` : 'Tracking'), ' ', h('button', { class: 'small danger', onclick: guard(err, async () => { if (confirm(`Delete ${r.supplier} ${r.reference}?`)) { await api('DELETE', `/supplier-invoices/${r.id}`); render(); } }) }, 'Delete'))))))) : h('p', { class: 'muted' }, 'No receipts yet.'))]);
}
async function overheadCard() {
  const o = await api('GET', '/overhead'); const err = h('div'); const th = (t, n) => h('th', { class: n ? 'n' : '' }, t); const sup = isSuper();
  const form = (it) => { const f = { name: h('input', { value: it?.name ?? '', placeholder: 'Insurance, office, software…' }), kind: h('select', {}, [['percent_of_revenue', 'Percent of revenue'], ['fixed_annual', 'Fixed amount per year']].map(([v, l]) => h('option', { value: v }, l))), value: num(it?.value ?? '', { step: '0.01' }), policy: h('input', { type: 'date', value: it?.policy_date ?? '' }) }; if (it) f.kind.value = it.kind;
    formModal(it ? `Edit ${it.name}` : 'Add overhead', [field('Name', f.name), field('How it is figured', f.kind), field('Percent (e.g. 2.5) or yearly $', f.value), field('Policy date (start / renewal)', f.policy), h('p', { class: 'muted wide' }, 'With a policy date, this cost is shared only by the contracts logged during that policy year, weighted by revenue. The more contracts and revenue in the year, the lower its effect on each one. Leave it blank to share across active projects.')], async () => { await api(it ? 'PUT' : 'POST', `/overhead${it ? '/' + it.id : ''}`, { name: f.name.value, kind: f.kind.value, value: f.value.value, policyDate: f.policy.value || null }); render(); }); };
  const basis = h('select', { disabled: !sup, onchange: guard(err, async (e) => { await api('PUT', '/settings/overhead', { basis: e.target.value }); render(); }) }, [['contract', 'Contract value'], ['billed', 'Billed to date']].map(([v, l]) => h('option', { value: v }, l))); basis.value = o.basis;
  return h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, 'Company overhead'), sup && h('button', { class: 'primary', onclick: () => form(null) }, '+ Add overhead')), err,
    h('p', { class: 'muted' }, 'Overhead is spread across active projects by revenue so every project shows profit after its share. Set a percent (like insurance) or a yearly amount.'),
    o.items.length ? h('table', {}, h('thead', {}, h('tr', {}, th('Item'), th('Method'), th('Value', 1), th('Policy year'), th('Effect'), th('Counts'), sup && th(''))), h('tbody', {}, o.items.map((it) => h('tr', { class: it.active ? '' : 'muted' }, h('td', {}, it.name), h('td', {}, it.kind === 'percent_of_revenue' ? 'Percent of revenue' : 'Fixed per year'), h('td', { class: 'n' }, it.kind === 'percent_of_revenue' ? `${Number(it.value)}%` : usd(Number(it.value))), h('td', {}, it.policy_date ? `from ${it.policy_date}` : 'All active'), h('td', {}, (() => { const l = o.allocation.lines.find((x) => x.name === it.name); return l && l.effectivePct != null ? `${l.effectivePct}% over ${l.contracts} contract${l.contracts === 1 ? '' : 's'}` : '—'; })()), h('td', {}, it.active ? 'Yes' : 'Paused'),
      sup && h('td', {}, h('button', { class: 'small', onclick: () => form(it) }, 'Edit'), ' ', h('button', { class: 'small', onclick: guard(err, async () => { await api('PUT', `/overhead/${it.id}`, { active: !it.active }); render(); }) }, it.active ? 'Pause' : 'Resume'), ' ', h('button', { class: 'small danger', onclick: guard(err, async () => { if (confirm(`Delete ${it.name}?`)) { await api('DELETE', `/overhead/${it.id}`); render(); } }) }, 'Delete'))))) ) : h('p', { class: 'muted' }, 'No overhead items yet.'),
    h('div', { class: 'row', style: 'margin:1rem 0 .5rem' }, h('label', { style: 'margin:0' }, 'Spread by'), basis),
    o.allocation.byProject.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, th('Project'), th('GC'), th('Revenue', 1), th('Overhead share', 1), th('Profit', 1), th('After overhead', 1))), h('tbody', {}, o.allocation.byProject.map((r) => h('tr', {}, h('td', {}, r.name), h('td', {}, r.gc), h('td', { class: 'n' }, usd(r.revenue)), h('td', { class: 'n' }, usd(r.overhead)), h('td', { class: 'n ' + cls(r.projectedProfit) }, usd(r.projectedProfit)), h('td', { class: 'n ' + cls(r.profitAfterOverhead) }, usd(r.profitAfterOverhead))))),
      h('tfoot', {}, h('tr', { class: 'total' }, h('td', { colspan: 3 }, 'Total'), h('td', { class: 'n' }, usd(o.allocation.total)), h('td', {}), h('td', {}))))) : '',
    o.actualSpendThisYear.length ? h('p', { class: 'muted', style: 'margin-top:.8rem' }, 'Overhead actually bought this year (from receipts): ' + o.actualSpendThisYear.map((x) => `${x.category} ${usd(x.amount)}`).join(' · ')) : '');
}
async function aiCard() {
  const u = await api('GET', '/ai/usage');
  return h('div', { class: 'card' }, h('h2', {}, 'AI reading (receipts, invoices, plans)'),
    h('p', { class: u.connected ? 'ok' : 'err' }, u.connected ? 'Connected.' : 'Not connected. Add the ANTHROPIC_API_KEY on the server to turn on reading. Everything still works by hand.'),
    h('div', { class: 'grid kpis' }, h('div', { class: 'kpi' }, h('div', { class: 'l' }, 'Used this month'), h('div', { class: 'v' }, u.tokens.toLocaleString())), h('div', { class: 'kpi' }, h('div', { class: 'l' }, 'Documents read'), h('div', { class: 'v' }, u.calls))),
    h('p', { class: 'muted', style: 'font-size:13px;margin-top:.6rem' }, 'There is no monthly limit on AI use.'));
}

// Super Admin: is the shared SharePoint folder connection working?
let qbFilter = 'New';
async function googleSigninCard() {
  const o = await api('GET', '/auth/options'), err = h('div'); const here = location.origin + '/api/auth/google/callback';
  const copy = (text) => h('button', { class: 'small', onclick: guard(err, async () => { await navigator.clipboard.writeText(text); notice(err, 'Copied. Paste it into the Google Cloud console exactly as it is.', 'ok'); }) }, 'Copy');
  return h('div', { class: 'card' }, h('h2', {}, 'Sign in with Google'), err,
    h('p', { class: 'muted' }, `People sign in with their @${o.domain} Google account instead of a password. They still need a login here (Admin → Company → Users & access) with their access chosen; Google only proves who they are. A password still works at the email and password form for someone who cannot use Google; the owner sets it in Users & Access. Reset links by email are switched off.`),
    o.redirectUri ? h('div', {}, h('label', {}, 'Redirect address to add in the Google Cloud console'), h('div', { class: 'row' }, h('input', { readonly: true, value: o.redirectUri, style: 'flex:1;min-width:20rem', onfocus: (e) => e.target.select() }), copy(o.redirectUri)),
      o.redirectUri !== here ? h('p', { class: 'err' }, `This page is open at ${location.origin}, but the server will use ${new URL(o.redirectUri).origin}. Set PUBLIC_URL on Render to ${location.origin} and redeploy.`) : '',
      h('p', { class: 'muted', style: 'font-size:13px' }, 'Where: console.cloud.google.com → the project you made for Gmail → APIs & Services → Credentials → your OAuth client → Authorized redirect URIs → Add URI → Save.')) : h('p', { class: 'err' }, 'The server does not know its own address (PUBLIC_URL).'),
    h('p', { class: o.google ? 'ok' : 'err' }, o.google ? `Ready: the "Sign in with Google" button is on the sign-in page for @${o.domain} accounts.` : 'The Google keys are not on the server yet (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET).'));
}
// Going live: what to change at Intuit and on Render (only the owner can), then clearing the test figures read from the sandbox company.
function qboGoLive(s, err) {
  const t = s.testData || {}, sandbox = s.environment === 'sandbox', step = (n, body) => h('li', { style: 'margin:.35rem 0' }, body);
  const clear = () => formModal('Clear QuickBooks Test Data', [h('p', { class: 'wide' }, `This permanently removes everything that came from the QuickBooks test company: ${t.invoices} invoice${t.invoices === 1 ? '' : 's'} (with their ${t.payments} payment${t.payments === 1 ? '' : 's'}), ${t.costs} cost${t.costs === 1 ? '' : 's'}, and ${t.waiting} row${t.waiting === 1 ? '' : 's'} waiting for review. Projects, vendors, subcontractors and everything you typed in yourself stay.`), field('Type CLEAR to confirm', (clear.box = h('input', { autocomplete: 'off' })), 'wide')],
    async () => { await api('POST', '/quickbooks/clear-test-data', { confirm: clear.box.value }); render(); }, 'Clear Test Data');
  return h('details', { class: 'card', style: 'margin-top:.8rem', open: !t.wentLive || !!t.leftover?.total }, h('summary', { style: 'cursor:pointer;font-weight:600' }, 'Go Live With Your Real Company'),
    h('ol', { style: 'padding-left:1.2rem' },
      step(1, ['At developer.intuit.com open your app, then ', h('b', {}, 'Production Settings'), ' (Intuit asks for the app details, your privacy and terms links, and a short questionnaire). When it is approved you get a ', h('b', {}, 'Production'), ' Client ID and Client Secret. Add the redirect address shown above under the ', h('b', {}, 'Production'), ' Redirect URIs.']),
      step(2, ['On Render, open the service, then ', h('b', {}, 'Environment'), '. Replace ', h('code', {}, 'QBO_CLIENT_ID'), ' and ', h('code', {}, 'QBO_CLIENT_SECRET'), ' with the Production values, ', h('b', {}, 'delete'), ' ', h('code', {}, 'QBO_ENVIRONMENT'), ' (or set it to ', h('code', {}, 'production'), '), and save. Render redeploys.']),
      step(3, ['Back here: press ', h('b', {}, 'Disconnect'), ' on the test connection, then ', h('b', {}, 'Clear test data'), ' below.']),
      step(4, ['Press ', h('b', {}, 'Connect QuickBooks'), ', sign in and choose your real company. Set the start date, and keep automatic logging off until you have looked over the first batch.'])),
    h('label', {}, 'What to type in Intuit\'s app form'), h('table', {}, h('tbody', {}, [['End-user license agreement URL', location.origin + '/terms'], ['Privacy policy URL', location.origin + '/privacy'], ['Host domain', location.host], ['Launch URL', location.origin + '/'], ['Disconnect URL', location.origin + '/#/quickbooks'], ['Connect / reconnect URL', location.origin + '/#/quickbooks']].map(([l, v]) => h('tr', {}, h('td', {}, l), h('td', {}, h('input', { readonly: true, value: v, style: 'width:100%;min-width:16rem', onfocus: (e) => e.target.select() })))))),
    h('p', { class: 'muted', style: 'font-size:13px' }, 'Where the app is hosted: United States. The server has no fixed IP address, so leave the IP box empty.'),
    t.leftover?.total ? h('div', { class: 'card', style: 'border-color:var(--red,#b42318)' }, h('p', {}, h('b', {}, `${t.leftover.invoices} invoices and ${t.leftover.costs} costs were read before you connected the real company.`), ' They are test rows from the sandbox. Removing them also removes anything imported from them, then the next sync reads only your real company.'),
      h('button', { class: 'danger', onclick: () => formModal('Remove Leftover Test Rows', [h('p', { class: 'wide' }, `This removes ${t.leftover.invoices} invoices and ${t.leftover.costs} costs that came from the test company, and anything imported from them. Rows read from your real company stay.`), field('Type CLEAR to confirm', (clear.box2 = h('input', { autocomplete: 'off' })), 'wide')], async () => { await api('POST', '/quickbooks/clear-leftover', { confirm: clear.box2.value }); render(); }, 'Remove Test Rows') }, 'Remove Leftover Test Rows')) : '',
    sandbox ? h('p', { class: 'muted', style: 'font-size:13px' }, 'The server is still on the sandbox, so everything here is test data.') : h('p', { class: 'ok', style: 'font-size:13px' }, 'The server is on your live QuickBooks keys.'),
    t.total ? h('div', { class: 'row' }, h('span', {}, `${t.invoices} invoices, ${t.costs} costs and ${t.waiting} waiting rows came from QuickBooks.`), t.allowed ? h('button', { class: 'danger', onclick: clear }, 'Clear Test Data') : h('span', { class: 'muted' }, t.why))
      : h('p', { class: 'muted', style: 'font-size:13px' }, 'No QuickBooks data is stored right now.'));
}
async function quickbooksCard() {
  const s = await api('GET', '/quickbooks/status'), err = h('div'); const live = s.connected && s.connectedEnvironment === s.environment; const rows = live ? await api('GET', '/quickbooks/invoices?status=' + qbFilter + (qbSearch ? '&search=' + encodeURIComponent(qbSearch) : '')) : []; const here = location.origin + '/api/quickbooks/callback';
  const copy = (text) => h('button', { class: 'small', onclick: guard(err, async () => { await navigator.clipboard.writeText(text); notice(err, 'Copied. Paste it into the Intuit developer site exactly as it is.', 'ok'); }) }, 'Copy');
  return h('div', { class: 'card' }, h('h2', {}, 'QuickBooks (invoices and expenses)'), err,
    h('p', { class: 'muted' }, 'Set up once at developer.intuit.com: create an app for "QuickBooks Online and Payments" with the accounting scope, and add the redirect address below to its Redirect URIs. Then add the app\'s Client ID and Client Secret on Render as QBO_CLIENT_ID and QBO_CLIENT_SECRET.'),
    s.redirectUri ? h('div', {}, h('label', {}, 'Redirect address to give Intuit'), h('div', { class: 'row' }, h('input', { readonly: true, value: s.redirectUri, style: 'flex:1;min-width:20rem', onfocus: (e) => e.target.select() }), copy(s.redirectUri)),
      s.redirectUri !== here ? h('p', { class: 'err' }, `This page is open at ${location.origin}, but the server will use ${new URL(s.redirectUri).origin}. Intuit must get the address you actually sign in with. If they differ, set PUBLIC_URL on Render to ${location.origin} and redeploy, then reload this page.`) : h('p', { class: 'ok' }, 'This matches the address you are using now.'))
      : h('p', { class: 'err' }, s.problem || 'The server does not know its own address.'),
    !s.configured ? h('p', { class: 'muted' }, 'Keys not added yet: ' + s.needs.join(', ') + '.')
      : s.connected ? h('div', {}, h('p', { class: 'muted', style: 'font-size:13px' }, s.environment === 'sandbox' ? 'Render setting QBO_ENVIRONMENT: ' + JSON.stringify(s.environmentSetting) + ' (sandbox / test company).' : 'Live QuickBooks. QBO_ENVIRONMENT is not set on Render, which is correct for a real company.'), h('p', { class: 'ok' }, `Talking to ${s.apiHost}. Connected to ${s.company || 'company ' + s.realmId} (${s.connectedEnvironment === 'sandbox' ? 'sandbox test company, not your real books' : 'live company'}). Connected ${new Date(s.connectedAt).toLocaleString()}.`),
          s.connectedEnvironment !== s.environment ? h('p', { class: 'err' }, `The server is set to ${s.environment} but this connection is ${s.connectedEnvironment}. Disconnect and connect again.`) : '',
          h('div', { class: 'row' }, h('button', { onclick: guard(err, async () => { if (confirm('Disconnect QuickBooks? Anything already imported stays.')) { await api('DELETE', '/quickbooks'); render(); } }) }, 'Disconnect')),
          live ? qboInvoices(s, rows, err) : '')
      : h('div', {}, h('p', { class: 'muted' }, `Keys found. The server is set to talk to Intuit's ${s.environment === 'sandbox' ? 'SANDBOX (test companies only)' : 'LIVE (real companies only)'} servers (${s.apiHost}). Press Connect, sign in to QuickBooks and choose the company.`), h('p', { class: 'muted', style: 'font-size:13px' }, s.environment === 'sandbox' ? 'Render setting QBO_ENVIRONMENT: ' + JSON.stringify(s.environmentSetting) + ' (sandbox / test company).' : 'Live QuickBooks. QBO_ENVIRONMENT is not set on Render, which is correct for a real company.'),
          h('div', { class: 'row' }, h('button', { class: 'primary', onclick: guard(err, async () => { location.href = (await api('GET', '/quickbooks/connect')).url; }) }, 'Connect QuickBooks'))),
    qboGoLive(s, err));
}
// QuickBooks invoices waiting for review, and the review screen. Importing only happens when a person presses Import (or when a match is
// strong enough and automatic logging is on).
let qbSearch = '';
function qboInvoices(s, rows, err) {
  const counts = s.counts || {}, last = s.lastSync, cfg = s.settings || {};
  const unmatched = rows.filter((r) => r.status === 'New' && !r.project && !r.suggestedProjectId).length;
  const sync = h('button', { class: 'primary', onclick: guard(err, async () => { notice(err, 'Reading QuickBooks…', 'ok'); const r = await api('POST', '/quickbooks/sync', {}); notice(err, `Done. ${r.added} new invoice${r.added === 1 ? '' : 's'}${r.auto ? `, ${r.auto} logged automatically` : ''}${r.needLook ? `, ${r.needLook} matched but need a look` : ''}, ${r.autoPaid} payment${r.autoPaid === 1 ? '' : 's'} added to imported invoices${r.changed ? ', ' + r.changed + ' changed in QuickBooks' : ''}.`, 'ok'); render(); }) }, 'Sync from QuickBooks');
  const pick = h('select', { onchange: () => { qbFilter = pick.value; render(); } }, ['New', 'Changed', 'Imported', 'Ignored', 'All'].map((k) => h('option', { value: k }, k + (counts[k] ? ` (${counts[k]})` : '')))); pick.value = qbFilter;
  const start = h('input', { type: 'date', value: cfg.startDate || '' }), auto = h('input', { type: 'checkbox' }); auto.checked = cfg.autoImport !== false;
  const saveCfg = guard(err, async () => { await api('PUT', '/quickbooks/settings', { startDate: start.value, autoImport: auto.checked }); notice(err, 'Saved. The next sync reads from that date.', 'ok'); render(); });
  const find = h('input', { type: 'search', placeholder: 'Search number, customer or memo…', value: qbSearch, style: 'min-width:min(22rem,100%)', onkeydown: (e) => { if (e.key === 'Enter') { qbSearch = find.value; render(); } } });
  const table = rows.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Invoice', 'Date', 'QuickBooks customer', 'Total', 'Project', 'Status'].map((t, i) => h('th', { class: i === 3 ? 'n' : '' }, t)), h('th'))),
    h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, r.number || r.qbId), h('td', {}, r.date || ''), h('td', {}, r.customer || ''), h('td', { class: 'n' }, usd(r.total)),
      h('td', {}, r.project || (r.suggestedProjectId ? h('span', { class: 'muted', title: r.suggestedBy || '' }, 'Suggested (' + (r.suggestedBy || 'match') + ')') : h('span', { class: 'muted' }, 'Not matched'))),
      h('td', {}, h('span', { class: 'pill ' + (r.status === 'Imported' ? 'Approved' : r.status === 'Changed' ? 'Rejected' : r.status === 'Ignored' ? '' : 'Pending'), title: r.message || '' }, r.status), r.message ? h('div', { class: r.status === 'New' ? 'err' : 'muted', style: 'font-size:12px;max-width:20rem;padding:.25rem .5rem;margin:.2rem 0 0' }, r.message) : ''),
      h('td', {}, r.status === 'New' ? [h('button', { class: 'small primary', onclick: () => qboReview(r) }, 'Review and import'), ' ', h('button', { class: 'small', onclick: guard(err, async () => { await api('POST', `/quickbooks/invoices/${r.id}/ignore`, {}); render(); }) }, 'Ignore')]
        : r.status === 'Ignored' ? h('button', { class: 'small', onclick: guard(err, async () => { await api('POST', `/quickbooks/invoices/${r.id}/restore`, {}); render(); }) }, 'Restore')
        // imported, then changed in QuickBooks (or imported wrong): take it off the project, read it again, and review it like a new one
        : h('button', { class: 'small' + (r.status === 'Changed' ? ' primary' : ''), title: 'Takes this invoice off the project, reads it from QuickBooks again, and opens it for review so it can be imported again.', onclick: guard(err, async () => {
            if (!confirm(`Update invoice ${r.number || r.qbId} from QuickBooks?\n\nIts billing is taken off ${r.project || 'the project'} now, and it comes back to the review list as it is in QuickBooks today. Payments from QuickBooks are added again when you import it.`)) return;
            const out = await api('POST', `/quickbooks/invoices/${r.id}/reopen`, {}); qbFilter = 'New'; qbSearch = '';
            const fresh = (await api('GET', '/quickbooks/invoices?status=New')).find((x) => x.id === r.id); await render();
            if (!out.refreshed) alert('QuickBooks could not be reached, so the invoice still shows as it was. Press Sync From QuickBooks, then review it.'); else if (fresh) qboReview(fresh);
          }) }, 'Update From QuickBooks')))))))
    : h('p', { class: 'muted' }, qbSearch ? 'No invoice matches that search.' : qbFilter === 'New' ? 'Nothing waiting. Press Sync from QuickBooks to look for new invoices.' : 'Nothing here.');
  return h('div', { style: 'margin-top:1.2rem;border-top:1px solid var(--line);padding-top:1rem' }, h('div', { class: 'row spread' }, h('h3', { style: 'margin:0' }, 'Client Invoices From QuickBooks (We Billed Them)'), h('div', { class: 'row' }, pick, sync)),
    h('p', { class: 'muted', style: 'font-size:13px' }, (last ? `Last read ${new Date(last.at).toLocaleString()} (${last.invoicesSeen} invoices looked at). ` : 'Not read yet. ') + 'It also checks by itself every hour.'),
    h('div', { class: 'row', style: 'margin:.4rem 0 .8rem' }, h('label', { style: 'margin:0' }, 'Read invoices dated from'), start, h('label', { style: 'margin:0;text-transform:none;letter-spacing:0;font-weight:400' }, auto, ' Log confident matches automatically'), h('button', { class: 'small', onclick: saveCfg }, 'Save')),
    h('div', { class: 'row', style: 'margin-bottom:.6rem' }, find, h('button', { class: 'small', onclick: () => { qbSearch = find.value; render(); } }, 'Search'), qbSearch ? h('button', { class: 'small', onclick: () => { qbSearch = ''; render(); } }, 'Clear') : '',
      qbFilter === 'New' && unmatched ? h('button', { class: 'small', onclick: guard(err, async () => { if (confirm(`Ignore the ${unmatched} invoice${unmatched === 1 ? '' : 's'} that no project was matched to? You can restore any of them from the Ignored list.`)) { const r = await api('POST', '/quickbooks/invoices/ignore-unmatched', {}); notice(err, `${r.ignored} ignored.`, 'ok'); render(); } }) }, `Ignore all not matched (${unmatched})`) : ''),
    table);
}
// Splits an amount over weights to the cent (the same rule the server uses).
const spreadCents = (amount, weights) => { const total = weights.reduce((a, b) => a + b, 0), c = Math.round(amount * 100); let left = c; return weights.map((w, i) => { const part = i === weights.length - 1 ? left : Math.round(c * w / (total || 1)); left -= part; return part / 100; }); };
async function qboReview(inv) {
  const projects = await api('GET', '/projects'); const err = h('div'), body = h('div');
  const proj = h('select', {}, h('option', { value: '' }, 'Choose the project…'), projects.map((p) => h('option', { value: p.id }, `${p.name} (${p.gc})`))); proj.value = inv.projectId || inv.suggestedProjectId || '';
  const ret = num(''), retBox = h('div'), retInv = h('input', { type: 'checkbox' }); let info = null, ui = [], retTouched = false, first = true; ret.oninput = () => { retTouched = true; };
  // How the amount goes to the trades: as the QuickBooks lines say, or broken out by hand (an invoice that only says "Pay App 3")
  let mode = 'qb', manual = []; const workCents = inv.lines.filter((l) => !l.retainage).reduce((n, l) => n + Math.round(Number(l.amount) * 100), 0);
  const draw = async () => {
    ui = []; if (!proj.value) { body.replaceChildren(h('p', { class: 'muted' }, 'Choose the project to match the lines to its trades.')); return; }
    const r = await api('GET', `/quickbooks/invoices/${inv.id}/prepare?projectId=${proj.value}`); info = r.project;
    // retainage: the invoice's own line if it has one; otherwise what the project's percent says is held back on top of the invoice
    if (first) { retInv.checked = !!r.retainageInvoice; first = false; }
    if (!retTouched) ret.value = r.suggestedRetainage ? r.suggestedRetainage.toFixed(2) : '';
    const drawRet = () => retBox.replaceChildren(retInv.checked ? h('p', { class: 'muted' }, 'This is the invoice for retainage held back earlier. It is not new work: it uses up the retainage logged on the project and is shared across the trades that had retainage held. No trades to choose.')
      : r.hasRetainageLine ? h('p', { class: 'muted' }, 'This invoice shows its own retainage line, so that is what is logged.')
      : h('div', {}, h('label', {}, 'Retainage held by GC (logged, not taken off the invoice)'), ret, h('div', { class: 'muted', style: 'font-size:13px' }, info.retainagePct > 0 ? `Filled in from the project's ${info.retainagePct}%: the invoice is what will be paid, and this is what the GC holds back on top of it. Clear it for none.` : 'This project is set to no retainage. Type an amount only if the GC is holding some back on this invoice.')));
    retInv.onchange = () => { drawRet(); tableBox.style.display = retInv.checked ? 'none' : ''; }; drawRet();
    const weights = info.trades.map((t) => t.contract);
    // broken out by hand: one amount per trade, which must add up to the work on the invoice
    manual = info.trades.map((t) => ({ t, el: num('', { placeholder: '0.00', style: 'width:9rem' }) }));
    const manLeft = h('div', { style: 'font-size:13px;margin-top:.4rem' });
    const manUpd = () => { const diff = workCents - Math.round(manual.reduce((n, x) => n + (Number(x.el.value) || 0) * 100, 0)); manLeft.textContent = diff === 0 ? 'Adds up to the invoice.' : diff > 0 ? `Still to assign: ${usd(diff / 100)}` : `Over the invoice by ${usd(-diff / 100)}`; manLeft.style.color = diff === 0 ? 'var(--green)' : 'var(--red)'; };
    manual.forEach((x) => { x.el.oninput = manUpd; }); manUpd();
    const manFill = (how) => () => { const parts = how === 'clear' ? manual.map(() => 0) : spreadCents(workCents / 100, how === 'room' ? info.trades.map((t) => t.room) : weights); manual.forEach((x, k) => { x.el.value = parts[k] ? parts[k].toFixed(2) : ''; }); manUpd(); };
    const manBox = h('div', {}, h('p', { class: 'muted', style: 'font-size:13px;margin:.2rem 0 .5rem' }, `Type what this invoice bills for each trade. It must add up to ${usd(workCents / 100)}, the work on the invoice${inv.lines.some((l) => l.retainage) ? ' (its retainage line is still used as it is)' : ''}. The QuickBooks lines are not changed.`),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Trade'), h('th', { class: 'n' }, 'Contract'), h('th', { class: 'n' }, 'Room Left'), h('th', { class: 'n' }, 'This Invoice'))),
        h('tbody', {}, manual.map((x) => h('tr', {}, h('td', { style: 'white-space:normal' }, x.t.name, tradeNote(x.t)), h('td', { class: 'n' }, usd(x.t.contract)), h('td', { class: 'n' }, usd(x.t.room)), h('td', { class: 'n' }, x.el)))))),
      h('div', { class: 'row', style: 'gap:.4rem;flex-wrap:wrap;margin-top:.4rem' }, h('button', { type: 'button', class: 'small', onclick: manFill('contract') }, 'Spread By Contract'), h('button', { type: 'button', class: 'small', onclick: manFill('room') }, 'Spread By Room Left'), h('button', { type: 'button', class: 'small', onclick: manFill('clear') }, 'Clear')), manLeft);
    const rowsEl = inv.lines.map((l, i) => {
      if (l.retainage) return h('tr', {}, h('td', {}, l.description || l.itemName), h('td', { class: 'n' }, usd(l.amount)), h('td', { class: 'muted' }, 'Retainage held back'));
      const sel = h('select', { class: r.guess[i] ? '' : 'needs' }, h('option', { value: '' }, 'Choose trade…'), info.trades.map((t) => h('option', { value: t.id }, `${t.name} (room left ${usd(t.room)})`)), h('option', { value: '__spread' }, 'Entire project (spread by contract amount)'), h('option', { value: '__split' }, 'Split across trades by hand…')); sel.value = r.guess[i] || '';
      const inputs = info.trades.map((t) => ({ t, el: num('', { placeholder: '0.00', style: 'width:8rem' }) })), left = h('span', { class: 'muted', style: 'font-size:12px' }), box = h('div', { style: 'display:none;margin-top:.4rem' });
      const upd = () => { const sum = Math.round(inputs.reduce((n, x) => n + (Number(x.el.value) || 0) * 100, 0)); const diff = Math.round(l.amount * 100) - sum; left.textContent = diff === 0 ? 'Adds up to the line.' : `Still to assign: ${usd(diff / 100)}`; left.style.color = diff === 0 ? 'var(--green)' : 'var(--red)'; };
      inputs.forEach((x) => { x.el.oninput = upd; });
      box.append(...inputs.map((x) => h('div', { class: 'row', style: 'gap:.4rem;margin:.15rem 0' }, h('span', { style: 'min-width:9rem' }, x.t.name), x.el)), left);
      sel.onchange = () => { sel.classList.toggle('needs', !sel.value); box.style.display = sel.value === '__split' ? 'block' : 'none'; if (sel.value === '__split' && inputs.every((x) => !x.el.value)) { const parts = spreadCents(l.amount, weights); inputs.forEach((x, k) => { x.el.value = parts[k].toFixed(2); }); upd(); } };
      ui[i] = { sel, inputs };
      return h('tr', {}, h('td', {}, l.description || l.itemName || 'Line ' + (i + 1)), h('td', { class: 'n' }, usd(l.amount)), h('td', {}, sel, box));
    });
    const qbBox = h('div', {}, h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'On the QuickBooks invoice'), h('th', { class: 'n' }, 'Amount'), h('th', {}, 'Goes to'))), h('tbody', {}, rowsEl))),
      h('p', { class: 'muted', style: 'font-size:13px' }, info.trades.length ? 'A line can go to one trade, to the entire project (shared across the trades by contract amount), or be split by hand.' : 'This project has no trades yet. Add them (or apply the contract) first.'));
    const radio = (v, label) => { const r = h('input', { type: 'radio', name: 'qbmode-' + inv.id, value: v }); r.checked = mode === v; r.onchange = () => { mode = v; showMode(); }; return h('label', { style: 'text-transform:none;letter-spacing:0;font-size:14px;font-weight:400;display:inline-flex;gap:.35rem;align-items:center;margin:0' }, r, label); };
    if (!info.trades.length) mode = 'qb';   // no trades to break it out to
    const showMode = () => { qbBox.style.display = mode === 'qb' ? '' : 'none'; manBox.style.display = mode === 'manual' ? '' : 'none'; };
    tableBox.replaceChildren(info.trades.length ? h('div', { class: 'row', style: 'gap:1.2rem;flex-wrap:wrap;margin:.2rem 0 .6rem' }, radio('qb', 'Keep The QuickBooks Items'), radio('manual', 'Break Out The Amount By Hand')) : '', qbBox, info.trades.length ? manBox : ''); showMode();
    tableBox.style.display = retInv.checked ? 'none' : '';
    body.replaceChildren(h('label', { style: 'text-transform:none;letter-spacing:0;font-size:15px;font-weight:400;display:block;margin:.2rem 0 .5rem' }, retInv, ' This is the retainage invoice (it bills retainage held back earlier)'), tableBox, retBox);
  };
  const tableBox = h('div'); proj.onchange = guard(err, draw); draw().catch((e) => notice(err, e.message));
  const pays = inv.payments.length ? h('p', { class: 'muted wide' }, `Payments already received in QuickBooks: ${inv.payments.map((p) => `${usd(p.amount)} on ${p.date}`).join(', ')}. They are added with the invoice.`) : '';
  formModal(`QuickBooks invoice ${inv.number || inv.qbId} · ${usd(inv.total)} · ${inv.date || ''}`, [h('p', { class: 'muted wide' }, `Customer in QuickBooks: ${inv.customer || '—'}${inv.suggestedBy ? ' · suggested from ' + inv.suggestedBy : ''}`), field('Project', proj, 'wide'), h('div', { class: 'wide' }, body), pays, err],
    async () => {
      // an invoice a pay application may already have made (same amount, another number): asked once, then imported as a separate invoice
      const send = async (body) => { try { return await api('POST', `/quickbooks/invoices/${inv.id}/import`, body); } catch (e) { if (/may be the same invoice as Pay Application/.test(e.message || '') && confirm(`${e.message}\n\nImport it as a separate invoice anyway?`)) return api('POST', `/quickbooks/invoices/${inv.id}/import`, { ...body, separateInvoice: true }); throw e; } };
      if (mode === 'manual' && !retInv.checked) { await send({ projectId: proj.value, manual: manual.filter((x) => Number(x.el.value)).map((x) => ({ projectTradeId: x.t.id, amount: x.el.value })), retainageHeld: ret.value, retainageInvoice: false }); render(); return; }
      const lines = ui.map((u, i) => { if (!u) return null; const v = u.sel.value; if (!v) return null; if (v === '__spread') return { index: i, spread: true }; if (v === '__split') return { index: i, split: u.inputs.filter((x) => Number(x.el.value)).map((x) => ({ projectTradeId: x.t.id, amount: x.el.value })) }; return { index: i, projectTradeId: v }; }).filter(Boolean);
      await send({ projectId: proj.value, lines, retainageHeld: ret.value, retainageInvoice: retInv.checked }); render();
    }, 'Import');
}
// The invoice-matching page: for anyone given that area, without going through Admin.
// The time clock inside the platform, for a login linked to an employee. Same clock as the field page; hours land on the project and trade.
async function timeclockView() {
  const home = await api('GET', '/me/clock/home'); const ui = makeClockUi({ api, base: '/me/clock', reload: () => render() });
  return shell('timeclock', [h('h1', {}, 'Time Clock'), h('p', { class: 'sub' }, `${home.employee.name}: clock in to a project and trade. Your hours post to that project's labor.`), h('div', { style: 'max-width:560px' }, ...ui.body(home))]);
}
// ------------------------------------------------------------------ Time & Pay (the office's side of the time clock)
let tpTab = 'week', tpStart = null;
const hr2 = (n) => (Math.round(Number(n || 0) * 100) / 100).toFixed(2);
const shiftDay = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dayLabel = (d) => new Date(String(d).slice(0, 10) + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
// Add a day for someone, or change one: who, where (project or Other), the date, the total, and trades with hours.
async function timeEntryForm(e, onDone) {
  const emps = (await api('GET', '/admin/employees')).filter((x) => x.active || (e && x.id === e.employeeId)), projects = (await api('GET', '/projects')).filter((p) => p.active || (e && p.id === e.projectId));
  // a day on a project since deleted from the platform: it stays on that project (its hours are still paid), with that day's trades
  const gone = e && e.projectId && !projects.some((p) => p.id === e.projectId); if (gone) projects.push({ id: e.projectId, name: `${e.project} (deleted project)` });
  const err = h('div'), clocked = e && e.method === 'Clock';
  const who = h('select', { disabled: e ? true : null }, emps.map((x) => h('option', { value: x.id }, x.name))); if (e) who.value = e.employeeId;
  const site = h('select', {}, projects.map((p) => h('option', { value: p.id }, p.name)), h('option', { value: '__other' }, 'Other jobsite…')); if (e) site.value = e.projectId || '__other'; if (e && e.other) site.disabled = true;
  const oName = h('input', { placeholder: 'Jobsite name', value: e?.other ? e.project.replace(/^Other: /, '') : '' }), oWhere = h('input', { placeholder: 'Street, city', value: e?.otherAddress || '' }), oBox = h('div', { class: 'form wide' }, field('Jobsite Name', oName), field('Where Is It?', oWhere));
  const date = h('input', { type: 'date', value: e?.date || todayStr(), max: todayStr(), disabled: clocked ? true : null }), hours = h('input', { type: 'number', step: '0.25', min: '0.25', max: '24', value: e?.totalHours ?? '' }), lunch = h('input', { type: 'number', step: '0.25', min: '0', value: e?.lunchHours ?? 0 });
  const cin = h('input', { type: 'datetime-local', value: clocked ? localInput(e.clockIn) : '' }), cout = h('input', { type: 'datetime-local', value: clocked && e.clockOut ? localInput(e.clockOut) : '' }), notes = h('input', { value: e?.notes || '' }), inj = h('input', { type: 'checkbox' }); inj.checked = !!e?.injured;
  const rowsBox = h('div'); let tradeOpts = [];
  const loadTrades = async () => { tradeOpts = gone && site.value === e.projectId ? e.lines.filter((l) => l.projectTradeId).map((l) => ({ id: l.projectTradeId, name: l.trade, k: 'projectTradeId' })) : site.value === '__other' ? state.trades.filter((t) => !t.archived).map((t) => ({ id: t.id, name: t.name, k: 'tradeId' })) : ((await api('GET', `/projects/${site.value}`)).trades || []).map((t) => ({ id: t.id, name: t.name, k: 'projectTradeId' })); };
  const addRow = (l) => { const sel = h('select', {}, h('option', { value: '' }, tradeOpts.length ? 'Choose the trade…' : 'No trades'), tradeOpts.map((t) => h('option', { value: t.id }, t.name))); sel.value = l ? (l.projectTradeId || l.tradeId || '') : ''; const amt = h('input', { type: 'number', step: '0.25', min: '0', value: l?.hours ?? '', placeholder: 'Hours (blank = the rest)', style: 'width:11rem' }); const row = h('div', { class: 'trade-row' }, sel, amt, h('button', { class: 'small', type: 'button', onclick: () => row.remove() }, 'Remove')); row._get = () => ({ [tradeOpts[0]?.k || 'projectTradeId']: sel.value || null, hours: amt.value === '' ? 'rest' : amt.value }); rowsBox.append(row); };
  const draw = async () => { oBox.style.display = site.value === '__other' ? '' : 'none'; await loadTrades(); rowsBox.replaceChildren(); (e && site.value === (e.projectId || '__other') ? e.lines : [null]).forEach((l) => addRow(l)); };
  site.onchange = guard(err, draw); await draw();
  formModal(e ? `Change ${e.employee} · ${dayLabel(e.date)}` : 'Add A Day For An Employee', [field('Employee', who), field('Jobsite', site), oBox, field('Date', date), ...(clocked ? [field('Clock In', cin), field('Clock Out', cout), field('Lunch (Hours)', lunch)] : [field('Total Hours', hours)]),
    field('Hours By Trade (the last trade can take the rest)', h('div', {}, rowsBox, h('button', { class: 'small', type: 'button', onclick: () => addRow() }, '+ Another Trade')), 'wide'), field('Notes', notes, 'wide'), h('label', { class: 'wide', style: 'text-transform:none;letter-spacing:0;font-weight:400;display:flex;gap:.5rem;align-items:center' }, inj, 'Injury reported for this day'), err],
  async () => {
    const lines = [...rowsBox.children].map((r) => r._get()).filter((l) => l.projectTradeId || l.tradeId);
    if (e) { const b = { notes: notes.value, injured: inj.checked, lines }; if (clocked) { b.clockIn = new Date(cin.value).toISOString(); if (cout.value) b.clockOut = new Date(cout.value).toISOString(); b.lunchHours = lunch.value; } else { b.totalHours = hours.value; b.date = date.value; } if (!e.other) b.projectId = site.value; await api('PUT', `/time/entries/${e.id}`, b); }
    else await api('POST', '/time/entries', { employeeId: who.value, date: date.value, hours: hours.value, notes: notes.value, injured: inj.checked, lines, ...(site.value === '__other' ? { other: { name: oName.value, address: oWhere.value } } : { projectId: site.value }) });
    onDone();
  }, e ? 'Save' : 'Add Day');
}
async function timePayView(day) {
  // an alert about one day (an injury) opens the week that day is in; the address then goes back to plain Time & Pay so the week buttons work
  if (/^\d{4}-\d{2}-\d{2}$/.test(day || '')) { tpTab = 'week'; tpStart = day; history.replaceState(null, '', '#/timepay'); }
  const err = h('div'), sup = isSuper(), canSave = isManager();
  const tabs = h('div', { class: 'tabs' }, [['week', 'Week'], ['all', 'All Time'], ['changes', 'Change Requests']].map(([k, l]) => h('a', { class: tpTab === k ? 'on' : '', href: '#/timepay', onclick: (ev) => { ev.preventDefault(); tpTab = k; render(); } }, l)));
  const sitesTable = (rows, title) => h('div', { class: 'card' }, h('h2', {}, title), rows.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Project / Site'), h('th', {}, 'Trade'), h('th', { class: 'n' }, 'People'), h('th', { class: 'n' }, 'Hours'), sup ? h('th', { class: 'n' }, 'Cost') : '')),
    h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, r.projectId ? h('a', { href: `#/projects/${r.projectId}/labor` }, r.site) : r.site), h('td', {}, r.trade), h('td', { class: 'n' }, r.people), h('td', { class: 'n' }, hr2(r.hours)), sup ? h('td', { class: 'n' }, usd(r.cost)) : ''))),
    h('tfoot', {}, h('tr', { class: 'total' }, h('td', { colspan: 3 }, 'Total'), h('td', { class: 'n' }, hr2(rows.reduce((n, r) => n + r.hours, 0))), sup ? h('td', { class: 'n' }, usd(rows.reduce((n, r) => n + (r.cost || 0), 0))) : '')))) : h('p', { class: 'muted' }, 'No hours yet.'));
  let body;
  if (tpTab === 'changes') {
    const [pend, done] = await Promise.all([api('GET', '/time/corrections?status=Pending'), api('GET', '/time/corrections?status=All')]);
    const decide = (c, apply) => guard(err, async () => { const note = apply ? '' : prompt('Reason (optional)') || ''; await api('POST', `/time/corrections/${c.id}/${apply ? 'apply' : 'decline'}`, { note }); render(); });
    body = [h('div', { class: 'card' }, h('h2', {}, `Waiting For You (${pend.length})`), err, h('p', { class: 'muted' }, 'Employees change today and yesterday themselves. Older days come here. Applying a request makes the change and updates labor cost.'),
      pend.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Employee', 'Day', 'Site', 'Hours Now', 'What They Asked'].map((t) => h('th', {}, t)), h('th'))), h('tbody', {}, pend.map((c) => h('tr', {}, h('td', {}, c.employee), h('td', {}, dayLabel(c.date)), h('td', {}, c.site), h('td', { class: 'n' }, hr2(c.hours)), h('td', { style: 'white-space:normal;max-width:24rem' }, c.message, c.proposal?.totalHours ? h('div', { class: 'muted', style: 'font-size:12px' }, `Suggested hours: ${c.proposal.totalHours}`) : ''),
        h('td', { style: 'white-space:nowrap' }, canSave ? [h('button', { class: 'small primary', onclick: decide(c, true) }, 'Apply'), ' ', h('button', { class: 'small', onclick: decide(c, false) }, 'Decline'), ' ', h('button', { class: 'small', onclick: guard(err, async () => { const all = await api('GET', `/time/entries?from=${c.date}&to=${c.date}`); const en = all.find((x) => x.id === c.entryId); if (en) await timeEntryForm(en, () => render()); }) }, 'Open Day')] : '')))))) : h('p', { class: 'muted' }, 'Nothing waiting.')),
      h('div', { class: 'card' }, h('h2', {}, 'Decided'), done.filter((c) => c.status !== 'Pending').length ? h('table', {}, h('tbody', {}, done.filter((c) => c.status !== 'Pending').slice(0, 30).map((c) => h('tr', {}, h('td', {}, c.employee), h('td', {}, dayLabel(c.date)), h('td', {}, h('span', { class: 'pill ' + (c.status === 'Applied' ? 'Approved' : 'Rejected') }, c.status)), h('td', { class: 'muted', style: 'white-space:normal' }, c.note || c.message))))) : h('p', { class: 'muted' }, 'None yet.'))];
  } else if (tpTab === 'all') {
    const d = await api('GET', '/time/summary?scope=all');
    body = [h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, 'Every Project, All Time'), h('a', { class: 'small', href: '/api/time/export' }, 'Export Everything For Excel')), h('p', { class: 'muted' }, 'Hours stay on a project for as long as the project exists. Other (one-off) jobsites are listed under their own name.')), sitesTable(d.sites, 'Hours' + (sup ? ' And Cost' : '') + ' By Project And Trade')];
  } else {
    const d = await api('GET', '/time/summary?start=' + (tpStart || '')); tpStart = d.start; const week = await api('GET', `/time/entries?from=${d.start}&to=${d.end}`);
    const nav = h('div', { class: 'row', style: 'gap:.5rem;flex-wrap:wrap' }, h('button', { class: 'small', onclick: () => { tpStart = shiftDay(d.start, -7); render(); } }, '‹ Previous Week'), h('strong', {}, `${dayLabel(d.start)} to ${dayLabel(d.end)}`), h('button', { class: 'small', onclick: () => { tpStart = shiftDay(d.start, 7); render(); } }, 'Next Week ›'), h('button', { class: 'small', onclick: () => { tpStart = null; render(); } }, 'This Week'),
      h('a', { class: 'small', href: `/api/time/export?from=${d.start}&to=${d.end}`, style: 'margin-left:auto' }, 'Export This Week For Excel'));
    const people = h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, 'Hours' + (sup ? ' And Pay' : '') + ' By Person'), canSave ? h('button', { class: 'small', onclick: () => timeEntryForm(null, () => render()) }, '+ Add A Day') : ''), err,
      d.people.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Employee'), h('th', { class: 'n' }, 'Days'), h('th', { class: 'n' }, 'Hours'), h('th', { class: 'n' }, 'Regular'), h('th', { class: 'n' }, 'Overtime'), h('th', { class: 'n' }, 'Other Sites'), sup ? h('th', { class: 'n' }, 'Rate') : '', sup ? h('th', { class: 'n' }, 'Pay') : '', h('th', {}, ''))),
        h('tbody', {}, d.people.map((p) => h('tr', { class: p.active ? '' : 'muted' }, h('td', {}, p.name), h('td', { class: 'n' }, p.days), h('td', { class: 'n' }, hr2(p.hours)), h('td', { class: 'n' }, hr2(p.regular)), h('td', { class: 'n' }, hr2(p.overtime)), h('td', { class: 'n' }, hr2(p.otherHours)), sup ? h('td', { class: 'n' }, p.payType === 'daily' ? `${usd(p.rate)}/day` : `${usd(p.rate)}/hr`) : '', sup ? h('td', { class: 'n' }, usd(p.pay)) : '',
          h('td', {}, p.open ? h('span', { class: 'pill Pending' }, 'Clocked In') : '', p.injuries ? h('span', { class: 'pill Rejected', style: 'margin-left:.3rem' }, 'Injury Reported') : '')))),
        h('tfoot', {}, h('tr', { class: 'total' }, h('td', {}, 'Week Total'), h('td'), h('td', { class: 'n' }, hr2(d.totals.hours)), h('td'), h('td'), h('td'), sup ? h('td') : '', sup ? h('td', { class: 'n' }, usd(d.totals.pay)) : '', h('td'))))) : h('p', { class: 'muted' }, 'No time this week.'),
      !sup ? h('p', { class: 'muted', style: 'font-size:13px' }, 'Pay and rates are shown to the owner only.') : '');
    const days = h('div', { class: 'card' }, h('h2', {}, 'Days This Week'), week.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Day', 'Employee', 'Site', 'Trades'].map((t) => h('th', {}, t)), h('th', { class: 'n' }, 'Hours'), h('th'))),
      h('tbody', {}, week.map((e) => h('tr', {}, h('td', {}, dayLabel(e.date)), h('td', {}, e.employee), h('td', { style: 'white-space:normal' }, e.project, e.other ? h('div', { class: 'muted', style: 'font-size:12px' }, e.otherAddress || '') : ''), h('td', { style: 'white-space:normal' }, e.lines.map((l) => `${l.trade || 'No trade'} ${hr2(l.hours)}h`).join(', ') || (e.status === 'open' ? 'Clocked in' : '—'), e.injured ? h('div', { style: 'font-size:12px;color:var(--bad-ink);font-weight:600' }, 'Injury reported: ' + (e.injuryNote || 'nothing was typed about what happened')) : ''),
        h('td', { class: 'n' }, e.status === 'open' ? 'open' : hr2(e.totalHours), e.lateIn ? h('span', { class: 'pill Pending', style: 'margin-left:.3rem' }, 'Late') : '', e.injured ? h('span', { class: 'pill Rejected', style: 'margin-left:.3rem', title: e.injuryNote || '' }, 'Injury') : '', e.modified ? h('span', { class: 'pill', style: 'margin-left:.3rem' }, 'Edited') : ''),
        h('td', { style: 'white-space:nowrap' }, canSave && e.status === 'complete' ? [h('button', { class: 'small', onclick: guard(err, () => timeEntryForm(e, () => render())) }, 'Change'), ' '] : '', canSave ? h('button', { class: 'small danger', onclick: guard(err, async () => { if (confirm(`Delete ${e.employee}'s ${dayLabel(e.date)}? Labor cost updates automatically.`)) { await api('DELETE', `/time/entries/${e.id}`); render(); } }) }, 'Delete') : '')))))) : h('p', { class: 'muted' }, 'Nothing this week.'));
    body = [nav, people, sitesTable(d.sites, 'Hours' + (sup ? ' And Cost' : '') + ' By Project And Trade (This Week)'), days];
  }
  return shell('timepay', [h('h1', {}, 'Time & Pay'), tabs, h('p', { class: 'sub' }, 'Weeks run Monday to Sunday. Hours come from the time clock page; add or change a day for anyone here. Everything exports for Excel.'), ...body]);
}
let qbTab = 'invoices', qbCostFilter = 'New', qbCostSearch = '', qbHiddenSearch = '';
async function quickbooksView() {
  const s = await api('GET', '/quickbooks/review'), err = h('div'); const live = s.connected && s.connectedEnvironment === s.environment;
  let body;
  const tabs = h('div', { class: 'tabs' }, [['invoices', 'Client Invoices'], ['costs', 'Vendor Bills & Costs'], ['hidden', 'Hidden']].map(([k, l]) => h('a', { class: qbTab === k ? 'on' : '', href: '#/quickbooks', onclick: (e) => { e.preventDefault(); qbTab = k; render(); } }, l)));
  if (!live) body = h('div', { class: 'card' }, h('p', { class: s.connected ? 'err' : 'muted' }, s.connected ? 'QuickBooks was connected for a different environment than the server now uses. The owner needs to disconnect and connect again in Admin.' : 'QuickBooks is not connected yet. The owner connects it once in Admin → Connections.'), isSuper() ? h('a', { href: '#/admin/connections' }, 'Open the QuickBooks connection') : '');
  else {
    const head = h('p', { class: 'muted', style: 'margin-top:0' }, `Company: ${s.company || '—'}${s.connectedEnvironment === 'sandbox' ? ' (sandbox test company, not the real books)' : ''}`);
    if (qbTab === 'costs') body = h('div', { class: 'card' }, head, err, await qboCosts(err));
    else if (qbTab === 'hidden') body = h('div', { class: 'card' }, head, err, await qboHidden(err));
    else { const rows = await api('GET', '/quickbooks/invoices?status=' + qbFilter + (qbSearch ? '&search=' + encodeURIComponent(qbSearch) : '')); body = h('div', { class: 'card' }, head, err, qboInvoices(s, rows, err)); }
  }
  const sub = { invoices: 'Invoices YOU sent to GCs in QuickBooks. They owe you this money. Match each to a project and its trades so billing, retainage and payments received stay right. Confident matches log themselves; the rest are here for you.', costs: 'Bills, checks, expenses and card charges: money YOU owe vendors and subcontractors, or already paid out. Choose where each one goes: a trade, the whole project, or company overhead.', hidden: 'Vendors and transactions you hid because they are not project costs (taxes, insurance, payroll). Search them, and bring any back.' }[qbTab];
  return shell('quickbooks', [h('h1', {}, 'QuickBooks'), tabs, h('p', { class: 'sub' }, sub), body]);
}
// Costs from QuickBooks: each one is reviewed, then imported as a vendor invoice (or hidden when it is not a project cost).
async function qboCosts(err) {
  const [rows, st] = await Promise.all([api('GET', '/quickbooks/costs?status=' + encodeURIComponent(qbCostFilter) + (qbCostSearch ? '&search=' + encodeURIComponent(qbCostSearch) : '')), api('GET', '/quickbooks/costs/status')]);
  const counts = st.counts || {}, last = st.lastSync;
  const sync = h('button', { class: 'primary', onclick: guard(err, async () => { notice(err, 'Reading QuickBooks…', 'ok'); const r = await api('POST', '/quickbooks/costs/sync', {}); notice(err, `Done. ${r.added} new cost${r.added === 1 ? '' : 's'}${r.hidden ? `, ${r.hidden} hidden by what you taught it` : ''}${r.autoPaid ? `, ${r.autoPaid} payment${r.autoPaid === 1 ? '' : 's'} added` : ''}${r.changed ? `, ${r.changed} changed in QuickBooks` : ''}${r.held ? `, ${r.held} held as a possible duplicate` : ''}.`, 'ok'); render(); }) }, 'Sync Costs From QuickBooks');
  const pick = h('select', { onchange: () => { qbCostFilter = pick.value; render(); } }, ['New', 'Possible Duplicate', 'Changed', 'Imported', 'Ignored', 'All'].map((k) => h('option', { value: k }, k + (counts[k] ? ` (${counts[k]})` : '')))); pick.value = qbCostFilter;
  const find = h('input', { type: 'search', placeholder: 'Search vendor, number, memo or account…', value: qbCostSearch, style: 'min-width:min(22rem,100%)', onkeydown: (e) => { if (e.key === 'Enter') { qbCostSearch = find.value; render(); } } });
  const hideAsk = (c) => { const bg = modal(`Hide ${c.vendor || 'this one'}?`, h('div', {}, h('p', {}, 'Use this for things that are not job costs, like taxes, insurance or loan payments. Hidden items leave this list and can be found again on the Hidden tab.'),
    h('div', { class: 'row', style: 'flex-wrap:wrap;gap:.5rem;margin-top:.8rem' }, h('button', { class: 'primary', onclick: guard(err, async () => { const r = await api('POST', `/quickbooks/costs/${c.id}/hide`, { learn: true }); bg.remove(); notice(err, `Hid ${r.hidden} from ${c.vendor || 'this vendor'}. Future ones from them are hidden automatically.`, 'ok'); render(); }) }, `Hide All From ${c.vendor || 'This Vendor'}, Now And Later`),
      h('button', { onclick: guard(err, async () => { await api('POST', `/quickbooks/costs/${c.id}/hide`, { learn: false }); bg.remove(); render(); }) }, 'Hide Just This One')))); };
  // A held cost: the QuickBooks one and the one already entered, side by side, and the two answers. Nothing is in job cost until one is pressed.
  const dupRow = (c) => { const d = c.duplicate || {}, line = (label, vendor, date, total, number, project) => h('tr', {}, h('th', { scope: 'row' }, label), h('td', { style: 'white-space:normal' }, vendor || '—'), h('td', {}, date || '—'), h('td', { class: 'n' }, total == null ? '—' : usd(total)), h('td', {}, number || '—'), h('td', { style: 'white-space:normal' }, project || '—'));
    return h('tr', {}, h('td', { colspan: 8, style: 'white-space:normal' }, h('div', { class: 'scroll' }, h('table', { class: 'nostack' }, h('thead', {}, h('tr', {}, ['', 'Vendor', 'Date', 'Amount', 'Number', 'Project'].map((t, i) => h('th', { class: i === 3 ? 'n' : '' }, t)))),
      h('tbody', {}, line(`From QuickBooks (${c.kind})`, c.vendor, c.date, c.total, c.number, c.suggestedProject || (c.suggestedOverhead ? 'Overhead: ' + c.suggestedOverhead : 'Not decided')), line(d.source === 'QuickBooks' ? 'Already Imported From QuickBooks' : 'Already Entered', d.vendor, d.date, d.total, d.number, d.project)))),
      h('div', { class: 'row', style: 'flex-wrap:wrap;gap:.5rem;margin:.4rem 0' }, h('button', { class: 'small primary', title: 'Keeps the cost already entered and ties this QuickBooks entry to it, so it is counted once and never comes back.', onclick: guard(err, async () => { await api('POST', `/quickbooks/costs/${c.id}/same-cost`, {}); await render(); }) }, 'Same Cost'),
        h('button', { class: 'small', title: 'Opens Review And Import, so this QuickBooks entry becomes its own cost.', onclick: guard(err, async () => { await api('POST', `/quickbooks/costs/${c.id}/different-cost`, {}); qbCostFilter = 'New'; qbCostSearch = ''; await render(); qboCostReview({ ...c, status: 'New' }); }) }, 'Different Cost'),
        h('span', { class: 'muted', style: 'font-size:12px' }, 'Not in job cost until you choose.')))); };
  const heldNote = counts['Possible Duplicate'] && qbCostFilter !== 'Possible Duplicate' && qbCostFilter !== 'All' ? h('p', { class: 'err', style: 'font-size:13px' }, `${counts['Possible Duplicate']} cost${counts['Possible Duplicate'] === 1 ? ' is' : 's are'} held as a possible duplicate and not in job cost yet. `, h('button', { class: 'small', onclick: () => { qbCostFilter = 'Possible Duplicate'; qbCostSearch = ''; render(); } }, 'Show Possible Duplicates')) : '';
  const table = rows.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Date', 'Type', 'Vendor', 'What', 'Total', 'Goes To', 'Status'].map((t, i) => h('th', { class: i === 4 ? 'n' : '' }, t)), h('th'))),
    h('tbody', {}, rows.map((c) => [h('tr', {}, h('td', {}, c.date || ''), h('td', {}, c.kind, c.number ? h('div', { class: 'muted', style: 'font-size:12px' }, '#' + c.number) : ''),
      h('td', { style: 'white-space:normal' }, c.vendor || '—', c.isSubcontractor ? h('div', { class: 'muted', style: 'font-size:12px' }, 'Subcontractor: enter on the project Costs tab') : c.looksNonProject && c.status === 'New' ? h('div', { class: 'muted', style: 'font-size:12px' }, 'Looks like a non-project cost') : ''),
      h('td', { style: 'white-space:normal;max-width:22rem' }, (c.lines || []).map((l) => l.description || l.item || l.account).filter(Boolean).slice(0, 2).join('; ') || c.memo || c.account || '', c.account ? h('div', { class: 'muted', style: 'font-size:12px' }, c.account) : ''),
      h('td', { class: 'n' }, usd(c.total), c.kind === 'Bill' && c.balance != null && c.balance < c.total ? h('div', { class: 'muted', style: 'font-size:12px' }, c.balance === 0 ? 'paid' : `${usd(c.total - c.balance)} paid`) : ''),
      h('td', {}, c.suggestedProject ? h('span', { class: 'muted', title: c.suggestedBy || '' }, c.suggestedProject) : c.suggestedOverhead ? h('span', { class: 'muted', title: c.suggestedBy || '' }, 'Overhead: ' + c.suggestedOverhead) : h('span', { class: 'muted' }, 'Not decided')),
      h('td', {}, h('span', { class: 'pill ' + (c.status === 'Imported' ? 'Approved' : c.status === 'Changed' ? 'Rejected' : c.status === 'Ignored' ? '' : 'Pending'), title: c.message || '' }, c.status), c.message ? h('div', { class: c.status === 'New' ? 'err' : 'muted', style: 'font-size:12px;white-space:normal;max-width:16rem' }, c.message) : c.duplicateDecision && c.status !== 'New' ? h('div', { class: 'muted', style: 'font-size:12px;white-space:normal;max-width:16rem' }, c.duplicateDecision === 'Same' ? 'Same cost as one already entered. Counted once.' : 'Was held as a possible duplicate. Imported as a different cost.') : ''),
      h('td', { style: 'white-space:nowrap' }, c.status === 'Possible Duplicate' ? '' : c.status === 'New' ? [h('button', { class: 'small primary', onclick: () => qboCostReview(c) }, 'Review And Import'), ' ', h('button', { class: 'small', onclick: () => hideAsk(c) }, 'Hide'), ' ', h('button', { class: 'small', onclick: guard(err, async () => { await api('POST', `/quickbooks/costs/${c.id}/ignore`, {}); render(); }) }, 'Ignore')]
        : c.status === 'Ignored' ? [h('button', { class: 'small', onclick: guard(err, async () => { await api('POST', `/quickbooks/costs/${c.id}/restore`, {}); render(); }) }, 'Restore'), ' ', h('button', { class: 'small', onclick: () => hideAsk(c) }, 'Hide')] : c.invoiceId ? h('a', { href: '#/projects/receipts' }, 'Open In Receipts') : '')), c.status === 'Possible Duplicate' ? dupRow(c) : '']))))
    : h('p', { class: 'muted' }, qbCostSearch ? 'No cost matches that search.' : qbCostFilter === 'New' ? 'Nothing waiting. Press Sync Costs From QuickBooks to look for new bills, checks and expenses.' : 'Nothing here.');
  return h('div', {}, h('div', { class: 'row spread' }, h('h3', { style: 'margin:0' }, 'Vendor Bills And Costs From QuickBooks (We Owe Or Paid)'), h('div', { class: 'row' }, pick, sync)),
    h('p', { class: 'muted', style: 'font-size:13px' }, (last ? `Last read ${new Date(last.at).toLocaleString()} (${last.seen} looked at). ` : 'Not read yet. ') + 'It also checks by itself every hour, from the same start date as invoices. QuickBooks does not share the bank-feed list of transactions waiting for review, only what is already recorded as a bill, check, expense or card charge.'),
    h('div', { class: 'row', style: 'margin-bottom:.6rem' }, find, h('button', { class: 'small', onclick: () => { qbCostSearch = find.value; render(); } }, 'Search'), qbCostSearch ? h('button', { class: 'small', onclick: () => { qbCostSearch = ''; render(); } }, 'Clear') : ''), heldNote, table);
}
// The hidden list: vendors that are always hidden (with what they hid), and every hidden transaction. Both are searchable.
async function qboHidden(err) {
  const r = await api('GET', '/quickbooks/costs/hidden' + (qbHiddenSearch ? '?search=' + encodeURIComponent(qbHiddenSearch) : ''));
  const find = h('input', { type: 'search', placeholder: 'Search vendor, memo or number…', value: qbHiddenSearch, style: 'min-width:min(22rem,100%)', onkeydown: (e) => { if (e.key === 'Enter') { qbHiddenSearch = find.value; render(); } } });
  const vendors = r.vendors.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Vendor'), h('th', { class: 'n' }, 'Hidden'), h('th', { class: 'n' }, 'Amount'), h('th'))),
    h('tbody', {}, r.vendors.map((v) => h('tr', {}, h('td', {}, v.vendor || '—'), h('td', { class: 'n' }, v.hidden), h('td', { class: 'n' }, usd(v.amount)), h('td', {}, h('button', { class: 'small', onclick: guard(err, async () => { if (confirm(`Stop hiding ${v.vendor}? Its ${v.hidden} hidden item${v.hidden === 1 ? '' : 's'} come back to the Costs list.`)) { await api('DELETE', `/quickbooks/costs/rules/${v.id}`); render(); } }) }, 'Stop Hiding Vendor'))))))) : h('p', { class: 'muted' }, qbHiddenSearch ? 'No hidden vendor matches.' : 'No vendors are hidden for good yet.');
  const items = r.items.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Date', 'Type', 'Vendor', 'What'].map((t) => h('th', {}, t)), h('th', { class: 'n' }, 'Total'), h('th'))),
    h('tbody', {}, r.items.map((c) => h('tr', {}, h('td', {}, c.date || ''), h('td', {}, c.kind), h('td', {}, c.vendor || '—'), h('td', { style: 'white-space:normal' }, c.memo || c.account || ''), h('td', { class: 'n' }, usd(c.total)), h('td', {}, h('button', { class: 'small', onclick: guard(err, async () => { await api('POST', `/quickbooks/costs/${c.id}/unhide`, {}); render(); }) }, 'Unhide'))))))) : h('p', { class: 'muted' }, qbHiddenSearch ? 'No hidden item matches.' : 'Nothing is hidden.');
  return h('div', {}, h('div', { class: 'row', style: 'margin-bottom:.6rem' }, find, h('button', { class: 'small', onclick: () => { qbHiddenSearch = find.value; render(); } }, 'Search'), qbHiddenSearch ? h('button', { class: 'small', onclick: () => { qbHiddenSearch = ''; render(); } }, 'Clear') : ''),
    h('h3', { style: 'margin:.6rem 0 .3rem' }, 'Vendors Always Hidden'), vendors, h('h3', { style: 'margin:1rem 0 .3rem' }, 'Hidden Transactions'), items);
}
// Where one QuickBooks cost goes: a project (each line to a trade or the whole project), or company overhead.
async function qboCostReview(c) {
  const projects = await api('GET', '/projects'), err = h('div'), body = h('div');
  const mode = h('select', {}, h('option', { value: 'project' }, 'A Project'), h('option', { value: 'overhead' }, 'Company Overhead')); mode.value = c.suggestedProjectId || !c.suggestedOverhead ? 'project' : 'overhead';
  const proj = h('select', {}, h('option', { value: '' }, 'Choose the project…'), projects.filter((p) => p.active).map((p) => h('option', { value: p.id }, `${p.name} (${p.gc})`))); proj.value = c.suggestedProjectId || '';
  const cat = h('select', {}, ['Tools', 'Insurance', 'Vehicles & fuel', 'Office', 'Software', 'Other'].map((k) => h('option', { value: k }, k))); cat.value = c.suggestedOverhead || 'Other';
  const sup = h('select', {}), remember = h('input', { type: 'checkbox' }); remember.checked = true; let sels = [];
  const draw = async () => {
    const isOver = mode.value === 'overhead'; pw.parentElement.style.display = isOver ? 'none' : ''; cw.parentElement.style.display = isOver ? '' : 'none';
    const r = await api('GET', `/quickbooks/costs/${c.id}/prepare${!isOver && proj.value ? '?projectId=' + proj.value : ''}`);
    sup.replaceChildren(h('option', { value: '' }, `New vendor: ${c.vendor || 'type a name'}`), r.suppliers.map((x) => h('option', { value: x.id }, x.name))); if (!sup.dataset.set) { sup.value = r.supplierGuess || ''; sup.dataset.set = '1'; }
    sels = [];
    const rowsEl = c.lines.map((l, i) => { let el; if (isOver) el = h('span', { class: 'muted' }, 'Overhead: ' + cat.value); else if (!r.project) el = h('span', { class: 'muted' }, 'Choose the project first'); else { const s = h('select', {}, h('option', { value: '' }, 'Whole project'), r.project.trades.map((t) => h('option', { value: t.id }, t.name))); s.value = r.guess[i] || ''; sels[i] = s; el = s; }
      return h('tr', {}, h('td', {}, l.description || l.item || l.account || 'Line ' + (i + 1), l.account ? h('div', { class: 'muted', style: 'font-size:12px' }, l.account) : ''), h('td', { class: 'n' }, usd(l.amount)), h('td', {}, el)); });
    const extra = Math.round((c.total - c.lines.reduce((n, l) => n + l.amount, 0)) * 100) / 100;
    body.replaceChildren(h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'On The QuickBooks Entry'), h('th', { class: 'n' }, 'Amount'), h('th', {}, 'Goes To'))), h('tbody', {}, rowsEl))), extra > 0 ? h('p', { class: 'muted', style: 'font-size:13px' }, `${usd(extra)} of tax or fees is added across the lines.`) : '');
  };
  const pw = h('div', {}, proj), cw = h('div', {}, cat);
  mode.onchange = guard(err, draw); proj.onchange = guard(err, draw); cat.onchange = guard(err, draw);
  formModal(`QuickBooks ${c.kind.toLowerCase()} ${c.number ? '#' + c.number : ''} · ${c.vendor || ''} · ${usd(c.total)} · ${c.date || ''}`, [h('p', { class: 'muted wide' }, `${c.account ? 'Paid from / account: ' + c.account + ' · ' : ''}${c.suggestedBy ? 'Suggested from ' + c.suggestedBy : ''}${c.kind === 'Bill' ? ' · A bill is recorded unpaid; payments made in QuickBooks are added automatically.' : ' · Recorded as paid on the date written.'}`),
    field('Goes To', mode), h('div', {}, h('label', {}, 'Project'), pw), h('div', {}, h('label', {}, 'Overhead Category'), cw), field('Vendor In Job Costing', sup), h('div', { class: 'wide' }, body),
    h('label', { class: 'wide', style: 'display:flex;gap:.5rem;align-items:center;text-transform:none;letter-spacing:0;font-weight:400' }, remember, 'Remember this vendor (its Job Costing vendor and where its costs go) for next time'), err],
    async () => {
      const lines = c.lines.map((l, i) => ({ index: i, projectTradeId: sels[i]?.value || null }));
      const out = await api('POST', `/quickbooks/costs/${c.id}/import`, { mode: mode.value, projectId: proj.value || null, overheadCategory: cat.value, lines, supplierId: sup.value || null, supplierName: sup.value ? undefined : c.vendor, remember: remember.checked });
      if (out.held) { qbCostFilter = 'Possible Duplicate'; qbCostSearch = ''; alert('Not imported. That vendor already has a cost with this number, so this one is held as a Possible Duplicate. Choose Same Cost or Different Cost on the list.'); }
      render();
    }, 'Import');
  draw().catch((e) => notice(err, e.message));
}
// DocuSign: connect the company's account once; then a project PDF can be sent for signature from the project's Documents.
async function docusignCard() {
  const s = await api('GET', '/docusign/status'), err = h('div'), test = s.environment !== 'production';
  return h('div', { class: 'card' }, h('h2', {}, 'DocuSign (e-signatures)'), err,
    !s.configured ? h('div', {}, h('p', { class: 'err' }, 'Not set up yet.'), h('ol', { class: 'muted', style: 'margin:.2rem 0 .6rem 1.2rem' },
      h('li', {}, 'Make a free developer account at developers.docusign.com (this is DocuSign\'s test system; every new connection starts there).'),
      h('li', {}, 'In it: Settings, Apps and Keys, Add App and Integration Key. Name it by Other Desk Platform.'),
      h('li', {}, 'On the app: choose Authorization Code Grant, press Add Secret Key and copy the secret, and under Redirect URIs add exactly: ', h('code', {}, s.redirectUri || '(the site address)/api/docusign/callback')),
      h('li', {}, `On Render, Environment, add: ${s.needs.join(', ')} (the Integration Key and the Secret Key).`),
      h('li', {}, 'Come back here and press Connect DocuSign.')))
    : !s.connected ? h('div', {}, h('p', { class: 'muted' }, `Ready to connect${test ? ' to DocuSign\'s test system' : ''}. Sign in with the DocuSign account the documents should be sent from.`), h('button', { class: 'primary', onclick: guard(err, async () => { location.href = (await api('GET', '/docusign/connect')).url; }) }, 'Connect DocuSign'))
    : h('div', {}, h('p', { class: 'ok' }, `Connected${s.account ? ' to ' + s.account : ''}${s.email ? ' as ' + s.email : ''}.`),
        s.connectedEnvironment !== s.environment ? h('p', { class: 'err' }, `The server is set to ${s.environment} but this connection is ${s.connectedEnvironment}. Disconnect and connect again.`) : '',
        h('p', { class: 'muted' }, 'Send a PDF for signature from a project, Documents, Send For Signature. The signed copy is saved back into that project.'),
        h('button', { onclick: guard(err, async () => { if (confirm('Disconnect DocuSign? Requests already sent stay in DocuSign, but the platform stops following them.')) { await api('DELETE', '/docusign'); render(); } }) }, 'Disconnect')),
    s.configured && test ? h('p', { class: 'err', style: 'margin-top:.6rem' }, 'This is DocuSign\'s TEST system: emails are real, but signatures made here are not legally binding. To go live, DocuSign has to approve the app (Apps and Keys, Start Go Live Review, after 20 test sends), then add DOCUSIGN_ENVIRONMENT=production on Render with the live keys and connect again.') : '');
}
// Text messages: what is needed to turn them on, which alerts run and when, a test, and the last texts sent.
async function smsCard() {
  const s = await api('GET', '/sms/status'), err = h('div'), st = s.settings;
  const f = { fu: h('input', { type: 'checkbox' }), fuAt: h('input', { type: 'time', value: st.followupsAt }), ck: h('input', { type: 'checkbox' }), ckAt: h('input', { type: 'time', value: st.clockAt }), to: h('input', { type: 'tel', placeholder: '(407) 555-0150' }) }; f.fu.checked = st.followups; f.ck.checked = st.clock;
  const line = (box, label, at) => h('div', { class: 'row', style: 'gap:.6rem;flex-wrap:wrap;align-items:center;margin:.3rem 0' }, h('label', { style: 'text-transform:none;letter-spacing:0;font-size:15px;font-weight:400;margin:0' }, box, ' ', label), at, h('span', { class: 'muted', style: 'font-size:13px' }, 'Eastern time'));
  return h('div', { class: 'card' }, h('h2', {}, 'Text messages'), err,
    s.configured ? h('p', { class: 'ok' }, `Texts are on, sent from ${s.from}. ${s.usersWithPhone} office ${s.usersWithPhone === 1 ? 'person has' : 'people have'} a phone number on file and ${s.crewWithPhone} of the crew.`)
      : h('div', {}, h('p', { class: 'err' }, 'Not set up yet. Nothing is sent until it is.'), h('ol', { class: 'muted', style: 'margin:.2rem 0 .6rem 1.2rem' },
        h('li', {}, 'Open an account at twilio.com and buy one local phone number (about $1.15 a month, plus under a cent for each text).'),
        h('li', {}, 'In Twilio, register the business and the number for texting (they call it A2P 10DLC). Carriers require it; approval takes a few days.'),
        h('li', {}, `On Render, Environment, add: ${s.needs.join(', ')}. The first two are on the Twilio console home page; TWILIO_FROM is the number you bought, written like +14075550150.`))),
    line(f.fu, 'Text each estimator the follow-ups that are due or overdue, on weekday mornings at', f.fuAt),
    line(f.ck, 'Text anyone whose time clock is still running, every evening at', f.ckAt),
    h('p', { class: 'muted', style: 'font-size:13px' }, 'Each person gets one text per alert per day, to the phone number on their user or employee record. A person with no number gets none. Anyone can reply STOP to a text to stop getting them.'),
    h('div', { class: 'row', style: 'gap:.5rem;flex-wrap:wrap;margin-top:.4rem' }, h('button', { class: 'primary', onclick: guard(err, async () => { await api('PUT', '/sms/settings', { followups: f.fu.checked, followupsAt: f.fuAt.value, clock: f.ck.checked, clockAt: f.ckAt.value }); notice(err, 'Saved.', 'ok'); }) }, 'Save'),
      s.configured ? [f.to, h('button', { onclick: guard(err, async () => { await api('POST', '/sms/test', { to: f.to.value }); notice(err, 'Test text sent.', 'ok'); }) }, 'Send A Test Text')] : ''),
    s.recent.length ? h('details', { style: 'margin-top:.8rem' }, h('summary', { style: 'cursor:pointer' }, `Last texts (${s.recent.length})`), h('table', {}, h('thead', {}, h('tr', {}, ['When', 'To', 'Alert', 'Result'].map((t) => h('th', {}, t)))), h('tbody', {}, s.recent.map((r) => h('tr', {}, h('td', {}, new Date(r.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })), h('td', {}, `${r.who ? r.who + ' · ' : ''}${r.to}`), h('td', {}, r.kind), h('td', { class: r.status === 'Sent' ? 'pos' : 'neg', style: 'white-space:normal' }, r.status === 'Sent' ? 'Sent' : `${r.status}: ${r.error || ''}`)))))) : '');
}
async function sharepointCard() {
  const s = await api('GET', '/sharepoint/status?test=1'), err = h('div');
  return h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, 'SharePoint (shared project folders)'), s.configured ? h('button', { class: 'small', onclick: () => render() }, 'Test connection') : ''), err,
    !s.configured ? h('div', {}, h('p', { class: 'err' }, 'Not connected yet.'), h('p', { class: 'muted' }, 'Add these settings on the server (Render → Environment): ' + (s.needs || []).join(', ') + '. Everything else keeps working; folders are created once it is connected.')) :
    s.connected ? h('div', {}, h('p', { class: 'ok' }, `Connected to ${s.siteUrl} · library "${s.library}"${s.root ? ' · folders under "' + s.root + '"' : ''}.`), s.webUrl ? h('p', {}, h('a', { href: s.webUrl, target: '_blank', rel: 'noopener' }, 'Open the library in SharePoint')) : '',
      h('p', { class: 'muted' }, 'Accepting an opportunity creates ByOther / year / GC / P-code folders with 01. DL, 02. Proposal, 03. Change Orders, 04. Documents and 05. Material & Equipment Specs. Awarding renames P to C. To work from File Explorer, press Sync on the library in SharePoint once on each PC.')) :
    h('div', {}, h('p', { class: 'err' }, 'Could not connect: ' + (s.error || 'unknown problem')), h('p', { class: 'muted' }, 'Check the four Microsoft settings on the server, that admin consent was granted for Sites.ReadWrite.All, and that the secret has not expired.')));
}

// Super Admin only: where the AI usage goes, by person, task and day, in dollars worked out as each call is made.
async function aiReportCard() {
  const days = state.aiDays || 30, r = await api('GET', `/ai/report?days=${days}`), err = h('div'); const th = (t, n) => h('th', { class: n ? 'n' : '' }, t); const fmt = (n) => Number(n).toLocaleString();
  const money = (v) => (v == null ? '—' : v > 0 && v < 0.01 ? 'under $0.01' : '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const kpi = (l, v, sub2) => h('div', { class: 'kpi' }, h('div', { class: 'l' }, l), h('div', { class: 'v' }, v), sub2 ? h('div', { class: 'muted', style: 'font-size:12px' }, sub2) : '');
  const maxDay = Math.max(0.01, ...r.byDay.map((d) => d.cost || 0)), maxUser = Math.max(0.01, ...r.byUser.map((d) => d.cost || 0)), maxTask = Math.max(0.01, ...r.byTask.map((d) => d.cost || 0));
  const bar = (v, max, tone = 'var(--navy)') => h('div', { style: `background:var(--surface-3);border-radius:6px;height:10px;min-width:120px` }, h('div', { style: `width:${Math.max(2, Math.round(((v || 0) / max) * 100))}%;background:${tone};height:10px;border-radius:6px` }));
  const days2 = h('div', { class: 'seg' }, [7, 30, 90, 365].map((d) => h('button', { type: 'button', class: d === days ? 'on' : '', onclick: () => { state.aiDays = d; render(); } }, d === 365 ? '1 year' : d + ' days')));
  const table = (head, rows) => rows.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, head.map(([t, n]) => th(t, n)))), h('tbody', {}, rows))) : h('p', { class: 'muted' }, 'No AI use in this period.');
  // the memory figures, the same four on the By Person and By Day tables
  const MEM = [['Read From Memory', 1], ['Saved To Memory', 1], ['Cold Starts', 1], ['Memory Saved', 1]], mem = (x) => [h('td', { class: 'n' }, fmt(x.memoryRead)), h('td', { class: 'n' }, fmt(x.memoryWritten)), h('td', { class: 'n' }, fmt(x.coldStarts)), h('td', { class: 'n' }, money(x.memorySavings))];
  const shown = new Set(r.recent.map((c) => c.model).concat(['claude-opus-5-6', 'claude-sonnet-5-5']));
  return h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, 'AI Usage And Spending'), days2), err,
    h('div', { class: 'grid kpis' }, kpi('AI calls', fmt(r.total.calls), `avg ${fmt(r.total.avgTokensPerCall)} tokens each`), kpi('Tokens in', fmt(r.total.input)), kpi('Tokens out', fmt(r.total.output)),
      kpi('Cost', money(r.total.cost), `in the last ${days === 365 ? 'year' : days + ' days'}`), kpi('Memory Saved', money(r.total.memorySavings), `${fmt(r.total.coldStarts)} Cold Start${r.total.coldStarts === 1 ? '' : 's'}`), kpi('This Month So Far', money(r.month.cost), `${fmt(r.month.calls)} calls · ${fmt(r.month.tokens)} tokens · UTC month`)),
    h('p', { class: 'muted', style: 'font-size:13px' }, 'Days and months are in UTC, the way Anthropic bills. A call made in the evening Eastern time can fall on the next day.'),
    r.total.unpriced ? h('p', { class: 'muted', style: 'font-size:13px' }, `${r.total.unpriced} call${r.total.unpriced === 1 ? '' : 's'} used a model with no price on file and ${r.total.unpriced === 1 ? 'is' : 'are'} not in the dollars.`) : '',
    h('h3', { style: 'margin:1rem 0 .3rem' }, 'By Person'), table([['Person'], ['Calls', 1], ['Tokens', 1], ['Cost', 1], [''], ...MEM], r.byUser.map((u) => h('tr', {}, h('td', {}, u.who), h('td', { class: 'n' }, fmt(u.calls)), h('td', { class: 'n' }, fmt(u.tokens)), h('td', { class: 'n' }, money(u.cost)), h('td', {}, bar(u.cost, maxUser)), mem(u)))),
    h('h3', { style: 'margin:1rem 0 .3rem' }, 'By Task'), table([['Task'], ['Calls', 1], ['Tokens', 1], ['Cost per call', 1], ['Cost', 1], ['']], r.byTask.map((t) => h('tr', {}, h('td', {}, t.task), h('td', { class: 'n' }, fmt(t.calls)), h('td', { class: 'n' }, fmt(t.tokens)), h('td', { class: 'n' }, money(t.calls ? t.cost / t.calls : null)), h('td', { class: 'n' }, money(t.cost)), h('td', {}, bar(t.cost, maxTask, 'var(--brand-fill)'))))),
    h('h3', { style: 'margin:1rem 0 .3rem' }, 'Who does what'), table([['Person'], ['Task'], ['Calls', 1], ['Tokens', 1], ['Cost', 1]], r.byUserTask.map((x) => h('tr', {}, h('td', {}, x.who), h('td', {}, x.task), h('td', { class: 'n' }, fmt(x.calls)), h('td', { class: 'n' }, fmt(x.tokens)), h('td', { class: 'n' }, money(x.cost))))),
    h('h3', { style: 'margin:1rem 0 .3rem' }, 'By Day (UTC)'), table([['Day (UTC)'], ['Calls', 1], ['Cost', 1], [''], ...MEM], r.byDay.map((d) => h('tr', {}, h('td', {}, d.day), h('td', { class: 'n' }, fmt(d.calls)), h('td', { class: 'n' }, money(d.cost)), h('td', {}, bar(d.cost, maxDay)), mem(d)))),
    h('p', { class: 'muted', style: 'font-size:13px' }, 'Memory: Estimate With AI keeps the plans and the conversation in the AI service\'s memory for one hour, so the next message reads them from memory at a small part of the price. Read From Memory and Saved To Memory are tokens. A Cold Start is a message after the first in a conversation where the plans had to be read and paid for again (it saved more to memory than it read from it); it can also follow newly added plans or a change of model in Admin. Memory Saved is what the tokens read from memory would have cost at the input price, less what they did cost. It does not take off the extra cost of saving to memory.'),
    r.byMonth.length ? h('div', {}, h('h3', { style: 'margin:1rem 0 .3rem' }, 'By Month (UTC)'), table([['Month (UTC)'], ['Calls', 1], ['Tokens', 1], ['Cost', 1]], r.byMonth.map((m) => h('tr', {}, h('td', {}, m.month), h('td', { class: 'n' }, fmt(m.calls)), h('td', { class: 'n' }, fmt(m.tokens)), h('td', { class: 'n' }, money(m.cost)))))) : '',
    h('h3', { style: 'margin:1rem 0 .3rem' }, 'Latest Calls'), table([['When (Eastern)'], ['Person'], ['Task'], ['What it read'], ['Model'], ['In', 1], ['Out', 1], ['Cost', 1]], r.recent.map((c) => h('tr', {}, h('td', {}, new Date(c.at).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })), h('td', {}, c.who), h('td', {}, c.task), h('td', { class: 'muted' }, c.label || ''), h('td', { class: 'muted' }, c.model || ''), h('td', { class: 'n' }, fmt(c.input)), h('td', { class: 'n' }, fmt(c.output)), h('td', { class: 'n' }, money(c.cost))))),
    h('details', { style: 'margin-top:1rem;border-top:1px solid var(--line);padding-top:.8rem' }, h('summary', {}, 'Prices Used (US$ per million tokens)'),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, th('Model'), th('Input', 1), th('Output', 1), th('Read From Memory', 1), th('Saved To Memory (5 Minutes)', 1), th('Saved To Memory (1 Hour)', 1))), h('tbody', {}, r.prices.filter((p) => shown.has(p.model)).map((p) => h('tr', {}, h('td', {}, p.model), h('td', { class: 'n' }, p.input.toFixed(2)), h('td', { class: 'n' }, p.output.toFixed(2)), h('td', { class: 'n' }, p.cacheRead.toFixed(2)), h('td', { class: 'n' }, p.cacheWrite.toFixed(2)), h('td', { class: 'n' }, p.cacheWrite1h.toFixed(2))))))),
      h('p', { class: 'muted', style: 'font-size:13px' }, 'Each call is priced the moment it finishes, from Anthropic\'s list prices. An answer that was cut short has its output estimated from the text received, and its line under Latest Calls says so; an answer still being written says not finished. Plan pages and conversation read from memory are counted at the Read From Memory price; what Estimate With AI saves to memory is kept one hour and counted at the one-hour price. Failed calls are not counted. The full list can be exported from Reports → AI usage.')));
}
// Super Admin only: one month, the platform's own count checked against Anthropic's reports, token kind by token kind and in dollars.
async function aiBilledCard() {
  const nowM = new Date().toISOString().slice(0, 7), month = state.aiBillMonth || nowM, r = await api('GET', `/ai/billed?month=${month}`); const th = (t, n) => h('th', { class: n ? 'n' : '' }, t);
  const money = (v) => (v == null ? '—' : '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })), fmt = (n) => Number(n).toLocaleString();
  const signed = (v) => (v > 0 ? '+' : v < 0 ? '-' : '') + money(Math.abs(v)), signedN = (v) => (v > 0 ? '+' : '-') + fmt(Math.abs(v));
  const when = (t) => new Date(t).toLocaleString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' UTC';
  // every month since the first recorded call (the server lists them), newest first
  const months = [...new Set([...(r.months || []), nowM, month])].sort().reverse();
  const pick = h('select', { 'aria-label': 'Month', onchange: (e) => { state.aiBillMonth = e.target.value; render(); } }, months.map((m) => h('option', { value: m, selected: m === month }, new Date(m + '-15').toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }))));
  const kpi = (l, v, sub2) => h('div', { class: 'kpi' }, h('div', { class: 'l' }, l), h('div', { class: 'v' }, v), sub2 ? h('div', { class: 'muted', style: 'font-size:12px' }, sub2) : '');
  const KIND = [['plain', 'Plain Input'], ['write5m', 'Saved To Memory 5 Minutes'], ['write1h', 'Saved To Memory 1 Hour'], ['read', 'Read From Memory'], ['output', 'Output']];
  const c = r.compared, live = r.connected && !r.error && !r.unavailable, unp = r.estimate.unpriced || 0;
  const scope = r.scope === 'workspace' ? 'This Platform\'s Workspace Only' : 'Your Whole Anthropic Account (anything else using the account is included)';
  // what one line of the check says: Matches, Not In Yet, or each kind that differs with its size and the most likely reason
  const gaps = (x) => KIND.filter(([k]) => x.diff && x.diff[k] !== 0).map(([k, l]) => `${l}: Anthropic has ${fmt(Math.abs(x.diff[k]))} ${x.diff[k] > 0 ? 'more' : 'fewer'}`).concat(x.diff && Math.abs(x.diff.cost) >= 0.005 ? [`Dollars: Anthropic is ${money(Math.abs(x.diff.cost))} ${x.diff.cost > 0 ? 'higher' : 'lower'}`] : []);
  const verdict = (result, lines, reasons) => result === 'match' ? h('span', { class: 'pill Valid' }, 'Matches') : result === 'notIn' ? h('span', { class: 'pill Pending', title: r.reasons.notIn }, 'Not In Yet')
    : result === 'diff' ? h('div', {}, h('span', { class: 'pill Missing' }, 'Difference'), lines.map((t) => h('div', { style: 'font-size:12px' }, t)), reasons.map((k) => h('div', { class: 'muted', style: 'font-size:12px' }, 'Most likely: ' + (r.reasons[k] || r.reasons.unknown)))) : '—';
  // one token figure: the platform's count, Anthropic's under it, and the difference when Anthropic has reported the day in full
  const cell = (p, a, d) => h('td', { class: 'n' }, h('div', {}, fmt(p)), a == null ? '' : h('div', { class: 'muted' }, fmt(a)), d ? h('div', { class: 'neg' }, signedN(d)) : '');
  const dayRow = (d) => h('tr', {}, h('td', {}, d.day), h('td', { class: 'n' }, money(d.estimate)), h('td', { class: 'n' }, live ? money(d.list) : '—'), h('td', { class: 'n' }, live ? money(d.billed) : '—'),
    h('td', { class: 'n' + (d.diff ? ' neg' : '') }, d.diff == null ? '—' : signed(d.diff)), h('td', {}, verdict(d.result, d.result === 'diff' ? ['See the token check below.'] : [], d.reasons || [])));
  const tokRow = (x) => h('tr', {}, h('td', {}, x.day), h('td', {}, x.model), KIND.map(([k]) => cell(x.platform[k], x.anthropic ? x.anthropic[k] : live && x.settled ? 0 : null, x.diff ? x.diff[k] : 0)),   // no Anthropic figure, not a 0, on a day that is not in yet
    h('td', { class: 'n' }, h('div', {}, money(x.platform.cost)), live && (x.anthropic || x.settled) ? h('div', { class: 'muted' }, money(x.anthropic ? x.anthropic.list : 0)) : '', x.diff && Math.abs(x.diff.cost) >= 0.005 ? h('div', { class: 'neg' }, signed(x.diff.cost)) : ''),
    h('td', {}, verdict(x.result, gaps(x), x.reason && x.result === 'diff' ? [x.reason] : [])));
  const t = r.total;
  return h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, 'Monthly AI Bill'), pick),
    h('div', { class: 'grid kpis' }, kpi('Platform Figure', money(r.estimate.total), `${fmt(r.estimate.calls)} calls, priced at list price as they happened`),
      kpi('Anthropic At List Price', r.connected ? money(r.billedList) : 'Not connected', r.refreshedAt ? 'current through ' + when(r.refreshedAt) : r.connected ? 'no figures from Anthropic yet' : 'add the Admin API key'),
      r.connected ? kpi('Billed By Anthropic', money(r.billed), r.billed == null ? '' : r.discount ? `after discounts of ${money(r.discount)}` : 'no discount: the same as list price') : '',
      // The Difference covers only the days that are in, so with days left out it is not the two tiles beside it subtracted: the tile says so
      // and shows the two figures it did compare. With no day in there is nothing to compare, and it shows a dash, not $0.00.
      live && c ? kpi(c.days && c.notIn ? 'Difference (Days That Are In)' : 'Difference', c.days ? signed(c.difference) : '—', c.days ? `list price to list price, ${c.days} day${c.days === 1 ? '' : 's'} through ${c.through}${c.notIn ? `: platform ${money(c.platform)} against Anthropic ${money(c.list)}; ${c.notIn} not in yet and left out` : ''}` : 'no day is in from Anthropic yet') : ''),
    r.connected ? h('p', { style: 'font-size:13px' }, 'Compared With: ', h('strong', {}, scope), '.') : '',
    unp ? h('p', { class: 'notice warn', style: 'font-size:13px' }, `${fmt(unp)} call${unp === 1 ? '' : 's'} this month had no price on file. ${unp === 1 ? 'It counts' : 'They count'} as $0 in the Platform Figure, so it is lower than the real cost. When a price for the model is added, the platform prices ${unp === 1 ? 'it' : 'them'} from the stored tokens the next time it starts.`) : '',
    r.error ? h('p', { class: 'err' }, r.error) : '', r.unavailable ? h('p', { class: 'notice warn', style: 'font-size:13px' }, r.unavailable) : '',
    r.connected ? '' : h('p', { class: 'muted', style: 'font-size:13px' }, 'To check the platform against Anthropic, the owner creates an Admin API key in the Anthropic Console (Settings, Admin Keys) and adds it on Render as ANTHROPIC_ADMIN_KEY. Never paste the key anywhere else.'),
    live && c && c.discount ? h('p', { class: 'muted', style: 'font-size:13px' }, `For the days compared: Anthropic at list price ${money(c.list)}, billed after discounts ${money(c.billed)} (a discount of ${money(c.discount)}). The Difference uses the list price, because the Platform Figure is priced at list price.`) : '',
    r.byModel.length ? h('p', { class: 'muted', style: 'font-size:13px' }, 'Anthropic at list price by model: ' + r.byModel.map((m) => `${m.model} ${money(m.list)}`).join(' · ')) : '',
    r.byKey.length ? h('p', { class: 'muted', style: 'font-size:13px' }, 'Anthropic at list price by API key: ' + r.byKey.map((k) => `${k.id || 'No API Key (Console And Sign-Ins)'} ${money(k.list)}`).join(' · ') + '. The platform uses one key; every other line is other use of the account.') : '',
    r.days.length ? h('div', {}, h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, th('Day (UTC)'), th('Platform Figure', 1), th('Anthropic At List Price', 1), th('Billed By Anthropic', 1), th('Difference', 1), th('Result'))),
      h('tbody', {}, r.days.map(dayRow), live && c ? h('tr', { style: 'font-weight:600' }, h('td', {}, c.notIn ? 'Month Total (Days That Are In)' : 'Month Total'), h('td', { class: 'n' }, money(c.platform)), h('td', { class: 'n' }, money(c.list)), h('td', { class: 'n' }, money(c.billed)), h('td', { class: 'n' + (c.difference ? ' neg' : '') }, signed(c.difference)), h('td', {})) : ''))),
      h('h3', { style: 'margin:1rem 0 .3rem' }, 'Check Against Anthropic: Tokens By Day And Model'),
      h('p', { class: 'muted', style: 'font-size:13px' }, live ? 'Every time the AI loads the plans is counted here: sent in full (Plain Input), saved to memory for 5 minutes or 1 hour, or read from memory. In each cell the platform\'s count is on top, Anthropic\'s is under it, and a third line shows the difference (Anthropic less the platform) when they are not the same.' : 'What the platform recorded, by kind of token. Anthropic\'s counts appear beside them once the Admin API key is connected.'),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, th('Day (UTC)'), th('Model'), KIND.map(([, l]) => th(l, 1)), th('Dollars At List Price', 1), th('Result'))),
        h('tbody', {}, r.rows.map(tokRow), live && t ? h('tr', { style: 'font-weight:600' }, h('td', {}, c.notIn ? 'Month Total (Days That Are In)' : 'Month Total'), h('td', {}), KIND.map(([k]) => cell(t.platform[k], t.anthropic[k], t.diff[k])),
          h('td', { class: 'n' }, h('div', {}, money(t.platform.cost)), h('div', { class: 'muted' }, money(t.anthropic.list)), Math.abs(t.diff.cost) >= 0.005 ? h('div', { class: 'neg' }, signed(t.diff.cost)) : ''), h('td', {})) : '')))) : h('p', { class: 'muted' }, 'No AI use this month.'),
    h('p', { class: 'muted', style: 'font-size:12px;margin-top:.5rem' }, 'Days and months are in UTC, the way Anthropic bills. A call made in the evening Eastern time can fall on the next day. Anthropic\'s figures arrive 4 to 24 hours after the calls and can still change later; a day Anthropic has not reported in full is marked Not In Yet and left out of the Difference, so it compares like with like. Credits and auto-reload charges are not part of Anthropic\'s report; they are in the Anthropic Console under Billing.'));
}


// Login time (Admin, Company; Super Admin and Sub Admin): who is signed in and active in the last 15 minutes, and today's active hours per person.
async function loginTimeCard() {
  const r = await api('GET', '/admin/login-time'); const th = (t, n) => h('th', { class: n ? 'n' : '' }, t);
  const openReport = () => { state.report = { source: 'login_time', columns: null, filters: [], groupBy: '', measures: [], sort: { col: '', dir: 'desc' }, dateRange: { col: '', from: '', to: '' } }; state.reportResult = null; location.hash = '#/reports'; };
  const table = (head, rows, empty) => (rows.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, head.map(([t, n]) => th(t, n)))), h('tbody', {}, rows))) : h('p', { class: 'muted' }, empty));
  return h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, 'Login Time'), h('button', { class: 'small', onclick: openReport }, 'Open Login Time Report')),
    h('h3', { style: 'margin:.6rem 0 .3rem' }, `Signed In Now (${r.now.length})`),
    table([['User'], ['Access level'], ['Last active'], ['Signed in'], ['How']], r.now.map((u) => h('tr', {}, h('td', {}, u.user), h('td', {}, u.role), h('td', {}, u.lastActive), h('td', {}, u.signedIn || ''), h('td', {}, u.method || ''))), 'Nobody has been active in the last 15 minutes.'),
    h('h3', { style: 'margin:1rem 0 .3rem' }, `Today (${day(r.date)})`),
    table([['User'], ['Active hours', 1], ['First activity'], ['Last activity'], ['Sign-ins', 1]], r.today.map((u) => h('tr', {}, h('td', {}, u.user), h('td', { class: 'n' }, u.activeHours.toFixed(1)), h('td', {}, u.firstActivity), h('td', {}, u.lastActivity), h('td', { class: 'n' }, String(u.signIns)))), 'No activity yet today.'),
    h('p', { class: 'muted', style: 'font-size:12px;margin-top:.5rem' }, 'Active time adds up the gaps between a person\'s clicks and page loads that are 15 minutes or less; a longer gap is counted as away. Times are Eastern. The time clock is not included.'));
}


// ------------------------------------------------------------------ messages and to-dos
const LINK_KINDS = [['project', 'Project'], ['document', 'Document'], ['vendor', 'Subcontractor'], ['supplier', 'Vendor'], ['receipt', 'Receipt'], ['opportunity', 'Opportunity']];
// A small "attach a record" control: choose a kind, search, click a result. Used by messages and to-dos alike.
function linkPicker(initial = []) {
  const chosen = [...initial]; const chips = h('div', { class: 'row', style: 'gap:.4rem;margin-bottom:.4rem' }); const results = h('div');
  const kind = h('select', {}, LINK_KINDS.map(([v, l]) => h('option', { value: v }, l))); const term = h('input', { placeholder: 'Search to attach…' });
  const drawChips = () => chips.replaceChildren(...chosen.map((c, i) => h('span', { class: 'pill', style: 'cursor:pointer', title: 'Remove', onclick: () => { chosen.splice(i, 1); drawChips(); } }, `${c.label} ×`)));
  const search = async () => { try { const r = await api('GET', `/search/records?kind=${kind.value}&q=${encodeURIComponent(term.value)}`); results.replaceChildren(...r.map((x) => h('button', { type: 'button', class: 'small', style: 'margin:.15rem', onclick: () => { if (!chosen.some((c) => c.id === x.id && c.kind === x.kind)) chosen.push(x); drawChips(); } }, x.label)), r.length ? '' : h('span', { class: 'muted' }, 'No matches.')); } catch (e) { results.replaceChildren(h('span', { class: 'muted' }, e.message)); } };
  term.oninput = search; kind.onchange = search; drawChips();
  return { el: h('div', {}, chips, h('div', { class: 'row' }, kind, term), results), get: () => chosen.map((c) => ({ kind: c.kind, id: c.id })) };
}
// Photos (mostly screenshots) on a message, to-do or comment. Each one is uploaded as soon as it is picked, pasted (Ctrl+V in the
// text box) or dropped on the text box, and is attached when the message is sent. Up to 10 at a time.
const PHOTO_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp';
function photoPicker(err) {
  const items = [], strip = h('div', { class: 'photo-strip' }), status = h('span', { class: 'muted', style: 'font-size:12px' });
  let uploading = 0;
  const input = h('input', { type: 'file', accept: PHOTO_ACCEPT, multiple: true, style: 'display:none' });
  // the photo ids also sit in a hidden field, so a window with photos counts as filled in (a click outside asks before closing)
  const held = h('input', { type: 'hidden', value: '' });
  const draw = () => (held.value = items.map((p) => p.id).join(','), strip.replaceChildren(...items.map((p) => h('div', { class: 'photo-thumb' }, h('a', { href: `/api/message-photos/${p.id}`, target: '_blank', rel: 'noopener', title: p.name }, h('img', { src: `/api/message-photos/${p.id}`, alt: p.name })),
    h('button', { type: 'button', class: 'photo-x', title: 'Take this photo off', 'aria-label': 'Take this photo off', onclick: () => { items.splice(items.indexOf(p), 1); draw(); api('DELETE', `/message-photos/${p.id}`).catch(() => {}); } }, '×')))));
  const add = async (files) => {
    for (const f of files) {
      if (items.length + uploading >= 10) { notice(err, 'Attach up to 10 photos at a time.'); break; }
      uploading += 1; status.textContent = 'Uploading…';
      try { items.push(await uploadFile('/message-photos', f.name ? f : new File([f], 'screenshot.png', { type: f.type }))); draw(); } catch (e) { notice(err, e.message); } finally { uploading -= 1; if (!uploading) status.textContent = ''; }
    }
  };
  const images = (list) => [...(list || [])].filter((f) => /^image\//.test(f.type));
  input.onchange = () => { const fs = [...input.files]; input.value = ''; add(fs); };
  // a screenshot pasted, or a picture dropped, on the text box is attached; pasted text still goes in as text
  const listen = (box) => {
    box.addEventListener('paste', (e) => { const fs = images(e.clipboardData?.files); if (fs.length) { e.preventDefault(); add(fs); } });
    box.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
    box.addEventListener('drop', (e) => { const fs = images(e.dataTransfer?.files); if (fs.length) { e.preventDefault(); add(fs); } });
    return box;
  };
  return { el: h('div', {}, h('div', { class: 'row', style: 'gap:.5rem;align-items:center' }, h('button', { type: 'button', class: 'small', onclick: () => input.click() }, 'Attach Photos'), h('span', { class: 'muted', style: 'font-size:12px' }, 'Or paste a screenshot (Ctrl+V) in the text box.'), status), strip, input, held),
    listen, get: () => items.map((p) => p.id), count: () => items.length,
    // sending waits for photos still uploading, so none is left behind
    ready: () => { if (uploading) throw new Error('Wait for the photos to finish uploading, then send.'); },
    clear: () => { items.length = 0; draw(); } };
}
// The photos on something already sent: small pictures; click one to see it full size.
// remove(p), where given, puts a × on the photos it returns true for (a to-do's own photos, for the people who may take one off).
const photoStrip = (photos, big, remove) => (photos?.length ? h('div', { class: 'photo-strip' + (big ? ' big' : '') }, photos.map((p) => h('div', { class: 'photo-thumb' },
  h('a', { href: `/api/message-photos/${p.id}`, target: '_blank', rel: 'noopener', title: p.name }, h('img', { src: `/api/message-photos/${p.id}`, alt: p.name, loading: 'lazy' })),
  remove?.can(p) ? h('button', { type: 'button', class: 'photo-x', title: 'Take this photo off the to-do', 'aria-label': 'Take this photo off the to-do', onclick: () => remove.run(p) }, '×') : ''))) : '');
const linkChips = (links) => (links || []).map((l) => h('a', { class: 'pill', style: 'margin-right:.3rem;text-decoration:none', href: l.route || '#', target: l.route && l.route.startsWith('/api') ? '_blank' : null }, l.label));
async function messagesView(id) {
  const tab = id === 'todos' ? 'todos' : 'conv'; const err = h('div');
  let b = { unread: 0, total: 0 }; try { b = await api('GET', '/messages/badge'); } catch { /* the tabs just show no numbers */ }
  const bub = (n, hot) => (n ? h('span', { class: 'bubble' + (hot ? ' hot' : ''), style: 'display:inline-block' }, n) : '');
  const tabs = h('div', { class: 'tabs' }, h('a', { class: tab === 'conv' ? 'on' : '', href: '#/messages' }, 'Conversations', bub(b.unread)), h('a', { class: tab === 'todos' ? 'on' : '', href: '#/messages/todos' }, 'To-Do List', bub(b.total - b.unread, b.overdue > 0)));
  return shell('messages', [h('h1', {}, 'Messages & to-dos'), tabs, err, tab === 'todos' ? await todosPanel(err) : await conversationsPanel(id, err)]);
}
async function conversationsPanel(openId, err) {
  const [threads, dir] = await Promise.all([api('GET', '/threads'), api('GET', '/team/directory')]); const others = dir.filter((u) => u.id !== state.user.id);
  const compose = () => {
    const subject = h('input'), body = h('textarea', { rows: 4 }), lp = linkPicker(), perr = h('div'), ph = photoPicker(perr); ph.listen(body); const boxes = others.map((u) => { const c = h('input', { type: 'checkbox' }); c._id = u.id; return [u, c]; });
    formModal('New message', [field('To', h('div', { class: 'row' }, boxes.map(([u, c]) => h('label', { style: 'text-transform:none;letter-spacing:0;font-size:15px;font-weight:400;margin:0' }, c, ` ${u.name || u.email}${u.title ? ' · ' + u.title : ''}`))), 'wide'), field('Subject', subject, 'wide'), field('Message', body, 'wide'), field('Photos', h('div', {}, perr, ph.el), 'wide'), field('Attach records', lp.el, 'wide')],
      async () => { ph.ready(); const r = await api('POST', '/threads', { subject: subject.value, body: body.value, memberIds: boxes.filter(([, c]) => c.checked).map(([, c]) => c._id), links: lp.get(), photoIds: ph.get() }); location.hash = '#/messages/' + r.id; render(); }, 'Send');
  };
  const list = h('div', { class: 'card', style: 'padding:.4rem' }, threads.length ? threads.map((t) => h('a', { href: '#/messages/' + t.id, style: `display:block;padding:.6rem .7rem;border-radius:8px;text-decoration:none;color:inherit;${t.id === openId ? 'background:var(--navy-soft)' : ''}` },
    h('div', { style: 'font-weight:' + (t.unread ? '700' : '400') + ';font-family:Calibri,Carlito,sans-serif' }, t.subject, t.unread ? h('span', { class: 'pill Pending', style: 'margin-left:.4rem' }, t.unread) : ''), h('div', { class: 'muted', style: 'font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis' }, `${t.last_from}: ${t.last_body}`))) : h('p', { class: 'muted', style: 'padding:.6rem' }, 'No conversations yet.'));
  let pane = h('div', { class: 'card soon' }, 'Pick a conversation, or start a new one.');
  if (openId && openId !== 'todos') {
    const t = await api('GET', '/threads/' + openId); const body = h('textarea', { rows: 3, placeholder: 'Write a reply…' }); const lp = linkPicker(), ph = photoPicker(err); ph.listen(body);
    pane = h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, t.subject), h('span', { class: 'muted' }, t.members.map((m) => m.name || '').join(', '))),
      t.messages.map((m) => h('div', { style: `margin:.6rem 0;padding:.6rem .8rem;border-radius:10px;background:${m.mine ? 'var(--navy-soft)' : 'var(--surface-3)'}` }, h('div', { class: 'muted', style: 'font-size:12px' }, `${m.from} · ${new Date(m.at).toLocaleString()}`), m.body ? h('div', { style: 'white-space:pre-wrap' }, m.body) : '', photoStrip(m.photos, true), m.links.length ? h('div', { style: 'margin-top:.4rem' }, linkChips(m.links)) : '')),
      t.todos.length ? h('div', { style: 'margin:.8rem 0' }, h('label', {}, 'To-dos from this conversation'), t.todos.map((d) => h('div', {}, `${d.status === 'Done' ? '✓' : '○'} ${d.title}${d.dueDate ? ' · due ' + d.dueDate : ''}${d.assignedTo ? ' · ' + d.assignedTo : ''}`))) : '',
      h('div', { style: 'margin-top:1rem' }, body, h('div', { style: 'margin-top:.4rem' }, ph.el), h('div', { style: 'margin-top:.4rem' }, lp.el), h('div', { class: 'row', style: 'margin-top:.6rem;justify-content:space-between' }, h('button', { onclick: () => todoForm(null, openId, () => render()) }, '+ To-do from this conversation'), h('button', { class: 'primary', onclick: guard(err, async () => { ph.ready(); await api('POST', `/threads/${openId}/messages`, { body: body.value, links: lp.get(), photoIds: ph.get() }); render(); }) }, 'Send'))));
  }
  return h('div', {}, h('div', { class: 'row', style: 'margin-bottom:.8rem' }, h('button', { class: 'primary', onclick: compose }, '+ New message')), h('div', { class: 'msg-split', style: 'display:grid;grid-template-columns:minmax(220px,300px) 1fr;gap:1rem;align-items:start' }, list, pane));
}
const PRIORITY_PILL = { Urgent: 'Rejected', High: 'Pending', Normal: '', Low: '' };
const priorityPill = (p) => (p && p !== 'Normal' ? h('span', { class: 'pill ' + (PRIORITY_PILL[p] || ''), style: 'margin-right:.4rem' }, p) : '');
async function todoForm(todo, threadId, done) {
  const dir = await api('GET', '/team/directory');
  const f = { title: h('input', { value: todo?.title ?? '' }), notes: h('textarea', { rows: 2 }), start: h('input', { type: 'date', value: todo?.startDate ?? todayStr() }), due: h('input', { type: 'date', value: todo?.dueDate ?? '' }), who: h('select', {}, dir.map((u) => h('option', { value: u.id }, u.name || u.email))),
    pri: h('select', {}, ['Low', 'Normal', 'High', 'Urgent'].map((v) => h('option', { value: v }, v))) };
  f.notes.value = todo?.notes ?? ''; f.who.value = todo?.assignedToId || state.user.id; f.pri.value = todo?.priority || 'Normal'; const lp = linkPicker([]), perr = h('div'), ph = photoPicker(perr); ph.listen(f.notes);
  formModal(todo ? 'Edit To-Do' : 'Add a To-Do', [field('What needs doing', f.title, 'wide'), field('Notes', f.notes, 'wide'), field('Start', f.start), field('Due', f.due), field('Priority', f.pri), field('Assign to', f.who),
    h('div', { class: 'wide' }, h('label', {}, 'Photos (Optional)'), perr, todo?.photos?.length ? h('p', { class: 'muted', style: 'font-size:12px;margin:.1rem 0 .3rem' }, `This to-do has ${todo.photos.length} photo${todo.photos.length === 1 ? '' : 's'}. Photos you attach here are added to them.`) : '', ph.el),
    h('div', { class: 'wide' }, h('label', {}, 'Attach Records (Optional)'), lp.el, h('p', { class: 'muted', style: 'font-size:12px;margin:.2rem 0 0' }, 'Leave this empty for a general to-do that is not about any one project or record.'))],
    async () => { ph.ready(); const b = { title: f.title.value, notes: f.notes.value, startDate: f.start.value || null, dueDate: f.due.value || null, assignedToId: f.who.value, priority: f.pri.value, links: lp.get(), photoIds: ph.get() }; if (todo) await api('PUT', '/todos/' + todo.id, b); else await api('POST', '/todos', { ...b, threadId }); done(); }, todo ? 'Save' : 'Add To-Do');
}
// One to-do opened: its details, the notes log with comments from different people, and sending it on as a message.
async function todoDetail(t, done) {
  const err = h('div'), logBox = h('div'), dir = await api('GET', '/team/directory');
  const draw = async () => { const rows = await api('GET', `/todos/${t.id}/comments`); logBox.replaceChildren(...(rows.length ? rows.map((c) => h('div', { style: `margin:.35rem 0;padding:.45rem .7rem;border-radius:8px;background:${c.kind === 'System' ? 'transparent' : 'var(--navy-soft)'}` }, h('div', { class: 'muted', style: 'font-size:12px' }, `${c.kind === 'System' ? 'Log' : c.who || 'Someone'} · ${new Date(c.at).toLocaleString()}`), c.body ? h('div', { style: `white-space:pre-wrap;${c.kind === 'System' ? 'color:var(--muted);font-size:13px' : ''}` }, c.body) : '', photoStrip(c.photos))) : [h('p', { class: 'muted' }, 'Nothing logged yet.')])); };
  const text = h('textarea', { rows: 2, placeholder: 'Add a comment…' }), ph = photoPicker(err); ph.listen(text);
  const add = guard(err, async () => { ph.ready(); if (!text.value.trim() && !ph.count()) return; await api('POST', `/todos/${t.id}/comments`, { body: text.value, photoIds: ph.get() }); text.value = ''; ph.clear(); await draw(); });
  const sendOn = () => {
    const others = dir.filter((u) => u.id !== state.user.id), boxes = others.map((u) => { const c = h('input', { type: 'checkbox' }); c._id = u.id; return [u, c]; }), note = h('textarea', { rows: 2, placeholder: 'Optional note to go with it' });
    formModal('Send To-Do As A Message', [field('To', h('div', {}, boxes.map(([u, c]) => h('label', { style: 'display:block;text-transform:none;letter-spacing:0;font-size:15px;font-weight:400;margin:.15rem 0' }, c, ` ${u.name || u.email}${u.title ? ' · ' + u.title : ''}`))), 'wide'), field('Note', note, 'wide')],
      async () => { const r = await api('POST', `/todos/${t.id}/send`, { userIds: boxes.filter(([, c]) => c.checked).map(([, c]) => c._id), body: note.value }); location.hash = '#/messages/' + r.threadId; done(); }, 'Send');
  };
  const bg = modal(t.title, h('div', {}, err,
    h('div', { class: 'row', style: 'margin-bottom:.4rem' }, priorityPill(t.priority), h('span', { class: 'muted' }, `Assigned to ${t.assignedTo || '—'} · starts ${t.startDate || '—'} · due ${t.dueDate || '—'}${t.overdue ? ' · OVERDUE' : ''} · added by ${t.createdBy}`)),
    t.notes ? h('p', { style: 'white-space:pre-wrap' }, t.notes) : '', photoStrip(t.photos, true, { can: (p) => [p.byId, t.createdById].includes(state.user.id) || ['Super Admin', 'Sub Admin'].includes(state.user.role),
      run: guard(err, async (p) => { if (!confirm(`Take ${p.name} off this to-do?`)) return; await api('DELETE', `/message-photos/${p.id}`); bg.remove(); done(); }) }), t.links.length ? h('div', { style: 'margin:.3rem 0' }, linkChips(t.links)) : '',
    h('h3', { style: 'margin:.9rem 0 .2rem' }, 'Notes And Comments'), logBox, text, h('div', { style: 'margin-top:.4rem' }, ph.el),
    h('div', { class: 'row', style: 'margin-top:.6rem;justify-content:space-between' }, h('div', { class: 'row' }, h('button', { onclick: () => { bg.remove(); todoForm(t, null, done); } }, 'Edit'), h('button', { onclick: sendOn }, 'Send As Message')), h('button', { class: 'primary', onclick: add }, 'Add Comment'))));
  draw().catch((e) => notice(err, e.message));
}
async function todosPanel(err) {
  const view = state.todoView || { who: 'me', status: 'Open' };
  const rows = await api('GET', `/todos?status=${view.status}${view.who === 'me' ? '&assignedTo=me' : '&all=1'}`);
  const set = (k, v) => { state.todoView = { ...view, [k]: v }; render(); };
  const who = h('select', { onchange: (e) => set('who', e.target.value) }, [['me', 'Mine'], ['all', 'Everyone']].map(([v, l]) => h('option', { value: v }, l))); who.value = view.who;
  const status = h('select', { onchange: (e) => set('status', e.target.value) }, ['Open', 'Done'].map((v) => h('option', { value: v }, v))); status.value = view.status;
  if (view.who === 'me' && view.status === 'Open' && rows.some((t) => t.isNew)) { await api('POST', '/todos/seen', {}).catch(() => {}); }   // opening the list is seeing what is new
  return h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('div', { class: 'row' }, who, status), h('button', { class: 'primary', onclick: () => todoForm(null, null, render) }, '+ Add To-Do')),
    rows.length ? h('div', { class: 'scroll', style: 'margin-top:.6rem' }, h('table', {}, h('thead', {}, h('tr', {}, ['', 'To-Do', 'Priority', 'Attached', 'Assigned To', 'Starts', 'Due', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, rows.map((t) => h('tr', {}, h('td', {}, h('input', { type: 'checkbox', checked: t.status === 'Done' ? true : null, onchange: guard(err, async (e) => { await api('PUT', '/todos/' + t.id, { status: e.target.checked ? 'Done' : 'Open' }); render(); }) })), h('td', { style: 'white-space:normal' }, h('a', { href: 'javascript:void(0)', style: 'text-decoration:none;color:inherit;font-weight:600', onclick: () => todoDetail(t, render) }, t.title), t.isNew ? h('span', { class: 'pill Pending', style: 'margin-left:.4rem' }, 'New') : '', t.notes ? h('div', { class: 'muted', style: 'font-size:13px' }, t.notes) : '', t.photos?.length ? h('div', { class: 'muted', style: 'font-size:12px' }, `${t.photos.length} photo${t.photos.length === 1 ? '' : 's'}`) : ''), h('td', {}, priorityPill(t.priority) || h('span', { class: 'muted' }, 'Normal')), h('td', { style: 'white-space:normal' }, t.links.length ? linkChips(t.links) : h('span', { class: 'muted' }, 'General')), h('td', {}, t.assignedTo || '—'), h('td', {}, t.startDate || '—'),
        h('td', {}, t.dueDate || '—', t.overdue ? h('span', { class: 'pill Expired', style: 'margin-left:.4rem' }, 'Overdue') : ''), h('td', {}, h('button', { class: 'small', onclick: () => todoForm(t, null, render) }, 'Edit'), ' ', h('button', { class: 'small danger', onclick: guard(err, async () => { if (confirm('Delete this to-do?')) { await api('DELETE', '/todos/' + t.id); render(); } }) }, 'Delete'))))))) : h('p', { class: 'muted', style: 'margin-top:.8rem' }, view.status === 'Open' ? 'Nothing open. Add a to-do for yourself or anyone on the team.' : 'Nothing completed yet.'));
}



// ------------------------------------------------------------------ local folders (browser File System Access API)
// A web page cannot read your drives on its own. In Chrome or Edge you pick a folder once (for example your synced
// OneDrive or iCloud Drive folder) and grant access; then this page can create folders and save files inside it.
const hasFolderAccess = () => typeof window.showDirectoryPicker === 'function';
async function pickFolder() { return window.showDirectoryPicker({ mode: 'readwrite', id: 'byother-root' }); }
async function makePath(root, path) { let d = root; for (const part of path.split('/').filter(Boolean)) d = await d.getDirectoryHandle(part, { create: true }); return d; }
async function writeFile(dir, name, blob) { const safe = name.replace(/[\\/:*?"<>|]/g, '_'); const fh = await dir.getFileHandle(safe, { create: true }); const w = await fh.createWritable(); await w.write(blob); await w.close(); return safe; }
async function createProposalFolders(plan) { const root = await pickFolder(); const base = await makePath(root, plan.root); for (const f of plan.folders) await makePath(base, f); return `${root.name}/${plan.root}`; }
async function saveDocToFolder(doc) { const root = await pickFolder(); const res = await fetch(`/api/documents/${doc.id}/file`); if (!res.ok) throw new Error('Could not download that file.'); return `${root.name}/${await writeFile(root, doc.name.includes('.') ? doc.name : doc.name + '.pdf', await res.blob())}`; }
const folderNote = () => (hasFolderAccess() ? '' : h('p', { class: 'muted', style: 'font-size:13px' }, 'Saving to a folder on your computer works in Chrome or Edge on a desktop. In this browser, use the download links instead.'));

// ------------------------------------------------------------------ estimating (its own file)
dashboardUi.init({ api, state, render, shell });
proposals.init({ api, state });
estadmin.init({ api, state, render, uploadFile });
estimating.init({ api, state, render, shell, uploadFile, hasFolderAccess, createProposalFolders, folderNote, isSuper, canEstimate: () => ['Super Admin', 'Sub Admin', 'Estimator'].includes(state.user.role) });
const estimatingView = estimating.estimatingView;

// ------------------------------------------------------------------ admin
// Admin master records. Every section uses the same add/edit form as the rest of the app.
const POSITIONS = ['', 'Skilled Labor', 'Carpenter', 'Carpenter Helper', 'Foreman', 'Supervisor'];
const SECTIONS = [
  { kind: 'trades', title: 'Trades', one: 'trade', fields: [['name', 'Name', 'text'], ['sort', 'Order', 'number']], archive: 'archived' },
  { kind: 'gcs', title: 'GCs', one: 'GC', fields: [['name', 'Name', 'text'], ['contact_name', 'Contact Person', 'text'], ['email', 'Email', 'email'], ['phone', 'Phone', 'text'], ['address', 'Address', 'address']], archive: 'archived' },
  { kind: 'subcontractors', title: 'Subcontractors (labor, vetted)', one: 'subcontractor', fields: [['name', 'Name', 'text'], ['contact_name', 'Contact Person', 'text'], ['email', 'Email', 'email'], ['phone', 'Phone', 'text'], ['address', 'Address', 'address']], archive: 'archived', extra: (r, err) => (isSuper() && !r.verified ? [h('button', { class: 'small', title: 'Verify this subcontractor by hand so they can be paid', onclick: guard(err, async () => { if (confirm(`Verify ${r.name} without a complete, unexpired W-9 and insurance on file?\n\nOnly you can do this. They will be treated as verified and can be paid. You can take it back by editing them.`)) { await api('POST', `/admin/subcontractors/${r.id}/verify`, { override: true }); render(); } }) }, 'Verify')] : []) },
  { kind: 'suppliers', title: 'Vendors (materials, lodging, equipment, purchases)', one: 'vendor', fields: [['name', 'Name', 'text'], ['provider_type', 'Type', ['Materials', 'Hotel / Lodging', 'Equipment', 'Other purchase']], ['credit_limit', 'Credit limit', 'number'], ['statement_day', 'Statement Day (Closing Day Of Month)', ['', ...Array.from({ length: 31 }, (_, i) => String(i + 1))]], ['website', 'Website', 'text'], ['email', 'Email', 'email'], ['phone', 'Phone', 'text'], ['address', 'Address', 'address']], archive: 'archived' },
  { kind: 'employees', title: 'Employees (1099 crew, time clock)', one: 'employee', fields: [['name', 'Name', 'text'], ['position', 'Position', POSITIONS], ['pay_type', 'Pay type', ['hourly', 'daily']], ['hourly_rate', 'Rate ($/hr or $/day)', 'number'], ['phone', 'Phone', 'text'], ['email', 'Email', 'email'], ['address', 'Address (for the 1099)', 'address']], archive: 'active', invert: true, extra: (r, err) => [h('button', { class: 'small', onclick: () => pinForm(r) }, pinLabel(r))] },
];
const visibleFields = (sec) => sec.fields.filter(([k]) => !(sec.kind === 'employees' && ['pay_type', 'hourly_rate'].includes(k) && !isSuper()));
const tableCols = (sec) => [...visibleFields(sec).filter(([k]) => !['address', 'credit_limit', 'phone', 'email', 'pay_type', 'statement_day'].includes(k) || (sec.kind !== 'employees' && ['phone', 'email', 'credit_limit'].includes(k))), ...(sec.kind === 'subcontractors' ? [['_verified', 'Verification']] : []), ...(sec.kind === 'employees' ? [['_tax', '1099 Info']] : [])];
// Time clock PINs. Any PIN the office or the platform gives is a starter: it only leads to Choose Your PIN on the time clock, and the office never sees the PIN chosen there.
// Starter 0000 = still on the old automatic 0000 (automatic flag on, no phone number): the list has no Phone column, so the label is how the office finds these people.
const weakPin = (p) => { const d = [...p].map(Number), step = (n) => d.every((x, i) => !i || (x - d[i - 1] + 10) % 10 === n); return step(0) || step(1) || step(9); };
const last4 = (r) => String(r.phone || '').replace(/\D/g, '').slice(-4);
// (also a phone whose last 4 cannot be a PIN, such as 1111: the old automatic PIN, 0000 or those digits, is still in place)
const pinState = (r) => (!r.has_pin ? 'none' : !(r.pin_starter || r.pin_default) ? 'own' : r.pin_default && (last4(r).length < 4 || weakPin(last4(r))) ? 'zero' : 'starter');
const pinLabel = (r) => ({ none: 'PIN: None', own: 'Reset PIN', zero: 'PIN: Starter 0000', starter: 'PIN: Starter' })[pinState(r)];
const checkStarter = (p) => { if (!/^\d{4,8}$/.test(p)) throw new Error('A PIN is 4 to 8 digits.'); if (weakPin(p)) throw new Error('Choose a different starter PIN: not one digit repeated and not digits in a row like 1234.'); };
function pinForm(emp) {
  const pin = h('input', { type: 'password', inputmode: 'numeric', maxlength: 8, autocomplete: 'new-password', placeholder: '4 to 8 digits' }), err = h('div');
  const now = { none: 'This employee has no PIN, so their name is not on the Time Clock list. Give a starter PIN below, or add their phone number.', own: 'This employee chose their own PIN. If they forgot it, give a starter PIN below: they sign in with it once and choose a new one.', zero: 'This employee is still on an old easy starter PIN (0000, or digits like 1111 from their phone) and has not chosen their own PIN yet. Type a starter PIN below so nobody else can use the old one first.', starter: 'This employee has a starter PIN and has not chosen their own PIN yet.' }[pinState(emp)];
  formModal(`Time Clock PIN For ${emp.name}`, [h('p', { class: 'wide' }, now), field('Starter PIN', pin, 'wide'),
    h('div', { class: 'wide' }, h('button', { type: 'button', class: 'small', onclick: guard(err, async () => { await api('PUT', `/admin/employees/${emp.id}/pin`, { default: true }); render(); }) }, 'Use The Last 4 Of The Phone'), err),
    h('p', { class: 'muted wide' }, 'A starter PIN works until the employee signs in with it and chooses their own PIN, which the office never sees. Saving also clears a lockout and signs the employee out of the Time Clock on every phone.')], async () => { checkStarter(pin.value); await api('PUT', `/admin/employees/${emp.id}/pin`, { pin: pin.value }); render(); }, 'Save Starter PIN');
}
function recordForm(sec, rec, done) {
  const addr = visibleFields(sec).some(([, , t]) => t === 'address') ? addressBlock(api, { kind: 'other', init: rec ? { street: rec.address, city: rec.city, state: rec.state, zip: rec.zip, verified: rec.address_verified } : null, label: 'Address (optional)' }) : null;
  const inputs = Object.fromEntries(visibleFields(sec).filter(([, , t]) => t !== 'address').map(([k, , t]) => {
    const el = Array.isArray(t) ? h('select', {}, t.map((o) => h('option', { value: o }, o || '—'))) : h('input', { type: t === 'number' ? 'number' : t === 'email' ? 'email' : 'text', step: t === 'number' ? '0.01' : null });
    if (rec && rec[k] != null) el.value = rec[k];
    return [k, el];
  }));
  // A subcontractor's paperwork goes in right here: the W-9 and a certificate of insurance (with its expiry) or a workers' comp exemption.
  // Files are kept with the record and in its SharePoint folder; the address on the W-9 is compared with the verified address above.
  const docs = sec.kind === 'employees' ? (() => {   // a 1099 crew member's W-9: private to the owner and Sub Admin, and the address on it must match
    const have = rec?.w9, w9 = h('input', { type: 'file', accept: '.pdf,.png,.jpg,.jpeg' });
    return { employee: true, el: h('div', { class: 'wide', style: 'border-top:1px solid var(--line);margin-top:.4rem;padding-top:.6rem' }, h('label', {}, 'W-9 (Needed For The 1099)'), field('W-9 File', h('div', {}, w9, h('div', {}, have ? h('span', { class: 'ok', style: 'font-size:13px' }, 'W-9 on file. Choose a file to replace it.') : h('span', { class: 'muted', style: 'font-size:13px' }, 'No W-9 on file yet.')))), h('p', { class: 'muted', style: 'font-size:12px' }, 'It holds a tax number, so it stays private in the platform (not copied to SharePoint) and only the owner and Sub Admin can open it. The address you verify above must match the address on the W-9.')), w9 }; })() : sec.kind === 'subcontractors' ? (() => {
    const oerr = h('div'), have = rec?.docs || {}, w9 = h('input', { type: 'file', accept: '.pdf,.png,.jpg,.jpeg' }), kind = h('select', {}, h('option', { value: '' }, rec ? 'Leave as it is' : 'Add the insurance later'), h('option', { value: 'COI' }, 'Certificate Of Insurance (COI)'), h('option', { value: 'Exemption' }, 'Workers Comp Exemption')), file = h('input', { type: 'file', accept: '.pdf,.png,.jpg,.jpeg' }), exp = h('input', { type: 'date' });
    const status = (c, l) => (have[c] ? h('span', { class: 'ok', style: 'font-size:13px' }, `${l} on file${have[c].expires ? ' (expires ' + have[c].expires + ')' : ''}. Choose a file to replace it.`) : h('span', { class: 'muted', style: 'font-size:13px' }, `No ${l} on file yet.`));
    // Each file is read the moment it is chosen (one at a time): the W-9's address is checked against the one entered, and insurance fills in its type, expiry and coverages.
    const notes = { w9: h('div', { style: 'font-size:13px;margin:.3rem 0' }), insurance: h('div', { style: 'font-size:13px;margin:.3rem 0' }) }, polNote = h('div', { class: 'muted', style: 'font-size:11px;line-height:1.4;margin-top:.25rem' });
    let busy = false;
    const showPolicies = (policies, kindName, expires) => polNote.replaceChildren(...(policies?.length ? [h('div', {}, policies.map((p) => `${p.coverage}${p.expires ? ' · ends ' + p.expires : ' · date not found'}`).join('  |  ')), expires ? h('div', {}, `Expiration used: ${expires} (the earliest of these)`) : ''] : expires ? [h('div', {}, `${kindName === 'Exemption' ? 'Workers comp exemption' : 'Coverage'} · ends ${expires}`)] : []));
    showPolicies(have.COI?.policies || have.Exemption?.policies, have.COI ? 'COI' : 'Exemption', have.COI?.policies?.length ? have.COI.expires : have.Exemption?.expires);
    const say = (which, ...nodes) => notes[which].replaceChildren(...nodes.filter(Boolean));
    const line = (a) => [a.street, a.city, [a.state, a.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    const lock = (on) => { busy = on; w9.disabled = file.disabled = kind.disabled = on; };
    const readFile = async (input, which) => {
      const f = input.files[0]; if (!f) return; if (busy) { input.value = ''; return; }
      lock(true); say(which, h('span', { class: 'muted' }, `Reading ${f.name}…`));
      try {
        const e = addr ? addr.get() : {}, qs = new URLSearchParams({ name: inputs.name.value || '', street: e.street || '', city: e.city || '', state: e.state || '', zip: e.zip || '' });
        const r = await uploadFile(`/subcontractors/read-document?${qs}`, f);
        if (r.error) { say(which, h('span', { class: 'err' }, `Could not read ${f.name} automatically (${r.error}). Fill it in by hand.`)); return; }
        const out = [];
        if (which === 'w9') {
          if (r.kind !== 'W-9') out.push(h('div', { class: 'err' }, `This does not look like a W-9 (it looks like ${r.kind === 'COI' ? 'an insurance certificate' : r.kind === 'Exemption' ? 'a workers comp exemption' : 'another kind of document'}). Check that you chose the right file.`));
          else if (addr && r.address) {
            if (r.addressMatch === 'same') { addr.verifyNow(); out.push(h('div', { class: 'ok' }, `The address on the W-9 matches the address entered (${line(r.address)}). Checked.`)); }
            else if (r.addressMatch === 'none-entered') { addr.set(r.address, null, true); addr.verifyNow(); out.push(h('div', { class: 'ok' }, `Address filled in from the W-9: ${line(r.address)}.`)); }
            else { const before = addr.get(); addr.set(r.address, null, true); addr.verifyNow();
              out.push(h('div', { class: 'err' }, `The W-9 shows a different address than the one entered. The W-9 address is now filled in: ${line(r.address)}. ${before.street ? ` (You had entered: ${line(before)}.)` : ''}`, ' ', h('button', { type: 'button', class: 'small', onclick: () => { addr.set(before, null, true); addr.verifyNow(); say(which, h('span', { class: 'muted' }, 'Back to the address you entered.')); } }, 'Use The Address I Entered'))); }
          } else if (addr) out.push(h('div', { class: 'err' }, 'The address could not be read from the W-9. Enter it by hand.'));
          if (r.nameDiffers) out.push(h('div', { class: 'err' }, `The name on the W-9 (${r.name}) is different from the name entered.`));
        } else {
          if (r.kind === 'COI' || r.kind === 'Exemption') kind.value = r.kind; else out.push(h('div', { class: 'err' }, `This does not look like insurance or an exemption (it looks like ${r.kind === 'W-9' ? 'a W-9' : 'another kind of document'}). Check that you chose the right file.`));
          if (r.kind === 'COI' || r.kind === 'Exemption') {
            exp.value = r.expires || ''; showPolicies(r.policies, r.kind, r.expires);
            out.push(r.expires ? h('div', { class: 'ok' }, `${r.kind === 'COI' ? 'Certificate' : 'Exemption'} read. Expiration set to ${r.expires}${r.policies.length > 1 ? ' (the earliest of the coverages)' : ''}.`) : h('div', { class: 'err' }, 'The expiration date could not be read. Enter it.'));
            if (addr && r.address) {
              if (r.addressMatch === 'none-entered') { addr.set(r.address, null, true); addr.verifyNow(); out.push(h('div', { class: 'ok' }, `Address filled in from the document: ${line(r.address)}.`)); }
              else if (r.addressMatch === 'different') out.push(h('div', { class: 'err' }, `The address on this document (${line(r.address)}) is different from the address above. The address above was kept.`));
            }
          }
        }
        for (const wmsg of (r.warnings || []).slice(0, 2)) out.push(h('div', { class: 'muted' }, wmsg));
        say(which, ...out);
      } catch (e) { say(which, h('span', { class: 'err' }, e.message)); } finally { lock(false); }
    };
    w9.onchange = () => readFile(w9, 'w9'); file.onchange = () => readFile(file, 'insurance');
    const overrideRow = isSuper() && rec?.override ? h('div', { class: 'wide' }, h('p', { class: 'muted', style: 'margin:.2rem 0' }, 'This subcontractor was verified by hand (an override), not by its documents.'), h('button', { type: 'button', class: 'small', onclick: guard(oerr, async () => { await api('POST', `/admin/subcontractors/${rec.id}/verify`, { override: false }); render(); }) }, 'Remove The Override')) : '';
    return { el: h('div', { class: 'wide', style: 'border-top:1px solid var(--line);margin-top:.4rem;padding-top:.6rem' }, overrideRow, h('label', {}, 'Documents (needed before this subcontractor can be paid)'), h('div', { class: 'form' }, field('W-9', h('div', {}, w9, h('div', {}, status('W-9', 'W-9')), notes.w9)), field('Insurance', h('div', {}, kind, polNote)), field('Insurance File', h('div', {}, file, h('div', {}, status('COI', 'Certificate'), ' ', status('Exemption', 'Exemption')))), field('Insurance Expires', exp), h('div', { class: 'wide' }, notes.insurance)),
      h('p', { class: 'muted', style: 'font-size:12px' }, 'Choose a file and it is read right away: the address on the W-9 is compared with the one above, and an insurance certificate fills in its type and the earliest date any coverage ends. One file at a time.'), h('p', { class: 'muted', style: 'font-size:12px' }, 'A W-9 and an insurance certificate that has not expired (or a workers comp exemption) make a subcontractor verified. The files are also saved in SharePoint under ByOther / Subcontractors / this company or person.'), oerr),
      w9, kind, file, exp, busy: () => busy }; })() : null;
  const pin = sec.kind === 'employees' && !rec ? h('input', { type: 'password', inputmode: 'numeric', maxlength: 8, autocomplete: 'new-password', placeholder: 'Empty = last 4 of the phone' }) : null;
  formModal(rec ? `Edit ${rec.name}` : `Add ${sec.one}`, [...visibleFields(sec).filter(([, , t]) => t !== 'address').map(([k, l]) => field(l, inputs[k])), addr ? h('div', { class: 'wide' }, addr.head, addr.el) : '', docs ? docs.el : '', pin ? field('Starter PIN (Optional)', pin) : ''], async () => {
    if (pin && pin.value) checkStarter(pin.value);   // before the employee is saved: the PIN goes in a second request, and a refused one would leave the person half added
    if (docs && docs.busy && docs.busy()) throw new Error('Wait for the document to finish reading.');
    const body = {}; if (addr) Object.assign(body, addr.payload()); for (const [k, , t] of visibleFields(sec).filter(([, , t]) => t !== 'address')) { const v = inputs[k].value; if (t === 'number') { if (v !== '') body[k] = Number(v); } else if (v !== '' || rec) body[k] = v; }
    const saved = await api(rec ? 'PUT' : 'POST', `/admin/${sec.kind}${rec ? '/' + rec.id : ''}`, body);
    if (pin && pin.value) await api('PUT', `/admin/employees/${saved.id}/pin`, { pin: pin.value });
    if (docs) {
      const up = async (cat, f, extra = '') => { const r = await uploadFile(`/documents/upload?category=${encodeURIComponent(cat)}&subcontractorId=${saved.id}${extra}`, f); return r; };
      if (docs.employee) {
        const empUp = docs.w9.files[0] ? await uploadFile(`/documents/upload?category=W-9&employeeId=${saved.id}`, docs.w9.files[0]) : null; const e = (await api('GET', '/admin/employees')).find((x) => x.id === saved.id);
        if (e && (empUp || !e.tax_ready)) { done(); modal(e.tax_ready ? `${e.name}: 1099 Information Is Complete` : `${e.name}: 1099 Information Is Not Complete`, h('div', {}, e.tax_ready ? h('p', { class: 'ok' }, 'The address is verified and matches the W-9.') : [h('p', {}, 'Still needed:'), h('ul', {}, e.tax_blockers.map((b) => h('li', {}, b)))], e.name_note ? h('p', { class: 'muted' }, e.name_note) : '')); return; }
        done(); return;
      }
      if (docs.w9.files[0]) await up('W-9', docs.w9.files[0]);
      if (docs.kind.value) { if (!docs.file.files[0]) throw new Error('Choose the insurance file.'); if (docs.kind.value === 'COI' && !docs.exp.value) throw new Error('Enter when the certificate of insurance expires.'); await up(docs.kind.value, docs.file.files[0], docs.exp.value ? `&expiresOn=${docs.exp.value}` : ''); }
      const v = (await api('GET', '/compliance/vendors')).find((x) => x.id === saved.id);
      if (v) { done(); modal(v.verified ? `${v.name} Is Verified` : `${v.name} Is Not Verified Yet`, h('div', {}, v.verified ? h('p', { class: 'ok' }, 'The W-9 and insurance are on file. This subcontractor can be paid.') : [h('p', {}, 'They cannot be paid until:'), h('ul', {}, v.blockers.map((b) => h('li', {}, b)))], v.folderUrl ? h('p', {}, h('a', { href: v.folderUrl, target: '_blank', rel: 'noopener' }, 'Open Their SharePoint Folder')) : '')); return; }
    }
    done();
  }, rec ? 'Save' : 'Add');
}
let showOneTime = false;
async function adminSection(sec) {
  const all = await api('GET', '/admin/' + sec.kind), oneTime = sec.kind === 'suppliers' ? all.filter((r) => r.one_time) : [], rows = sec.kind === 'suppliers' && !showOneTime ? all.filter((r) => !r.one_time) : all; const err = h('div'); const cols = tableCols(sec);
  const isOff = (r) => (sec.invert ? r[sec.archive] === false : r[sec.archive] === true);
  const flag = (r) => (sec.invert ? !r[sec.archive] : !r[sec.archive]);
  return h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, sec.title), h('button', { class: 'primary', onclick: () => recordForm(sec, null, render) }, `+ Add ${sec.one}`)), err,
    oneTime.length ? h('label', { style: 'display:flex;gap:.5rem;align-items:center;text-transform:none;letter-spacing:0;font-weight:400;font-size:14px' }, h('input', { type: 'checkbox', checked: showOneTime || null, onchange: (e) => { showOneTime = e.target.checked; render(); } }), `Show ${oneTime.length} one-time vendor${oneTime.length === 1 ? '' : 's'} (single purchases that were not saved to the list)`) : '',
    rows.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, cols.map(([, l]) => h('th', {}, l)), h('th'))),
      h('tbody', {}, rows.map((r) => h('tr', { class: isOff(r) ? 'muted' : '' }, cols.map(([k]) => (k === '_tax' ? h('td', { style: 'white-space:normal;min-width:13rem' }, h('span', { class: 'pill ' + (r.tax_ready ? 'Valid' : 'Expired'), title: (r.tax_blockers || []).join('; ') }, r.tax_ready ? 'Ready' : 'Not Ready'), r.tax_ready ? '' : h('div', { class: 'muted', style: 'font-size:12px' }, (r.tax_blockers || []).slice(0, 2).join('; ')), r.name_note ? h('div', { class: 'muted', style: 'font-size:12px' }, r.name_note) : '', r.address_verified && ['Unread', 'Mismatch'].includes(r.address_match) && r.w9 ? h('div', {}, h('button', { class: 'small', style: 'margin-top:.3rem', onclick: guard(err, async () => { if (confirm(`Compare the address on the W-9 with ${[r.address, r.city, [r.state, r.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')}. Are they the same place?`)) { await api('POST', `/admin/employees/${r.id}/confirm-address`, {}); render(); } }) }, 'The W-9 Shows This Address')) : '') : k === '_verified' ? h('td', { style: 'white-space:normal' }, h('span', { class: 'pill ' + (r.verified ? 'Valid' : 'Expired'), title: (r.blockers || []).join('; ') }, r.verified ? 'Verified' : 'Unverified'), r.verified ? '' : h('div', { class: 'muted', style: 'font-size:12px' }, (r.blockers || []).slice(0, 2).join('; ')), r.folder_url ? h('div', {}, h('a', { href: r.folder_url, target: '_blank', rel: 'noopener', style: 'font-size:12px' }, 'SharePoint Folder')) : '') : h('td', {}, r[k] ?? ''))), h('td', {},
        h('button', { class: 'small', onclick: () => recordForm(sec, r, render) }, 'Edit'), ' ', sec.extra ? [sec.extra(r, err), ' '] : '', r.one_time ? [h('button', { class: 'small', title: 'Add it to the vendor list so it can be chosen next time', onclick: guard(err, async () => { await api('PUT', `/admin/suppliers/${r.id}`, { one_time: false }); render(); }) }, 'Save As Vendor'), ' '] : '',
        h('button', { class: 'small', onclick: guard(err, async () => { await api('PUT', `/admin/${sec.kind}/${r.id}`, { [sec.archive]: flag(r) }); render(); }) }, sec.invert ? (r[sec.archive] ? 'Deactivate' : 'Activate') : (r[sec.archive] ? 'Restore' : 'Archive')), ' ',
        h('button', { class: 'small danger', onclick: guard(err, async () => { if (confirm(`Delete ${r.name}?`)) { await api('DELETE', `/admin/${sec.kind}/${r.id}`); render(); } }) }, 'Delete'))))))) : h('p', { class: 'muted' }, `No ${sec.title.toLowerCase()} yet.`));
}
const ROLE_LIST = ['Sub Admin', 'Exec Assistant', 'Estimator', 'Project Manager']; // Super Admin is the owner only
// Which parts of the system a person can use, and which dashboard cards they see. Untouched = what their role gives.
function accessEditor(u, roleSel, opt) {
  const box = (id, label, on) => { const c = h('input', { type: 'checkbox', value: id }); c.checked = on; return { id, c, el: h('label', { style: 'display:flex;gap:.5rem;align-items:center;margin:.15rem 0;text-transform:none;letter-spacing:0;font-weight:400;font-size:14px' }, c, label) }; };
  const roleAreas = () => opt.roleAreas[roleSel.value] || [];
  const customA = h('input', { type: 'checkbox' }), customW = h('input', { type: 'checkbox' }); customA.checked = !!u?.access?.areas; customW.checked = !!u?.access?.widgets;
  const areas = opt.areas.map((a) => box(a.id, a.label, (u?.access?.areas ?? roleAreas()).includes(a.id))), widgets = opt.widgets.map((w) => box(w.id, w.label, (u?.access?.widgets ?? opt.widgets.map((x) => x.id)).includes(w.id)));
  const sync = () => { areas.forEach((a) => { a.c.disabled = !customA.checked; if (!customA.checked) a.c.checked = roleAreas().includes(a.id); }); widgets.forEach((w) => { w.c.disabled = !customW.checked; if (!customW.checked) w.c.checked = true; }); };
  roleSel.addEventListener('change', sync); customA.onchange = sync; customW.onchange = sync; sync();
  const el = h('div', { class: 'wide', style: 'border-top:1px solid var(--line);margin-top:.5rem;padding-top:.6rem' },
    h('label', {}, 'Where this person can work'),
    h('label', { style: 'display:flex;gap:.5rem;align-items:center;text-transform:none;letter-spacing:0;font-weight:400;font-size:14px' }, customA, 'Choose by hand (otherwise the access level above decides)'), h('div', { style: 'margin:.3rem 0 .8rem 1.4rem' }, areas.map((a) => a.el)),
    h('label', {}, 'What shows on their dashboard'),
    h('label', { style: 'display:flex;gap:.5rem;align-items:center;text-transform:none;letter-spacing:0;font-weight:400;font-size:14px' }, customW, 'Choose the cards by hand (otherwise everything their access allows)'), h('div', { style: 'margin:.3rem 0 0 1.4rem' }, widgets.map((w) => w.el)),
    h('p', { class: 'muted', style: 'font-size:12px;margin-top:.5rem' }, 'Giving an area the access level does not normally have lets that person work in it as an office assistant would. Approving payments and the owner settings are never included.'));
  return { el, get: () => (customA.checked || customW.checked ? { areas: customA.checked ? areas.filter((a) => a.c.checked).map((a) => a.id) : null, widgets: customW.checked ? widgets.filter((w) => w.c.checked).map((w) => w.id) : null } : null) };
}
async function usersSection() {
  const rows = await api('GET', '/admin/users'); const err = h('div'); const opt = await api('GET', '/access/options'); const emps = (await api('GET', '/admin/employees')).filter((e) => e.active);
  const userForm = (u) => {
    const f = { email: h('input', { type: 'email', value: u?.email ?? '', disabled: !!u }), name: h('input', { value: u?.name ?? '' }), title: h('input', { value: u?.title ?? '', placeholder: 'Estimator, Exec Assistant…' }), phone: h('input', { type: 'tel', value: u?.phone ?? '', placeholder: 'Used in follow-up emails' }), role: h('select', {}, ROLE_LIST.map((r) => h('option', { value: r }, r))), pw: h('input', { type: 'password', autocomplete: 'new-password', placeholder: u ? 'Leave blank to keep' : state.googleOnly ? 'Optional. Min 10 characters' : 'Min 10 characters' }), pw2: h('input', { type: 'password', autocomplete: 'new-password' }) };
    f.emp = h('select', {}, h('option', { value: '' }, 'Not linked (no time clock)'), emps.filter((e) => !rows.some((x) => x.employee_id === e.id && x.id !== u?.id)).map((e) => h('option', { value: e.id }, e.name))); f.emp.value = u?.employee_id || '';
    if (u) f.role.value = u.role;
    const owner = u?.role === 'Super Admin'; const acc = owner ? null : accessEditor(u, f.role, opt);
    formModal(u ? `Edit ${u.email}` : 'Add user', [field('Company email', f.email), field('Name', f.name), field('Title', f.title), field('Phone', f.phone), field('Time Clock (Link To An Employee)', f.emp), ...(owner ? [h('p', { class: 'muted wide' }, 'This is the owner account. Its access level stays Super Admin.'), field('New Password', f.pw), field('Type It Again', f.pw2), h('p', { class: 'muted wide', style: 'font-size:13px;margin:0' }, (state.googleOnly ? 'Only for when you cannot sign in with Google. ' : '') + 'Leave blank to keep the current one. You stay signed in on this device; your other devices are signed out.')]
      // Reset links by email are off, so the owner is the one way to a new password. With Google on it is only for someone who cannot use Google.
      : [field('Access level', f.role), field(u ? 'New Password' : 'Password', f.pw), h('p', { class: 'muted wide', style: 'font-size:13px;margin:0' }, state.googleOnly ? (u ? 'They sign in with Google using this company email. A password is only for someone who cannot sign in with Google. Leave blank to keep the current one.' : 'They sign in with Google using this company email. A password is only for someone who cannot sign in with Google. Leave blank and Google is their only way in.') : u ? 'Leave blank to keep the current one. Setting one signs them out everywhere and shows them an alert.' : 'At least 10 characters.')]), ...(acc ? [acc.el] : [])], async () => {
      if (u) { const body = { name: f.name.value, title: f.title.value, phone: f.phone.value, employeeId: f.emp.value || null }; if (!owner) { body.role = f.role.value; body.access = acc.get(); if (f.pw.value) body.password = f.pw.value; } else if (f.pw.value || f.pw2.value) { if (f.pw.value !== f.pw2.value) throw new Error('The two passwords do not match.'); body.password = f.pw.value; body.passwordAgain = f.pw2.value; } await api('PUT', '/admin/users/' + u.id, body); }
      else await api('POST', '/admin/users', { email: f.email.value, name: f.name.value, title: f.title.value, phone: f.phone.value, role: f.role.value, password: f.pw.value, access: acc.get(), employeeId: f.emp.value || null });
      render();
    }, u ? 'Save' : 'Add user');
  };
  return h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, 'Users & access'), h('button', { class: 'primary', onclick: () => userForm(null) }, '+ Add user')), err,
    h('p', { class: 'muted' }, 'Super Admin: owner only. Sub Admin and Exec Assistant manage records and money. Estimators work the estimating funnel. Project Managers see assigned projects.'),
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Email', 'Name', 'Title', 'Access', 'Areas', 'Active'].map((t) => h('th', {}, t)), h('th'))),
      h('tbody', {}, rows.map((u) => h('tr', { class: u.active ? '' : 'muted' }, h('td', {}, u.email), h('td', {}, u.name), h('td', {}, u.title || ''), h('td', {}, u.role), h('td', { class: 'muted', style: 'font-size:13px' }, (u.employee ? `Clock: ${u.employee} · ` : '') + (u.role === 'Super Admin' ? 'Everything' : u.access ? [u.access.areas ? `${u.access.areas.length} chosen` : 'Role default', u.access.widgets ? ` · ${u.access.widgets.length} dashboard cards` : ''] : 'Role default')), h('td', {}, u.active ? 'Yes' : 'No'),
        h('td', {}, u.role === 'Super Admin' ? [h('button', { class: 'small', onclick: () => userForm(u) }, 'Edit'), ' ', h('span', { class: 'muted' }, 'Owner')] : [h('button', { class: 'small', onclick: () => userForm(u) }, 'Edit'), ' ', h('button', { class: 'small', onclick: guard(err, async () => { await api('PUT', '/admin/users/' + u.id, { active: !u.active }); render(); }) }, u.active ? 'Deactivate' : 'Activate')])))))));
}
// Admin, Company (owner only): every reset link ever asked for by email. Read-only; the links themselves are switched off.
async function passwordResetsCard() {
  const rows = await api('GET', '/admin/password-resets'), at = (t) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  return h('div', { class: 'card' }, h('h2', {}, 'Password Resets'), h('p', { class: 'muted', style: 'margin-top:0' }, 'Every password reset link that was ever asked for by email, newest first. Reset links are switched off now, so this list no longer grows. A reset that was used and that the person did not make is a warning sign: set a new password for that login in Users & Access.'),
    rows.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Login', 'Asked', 'Used'].map((t) => h('th', {}, t)))), h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, r.email, r.name ? h('span', { class: 'muted' }, ' · ' + r.name) : ''), h('td', {}, at(r.askedAt)), h('td', { class: r.usedAt ? '' : 'muted' }, r.usedAt ? at(r.usedAt) : 'Not Used')))))) : h('p', { class: 'muted' }, 'No password reset was ever asked for.'));
}
// Every Admin section folds away under its own title. Which ones are open is remembered in this browser only.
const ADMIN_OPEN_KEY = 'byother.admin.open';
const adminOpen = () => { try { return new Set(JSON.parse(localStorage.getItem(ADMIN_OPEN_KEY) || '[]')); } catch { return new Set(); } };
const saveAdminOpen = (set) => { try { localStorage.setItem(ADMIN_OPEN_KEY, JSON.stringify([...set])); } catch { /* private window: it just will not be remembered */ } };
function collapsible(card, open) {
  const heading = card.querySelector && card.querySelector('h2'); if (!heading) return card;
  const title = heading.textContent.trim(); heading.style.display = 'none';   // the fold's own title replaces it
  const d = h('details', { class: 'adm', 'data-title': title.toLowerCase() }, h('summary', {}, title), card); d.open = open.has(title);
  d.addEventListener('toggle', () => { const cur = adminOpen(); if (d.open) cur.add(title); else cur.delete(title); saveAdminOpen(cur); });
  return d;
}
// Admin is split into tabs so each one is short, and only the open tab is loaded. The URL is #/admin/<tab>.
const ADMIN_GROUPS = [
  ['lists', 'Lists', 'Create vendors, subcontractors, employees, trades and GCs here. Projects pick from these lists. Archive instead of delete once a record has history.'],
  ['company', 'Company', 'People and access, time clock rules, company overhead, and login time.'],
  ['connections', 'Connections', 'Gmail bid invitations, SharePoint folders, QuickBooks, DocuSign and text messages.'],
  ['estimating', 'AI Estimating', 'What the estimating AI uses: the estimating sheet version, the Claude model, the instructions, and the proposal and change order templates, and the minimum ticket and trip charge. Only the owner changes them.'],
  ['ai', 'AI', 'What the AI costs, as it is used and as Anthropic bills it, and who has used how much.'],
  ['help', 'Help', 'How each tab works and how to fill it out, and the monthly release notes: what changed and why.'],
];
// Admin, Help: the pages in docs/help and docs/releases, shown with a small Markdown reader (# to #### headings, paragraphs, - and 1. lists, **bold**).
// Text only: nothing in a page becomes HTML.
function mdInline(t) { return t.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((x) => (/^\*\*[^*]+\*\*$/.test(x) ? h('strong', {}, x.slice(2, -2)) : x)); }
function mdBlocks(md) {
  const out = []; let list = null, para = [];
  const flush = () => { if (para.length) out.push(h('p', {}, mdInline(para.join(' ')))); para = []; };
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trimEnd(), m = line.match(/^(#{1,4}) (.+)$/), li = line.match(/^\s*(?:[-*]|(\d+)\.) (.+)$/);
    if (m) { flush(); list = null; if (m[1].length > 1) out.push(h(['', '', 'h3', 'h4', 'h5'][m[1].length], { style: 'margin:1rem 0 .3rem' }, m[2])); continue; }
    if (li) { flush(); const tag = li[1] ? 'ol' : 'ul'; if (!list || list.tagName.toLowerCase() !== tag) { list = h(tag, { style: 'margin:.2rem 0 .6rem;padding-left:1.3rem' }); out.push(list); } list.append(h('li', { style: 'margin:.15rem 0' }, mdInline(li[2]))); continue; }
    if (!line.trim()) { flush(); list = null; continue; }
    list = null; para.push(line.trim());
  }
  flush(); return out;
}
async function helpCards() {
  const { pages, releases } = await api('GET', '/help');
  const card = (p) => h('div', { class: 'card help' }, h('h2', {}, p.title), ...mdBlocks(p.md));
  if (!pages.length && !releases.length) return [h('div', { class: 'card' }, h('h2', {}, 'Help'), h('p', { class: 'muted' }, 'No help pages yet.'))];
  return [...pages.map(card), ...releases.map(card)];
}
async function adminCards(group) {
  const top = ['Super Admin', 'Sub Admin'].includes(state.user.role), parts = [];
  // the cards of a page are loaded side by side and shown in their set order (one after another made the page as slow as all of them added up)
  const all = (cards) => Promise.all(cards.filter(Boolean).map((c) => c()));
  if (group === 'lists') parts.push(...(await all(SECTIONS.map((s) => () => adminSection(s)))));
  else if (group === 'company') parts.push(...(await all([isSuper() && usersSection, isSuper() && passwordResetsCard, isSuper() && deletedProjectsCard, (state.user.areas || []).includes('projects') && clockSettingsCard, top && (() => estimating.rulesCard()), top && overheadCard, top && loginTimeCard])));
  else if (group === 'connections') parts.push(...(await all([isSuper() && googleSigninCard, top && bidFeedCard, isSuper() && sharepointCard, isSuper() && quickbooksCard, isSuper() && docusignCard, isSuper() && smsCard])));
  else if (group === 'help') parts.push(...(await helpCards()));
  else if (group === 'estimating') parts.push(...(await estadmin.adminCards()), await ticketMinimumCard({ api, owner: isSuper(), render }), await productionRatesCard({ api, owner: isSuper(), render }));
  else if (group === 'ai') { parts.push(await aiCard()); if (isSuper()) parts.push(await aiBilledCard(), await aiReportCard()); }
  return parts;
}
async function adminView(group) {
  const top = ['Super Admin', 'Sub Admin'].includes(state.user.role);
  const shown = ADMIN_GROUPS.filter(([g]) => !['connections', 'estimating'].includes(g) || top);   // Connections and AI Estimating are for the owner and Sub Admin
  const cur = shown.find(([g]) => g === group) || shown[0];
  const parts = await adminCards(cur[0]);
  const open = adminOpen(), folds = parts.map((c) => collapsible(c, open));
  const setAll = (on) => { const set = on ? new Set(folds.filter((f) => f.tagName === 'DETAILS').map((f) => f.querySelector('summary').textContent)) : new Set(); saveAdminOpen(set); folds.forEach((f) => { if (f.tagName === 'DETAILS') f.open = on; }); };
  const find = h('input', { type: 'search', placeholder: 'Find a section…', style: 'max-width:16rem', oninput: () => { const t = find.value.trim().toLowerCase(); folds.forEach((f) => { if (f.tagName === 'DETAILS') f.hidden = !!t && !f.dataset.title.includes(t); }); } });
  return shell('admin', [h('h1', {}, 'Admin'), h('div', { class: 'tabs' }, shown.map(([g, label]) => h('a', { class: g === cur[0] ? 'on' : '', href: '#/admin/' + g }, label))), h('p', { class: 'sub' }, cur[2]),
    folds.length > 1 ? h('div', { class: 'row', style: 'margin-bottom:.8rem' }, find, h('button', { class: 'small', onclick: () => setAll(true) }, 'Open all'), h('button', { class: 'small', onclick: () => setAll(false) }, 'Close all')) : '', ...folds]);
}

// ------------------------------------------------------------------ reports
const OPS_LABEL = [['eq', 'is'], ['neq', 'is not'], ['contains', 'contains'], ['gt', '>'], ['gte', '≥'], ['lt', '<'], ['lte', '≤'], ['empty', 'is empty'], ['notempty', 'is not empty']];
// How a grouped report combines a number column: the engine's sum, avg, min and max.
const MEASURE_FNS = [['sum', 'Total'], ['avg', 'Average'], ['min', 'Smallest'], ['max', 'Largest']];
const asMeasure = (m) => (typeof m === 'string' ? { col: m, fn: 'sum' } : { col: m.col, fn: m.fn || 'sum' });
const fmtCell = (v, type, decimals) => (v == null || v === '' ? '' : type === 'money' ? usd(v) : type === 'bool' ? (v ? 'Yes' : 'No') : type === 'number' ? (decimals != null ? Number(v).toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : (Math.round(v * 100) / 100).toLocaleString()) : String(v));
async function reportsView() {
  const { sources, presets } = await api('GET', '/reports/sources'); const saved = (await api('GET', '/prefs/reports')).views || []; const err = h('div');
  const cfg = state.report || (state.report = { source: sources[0].id, columns: null, filters: [], groupBy: '', measures: [], sort: { col: '', dir: 'desc' }, dateRange: { col: '', from: '', to: '' } });
  const src = sources.find((x) => x.id === cfg.source) || sources[0]; if (src.id !== cfg.source) cfg.source = src.id;
  cfg.measures = cfg.measures.map(asMeasure);
  const out = h('div'); const redraw = () => render();
  const srcSel = h('select', { onchange: (e) => { Object.assign(cfg, { source: e.target.value, columns: null, filters: [], groupBy: '', measures: [], sort: { col: '', dir: 'desc' }, dateRange: { col: '', from: '', to: '' } }); out.replaceChildren(); redraw(); } }, [...new Set(sources.map((x) => x.group))].map((g) => h('optgroup', { label: g }, sources.filter((x) => x.group === g).map((x) => h('option', { value: x.id }, x.label))))); srcSel.value = src.id;
  const loadCfg = (c) => { Object.assign(cfg, { source: c.source, columns: c.columns || null, filters: c.filters || [], groupBy: c.groupBy || '', measures: (c.measures || []).map(asMeasure), sort: c.sort || { col: '', dir: 'desc' }, dateRange: c.dateRange || { col: '', from: '', to: '' } }); redraw(); };
  const quick = h('select', { onchange: (e) => { const p = presets.find((x) => x.name === e.target.value); if (p) loadCfg(p); } }, h('option', { value: '' }, 'Quick reports…'), presets.map((p) => h('option', { value: p.name }, p.name)));
  const mine = h('select', { onchange: (e) => { const v = saved.find((x) => x.name === e.target.value); if (v) loadCfg(v.config); } }, h('option', { value: '' }, `My saved reports (${saved.length})…`), saved.map((v) => h('option', { value: v.name }, v.name)));
  const numCols = src.columns.filter((c) => ['money', 'number'].includes(c.type));
  const colBoxes = src.columns.map((c) => h('label', { style: 'text-transform:none;letter-spacing:0;font-size:14px;font-weight:400;display:inline-flex;gap:.3rem;margin:0 .8rem .3rem 0' }, h('input', { type: 'checkbox', checked: !cfg.columns || cfg.columns.includes(c.key) ? true : null, onchange: (e) => { const cur = cfg.columns || src.columns.map((x) => x.key); cfg.columns = e.target.checked ? src.columns.map((x) => x.key).filter((k) => cur.includes(k) || k === c.key) : cur.filter((k) => k !== c.key); } }), c.label));
  // each number to show per group, with how it is combined (a total, or the average, smallest or largest of the group); days default to the average
  const meas = numCols.map((c) => { const m = cfg.measures.find((x) => x.col === c.key), box = h('input', { type: 'checkbox', checked: m ? true : null, onchange: (e) => { cfg.measures = e.target.checked ? [...cfg.measures, { col: c.key, fn: fnSel.value }] : cfg.measures.filter((x) => x.col !== c.key); } });
    const fnSel = h('select', { style: 'padding:.1rem .3rem;font-size:13px', onchange: (e) => { const x = cfg.measures.find((y) => y.col === c.key); if (x) x.fn = e.target.value; else { cfg.measures = [...cfg.measures, { col: c.key, fn: e.target.value }]; box.checked = true; } } }, MEASURE_FNS.map(([v, l]) => h('option', { value: v }, l))); fnSel.value = m?.fn || (c.noTotal ? 'avg' : 'sum');
    return h('label', { style: 'text-transform:none;letter-spacing:0;font-size:14px;font-weight:400;display:inline-flex;align-items:center;gap:.3rem;margin:0 .8rem .3rem 0' }, box, c.label, fnSel); });
  const grp = h('select', { onchange: (e) => { cfg.groupBy = e.target.value; redraw(); } }, h('option', { value: '' }, 'No grouping (list every row)'), src.columns.filter((c) => !['money'].includes(c.type)).map((c) => h('option', { value: c.key }, 'Group by ' + c.label))); grp.value = cfg.groupBy;
  const filterRows = h('div', {}, cfg.filters.map((f, i) => { const cs = h('select', { onchange: (e) => (f.col = e.target.value) }, src.columns.map((c) => h('option', { value: c.key }, c.label))), os = h('select', { onchange: (e) => (f.op = e.target.value) }, OPS_LABEL.map(([v, l]) => h('option', { value: v }, l))), vi = h('input', { value: f.value ?? '', placeholder: 'value', oninput: (e) => (f.value = e.target.value) }); cs.value = f.col; os.value = f.op; return h('div', { class: 'row', style: 'margin-bottom:.4rem' }, cs, os, vi, h('button', { class: 'small', onclick: () => { cfg.filters.splice(i, 1); redraw(); } }, '×')); }));
  const dateCols = src.columns.filter((c) => c.type === 'date'); const dr = dateCols.length ? h('div', { class: 'row' }, h('label', { style: 'margin:0' }, 'Dates'), h('select', { onchange: (e) => (cfg.dateRange.col = e.target.value) }, h('option', { value: '' }, 'Any'), dateCols.map((c) => h('option', { value: c.key }, c.label))), h('input', { type: 'date', value: cfg.dateRange.from, onchange: (e) => (cfg.dateRange.from = e.target.value) }), '→', h('input', { type: 'date', value: cfg.dateRange.to, onchange: (e) => (cfg.dateRange.to = e.target.value) })) : '';
  if (dr) dr.querySelector('select').value = cfg.dateRange.col;
  const sortSel = h('select', { onchange: (e) => (cfg.sort.col = e.target.value) }, h('option', { value: '' }, 'Sort: default'), src.columns.map((c) => h('option', { value: c.key }, 'Sort by ' + c.label))); sortSel.value = cfg.sort.col; const dirSel = h('select', { onchange: (e) => (cfg.sort.dir = e.target.value) }, [['desc', 'High to low'], ['asc', 'Low to high']].map(([v, l]) => h('option', { value: v }, l))); dirSel.value = cfg.sort.dir;
  const body = () => ({ source: cfg.source, columns: cfg.groupBy ? undefined : cfg.columns || undefined, filters: cfg.filters.filter((f) => f.col), groupBy: cfg.groupBy || undefined, measures: cfg.groupBy ? cfg.measures : undefined, sort: cfg.sort.col ? cfg.sort : undefined, dateRange: cfg.dateRange.col ? cfg.dateRange : undefined });
  const exec = guard(err, async () => { const r = await api('POST', '/reports/run', body()); state.reportResult = r; showResult(r); });
  function showResult(r) {
    const th = (c) => h('th', { class: ['money', 'number'].includes(c.type) ? 'n' : '' }, c.label);
    out.replaceChildren(h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h2', {}, `${r.title}${cfg.groupBy ? ' (grouped)' : ''} · ${r.total} row${r.total === 1 ? '' : 's'}${r.truncated ? ', showing the first ' + r.rows.length : ''}`), h('div', { class: 'row' }, h('button', { onclick: guard(err, async () => { const name = prompt('Name this report'); if (!name) return; const views = [...saved.filter((v) => v.name !== name), { name, config: body() }]; await api('PUT', '/prefs/reports', { views }); render(); }) }, 'Save this report'), h('button', { class: 'primary', onclick: guard(err, async () => { const res = await fetch('/api/reports/export', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body()) }); if (!res.ok) throw new Error((await res.json()).error || 'Export failed.'); const blob = await res.blob(); const a = h('a', { href: URL.createObjectURL(blob), download: (res.headers.get('content-disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'report.csv' }); document.body.append(a); a.click(); a.remove(); }) }, 'Export CSV'))),
      r.rows.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, r.columns.map(th))), h('tbody', {}, r.rows.map((row) => h('tr', {}, r.columns.map((c) => h('td', { class: ['money', 'number'].includes(c.type) ? 'n' : '' }, fmtCell(row[c.key], c.type, c.decimals)))))), Object.keys(r.totals).length ? h('tfoot', {}, h('tr', { class: 'total' }, r.columns.map((c, i) => h('td', { class: ['money', 'number'].includes(c.type) ? 'n' : '' }, i === 0 ? 'Totals' : r.totals[c.key] != null ? fmtCell(r.totals[c.key], c.type) : '')))) : '')) : h('p', { class: 'muted' }, 'No rows match.')));
  }
  if (state.reportResult && state.reportResult.source === cfg.source) showResult(state.reportResult);
  return shell('reports', [h('div', { class: 'row spread' }, h('h1', {}, 'Reports'), h('div', { class: 'row' }, quick, mine)), h('p', { class: 'sub' }, 'Every kind of record in the system can be reported on. Pick a source, choose what to show, filter, group and total, then export to Excel (CSV).'), err,
    h('div', { class: 'card' }, h('div', { class: 'form' }, field('Report on', srcSel), field('Group', grp), field('Order', h('div', { class: 'row' }, sortSel, dirSel))),
      cfg.groupBy ? h('div', { style: 'margin-top:.8rem' }, h('label', {}, 'Totals to show per group'), meas.length ? meas : h('span', { class: 'muted' }, 'This source has nothing to add up; rows will be counted.')) : h('div', { style: 'margin-top:.8rem' }, h('label', {}, 'Columns'), colBoxes),
      h('div', { style: 'margin-top:.8rem' }, h('label', {}, 'Filters'), filterRows, h('button', { class: 'small', onclick: () => { cfg.filters.push({ col: src.columns[0].key, op: 'contains', value: '' }); redraw(); } }, '+ Add filter')), dr ? h('div', { style: 'margin-top:.8rem' }, dr) : '',
      h('div', { class: 'row', style: 'margin-top:1rem' }, h('button', { class: 'primary', onclick: exec }, 'Run report'), h('button', { onclick: () => { state.report = null; state.reportResult = null; render(); } }, 'Start over'))), out]);
}

// ------------------------------------------------------------------ router
async function boot() {
  try { state.user = (await api('GET', '/me')).user; } catch { state.user = null; }
  try { const o = await api('GET', '/auth/options'); state.auth = o; state.googleOnly = !!o.google; } catch { state.googleOnly = false; }   // with Google sign-in set up, nobody uses a password
  if (state.user) { try { [state.trades, state.gcs] = await Promise.all([api('GET', '/admin/trades'), api('GET', '/admin/gcs')]); } catch { /* PM lacks nothing here; ignore */ } }
  render();
}
let rendering = 0;
async function render() {
  const token = ++rendering;
  if (!state.user) { $app.replaceChildren(loginView()); return; }
  const [, page = 'dashboard', id, tab] = location.hash.split('/');
  // the page on screen stays until the new one is ready; meanwhile the tab pressed is marked and a line runs under the top bar
  const top = document.querySelector('header.top'); top?.classList.add('loading');
  const links = [...(top?.querySelectorAll('nav a') || [])], isPage = (a) => (a.getAttribute('href') || '').split('/')[1] === page;
  if (links.some(isPage)) links.forEach((a) => a.classList.toggle('on', isPage(a)));
  try {
    if (['admin'].includes(page) || (page === 'projects' && !id)) [state.trades, state.gcs] = await Promise.all([api('GET', '/admin/trades'), api('GET', '/admin/gcs')]).catch(() => [state.trades, state.gcs]);
    const view = page === 'estimating' ? await estimatingView(id, tab) : page === 'messages' ? await messagesView(id) : page === 'timeclock' ? await timeclockView() : page === 'timepay' ? await timePayView(id) : page === 'quickbooks' ? await quickbooksView() : page === 'admin' ? await adminView(id) : page === 'receipts' || (page === 'projects' && id === 'receipts') || (page === 'projects' && !id && !state.user.areas?.includes('projects') && state.user.areas?.includes('costs')) ? await receiptsView() : page === 'compliance' ? await complianceView() : page === 'projects' ? (id ? await projectView(id, tab) : await projectsView()) : page === 'reports' ? await reportsView() : await dashboardView();
    if (token === rendering) { $app.replaceChildren(view); updateBell(); updateMessagesBadge(); }
  } catch (e) { if (token === rendering && state.user) $app.replaceChildren(shell(page, h('div', { class: 'err' }, e.message))); }
  finally { if (token === rendering) document.querySelector('header.top')?.classList.remove('loading'); }
}
addEventListener('hashchange', () => { if (staleVersion) { location.reload(); return; } document.querySelectorAll('.modal-bg').forEach((m) => m.remove()); render(); });   // going to another page closes any open window
boot();
