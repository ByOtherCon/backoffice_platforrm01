// Past vendor bills for 2026 (Admin, Company, Past Vendor Bills), so Compliance shows what is owed to each vendor today. Each vendor in
// data/vendors2026.json is found in the Admin vendors list (or added there), and its bills go in as vendor invoices with what was paid:
// Sunbelt from its 12/01/26 statement, Home Depot from the account charges in the purchase history matched to the 11/05/26 statement,
// L&W and FBM from their account exports (both paid in full). Each bill goes to its job when that job is on the platform, otherwise
// to General. Bills already on the platform are never added twice. Adding again only brings in what is still missing.
import { readFileSync } from 'node:fs';
import { q, tx, lockProjects } from './db.js';
import { HttpError } from './http.js';
import { assertValid } from './projectApi.js';
import { DATA as JOBS, addedMap } from './jobs2026.js';

export const DATA = JSON.parse(readFileSync(new URL('./data/vendors2026.json', import.meta.url), 'utf8'));
const r2 = (n) => Math.round(n * 100) / 100;
const norm = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const refKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^0+/, '');
const day = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d || '').slice(0, 10));
const days = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
const open = (i) => r2(i.total - i.payments.reduce((n, p) => n + p.amount, 0));
const jobInfo = (key) => JOBS.jobs.find((j) => j.key === key) ?? DATA.jobs[key] ?? null;

// The vendor in the Admin list: the same name first, else one with a word from the data (Sunbelt Rentals Inc). Vendors saved as
// one-time purchases count too. All of them are returned, so bills already under any of them are never added twice.
const words = (s) => ' ' + norm(s) + ' ';
// A project name has a match word: as a whole word ('barn' is not Barnes), or for a long word also with the spaces taken out (Home Goods).
const hasWord = (name, m) => words(name).includes(words(m)) || (norm(m).replace(/ /g, '').length >= 6 && norm(name).replace(/ /g, '').includes(norm(m).replace(/ /g, '')));
async function findSuppliers(t, v) {
  const all = await t(`SELECT s.id, s.name, s.archived, s.one_time, s.credit_limit::float8 AS credit_limit, (SELECT count(*)::int FROM supplier_invoices WHERE supplier_id=s.id) AS n FROM suppliers s`);
  const exact = (s) => norm(s.name) === norm(v.name);
  return all.filter((s) => exact(s) || v.match.some((m) => words(s.name).includes(words(m))))
    .sort((a, b) => Number(exact(b)) - Number(exact(a)) || Number(a.archived) - Number(b.archived) || Number(a.one_time) - Number(b.one_time) || b.n - a.n || a.name.localeCompare(b.name));
}

// Where each job's bills go: the project picked for it on the card, else the project added from 2026 Jobs, else the one project whose
// name has every match word. Otherwise General (the card lists the projects whose names come close, to pick from).
const PICKS = 'vendors2026_jobs';   // app_settings: job key -> project id, or 'general'
const jobKeys = () => [...new Set(DATA.vendors.flatMap((v) => v.invoices.filter((i) => !i.skip).map((i) => i.job)).filter((k) => k !== 'general' && k !== 'personal'))];
async function jobTargets(t) {
  const added = await addedMap(), projects = await t('SELECT id, name, active FROM projects ORDER BY name'), out = {};
  const [row] = await t('SELECT value FROM app_settings WHERE key=$1', [PICKS]), picks = row?.value ?? {};
  for (const k of jobKeys()) {
    const j = jobInfo(k), hits = j ? projects.filter((p) => j.match.every((m) => hasWord(p.name, m))) : [];
    const picked = picks[k] && picks[k] !== 'general' ? projects.find((x) => x.id === picks[k]) : null;
    const p = picks[k] === 'general' ? null : picked ?? (added[k] ? projects.find((x) => x.id === added[k]) : null) ?? (hits.length === 1 ? hits[0] : null);
    const close = j ? projects.filter((x) => j.match.some((m) => hasWord(x.name, m))).map((x) => ({ id: x.id, name: x.name })) : [];
    out[k] = { key: k, name: j?.name ?? k, projectId: p?.id ?? null, project: p?.name ?? null, matches: hits.map((x) => x.name),
      how: picks[k] === 'general' ? 'General (picked)' : picked ? 'Picked' : p && added[k] === p.id ? 'From 2026 Jobs' : p ? 'Name match' : hits.length > 1 ? 'More than one project matches' : 'No project matches', close };
  }
  return out;
}
export async function pickJob(key, projectId) {
  if (!jobKeys().includes(key)) throw new HttpError(404, 'That job is not in the list.');
  if (projectId && projectId !== 'general' && !(await q('SELECT 1 FROM projects WHERE id=$1', [projectId])).length) throw new HttpError(404, 'Project not found.');
  await q(`INSERT INTO app_settings(key,value) VALUES ($1, jsonb_build_object($2::text, $3::text)) ON CONFLICT (key) DO UPDATE SET value = CASE WHEN $3::text IS NULL THEN app_settings.value - $2::text ELSE app_settings.value || jsonb_build_object($2::text, $3::text) END, updated_at=now()`,
    [PICKS, key, projectId || null]);
  return { ok: true };
}

