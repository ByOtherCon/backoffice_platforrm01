// Extra work tickets, shared by the field Time Clock (a supervisor on a phone) and the project's Change Orders tab (the office).
// Only where the requests go differs: `root` is /clock/tickets on the Time Clock and /projects/<id>/extra-work in the office.
// A ticket has no price anywhere on the Time Clock or on its PDF. Only the office sees a price: the change order it creates from the
// ticket starts with a suggested price from the estimating sheet, shown with its working (priceWorking below), which the office can change.
import { h, usd, guard, notice, modal, formModal, field, todayStr, day } from '/ui.js';
import { ticketTotal, revenueFollower } from '/tickettotal.js';
const hrs = (n) => (Math.round(Number(n) * 100) / 100).toString();
const stamp = (ts) => (ts ? new Date(ts).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const PILL = { Signed: 'Approved', 'Not Signed': 'Pending', 'Change Order Created': 'Paid', Void: 'Rejected', Open: '' };
export const statusPill = (t) => h('span', { class: 'pill ' + (PILL[t.status] || '') }, t.status);
export const ageText = (t) => (t.ageDays === 0 ? 'Today' : `${t.ageDays} day${t.ageDays === 1 ? '' : 's'} old`);
const MAX_PHOTOS = 8;
// Office only: how the suggested price was worked out, line by line, as the server sends it (never sent to the Time Clock).
// p: the pricing on a change order draft, or the basis kept with a ticket once its change order exists (then it also has entered and at).
// typed: on the form only, what the office has typed so far ({ materials, trip }). The lines for materials, the trip charge, the minimum
// and the total are then worked out again here, with the same arithmetic the server uses (tickettotal.js); the server works it out once
// more when the change order is created, and that is what is kept.
export function priceWorking(p, typed = null) {
  if (!p) return '';
  if (typed && p.parts) { const t = ticketTotal(p.parts, typed); p = { ...p, suggested: t.suggested, rows: [...p.rows.slice(0, p.parts.headRows), ...t.rows], notes: [...p.notes.slice(0, p.parts.headNotes), ...t.notes], notIncluded: [...t.notIncluded, ...p.notIncluded.slice(-1)] }; }
  const small = 'margin:.2rem 0;font-size:13px';
  return h('div', { class: 'ew-state', style: 'margin:0' },
    h('div', {}, h('b', {}, p.suggested === null ? 'No Suggested Price' : `Suggested Price: ${usd(p.suggested)}`), p.entered !== undefined && p.entered !== null ? ` (the change order was created at ${usd(p.entered)}${p.by ? ` by ${p.by}` : ''})` : ''),
    p.sheetLine ? h('div', { class: 'muted', style: small }, `Estimating sheet: ${p.sheetLine}`) : '',
    p.rows?.length ? h('table', { style: 'margin:.3rem 0' }, h('tbody', {}, p.rows.map((r) => h('tr', { class: r.total ? 'total' : '', title: r.source || '' }, h('td', { style: 'white-space:normal' }, r.text), h('td', { class: 'n' }, r.amount === null || r.amount === undefined ? '' : usd(r.amount)))))) : '',
    (p.reasons || []).map((r) => h('p', { style: small }, h('b', {}, 'Not Priced: '), r)), (p.notes || []).map((n) => h('p', { style: small }, n)),
    (p.notIncluded || []).map((n) => h('p', { style: small }, h('b', {}, 'Not In The Price: '), n)));
}

// Office only, on Create Change Order from a ticket: the Materials box, the Add Trip Charge tick and the working, which is shown again
// as the office types. Revenue Change (the amount box handed in) follows the suggestion until the office types its own figure there.
// d: the change order draft from the server; ticket: the ticket it is made from. values(): what is sent with the change order.
export function ticketPriceFields(d, ticket, amount) {
  const parts = d.pricing?.parts || {}, has = Number(parts.amount) > 0, box = h('div');
  const mat = h('input', { type: 'number', min: '0', step: '0.01', inputmode: 'decimal', placeholder: 'Optional', value: d.materials ?? '' }), trip = h('input', { type: 'checkbox', disabled: has ? null : true }); trip.checked = has && !!d.tripCharge;
  const typed = () => ({ materials: Number(mat.value), trip: trip.checked }), follow = revenueFollower(); amount.addEventListener('input', () => follow.typed(amount.value));
  const redraw = () => { const s = ticketTotal(parts, typed()).suggested; box.replaceChildren(priceWorking(d.pricing, typed())); amount.value = follow.next(amount.value, s); };
  mat.oninput = redraw; trip.onchange = redraw; box.replaceChildren(priceWorking(d.pricing, typed()));
  const listed = ticket.materials?.length ? `On the ticket: ${ticket.materials.map((m) => `${m.quantity} ${m.unit} ${m.description}`).join('; ')}.` : 'The ticket lists no materials.';
  const hint = (t) => h('p', { class: 'muted', style: 'margin:.1rem 0 0;font-size:13px' }, t);
  return { values: () => ({ materials: mat.value.trim(), tripCharge: trip.checked }), fields: [
    h('div', {}, field('Materials', mat), hint(`The price of the materials, in dollars. Leave empty for none. ${listed}`)),
    h('div', {}, h('label', { style: 'display:flex;gap:.5rem;align-items:center;text-transform:none;letter-spacing:0;font-weight:400;font-size:14px' }, trip, 'Add Trip Charge'),
      hint(has ? `Adds the Trip Charge of ${usd(parts.amount)} (${parts.trade}) as its own line, on top of labor and materials. ${ticket.returnTrip ? `The ticket says Return Trip To The Job${ticket.status === 'Not Signed' ? ', but the GC did not sign it, so that is the supervisor\'s word only: confirm it first' : ''}.` : 'The ticket does not say Return Trip To The Job.'}`
        : `No amount is set for ${parts.trades || 'this trade'}, so there is no Trip Charge to add${ticket.returnTrip ? ', although the ticket says Return Trip To The Job' : ''}. The owner sets it in Admin, AI Estimating, Minimum Ticket And Trip Charge.`)),
    h('div', { class: 'wide' }, h('label', {}, 'How The Suggested Price Was Worked Out'), box)] };
}

// Admin, AI Estimating: the Minimum Ticket / Trip Charge, one dollar amount per trade. Everyone in the tab sees it; only the owner types it.
export async function ticketMinimumCard({ api, owner, render }) {
  const title = 'Minimum Ticket And Trip Charge', err = h('div');
  let d; try { d = await api('GET', '/settings/ticket-minimums'); } catch (e) { return h('div', { class: 'card' }, h('h2', {}, title), h('p', { class: 'muted' }, e.message)); }
  const boxes = d.trades.map((t) => ({ t, box: h('input', { type: 'number', min: '0', max: String(d.max), step: '0.01', inputmode: 'decimal', placeholder: 'No Minimum', value: t.amount ?? '', disabled: owner ? null : true, style: 'max-width:9rem', 'aria-label': `Minimum for ${t.name}` }) }));
  const save = guard(err, async () => { await api('PUT', '/settings/ticket-minimums', { amounts: Object.fromEntries(boxes.map(({ t, box }) => [t.id, box.value.trim()])) }); render(); });
  return h('div', { class: 'card' }, h('h2', {}, title),
    h('p', { class: 'muted', style: 'margin-top:0' }, 'One amount for each trade, used two ways on Create Change Order from an extra work ticket. Trip charge: when we return to a job for an add-on ticket or to fix something that is not our fault or not part of our scope, the amount is added as its own line on top of labor and materials. Minimum ticket: it is the least any ticket in that trade starts at, so a total that works out to less starts at this amount. On a return trip the trip charge already meets the minimum, so the amount is never counted twice. A ticket with several trades uses the highest amount among them, once. Leave a trade empty for no trip charge and no minimum. The office can still change the price on the form. The crew never sees it.'),
    d.setAt ? h('p', { class: 'muted', style: 'font-size:13px' }, `Last changed ${stamp(d.setAt)}${d.setBy ? ` by ${d.setBy}` : ''}.`) : h('p', {}, h('strong', {}, 'No minimum is set yet. '), owner ? 'Type the amount beside each trade that has one and press Save Minimums.' : ''),
    d.trades.length ? h('div', { class: 'scroll' }, h('table', { class: 'nostack' }, h('thead', {}, h('tr', {}, h('th', {}, 'Trade'), h('th', {}, 'Minimum Ticket / Trip Charge ($)'))),
      h('tbody', {}, boxes.map(({ t, box }) => h('tr', { class: t.archived ? 'muted' : '' }, h('td', { style: 'white-space:normal' }, t.name, t.archived ? ' (archived)' : ''), h('td', {}, box))))))
      : h('p', { class: 'muted' }, 'There are no trades yet. Add them in Admin, Lists, Trades.'),
    owner && d.trades.length ? h('div', { class: 'row', style: 'margin-top:.6rem' }, h('button', { class: 'primary', type: 'button', onclick: save }, 'Save Minimums')) : '',
    owner ? '' : h('p', { class: 'muted' }, 'Only the owner sets the minimum.'), err);
}

// A phone photo is several megabytes. It is made smaller in the browser before it is sent (the long side at most 1600 points), so it
// goes up on a weak jobsite signal and the ticket's PDF stays small. If the browser cannot do that, the photo is sent as it is;
// the server checks type and size either way.
async function smaller(file) {
  try {
    if (file.size < 600 * 1024) return file;
    const pic = await createImageBitmap(file), scale = Math.min(1, 1600 / Math.max(pic.width, pic.height)), c = document.createElement('canvas');
    c.width = Math.round(pic.width * scale); c.height = Math.round(pic.height * scale); c.getContext('2d').drawImage(pic, 0, 0, c.width, c.height);
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.82)); if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[a-z0-9]+$/i, '') + '.jpg', { type: 'image/jpeg' });
  } catch { return file; }
}
async function upload(url, file) {
  const res = await fetch('/api' + url, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(file.name) }, body: file });
  const data = await res.json().catch(() => ({})); if (!res.ok) throw new Error(data.error || 'The photo could not be sent.');
  return data;
}

