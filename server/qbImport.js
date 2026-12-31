// QuickBooks invoices and payments -> Job Costing. Sync pulls them into a review list (nothing touches billing yet); a person confirms the
// project and trades; import then creates the billing records through the same rules as entering them by hand.
import crypto from 'node:crypto';
import { q, tx, lockProjects } from './db.js';
import { bad, money, HttpError } from './http.js';
import * as QB from './quickbooks.js';
import { assertValid } from './projectApi.js';
import { suggestProject, readLines, splitByTrade, spreadPayment, matchTrade, isRetainageBill } from '../src/lib/qbmatch.ts';
import { retainageWeights } from './billingApi.js';
import { retainageOn } from '../src/lib/costing.ts';
import { todayEastern } from '../src/lib/estimating.ts';

const STATE = 'qbo_sync';
const getState = async () => (await q(`SELECT value FROM app_settings WHERE key=$1`, [STATE]))[0]?.value ?? {};
const putState = (v) => q(`INSERT INTO app_settings(key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=$2, updated_at=now()`, [STATE, v]);
// What the person chose: invoices dated before startDate are never read, and confident matches may import by themselves.
export async function getSettings() { const s = await getState(); return { startDate: s.startDate || todayEastern().slice(0, 4) + '-01-01', autoImport: s.autoImport !== false }; }
export async function saveSettings(b) {
  const cur = await getState(), next = { ...cur };
  if (b.startDate !== undefined) { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.startDate))) throw bad('Choose a start date.'); if (b.startDate !== (cur.startDate || null)) { next.startDate = b.startDate; next.since = null; } }   // a new date means reading again from that date
  if (b.autoImport !== undefined) next.autoImport = !!b.autoImport;
  await putState(next); return getSettings();
}
const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
const lit = (iso) => String(iso).replace(/[^0-9T:.+\-Z]/g, '');   // only ever our own timestamp goes into a query

// What an invoice looks like, boiled down to what matters for billing: number, date, total and every line. Two invoices with the same
// signature bill the same thing.
const sigOf = (r) => crypto.createHash('sha1').update(JSON.stringify([r.doc_number ?? null, String(r.txn_date ?? '').slice(0, 10), Number(r.total).toFixed(2), (r.lines || []).map((l) => [l.itemName ?? '', l.description ?? '', Number(l.amount || 0).toFixed(2), !!l.retainage])])).digest('hex');
// The parts of a QuickBooks invoice we keep, in column order (used for a new row and to refresh a waiting one).
const staged = (inv) => { const lines = readLines(inv.Line), total = Math.round(Number(inv.TotalAmt) * 100) / 100;
  return { total, lines, memo: [inv.PrivateNote, inv.CustomerMemo?.value].filter(Boolean).join(' ').slice(0, 500) || null, number: inv.DocNumber ?? null, txn: date(inv.TxnDate), due: date(inv.DueDate), balance: inv.Balance != null ? Number(inv.Balance) : null,
    customerId: inv.CustomerRef?.value ?? null, customer: inv.CustomerRef?.name ?? null, updated: inv.MetaData?.LastUpdatedTime ?? null }; };
// Reads one invoice from QuickBooks again and stores how it looks now (its status and project are left alone). Returns false when QuickBooks cannot be reached.
async function refreshOne(qbId) {
  try {
    const r = await QB.query(`select * from Invoice where Id = '${String(qbId).replace(/[^0-9]/g, '')}'`), inv = (r?.QueryResponse?.Invoice ?? []).find((x) => String(x.Id) === String(qbId)); if (!inv) return false;
    const v = staged(inv); if (!Number.isFinite(v.total)) return false;
    await q(`UPDATE qb_invoices SET doc_number=$2, txn_date=$3, due_date=$4, total=$5, balance=$6, customer_id=$7, customer_name=$8, memo=$9, lines=$10, qb_updated=$11, synced_at=now() WHERE qb_id=$1`, [String(qbId), v.number, v.txn, v.due, v.total, v.balance, v.customerId, v.customer, v.memo, JSON.stringify(v.lines), v.updated]);
    return true;
  } catch { return false; }
}
export async function pages(entity, since, startDate) {
  const out = []; const conds = [`TxnDate >= '${lit(startDate)}'`]; if (since) conds.push(`MetaData.LastUpdatedTime >= '${lit(since)}'`); const where = ' where ' + conds.join(' and ');
  for (let start = 1; start < 5000; start += 100) {
    let r; try { r = await QB.query(`select * from ${entity}${where} orderby MetaData.LastUpdatedTime startposition ${start} maxresults 100`); } catch (e) { throw e instanceof HttpError ? new HttpError(e.status, `Reading ${entity}s: ${e.message}`) : e; }
    const rows = r?.QueryResponse?.[entity] ?? []; out.push(...rows); if (rows.length < 100) break;
  }
  return out;
}
const projectsForMatching = async () => (await q(`SELECT p.id, p.name, g.name AS gc, p.ref_code AS "refCode", p.proposal_id AS "proposalId" FROM projects p JOIN gcs g ON g.id=p.gc_id`));