// Bills added earlier that went to General because their job was not on the platform yet: once the job has a project, they move to it.
async function placeOnJobs(t, v, targets, supplierIds) {
  if (!supplierIds.length) return { moved: 0, movedTotal: 0 };
  const rows = await t(`SELECT si.id, si.reference, si.description, sa.id AS alloc_id, sa.amount::float8 AS amount, sa.description AS line FROM supplier_invoices si JOIN supplier_allocations sa ON sa.supplier_invoice_id=si.id
                         WHERE si.supplier_id = ANY($1::uuid[]) AND si.source='Import' AND sa.project_id IS NULL AND (SELECT count(*) FROM supplier_allocations x WHERE x.supplier_invoice_id=si.id)=1`, [supplierIds]);
  const strip = (d) => String(d || '').replace(/^For .*?(, which is not on the platform\.| \(no project picked yet\)\.) /, '');
  const moves = v.invoices.map((i) => ({ i, pid: i.skip ? null : targets[i.job]?.projectId, r: rows.find((x) => refKey(x.reference) === refKey(i.ref)) })).filter((m) => m.pid && m.r);
  const pids = new Set(moves.map((m) => m.pid)); await lockProjects(t, [...pids]);
  let moved = 0, movedTotal = 0;
  for (const { pid, r } of moves) {
    await t('UPDATE supplier_allocations SET project_id=$2, overhead_category=NULL, description=$3 WHERE id=$1', [r.alloc_id, pid, strip(r.line) || null]);
    await t('UPDATE supplier_invoices SET description=$2 WHERE id=$1', [r.id, strip(r.description) || null]);
    moved++; movedTotal = r2(movedTotal + r.amount);
  }
  for (const pid of pids) await assertValid(t, pid);
  return { moved, movedTotal };
}
export async function place(key) {
  const v = DATA.vendors.find((x) => x.key === key); if (!v) throw new HttpError(404, 'That vendor is not in the list.');
  return tx(async (t) => {
    await t(`SELECT pg_advisory_xact_lock(hashtext('vendors2026'))`);
    return placeOnJobs(t, v, await jobTargets(t), (await findSuppliers(t, v)).map((x) => x.id));
  });
}

