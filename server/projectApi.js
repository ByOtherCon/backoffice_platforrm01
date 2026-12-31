import { q, tx, lockProjects } from './db.js';
import { bad, money, text, dateStr, httpsUrl, HttpError } from './http.js';
import { loadInputs, summarize } from './projects.js';
import { validateTrade, projectState } from '../src/lib/costing.ts';
import { addrLine } from '../src/lib/workflow.ts';
import { addressColumns, legacyAddressColumns, geocode } from './address.js';
import { deleteDocument } from './documents.js';
import { signedDateSql, firstSentSql, ageDaysSql } from './esign.js';

// The project's address the way every screen shows it, and as separate fields for the form.
const addrOf = (p) => ({ addr: { street: p.address ?? '', city: p.city ?? '', state: p.state || 'FL', zip: p.zip ?? '', verified: !!p.address_verified }, address: addrLine({ street: p.address, city: p.city, state: p.state, zip: p.zip }) });

const dbError = (e) => {
  if (e.code === '23505') return new HttpError(409, 'That already exists on this project.');
  if (e.code === '23503') return new HttpError(409, 'This record is used elsewhere.');
  return e;
};

export async function listProjects(user, manageAll) {
  const rows = manageAll
    ? await q('SELECT p.*, g.name AS gc FROM projects p JOIN gcs g ON g.id=p.gc_id ORDER BY p.active DESC, p.name')
    : await q('SELECT p.*, g.name AS gc FROM projects p JOIN gcs g ON g.id=p.gc_id JOIN project_members m ON m.project_id=p.id AND m.user_id=$1 ORDER BY p.active DESC, p.name', [user.id]);
  if (!rows.length) return [];
  const loaded = await loadInputs(rows.map((r) => r.id));
  return rows.map((r) => ({ id: r.id, name: r.name, gc: r.gc, client: r.client, ...addrOf(r), active: r.active, proposalId: r.proposal_id, ...summarize(loaded.get(r.id)).project }));
}

export async function getProject(id) {
  const [p] = await q(`SELECT p.*, g.name AS gc, COALESCE(d.url, CASE WHEN d.storage_key IS NOT NULL THEN '/api/documents/' || d.id || '/file' END) AS contract_url FROM projects p JOIN gcs g ON g.id=p.gc_id
                       LEFT JOIN documents d ON d.id=p.contract_document_id WHERE p.id=$1`, [id]);
  if (!p) throw new HttpError(404, 'Project not found.');
  const loaded = await loadInputs([id]);
  // signed: the day everyone signed its file by e-signature. first_sent: when that file first went out for signature. age_days: whole days
  // since then, or since the change order was added when it was never sent (for one added before that date was kept, since its file was saved).
  const cos = await q(`SELECT c.*, t.name AS trade, d.name AS doc_name, ${signedDateSql('c.document_id')} AS signed, ${firstSentSql('c.document_id')} AS first_sent,
                       ${ageDaysSql(`COALESCE(${firstSentSql('c.document_id')}, c.created_at, d.created_at)`)} AS age_days FROM change_orders c JOIN project_trades pt ON pt.id=c.project_trade_id JOIN trades t ON t.id=pt.trade_id
                       LEFT JOIN documents d ON d.id=c.document_id AND d.storage_key IS NOT NULL WHERE c.project_id=$1 ORDER BY c.number`, [id]);
  const s = summarize(loaded.get(id));
  const [wj] = await q('SELECT COALESCE(SUM(COALESCE(pay, ROUND(hours*rate,2))),0)::float8 AS v FROM labor_entries WHERE project_id=$1 AND whole_job', [id]);   // supervisors: labor for the whole job, not a trade
  const approved = cos.filter((c) => c.status === 'Approved').reduce((n, c) => n + Math.round(c.amount * 100), 0) / 100;
  const pending = cos.filter((c) => c.status === 'Pending').reduce((n, c) => n + Math.round(c.amount * 100), 0) / 100;
  return {
    project: { id: p.id, name: p.name, gc: p.gc, gcId: p.gc_id, client: p.client, ...addrOf(p), retainagePct: p.retainage_pct, paymentTermsDays: p.payment_terms_days ?? null, active: p.active, state: projectState({ active: p.active, ...s.project }), proposalId: p.proposal_id, refCode: p.ref_code ?? null, folderUrl: p.folder_url ?? null, spPath: p.sp_path ?? null, contractUrl: p.contract_url ?? null, lat: p.lat === null ? null : Number(p.lat), lng: p.lng === null ? null : Number(p.lng), geofenceRequired: p.geofence_required, geofenceMiles: Number(p.geofence_miles) },
    trades: s.trades, totals: s.project, wholeJobLabor: Math.round(Number(wj.v) * 100) / 100,
    changeOrders: cos.map((c) => ({ id: c.id, number: c.number, description: c.description, projectTradeId: c.project_trade_id, trade: c.trade, status: c.status, approvedDate: c.approved_date, amount: c.amount, addedHours: c.added_hours ?? null, documentId: c.doc_name ? c.document_id : null, documentName: c.doc_name ?? null,
      signedDate: c.status !== 'Approved' ? c.signed ?? null : null, ...(c.status === 'Pending' ? { ageDays: c.age_days ?? null, ageFrom: c.first_sent ? 'sent' : 'added' } : {}) })),
    coTotals: { approved, pending },
  };
}

