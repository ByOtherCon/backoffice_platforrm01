// Compliance, Vendor Balances: for each vendor in the Admin vendors list, the credit limit, what is owed today, what was paid this year,
// and by project (active or inactive), General (company overhead or not on a project) and Personal: what was billed, paid and is still
// owed. An invoice's payments and open balance are spread over its lines in proportion to their amounts.
import { q } from './db.js';

const r2 = (n) => Math.round(n * 100) / 100;
const day = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const thisYear = () => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric' }).format(new Date()));

export async function vendorBalances() {
  const year = thisYear();
  const [suppliers, invoices, lines, paidYear] = await Promise.all([
    q(`SELECT id, name, provider_type, credit_limit::float8 AS credit_limit, archived FROM suppliers WHERE NOT one_time ORDER BY name`),
    q(`SELECT si.id, si.supplier_id, si.reference, si.invoice_date, si.total::float8 AS total,
              COALESCE((SELECT SUM(amount) FROM supplier_payments WHERE supplier_invoice_id=si.id),0)::float8 AS paid
         FROM supplier_invoices si JOIN suppliers s ON s.id=si.supplier_id WHERE NOT s.one_time`),
    q(`SELECT sa.supplier_invoice_id, sa.amount::float8 AS amount, sa.project_id, sa.overhead_category, p.name AS project, p.active, p.deleted_at IS NOT NULL AS deleted
         FROM supplier_allocations sa LEFT JOIN projects_all p ON p.id=sa.project_id`),
    q(`SELECT si.supplier_id, SUM(sp.amount)::float8 AS paid FROM supplier_payments sp JOIN supplier_invoices si ON si.id=sp.supplier_invoice_id
        WHERE extract(year from sp.paid_date) = $1 GROUP BY 1`, [year]),
  ]);
  const linesBy = new Map(); for (const l of lines) { if (!linesBy.has(l.supplier_invoice_id)) linesBy.set(l.supplier_invoice_id, []); linesBy.get(l.supplier_invoice_id).push(l); }
  const paidBy = new Map(paidYear.map((r) => [r.supplier_id, r.paid]));
  const bySupplier = new Map(suppliers.map((s) => [s.id, { s, owed: 0, open: [], where: new Map() }]));
  for (const i of invoices) {
    const v = bySupplier.get(i.supplier_id); if (!v) continue;
    const left = Math.max(0, r2(i.total - i.paid)), paid = Math.min(i.paid, i.total);
    const ls = linesBy.get(i.id) ?? [], sum = ls.reduce((n, l) => n + l.amount, 0), names = [];
    const share = ls.length && sum > 0 ? ls.map((l) => ({ l, f: l.amount / sum })) : [{ l: null, f: 1 }];
    for (const { l, f } of share) {
      const key = l?.project_id ?? (l?.overhead_category === 'Personal' ? 'personal' : 'general');
      const name = l?.project_id ? l.project + (l.deleted ? ' (deleted project)' : '') : key === 'personal' ? 'Personal' : 'General';
      const state = l?.project_id ? (l.deleted ? 'Deleted' : l.active ? 'Active' : 'Inactive') : null;
      const w = v.where.get(key) ?? { projectId: l?.project_id ?? null, name, state, billed: 0, paid: 0, owed: 0, count: 0 };
      w.billed += i.total * f; w.paid += paid * f; w.owed += left * f; w.count++; v.where.set(key, w); if (!names.includes(name)) names.push(name);
    }
    if (left <= 0.004) continue;
    v.owed += left;
    v.open.push({ id: i.id, reference: i.reference, date: day(i.invoice_date), total: r2(i.total), open: left, where: names.join(', ') });
  }
  const rank = (w) => (w.projectId ? (w.state === 'Active' ? 0 : 1) : w.name === 'General' ? 2 : 3);
  const vendors = [...bySupplier.values()].map(({ s, owed, open, where }) => {
    owed = r2(owed); const limit = s.credit_limit > 0 ? s.credit_limit : null;
    return { id: s.id, name: s.name, type: s.provider_type, archived: s.archived, creditLimit: limit, owed, available: limit == null ? null : r2(limit - owed), overLimit: limit != null && owed > limit + 0.004,
      paidThisYear: r2(paidBy.get(s.id) ?? 0), openCount: open.length, oldestOpen: open.reduce((m, i) => (i.date && (!m || i.date < m) ? i.date : m), null),
      byProject: [...where.values()].map((w) => ({ ...w, billed: r2(w.billed), paid: r2(w.paid), owed: r2(w.owed) })).filter((w) => w.billed > 0.004).sort((a, b) => b.owed - a.owed || rank(a) - rank(b) || b.billed - a.billed || a.name.localeCompare(b.name)),
      open: open.sort((a, b) => String(a.date).localeCompare(String(b.date))) };
  }).filter((v) => v.owed > 0.004 || (!v.archived && (v.creditLimit != null || v.paidThisYear > 0)))
    .sort((a, b) => b.owed - a.owed || a.name.localeCompare(b.name));
  return { year, totalOwed: r2(vendors.reduce((n, v) => n + v.owed, 0)), vendors };
}
