// Pay applications on a project's Progress Billing tab: the schedule of values, the numbered applications, and the window where one is
// filled in. The server works out and checks every figure; this page shows the same sums while the office types, in cents.
import { h, usd, guard, notice, modal, formModal, field, todayStr, day } from '/ui.js';
const cents = (v) => Math.round(Number(v || 0) * 100), money = (c) => usd(c / 100), plain = (c) => (c / 100).toFixed(2);
const th = (t, n) => h('th', { class: n ? 'n' : '' }, t), td = (t, n) => h('td', { class: n ? 'n' : '' }, t);
const FIGURES = [['originalContract', 'Original Contract Sum'], ['changeOrders', 'Net Change By Change Orders'], ['contractToDate', 'Contract Sum To Date'], ['completedAndStored', 'Total Completed And Stored To Date'], ['retainage', 'Retainage'],
  ['earnedLessRetainage', 'Total Earned Less Retainage'], ['previousCertificates', 'Less Previous Certificates For Payment'], ['currentPaymentDue', 'Current Payment Due'], ['balanceToFinish', 'Balance To Finish, Including Retainage']];

// The card on the Progress Billing tab. `api` is the page's own request function, `p` the project, `reload` redraws the tab.
export async function payAppsCard({ api, p, canEdit, reload, waivers = null }) {
  const base = `/projects/${p.project.id}/pay-apps`, err = h('div');
  let o; try { o = await api('GET', base); } catch (e) { return h('div', { class: 'card' }, h('h2', {}, 'Pay Applications'), h('p', { class: 'muted' }, e.message)); }
  const s = o.schedule, flagged = s.lines.filter((l) => l.flags.length);

  // ---- Edit Schedule Of Values: rename and split before the first application; rename only after it
  const editSchedule = () => {
    let rows = s.lines.map((l) => ({ id: l.id, source: l.source, label: l.kind === 'Trade' ? l.trade : `Change Order ${l.changeOrder ?? ''}`, desc: h('input', { value: l.description, maxlength: 300 }), val: h('input', { type: 'number', step: '0.01', value: plain(cents(l.scheduledValue)), disabled: s.locked }) }));
    const body = h('tbody'), foot = h('div', { style: 'margin-top:.5rem' }), merr = h('div');
    const total = () => { const t = rows.reduce((n, r) => n + cents(r.val.value), 0), want = cents(s.contract); foot.replaceChildren(h('strong', {}, `Schedule Total: ${money(t)}`), `  ·  Contract Plus Approved Change Orders: ${money(want)}`, t === want ? '' : h('span', { class: 'pa-off' }, `  ·  ${money(Math.abs(want - t))} ${t < want ? 'still to place' : 'too much'}`)); };
    const draw = () => { body.replaceChildren(...rows.map((r, i) => { r.val.oninput = total; const pieces = rows.filter((x) => x.source === r.source).length;
      return h('tr', {}, td(String(i + 1)), td(r.label), h('td', {}, r.desc), h('td', { class: 'n' }, r.val), s.locked ? '' : h('td', { style: 'white-space:nowrap' },
        h('button', { class: 'small', type: 'button', title: 'Add another line that shares this amount', onclick: () => { rows.splice(i + 1, 0, { id: null, source: r.source, label: r.label, desc: h('input', { value: '', maxlength: 300, placeholder: 'What this part covers' }), val: h('input', { type: 'number', step: '0.01', value: '' }) }); draw(); } }, 'Split'), ' ',
        pieces > 1 ? h('button', { class: 'small danger', type: 'button', onclick: () => { rows.splice(i, 1); draw(); } }, 'Remove') : '')); })); total(); };
    draw();
    const bg = modal('Edit Schedule Of Values', h('form', { class: 'pa-sheet', onsubmit: guard(merr, async (e) => { e.preventDefault(); await api('PUT', `${base}/schedule`, { lines: rows.map((r) => ({ id: r.id, source: r.source, description: r.desc.value, scheduledValue: r.val.value })) }); bg.remove(); reload(); }) },
      h('p', { class: 'muted', style: 'margin-top:0' }, s.locked ? 'This project already has a pay application, so the schedule is locked: a line can be renamed, but not added, removed, split or re-valued. A change to the contract goes in as a change order; once approved, it gets its own line when the next pay application is started.'
        : 'One line per trade and per approved change order. Rename a line, or press Split to share its amount over several lines. The lines of a trade or change order must add up to its amount, so the total always equals the contract plus approved change orders. After the first pay application the amounts can no longer be changed.'),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, th('Item'), th('From'), th('Description Of Work'), th('Scheduled Value', 1), s.locked ? '' : th(''))), body)), foot, merr,
      h('div', { class: 'row', style: 'margin-top:1rem;justify-content:flex-end;gap:.5rem' }, h('button', { type: 'button', onclick: () => bg.remove() }, 'Cancel'), h('button', { class: 'primary', type: 'submit' }, 'Save Schedule'))), { mode: 'edit' });
  };

  // ---- one application: the sheet the office fills in, or the locked record of a submitted one
  const openApp = async (id) => {
    const a = await api('GET', `${base}/${id}`), draft = a.status === 'Draft' && canEdit, pct = Number(a.retainagePct) || 0, merr = h('div');
    const period = h('input', { type: 'date', value: a.periodTo, disabled: !draft });
    const rows = a.lines.map((l) => {
      const r = { l, sv: cents(l.scheduledValue), prev: cents(l.previous), prevStored: cents(l.previousStored), prevRet: cents(l.retainage) - cents(l.retainageThisPeriod), by: 'thisPeriod', touched: false, cell: {} };
      r.pc = h('input', { type: 'number', step: '0.01', min: '0', max: '100', value: l.percent ? String(l.percent) : '', disabled: !draft || !r.sv, 'aria-label': `Item ${l.item} Percent Complete` });
      r.tp = h('input', { type: 'number', step: '0.01', value: cents(l.thisPeriod) ? plain(cents(l.thisPeriod)) : '', disabled: !draft, 'aria-label': `Item ${l.item} This Period` });
      r.st = h('input', { type: 'number', step: '0.01', min: '0', value: cents(l.stored) ? plain(cents(l.stored)) : '', disabled: !draft || r.sv < 0, 'aria-label': `Item ${l.item} Stored Materials` });
      return r;
    });
    const figBox = h('div', { class: 'pa-figures' }), totalRow = h('tr', { class: 'total' });
    // the same sums as the server, per line and added up
    const calc = (r) => { const E = cents(r.tp.value), F = cents(r.st.value), total = r.prev + E + F, billing = E + F - r.prevStored, ret = draft ? Math.round(billing * pct / 100) : cents(r.l.retainageThisPeriod); return { E, F, total, billing, ret, retToDate: r.prevRet + ret, balance: r.sv - total }; };
    const redraw = () => {
      const t = { sv: 0, prev: 0, E: 0, F: 0, total: 0, balance: 0, ret: 0, orig: 0, cos: 0, before: 0 };
      for (const r of rows) {
        const c = calc(r), over = r.sv >= 0 ? c.total > r.sv || c.total < r.prev + r.prevStored : c.total < r.sv || c.total > r.prev + r.prevStored;
        r.cell.total.textContent = money(c.total); r.cell.balance.textContent = money(c.balance); r.cell.ret.textContent = money(c.retToDate); r.row.classList.toggle('pa-over', over);
        t.sv += r.sv; t.prev += r.prev; t.E += c.E; t.F += c.F; t.total += c.total; t.balance += c.balance; t.ret += c.retToDate; t.before += r.prev + r.prevStored - r.prevRet; if (r.l.kind === 'Trade') t.orig += r.sv; else t.cos += r.sv;
      }
      totalRow.replaceChildren(h('td', { colspan: 2 }, 'Total'), td(money(t.sv), 1), td(money(t.prev), 1), td(t.sv ? (Math.round(t.total / t.sv * 10000) / 100).toFixed(2) + '%' : '', 1), td(money(t.E), 1), td(money(t.F), 1), td(money(t.total), 1), td(money(t.balance), 1), td(money(t.ret), 1));
      const f = { originalContract: t.orig, changeOrders: t.cos, contractToDate: t.sv, completedAndStored: t.total, retainage: t.ret, earnedLessRetainage: t.total - t.ret, previousCertificates: t.before, currentPaymentDue: t.total - t.ret - t.before, balanceToFinish: t.sv - (t.total - t.ret) };
      figBox.replaceChildren(...FIGURES.map(([k, label], i) => h('div', { class: k === 'currentPaymentDue' ? 'pa-fig due' : 'pa-fig' }, h('span', {}, `${i + 1}. ${label}`), h('strong', {}, money(f[k])))));
    };
    for (const r of rows) {
      // Percent Complete is to date: typing it works out This Period; typing This Period works out the percent; Stored Materials keeps whichever was typed
      const fromPercent = () => { r.tp.value = r.pc.value === '' ? '' : plain(Math.round(r.sv * Number(r.pc.value) / 100) - r.prev - cents(r.st.value)); };
      const fromAmount = () => { r.pc.value = r.sv ? String(Math.round((r.prev + cents(r.tp.value) + cents(r.st.value)) / r.sv * 10000) / 100) : ''; };
      r.pc.oninput = () => { r.by = 'percent'; r.touched = true; fromPercent(); redraw(); };
      r.tp.oninput = () => { r.by = 'thisPeriod'; r.touched = true; fromAmount(); redraw(); };
      r.st.oninput = () => { r.touched = true; if (r.by === 'percent') fromPercent(); else fromAmount(); redraw(); };
      r.cell = { total: td('', 1), balance: td('', 1), ret: td('', 1) };
      r.row = h('tr', {}, td(String(r.l.item)), h('td', { style: 'white-space:normal;min-width:11rem' }, r.l.description, r.l.flags.map((f) => h('div', { class: 'pa-flag' }, f)), cents(r.l.billedOutside) ? h('div', { class: 'muted', style: 'font-size:12px' }, `${money(cents(r.l.billedOutside))} of Previous was invoiced outside pay applications.`) : ''),
        td(money(r.sv), 1), td(money(r.prev), 1), h('td', { class: 'n' }, r.pc), h('td', { class: 'n' }, r.tp), h('td', { class: 'n' }, r.st), r.cell.total, r.cell.balance, r.cell.ret);
    }
    redraw();
    const typed = () => ({ periodTo: period.value, lines: rows.filter((r) => r.touched).map((r) => (r.by === 'percent' && r.pc.value !== '' ? { lineId: r.l.id, percent: r.pc.value, stored: r.st.value || 0 } : { lineId: r.l.id, thisPeriod: r.tp.value || 0, stored: r.st.value || 0 })) });
    const saveDraft = async () => { await api('PUT', `${base}/${id}`, typed()); for (const r of rows) r.touched = false; };
    const again = () => { bg.remove(); reload(); };
    const submit = () => {
      const f = { number: h('input', { maxlength: 60 }), date: h('input', { type: 'date', value: todayStr() }), due: h('input', { type: 'date' }) };
      formModal(`Mark Pay Application ${a.number} Submitted`, [h('p', { class: 'muted wide' }, 'This makes the invoice in Progress Billing for the current payment due, with the retainage logged beside it, and locks the application. Type the invoice number it has in QuickBooks, so the QuickBooks invoice is matched to it later and not counted twice.'),
        field('Invoice #', f.number), field('Invoice Date', f.date), field('Due Date', f.due)],
        async () => { await saveDraft(); await api('POST', `${base}/${id}/submit`, { invoiceNumber: f.number.value, invoiceDate: f.date.value, dueDate: f.due.value || null }); again(); }, 'Mark Submitted');
    };
    const bg = modal(`Pay Application ${a.number}${a.status === 'Draft' ? ' (Draft)' : ''}`, h('div', { class: 'pa-sheet' },
      h('div', { class: 'row', style: 'gap:1.2rem;flex-wrap:wrap;align-items:flex-end;margin-bottom:.6rem' }, field('Period To', period), h('div', {}, h('label', {}, 'Retainage'), h('div', {}, `${pct}%${draft ? ' (the project\'s GC retainage)' : ''}`)),
        a.status === 'Submitted' ? h('div', {}, h('label', {}, 'Invoice'), h('div', {}, `${a.invoiceNumber} · ${day(a.invoiceDate)}`)) : ''),
      a.status === 'Draft' && !a.scheduleAddsUp ? h('div', { class: 'notice warn', role: 'status' }, 'The schedule of values does not add up to the contract plus approved change orders. The flagged lines below say why. This application cannot be marked Submitted until the two agree: put the contract amount or change order back as it was, and enter the difference as a new change order.') : '',
      draft ? h('p', { class: 'muted', style: 'margin:.2rem 0 .5rem;font-size:13px' }, 'For each line type Percent Complete (to date) or This Period (dollars); the other is worked out. Stored Materials is what is stored on site now and not yet installed. A line cannot go past its scheduled value or below what was already billed. Nothing changes in billing until the application is marked Submitted.') : '',
      h('div', { class: 'scroll' }, h('table', { class: 'pa-table' }, h('thead', {}, h('tr', {}, th('Item'), th('Description Of Work'), th('Scheduled Value', 1), th('From Previous Application', 1), th('Percent Complete', 1), th('This Period', 1), th('Stored Materials', 1), th('Total Completed And Stored', 1), th('Balance To Finish', 1), th('Retainage', 1))),
        h('tbody', {}, rows.map((r) => r.row)), h('tfoot', {}, totalRow))),
      figBox, merr,
      h('div', { class: 'row', style: 'margin-top:1rem;justify-content:flex-end;gap:.5rem;flex-wrap:wrap' },
        draft ? h('button', { class: 'danger', type: 'button', onclick: guard(merr, async () => { if (!confirm(`Delete the draft of Pay Application ${a.number}? Nothing was billed from it.`)) return; await api('DELETE', `${base}/${id}`); again(); }) }, 'Delete Draft') : '',
        a.status === 'Submitted' && o.mayReopen ? h('button', { type: 'button', title: 'Only while its invoice has no payment and is not matched to QuickBooks. Reopening removes that invoice.', onclick: guard(merr, async () => { if (await reopenApp(a)) again(); }) }, 'Reopen') : '',
        h('button', { type: 'button', onclick: guard(merr, async () => { if (draft) await saveDraft(); window.open(`/api${base}/${id}/pdf`, '_blank', 'noopener'); }) }, draft ? 'Save And Open PDF' : 'Open PDF'),
        draft ? h('button', { type: 'button', onclick: guard(merr, async () => { await saveDraft(); notice(merr, 'Draft saved. Nothing changed in billing.', 'ok'); }) }, 'Save Draft') : '',
        draft ? h('button', { class: 'primary', type: 'button', onclick: guard(merr, async () => { await saveDraft(); submit(); }) }, 'Mark Submitted') : '',
        h('button', { type: 'button', onclick: () => (draft ? again() : bg.remove()) }, 'Close'))), { mode: draft ? 'edit' : 'info' });
  };
  const newApp = () => {
    const f = { period: h('input', { type: 'date', value: todayStr() }) };
    formModal(`New Pay Application ${o.nextNumber}`, [h('p', { class: 'muted wide' }, `Application ${o.nextNumber} for this project. What was billed before is filled in on every line.${s.waiting.length ? ` ${s.waiting.length === 1 ? 'One change order approved since gets its' : `${s.waiting.length} change orders approved since get their`} own line now.` : ''}${s.locked ? '' : ' After this, the schedule of values can no longer be split or re-valued.'}`), field('Period To', f.period)],
      async () => { const a = await api('POST', base, { periodTo: f.period.value }); await reload(); openApp(a.id).catch((e) => notice(err, e.message)); }, 'Start Application');
  };
  // Reopen asks once; when lien waivers were already produced for the invoice, the server says so and the owner is asked again.
  const reopenApp = async (x) => {
    if (!confirm(`Reopen Pay Application ${x.number}? Invoice ${x.invoiceNumber} is removed from Progress Billing, and the application becomes a draft again.`)) return false;
    try { await api('POST', `${base}/${x.id}/reopen`, {}); }
    catch (e) { if (!/lien waivers? for .* already produced/.test(e.message || '')) throw e; if (!confirm(e.message)) return false; await api('POST', `${base}/${x.id}/reopen`, { confirmWaivers: true }); }
    return true;
  };
  const changeCompany = guard(err, async () => { const v = prompt('Company name printed on pay applications (From):', o.company.name || ''); if (v === null) return; await api('PUT', '/settings/company', { name: v }); reload(); });

  const latest = o.applications.at(-1);
  return h('div', { class: 'card' },
    h('div', { class: 'row spread', style: 'flex-wrap:wrap;gap:.5rem' }, h('h2', {}, 'Pay Applications'),
      canEdit ? h('div', { class: 'row', style: 'gap:.4rem;flex-wrap:wrap' }, h('button', { class: 'small', onclick: editSchedule }, 'Edit Schedule Of Values'),
        o.draftId ? h('button', { class: 'primary', onclick: guard(err, () => openApp(o.draftId)) }, `Open Draft ${o.applications.find((x) => x.id === o.draftId)?.number ?? ''}`) : h('button', { class: 'primary', onclick: newApp }, '+ New Pay Application')) : ''),
    h('p', { class: 'muted', style: 'margin:.2rem 0 .5rem;font-size:13px' }, `Schedule of values: ${s.lines.length} line${s.lines.length === 1 ? '' : 's'}, ${usd(s.total)}. ${s.locked ? 'Locked since the first pay application (lines can be renamed).' : 'It can be renamed and split until the first pay application.'} A draft changes nothing in billing; Mark Submitted makes the invoice below and locks the application.`,
      h('br'), `Company Name On Forms: ${o.company.name || 'not set (the line is left blank on the form)'}${o.company.from === 'QuickBooks' ? ' (from QuickBooks)' : ''} `, o.mayReopen ? h('button', { class: 'linklike', type: 'button', onclick: changeCompany }, 'Change') : ''),
    !s.addsUp || flagged.length || s.waiting.length ? h('div', { class: 'notice warn', role: 'status', style: 'margin-bottom:.6rem' },
      !s.addsUp ? h('div', {}, h('strong', {}, `The schedule adds up to ${usd(s.total)}, but the contract plus approved change orders is ${usd(s.contract)}.`)) : '',
      flagged.map((l) => h('div', {}, `Item ${l.item} (${l.description}): ${l.flags.join(' ')}`)),
      s.waiting.map((w) => h('div', {}, `Change order ${w.number} (${usd(w.amount)}) gets its own line when the next pay application is started.`))) : '',
    err,
    o.applications.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, th('Application'), th('Period To'), th('Status'), th('Invoice'), th('Completed And Stored To Date', 1), th('Retainage', 1), th('Current Payment Due', 1), th(''))),
      h('tbody', {}, o.applications.map((x) => h('tr', {}, td(`No. ${x.number}`), td(day(x.periodTo)), h('td', {}, h('span', { class: 'pill ' + (x.status === 'Submitted' ? 'Approved' : 'Pending') }, x.status)), td(x.invoiceNumber || '—'), td(usd(x.completedAndStored), 1), td(usd(x.retainage), 1), td(usd(x.currentPaymentDue), 1),
        h('td', { style: 'white-space:nowrap' }, h('button', { class: 'small', onclick: guard(err, () => openApp(x.id)) }, 'Open'), ' ', h('a', { class: 'small', href: `/api${base}/${x.id}/pdf`, target: '_blank', rel: 'noopener' }, 'PDF'),
          // our lien waiver to the GC for the invoice this application made (conditional before the payment, unconditional after)
          x.status === 'Submitted' && waivers?.can(x.invoiceNumber) ? [' ', h('button', { class: 'small', onclick: () => waivers.open(x.invoiceNumber) }, 'Lien Waivers')] : '',
          x.status === 'Submitted' && o.mayReopen && x.id === latest?.id ? [' ', h('button', { class: 'small', onclick: guard(err, async () => { if (await reopenApp(x)) reload(); }) }, 'Reopen')] : '')))))) : h('p', { class: 'muted' }, 'No pay applications yet.'));
}