// What is already there for this vendor, so nothing is added twice: the same invoice number, or a bill entered another way (a receipt,
// QuickBooks) for the same amount within a week. Each bill already there stands for one bill here at most.
function duplicateOf(i, existing, used) {
  const k = refKey(i.ref);
  const hit = existing.find((e) => refKey(e.reference) === k)
    ?? existing.find((e) => !used.has(e) && e.source !== 'Import' && Math.abs(e.total - i.total) < 0.005 && e.invoice_date && days(day(e.invoice_date), i.date) <= 7) ?? null;
  if (hit) used.add(hit);
  return hit;
}
// The vendor's payments in QuickBooks (bank transactions) that paid these bills. On the QuickBooks Costs list they would look like new
// costs; once the bills are here, counting them again would double the job cost. Matched by vendor, exact amount and date (within 5 days).
async function qbPaymentCosts(t, v) {
  if (!v.qbPayments?.length) return [];
  const rows = await t(`SELECT id, status, vendor_name, txn_date, total::float8 AS total FROM qb_costs WHERE vendor_name IS NOT NULL`);
  const named = rows.filter((r) => norm(r.vendor_name) === norm(v.name) || v.match.some((m) => words(r.vendor_name).includes(words(m))));
  return named.filter((r) => r.txn_date && v.qbPayments.some((p) => Math.abs(p.amount - r.total) < 0.005 && days(day(r.txn_date), p.date) <= 5));
}
const existingBills = (t, ids) => (ids.length ? t('SELECT id, reference, invoice_date, total::float8 AS total, source FROM supplier_invoices WHERE supplier_id = ANY($1::uuid[])', [ids]) : []);

export async function list() {
  const targets = await jobTargets(q);
  const vendors = [];
  for (const v of DATA.vendors) {
    const all = await findSuppliers(q, v), s = all[0] ?? null, existing = await existingBills(q, all.map((x) => x.id));
    const bills = v.invoices.filter((i) => !i.skip), used = new Set(), dup = bills.filter((i) => duplicateOf(i, existing, used));
    const missing = [...new Set(bills.filter((i) => targets[i.job] && !targets[i.job].projectId).map((i) => targets[i.job].name))];
    const owedNow = s ? r2((await q(`SELECT COALESCE(SUM(si.total - COALESCE((SELECT SUM(amount) FROM supplier_payments WHERE supplier_invoice_id=si.id),0)),0)::float8 AS o FROM supplier_invoices si WHERE si.supplier_id = ANY($1::uuid[])`, [all.map((x) => x.id)]))[0].o) : 0;
    const onGeneral = all.length ? await q(`SELECT si.reference FROM supplier_invoices si WHERE si.supplier_id = ANY($1::uuid[]) AND si.source='Import' AND NOT EXISTS (SELECT 1 FROM supplier_allocations sa WHERE sa.supplier_invoice_id=si.id AND sa.project_id IS NOT NULL)`, [all.map((x) => x.id)]) : [];
    const gen = new Set(onGeneral.map((r) => refKey(r.reference)));
    const toMove = bills.filter((i) => targets[i.job]?.projectId && gen.has(refKey(i.ref)));
    vendors.push({ key: v.key, name: v.name, type: v.type, account: v.account, creditLimit: v.creditLimit, source: v.source, owed: v.owed, owedAsOf: v.owedAsOf,
      count: bills.length, total: r2(bills.reduce((n, i) => n + i.total, 0)), onPlatform: dup.length, toAdd: bills.length - dup.length,
      skipped: v.invoices.filter((i) => i.skip).map((i) => ({ ref: i.ref, total: i.total, why: i.skip })),
      supplier: s ? { id: s.id, name: s.name, creditLimit: s.credit_limit } : null, otherNames: all.slice(1).map((x) => x.name), owedNow, jobsMissing: missing, toMove: toMove.length, toMoveTotal: r2(toMove.reduce((n, i) => n + i.total, 0)),
      personal: r2(bills.filter((i) => i.job === 'personal').reduce((n, i) => n + i.total, 0)),
      qbPayments: (await qbPaymentCosts(q, v)).reduce((o, r) => { const k = r.status === 'Imported' || r.status === 'Changed' ? 'inJobCosting' : r.status === 'New' ? 'toSetAside' : 'setAside'; o[k].push(r.total); return o; }, { inJobCosting: [], toSetAside: [], setAside: [] }) });
  }
  const jobs = Object.values(targets).map((j) => ({ ...j, vendors: DATA.vendors.map((v) => { const b = v.invoices.filter((i) => !i.skip && i.job === j.key); return b.length ? { name: v.name, count: b.length, total: r2(b.reduce((n, i) => n + i.total, 0)) } : null; }).filter(Boolean) }));
  return { note: DATA.note, vendors, jobs: jobs.sort((a, b) => a.name.localeCompare(b.name)) };
}

