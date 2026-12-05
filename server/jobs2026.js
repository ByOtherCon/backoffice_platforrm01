// Finished 2026 jobs put on the platform for revenue tracking (Admin, Company, 2026 Jobs From QuickBooks). Each job in data/jobs2026.json
// becomes an inactive project with its trades and approved change orders; its QuickBooks invoices are imported through the normal
// QuickBooks import (their payments come with them), and billing that never went through QuickBooks (the Westwood Amazon pay apps, from
// the aging sheet) is entered as invoices and payments. Costs and subs are not part of it. Adding again only brings in what is still missing.
import { readFileSync } from 'node:fs';
import { q, tx, lockProjects } from './db.js';
import { HttpError } from './http.js';
import { createProject, assertValid } from './projectApi.js';
import { importInvoice } from './qbImport.js';

export const DATA = JSON.parse(readFileSync(new URL('./data/jobs2026.json', import.meta.url), 'utf8'));
const KEY = 'jobs2026_added';   // app_settings: job key -> project id
const r2 = (n) => Math.round(n * 100) / 100;
const norm = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const gcNorm = (s) => norm(s).replace(/\b(inc|llc|corp|corporation|co|company|the)\b/g, ' ').replace(/\s+/g, ' ').trim();
// names the trade may already have in the Trades list
const ALIASES = { painting: ['paint'], demolition: ['demo'], 'framing and drywall': ['framing', 'drywall', 'framing drywall', 'metal framing and drywall'], supervision: ['supervisor', 'project supervision'], cleaning: ['final clean', 'final cleaning', 'clean'], 'concrete cutting': ['concrete', 'concrete cut'], 'general contract': ['general', 'general contracting'] };

// Jobs already added, as long as the project is still on the platform (one deleted can be added again).
export async function addedMap() {
  const [row] = await q('SELECT value FROM app_settings WHERE key=$1', [KEY]), map = row?.value ?? {};
  const ids = Object.values(map); if (!ids.length) return {};
  const live = new Set((await q('SELECT id FROM projects WHERE id = ANY($1::uuid[])', [ids])).map((r) => r.id));
  return Object.fromEntries(Object.entries(map).filter(([, id]) => live.has(id)));
}

export async function list() {
  const added = await addedMap(), projects = await q('SELECT id, name FROM projects ORDER BY name');
  const nums = DATA.jobs.flatMap((j) => j.qb.map((x) => x.number));
  const rows = await q(`SELECT i.doc_number, i.status, i.project_id, i.total::float8 AS total, p.name AS project FROM qb_invoices i LEFT JOIN projects_all p ON p.id=i.project_id WHERE i.doc_number = ANY($1::text[])`, [nums]);
  const ids = Object.values(added), owedBy = new Map(ids.length ? (await q(`SELECT ci.project_id, SUM(GREATEST(0, ci.amount - ci.retainage_held - COALESCE((SELECT SUM(amount) FROM client_payments cp WHERE cp.client_invoice_id=ci.id AND cp.kind='Payment'),0)))::float8 AS owed
      FROM client_invoices ci WHERE ci.project_id = ANY($1::uuid[]) GROUP BY 1`, [ids])).map((r) => [r.project_id, r2(r.owed)]) : []);
  const jobs = DATA.jobs.map((j) => {
    const pid = added[j.key] ?? null;
    const qb = j.qb.map((x) => {
      const r = rows.filter((y) => y.doc_number === x.number).sort((a, b) => Math.abs(a.total - x.total) - Math.abs(b.total - x.total))[0];
      const imported = r && (r.status === 'Imported' || r.status === 'Changed');
      return { number: x.number, total: x.total, state: !r ? 'Not Synced' : imported && pid && r.project_id === pid ? 'In' : imported ? 'Elsewhere' : 'Waiting', project: imported && r.project_id !== pid ? r.project : null };
    });
    const existing = pid ? null : projects.find((p) => j.match.every((m) => norm(p.name).includes(norm(m))));
    return { key: j.key, name: j.name, gc: j.gc, client: j.client, note: j.note, contract: j.contract,
      qbCount: qb.length, qbIn: qb.filter((x) => x.state === 'In').length, qbBilled: r2(j.qb.reduce((n, x) => n + x.total, 0)), manualBilled: r2(j.manual.reduce((n, m) => n + m.amount, 0)), manualCount: j.manual.length,
      qbNotSynced: qb.filter((x) => x.state === 'Not Synced').map((x) => x.number), qbElsewhere: qb.filter((x) => x.state === 'Elsewhere').map((x) => ({ number: x.number, project: x.project })),
      paidInFull: !!j.paidInFull, owed: pid ? owedBy.get(pid) ?? 0 : null, projectId: pid, existing: existing ? { id: existing.id, name: existing.name } : null };
  });
  return { note: DATA.note, jobs, totalContract: r2(DATA.jobs.reduce((n, j) => n + j.contract, 0)) };
}