function parseTrades(list) {
  if (!Array.isArray(list) || !list.length) throw bad('Add at least one trade.');
  const seen = new Set();
  return list.map((t) => {
    if (!t.tradeId) throw bad('Choose a trade.');
    if (seen.has(t.tradeId)) throw bad('Each trade can be added only once.');
    seen.add(t.tradeId);
    return { tradeId: t.tradeId, amount: money(t.amount, 'Contract amount') };
  });
}

// The address comes as b.addr (street, city, state, ZIP and the green-check token) from the forms. One text line in b.address is still
// accepted from older callers: it is split up and kept unchecked. { trusted: true } is for code that already holds a checked address.
// Puts the jobsite on the map from its checked address so the time clock can keep clock-ins within the radius (3 miles unless changed).
// A new project is fenced by default; changing an address moves the point but leaves the on/off choice alone. Best effort: no match leaves it as it was.
export async function locateProject(id, { enable = false } = {}) {
  const [p] = await q('SELECT address, city, state, zip, address_verified FROM projects WHERE id=$1', [id]); if (!p) throw new HttpError(404, 'Project not found.');
  if (!p.address || !p.city || !p.state) return null;
  const g = await geocode({ street: p.address, city: p.city, state: p.state, zip: p.zip }); if (!g) return null;
  await q(`UPDATE projects SET lat=$2, lng=$3${enable ? ', geofence_required=true' : ''} WHERE id=$1`, [id, g.lat, g.lng]); return g;
}
export async function createProject(b, outerTx = null, { trusted = false } = {}) {
  const name = text(b.name, 'Project name', { max: 200 }), client = text(b.client, 'Client', { max: 200 });
  const ac = b.addr !== undefined ? addressColumns(b.addr, { florida: true, label: 'Project address', required: true, trusted }) : legacyAddressColumns(text(b.address, 'Project address', { max: 300 }));
  if (!b.gcId) throw bad('Choose a GC.');
  const trades = parseTrades(b.trades);
  const retainage = b.retainagePct === undefined || b.retainagePct === '' || b.retainagePct === null ? 0 : Number(b.retainagePct);   // none unless the GC holds it: the percent decides what is logged on every invoice
  if (!(retainage >= 0 && retainage <= 100)) throw bad('Retainage must be between 0 and 100.');
  const contractUrl = httpsUrl(b.contractUrl, 'Contract link');
  try {
    const body = async (t) => {
      const [p] = await t(`INSERT INTO projects(name,gc_id,client,address,city,state,zip,address_verified,retainage_pct,proposal_id,logged_date,start_date)
                           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,(now() AT TIME ZONE 'America/New_York')::date,$11) RETURNING id`,
        [name, b.gcId, client, ac.address, ac.city, ac.state, ac.zip, ac.address_verified, retainage, text(b.proposalId, 'Proposal ID', { max: 40, required: false }) || null, dateStr(b.startDate, 'Start date')]);
      for (const tr of trades) await t('INSERT INTO project_trades(project_id,trade_id,original_amount) VALUES ($1,$2,$3)', [p.id, tr.tradeId, tr.amount]);
      await t('INSERT INTO project_ntos(project_id, year) VALUES ($1, $2)', [p.id, Number((dateStr(b.startDate, 'Start date') || new Date().toISOString()).slice(0, 4))]);
      if (contractUrl) {
        const [d] = await t(`INSERT INTO documents(category,name,url) VALUES ('Contract',$1,$2) RETURNING id`, [`${name} contract`, contractUrl]);
        await t('UPDATE projects SET contract_document_id=$1 WHERE id=$2', [d.id, p.id]);
      }
      return { id: p.id };
    };
    const made = outerTx ? await body(outerTx) : await tx(body);
    if (!outerTx && ac.address_verified) await locateProject(made.id, { enable: true }).catch(() => null);
    return made;
  } catch (e) { throw dbError(e); }
}