// Pulls what changed since the last sync (everything the first time). Safe to run as often as wanted.
let syncing = null;
export function sync() { return (syncing ||= doSync().finally(() => { syncing = null; })); }
async function doSync() {
  await healOrphans();
  const st = await getState(), cfg = await getSettings(), started = new Date().toISOString(), since = st.since ? new Date(Date.parse(st.since) - 5 * 60000).toISOString() : null;   // a small overlap so nothing slips between runs
  const [invoices, payments] = await Promise.all([pages('Invoice', since, cfg.startDate), pages('Payment', since, cfg.startDate)]);
  const projects = await projectsForMatching(); let added = 0, changed = 0, paymentsNew = 0, autoPaid = 0;
  const maps = new Map((await q('SELECT m.qb_customer_id, m.project_id FROM qb_customer_map m JOIN projects p ON p.id=m.project_id')).map((m) => [m.qb_customer_id, m.project_id]));
  for (const inv of invoices) {
    const lines = readLines(inv.Line), total = Math.round(Number(inv.TotalAmt) * 100) / 100; if (!Number.isFinite(total)) continue;
    const memo = [inv.PrivateNote, inv.CustomerMemo?.value].filter(Boolean).join(' ').slice(0, 500) || null;
    const sug = maps.get(inv.CustomerRef?.value) ? { projectId: maps.get(inv.CustomerRef.value), how: 'remembered for this QuickBooks customer', confident: true } : suggestProject({ docNumber: inv.DocNumber, customerName: inv.CustomerRef?.name, memo, lines }, projects);
    const [cur] = await q('SELECT id, status, imported_total, imported_sig FROM qb_invoices WHERE qb_id=$1', [String(inv.Id)]);
    const vals = [String(inv.Id), inv.DocNumber ?? null, date(inv.TxnDate), date(inv.DueDate), total, inv.Balance != null ? Number(inv.Balance) : null, inv.CustomerRef?.value ?? null, inv.CustomerRef?.name ?? null, memo, JSON.stringify(lines), inv.MetaData?.LastUpdatedTime ?? null, sug?.projectId ?? null, sug?.how ?? null, !!sug?.confident];
    if (!cur) { await q(`INSERT INTO qb_invoices(qb_id,doc_number,txn_date,due_date,total,balance,customer_id,customer_name,memo,lines,qb_updated,suggested_project_id,suggested_by,confident,project_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$12)`, vals); added++; }
    else if (cur.status === 'Imported' || cur.status === 'Changed') {
      // already in Job Costing: the project is never rewritten behind anyone's back. The latest copy from QuickBooks is kept here, and a change
      // to the total or to the lines is flagged so a person can bring it in with "Update From QuickBooks".
      const now = sigOf({ doc_number: vals[1], txn_date: vals[2], total, lines }), totalMoved = Math.abs(Number(cur.imported_total) - total) > 0.005, moved = totalMoved || (!!cur.imported_sig && cur.imported_sig !== now);
      const msg = !moved ? null : totalMoved ? `The total in QuickBooks is now ${total.toFixed(2)}; it was ${Number(cur.imported_total).toFixed(2)} when imported. The project was not changed. Press Update From QuickBooks to bring the change in.` : 'This invoice was changed in QuickBooks after it was imported (same total, different lines, date or number). The project was not changed. Press Update From QuickBooks to bring the change in.';
      await q(`UPDATE qb_invoices SET doc_number=$2,txn_date=$3,due_date=$4,total=$5,balance=$6,customer_id=$7,customer_name=$8,memo=$9,lines=$10,qb_updated=$11, synced_at=now(), status=$12, message=$13, imported_sig=COALESCE(imported_sig, $14) WHERE id=$1`, [cur.id, ...vals.slice(1, 11), moved ? 'Changed' : 'Imported', msg, moved ? null : now]); if (moved) changed++;
    } else await q(`UPDATE qb_invoices SET doc_number=$2,txn_date=$3,due_date=$4,total=$5,balance=$6,customer_id=$7,customer_name=$8,memo=$9,lines=$10,qb_updated=$11,suggested_project_id=$12,suggested_by=$13,confident=$14,synced_at=now(), project_id=COALESCE(project_id,$12) WHERE id=$1`, [cur.id, ...vals.slice(1)]);
  }
  for (const p of payments) {
    for (const ln of p.Line || []) for (const lt of ln.LinkedTxn || []) {
      if (lt.TxnType !== 'Invoice') continue; const amt = Math.round(Number(ln.Amount) * 100) / 100, d = date(p.TxnDate); if (!(amt > 0) || !d) continue;
      const r = await q(`INSERT INTO qb_payments(qb_id,invoice_qb_id,paid_date,amount) VALUES ($1,$2,$3,$4) ON CONFLICT (qb_id, invoice_qb_id) DO UPDATE SET paid_date=$3, amount=$4 WHERE qb_payments.imported = false RETURNING id`, [String(p.Id), String(lt.TxnId), d, amt]); paymentsNew += r.length;
    }
  }
  for (const inv of await q(`SELECT id FROM qb_invoices WHERE status IN ('Imported','Changed')`)) { try { autoPaid += await importPayments(inv.id); } catch (e) { await q(`UPDATE qb_invoices SET message=$2 WHERE id=$1`, [inv.id, 'A payment from QuickBooks could not be added: ' + String(e.message || e).slice(0, 400)]); } }   // shown on the invoice; the rest carry on
  // confident matches go in without anyone: the project is clear and every line either has a trade or is spread over the whole project
  let auto = 0, needLook = 0;
  if (cfg.autoImport) for (const c of await q(`SELECT id, project_id FROM qb_invoices WHERE status='New' AND confident AND NOT hold AND project_id IS NOT NULL AND project_id = suggested_project_id ORDER BY txn_date`)) {
    try { await autoImport(c.id, c.project_id); auto++; }
    catch (e) { needLook++; await q(`UPDATE qb_invoices SET message=$2 WHERE id=$1`, [c.id, 'Not imported automatically: ' + String(e.message || e).slice(0, 400)]); }
  }
  await putState({ ...(await getState()), since: started, lastRun: started, added, changed, payments: paymentsNew, autoPaid, auto, needLook, invoicesSeen: invoices.length, paymentsSeen: payments.length });
  return { added, changed, payments: paymentsNew, autoPaid, auto, needLook, invoicesSeen: invoices.length };
}

