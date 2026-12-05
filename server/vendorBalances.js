// Compliance, Vendor Balances: for each vendor in the Admin vendors list, the credit limit and the current balance (open bills less any
// unapplied payment credit), and by project (active or inactive), General (company overhead or not on a project) and Personal: what was
// billed, paid and is still owed. An invoice's payments and open balance are spread over its lines in proportion to their amounts.
// Also the vendor's recent payments and statements, and whether this cycle's statement is waiting to be uploaded.
import { q } from './db.js';
import { accountExtras } from './vendorAccounts.js';

const r2 = (n) => Math.round(n * 100) / 100;
const day = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const thisYear = () => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric' }).format(new Date()));

export async function vendorBalances() {
  const year = thisYear();
  const [suppliers, invoices, lines, paidYear, extra] = await Promise.all([
    q(`SELECT id, name, provider_type, credit_limit::float8 AS credit_limit, archived, statement_day FROM suppliers WHERE NOT one_time ORDER BY name`),
    q(`SELECT si.id, si.supplier_id, si.reference, si.invoice_date, si.total::float8 AS total,
              COALESCE((SELECT SUM(amount) FROM supplier_payments WHERE supplier_invoice_id=si.id),0)::float8 AS paid
         FROM supplier_invoices si JOIN suppliers s ON s.id=si.supplier_id WHERE NOT s.one_time`),
    q(`SELECT sa.supplier_invoice_id, sa.amount::float8 AS amount, sa.project_id, sa.overhead_category, p.name AS project, p.active, p.deleted_at IS NOT NULL AS deleted
         FROM supplier_allocations sa LEFT JOIN projects_all p ON p.id=sa.project_id`),
    q(`SELECT si.supplier_id, SUM(sp.amount)::float8 AS paid FROM supplier_payments sp JOIN supplier_invoices si ON si.id=sp.supplier_invoice_id
        WHERE extract(year from sp.paid_date) = $1 GROUP BY 1`, [year]),
    accountExtras(),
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
    owed = r2(owed); const limit = s.credit_limit > 0 ? s.credit_limit : null, credit = extra.credit.get(s.id) ?? 0, balance = r2(owed - credit), due = extra.due.get(s.id);
    return { id: s.id, name: s.name, type: s.provider_type, archived: s.archived, creditLimit: limit, owed, credit, balance, overLimit: limit != null && balance > limit + 0.004, openCount: open.length,
      paidThisYear: r2(paidBy.get(s.id) ?? 0), statementDay: s.statement_day, statementDue: due ? { closeDate: due.closeDate } : null,
      payments: (extra.payments.get(s.id) ?? []).map((p) => ({ id: p.id, date: day(p.paid_date), amount: p.amount, method: p.method, reference: p.reference, note: p.note, documentId: p.document_id, credit: r2(p.credit) })),
      statements: (extra.statements.get(s.id) ?? []).map((x) => ({ id: x.id, date: day(x.statement_date), closingBalance: x.closing, documentId: x.document_id, lines: x.lines, open: x.open })),
      byProject: [...where.values()].map((w) => ({ ...w, billed: r2(w.billed), paid: r2(w.paid), owed: r2(w.owed) })).filter((w) => w.billed > 0.004).sort((a, b) => b.owed - a.owed || rank(a) - rank(b) || b.billed - a.billed || a.name.localeCompare(b.name)) };
  }).filter((v) => Math.abs(v.balance) > 0.004 || v.owed > 0.004 || (!v.archived && (v.creditLimit != null || v.paidThisYear > 0 || v.statementDay != null || v.payments.length)))
    .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name));
  return { year, totalOwed: r2(vendors.reduce((n, v) => n + Math.max(0, v.balance), 0)), vendors };   // a credit at one vendor does not lower what is owed to the others
}