export async function updateProject(id, b) {
  const sets = [], vals = [id];
  const add = (c, v) => { vals.push(v); sets.push(`${c}=$${vals.length}`); };
  if (b.name !== undefined) add('name', text(b.name, 'Project name', { max: 200 }));
  if (b.client !== undefined) add('client', text(b.client, 'Client', { max: 200 }));
  if (b.addr !== undefined || b.address !== undefined) {
    const [old] = await q('SELECT address, city, state, zip, address_verified FROM projects WHERE id=$1', [id]); if (!old) throw new HttpError(404, 'Project not found.');
    const ac = b.addr !== undefined ? addressColumns(b.addr, { florida: true, label: 'Project address', required: true, old }) : legacyAddressColumns(text(b.address, 'Project address', { max: 300 }));
    for (const [k, v] of Object.entries(ac)) add(k, v);
  }
  if (b.startDate !== undefined) add('start_date', dateStr(b.startDate || null, 'Start date'));
  if (b.gcId !== undefined) add('gc_id', b.gcId);
  if (b.active !== undefined) { if (typeof b.active !== 'boolean') throw bad('Active must be true or false.'); add('active', b.active); }
  if (b.retainagePct !== undefined) { const n = Number(b.retainagePct); if (!(n >= 0 && n <= 100)) throw bad('Retainage must be between 0 and 100.'); add('retainage_pct', n); }
  // days the GC has to pay an invoice on this project; empty goes back to 30 days from the invoice date
  if (b.paymentTermsDays !== undefined) { const blank = b.paymentTermsDays === '' || b.paymentTermsDays === null, n = Number(b.paymentTermsDays); if (!blank && !(Number.isInteger(n) && n >= 0 && n <= 180)) throw bad('Payment Terms must be a whole number of days from 0 to 180.'); add('payment_terms_days', blank ? null : n); }
  const coord = (v, lim, l) => { if (v === '' || v === null) return null; const n = Number(v); if (!Number.isFinite(n) || Math.abs(n) > lim) throw bad(`${l} is not a valid number.`); return n; };
  if (b.lat !== undefined || b.lng !== undefined) { const la = coord(b.lat, 90, 'Latitude'), ln = coord(b.lng, 180, 'Longitude'); if ((la === null) !== (ln === null)) throw bad('Enter both latitude and longitude, or neither.'); add('lat', la); add('lng', ln); }
  if (b.geofenceMiles !== undefined) { const n = Number(b.geofenceMiles); if (!(n >= 0.05 && n <= 100)) throw bad('Geofence radius must be between 0.05 and 100 miles.'); add('geofence_miles', n); }
  if (b.geofenceRequired !== undefined) { if (typeof b.geofenceRequired !== 'boolean') throw bad('geofenceRequired must be true or false.'); add('geofence_required', b.geofenceRequired); }
  if (!sets.length) throw bad('Nothing to save.');
  const r = await q(`UPDATE projects SET ${sets.join(',')} WHERE id=$1 RETURNING id`, vals);
  if (!r.length) throw new HttpError(404, 'Project not found.');
  if (b.addr !== undefined && b.addr?.street) await locateProject(id).catch(() => null);   // a changed address moves the jobsite point
}