export async function lastSync() { const s = await getState(); return s.lastRun ? { at: s.lastRun, added: s.added, changed: s.changed, payments: s.payments, autoPaid: s.autoPaid, auto: s.auto ?? 0, needLook: s.needLook ?? 0, invoicesSeen: s.invoicesSeen } : null; }
export async function counts() {
  const { startDate } = await getSettings();
  const r = await q(`SELECT status, count(*) FILTER (WHERE status <> 'New' OR txn_date IS NULL OR txn_date >= $1)::int n FROM qb_invoices GROUP BY 1`, [startDate]);
  return Object.fromEntries(r.filter((x) => x.n).map((x) => [x.status, x.n]));
}
// Everything still New that nothing matched to a project, in one step (they can be restored one by one).
export async function ignoreUnmatched() {
  const { startDate } = await getSettings();
  const r = await q(`UPDATE qb_invoices SET status='Ignored' WHERE status='New' AND project_id IS NULL AND suggested_project_id IS NULL AND (txn_date IS NULL OR txn_date >= $1) RETURNING id`, [startDate]);
  return { ignored: r.length };
}
// Staged invoices that look like they belong to this project (for its Progress Billing tab).
export async function projectSuggestions(projectId) {
  const rows = await q(`SELECT id, doc_number, txn_date, total, customer_name, suggested_by, message FROM qb_invoices WHERE status='New' AND (suggested_project_id=$1 OR project_id=$1) ORDER BY txn_date DESC LIMIT 20`, [projectId]);
  return rows.map((r) => ({ id: r.id, number: r.doc_number, date: r.txn_date, total: Number(r.total), customer: r.customer_name, why: r.suggested_by, message: r.message }));
}

export async function list(status = 'New', search = '') {
  await healOrphans();
  if (!['New', 'Imported', 'Ignored', 'Changed', 'All'].includes(status)) throw bad('Unknown status.');
  const { startDate } = await getSettings(), params = [], where = [];
  if (status !== 'All') { params.push(status); where.push(`i.status=$${params.length}`); }
  if (status === 'New') { params.push(startDate); where.push(`(i.txn_date IS NULL OR i.txn_date >= $${params.length})`); }   // older ones stay out of the way
  if (search.trim()) { params.push('%' + search.trim().toLowerCase().replace(/[%_]/g, '') + '%'); where.push(`(lower(coalesce(i.doc_number,'')) LIKE $${params.length} OR lower(coalesce(i.customer_name,'')) LIKE $${params.length} OR lower(coalesce(i.memo,'')) LIKE $${params.length})`); }
  const rows = await q(`SELECT i.*, p.name AS project_name, s.name AS suggested_name FROM qb_invoices i LEFT JOIN projects p ON p.id=i.project_id LEFT JOIN projects s ON s.id=i.suggested_project_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY i.txn_date DESC NULLS LAST, i.doc_number LIMIT 300`, params);
  const pays = rows.length ? await q('SELECT * FROM qb_payments WHERE invoice_qb_id = ANY($1::text[]) ORDER BY paid_date', [rows.map((r) => r.qb_id)]) : [];
  return rows.map((r) => ({ id: r.id, qbId: r.qb_id, number: r.doc_number, date: r.txn_date, dueDate: r.due_date, total: Number(r.total), balance: r.balance === null ? null : Number(r.balance), customer: r.customer_name, memo: r.memo, lines: r.lines, status: r.status, message: r.message,
    projectId: r.project_id, project: r.project_name, suggestedProjectId: r.suggested_project_id, suggestedBy: r.suggested_by, confident: r.confident, importedAt: r.imported_at,
    payments: pays.filter((p) => p.invoice_qb_id === r.qb_id).map((p) => ({ id: p.qb_id, date: p.paid_date, amount: Number(p.amount), imported: p.imported })) }));
}

