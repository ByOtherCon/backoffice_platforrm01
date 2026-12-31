// Proposals and change order proposals for a project that is already live (Change Orders tab → New Proposal / Change Order).
// The form (title, number, date, and for each trade its scope bullets, exclusions and price) is turned into the company's change order
// document on the change order template (server/proposalDoc.js): the project's GC, name and site, the change order's number, the
// project's P number as the original proposal, one row per trade with whole-dollar prices rounded up, and the contract sums (the
// original contract, the change orders approved before this one, this change order and the revised contract).
//  - Saving makes the .docx and .pdf and keeps them as project documents (category Proposal, copied to 02. Proposal in SharePoint).
//  - Editing makes a new revision (Rev 1, Rev 2…) with its own files; earlier files are never overwritten.
//  - Status: Draft, Sent, Approved, Rejected. Mark Approved adds one change order per trade (linked to the PDF), once only.
import { q, tx, lockProjects } from './db.js';
import { bad, money, text, dateStr, HttpError } from './http.js';
import { proposalSpec, proposalDocx, proposalPdf, wholeUp } from './proposalDoc.js';
import { getTemplate } from './estimateChat.js';
import { uploadDocument, deleteDocument } from './documents.js';
import { signedDateSql, firstSentSql, ageDaysSql } from './esign.js';
import { loadInputsWith } from './projectApi.js';
import { validateTrade } from '../src/lib/costing.ts';
import { addrLine } from '../src/lib/workflow.ts';
import { cleanFileName, todayEastern } from '../src/lib/estimating.ts';

export const STATUSES = ['Draft', 'Sent', 'Approved', 'Rejected'];

async function projectOf(projectId, t = q) {
  const [p] = await t('SELECT p.id, p.name, p.proposal_id, p.address, p.city, p.state, p.zip, g.name AS gc FROM projects p JOIN gcs g ON g.id=p.gc_id WHERE p.id=$1', [projectId]);
  if (!p) throw new HttpError(404, 'Project not found.');
  return p;
}

// Scope text from the form: one bullet per line. A line that starts with two spaces is a second-level bullet, four spaces a third-level one.
export function scopeLines(raw) {
  return String(raw ?? '').replace(/\r/g, '').split('\n').map((line) => {
    const lead = (line.match(/^[ \t]*/) || [''])[0].replace(/\t/g, '    ').length;
    return { text: line.trim(), level: lead >= 4 ? 3 : lead >= 2 ? 2 : 1 };
  }).filter((l) => l.text).slice(0, 200);
}
const plainLines = (raw) => String(raw ?? '').replace(/\r/g, '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 60);

// Checks the form and returns it in the shape that is kept (the revision's input). Throws a plain sentence when something is missing.
// A trade can be any trade that is not archived, or an archived trade that is still on this project (the form offers those under On This Project).
async function parseInput(b, projectId, t = q) {
  const title = text(b?.title, 'Title', { max: 200 }), date = dateStr(b?.date || todayEastern(), 'Date', true);
  const list = Array.isArray(b?.trades) ? b.trades : []; if (!list.length) throw bad('Add at least one trade.'); if (list.length > 20) throw bad('A proposal can have up to 20 trades.');
  const seen = new Set(), trades = [];
  for (const x of list) {
    if (!x?.tradeId || !/^[0-9a-f-]{36}$/i.test(String(x.tradeId))) throw bad('Choose a trade for every row.');
    if (seen.has(x.tradeId)) throw bad('Each trade can be on the proposal only once. Put its scope lines together.'); seen.add(x.tradeId);
    const [tr] = await t('SELECT tr.id, tr.name FROM trades tr WHERE tr.id=$1 AND (NOT tr.archived OR EXISTS (SELECT 1 FROM project_trades pt WHERE pt.project_id=$2 AND pt.trade_id=tr.id))', [x.tradeId, projectId]); if (!tr) throw bad('Choose a trade from the list.');
    const scope = text(x.scope, `${tr.name} scope`, { max: 20000 }); if (!scopeLines(scope).length) throw bad(`Write at least one scope line for ${tr.name}.`);
    trades.push({ tradeId: tr.id, name: tr.name, scope, exclusions: text(x.exclusions, `${tr.name} exclusions / notes`, { max: 6000, required: false }), price: wholeUp(money(x.price, `${tr.name} price`)) });
  }
  return { title, date, trades };
}

// The proposal document's content, from the kept input and the project (the same spec the estimating proposals use).
const longDate = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });
// The contract sums of the project for the change order document: the original contract (every trade's original amount) and the change
// orders approved before this one (those made from this proposal are left out, so an approved one prints the same as before).
export async function contractOf(projectId, proposalId = null) {
  const [r] = await q(`SELECT (SELECT COALESCE(SUM(original_amount),0) FROM project_trades WHERE project_id=$1) AS original,
    (SELECT COALESCE(SUM(amount),0) FROM change_orders WHERE project_id=$1 AND status='Approved' AND ($2::uuid IS NULL OR proposal_id IS DISTINCT FROM $2::uuid)) AS previous`, [projectId, proposalId]);
  return { original: Number(r.original), previous: Number(r.previous) };
}
// contract: { original, previous } from contractOf; this change order is the proposal's total.
export function specOf(p, number, input, rev = 0, contract = null) {
  const trades = input.trades.map((x) => {
    const ex = plainLines(x.exclusions);
    return { name: x.name, total: x.price, items: [...scopeLines(x.scope), ...(ex.length ? [{ text: 'Exclusions / Notes', heading: true }, ...ex.map((e) => ({ text: e, level: 1 }))] : [])] };
  });
  let spec; try {
    spec = proposalSpec({ trades, date: longDate(input.date) }, { createdFor: p.gc, projectName: p.name, projectAddress: addrLine({ street: p.address, city: p.city, state: p.state, zip: p.zip }),
      street: p.address || '', cityLine: addrLine({ city: p.city, state: p.state, zip: p.zip }), proposalId: [p.proposal_id, number].filter(Boolean).join(' / '), revisionNo: rev > 0 ? rev : null,
      coNumber: number, originalProposal: p.proposal_id || '', title: input.title, contract: { original: contract?.original ?? null, previous: contract?.previous ?? null, thisCo: totalOf(input) } });
  } catch (e) { throw bad(e.message); }
  spec.scope = `${input.title} – ${spec.scope}`;   // the older template's Scope line says what this proposal is for, then its trades
  return spec;
}
const totalOf = (input) => input.trades.reduce((n, x) => n + x.price, 0);