export async function add(key) {
  const v = DATA.vendors.find((x) => x.key === key); if (!v) throw new HttpError(404, 'That vendor is not in the list.');
  return tx(async (t) => {
    await t(`SELECT pg_advisory_xact_lock(hashtext('vendors2026'))`);   // two clicks never add the bills twice
    const all = await findSuppliers(t, v); let s = all[0];
    if (!s) s = (await t(`INSERT INTO suppliers(name,provider_type,credit_limit) VALUES ($1,$2,$3) RETURNING id, name`, [v.name, v.type, v.creditLimit]))[0];
    else {
      if (s.one_time) await t('UPDATE suppliers SET one_time=false WHERE id=$1', [s.id]);   // it is a regular vendor now, listed in Admin
      if (v.creditLimit > 0 && !(s.credit_limit > 0)) await t('UPDATE suppliers SET credit_limit=$2 WHERE id=$1', [s.id, v.creditLimit]);   // a limit already set in Admin is kept
    }
    const targets = await jobTargets(t), existing = await existingBills(t, all.length ? all.map((x) => x.id) : [s.id]), used = new Set();
    const projectIds = [...new Set(v.invoices.map((i) => targets[i.job]?.projectId).filter(Boolean))];
    await lockProjects(t, projectIds);
    const out = { vendor: s.name, added: 0, addedTotal: 0, alreadyThere: [], toGeneral: new Set() };
    for (const i of v.invoices) {
      if (i.skip) continue;
      const d = duplicateOf(i, existing, used); if (d) { out.alreadyThere.push(i.ref); continue; }
      const tg = targets[i.job], projectId = tg?.projectId ?? null;
      const overhead = projectId ? null : i.overhead ?? (i.kind === 'Tools' ? 'Tools' : 'Other');
      if (tg && !projectId) out.toGeneral.add(tg.name);
      const desc = tg && !projectId ? `For ${tg.name} (no project picked yet). ${i.description}` : i.description;
      const [inv] = await t(`INSERT INTO supplier_invoices(supplier_id,reference,invoice_date,total,tax,source,description) VALUES ($1,$2,$3,$4,$5,'Import',$6) RETURNING id`, [s.id, i.ref, i.date, i.total, Math.max(0, i.tax), desc.slice(0, 500)]);
      await t('INSERT INTO supplier_allocations(supplier_invoice_id,project_id,overhead_category,amount,description,item_kind) VALUES ($1,$2,$3,$4,$5,$6)', [inv.id, projectId, overhead, i.total, desc.slice(0, 500), i.kind]);
      for (const p of i.payments) if (p.amount > 0) await t('INSERT INTO supplier_payments(supplier_invoice_id,paid_date,amount) VALUES ($1,$2,$3)', [inv.id, p.date, p.amount]);
      existing.push({ reference: i.ref, invoice_date: i.date, total: i.total, source: 'Import' });
      out.added++; out.addedTotal = r2(out.addedTotal + i.total);
    }
    for (const pid of projectIds) await assertValid(t, pid);
    Object.assign(out, await placeOnJobs(t, v, targets, [...new Set([s.id, ...all.map((x) => x.id)])]));   // bills added before their job was on the platform
    const pays = (await qbPaymentCosts(t, v)).filter((r) => r.status === 'New');
    if (pays.length) await t(`UPDATE qb_costs SET status='Ignored', message=$2 WHERE id = ANY($1::uuid[]) AND status='New'`, [pays.map((r) => r.id), `A payment of ${s.name} bills that are already in Job Costing (Past Vendor Bills). Adding it would count the cost twice.`]);
    out.qbPaymentsSetAside = pays.length;
    out.qbPaymentsInJobCosting = (await qbPaymentCosts(t, v)).filter((r) => r.status === 'Imported' || r.status === 'Changed').map((r) => r.total);
    return { ...out, toGeneral: [...out.toGeneral] };
  });
}

export const _test = { open, refKey, duplicateOf };