async function gcId(t, name) {
  const want = gcNorm(name), all = await t('SELECT id, name, archived FROM gcs ORDER BY archived, name');
  const hit = all.find((g) => gcNorm(g.name) === want) || all.find((g) => { const n = gcNorm(g.name); return n && (n.startsWith(want + ' ') || want.startsWith(n + ' ')); });
  if (hit) return hit.id;
  return (await t('INSERT INTO gcs(name) VALUES ($1) RETURNING id', [name]))[0].id;
}
async function findTrade(t, name) {
  const want = norm(name), names = [want, ...(ALIASES[want] ?? [])], all = await t('SELECT id, name, archived FROM trades ORDER BY archived, sort, name');
  for (const n of names) { const hit = all.find((x) => norm(x.name) === n); if (hit) return hit.id; }
  return null;
}
const tradeId = async (t, name) => (await findTrade(t, name)) ?? (await t('INSERT INTO trades(name,sort) VALUES ($1,(SELECT COALESCE(max(sort),0)+1 FROM trades)) RETURNING id', [name]))[0].id;

// The project, its trades, approved change orders, and the billing that did not go through QuickBooks. All or nothing.
async function create(j) {
  return tx(async (t) => {
    await t(`SELECT pg_advisory_xact_lock(hashtext('jobs2026'))`);   // two clicks never make two projects
    const [row] = await t('SELECT value FROM app_settings WHERE key=$1 FOR UPDATE', [KEY]), map = row?.value ?? {};
    if (map[j.key] && (await t('SELECT 1 FROM projects WHERE id=$1', [map[j.key]])).length) return { id: map[j.key], created: false };
    const trades = [];
    for (const [name, amount] of Object.entries(j.trades)) trades.push({ name, tradeId: await tradeId(t, name), amount });
    const { id } = await createProject({ name: j.name, client: j.client, address: j.address, gcId: await gcId(t, j.gc), retainagePct: 0, startDate: j.start, trades: trades.map((x) => ({ tradeId: x.tradeId, amount: x.amount })) }, t, { trusted: true });
    await t('UPDATE projects SET active=false WHERE id=$1', [id]);
    await t(`UPDATE project_ntos SET status='Not Required', notes='Finished 2026 job added for revenue tracking.' WHERE project_id=$1`, [id]);
    const pt = new Map((await t('SELECT id, trade_id FROM project_trades WHERE project_id=$1', [id])).map((r) => [trades.find((x) => x.tradeId === r.trade_id).name, r.id]));
    for (const c of j.changeOrders) await t(`INSERT INTO change_orders(project_id,project_trade_id,number,description,status,approved_date,amount) VALUES ($1,$2,$3,$4,'Approved',$5,$6)`, [id, pt.get(c.trade), c.number, c.description, c.date, c.amount]);
    const owed = [];
    for (const m of j.manual) {
      const [inv] = await t(`INSERT INTO client_invoices(project_id,project_trade_id,number,invoice_date,amount,retainage_held,net_basis) VALUES ($1,$2,$3,$4,$5,0,true) RETURNING id`, [id, pt.get(m.trade), m.number, m.date, m.amount]);
      let paid = 0;
      for (const p of m.payments) { await t(`INSERT INTO client_payments(client_invoice_id,paid_date,amount,kind) VALUES ($1,$2,$3,'Payment')`, [inv.id, p.date, p.amount]); paid += p.amount; }
      owed.push({ id: inv.id, left: r2(m.amount - paid) });
    }
    // a payment not tied to one pay app (e.g. the Westwood payment of Oct 19) pays the oldest open ones first
    for (const p of j.extraPayments) {
      let left = p.amount;
      for (const o of owed) { const take = r2(Math.min(left, o.left)); if (take <= 0) continue; await t(`INSERT INTO client_payments(client_invoice_id,paid_date,amount,kind) VALUES ($1,$2,$3,'Payment')`, [o.id, p.date, take]); o.left = r2(o.left - take); left = r2(left - take); if (left <= 0) break; }
    }
    await assertValid(t, id);
    await t(`INSERT INTO app_settings(key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=$2, updated_at=now()`, [KEY, { ...map, [j.key]: id }]);
    return { id, created: true };
  });
}

