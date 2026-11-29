// The one address box used by every form (project, vendor, subcontractor, the estimating form): street, city, state, ZIP.
// It checks itself against the address service and shows a green check; "Change" reopens the fields.
// kind: 'project' = Florida only (state fixed), 'gc' and 'other' = any state. Everything is inserted with textContent (never innerHTML).
import { h, notice, field } from '/ui.js';

// Street, city, state, ZIP. It checks itself: when street and city are filled in (or on opening an unchecked address) the address is
// verified, the fields fold into one line, and a green check shows next to the heading. "Change" reopens the fields.
// Addresses the lookup found for what was typed, each with how sure the match is; nothing is used until the person presses its button.
export function suggestionList(suggestions, onUse, { title } = {}) {
  const best = suggestions[0];
  return h('div', { class: 'addr-sug' }, h('div', { style: 'font-weight:600;margin-bottom:.25rem' }, title || (best && best.confidence >= 0.85 ? 'Found it. Confirm the address:' : 'Possible matches. Check and pick one:')),
    suggestions.map((s) => h('div', { class: 'row', style: 'gap:.5rem;align-items:center;flex-wrap:wrap;margin:.15rem 0' }, h('button', { type: 'button', class: 'small' + (s.confidence >= 0.85 ? ' primary' : ''), onclick: () => onUse(s) }, 'Use This Address'),
      h('span', {}, s.line), h('span', { class: 'muted', style: 'font-size:12px' }, s.confidence != null ? `${Math.round(s.confidence * 100)}% match` : ''))));
}
// How alike two company names are (0..1), ignoring case, punctuation and endings like Inc, LLC, Co., Company.
const ENDINGS = /\b(inc|llc|l\.l\.c|co|corp|corporation|company|ltd|the|pllc|lp)\b/g;
const pairs = (s) => { const out = []; for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2)); return out; };
export function nameLikeness(x, y) {
  const n = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[.,'’]/g, '').replace(ENDINGS, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  const a = n(x), b = n(y); if (!a || !b) return 0; if (a === b) return 1;
  const p = pairs(a), q = pairs(b), pool = [...q]; let hit = 0; for (const t of p) { const i = pool.indexOf(t); if (i >= 0) { hit++; pool.splice(i, 1); } }
  const dice = (2 * hit) / (p.length + q.length || 1), shorter = a.length < b.length ? a : b, longer = a.length < b.length ? b : a;
  return Math.max(dice, longer.startsWith(shorter + ' ') && shorter.length >= 6 ? 0.9 : 0);   // "CW Hayes" is "CW Hayes Construction"
}
export function addressBlock(api, { kind, init, label, readonly = false }) {
  const f = { street: h('input', { placeholder: '123 Main St', autocomplete: 'off', disabled: readonly || null }), city: h('input', { placeholder: 'City', autocomplete: 'off', disabled: readonly || null }), state: h('input', { maxlength: 2, placeholder: 'FL', style: 'text-transform:uppercase', disabled: readonly || kind === 'project' ? true : null }), zip: h('input', { maxlength: 10, inputmode: 'numeric', placeholder: '32801', disabled: readonly || null }) };
  let token = null, verified = false, method = '', busy = false, okSnap = ''; const msg = h('div'), box = h('div', { class: 'addr' }), tick = h('span', { style: 'color:var(--green);font-weight:700;margin-left:.45rem' }), head = h('label', {}, label, tick);
  const read = () => ({ street: f.street.value.trim(), city: f.city.value.trim(), state: (kind === 'project' ? 'FL' : f.state.value).trim().toUpperCase(), zip: f.zip.value.trim() });
  const line = () => { const v = read(); return [v.street, v.city, [v.state, v.zip].filter(Boolean).join(' ')].filter(Boolean).join(', '); };
  const empty = () => { const v = read(); return !v.street && !v.city && !v.zip; };
  function set(a, tok = null) { f.street.value = a?.street || ''; f.city.value = a?.city || ''; f.state.value = kind === 'project' ? 'FL' : a?.state || (kind === 'other' ? 'FL' : ''); f.zip.value = a?.zip || ''; verified = !!(a?.verified && a?.street); token = verified ? tok : null; method = ''; okSnap = verified ? JSON.stringify(read()) : ''; draw(); }
  async function verify(silent) {
    if (busy) return; busy = true; notice(msg, '');
    try {
      const r = await api('POST', '/address/verify', { ...read(), kind });
      if (r.verified) { Object.entries(r.address).forEach(([k, v]) => (f[k].value = v)); token = r.token; verified = true; method = r.method; okSnap = JSON.stringify(read()); draw(); }
      else if (r.suggestions?.length) { notice(msg, ''); msg.append(h('div', { class: 'err', style: 'margin-bottom:.3rem' }, r.errors[0]), suggestionList(r.suggestions, (s) => { Object.entries(s.address).forEach(([k, v]) => (f[k].value = v)); token = s.token; verified = true; method = 'census'; okSnap = JSON.stringify(read()); draw(); }));
        if (r.noMatch && r.token) msg.append(h('button', { type: 'button', class: 'small', style: 'margin-top:.3rem', onclick: () => { Object.entries(r.address).forEach(([k, v]) => (f[k].value = v)); token = r.token; verified = true; method = 'format'; okSnap = JSON.stringify(read()); draw(); } }, 'None Of These: Use It As Entered')); }
      else if (r.noMatch) { notice(msg, r.errors[0]); if (r.token) msg.append(h('button', { type: 'button', class: 'small', style: 'margin-top:.3rem', onclick: () => { Object.entries(r.address).forEach(([k, v]) => (f[k].value = v)); token = r.token; verified = true; method = 'format'; okSnap = JSON.stringify(read()); draw(); } }, 'Use as entered')); }
      else if (!silent) notice(msg, (r.errors || ['That address could not be verified.']).join(' '));
    } catch (e) { if (!silent) notice(msg, e.message); } finally { busy = false; }
  }
  function draw() {
    tick.textContent = verified ? '✓' : ''; tick.title = verified ? (method === 'format' ? 'Address looks complete' : 'Address verified') : '';
    if (verified) box.replaceChildren(h('div', { class: 'addr-ok' }, h('span', { class: 'tick' }, '✓'), h('span', {}, line()), readonly ? '' : h('button', { type: 'button', class: 'small', onclick: () => { verified = false; token = null; draw(); } }, 'Change')));
    else if (readonly) box.replaceChildren(empty() ? h('span', { class: 'muted' }, '—') : h('div', { class: 'ro-val' }, line(), h('span', { class: 'muted', style: 'font-size:12px;margin-left:.4rem' }, '(not checked)')));   // open (read-only): the address as one line, no empty boxes
    else box.replaceChildren(h('div', { class: 'form' }, field('Street', f.street, 'wide'), field('City', f.city), field('State', f.state), field('ZIP', f.zip), readonly ? '' : h('div', {}, h('button', { type: 'button', onclick: () => verify(false) }, 'Verify address'))), msg);
  }
  const auto = () => { const v = read(); if (!readonly && !verified && v.street && (v.city || v.zip)) verify(true); };
  for (const k of ['street', 'city', 'state', 'zip']) f[k].addEventListener('change', () => { if (verified && JSON.stringify(read()) === okSnap) return; verified = false; token = null; auto(); });   // a change event from a box that was just replaced changes nothing
  const snap = () => JSON.stringify(read()); let first = '';
  set(init); first = snap(); if (!verified) setTimeout(auto, 0);
  if (readonly && empty()) box.replaceChildren(h('span', { class: 'muted' }, '—'));
  const get = () => ({ ...read(), ...(token ? { token } : {}) });
  // What a form sends: nothing when the address was not touched, an empty address to clear it, otherwise the checked address.
  const payload = () => {
    if (readonly || snap() === first) return {};
    if (empty()) return { addr: {} };
    if (!verified) throw new Error('Press "Verify address" on the address (or clear it) before saving.');
    return { addr: get() };
  };
  return { el: box, head, set: (a, t, send = false) => { set(a, t); first = send ? '' : snap(); }, verifyNow: () => verify(true), empty, ok: () => verified, get, payload };
}