// The number of a change order without its " - Trade" ending (a change order made for several trades is numbered "CO-03 - Drywall").
const baseNumber = (number, trade) => (trade && number.endsWith(` - ${trade}`) ? number.slice(0, -(trade.length + 3)) : number);
// The next number after the highest one used on this project's change orders and proposals: CO-03 after CO-02, 7 after 6. CO-01 when there are none.
export async function nextNumber(projectId) {
  const used = [...(await q('SELECT c.number, t.name AS trade FROM change_orders c JOIN project_trades pt ON pt.id=c.project_trade_id JOIN trades t ON t.id=pt.trade_id WHERE c.project_id=$1', [projectId])).map((r) => baseNumber(r.number, r.trade)),
    ...(await q('SELECT number FROM project_proposals WHERE project_id=$1', [projectId])).map((r) => r.number)];
  let best = null;
  for (const n of used) { const m = String(n).trim().match(/^(.*?)(\d+)$/); if (m && (!best || Number(m[2]) > best.n)) best = { prefix: m[1], n: Number(m[2]), width: m[2].length }; }
  return best ? best.prefix + String(best.n + 1).padStart(best.width, '0') : 'CO-01';
}
// Checked when a proposal is made, and again when it is approved (a change order with that number may have been added by hand in between).
async function numberFree(t, projectId, number, exceptId = null) {
  if ((await t('SELECT 1 FROM project_proposals WHERE project_id=$1 AND lower(number)=lower($2) AND id IS DISTINCT FROM $3', [projectId, number, exceptId])).length) throw new HttpError(409, `Proposal ${number} already exists on this project. Open it and use Edit to make a new revision.`);
  const cos = await t('SELECT c.number, t.name AS trade FROM change_orders c JOIN project_trades pt ON pt.id=c.project_trade_id JOIN trades t ON t.id=pt.trade_id WHERE c.project_id=$1', [projectId]);
  if (cos.some((c) => baseNumber(c.number, c.trade).toLowerCase() === number.toLowerCase())) throw new HttpError(409, exceptId
    ? `${number} is already used by a change order on this project. Rename that change order first, then approve the proposal.`
    : `${number} is already used by a change order on this project. Use the next number.`);
}

