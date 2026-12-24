// The Projects page: a small summary for the year (active and inactive projects, money, notices to owner), the alerts and deadlines
// that need a person, and one row per project for the editable list.
import { q } from './db.js';
import { listProjects } from './projectApi.js';
import { ntosFor } from './compliance.js';
import { todayEastern, shift } from '../src/lib/estimating.ts';
import { addrLine } from '../src/lib/workflow.ts';

const money = (n) => (n == null ? '$0' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n));
const sev = { high: 0, medium: 1, info: 2 };
// A cleared alert stays cleared for that kind of alert on that project, until it gets more serious (the severity is part of the key).
const alertKey = (a) => `${a.kind}:${a.projectId || ''}:${a.severity}`;
// keys: clear these; all: clear every alert shown now; restore: bring every cleared alert back
export async function clearAlerts(user, b) {
  if (b.restore) { await q('DELETE FROM dismissed_alerts WHERE user_id=$1', [user.id]); return { ok: true }; }
  const keys = (Array.isArray(b.keys) ? b.keys : []).map((k) => String(k).slice(0, 120)).slice(0, 200);
  for (const k of keys) await q('INSERT INTO dismissed_alerts(user_id, alert_key) VALUES ($1,$2) ON CONFLICT DO NOTHING', [user.id, k]);
  return { ok: true, cleared: keys.length };
}
// Active: being worked and shown. Inactive: not shown by default, but money is still owed to us or by us on it (and counted everywhere).
// Closed Out: inactive with nothing owed either way.
import { projectState } from '../src/lib/costing.ts';
export { projectState };
export async function projectsHome(user, manageAll, yearArg) {
  const today = todayEastern(), thisYear = Number(today.slice(0, 4));
  const all = await listProjects(user, manageAll); const ids = all.map((p) => p.id);
  const meta = ids.length ? await q(`SELECT p.id, p.start_date, p.logged_date, p.address, p.city, p.state, p.zip, p.contract_document_id, p.proposal_id, p.ref_code,
      EXTRACT(YEAR FROM COALESCE(p.start_date, p.logged_date))::int AS year FROM projects p WHERE p.id = ANY($1::uuid[])`, [ids]) : [];
  const by = new Map(meta.map((m) => [m.id, m]));
  const years = [...new Set([thisYear, ...meta.map((m) => m.year).filter(Boolean)])].sort((a, b) => b - a);
  const year = years.includes(Number(yearArg)) ? Number(yearArg) : thisYear;
  const ntos = new Map((await ntosFor(ids)).map((n) => [n.projectId, n]));
  const pending = ids.length ? new Map((await q(`SELECT project_id, count(*)::int AS n, COALESCE(sum(amount),0)::float8 AS amt FROM change_orders WHERE status='Pending' AND project_id = ANY($1::uuid[]) GROUP BY project_id`, [ids])).map((r) => [r.project_id, r])) : new Map();
  const sched = ids.length ? await q(`SELECT s.project_id, s.label, s.expected_date::text AS d, s.amount::float8 AS amount FROM invoice_schedule s WHERE s.project_id = ANY($1::uuid[]) AND s.status='Tentative' AND s.expected_date IS NOT NULL AND s.expected_date <= $2::date ORDER BY s.expected_date`, [ids, shift(today, 14)]) : [];

  const rows = all.map((p) => { const m = by.get(p.id) || {}, n = ntos.get(p.id);
    return { id: p.id, name: p.name, gc: p.gc, client: p.client, address: addrLine({ street: m.address, city: m.city, state: m.state, zip: m.zip }), active: p.active, year: m.year ?? null, startDate: m.start_date ? String(m.start_date.toISOString?.().slice(0, 10) ?? m.start_date).slice(0, 10) : null, proposalId: p.proposalId ?? null, refCode: m.ref_code ?? null,
      contract: p.contract, billed: p.billed, currentlyDue: p.currentlyDue, projectedProfit: p.projectedProfit, hasContractFile: !!m.contract_document_id,
      // owed to us: invoiced and not paid (dueNow) + retainage the GC holds (owed, not invoiced yet); still to bill: the contract not invoiced yet
      owedToUs: p.totalOwed ?? 0, retainageHeld: p.retainageOutstanding ?? 0, stillToBill: p.unbilled ?? 0, weOwe: p.totalPayable ?? 0, subNotBilled: p.subRemaining ?? 0, state: projectState(p),
      nto: n ? { status: n.status, firstFurnished: n.firstFurnished, due: n.due, daysLeft: n.daysLeft, overdue: n.overdue, sentDate: n.sentDate } : null }; });
  // inactive and closed out count this year's projects; inactive still owing counts every year (those stay listed)
  const inYear = rows.filter((r) => r.year === year), active = inYear.filter((r) => r.active), inactive = inYear.filter((r) => !r.active);
  const sum = (list, k) => Math.round(list.reduce((n, r) => n + Math.round((r[k] ?? 0) * 100), 0)) / 100;
  const openNtos = rows.filter((r) => r.active && r.nto?.status === 'Needed');
  // money owed either way is counted for every project, active or not (Active only decides what is shown)
  const owedToUsAll = sum(rows, 'owedToUs'), dueNowAll = sum(rows, 'currentlyDue'), retainageHeldAll = sum(rows, 'retainageHeld'), weOweAll = sum(rows, 'weOwe');
  const open = rows.filter((r) => r.state !== 'Closed Out'), stillToBillAll = sum(open, 'stillToBill'), subNotBilledAll = sum(open, 'subNotBilled');   // a closed-out job has nothing left to bill

  const alerts = [], link = (id, tab = '') => `#/projects/${id}${tab ? '/' + tab : ''}`;
  for (const r of rows.filter((x) => x.active)) {
    if (r.nto?.status === 'Needed' && r.nto.daysLeft != null) {
      if (r.nto.overdue) alerts.push({ severity: 'high', kind: 'nto', title: `Notice To Owner Overdue: ${r.name}`, detail: `Deadline was ${r.nto.due}.`, date: r.nto.due, link: link(r.id, 'docs'), projectId: r.id });
      else if (r.nto.daysLeft <= 10) alerts.push({ severity: 'medium', kind: 'nto', title: `Notice To Owner Due In ${r.nto.daysLeft} Day${r.nto.daysLeft === 1 ? '' : 's'}: ${r.name}`, detail: `Deadline ${r.nto.due}.`, date: r.nto.due, link: link(r.id, 'docs'), projectId: r.id });
    }
    const pc = pending.get(r.id); if (pc) alerts.push({ severity: 'info', kind: 'co', title: `Pending Change Orders: ${r.name}`, detail: `${pc.n} waiting for approval (${money(pc.amt)}).`, link: link(r.id, 'cos'), projectId: r.id });
    if (!r.hasContractFile) alerts.push({ severity: 'info', kind: 'contract', title: `No Contract File: ${r.name}`, detail: 'Add the signed contract under Contract And Work Order on the Documents tab.', link: link(r.id, 'docs'), projectId: r.id });
    if (r.startDate && r.startDate >= today && r.startDate <= shift(today, 14)) alerts.push({ severity: 'info', kind: 'start', title: `Starts ${r.startDate}: ${r.name}`, detail: 'Starting within two weeks.', date: r.startDate, link: link(r.id), projectId: r.id });
  }
  // a GC that still owes us, on any project (an inactive one too: it still has to be collected)
  for (const r of rows.filter((x) => x.currentlyDue > 0)) alerts.push({ severity: 'info', kind: 'billing', title: `Client Owes Us: ${r.name}${r.active ? '' : ' (inactive)'}`, detail: `${money(r.currentlyDue)} is billed and not yet paid.`, link: link(r.id, 'billing'), projectId: r.id });
  for (const s of sched) { const r = rows.find((x) => x.id === s.project_id); if (!r || !r.active) continue; const late = s.d < today;
    alerts.push({ severity: late ? 'medium' : 'info', kind: 'schedule', title: `${late ? 'Invoice Past Its Expected Date' : 'Invoice Expected Soon'}: ${r.name}`, detail: `${s.label}${s.amount != null ? ' · ' + money(s.amount) : ''} · expected ${s.d}`, date: s.d, link: link(r.id, 'contract'), projectId: r.id }); }
  alerts.sort((a, b) => sev[a.severity] - sev[b.severity] || String(a.date || '9').localeCompare(String(b.date || '9')));
  const ships = ids.length ? await q(`SELECT s.id, s.status, s.status_detail, s.tracking_number, s.carrier, s.description, s.delivered_at, sup.name AS vendor, i.reference, i.description AS idesc,
      COALESCE(s.project_id, (SELECT sa.project_id FROM supplier_allocations sa WHERE sa.supplier_invoice_id=s.supplier_invoice_id AND sa.project_id = ANY($1::uuid[]) ORDER BY sa.seq LIMIT 1)) AS pid
    FROM shipments s LEFT JOIN supplier_invoices i ON i.id=s.supplier_invoice_id LEFT JOIN suppliers sup ON sup.id=i.supplier_id
    WHERE s.status IN ('Ready for pickup','Out for delivery') OR s.status LIKE 'Problem%' OR (s.status='Delivered' AND s.delivered_at > now() - interval '3 days')`, [ids]) : [];
  for (const s of ships) {
    const r = rows.find((x) => x.id === s.pid); if (!r) continue;
    const what = [s.vendor, s.reference && !String(s.reference).startsWith('NO-NUMBER') ? `#${s.reference}` : null, s.description || s.idesc].filter(Boolean).join(' ') || `Package ${s.tracking_number}`;
    const [severity, head] = /^Problem/.test(s.status) ? ['high', 'Delivery Problem'] : s.status === 'Ready for pickup' ? ['medium', 'Ready For Pickup'] : s.status === 'Out for delivery' ? ['info', 'Out For Delivery Today'] : ['info', 'Delivered'];
    const when = s.delivered_at ? new Date(s.delivered_at).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : null;
    alerts.push({ severity, kind: 'delivery', key: `delivery:${s.id}:${s.status}`, title: `${head}: ${what} · ${r.name}`, detail: `${s.carrier || 'Carrier'} ${s.tracking_number}${/^Problem/.test(s.status) ? ' · ' + s.status.replace(/^Problem: ?/, '') : ''}${when ? ' · ' + when : ''}`, link: link(r.id, 'costs'), projectId: r.id });
  }
  for (const a of alerts) a.key = a.key || alertKey(a);
  const gone = new Set((await q('SELECT alert_key FROM dismissed_alerts WHERE user_id=$1', [user.id])).map((r) => r.alert_key));
  const shown = alerts.filter((a) => !gone.has(a.key)), clearedCount = alerts.length - shown.length;
  return { year, years,
    summary: { active: active.length, inactive: inactive.length, owedToUsAll, dueNowAll, retainageHeldAll, stillToBillAll, weOweAll, subNotBilledAll, inactiveOwing: rows.filter((r) => r.state === 'Inactive').length, closedOut: inYear.filter((r) => r.state === 'Closed Out').length, contractActive: sum(active, 'contract'), billedActive: sum(active, 'billed'), dueNowActive: sum(active, 'currentlyDue'), profitActive: sum(active, 'projectedProfit'),
      ntoNeeded: openNtos.length, ntoOverdue: openNtos.filter((r) => r.nto.overdue).length, ntoSent: rows.filter((r) => r.year === year && r.nto?.status === 'Sent').length },
    alerts: shown.slice(0, 40), alertCount: shown.length, clearedCount, rows: rows.filter((r) => r.active || r.year === year || r.state === 'Inactive') };   // an inactive project that still owes or is owed money stays in the list
}
