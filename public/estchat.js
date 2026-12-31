// Estimate With AI: the conversation between an estimator and the AI (the model chosen in Admin, AI Estimating) on one lead. It reads the lead's
// plans and any file attached here (PlanSwift takeoff, photos, documents, a proposal to check, revised plans), follows byOther's own
// estimating instructions, and shows each proposal as a PREVIEW first: the pricing method of each trade, flagged items, items the
// estimating sheet does not cover, and a Create Final Proposal button that saves the Word and PDF as a new version on the lead.
// Text is inserted with textContent only.
import { h, notice, guard, modal } from '/ui.js';
import { learningModal } from '/aiVsSubmitted.js';
import * as past from '/pastjobs.js';
import * as calc from '/calc.js';
import { instructionsModal } from '/estadmin.js';
let C;
export const init = (c) => { C = c; calc.init(c); };
const api = (...a) => C.api(...a);

// ---------------------------------------------------------------- Markdown, drawn safely (no HTML is ever inserted)
// A link in an AI answer that leaves this site and SharePoint shows where it goes, in plain text after it: the words of a link can say anything.
const outside = (href) => { try { const u = new URL(href); return u.host === location.host || /(^|\.)sharepoint\.com$/i.test(u.hostname) ? '' : u.hostname; } catch { return ''; } };
function inline(s) {
  const out = []; let rest = String(s);
  const re = /(\*\*([^*]+)\*\*|__([^_]+)__|`([^`]+)`|\[([^\]]+)\]\((https:\/\/[^\s)]+)\)|\*([^*\s][^*]*)\*|(?<![A-Za-z0-9])_([^_\s][^_]*)_(?![A-Za-z0-9]))/;
  for (let m; (m = re.exec(rest));) {
    if (m.index) out.push(rest.slice(0, m.index));
    if (m[2] || m[3]) out.push(h('strong', {}, m[2] || m[3])); else if (m[4]) out.push(h('code', {}, m[4])); else if (m[5]) { out.push(h('a', { href: m[6], target: '_blank', rel: 'noopener' }, m[5])); const site = outside(m[6]); if (site) out.push(h('span', { class: 'muted' }, ` (${site})`)); } else out.push(h('em', {}, m[7] || m[8]));
    rest = rest.slice(m.index + m[0].length);
  }
  if (rest) out.push(rest); return out;
}
export function markdown(src) {
  const lines = String(src || '').replace(/\r/g, '').split('\n'), out = []; let i = 0;
  const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    if (/^```/.test(l)) { const buf = []; i++; while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]); i++; out.push(h('pre', {}, buf.join('\n'))); continue; }
    const hd = l.match(/^(#{1,4})\s+(.*)$/); if (hd) { out.push(h('h' + Math.min(4, hd[1].length + 1), {}, inline(hd[2]))); i++; continue; }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(l)) { out.push(h('hr')); i++; continue; }
    if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      const head = cells(l); i += 2; const rows = []; while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      const numeric = (c0) => { const c = c0.replace(/[*_`]/g, ''); return /^[$(-]?[\d,.]+%?\)?$/.test(c) || /^\$/.test(c); };
      out.push(h('div', { class: 'scroll' }, h('table', { class: 'nostack' }, h('thead', {}, h('tr', {}, head.map((c) => h('th', {}, inline(c))))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', { class: numeric(c) ? 'n' : '' }, inline(c)))))))));
      continue;
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(l)) {
      const ordered = /^\s*\d+[.)]\s+/.test(l), items = [];
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) { let t = lines[i].replace(/^\s*([-*•]|\d+[.)])\s+/, ''); i++; while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) t += ' ' + lines[i++].trim(); items.push(t); }
      out.push(h(ordered ? 'ol' : 'ul', {}, items.map((t) => h('li', {}, inline(t)))));
      continue;
    }
    const para = [l]; i++; while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|\s*([-*•]|\d+[.)])\s+|\s*\|.*\|\s*$)/.test(lines[i])) para.push(lines[i++]);
    const p = h('p', {}); para.forEach((t, k) => { if (k) p.append(h('br')); p.append(...inline(t)); }); out.push(p);
  }
  return out;
}

// ---------------------------------------------------------------- the conversation
const mb = (n) => (n ? ` (${(n / 1048576).toFixed(n > 10485760 ? 0 : 1)} MB)` : '');
const when = (d) => new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const STARTERS = ['Read the plans and draft the proposal with a section for each trade in our scope, priced from the estimating sheet.', 'What is in our scope for demolition?', 'List everything that should be flagged before we send a proposal.'];
const LABEL = { takeoff: 'PlanSwift Takeoff', reference: 'Photo Or Document', proposal: 'Proposal To Check' };
// Only plan files with BID SET in their name are the plans (the server says the same and refuses any other)
const isBidSet = (n) => /bid[\s_-]*set/i.test(String(n || ''));
const NOT_BID_SET = (n) => `${n}: only plans with BID SET in the file name are used. Rename the file (for example "Plans BID SET.pdf") and upload it again.`;
const KINDS = { takeoff: ['PlanSwift Takeoff (Excel, CSV or PDF)', '.xlsx,.csv,.pdf,.txt'], reference: ['Photos Or Documents', '.png,.jpg,.jpeg,.pdf,.docx,.xlsx,.csv,.txt'], proposal: ['A Proposal To Check', '.docx,.pdf'], revised: ['Revised Plans (Compare With The Current Set)', '.pdf,.zip'] };
// prices on a proposal: whole dollars, rounded up; rates in the pricing method can have cents
const usd0 = (n) => (n === null || n === undefined ? '$_____' : '$' + Math.ceil(Math.round(Number(n) * 100) / 100).toLocaleString('en-US'));
const rate = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 });
const qty = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });

// A preview the AI made: what each trade costs and how it was worked out, what is flagged, what the estimating sheet does not cover,
// and the buttons: open the PDF marked PREVIEW, the Needs Update report, and Create Final Proposal.
function previewCard(d, canWrite, onFinal, err) {
  if (!d) return '';
  if (d.broken) return h('div', { class: 'err' }, `Preview ${d.seq} could not be read. Ask for the preview again.`);
  const method = (m) => (m && (m.basis || m.lines.length) ? h('details', {}, h('summary', { style: 'cursor:pointer' }, m.lines.length ? `How it was priced (${m.lines.length} line${m.lines.length === 1 ? '' : 's'})` : 'How it was priced'),
    m.basis ? h('p', { class: 'muted', style: 'margin:.3rem 0' }, m.basis) : '',
    m.lines.length ? h('div', { class: 'scroll' }, h('table', { class: 'nostack' }, h('thead', {}, h('tr', {}, ['Line', 'Qty', 'Unit', 'Rate', 'Amount', 'From'].map((x) => h('th', {}, x)))),
      h('tbody', {}, m.lines.map((l) => h('tr', {}, h('td', { style: 'white-space:normal' }, l.description), h('td', { class: 'n' }, l.quantity === null ? '' : qty(l.quantity)), h('td', {}, l.unit || ''),
        h('td', { class: 'n' }, l.rate === null ? '' : rate(l.rate)), h('td', { class: 'n' }, l.amount === null ? '' : rate(l.amount)), h('td', { style: 'white-space:normal' }, l.source || '')))))) : '') : h('span', { class: 'muted' }, 'No pricing method given.'));
  const list = (items, f) => h('ul', { style: 'margin:.3rem 0 0 1.1rem' }, items.map((x) => h('li', {}, ...f(x))));
  const final = d.final;
  return h('div', { class: 'chat-preview' },
    h('div', { class: 'row spread', style: 'flex-wrap:wrap;gap:.4rem' }, h('strong', {}, `Preview ${d.seq}`, d.revision ? ' · Revision' : '', d.createdFor ? ` · for ${d.createdFor}` : ''),
      h('span', { class: 'pill ' + (final ? 'Approved' : 'Pending') }, final ? `Final made: version ${final.version}` : 'Not final yet')),
    d.basedOn ? h('p', { class: 'muted', style: 'margin:.3rem 0 0' }, `Checked against and filled in from ${d.basedOn}.`) : '',
    d.revision && d.revision.changes.length ? h('details', { style: 'margin-top:.4rem' }, h('summary', { style: 'cursor:pointer' }, `Changes in this revision (${d.revision.changes.length})`), list(d.revision.changes, (c) => [c])) : '',
    h('div', { class: 'scroll', style: 'margin-top:.5rem' }, h('table', { class: 'nostack' }, h('thead', {}, h('tr', {}, h('th', {}, 'Trade'), h('th', {}, 'How It Was Priced'), h('th', { class: 'n' }, 'Price'))),
      h('tbody', {}, d.trades.map((t) => h('tr', {}, h('td', { style: 'white-space:normal;font-weight:600' }, t.name), h('td', { style: 'white-space:normal;min-width:16rem' }, method(t.method)), h('td', { class: 'n', style: 'font-weight:700' }, usd0(t.total)))),
        h('tr', {}, h('td', { colspan: '2', class: 'muted' }, 'All trades (not printed on the proposal)'), h('td', { class: 'n', style: 'font-weight:700' }, d.total === null ? '—' : usd0(d.total)))))),
    // the platform's own math check (no AI): quantity × rate on every line, the lines against each price, and rates said to be from the sheet
    d.checks && d.checks.problems.length ? h('div', { class: 'notice warn', style: 'margin-top:.5rem' }, h('strong', {}, `Math Check: ${d.checks.problems.length} thing${d.checks.problems.length === 1 ? '' : 's'} to look at`),
      list(d.checks.problems, (p) => [h('strong', {}, p.trade + ': '), p.message]))
      : d.checks && d.checks.lines ? h('p', { class: 'muted', style: 'margin:.4rem 0 0' }, 'Math Check: every line and every price adds up.') : '',
    past.checkBlock(d.pastJobs),
    d.flagged.length ? h('details', { style: 'margin-top:.4rem' }, h('summary', { style: 'cursor:pointer' }, `Flagged for review before sending (${d.flagged.length})`), list(d.flagged, (f) => [h('strong', {}, f.item), f.note ? ` – ${f.note}` : ''])) : '',
    d.needsUpdate.length ? h('details', { open: true, style: 'margin-top:.4rem' }, h('summary', { style: 'cursor:pointer;font-weight:600' }, `Needs Update: ${d.needsUpdate.length} item${d.needsUpdate.length === 1 ? '' : 's'} not in the estimating sheet`),
      list(d.needsUpdate, (u) => [u.trade ? h('strong', {}, u.trade + ': ') : '', u.item, u.note ? h('span', { class: 'muted' }, ` – ${u.note}`) : ''])) : h('p', { class: 'muted', style: 'margin:.4rem 0 0' }, 'Needs Update: none. Everything was found in the estimating sheet.'),
    h('div', { class: 'row', style: 'gap:.5rem;flex-wrap:wrap;margin-top:.6rem' },
      h('a', { class: 'chat-file', href: `/api/estimate-drafts/${d.id}/preview.pdf`, target: '_blank', rel: 'noopener' }, h('strong', {}, 'Open Preview'), ' (PDF)'),
      d.needsUpdate.length ? h('a', { class: 'chat-file', href: `/api/estimate-drafts/${d.id}/needs-update.pdf`, target: '_blank', rel: 'noopener' }, h('strong', {}, 'Needs Update Report'), ' (PDF)') : '',
      final ? (final.files || []).map((f) => h('a', { class: 'chat-file', href: `/api/opportunity-files/${f.id}`, target: '_blank', rel: 'noopener' }, h('strong', {}, f.kind || 'File'), ' ', f.name))
        : canWrite ? h('button', { class: 'primary', type: 'button', onclick: guard(err, async (e) => {
          if (!confirm(`Make the final Word and PDF from Preview ${d.seq}?\n\nThey are saved on the lead as the next version${d.revision ? ' (a revision; the original stays)' : ''} and copied to the Proposal folder in SharePoint.`)) return;
          e.target.disabled = true; e.target.textContent = 'Making The Files…';
          try { const r = await C.api('POST', `/estimate-drafts/${d.id}/final`); notice(err, `Version ${r.version}${r.revision ? ` (Revision ${r.revision})` : ''} is saved: ${r.files.map((f) => f.name).join(' and ')}.`, 'ok'); await onFinal(); }
          finally { e.target.disabled = false; e.target.textContent = 'Create Final Proposal'; } }) }, 'Create Final Proposal') : ''));
}

export async function estimateChatView(oppId, canWrite) {
  let data = await api('GET', `/opportunities/${oppId}/estimate-chat${C.state.estChatId ? '?chat=' + C.state.estChatId : ''}`), timer = 0, alive = true, latest = {};
  const here = location.hash, err = h('div'), list = h('div', { class: 'chat-list' }), side = h('div'), box = h('textarea', { rows: 2, placeholder: 'Ask about the plans, price a trade, or ask for the proposal…', disabled: canWrite ? null : true });
  const send = h('button', { class: 'primary', type: 'button' }, 'Send'), NO_TRADE = 'Tick at least one trade first.', needTrade = h('p', { class: 'muted', role: 'status', style: 'font-size:13px;margin:.3rem 0 0;font-weight:600;color:var(--ink)', hidden: true }, NO_TRADE);
  let chosen = new Set(data.chosenTrades || []);   // the trades ticked under Trades To Estimate
  const nearBottom = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 160;
  const toBottom = () => window.scrollTo({ top: document.documentElement.scrollHeight });
  const fileChip = (f) => h('a', { class: 'chat-file', href: `/api/opportunity-files/${f.id}`, target: '_blank', rel: 'noopener' }, h('strong', {}, f.kind || (/\.pdf$/i.test(f.name) ? 'PDF' : 'Word')), ' ', f.name);
  const bubble = (m) => {
    if (m.role === 'user') { const att = (m.files || []).filter((f) => f.attachment);
      return h('div', { class: 'chat-msg me' }, h('div', { class: 'chat-who' }, `${m.who || 'You'} · ${when(m.at)}`), h('div', { class: 'chat-bubble' }, m.text.split('\n').flatMap((t, k) => (k ? [h('br'), t] : [t])),
        att.length ? h('div', { class: 'chat-files' }, att.map((f) => h('a', { class: 'chat-file', href: `/api/estimate-attachments/${f.attachment}`, target: '_blank', rel: 'noopener' }, h('strong', {}, LABEL[f.purpose] || 'File'), ' ', f.name))) : '')); }
    const previews = (m.files || []).filter((f) => f.preview), zooms = [...new Set((m.files || []).filter((f) => f.zoom).map((f) => f.name))], other = (m.files || []).filter((f) => !f.preview && !f.zoom);
    const body = h('div', { class: 'chat-bubble' }, m.text ? markdown(m.text) : '', m.status === 'working' ? h('div', { class: 'chat-dots' }, h('i'), h('i'), h('i')) : '',
      m.status === 'error' ? h('div', { class: 'err' }, m.error || 'This answer failed. Send your message again.') : '', other.length ? h('div', { class: 'chat-files' }, other.map(fileChip)) : '',
      // sheets the AI drew sharp close-ups of for this answer (sheet zoom)
      zooms.length ? h('div', { class: 'muted', style: 'font-size:12px;margin-top:.4rem' }, h('strong', { style: 'color:var(--ink)' }, 'Zoomed In: '), zooms.join(' · ')) : '',
      previews.map((f) => previewCard((data.drafts || []).find((d) => d.id === f.preview), canWrite, afterFinal, err)));
    return h('div', { class: 'chat-msg ai' }, h('div', { class: 'chat-who' }, `AI Estimator · ${when(m.at)}${m.cost != null ? ' · cost $' + m.cost.toFixed(2) : ''}`), body);
  };
  const drawSide = () => {
    const plans = data.plans.length ? h('div', {}, data.plans.map((p) => h('div', { class: 'chat-plan' }, p.name, h('span', { class: 'muted' }, `${mb(p.size)}${p.zip ? ' · the PDFs inside are read' : ''}${p.missing ? ' · not found in SharePoint' : ''}`))))
      : h('p', { class: 'muted', style: 'margin:.2rem 0' }, 'No plans with BID SET in the name on this lead yet. Upload them (the file name must have BID SET in it), or save them in the job folder\'s 01. DL with BID SET in the name. You can also ask a question without plans.');
    // plan files on the lead or in 01. DL that are not read, because BID SET is not in their name
    // in 01. DL: rename it there; kept only in the app (or no longer found): upload it again with BID SET in the name
    const sk = data.skippedPlans || [], inFolder = sk.filter((p) => p.where === 'SharePoint'), elsewhere = sk.filter((p) => p.where !== 'SharePoint');
    const skipped = sk.length ? h('div', { class: 'muted', style: 'font-size:13px;margin:.4rem 0 0' }, h('strong', {}, 'Not Read'), ' (no BID SET in the name):',
      inFolder.length ? h('div', {}, inFolder.map((p) => p.name).join(', '), '. To have the AI read one, add BID SET to its name in the 01. DL folder.') : '',
      elsewhere.length ? h('div', {}, elsewhere.map((p) => p.name).join(', '), '. Not in the job folder: upload it again with BID SET in its name.') : '') : '';
    const up = h('input', { type: 'file', accept: '.pdf,.zip', style: 'display:none', onchange: guard(err, async () => { const f = up.files[0]; up.value = ''; if (!f) return; if (!isBidSet(f.name)) throw new Error(NOT_BID_SET(f.name)); notice(err, `Uploading ${f.name}…`, 'ok'); await C.uploadFile(`/opportunities/${oppId}/plans`, f); notice(err, `${f.name} is saved on the lead and will be read with your next message.`, 'ok'); data = await load(); drawSide(); }) });
    // the proposal template the files are made from: shown and downloadable here; the owner changes it in Admin, AI Estimating
    const tp = data.template, template = tp ? h('div', { style: 'margin-top:.7rem' }, h('label', {}, 'Proposal template'), h('div', { class: 'chat-plan' }, tp.name, h('span', { class: 'muted' }, tp.custom ? ` · loaded ${when(tp.updatedAt)}` : ' · the original template'), '  ',
      h('a', { href: '/api/estimating/proposal-template/file', target: '_blank', rel: 'noopener' }, 'Download'))) : '';
    side.replaceChildren(h('div', { class: 'card chat-side' },
      h('div', { class: 'row spread' }, h('label', { style: 'margin:0' }, 'Plans the AI reads'), canWrite ? h('span', {}, up, h('button', { class: 'small', type: 'button', onclick: () => up.click() }, data.plans.length ? 'Add Plans' : 'Upload Plans'), data.plans.length ? [' ', h('button', { class: 'small', type: 'button', title: 'Drop in a new set of plans: the AI compares it with the current set and lists the changes. The original proposal is kept; a revised one is saved as a revision.', onclick: () => pickFile('revised') }, 'Add Revised Plans')] : '') : ''), plans, skipped,
      latest.latestPdf || latest.latestWord || (latest.gcs || []).length ? h('div', { style: 'margin-top:.7rem' }, h('label', {}, 'Latest proposal'),
        [['PDF', latest.latestPdf], ['Word', latest.latestWord]].filter((x) => x[1]).map(([l, f]) => h('div', { class: 'chat-plan' }, h('strong', {}, l), ' ', h('a', { href: f.href, target: '_blank', rel: 'noopener' }, f.name), h('span', { class: 'muted' }, f.at ? ` · ${when(f.at)}` : ''))),
        (latest.gcs || []).map((g) => h('div', { class: 'chat-plan' }, h('strong', {}, g.gc + ': '), g.latestPdf ? h('a', { href: g.latestPdf.href, target: '_blank', rel: 'noopener' }, g.latestPdf.name) : h('span', { class: 'muted' }, 'no proposal yet. Ask: "make the proposal for ' + g.gc + '".')))) : '', template));
  };
  // the line under the title: the model, what this conversation has cost so far (owner only) and the instructions it follows; redrawn with every answer
  const modelLine = h('p', { class: 'muted', style: 'font-size:13px;margin:.4rem 0 0' });
  const drawModel = () => { modelLine.textContent = `AI: ${data.modelLabel || data.model}, ${({ xhigh: 'extra high' })[data.effort] || data.effort || 'high'} effort${data.chatCost != null ? ` · this conversation cost $${Number(data.chatCost).toFixed(2)}` : ''} · Following: ${data.instructions.label}${data.instructions.updatedAt ? ' · updated ' + when(data.instructions.updatedAt) + (data.instructions.updatedBy ? ' by ' + data.instructions.updatedBy : '') : ''}.`; };
  const draw = (stick) => {
    drawModel();
    list.replaceChildren(...(data.messages.length ? data.messages.map(bubble) : [h('div', { class: 'chat-empty' }, h('h2', {}, 'Estimate this job with the AI'),
      h('p', { class: 'muted' }, 'It reads the plans on this lead and follows the byOther estimating sheet. Ask it anything, attach a PlanSwift takeoff or photos, or a proposal for it to check. Each proposal shows as a preview with the pricing method of every trade; press Create Final Proposal to save the Word and PDF on the lead as a new version. This conversation stays with the lead.'),
      canWrite ? h('div', { class: 'chat-starters' }, STARTERS.map((s) => h('button', { type: 'button', class: 'small', onclick: () => { box.value = s; box.focus(); } }, s))) : '')]));
    drawSend();
    if (stick) toBottom();
  };
  function drawSend() {
    send.disabled = !canWrite || data.working || !data.aiConnected || !chosen.size ? true : null; send.textContent = data.working ? 'Answering…' : 'Send';
    needTrade.hidden = !canWrite || chosen.size > 0;   // Send stays off until a trade is ticked (the server refuses it too)
  }
  // the trades as the lead has them now (they can be changed on the lead page or by someone else)
  const freshTrades = () => { const now = new Set(data.chosenTrades || []); if (now.size !== chosen.size || [...now].some((x) => !chosen.has(x))) { chosen = now; drawTrades(); } };
  const load = () => api('GET', `/opportunities/${oppId}/estimate-chat${data?.chatId ? '?chat=' + data.chatId : ''}`);
  const poll = () => { clearTimeout(timer); if (!alive || location.hash !== here) { alive = false; return; } timer = setTimeout(async () => { try { const stick = nearBottom(); const was = data.working; data = await load(); freshTrades(); draw(stick); if (was && !data.working) { drawSide(); loadLatest(); } } catch { /* try again */ } if (data.working) poll(); }, 1300); };
  // the latest proposal (PDF and Word) wherever it was saved, and the library folder; read on opening and again after each answer
  const loadLatest = async () => { try { latest = await api('GET', `/opportunities/${oppId}/proposal-files`); if (alive) drawSide(); } catch { /* the side card shows without it */ } };
  let startNew = false, pending = data.attachments || [];
  const chips = h('div', { class: 'chat-files', style: 'margin:.4rem 0 0' });
  const drawChips = () => chips.replaceChildren(...pending.map((a) => h('span', { class: 'chat-file' }, h('strong', {}, LABEL[a.purpose] || 'File'), ' ', a.name, ' ',
    h('button', { type: 'button', class: 'linklike', title: 'Take this file off the message', onclick: guard(err, async () => { await api('DELETE', `/estimate-attachments/${a.id}`); pending = pending.filter((x) => x.id !== a.id); drawChips(); }) }, '✕'))));
  // Attach: a PlanSwift takeoff, photos or documents, a proposal to check (sent with the next message), or revised plans (saved on the lead)
  const PROMPT = { takeoff: 'Here is the PlanSwift takeoff. Use these quantities for pricing.', proposal: 'Check this proposal against the plans and our estimating sheet, and tell me the discrepancies.', revised: 'I added revised plans. Compare them with the earlier set and list what changed.' };
  function pickFile(k) {
    const f = h('input', { type: 'file', multiple: k === 'reference' ? true : null, accept: KINDS[k][1], style: 'display:none', onchange: guard(err, async () => {
      const files = [...f.files]; f.remove(); if (!files.length) return;
      if (k === 'revised') { const no = files.find((x) => !isBidSet(x.name)); if (no) throw new Error(NOT_BID_SET(no.name)); }
      for (const file of files) { notice(err, `Uploading ${file.name}…`, 'ok');
        if (k === 'revised') await C.uploadFile(`/opportunities/${oppId}/plans?revision=1`, file);
        else { pending.push(await C.uploadFile(`/opportunities/${oppId}/estimate-chat/attachments?purpose=${k}`, file)); drawChips(); } }
      if (PROMPT[k] && !box.value.trim()) box.value = PROMPT[k];
      if (k === 'revised') { data = await load(); drawSide(); }
      notice(err, k === 'revised' ? 'The revised plans are saved on the lead and in the 01. DL folder. Send your message and the AI compares them with the earlier set.' : `Attached. ${files.length === 1 ? 'It goes' : 'They go'} with your next message.`, 'ok'); box.focus(); }) });
    document.body.append(f); f.click(); setTimeout(() => f.remove(), 120000);
  }
  const attach = h('select', { class: 'chat-attach', disabled: canWrite ? null : true, title: 'Attach a file to your next message', onchange: (e) => { const k = e.target.value; e.target.value = ''; if (k) pickFile(k); } },
    h('option', { value: '' }, 'Attach…'), Object.entries(KINDS).map(([k, [l]]) => h('option', { value: k }, l)));
  const submit = guard(err, async () => {
    const t = box.value.trim(); if ((!t && !pending.length) || data.working || !chosen.size) return; notice(err, '');
    const files = pending.map((a) => a.id);
    const ids = await api('POST', `/opportunities/${oppId}/estimate-chat`, startNew ? { text: t, newChat: true, attachments: files } : { text: t, chatId: data.chatId, attachments: files });
    startNew = false; box.value = ''; pending = []; drawChips(); C.state.estChatId = ids.chatId; data = await api('GET', `/opportunities/${oppId}/estimate-chat?chat=${ids.chatId}`); draw(true); poll();
  });
  // Trades to estimate: bubbles to tap on or off. Saved on the lead at once (the lead's "Trades being considered"); the AI estimates only these.
  const tradesBox = h('div');
  function tradesCard() { drawTrades(); return tradesBox; }
  function drawTrades() {
    const save = guard(err, async (next) => { const r = await api('PUT', `/opportunities/${oppId}/estimate-chat/trades`, { tradeIds: [...next] }); chosen = new Set(r.chosen); drawTrades(); drawSend(); });
    tradesBox.replaceChildren(h('div', { class: 'card', style: 'margin:.6rem 0' }, h('div', { class: 'row spread', style: 'flex-wrap:wrap;gap:.3rem' }, h('label', { style: 'margin:0' }, 'Trades To Estimate'),
      h('span', { class: 'muted', style: 'font-size:13px' }, chosen.size ? `The AI estimates only these ${chosen.size}.` : NO_TRADE)),
      h('div', { class: 'trade-bubbles' }, (data.tradeList || []).map((t) => h('button', { type: 'button', class: 'trade-bubble' + (chosen.has(t.id) ? ' on' : ''), disabled: canWrite ? null : true, 'aria-pressed': chosen.has(t.id) ? 'true' : 'false',
        onclick: () => { const next = new Set(chosen); if (next.has(t.id)) next.delete(t.id); else next.add(t.id); save(next); } }, chosen.has(t.id) ? '✓ ' + t.name : '+ ' + t.name)),
        canWrite && chosen.size ? h('button', { type: 'button', class: 'linklike', style: 'font-size:13px', onclick: () => save(new Set()) }, 'Clear') : '')));
  }
  // after Create Final Proposal: the card shows the files, and the side card the latest proposal
  async function afterFinal() { data = await load(); draw(false); drawSide(); loadLatest(); }
  send.onclick = submit; box.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } };
  // a new conversation starts with the next message; the one on screen stays saved on the lead
  const newChat = () => { if (data.messages.length && !confirm('Start a new conversation? This one stays saved on the lead and you can come back to it.')) return; startNew = true; data = { ...data, messages: [], working: false, chatCost: data.chatCost != null ? 0 : undefined }; draw(false); box.focus(); };
  const pick = data.chats.length > 1 ? h('select', { onchange: (e) => { C.state.estChatId = e.target.value; C.render(); } }, data.chats.map((c, k) => h('option', { value: c.id }, `${k === 0 ? 'Latest conversation' : 'Conversation'} · started ${when(c.startedAt)} · ${c.messages} messages`))) : ''; if (pick) pick.value = data.chatId;
  const instr = h('button', { class: 'small', type: 'button', onclick: () => instructionsModal({ editable: false }).catch((e) => notice(err, e.message)) }, 'Estimating Instructions');
  const needs = h('button', { class: 'small', type: 'button', title: 'Items the AI could not find in the estimating sheet, from every job', onclick: () => needsUpdateModal().catch((e) => notice(err, e.message)) }, 'Needs Update List');
  // the Price Calculator (no AI): its prices go in the chat box for the estimator to send
  const toBox = (t) => { box.value = box.value.trim() ? `${box.value.trim()}\n\n${t}` : t; box.focus(); box.dispatchEvent(new Event('input')); };
  const calcBtn = h('button', { class: 'small', type: 'button', title: 'Prices a takeoff by the estimating sheet with no AI', onclick: () => calc.calcModal(oppId, { canWrite, onSend: toBox }).catch((e) => notice(err, e.message)) }, 'Price Calculator');
  const pastBtn = h('button', { class: 'small', type: 'button', title: 'A rough price for this job from byOther\'s past submitted proposals, per square foot', onclick: () => past.pastJobsModal(api, oppId).catch((e) => notice(err, e.message)) }, 'Past Jobs');
  const learned = h('button', { class: 'small', type: 'button', title: 'What the estimators changed in past AI proposals before submitting them', onclick: () => learningModal(api).catch((e) => notice(err, e.message)) }, 'What The AI Learned');
  drawSide(); draw(false); drawChips(); loadLatest(); if (data.working) poll(); setTimeout(() => { if (data.messages.length) toBottom(); }, 50);
  return C.shell('estimating', [h('div', { class: 'chat-page' },
    h('div', { class: 'row spread', style: 'flex-wrap:wrap;gap:.5rem' }, h('div', {}, h('a', { href: '#/estimating/' + oppId }, '← Back to the lead'), h('h1', { style: 'margin:.2rem 0 0' }, 'Estimate With AI'), h('p', { class: 'sub', style: 'margin:0' }, [data.opportunity.proposalId, data.opportunity.name, data.opportunity.gc].filter(Boolean).join(' · '))),
      h('div', { class: 'row', style: 'gap:.4rem;flex-wrap:wrap' }, pick, canWrite ? h('button', { class: 'small', type: 'button', onclick: newChat }, 'New Conversation') : '', calcBtn, pastBtn, instr, needs, learned)),
    data.aiConnected ? '' : h('p', { class: 'err' }, 'AI is not connected yet. The owner adds the Anthropic API key on the server; then this works.'),
    sheetLine(data.sheet),
    modelLine,
    ['Super Admin', 'Sub Admin'].includes(C.state.user?.role) ? h('p', { class: 'muted', style: 'font-size:13px;margin:.1rem 0 0' }, 'The sheet version, model, instructions and templates are chosen in ', h('a', { href: '#/admin/estimating' }, 'Admin, AI Estimating'), '.') : '',
    tradesCard(), side, list, err,
    chips, h('div', { class: 'chat-compose' }, attach, box, send), needTrade, h('p', { class: 'muted', style: 'font-size:12px;margin:.3rem 0 0' }, 'Enter sends, Shift+Enter starts a new line. Attach a PlanSwift takeoff, photos, a proposal to check, or revised plans. Every proposal shows as a preview first; the Word and PDF are made when you press Create Final Proposal. The first answer on a full plan set can take a few minutes.'))]);
}

// The estimating sheet the AI prices from (the version chosen in Admin, or every file in the Estimating Sheet folder), by name and date.
function sheetLine(sh) {
  if (!sh || !sh.connected) return '';
  const open = sh.folderUrl ? h('a', { href: sh.folderUrl, target: '_blank', rel: 'noopener' }, 'Open The Estimating Sheet Folder') : '';
  return h('div', { class: 'muted', style: 'font-size:13px;margin:.2rem 0 0' },
    sh.files.length ? [h('strong', { style: 'color:var(--ink)' }, sh.chosen ? 'Pricing from: ' : 'Pricing from (no version chosen in Admin, every file is read): '), sh.files.map((f, k) => [k ? ' · ' : '', h('a', { href: f.webUrl, target: '_blank', rel: 'noopener' }, f.name), ` (changed ${when(f.modified)})`]), '  ', open]
      : [h('strong', { class: 'err', style: 'display:inline' }, 'No estimating sheet in SharePoint yet. '), 'Put the current pricing file (Excel) in the Estimating Sheet folder, then choose it in Admin, AI Estimating. ', open],
    sh.problems.length ? h('div', { class: 'err' }, sh.problems.join(' ')) : '');
}

// Every item the AI could not find in the estimating sheet, from every job, until the owner marks it updated in the sheet.
async function needsUpdateModal() {
  const sup = C.state.user?.role === 'Super Admin', msg = h('div'), body = h('div');
  const draw = async () => { const rows = await api('GET', '/estimating/needs-update');
    body.replaceChildren(rows.length ? h('div', { class: 'scroll' }, h('table', { class: 'nostack' }, h('thead', {}, h('tr', {}, ['Trade', 'Item', 'How It Was Priced', 'Job', 'Times', ''].map((x) => h('th', {}, x)))),
      h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, r.trade || '—'), h('td', { style: 'white-space:normal;font-weight:600' }, r.item), h('td', { style: 'white-space:normal' }, r.note || '—'), h('td', { style: 'white-space:normal' }, r.job || '—'), h('td', { class: 'n' }, String(r.seen)),
        h('td', {}, sup ? h('button', { class: 'small', type: 'button', title: 'The estimating sheet now covers this item', onclick: guard(msg, async () => { await api('POST', `/estimating/needs-update/${r.id}/done`); await draw(); }) }, 'Updated') : '')))))) : h('p', { class: 'muted' }, 'Nothing is waiting. Every item the AI priced was in the estimating sheet.')); };
  await draw();
  const bg = modal('Estimating Sheet: Needs Update', h('div', {}, h('p', { class: 'muted' }, 'Items the AI could not find in the estimating sheet, with how it priced them this time. Add them to the sheet, put the new version in the Estimating Sheet folder and choose it in Admin, AI Estimating, then mark them Updated.', sup ? '' : ' Only the owner marks items updated.'),
    body, msg, h('div', { class: 'row', style: 'margin-top:.8rem;justify-content:flex-end;gap:.5rem' }, h('a', { class: 'chat-file', href: '/api/estimating/needs-update/report.pdf', target: '_blank', rel: 'noopener' }, h('strong', {}, 'Download Report'), ' (PDF)'), h('button', { type: 'button', onclick: () => bg.remove() }, 'Close'))));
}