// The preview: the document exactly as it will be saved, every page marked PREVIEW. Nothing is kept.
export async function previewPdf(projectId, b) {
  const p = await projectOf(projectId), input = await parseInput(b, projectId);
  let number = text(b?.number, 'Number', { max: 40, required: false }), rev = 0;
  if (b?.proposalId) { const [x] = await q('SELECT number, (SELECT COALESCE(MAX(rev),-1)+1 FROM project_proposal_revisions WHERE proposal_id=pp.id) AS next FROM project_proposals pp WHERE id=$1 AND project_id=$2', [b.proposalId, projectId]); if (!x) throw new HttpError(404, 'Proposal not found.'); number = x.number; rev = x.next; }
  const spec = specOf(p, number, input, rev, await contractOf(projectId, b?.proposalId || null));
  return { bytes: await proposalPdf(spec, (await getTemplate('co')).bytes, { preview: true }), name: `Preview - ${cleanFileName(`${number} ${input.title}`)}.pdf` };
}

// Makes the .docx and .pdf of one revision and keeps them as project documents (copied to the project's SharePoint folder too).
async function makeFiles(user, p, number, input, rev, contract) {
  const spec = specOf(p, number, input, rev, contract), tpl = await getTemplate('co');
  const [docx, pdf] = await Promise.all([proposalDocx(spec, tpl.bytes), proposalPdf(spec, tpl.bytes)]);
  const d = input.date, stem = cleanFileName(`byOther Proposal-${[p.proposal_id, number, input.title].filter(Boolean).join('_')}_${d.slice(5, 7)}-${d.slice(8, 10)}-${d.slice(0, 4)}${rev ? ` Rev ${rev}` : ''}`);
  const made = [];
  try {
    for (const [bytes, ext] of [[pdf, '.pdf'], [docx, '.docx']]) { const name = stem + ext; made.push({ id: (await uploadDocument(user, { category: 'Proposal', name, filename: name, bytes, projectId: p.id })).id, name, ext }); }
  } catch (e) { for (const m of made) await deleteDocument(m.id).catch(() => {}); throw e; }
  return { pdf: made[0], docx: made[1] };
}
// A revision row is claimed first (so two saves never get the same number), then its files are made; a failure takes the row back out.
async function addRevision(user, p, proposalId, number, input, rev) {
  const [r] = await q('INSERT INTO project_proposal_revisions(proposal_id,rev,input,total,created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id', [proposalId, rev, JSON.stringify(input), totalOf(input), user.id]);
  try {
    const f = await makeFiles(user, p, number, input, rev, await contractOf(p.id, proposalId));
    await q('UPDATE project_proposal_revisions SET pdf_document_id=$2, docx_document_id=$3 WHERE id=$1', [r.id, f.pdf.id, f.docx.id]);
    return { rev, files: [f.pdf, f.docx].map((x) => ({ id: x.id, name: x.name })) };
  } catch (e) { await q('DELETE FROM project_proposal_revisions WHERE id=$1', [r.id]); throw e; }
}

export async function createProposal(user, projectId, b) {
  const p = await projectOf(projectId), input = await parseInput(b, projectId), number = text(b?.number, 'Number', { max: 40 });
  const id = await tx(async (t) => {
    await lockProjects(t, [projectId]); await numberFree(t, projectId, number);
    const [x] = await t('INSERT INTO project_proposals(project_id,number,title,created_by) VALUES ($1,$2,$3,$4) RETURNING id', [projectId, number, input.title, user.id]); return x.id;
  }).catch((e) => { throw e.code === '23505' ? new HttpError(409, `Proposal ${number} already exists on this project.`) : e; });
  try { return { id, number, ...(await addRevision(user, p, id, number, input, 0)) }; }
  catch (e) { await q('DELETE FROM project_proposals WHERE id=$1', [id]); throw e; }
}

