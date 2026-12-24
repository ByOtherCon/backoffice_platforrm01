// Admin, AI Estimating: the one place to choose what the estimating AI uses: which file in the Estimating Sheet folder is the sheet, the
// Claude model and effort, the estimating instructions, and the Word templates the platform makes proposals and change orders from.
// Everyone in this tab can see what is in use; only the owner (Super Admin) changes it. The AI Estimating page only shows it.
// Text is inserted with textContent only.
import { h, notice, guard, modal, when } from '/ui.js';
let C;
export const init = (c) => { C = c; };
const api = (...a) => C.api(...a);
const by = (at, who) => (at ? ` · ${when(at)}${who ? ' by ' + who : ''}` : '');
const pill = (t, tone = 'Approved') => h('span', { class: `pill ${tone}`, style: 'margin-left:.4rem' }, t);

export async function adminCards() {
  const d = await api('GET', '/estimating/setup');
  return [sheetCard(d), modelCard(d), instructionsCard(d), templateCard(d, 'proposal'), templateCard(d, 'co')];
}

// ---------------------------------------------------------------- the sheet version
function sheetCard(d) {
  const sh = d.sheet, err = h('div'), sup = d.canEdit;
  const open = sh.folderUrl ? h('a', { href: sh.folderUrl, target: '_blank', rel: 'noopener' }, 'Open The Estimating Sheet Folder') : '';
  const choose = (id) => guard(err, async () => { await api('PUT', '/estimating/setup/sheet', { id }); C.render(); });
  const rows = sh.all;   // the newest version first (the server sorts them)
  const status = sh.choice ? [h('strong', {}, `In use: ${sh.choice.name}`), by(sh.choice.setAt, sh.choice.setBy), '.']
    : sh.all.length ? [h('strong', {}, 'No version is chosen. '), `The AI reads every file in the folder (${sh.inUse.join(', ') || 'none readable'}) and the Price Calculator uses the newest version. Choose one so every estimate prices from the same sheet.`]
      : [h('strong', {}, 'The folder is empty. '), 'Put the current estimating sheet (Excel) in it, then choose it here.'];
  return h('div', { class: 'card' }, h('h2', {}, 'Estimating Sheet Version'),
    h('p', { class: 'muted', style: 'margin-top:0' }, 'The AI, the Price Calculator and the math check all price from the one file chosen here. Put a new version (for example Estimating v3.1) in the Estimating Sheet folder in SharePoint, then press Use This Version on it. Once a version is chosen it stays in use, even with a newer file in the folder, until another is chosen here. Open conversations are told about the change with their next answer.'),
    !sh.connected ? h('p', { class: 'err' }, 'SharePoint is not connected, so there is no estimating sheet. Connect it in Admin, Connections.') : [
      h('p', {}, status, ' ', open),
      rows.length ? h('div', { class: 'scroll' }, h('table', { class: 'nostack' }, h('thead', {}, h('tr', {}, ['File', 'Version', 'Changed', ''].map((x) => h('th', {}, x)))),
        h('tbody', {}, rows.map((f) => h('tr', {},
          h('td', { style: 'white-space:normal' }, h('a', { href: f.webUrl, target: '_blank', rel: 'noopener' }, f.name), sh.choice?.id === f.id ? pill('In Use') : !sh.choice && f.used ? pill('Read', 'Pending') : '', f.readable ? '' : h('span', { class: 'muted' }, ' · cannot be read')),
          h('td', {}, f.version || '—'), h('td', {}, f.modified ? when(f.modified) : '—'),
          h('td', {}, sup && f.readable && sh.choice?.id !== f.id ? h('button', { class: 'small', type: 'button', onclick: choose(f.id) }, 'Use This Version') : '')))))) : '',
      sup && sh.choice ? h('p', { style: 'margin:.5rem 0 0' }, h('button', { class: 'small', type: 'button', title: 'Stop using one chosen file and read every file in the folder, as before', onclick: guard(err, async () => { if (!confirm('Read every file in the Estimating Sheet folder instead of one chosen version?')) return; await api('PUT', '/estimating/setup/sheet', { id: null }); C.render(); }) }, 'Read Every File Instead')) : '',
      sup ? '' : h('p', { class: 'muted' }, 'Only the owner chooses the sheet.')],
    sh.problems.length ? h('div', { class: 'err' }, sh.problems.join(' ')) : '', err);
}