// Project data the review screen needs: its trades and default retainage.
export async function projectInfo(projectId) {
  const [p] = await q('SELECT id, name, retainage_pct FROM projects WHERE id=$1', [projectId]); if (!p) throw new HttpError(404, 'Project not found.');
  const trades = await q(`SELECT pt.id, t.name, pt.description, (pt.original_amount + COALESCE((SELECT SUM(amount) FROM change_orders WHERE project_trade_id=pt.id AND status='Approved'),0))::float8 AS contract,
      GREATEST(0, pt.original_amount + COALESCE((SELECT SUM(amount) FROM change_orders WHERE project_trade_id=pt.id AND status='Approved'),0) - COALESCE((SELECT SUM(amount) FROM client_invoices WHERE project_trade_id=pt.id AND NOT is_retainage),0))::float8 AS room
    FROM project_trades pt JOIN trades t ON t.id=pt.trade_id WHERE pt.project_id=$1 ORDER BY t.sort, t.name`, [projectId]);
  return { id: p.id, name: p.name, retainagePct: Number(p.retainage_pct), trades };
}
// A first guess of the trade for each line, for the review screen.
export async function guessTrades(invoiceId, projectId) {
  const [inv] = await q('SELECT lines, total FROM qb_invoices WHERE id=$1', [invoiceId]); if (!inv) throw new HttpError(404, 'Invoice not found.');
  const info = await projectInfo(projectId);
  const trades = (await q('SELECT t.id, t.name FROM trades t JOIN project_trades pt ON pt.trade_id=t.id WHERE pt.project_id=$1', [projectId]));
  const byTradeId = new Map((await q('SELECT id, trade_id FROM project_trades WHERE project_id=$1', [projectId])).map((x) => [x.trade_id, x.id]));
  const guess = inv.lines.map((l) => { const t = l.retainage ? null : matchTrade(trades, l.itemName, l.description) ?? (info.trades.length === 1 ? trades[0]?.id : null); return t ? byTradeId.get(t) ?? null : null; });
  // retainage: the invoice's own retainage line if it has one; otherwise what the project's percent says the GC is holding back on it
  const hasRetainageLine = inv.lines.some((l) => l.retainage), retainageInvoice = isRetainageBill(inv.lines);
  return { project: info, guess, hasRetainageLine, retainageInvoice, suggestedRetainage: hasRetainageLine || retainageInvoice ? 0 : retainageOn(Number(inv.total), info.retainagePct) };
}

export async function setProject(invoiceId, projectId) {
  if (projectId) await projectInfo(projectId);
  const r = await q(`UPDATE qb_invoices SET project_id=$2 WHERE id=$1 AND status IN ('New','Ignored') RETURNING id`, [invoiceId, projectId || null]); if (!r.length) throw new HttpError(409, 'That invoice is already imported or was not found.');
}
export async function ignore(invoiceId, on = true) {
  const r = await q(`UPDATE qb_invoices SET status=$2 WHERE id=$1 AND status IN ${on ? "('New')" : "('Ignored')"} RETURNING id`, [invoiceId, on ? 'Ignored' : 'New']); if (!r.length) throw new HttpError(409, 'That invoice cannot be changed.');
}

// An imported invoice whose billing was removed from the project by hand is not "imported" any more: it goes back to the review list, with
// how it looks in QuickBooks now, and waits for a person (it is never put back automatically).
async function healOrphans() {
  const rows = await q(`UPDATE qb_invoices i SET status='New', hold=true, imported_at=NULL, imported_total=NULL, imported_sig=NULL, message='Its invoice was removed from the project, so it is back here to review and import again.'
    WHERE i.status IN ('Imported','Changed') AND NOT EXISTS (SELECT 1 FROM client_invoices ci WHERE ci.qb_invoice_id=i.qb_id) RETURNING i.qb_id`);
  if (!rows.length) return 0;
  const ids = rows.map((r) => r.qb_id);
  await q(`UPDATE qb_payments SET imported=false WHERE invoice_qb_id = ANY($1::text[])`, [ids]);   // its payments come back with it
  for (const id of ids) await refreshOne(id);
  return rows.length;
}
// "Update From QuickBooks": an invoice that was imported and then changed in QuickBooks. Its billing is taken off the project (the QuickBooks
// payments on it come back when it is imported again), the invoice is read from QuickBooks again, and it returns to the review list.
export async function reopen(invoiceId) {
  const out = await tx(async (t) => {
    const [inv] = await t('SELECT * FROM qb_invoices WHERE id=$1 FOR UPDATE', [invoiceId]); if (!inv) throw new HttpError(404, 'Invoice not found.');
    if (!['Imported', 'Changed'].includes(inv.status)) throw new HttpError(409, 'Only an imported invoice can be updated. This one is already waiting in the review list.');
    if (inv.project_id) await lockProjects(t, [inv.project_id]);
    const rows = await t('SELECT id, project_id FROM client_invoices WHERE qb_invoice_id=$1', [inv.qb_id]), ids = rows.map((r) => r.id);
    const [{ n }] = await t(`SELECT count(*)::int AS n FROM client_payments WHERE client_invoice_id = ANY($1::uuid[]) AND qb_payment_id IS NULL`, [ids]);
    if (n) throw new HttpError(409, `This invoice has ${n} payment${n === 1 ? '' : 's'} entered by hand on the project (not from QuickBooks). Remove ${n === 1 ? 'it' : 'them'} on the project's Progress Billing tab first, so nothing entered by hand is lost, then update again.`);
    await t(`UPDATE invoice_schedule SET status='Tentative', client_invoice_id=NULL WHERE client_invoice_id = ANY($1::uuid[])`, [ids]);
    // an invoice a pay application made belongs to the application: it stays on the project and is only untied from QuickBooks (its
    // QuickBooks payments come off, and return when the invoice is matched again)
    await t(`DELETE FROM client_payments WHERE qb_payment_id IS NOT NULL AND client_invoice_id IN (SELECT id FROM client_invoices WHERE id = ANY($1::uuid[]) AND pay_application_id IS NOT NULL)`, [ids]);
    await t('UPDATE client_invoices SET qb_invoice_id=NULL WHERE id = ANY($1::uuid[]) AND pay_application_id IS NOT NULL', [ids]);
    await t('DELETE FROM client_invoices WHERE id = ANY($1::uuid[]) AND pay_application_id IS NULL', [ids]);   // their payments go with them
    await t('UPDATE qb_payments SET imported=false WHERE invoice_qb_id=$1', [inv.qb_id]);                        // and are applied again at the next import
    await t(`UPDATE qb_invoices SET status='New', hold=true, imported_at=NULL, imported_total=NULL, imported_sig=NULL, message='Taken off the project to be updated. Review it and import it again.' WHERE id=$1`, [invoiceId]);
    for (const pid of new Set(rows.map((r) => r.project_id))) await assertValid(t, pid);
    return { qbId: inv.qb_id, removed: ids.length };
  });
  const fresh = await refreshOne(out.qbId);
  if (!fresh) await q(`UPDATE qb_invoices SET message='Taken off the project to be updated. QuickBooks could not be reached just now, so this still shows the invoice as it was; press Sync Now before importing it again.' WHERE id=$1`, [invoiceId]);
  return { id: invoiceId, removed: out.removed, refreshed: fresh };
}