// Editing: a new revision with its own files. The status goes back to Draft (the new revision has not been sent). An approved one is final.
export async function reviseProposal(user, projectId, id, b) {
  const p = await projectOf(projectId), input = await parseInput(b, projectId);
  const x = await tx(async (t) => {
    const [cur] = await t('SELECT * FROM project_proposals WHERE id=$1 AND project_id=$2 FOR UPDATE', [id, projectId]); if (!cur) throw new HttpError(404, 'Proposal not found.');
    if (cur.status === 'Approved') throw new HttpError(409, `${cur.number} is approved and its change orders are added. Write a new proposal for more work.`);
    const [{ n }] = await t('SELECT COALESCE(MAX(rev),-1)+1 AS n FROM project_proposal_revisions WHERE proposal_id=$1', [id]);
    await t(`UPDATE project_proposals SET title=$2, status='Draft', sent_at=NULL, rejected_at=NULL, updated_at=now() WHERE id=$1`, [id, input.title]);
    return { number: cur.number, rev: n, before: cur };
  });
  try { return { id, number: x.number, ...(await addRevision(user, p, id, x.number, input, x.rev)) }; }
  catch (e) { const c = x.before; await q('UPDATE project_proposals SET title=$2, status=$3, sent_at=$4, rejected_at=$5 WHERE id=$1', [id, c.title, c.status, c.sent_at, c.rejected_at]); throw e; }
}

// Sent or Rejected (by hand). Approved goes through approveProposal, which adds the change orders.
export async function setStatus(projectId, id, status) {
  if (!['Sent', 'Rejected'].includes(status)) throw bad('Choose Sent or Rejected. Use Mark Approved to approve a proposal.');
  await projectOf(projectId);   // 404 for a project deleted from the platform
  const [cur] = await q('SELECT status, number FROM project_proposals WHERE id=$1 AND project_id=$2', [id, projectId]); if (!cur) throw new HttpError(404, 'Proposal not found.');
  const r = await q(`UPDATE project_proposals SET status=$3, sent_at=CASE WHEN $3='Sent' THEN now() ELSE sent_at END, rejected_at=CASE WHEN $3='Rejected' THEN now() ELSE NULL END, updated_at=now() WHERE id=$1 AND project_id=$2 AND status<>'Approved' RETURNING id`, [id, projectId, status]);
  if (!r.length) throw new HttpError(409, `${cur.number} is approved and stays approved. Change its change orders in the list instead.`);
  return { ok: true };
}

// Mark Approved: one approved change order per trade with that trade's price, the scope as the description, numbered like the change orders
// made from a document ("CO-03", or "CO-03 - Drywall" when there are several trades), linked to the PDF. A trade not on the project yet is
// brought onto it at a zero original amount. Done in one step with the status change, so approving twice never adds them twice.
export async function approveProposal(user, projectId, id, b) {
  const approvedDate = dateStr(b?.approvedDate || null, 'Approved date', true);
  try {
    return await tx(async (t) => {
      await lockProjects(t, [projectId]); await projectOf(projectId, t);   // 404 for a project deleted from the platform
      const [cur] = await t('SELECT * FROM project_proposals WHERE id=$1 AND project_id=$2 FOR UPDATE', [id, projectId]); if (!cur) throw new HttpError(404, 'Proposal not found.');
      if (cur.status === 'Approved' || (await t('SELECT 1 FROM change_orders WHERE proposal_id=$1 LIMIT 1', [id])).length) throw new HttpError(409, `${cur.number} is already approved. Its change orders are in the list.`);
      await numberFree(t, projectId, cur.number, id);
      const [rv] = await t('SELECT * FROM project_proposal_revisions WHERE proposal_id=$1 AND pdf_document_id IS NOT NULL ORDER BY rev DESC LIMIT 1', [id]); if (!rv) throw bad('This proposal has no saved document yet. Edit and save it first.');
      const lines = rv.input.trades, made = [];
      for (const l of lines) {
        let [pt] = await t('SELECT id FROM project_trades WHERE project_id=$1 AND trade_id=$2', [projectId, l.tradeId]);
        if (!pt) [pt] = await t('INSERT INTO project_trades(project_id,trade_id,original_amount) VALUES ($1,$2,0) RETURNING id', [projectId, l.tradeId]);
        const number = lines.length > 1 ? `${cur.number} - ${l.name}` : cur.number;
        const description = `${cur.title}: ${scopeLines(l.scope).map((s) => s.text).join('; ')}`.slice(0, 1000);
        const [c] = await t(`INSERT INTO change_orders(project_id,project_trade_id,number,description,status,approved_date,amount,document_id,proposal_id) VALUES ($1,$2,$3,$4,'Approved',$5,$6,$7,$8) RETURNING id`,
          [projectId, pt.id, number, description, approvedDate, l.price, rv.pdf_document_id, id]);
        const x = (await loadInputsWith(t, projectId)).find((y) => y.ptId === pt.id); const errs = validateTrade(x.input); if (errs.length) throw bad(`${l.name}: ${errs[0]}`);
        made.push({ id: c.id, number, amount: Number(l.price) });
      }
      await t(`UPDATE project_proposals SET status='Approved', approved_date=$2, approved_by=$3, updated_at=now() WHERE id=$1`, [id, approvedDate, user.id]);
      return { created: made };
    });
  } catch (e) { throw e instanceof HttpError ? e : (e.code === '23505' ? new HttpError(409, 'A change order with this number is already on the project. Rename that change order first.') : e); }
}