// The box a person signs in with a finger (or the mouse). The paper is always white and the ink dark, in the light and the dark look,
// because the picture is printed on the ticket's PDF.
function signaturePad() {
  const c = h('canvas', { class: 'ew-pad', 'aria-label': 'Sign here' }); let ctx = null, last = null, inked = 0;
  const size = () => { const r = c.getBoundingClientRect(), k = Math.min(2, window.devicePixelRatio || 1); c.width = Math.max(200, Math.round(r.width * k)); c.height = Math.max(80, Math.round(r.height * k)); ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.strokeStyle = '#141826'; ctx.lineWidth = 2.4 * k; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; inked = 0; };
  const at = (e) => { const r = c.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height }; };
  c.addEventListener('pointerdown', (e) => { if (!ctx) size(); e.preventDefault(); c.setPointerCapture?.(e.pointerId); last = at(e); ctx.beginPath(); ctx.arc(last.x, last.y, ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fillStyle = '#141826'; ctx.fill(); inked += 1; });
  c.addEventListener('pointermove', (e) => { if (!last) return; e.preventDefault(); const p = at(e); ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); inked += Math.hypot(p.x - last.x, p.y - last.y); last = p; });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) c.addEventListener(ev, () => { last = null; });
  return { el: c, clear: () => size(), get: () => { if (!ctx || inked < 40) throw new Error('Sign in the box with a finger first.'); return c.toDataURL('image/png'); } };
}