// Creates the billing: one invoice row per trade, payments spread across them. All or nothing, and the billing rules must still hold.
export async function importInvoice(invoiceId, b) {
  const res = await tx(async (t) => {
    const [inv] = await t('SELECT * FROM qb_invoices WHERE id=$1 FOR UPDATE', [invoiceId]); if (!inv) throw new HttpError(404, 'Invoice not found.');
    if (inv.status === 'Imported' || inv.status === 'Changed') throw new HttpError(409, 'This invoice was already imported.');
    const projectId = b.projectId || inv.project_id; if (!projectId) throw bad('Choose the project first.');
    const [proj] = await t('SELECT id, retainage_pct FROM projects WHERE id=$1', [projectId]); if (!proj) throw bad('Project not found.');
    // The project's lock comes before anything is read about its invoices, so a pay application being submitted or reopened at the same
    // moment is either finished or not started when the checks below look (the QuickBooks invoice first, then the project, as in reopen).
    await lockProjects(t, [projectId]);
    const lines = inv.lines, ptIds = new Set((await t('SELECT id FROM project_trades WHERE project_id=$1', [projectId])).map((x) => x.id));
    const weights = new Map((await t(`SELECT pt.id, (pt.original_amount + COALESCE((SELECT SUM(amount) FROM change_orders WHERE project_trade_id=pt.id AND status='Approved'),0))::float8 AS w FROM project_trades pt WHERE pt.project_id=$1`, [projectId])).map((x) => [x.id, x.w]));
    // Broken out by hand: whatever the QuickBooks lines say ("Pay App 3" alone, or items that do not follow the trades), the work on
    // the invoice is typed in by trade and must add up to it. The invoice's own retainage line, if it has one, is still used as it is.
    const manual = Array.isArray(b.manual) ? b.manual.filter((x) => x && Number(x.amount) !== 0).map((x) => { const n = Number(x.amount); if (!Number.isFinite(n)) throw bad('Type an amount for each trade.'); if (!ptIds.has(x.projectTradeId)) throw bad('An amount is set to a trade that is not on that project.'); return { projectTradeId: x.projectTradeId, amount: Math.round(n * 100) / 100 }; }) : null;
    if (manual && !manual.length) throw bad('Type the amount for at least one trade.');
    if (manual && new Set(manual.map((x) => x.projectTradeId)).size !== manual.length) throw bad('Each trade can be typed in only once.');
    const work = manual ? [...lines.filter((l) => l.retainage), { description: 'Broken out by hand', itemName: '', amount: lines.filter((l) => !l.retainage).reduce((n, l) => n + Math.round(Number(l.amount) * 100), 0) / 100 }] : lines;
    const assign = Array.isArray(b.lines) ? b.lines : [];
    // a line goes to one trade, is spread over every trade of the project by contract amount, or is split by hand (amounts must add up to the line)
    const assignOf = (i) => {
      const a = assign.find((x) => Number(x.index) === i); if (!a) return null;
      if (a.spread) return { spread: true };
      if (Array.isArray(a.split)) return { split: a.split.filter((x) => Number(x.amount) !== 0).map((x) => { if (!ptIds.has(x.projectTradeId)) throw bad('A split is set to a trade that is not on that project.'); return { projectTradeId: x.projectTradeId, amount: Math.round(Number(x.amount) * 100) / 100 }; }) };
      if (a.projectTradeId) { if (!ptIds.has(a.projectTradeId)) throw bad('A line is set to a trade that is not on that project.'); return a.projectTradeId; }
      return null;
    };
    const number = String(inv.doc_number || 'QB-' + inv.qb_id).slice(0, 60), d = inv.txn_date || new Date().toISOString().slice(0, 10), due = inv.due_date && inv.due_date >= d ? inv.due_date : null;
    const fmt = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    // A pay application already made this invoice on the project. An invoice it made with the same number is the same invoice: the
    // QuickBooks invoice is tied to those rows and its payments go on them, and nothing is added, so it is never counted twice. The
    // amounts must agree to the cent; when they do not, nothing is imported and a person decides. An invoice a pay application made
    // for exactly this amount under another number is most likely the same one too, so a person is asked before it goes in as a second invoice.
    const cents = (n) => Math.round(Number(n) * 100);
    const fromApps = await t(`SELECT ci.id, ci.number, (ci.amount - ci.retainage_held)::float8 AS amount, pa.number AS app FROM client_invoices ci JOIN pay_applications pa ON pa.id=ci.pay_application_id
      WHERE ci.project_id=$1 AND ci.qb_invoice_id IS NULL ORDER BY ci.id`, [projectId]);
    const same = fromApps.filter((r) => r.number.trim().toLowerCase() === number.trim().toLowerCase());
    if (same.length) {
      const have = same.reduce((n, r) => n + cents(r.amount), 0);
      if (have !== cents(inv.total)) throw new HttpError(409, `Not imported. Pay Application ${same[0].app} on this project already made invoice ${number} for ${fmt(have / 100)}, and QuickBooks shows it as ${fmt(inv.total)}. It was not added a second time. Make the invoice in QuickBooks match the pay application and press Sync Now, or have the owner reopen the pay application and correct it.`);
      await handPaid(t, inv.qb_id, same.map((r) => r.id), `Not matched. Invoice ${number} of Pay Application ${same[0].app}`, 'then import it again');
      const tied = await t('UPDATE client_invoices SET qb_invoice_id=$2 WHERE id = ANY($1::uuid[]) AND pay_application_id IS NOT NULL AND qb_invoice_id IS NULL RETURNING id', [same.map((r) => r.id), inv.qb_id]);
      if (tied.length !== same.length) throw new HttpError(409, 'The pay application changed just now. Try again.');
      await t(`UPDATE qb_invoices SET status='Imported', project_id=$2, imported_at=now(), imported_total=$3, imported_sig=$4, hold=false, message=$5 WHERE id=$1`, [invoiceId, projectId, inv.total, sigOf(inv), `Matched to Pay Application ${same[0].app} on the project (same invoice number and amount). Nothing was added to the billing.`]);
      if (inv.customer_id) await t(`INSERT INTO qb_customer_map(qb_customer_id,customer_name,project_id) VALUES ($1,$2,$3) ON CONFLICT (qb_customer_id) DO UPDATE SET project_id=$3, customer_name=$2`, [inv.customer_id, inv.customer_name, projectId]);
      await applyPayments(t, inv.qb_id, same.map((r) => ({ id: r.id, amount: r.amount })));
      await assertValid(t, projectId);
      return { projectId, invoices: 0, matched: same.length, payApplication: same[0].app, scheduled: false };
    }
    if (!b.separateInvoice) {
      const byNumber = new Map(); for (const r of fromApps) { const g = byNumber.get(r.number) ?? byNumber.set(r.number, { app: r.app, cents: 0 }).get(r.number); g.cents += cents(r.amount); }
      const twin = [...byNumber.entries()].find(([, g]) => g.cents === cents(inv.total));
      if (twin) throw new HttpError(409, `Not imported. This QuickBooks invoice (${number}, ${fmt(inv.total)}) may be the same invoice as Pay Application ${twin[1].app}, which made invoice ${twin[0]} for the same amount on this project. If it is the same, give it the number ${twin[0]} in QuickBooks and press Sync Now, so it is not counted twice. If it is another invoice, press Review And Import and confirm it is separate.`);
    }
    const rowIds = [];
    if (b.retainageInvoice === undefined ? isRetainageBill(lines) : !!b.retainageInvoice) {
      // The invoice for retainage held back earlier. It is not new work: it is shared over the trades by the retainage each still has held.
      const w = await retainageWeights(t, projectId); if (!w.length) throw bad('This project has no trades yet. Add them first.');
      const parts = spreadPayment(Number(inv.total), w.map((x) => x.weight));
      for (let i = 0; i < w.length; i++) if (parts[i] > 0) { const [row] = await t(`INSERT INTO client_invoices(project_id,project_trade_id,number,invoice_date,due_date,amount,retainage_held,qb_invoice_id,is_retainage,net_basis) VALUES ($1,$2,$3,$4,$5,$6,0,$7,true,true) RETURNING id`, [projectId, w[i].ptId, number, d, due, parts[i], inv.qb_id]); rowIds.push({ id: row.id, amount: parts[i] }); }
      if (!rowIds.length) throw bad('There is nothing to bill on this invoice.');
    } else {
      // Retainage. An invoice with its own retainage line shows the work and what is held back, so it is used as it is. Otherwise the invoice
      // is what will be paid, and the retainage the GC holds back is logged on top of it: the amount typed in, or the project's percent.
      const ownLine = lines.some((l) => l.retainage), typed = !(b.retainageHeld === undefined || b.retainageHeld === '' || b.retainageHeld === null);
      const logged = ownLine ? null : typed ? money(b.retainageHeld, 'Retainage held') : b.retainageHeld === undefined ? retainageOn(Number(inv.total), Number(proj.retainage_pct)) : 0;
      const { splits, unassigned, badSplit } = splitByTrade(work, manual ? (i) => (work[i].retainage ? null : { split: manual }) : assignOf, 0, logged, weights);
      if (manual && badSplit.length) { const typed = manual.reduce((n, x) => n + Math.round(x.amount * 100), 0) / 100, want = work[work.length - 1].amount; throw bad(`The amounts you broke out add up to ${fmt(typed)}, but the invoice bills ${fmt(want)}. ${typed < want ? `${fmt(want - typed)} is still to assign.` : `That is ${fmt(typed - want)} too much.`}`); }
      if (badSplit.length) throw bad(`The amounts you split must add up to the line: ${badSplit.slice(0, 3).map((i) => lines[i].description || lines[i].itemName || 'line ' + (i + 1)).join('; ')}`);
      if (unassigned.length) throw bad(`Choose a trade for: ${unassigned.slice(0, 3).map((i) => lines[i].description || lines[i].itemName || 'line ' + (i + 1)).join('; ')}${unassigned.length > 3 ? '…' : ''}`);
      if (!splits.length) throw bad('There is nothing to bill on this invoice.');
      // work billed for each trade: the lines themselves when the invoice has a retainage line, otherwise the lines plus the retainage logged
      const rows = splits.map((sp) => ({ projectTradeId: sp.projectTradeId, retainage: sp.retainage, amount: ownLine ? sp.amount : Math.round((sp.amount + sp.retainage) * 100) / 100, invoice: ownLine ? Math.round((sp.amount - sp.retainage) * 100) / 100 : sp.amount }));
      // Say it plainly when a trade has no room left, with the numbers, before the general billing rule has to refuse it.
      for (const sp of rows) {
        const [r] = await t(`SELECT t.name, pt.original_amount::float8 AS orig,
            COALESCE((SELECT SUM(amount) FROM change_orders WHERE project_trade_id=pt.id AND status='Approved'),0)::float8 AS cos,
            COALESCE((SELECT SUM(amount) FROM client_invoices WHERE project_trade_id=pt.id AND NOT is_retainage),0)::float8 AS billed
          FROM project_trades pt JOIN trades t ON t.id=pt.trade_id WHERE pt.id=$1`, [sp.projectTradeId]);
        const contract = r.orig + r.cos;
        if (r.billed + sp.amount > contract + 0.005) throw bad(`Not imported. ${r.name}: this invoice bills ${fmt(sp.amount)}${!ownLine && sp.retainage > 0 ? ` (${fmt(sp.invoice)} on the invoice plus ${fmt(sp.retainage)} retainage held back at ${Number(proj.retainage_pct)}%)` : ''}, but the trade's contract is ${fmt(contract)} and ${fmt(r.billed)} is already billed (room left: ${fmt(Math.max(0, contract - r.billed))}). Raise the trade's contract amount on the project (Projects, the project, Trade Overview), or choose a different trade for those lines.${!ownLine && sp.retainage > 0 ? ' If the GC holds no retainage on this job, set GC retainage % to 0 on the project.' : ''}`);
      }
      for (const sp of rows) {
        if (!(sp.invoice > 0)) throw bad('A trade on this invoice nets to zero or less. Check the lines.');
        const [row] = await t(`INSERT INTO client_invoices(project_id,project_trade_id,number,invoice_date,due_date,amount,retainage_held,qb_invoice_id,net_basis) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true) RETURNING id`, [projectId, sp.projectTradeId, number, d, due, sp.amount, sp.retainage, inv.qb_id]); rowIds.push({ id: row.id, amount: sp.invoice });
      }
    }
    await t(`UPDATE qb_invoices SET status='Imported', project_id=$2, imported_at=now(), imported_total=$3, imported_sig=$4, hold=false, message=NULL WHERE id=$1`, [invoiceId, projectId, inv.total, sigOf(inv)]);
    if (inv.customer_id) await t(`INSERT INTO qb_customer_map(qb_customer_id,customer_name,project_id) VALUES ($1,$2,$3) ON CONFLICT (qb_customer_id) DO UPDATE SET project_id=$3, customer_name=$2`, [inv.customer_id, inv.customer_name, projectId]);
    // the contract's schedule: a tentative line for exactly this amount is now invoiced
    const [sch] = await t(`SELECT id FROM invoice_schedule WHERE project_id=$1 AND status='Tentative' AND amount IS NOT NULL AND abs(amount-$2)<0.005 ORDER BY seq LIMIT 1`, [projectId, inv.total]);
    if (sch) await t(`UPDATE invoice_schedule SET status='Invoiced', client_invoice_id=$2 WHERE id=$1`, [sch.id, rowIds[0].id]);
    await applyPayments(t, inv.qb_id, rowIds);
    await assertValid(t, projectId);   // billed cannot pass the contract; payments cannot pass the invoice
    return { projectId, invoices: rowIds.length, scheduled: !!sch };
  });
  return res;
}
// An invoice a pay application made may already carry payments typed in on Progress Billing (the unconditional lien waiver needs the
// payment recorded). The same money arriving from QuickBooks would be counted on top of them, or refused by the billing rule with a
// message nobody can act on. So nothing is applied while both are there: a person removes the hand-typed ones first.
async function handPaid(t, qbInvoiceId, rowIds, what, after) {
  if (!rowIds.length || !(await t('SELECT 1 FROM qb_payments WHERE invoice_qb_id=$1 AND NOT imported LIMIT 1', [qbInvoiceId])).length) return;
  const [{ n }] = await t(`SELECT count(*)::int AS n FROM client_payments WHERE client_invoice_id = ANY($1::uuid[]) AND qb_payment_id IS NULL AND kind='Payment'`, [rowIds]); if (!n) return;
  throw new HttpError(409, `${what} has ${n === 1 ? 'a payment' : n + ' payments'} entered by hand on the project, and QuickBooks has a payment for the same invoice. Remove the hand-entered payment${n === 1 ? '' : 's'} on the project's Progress Billing tab, so the QuickBooks payment is not counted on top, ${after}.`);
}
async function applyPayments(t, qbInvoiceId, rowIds) {
  let n = 0;
  const pays = await t(`SELECT * FROM qb_payments WHERE invoice_qb_id=$1 AND NOT imported ORDER BY paid_date FOR UPDATE`, [qbInvoiceId]);
  // A payout (recorded in December 2026 for the finished jobs that were paid in full) gives way to the real QuickBooks payment; whatever is
  // still open after it stays paid out. Nothing creates new payouts any more: this only serves the ones already there.
  const payout = pays.length && rowIds.length ? await t(`DELETE FROM client_payments WHERE client_invoice_id = ANY($1::uuid[]) AND qb_payment_id LIKE 'payout:%' RETURNING client_invoice_id, paid_date::text AS paid_date`, [rowIds.map((r) => r.id)]) : [];
  for (const p of pays) {
    const parts = spreadPayment(Number(p.amount), rowIds.map((r) => Number(r.amount)));
    for (let i = 0; i < rowIds.length; i++) if (parts[i] > 0) await t(`INSERT INTO client_payments(client_invoice_id,paid_date,amount,kind,qb_payment_id) VALUES ($1,$2,$3,'Payment',$4) ON CONFLICT DO NOTHING`, [rowIds[i].id, p.paid_date, parts[i], p.qb_id]);
    await t('UPDATE qb_payments SET imported=true WHERE id=$1', [p.id]); n++;
  }
  for (const po of payout) {
    const [o] = await t(`SELECT (ci.amount - ci.retainage_held - COALESCE((SELECT SUM(amount) FROM client_payments cp WHERE cp.client_invoice_id=ci.id AND cp.kind='Payment'),0))::float8 AS owed FROM client_invoices ci WHERE ci.id=$1`, [po.client_invoice_id]);
    if (o.owed > 0.004) await t(`INSERT INTO client_payments(client_invoice_id,paid_date,amount,kind,qb_payment_id) VALUES ($1,$2,$3,'Payment','payout:' || gen_random_uuid())`, [po.client_invoice_id, po.paid_date, Math.round(o.owed * 100) / 100]);
  }
  return n;
}
// Payments that show up later for an invoice already imported are added automatically (a payment is a fact, not a judgement).
export async function importPayments(invoiceId) {
  return tx(async (t) => {
    const [inv] = await t('SELECT qb_id, project_id FROM qb_invoices WHERE id=$1', [invoiceId]);
    if (inv.project_id) await lockProjects(t, [inv.project_id]);   // like every other payment writer, so two writers never both pass the billing check
    const rows = await t(`SELECT ci.id, ci.number, ci.pay_application_id, (ci.amount - ci.retainage_held)::float8 AS amount FROM client_invoices ci WHERE ci.qb_invoice_id=$1 AND ci.project_id=$2 ORDER BY ci.id`, [inv.qb_id, inv.project_id]);   // shared by what each row of the invoice asks for
    if (!rows.length) return 0;
    const fromApp = rows.filter((r) => r.pay_application_id); if (fromApp.length) await handPaid(t, inv.qb_id, fromApp.map((r) => r.id), `Invoice ${fromApp[0].number}, made by a pay application,`, 'and the QuickBooks payment is added at the next sync');
    const n = await applyPayments(t, inv.qb_id, rows); if (n) await assertValid(t, inv.project_id); return n;
  });
}

// A confident match imports itself: lines go to the trade they name, anything else is spread over the whole project by contract amount.
async function autoImport(invoiceId, projectId) {
  const { guess } = await guessTrades(invoiceId, projectId);
  const [inv] = await q('SELECT lines, suggested_by FROM qb_invoices WHERE id=$1', [invoiceId]);
  const lines = inv.lines.map((l, i) => (l.retainage ? null : guess[i] ? { index: i, projectTradeId: guess[i] } : { index: i, spread: true })).filter(Boolean);
  const done = await importInvoice(invoiceId, { projectId, lines });
  if (!done.payApplication) await q(`UPDATE qb_invoices SET message=$2 WHERE id=$1`, [invoiceId, `Imported automatically (matched by ${inv.suggested_by}).`]);   // tied to a pay application: the note already says so
}