// The Change Orders tab's list: every proposal (rejected ones too) with its latest revision, its files and its earlier revisions.
export async function listProposals(projectId) {
  await projectOf(projectId);
  const props = await q('SELECT pp.*, u.name AS created_by_name FROM project_proposals pp LEFT JOIN app_users u ON u.id=pp.created_by WHERE pp.project_id=$1 ORDER BY pp.created_at DESC', [projectId]);
  const revs = props.length ? await q(`SELECT r.*, u.name AS by_name, dp.name AS pdf_name, dd.name AS docx_name FROM project_proposal_revisions r LEFT JOIN app_users u ON u.id=r.created_by
    LEFT JOIN documents dp ON dp.id=r.pdf_document_id LEFT JOIN documents dd ON dd.id=r.docx_document_id WHERE r.proposal_id = ANY($1::uuid[]) AND r.pdf_document_id IS NOT NULL ORDER BY r.rev DESC`, [props.map((x) => x.id)]) : [];
  const cos = props.length ? await q('SELECT proposal_id, count(*)::int AS n FROM change_orders WHERE proposal_id = ANY($1::uuid[]) GROUP BY proposal_id', [props.map((x) => x.id)]) : [];
  // For each proposal, from its latest saved PDF: the day everyone signed it by e-signature, and the days it has been waiting, counted from
  // when it was sent (Mark Sent or sent for signature, whichever came first), or from when it was written if it never went out.
  const LAST = '(SELECT r.pdf_document_id FROM project_proposal_revisions r WHERE r.proposal_id=pp.id AND r.pdf_document_id IS NOT NULL ORDER BY r.rev DESC LIMIT 1)';
  const sig = props.length ? await q(`SELECT pp.id, ${signedDateSql(LAST)} AS signed, (pp.sent_at IS NOT NULL OR ${firstSentSql(LAST)} IS NOT NULL) AS was_sent,
    ${ageDaysSql(`COALESCE(LEAST(pp.sent_at, ${firstSentSql(LAST)}), pp.created_at)`)} AS age_days FROM project_proposals pp WHERE pp.project_id=$1`, [projectId]) : [];
  const revView = (r) => ({ rev: r.rev, at: r.created_at, by: r.by_name ?? null, total: Number(r.total), pdf: r.pdf_document_id ? { id: r.pdf_document_id, name: r.pdf_name } : null, docx: r.docx_document_id ? { id: r.docx_document_id, name: r.docx_name } : null });
  return { nextNumber: await nextNumber(projectId), proposals: props.map((x) => {
    const mine = revs.filter((r) => r.proposal_id === x.id), last = mine[0], sg = sig.find((r) => r.id === x.id);
    return { signedDate: x.status !== 'Approved' ? sg?.signed ?? null : null, ...(['Draft', 'Sent'].includes(x.status) ? { ageDays: sg?.age_days ?? null, ageFrom: sg?.was_sent ? 'sent' : 'written' } : {}), id: x.id, number: x.number, title: x.title, status: x.status, createdAt: x.created_at, createdBy: x.created_by_name ?? null, sentAt: x.sent_at, approvedDate: x.approved_date, rejectedAt: x.rejected_at,
      changeOrders: cos.find((c) => c.proposal_id === x.id)?.n ?? 0, latest: last ? { ...revView(last), input: last.input } : null, revisions: mine.map(revView) };
  }) };
}