export function makeExtraWork({ api, root, office = null, projects = [], trades = [], minDate = null, defaultProjectId = '', changed = () => {} }) {
  const url = (t, rest = '') => `${root}/${t.id}${rest}`;
  // The server refuses to sign a ticket that changed after this screen read it. The newest ticket is then shown on the same screen, so
  // the person signing reads what will really be signed.
  const reread = async (e, t, bg, show, done) => { if (!/was changed after it was opened/.test(e.message)) throw e; const fresh = await api('GET', url(t)); bg.remove(); changed(); show(fresh, done, e.message); };
  // The change order made from a ticket is on the same page (the Change Orders card above the list): go to its row and mark it for a moment.
  const showCo = (t) => (e) => { e.preventDefault(); document.querySelectorAll('.modal-bg').forEach((m) => m.remove()); const row = document.getElementById('co-' + t.changeOrder.id); if (!row) return; row.scrollIntoView({ block: 'center' }); row.classList.add('ew-hit'); setTimeout(() => row.classList.remove('ew-hit'), 2500); };
  // ---- what the ticket says, read-only: the same on the ticket window and on the screen the GC signs
  function summary(t) {
    const kv = (k, v) => [h('b', {}, k), h('span', {}, v)];
    return h('div', { class: 'ew-sum' }, h('div', { class: 'kv' }, kv('Project', t.project), kv('Date Of The Work', day(t.date)), t.night ? kv('Night Or After Hours', 'Yes') : '', t.returnTrip ? kv('Return Trip To The Job', 'Yes') : '', kv('Asked By', `${t.askedByName}, ${t.askedByCompany}`), t.madeBy ? kv('Written By', t.madeBy) : ''),
      h('h3', {}, 'What The GC Asked For'), h('p', { class: 'ask' }, t.request),
      h('h3', {}, 'Crew Hours By Trade'), h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Trade'), h('th', { class: 'n' }, 'People'), h('th', { class: 'n' }, 'Hours Each'), h('th', { class: 'n' }, 'Total Hours'))),
        h('tbody', {}, t.labor.map((l) => h('tr', {}, h('td', {}, l.trade), h('td', { class: 'n' }, l.people), h('td', { class: 'n' }, hrs(l.hours)), h('td', { class: 'n' }, hrs(l.totalHours))))), h('tfoot', {}, h('tr', { class: 'total' }, h('td', { colspan: 3 }, 'Total'), h('td', { class: 'n' }, hrs(t.totalHours))))),
      h('h3', {}, 'Materials Used'), t.materials.length ? h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Description'), h('th', { class: 'n' }, 'Quantity'), h('th', {}, 'Unit'))), h('tbody', {}, t.materials.map((m) => h('tr', {}, h('td', { style: 'white-space:normal' }, m.description), h('td', { class: 'n' }, m.quantity), h('td', {}, m.unit))))) : h('p', { class: 'muted', style: 'margin:0' }, 'No materials were listed.'));
  }
  const stateLine = (t) => h('div', { class: 'ew-state' }, statusPill(t), ' ', h('span', { class: 'muted' }, ageText(t)),
    t.printedName ? h('div', {}, `Signed by ${t.printedName} on ${stamp(t.signedAt)}.`) : '', t.notSignedReason ? h('div', {}, `${t.printedName ? 'First saved as Not Signed' : 'Not Signed'}: ${t.notSignedReason}`) : '',
    t.voidReason ? h('div', {}, `Void: ${t.voidReason}`) : '', t.changeOrder ? h('div', {}, 'Change order: ', h('a', { href: `#/projects/${t.projectId}/cos`, title: 'Show this change order in the list', onclick: showCo(t) }, t.changeOrder.number)) : '');

  // ---- writing or changing a ticket
  function form(t, done) {
    const proj = office ? null : h('select', {}, h('option', { value: '' }, 'Choose the job…'), projects.map((p) => h('option', { value: p.id }, p.name)));
    if (proj) proj.value = t?.projectId || defaultProjectId || '';
    const date = h('input', { type: 'date', value: t?.date || todayStr(), max: todayStr(), ...(minDate ? { min: minDate } : {}) }), ask = h('textarea', { rows: 3, placeholder: 'What did the GC ask for? Say what and where.', value: t?.request || '' });
    const who = h('input', { placeholder: 'Name', value: t?.askedByName || '' }), co = h('input', { placeholder: 'Company', value: t?.askedByCompany || '' });
    const night = h('input', { type: 'checkbox' }); night.checked = !!t?.night; const back = h('input', { type: 'checkbox' }); back.checked = !!t?.returnTrip;
    const laborBox = h('div'), matBox = h('div'), labor = [], mats = [], cap = (label, box) => h('div', {}, h('span', { class: 'ew-cap' }, label), box);   // a small name over each box: a filled box no longer shows its hint
    const addLabor = (l = {}) => { const tr = h('select', { 'aria-label': 'Trade' }, h('option', { value: '' }, 'Trade…'), trades.map((x) => h('option', { value: x.id }, x.name))); if (l.tradeId) tr.value = l.tradeId;
      const people = h('input', { type: 'number', min: '1', max: '50', step: '1', inputmode: 'numeric', placeholder: 'People', 'aria-label': 'Number of people', value: l.people ?? '' }), hours = h('input', { type: 'number', min: '0.25', max: '24', step: '0.25', inputmode: 'decimal', placeholder: 'Hours each', 'aria-label': 'Hours each', value: l.hours ?? '' });
      const row = h('div', { class: 'ew-line' }, cap('Trade', tr), cap('People', people), cap('Hours Each', hours), h('button', { class: 'small', type: 'button', onclick: () => { if (labor.length > 1) { labor.splice(labor.indexOf(row), 1); row.remove(); } } }, 'Remove')); row._get = () => ({ tradeId: tr.value, people: Number(people.value), hours: Number(hours.value) }); labor.push(row); laborBox.append(row); };
    const addMat = (m = {}) => { const d = h('input', { placeholder: 'What was used', 'aria-label': 'Material description', value: m.description || '' }), n = h('input', { type: 'number', min: '0', step: '0.01', inputmode: 'decimal', placeholder: 'Quantity', 'aria-label': 'Quantity', value: m.quantity ?? '' }), u = h('input', { placeholder: 'Unit', 'aria-label': 'Unit', maxlength: 20, value: m.unit || '' });
      const row = h('div', { class: 'ew-line' }, cap('What Was Used', d), cap('Quantity', n), cap('Unit', u), h('button', { class: 'small', type: 'button', onclick: () => { mats.splice(mats.indexOf(row), 1); row.remove(); } }, 'Remove')); row._get = () => ({ description: d.value, quantity: Number(n.value), unit: u.value }); mats.push(row); matBox.append(row); };
    (t?.labor?.length ? t.labor : [{}]).forEach(addLabor); (t?.materials || []).forEach(addMat);
    formModal(t ? `Change Extra Work Ticket ${t.number}` : 'New Extra Work Ticket', [
      h('p', { class: 'muted wide', style: 'margin:0' }, 'Write down work the GC asked for that is not in the contract. No price goes on a ticket: the office prices it on the change order.'),
      proj ? field('Job', proj) : '', field('Date Of The Work', date), field('What The GC Asked For', ask, 'wide'), field('Who Asked (Name)', who), field('Who Asked (Company)', co),
      h('div', { class: 'wide' }, h('label', { style: 'display:flex;gap:.5rem;align-items:center;text-transform:none;letter-spacing:0;font-weight:400;font-size:14px' }, night, 'Night Or After-Hours Work'), h('p', { class: 'muted', style: 'margin:.1rem 0 0;font-size:13px' }, 'Tick it only when this work was done at night or after hours. It is written on the ticket the GC signs.')),
      h('div', { class: 'wide' }, h('label', { style: 'display:flex;gap:.5rem;align-items:center;text-transform:none;letter-spacing:0;font-weight:400;font-size:14px' }, back, 'Return Trip To The Job'), h('p', { class: 'muted', style: 'margin:.1rem 0 0;font-size:13px' }, 'We came back to the job for this work: an add-on, or to fix something that is not our fault or not part of our scope.')),
      h('div', { class: 'wide' }, h('label', {}, 'Crew Hours By Trade'), h('p', { class: 'muted', style: 'margin:.1rem 0 .4rem;font-size:13px' }, 'One line per trade: the trade, how many people, and the hours each person worked.'), laborBox, h('button', { class: 'small', type: 'button', onclick: () => addLabor() }, '+ Another Trade')),
      h('div', { class: 'wide' }, h('label', {}, 'Materials Used'), h('p', { class: 'muted', style: 'margin:.1rem 0 .4rem;font-size:13px' }, 'Leave empty when no materials were used. For each: what it is, how much, and the unit (sheets, boxes, feet).'), matBox, h('button', { class: 'small', type: 'button', onclick: () => addMat() }, '+ Material'))],
    async () => {
      if (proj && !proj.value) throw new Error('Choose the job.');
      const ls = labor.map((r) => r._get()); if (ls.some((l) => !l.tradeId)) throw new Error('Choose a trade for every line of crew hours.'); if (ls.some((l) => !(l.people >= 1) || !(l.hours > 0))) throw new Error('Enter the number of people and the hours each for every trade.');
      const body = { ...(proj ? { projectId: proj.value } : {}), date: date.value, request: ask.value, askedByName: who.value, askedByCompany: co.value, night: night.checked, returnTrip: back.checked, labor: ls, materials: mats.map((r) => r._get()) };
      const saved = t ? await api('PUT', url(t), body) : await api('POST', root, body); changed(); done?.(saved);
    }, t ? 'Save Changes' : 'Save Ticket');
  }

  // ---- the GC's superintendent reads the ticket and signs it on this phone
  function signForm(t, done, note = '') {
    const name = h('input', { autocomplete: 'off', placeholder: 'Printed name of the person signing' }), pad = signaturePad();
    const bg = formModal(`Sign Extra Work Ticket ${t.number}`, [note ? h('p', { class: 'notice warn wide', style: 'margin:0' }, note) : '', h('p', { class: 'wide', style: 'margin:0' }, 'Hand this screen to the GC\'s superintendent. Please read the ticket, type your name, and sign in the box.'),
      h('div', { class: 'wide' }, summary(t)), h('p', { class: 'wide ew-state', style: 'margin:0' }, t.statement),
      field('Printed Name', name, 'wide'), h('div', { class: 'wide' }, h('label', {}, 'Signature'), pad.el, h('button', { class: 'small', type: 'button', style: 'margin-top:.4rem', onclick: () => pad.clear() }, 'Clear'))],
    async () => { if (name.value.trim().length < 2) throw new Error('Type the printed name of the person signing.'); const body = { printedName: name.value, signature: pad.get(), version: t.version }; let saved; try { saved = await api('POST', url(t, '/sign'), body); } catch (e) { return reread(e, t, bg, signForm, done); } changed(); done?.(saved); }, 'Sign Ticket');
    requestAnimationFrame(() => pad.clear());   // the box is measured once it is on the screen
  }
  function notSignedForm(t, done, note = '') {
    const why = h('textarea', { rows: 3, placeholder: 'For example: the superintendent had left the site, or would not sign.' });
    const bg = formModal(`Save Ticket ${t.number} As Not Signed`, [note ? h('p', { class: 'notice warn wide', style: 'margin:0' }, note) : '', h('p', { class: 'muted wide', style: 'margin:0' }, 'The office is told and can still make a change order from it. After this the ticket can no longer be changed; it can still be signed later.'), field('Why Was It Not Signed?', why, 'wide')],
      async () => { let saved; try { saved = await api('POST', url(t, '/not-signed'), { reason: why.value, version: t.version }); } catch (e) { return reread(e, t, bg, (fresh, d, msg) => { open(fresh); alert(msg.replace(', then sign', ', then save it as Not Signed')); }, done); } changed(); done?.(saved); }, 'Save As Not Signed');
  }

  // ---- one ticket: everything on it, its photos, and what can be done next
  function open(t) {
    const err = h('div'), again = (x) => { bg.remove(); open(x); }, refresh = async () => again(await api('GET', url(t)));
    const pick = h('input', { type: 'file', accept: 'image/jpeg,image/png', multiple: true, style: 'display:none' });
    pick.onchange = guard(err, async () => { const files = [...pick.files]; pick.value = ''; if (!files.length) return; if (t.photos.length + files.length > MAX_PHOTOS) throw new Error(`A ticket takes up to ${MAX_PHOTOS} photos. It has ${t.photos.length}.`);
      notice(err, files.length === 1 ? 'Sending the photo…' : `Sending ${files.length} photos…`, 'ok'); try { for (const f of files) await upload(url(t, '/photos'), await smaller(f)); } finally { await refresh(); } });
    const photos = h('div', {}, h('h3', { style: 'font-size:14px;margin:.9rem 0 .25rem' }, `Photos (${t.photos.length} Of ${MAX_PHOTOS})`),
      t.photos.length ? h('div', { class: 'ew-photos' }, t.photos.map((p) => h('figure', {}, h('a', { href: `/api${url(t, '/photos/' + p.id)}`, target: '_blank', rel: 'noopener', title: p.name }, h('img', { src: `/api${url(t, '/photos/' + p.id)}`, alt: p.name, loading: 'lazy' })),
        t.canEdit ? h('button', { class: 'small', type: 'button', title: 'Remove this photo', 'aria-label': `Remove ${p.name}`, onclick: guard(err, async () => { await api('DELETE', url(t, '/photos/' + p.id)); await refresh(); }) }, '✕') : ''))) : h('p', { class: 'muted', style: 'margin:0' }, 'No photos.'),
      t.canEdit && t.photos.length < MAX_PHOTOS ? [pick, h('button', { class: 'small', type: 'button', style: 'margin-top:.4rem', onclick: () => pick.click() }, '+ Add Photo')] : '');
    const acts = [];
    if (t.canEdit) acts.push(h('button', { onclick: () => { bg.remove(); form(t, open); } }, 'Change'));
    if (t.canSign) acts.push(h('button', { class: 'primary', onclick: () => { bg.remove(); signForm(t, open); } }, 'Get GC Signature'));
    if (t.canEdit) acts.push(h('button', { onclick: () => { bg.remove(); notSignedForm(t, open); } }, 'Save As Not Signed'));
    if (t.canEdit) acts.push(h('button', { class: 'danger', onclick: guard(err, async () => { if (!confirm(`Delete ticket ${t.number}? It has not been signed.`)) return; await api('DELETE', url(t)); bg.remove(); changed(); }) }, 'Delete Ticket'));
    const officeBox = office ? officeParts(t, err, again, () => bg.remove()) : '';
    const bg = modal(`Extra Work Ticket ${t.number}`, h('div', {}, stateLine(t), summary(t), photos, officeBox, err,
      t.canEdit ? h('p', { class: 'muted', style: 'font-size:13px' }, 'Once the ticket is signed, or saved as Not Signed, it can no longer be changed.') : '',
      acts.length ? h('div', { class: 'row', style: 'gap:.5rem;flex-wrap:wrap;margin-top:.8rem' }, acts) : ''), { mode: 'info' });
  }
  // ---- only in the office: the signature as drawn, the PDF, the office note, Create Change Order and Void
  function officeParts(t, err, again, close) {
    const note = h('textarea', { rows: 2, placeholder: 'A note for the office. It is not shown to the crew and is not on the PDF.', value: t.officeNote || '' });
    const voidIt = () => { const why = h('textarea', { rows: 2 }); formModal(`Mark Ticket ${t.number} Void`, [h('p', { class: 'muted wide', style: 'margin:0' }, 'A voided ticket stays on the list, raises no alerts and cannot become a change order. This cannot be undone.'), field('Why Is It Void?', why, 'wide')],
      async () => { const v = await api('POST', url(t, '/void'), { reason: why.value }); changed(); close(); open(v); }, 'Mark Void', { danger: true }); };
    return h('div', {},
      t.printedName ? [h('h3', { style: 'font-size:14px;margin:.9rem 0 .25rem' }, 'Signature'), h('img', { class: 'ew-signed', src: `/api${url(t, '/signature')}`, alt: `Signature of ${t.printedName}` })] : '',
      h('p', { style: 'margin:.6rem 0' }, h('a', { href: `/api${url(t, '/pdf')}`, target: '_blank', rel: 'noopener' }, 'Open The Ticket As A PDF'), h('span', { class: 'muted' }, ' (no prices on it)')),
      field('Office Note', note), h('button', { class: 'small', type: 'button', style: 'margin-top:.4rem', onclick: guard(err, async () => { again(await api('PUT', url(t), { officeNote: note.value })); }) }, 'Save Note'),
      t.priceBasis ? [h('h3', { style: 'font-size:14px;margin:.9rem 0 .25rem' }, 'How The Price Was Suggested'), priceWorking(t.priceBasis)] : '',
      t.canMakeChangeOrder || t.canVoid ? h('div', { class: 'row', style: 'gap:.5rem;flex-wrap:wrap;margin-top:.9rem' },
        t.canMakeChangeOrder ? h('button', { class: 'primary', onclick: guard(err, async () => { const full = await api('GET', url(t)); close(); office.createChangeOrder(full); }) }, 'Create Change Order') : '',
        t.canVoid ? h('button', { class: 'danger', onclick: voidIt }, 'Mark Void') : '') : '');
  }
  // ---- the list: on the Time Clock a supervisor's own tickets, in the office every ticket on the project
  function list(tickets) {
    if (!tickets.length) return h('p', { class: 'muted' }, office ? 'No extra work tickets on this project.' : 'No tickets in the last 30 days.');
    return h('div', { class: 'scroll' }, h('table', {}, office ? h('thead', {}, h('tr', {}, ['Ticket', 'Date', 'What The GC Asked For', 'Asked By', 'Written By'].map((x) => h('th', {}, x)), h('th', { class: 'n' }, 'Hours'), h('th', {}, 'Status'), h('th'))) : '',
      h('tbody', {}, tickets.map((t) => h('tr', {}, office ? h('td', {}, t.number) : '', h('td', { style: 'white-space:nowrap' }, day(t.date)),
        h('td', { style: 'white-space:normal' }, office ? '' : h('div', { class: 'muted', style: 'font-size:12px' }, t.project), t.request.length > 90 ? t.request.slice(0, 90) + '…' : t.request),
        office ? [h('td', { style: 'white-space:normal' }, `${t.askedByName}, ${t.askedByCompany}`), h('td', {}, t.madeBy || '—'), h('td', { class: 'n' }, hrs(t.totalHours))] : '',
        h('td', {}, statusPill(t), h('div', { class: 'muted', style: 'font-size:12px' }, ageText(t)), office && t.changeOrder ? h('div', { style: 'font-size:12px' }, 'Change order ', h('a', { href: `#/projects/${t.projectId}/cos`, title: 'Show this change order in the list', onclick: showCo(t) }, t.changeOrder.number)) : ''),
        h('td', {}, h('button', { class: 'small', onclick: () => open(t) }, 'Open')))))));
  }
  return { list, open, start: () => form(null, open) };
}