// ---------------------------------------------------------------- the model and effort
const EFFORT = { medium: 'Medium: quicker and cheaper, less thorough', high: 'High: the default, careful pricing', xhigh: 'Extra High: more careful, slower', max: 'Max: the most careful, slowest and most costly' };
function modelCard(d) {
  const m = d.model, err = h('div'), sup = d.canEdit;
  const model = h('select', { disabled: sup ? null : true }, m.options.map((o) => h('option', { value: o.id }, o.label))); model.value = m.model;
  const effort = h('select', { disabled: sup ? null : true }, m.efforts.map((e) => h('option', { value: e }, EFFORT[e] || e))); effort.value = m.effort;
  const note = h('p', { class: 'muted', style: 'margin:.3rem 0 0;font-size:13px' });
  const showNote = () => { note.textContent = m.options.find((o) => o.id === model.value)?.note || ''; }; model.onchange = showNote; showNote();
  return h('div', { class: 'card' }, h('h2', {}, 'Claude Model For Estimating'),
    h('p', { class: 'muted', style: 'margin-top:0' }, 'The model and effort every Estimate With AI conversation runs on. Higher effort thinks longer before answering: more careful, slower and more costly. A change reaches open conversations with their next answer. What each answer costs is in Admin, AI.'),
    h('p', {}, h('strong', {}, `In use: ${m.label}, ${(EFFORT[m.effort] || m.effort).split(':')[0].toLowerCase()} effort`), m.custom ? by(m.setAt, m.setBy) : ' · the starting setting', '.'),
    h('div', { class: 'row', style: 'gap:.6rem;flex-wrap:wrap;align-items:flex-end' }, h('div', {}, h('label', {}, 'Model'), model), h('div', {}, h('label', {}, 'Effort'), effort),
      sup ? h('button', { class: 'primary', type: 'button', onclick: guard(err, async () => { await api('PUT', '/estimating/setup/model', { model: model.value, effort: effort.value }); C.render(); }) }, 'Save Model') : ''),
    note, sup ? '' : h('p', { class: 'muted' }, 'Only the owner changes the model.'), err);
}

// ---------------------------------------------------------------- the instructions
function instructionsCard(d) {
  const i = d.instructions, err = h('div');
  return h('div', { class: 'card' }, h('h2', {}, 'Estimating Instructions'),
    h('p', { class: 'muted', style: 'margin-top:0' }, 'The scope rules and writing guide the AI follows with every answer. Prices come from the estimating sheet above; these instructions are for the rules that are not in it. A conversation keeps the instructions it started with and is told when they change.'),
    h('p', {}, h('strong', {}, `In use: ${i.label}`), by(i.updatedAt, i.updatedBy), ` · ${i.chars.toLocaleString()} characters.`),
    h('button', { class: d.canEdit ? 'primary' : 'small', type: 'button', onclick: () => instructionsModal({ editable: d.canEdit }).catch((e) => notice(err, e.message)) }, d.canEdit ? 'Edit Instructions' : 'View Instructions'), err);
}
// The instructions, to read (the AI Estimating page) or to change (the owner, here). The app cannot see the estimating file kept in Claude
// chats, so when that file changes the owner loads the new one (from the file, or pasted) and names the version.
export async function instructionsModal({ editable = false } = {}) {
  const d = await api('GET', '/estimating/instructions'), sup = editable && C.state.user?.role === 'Super Admin', msg = h('div');
  const ta = h('textarea', { rows: 20, style: 'font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px', disabled: sup ? null : true }); ta.value = d.text;
  const label = h('input', { placeholder: 'For example: Estimating 2.42', value: d.custom && d.label !== 'Edited in the app' ? d.label : '', disabled: sup ? null : true });
  const pick = (append) => { const f = h('input', { type: 'file', accept: '.xlsx,.docx,.md,.markdown,.txt,.csv', style: 'display:none', onchange: guard(msg, async () => { const file = f.files[0]; if (!file) return; notice(msg, `Reading ${file.name}…`, 'ok');
    const r = await C.uploadFile('/estimating/instructions/file', file); ta.value = append ? `${ta.value.trim()}\n\n---\n\n${r.text}` : r.text; if (!label.value) label.value = file.name.replace(/\.[^.]+$/, '');
    notice(msg, `${file.name} was read (${r.text.length.toLocaleString()} characters) and ${append ? 'added to the end' : 'put in place of the text'}. Look it over, then press Save Instructions. Nothing changes until you save.`, 'ok'); }) }); document.body.append(f); f.click(); setTimeout(() => f.remove(), 60000); };
  const done = () => { bg.remove(); C.render(); };
  const bg = modal('Estimating Instructions', h('div', {},
    h('p', { class: 'muted' }, h('strong', {}, `In use: ${d.label}`), d.updatedAt ? ` · updated ${when(d.updatedAt)}${d.updatedBy ? ' by ' + d.updatedBy : ''}` : '', '. ',
      'Prices come from the estimating sheet chosen in Admin, AI Estimating, and win where they differ from the text below. ', sup ? 'For rules that are not in the sheet, load a file here (Excel, Word, text or Markdown) or paste it, name the version, and save.' : 'The owner changes this text in Admin, AI Estimating.'),
    sup ? h('div', { class: 'row', style: 'gap:.5rem;flex-wrap:wrap;margin:.4rem 0;align-items:flex-end' }, h('div', { style: 'flex:1;min-width:14rem' }, h('label', {}, 'Version name'), label),
      h('button', { type: 'button', class: 'small', title: 'Replaces everything in the box with the text of a file (Excel, Word, text or Markdown).', onclick: () => pick(false) }, 'Replace With A File'),
      h('button', { type: 'button', class: 'small', title: 'Keeps what is in the box and adds the text of a file after it, for example a new pricing guide.', onclick: () => pick(true) }, 'Add A File To The End')) : '',
    ta, msg, h('div', { class: 'row', style: 'margin-top:.8rem;justify-content:flex-end;gap:.5rem' }, h('button', { type: 'button', onclick: () => bg.remove() }, 'Close'),
      sup && d.custom ? h('button', { type: 'button', onclick: guard(msg, async () => { if (!confirm('Go back to the original instructions? Your edited text is discarded.')) return; await api('PUT', '/estimating/instructions', { reset: true }); done(); }) }, 'Back To The Original') : '',
      sup ? h('button', { type: 'button', class: 'primary', onclick: guard(msg, async () => { await api('PUT', '/estimating/instructions', { text: ta.value, label: label.value }); done(); }) }, 'Save Instructions') : '')), sup ? { mode: 'edit' } : { mode: 'info' });
}