// The job's QuickBooks invoices, each through the normal import. One that cannot come in is reported and the others carry on.
async function importQb(j, projectId) {
  const pt = new Map((await q('SELECT pt.id, t.id AS trade_id FROM project_trades pt JOIN trades t ON t.id=pt.trade_id WHERE pt.project_id=$1', [projectId])).map((r) => [r.trade_id, r.id]));
  const ptOf = async (name) => { const id = pt.get(await findTrade(q, name)); if (!id) throw new Error(`the trade ${name} is not on the project`); return id; };
  const fmt = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  let imported = 0; const notes = [];
  for (const x of j.qb) {
    const rows = (await q('SELECT id, status, project_id, total::float8 AS total, lines FROM qb_invoices WHERE doc_number=$1', [x.number])).sort((a, b) => Math.abs(a.total - x.total) - Math.abs(b.total - x.total));
    const inv = rows[0];
    if (!inv) { notes.push(`Invoice ${x.number} is not in the QuickBooks list yet. Press Sync Now on the QuickBooks Invoices page, then press Add Missing here.`); continue; }
    if (inv.status === 'Imported' || inv.status === 'Changed') {
      if (inv.project_id !== projectId) notes.push(`Invoice ${x.number} was already imported to ${(await q('SELECT name FROM projects_all WHERE id=$1', [inv.project_id]))[0]?.name ?? 'another project'}, so it was left there.`);
      continue;
    }
    if (Math.abs(inv.total - x.total) > 0.005) { notes.push(`Invoice ${x.number} is ${fmt(inv.total)} in QuickBooks, not ${fmt(x.total)}, so it was not brought in. Import it by hand from the QuickBooks Invoices page${j.paidInFull ? ', then press Pay Out here' : ''}.`); continue; }
    try {
      const billable = inv.lines.map((l, i) => ({ l, i })).filter((y) => !y.l.retainage);
      let lines;
      if (x.split) {
        if (billable.length !== 1) throw new Error('it has more than one line now');
        const split = []; for (const [name, amount] of Object.entries(x.split)) split.push({ projectTradeId: await ptOf(name), amount });
        lines = [{ index: billable[0].i, split }];
      } else if (x.byLine) {
        if (billable.length !== x.byLine.length) throw new Error(`it has ${billable.length} lines, not ${x.byLine.length}`);
        lines = []; for (const [k, y] of billable.entries()) lines.push({ index: y.i, projectTradeId: await ptOf(x.byLine[k]) });
      } else { const id = await ptOf(x.trade); lines = billable.map((y) => ({ index: y.i, projectTradeId: id })); }
      // no retainage logged (these jobs are done), and the QuickBooks customer is not tied to this one job (a GC has many)
      await importInvoice(inv.id, { projectId, lines, retainageHeld: 0, retainageInvoice: false, rememberCustomer: false });
      imported++;
    } catch (e) { if (e.status === 409) continue;   // imported a moment ago (the same job added twice at once)
      notes.push(`Invoice ${x.number} was not brought in: ${e.message} Import it by hand from the QuickBooks Invoices page${j.paidInFull ? ', then press Pay Out here' : ''}.`); }
  }
  return { imported, notes };
}

// A job the GC paid out in full (the Westwood Amazons): whatever is still open on each of its invoices, QuickBooks or not, is recorded as
// paid, so the job is closed out without editing payments by hand.
async function payOut(j, projectId) {
  if (!j.paidInFull) return 0;
  return tx(async (t) => {
    await lockProjects(t, [projectId]);
    const open = await t(`SELECT ci.id, GREATEST(ci.invoice_date, $2::date)::text AS paid_date,
        (ci.amount - ci.retainage_held - COALESCE((SELECT SUM(amount) FROM client_payments cp WHERE cp.client_invoice_id=ci.id AND cp.kind='Payment'),0))::float8 AS owed
      FROM client_invoices ci WHERE ci.project_id=$1`, [projectId, j.paidInFull]);
    let n = 0;
    // marked as a payout, so a real QuickBooks payment that shows up later takes its place (qbImport applyPayments) instead of overpaying
    for (const o of open) if (o.owed > 0.004) { await t(`INSERT INTO client_payments(client_invoice_id,paid_date,amount,kind,qb_payment_id) VALUES ($1,$2,$3,'Payment','payout:' || gen_random_uuid())`, [o.id, o.paid_date, r2(o.owed)]); n++; }
    if (n) await assertValid(t, projectId);
    return n;
  });
}

export async function add(key) {
  const j = DATA.jobs.find((x) => x.key === key); if (!j) throw new HttpError(404, 'Job not found.');
  const { id, created } = await create(j);
  const { imported, notes } = await importQb(j, id);
  await payOut(j, id);
  return { projectId: id, created, imported, notes };
}