// A trade's own description: what this trade covers on this job (the trade name alone is too broad), or the change order that brought it in.
const tradeDesc = (v) => text(v, 'Description', { max: 2000, required: false }) || null;
export async function addTrade(projectId, b) {
  const [tr] = parseTrades([b]), description = tradeDesc(b.description);
  try {
    await tx(async (t) => {
      if (b.documentId) { const d = await t('SELECT 1 FROM documents WHERE id=$1 AND project_id=$2', [b.documentId, projectId]); if (!d.length) throw bad('That file is not on this project.'); }
      await t('INSERT INTO project_trades(project_id,trade_id,original_amount,description,document_id) VALUES ($1,$2,$3,$4,$5)', [projectId, tr.tradeId, tr.amount, description, b.documentId || null]);
    });
  } catch (e) { throw e instanceof HttpError ? e : dbError(e); }
}
// The original contract amount and/or the description of one trade on the project.
export async function setTradeAmount(projectId, ptId, b) {
  const sets = [], vals = [ptId, projectId];
  if (b.amount !== undefined) { vals.push(money(b.amount, 'Contract amount')); sets.push(`original_amount=$${vals.length}`); }
  if (b.description !== undefined) { vals.push(tradeDesc(b.description)); sets.push(`description=$${vals.length}`); }
  if (!sets.length) throw bad('Nothing to save.');
  await tx(async (t) => {
    await lockProjects(t, [projectId]);
    const r = await t(`UPDATE project_trades SET ${sets.join(',')} WHERE id=$1 AND project_id=$2 RETURNING id`, vals);
    if (!r.length) throw new HttpError(404, 'Trade not found on this project.');
    const loaded = await loadInputsWith(t, projectId);
    const tr = loaded.find((x) => x.ptId === ptId);
    const errs = tr ? validateTrade(tr.input) : [];
    if (errs.length) throw bad(errs[0]);
  });
}
export async function removeTrade(projectId, ptId) {
  try {
    const r = await q('DELETE FROM project_trades WHERE id=$1 AND project_id=$2 RETURNING id', [ptId, projectId]);
    if (!r.length) throw new HttpError(404, 'Trade not found on this project.');
  } catch (e) { throw e.code === '23503' ? new HttpError(409, 'This trade has change orders, costs, or billing. Remove those first.') : e; }
}

// Re-load a project's numbers inside a transaction (so rules are checked against the uncommitted change).
export async function loadInputsWith(t, projectId) {
  return (await loadInputs([projectId], t)).get(projectId).trades;
}
// Throws if any trade (or unallocated cost) now breaks a billing rule.
export async function assertValid(t, projectId) {
  const loaded = (await loadInputs([projectId], t)).get(projectId);
  for (const tr of loaded.trades) { const e = validateTrade(tr.input); if (e.length) throw bad(`${tr.name}: ${e[0]}`); }
  const e = validateTrade({ original: 0, cos: [], invoices: [], ...loaded.unallocated });
  if (e.length) throw bad(`Project-level costs: ${e[0]}`);
}

function parseCO(b, creating) {
  const out = {};
  if (creating || b.number !== undefined) out.number = text(b.number, 'CO #', { max: 40 });
  if (creating || b.description !== undefined) out.description = text(b.description, 'CO description', { max: 1000 });
  if (creating || b.projectTradeId !== undefined) { if (!b.projectTradeId) throw bad('Choose a trade.'); out.project_trade_id = b.projectTradeId; }
  if (creating || b.status !== undefined) { if (!['Pending', 'Approved', 'Rejected'].includes(b.status)) throw bad('Choose a valid status.'); out.status = b.status; }
  if (creating || b.amount !== undefined) out.amount = money(b.amount, 'Revenue change', { negative: true });
  if (creating || b.approvedDate !== undefined) out.approved_date = dateStr(b.approvedDate, 'Approved date');
  // Added Hours (optional): crew hours this change order adds to its trade's labor budget once it is Approved. Empty = none.
  if (b.addedHours !== undefined) {
    const blank = b.addedHours === '' || b.addedHours === null, n = blank ? null : typeof b.addedHours === 'number' ? b.addedHours : typeof b.addedHours === 'string' && b.addedHours.trim() !== '' ? Number(b.addedHours) : NaN;
    if (!blank && !(Number.isFinite(n) && n >= 0 && n <= 999999 && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6)) throw bad('Added Hours must be a number of hours, 0 or more, with at most two decimals.');
    out.added_hours = blank ? null : Math.round(n * 100) / 100;
  }
  return out;
}
const needApprovedDate = (c) => { if (c.status === 'Approved' && !c.approved_date) throw bad('Enter the approved date for an approved change order.'); };