// ---------------------------------------------------------------- the two templates
const TPL = {
  proposal: { title: 'Proposal Template', path: '/estimating/proposal-template', what: 'proposal template', used: 'Used for the proposals made in Estimate With AI (Create Final Proposal), as the Word file and the PDF.' },
  co: { title: 'Change Order Template', path: '/estimating/co-template', what: 'change order template', used: 'Used for the proposals and change orders written on a project (Change Orders tab, and + Proposal on Trade Overview), as the Word file and the PDF.' },
};
function templateCard(d, kind) {
  const k = TPL[kind], t = kind === 'co' ? d.coTemplate : d.proposalTemplate, err = h('div'), sup = d.canEdit;
  const up = h('input', { type: 'file', accept: '.docx', style: 'display:none', onchange: guard(err, async () => { const f = up.files[0]; up.value = ''; if (!f) return;
    if (!confirm(`Use ${f.name} as the ${k.what} from now on?\n\nIt has to keep the "GC Name: Project Name – Project Location" line, the "Scope:" line and the table row with the trade, bullet lines and "$". Documents already saved are not changed.`)) return;
    notice(err, `Checking ${f.name}…`, 'ok'); await C.uploadFile(k.path, f); C.render(); }) });
  const status = t.custom ? [h('strong', {}, `In use: ${t.name}`), by(t.updatedAt, t.updatedBy), '.']
    : t.sameAsProposal ? [h('strong', {}, 'No change order template is loaded, '), `so change orders are made on the proposal template (${t.name}).`]
      : [h('strong', {}, `In use: ${t.name}`), ' · the original template.'];
  return h('div', { class: 'card' }, h('h2', {}, k.title), h('p', { class: 'muted', style: 'margin-top:0' }, k.used, ' The template is a Word file (.docx) with the company block and logo, the "GC Name: Project Name – Project Location" line, the "Scope:" line, and a table whose second row is one trade with its bullet lines and "$". The PDF takes the logo, company lines, footer and bullet marks from it.'),
    h('p', {}, status), h('div', { class: 'row', style: 'gap:.5rem;flex-wrap:wrap' }, h('a', { class: 'chat-file', href: '/api' + k.path + '/file', target: '_blank', rel: 'noopener' }, h('strong', {}, 'Download'), ' ', t.name),
      sup ? [up, h('button', { class: 'small', type: 'button', onclick: () => up.click() }, 'Load A New Template')] : '',
      sup && t.custom ? h('button', { class: 'small', type: 'button', onclick: guard(err, async () => { if (!confirm(kind === 'co' ? 'Stop using this change order template? Change orders go back to the proposal template.' : 'Go back to the original proposal template?')) return; await api('DELETE', k.path); C.render(); }) }, kind === 'co' ? 'Use The Proposal Template' : 'Back To The Original') : ''),
    sup ? '' : h('p', { class: 'muted' }, 'Only the owner loads templates.'), err);
}