// One change order added inside a transaction that already holds the project's lock (the caller checks the form first with coFields).
export const coFields = (b) => { const v = parseCO(b, true); needApprovedDate(v); return v; };
export async function insertChangeOrder(t, projectId, v, documentId = null) {
  const own = await t('SELECT 1 FROM project_trades WHERE id=$1 AND project_id=$2', [v.project_trade_id, projectId]);
  if (!own.length) throw bad('That trade is not on this project.');
  const [c] = await t(`INSERT INTO change_orders(project_id,project_trade_id,number,description,status,approved_date,amount,document_id,added_hours) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [projectId, v.project_trade_id, v.number, v.description, v.status, v.approved_date, v.amount, documentId, v.added_hours ?? null]);
  const tr = (await loadInputsWith(t, projectId)).find((x) => x.ptId === v.project_trade_id);
  const errs = validateTrade(tr.input); if (errs.length) throw bad(errs[0]);
  return { id: c.id };
}
export const coNumberTaken = (e) => (e instanceof HttpError ? e : (e.code === '23505' ? new HttpError(409, 'That CO # is already used on this project.') : e));
export async function addChangeOrder(projectId, b) {
  const v = coFields(b);
  try { return await tx(async (t) => { await lockProjects(t, [projectId]); return insertChangeOrder(t, projectId, v); }); }
  catch (e) { throw coNumberTaken(e); }
}
// Change orders read from a document. One document can change several trades; each trade gets its own change order row. A line can
// instead be added as a NEW TRADE on the project (asTrade): a change order that brings in a trade the job did not have becomes that
// trade's original contract, described as the change order ("CO 1"), so the next change order for it is the first one against it.
// A trade not on the project yet that is kept as a change order is added with a zero original amount (the change order brings it in).
export async function addChangeOrdersFromDocument(projectId, b) {
  const lines = Array.isArray(b.lines) ? b.lines : []; if (!lines.length) throw bad('Add at least one line.');
  const coLines = lines.filter((l) => !l.asTrade), anyCo = coLines.length > 0, anyTrade = coLines.length < lines.length;
  const number = text(b.number, 'CO #', { max: 40, required: anyCo }) || '', description = text(b.description, 'Description', { max: 500, required: false }) || 'Change order';
  if (!['Pending', 'Approved', 'Rejected'].includes(b.status)) throw bad('Choose a valid status.');
  const approvedDate = dateStr(b.approvedDate || null, 'Approved date'); if (b.status === 'Approved' && !approvedDate) throw bad('Enter the approved date for an approved change order.');
  // a new trade's amount is contract at once, so only a change order the GC approved can become one (only approved change orders change the contract)
  if (anyTrade && b.status !== 'Approved') throw bad('Only an approved change order can be added as a new trade, because its amount goes straight into the contract. Add the line as a change order (it stays out of the contract until approved), or mark it Approved with its date.');
  const seen = new Set(); for (const l of lines) { if (!l.tradeId) throw bad('Choose a trade for every line.'); if (seen.has(l.tradeId)) throw bad('Each trade can be on this change order only once. Combine the lines for the same trade.'); seen.add(l.tradeId); }
  try {
    return await tx(async (t) => {
      await lockProjects(t, [projectId]);
      if (b.documentId) { const d = await t('SELECT 1 FROM documents WHERE id=$1 AND project_id=$2', [b.documentId, projectId]); if (!d.length) throw bad('That file is not on this project.'); }
      const made = [], trades = [];
      for (const l of lines) {
        const [tr] = await t('SELECT id, name FROM trades WHERE id=$1 AND NOT archived', [l.tradeId]); if (!tr) throw bad('Choose a trade from the list.');
        let [pt] = await t('SELECT id FROM project_trades WHERE project_id=$1 AND trade_id=$2', [projectId, l.tradeId]);
        const lineDesc = text(l.description, 'Description', { max: 500, required: false });
        if (l.asTrade) {
          if (pt) throw bad(`${tr.name} is already on this project. Add that line as a change order to it instead.`);
          const amount = money(l.amount, `${tr.name} amount`);
          // described as the change order it came from: "CO 1", or "CO 1 – what it covers"
          const desc = lineDesc ? (number && !lineDesc.toLowerCase().includes(number.toLowerCase()) ? `${number} – ${lineDesc}` : lineDesc) : number || null;
          const [n] = await t('INSERT INTO project_trades(project_id,trade_id,original_amount,description,document_id) VALUES ($1,$2,$3,$4,$5) RETURNING id', [projectId, l.tradeId, amount, desc, b.documentId || null]);
          trades.push({ id: n.id, name: tr.name }); continue;
        }
        const amount = money(l.amount, 'Revenue change', { negative: true });
        if (!pt) [pt] = await t('INSERT INTO project_trades(project_id,trade_id,original_amount) VALUES ($1,$2,0) RETURNING id', [projectId, l.tradeId]);
        const num = coLines.length > 1 ? `${number} - ${tr.name}` : number;
        const [c] = await t(`INSERT INTO change_orders(project_id,project_trade_id,number,description,status,approved_date,amount,document_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
          [projectId, pt.id, num, lineDesc || description, b.status, approvedDate, amount, b.documentId || null]);
        const x = (await loadInputsWith(t, projectId)).find((y) => y.ptId === pt.id); const errs = validateTrade(x.input); if (errs.length) throw bad(errs[0]);
        made.push({ id: c.id, number: num });
      }
      return { created: made, trades };
    });
  } catch (e) { throw e instanceof HttpError ? e : (e.code === '23505' ? new HttpError(409, 'That CO # is already used on this project.') : e); }
}
export async function updateChangeOrder(projectId, id, b) {
  const v = parseCO(b, false);
  try {
    await tx(async (t) => {
      await lockProjects(t, [projectId]);
      const [cur] = await t('SELECT * FROM change_orders WHERE id=$1 AND project_id=$2', [id, projectId]);
      if (!cur) throw new HttpError(404, 'Change order not found.');
      const merged = { status: cur.status, approved_date: cur.approved_date, ...v };
      needApprovedDate(merged);
      if (v.project_trade_id) { const own = await t('SELECT 1 FROM project_trades WHERE id=$1 AND project_id=$2', [v.project_trade_id, projectId]); if (!own.length) throw bad('That trade is not on this project.'); }
      const keys = Object.keys(v); if (!keys.length) throw bad('Nothing to save.');
      await t(`UPDATE change_orders SET ${keys.map((k, i) => `${k}=$${i + 3}`).join(',')} WHERE id=$1 AND project_id=$2`, [id, projectId, ...keys.map((k) => v[k])]);
      for (const ptId of new Set([cur.project_trade_id, v.project_trade_id].filter(Boolean))) {
        const tr = (await loadInputsWith(t, projectId)).find((x) => x.ptId === ptId);
        const errs = validateTrade(tr.input); if (errs.length) throw bad(errs[0]);
      }
    });
  } catch (e) { throw e.code === '23505' ? new HttpError(409, 'That CO # is already used on this project.') : e; }
}
export async function deleteChangeOrder(projectId, id) {
  let doc = null;
  await tx(async (t) => {
    await lockProjects(t, [projectId]);
    const [cur] = await t('DELETE FROM change_orders WHERE id=$1 AND project_id=$2 RETURNING project_trade_id, document_id', [id, projectId]);
    if (!cur) throw new HttpError(404, 'Change order not found.');
    const tr = (await loadInputsWith(t, projectId)).find((x) => x.ptId === cur.project_trade_id);
    const errs = tr ? validateTrade(tr.input) : []; if (errs.length) throw bad(errs[0]);
    doc = cur.document_id;
  });
  if (doc) await dropUnusedDocument(doc);
}
// A change order file nobody uses any more is removed (the platform copy; a copy already in SharePoint stays there).
export async function dropUnusedDocument(docId) {
  if (!docId || (await q('SELECT 1 FROM change_orders WHERE document_id=$1 UNION ALL SELECT 1 FROM project_trades WHERE document_id=$1 LIMIT 1', [docId])).length) return;   // still used by a change order or a trade
  try { await deleteDocument(docId); } catch { /* still referenced elsewhere: leave it */ }
}
export async function dashboard(user, manageAll, given = null) {   // given: the project list, when the caller has already loaded it
  const rows = given ?? await listProjects(user, manageAll);
  const active = rows.filter((r) => r.active);
  const sum = (k) => Math.round(active.reduce((n, r) => n + Math.round((r[k] ?? 0) * 100), 0)) / 100;
  const sumAll = (k) => Math.round(rows.reduce((n, r) => n + Math.round((r[k] ?? 0) * 100), 0)) / 100;   // money owed either way: every project, active or not
  const byGc = new Map();
  for (const r of active) {
    const g = byGc.get(r.gc) ?? { gc: r.gc, projects: 0, contract: 0, currentlyDue: 0, projectedProfit: 0 };
    g.projects++; g.contract = Math.round((g.contract + r.contract) * 100) / 100; g.currentlyDue = Math.round((g.currentlyDue + r.currentlyDue) * 100) / 100; g.projectedProfit = Math.round((g.projectedProfit + r.projectedProfit) * 100) / 100;
    byGc.set(r.gc, g);
  }
  const contract = sum('contract'), profit = sum('projectedProfit');
  return {
    activeProjects: active.length, contract, billed: sum('billed'), received: sum('received'), totalOwed: sumAll('totalOwed'), currentlyDue: sumAll('currentlyDue'),
    retainageOutstanding: sumAll('retainageOutstanding'), totalPayable: sumAll('totalPayable'), projectedProfit: profit, marginPct: contract > 0 ? Math.round((profit / contract) * 10000) / 100 : null,
    byGc: [...byGc.values()].sort((a, b) => b.contract - a.contract),
  };
}
