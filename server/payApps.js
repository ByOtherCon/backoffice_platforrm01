// Pay applications (Projects, a project, Progress Billing): the schedule of values and the numbered applications for payment.
//
//  Schedule    one line per trade (its original contract amount) and one per approved change order. Before the first application the
//              office may rename lines and split one source over several lines that add up to it. Once an application exists the
//              schedule is locked: lines can be renamed, never re-valued; a change order approved later gets its own line when the next
//              application is started (so does a trade added later); a line whose change order was deleted, un-approved or changed
//              is flagged and kept. While the schedule does not add up to the contract plus approved change orders, no application
//              is started or submitted: the figures printed would differ from what the platform holds.
//  Columns     C scheduled value; D from previous applications (work completed before this one); E work completed this period;
//              F materials presently stored (a to-date figure, typed each time); G = D + E + F; H = C - G; I retainage to date.
//  Billing     what an application asks for on a line is G now less G of the application before (E, plus any change in F).
//  Retainage   the project's GC retainage percent of what the application bills on each line, rounded to the cent per line and added
//              up (so retainage to date is the sum of those amounts, and can differ by a cent a line from the percent of column G). It is the same retainage Progress Billing logs beside an invoice (never taken off it later): the invoice asks for the
//              billing less the retainage, and the retainage held stays logged until it is billed on the retainage invoice.
//  Before      invoices of the project that no application made (typed in, or from QuickBooks) count as billed before: they fill the
//              lines of their trade in order, so nothing already invoiced is asked for twice.
//  Submitted   makes the invoice through the same function as New Invoice (one row per trade), then the application is locked.
// Money is added up in cents everywhere here.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { q, tx, lockProjects } from './db.js';
import { bad, money, text, dateStr, HttpError } from './http.js';
import { toCents, toDollars } from '../src/lib/costing.ts';
import { invoiceFields, insertInvoice, dropInvoice } from './billingApi.js';
import { assertValid } from './projectApi.js';

const HERE = path.dirname(fileURLToPath(import.meta.url)), FONT = (f) => path.join(HERE, 'estimator', 'fonts', f);
const usd = (cents) => (cents < 0 ? '-' : '') + '$' + (Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const longDay = (d) => (d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }) : '');
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
const srcOf = (l) => (l.kind === 'Trade' ? 'T:' + l.project_trade_id : 'C:' + (l.change_order_id ?? 'gone:' + l.id));
const gone = () => new HttpError(404, 'Pay application not found.');

// ------------------------------------------------------------------ the company name on the form
// Kept in the settings (Progress Billing, Pay Applications, Company Name On Forms). Until it is typed in, the name of the connected
// QuickBooks company is used; with neither, the line on the form is left blank to write in.
export async function company(t = q) {
  const [s] = await t(`SELECT value FROM app_settings WHERE key='company'`), name = String(s?.value?.name || '').trim();
  if (name) return { name, from: 'Settings' };
  const [i] = await t(`SELECT data->>'company' AS name FROM integrations WHERE name='quickbooks'`);
  return i?.name ? { name: i.name, from: 'QuickBooks' } : { name: '', from: null };
}
export async function saveCompany(b) {
  const name = text(b?.name, 'Company name', { max: 120 });
  await q(`INSERT INTO app_settings(key,value) VALUES ('company',$1) ON CONFLICT (key) DO UPDATE SET value=$1, updated_at=now()`, [{ name }]);
  return company();
}

// ------------------------------------------------------------------ the schedule of values
// What the schedule is built from: the project's trades and its change orders, in the order they are listed.
async function sources(t, projectId) {
  const trades = await t(`SELECT pt.id, tr.name, pt.original_amount FROM project_trades pt JOIN trades tr ON tr.id=pt.trade_id WHERE pt.project_id=$1 ORDER BY tr.sort, tr.name`, [projectId]);
  const cos = await t(`SELECT id, project_trade_id, number, description, amount, status FROM change_orders WHERE project_id=$1 ORDER BY approved_date NULLS LAST, number`, [projectId]);
  return { trades, cos, approved: cos.filter((c) => c.status === 'Approved') };
}
const linesOf = (t, projectId) => t('SELECT * FROM pay_sov_lines WHERE project_id=$1 ORDER BY seq, created_at, id', [projectId]);
const anyApplication = async (t, projectId) => (await t('SELECT 1 FROM pay_applications WHERE project_id=$1 LIMIT 1', [projectId])).length > 0;
// The lines a submitted application billed something on (work or stored materials): these are never removed.
const billedLines = async (t, projectId) => new Set((await t(`SELECT DISTINCT l.sov_line_id FROM pay_application_lines l JOIN pay_applications a ON a.id=l.pay_application_id
  WHERE a.project_id=$1 AND a.status='Submitted' AND l.sov_line_id IS NOT NULL AND (l.this_period <> 0 OR l.stored <> 0)`, [projectId])).map((r) => r.sov_line_id));

// Brings the schedule in line with the project. Inside a transaction that holds the project's lock.
//  Open (no application yet): every trade and approved change order has its line; a single line follows its source's amount; a line
//  whose change order is gone or no longer approved is removed; split lines are left to the office (and flagged when they do not add up).
//  Locked, and only when an application is being started: change orders approved since get a line, and so does a trade added since; a
//  change order line nobody billed whose change order is gone or no longer approved is removed, and one nobody billed follows its change
//  order to another trade; a change order entered again after it was deleted (same trade, same amount) takes its billed line back.
//  Nothing else is touched.
async function sync(t, projectId, { starting = false } = {}) {
  const { trades, cos, approved } = await sources(t, projectId), locked = await anyApplication(t, projectId);
  let lines = await linesOf(t, projectId);
  const add = (kind, ptId, coId, description, cents, seq) => t('INSERT INTO pay_sov_lines(project_id,project_trade_id,kind,change_order_id,seq,description,scheduled_value) VALUES ($1,$2,$3,$4,$5,$6,$7)', [projectId, ptId, kind, coId, seq, String(description).slice(0, 300), toDollars(cents)]);
  const coName = (c) => `Change Order ${c.number}: ${c.description}`;
  if (!locked) {
    for (const l of lines.filter((x) => x.kind === 'Change Order' && !approved.some((c) => c.id === x.change_order_id))) await t('DELETE FROM pay_sov_lines WHERE id=$1', [l.id]);
    const follow = async (mine, cents, ptId) => {   // one line follows its source; several are the office's split
      if (mine.length === 1 && (toCents(mine[0].scheduled_value) !== cents || mine[0].project_trade_id !== ptId)) { if (cents === 0) await t('DELETE FROM pay_sov_lines WHERE id=$1', [mine[0].id]); else await t('UPDATE pay_sov_lines SET scheduled_value=$2, project_trade_id=$3 WHERE id=$1', [mine[0].id, toDollars(cents), ptId]); }
      else for (const l of mine.filter((x) => x.project_trade_id !== ptId)) await t('UPDATE pay_sov_lines SET project_trade_id=$2 WHERE id=$1', [l.id, ptId]);
    };
    for (const tr of trades) { const mine = lines.filter((l) => l.kind === 'Trade' && l.project_trade_id === tr.id), cents = toCents(tr.original_amount); if (!mine.length) { if (cents !== 0) await add('Trade', tr.id, null, tr.name, cents, 0); } else await follow(mine, cents, tr.id); }
    for (const c of approved) { const mine = lines.filter((l) => l.change_order_id === c.id), cents = toCents(c.amount); if (!mine.length) { if (cents !== 0) await add('Change Order', c.project_trade_id, c.id, coName(c), cents, 0); } else await follow(mine, cents, c.project_trade_id); }
    // item numbers: the trades in their order, then the change orders in the order they were approved; the pieces of a split stay in the office's order
    lines = await linesOf(t, projectId);
    const rank = (l) => (l.kind === 'Trade' ? trades.findIndex((x) => x.id === l.project_trade_id) : 10000 + approved.findIndex((c) => c.id === l.change_order_id));
    const ordered = lines.map((l, i) => ({ l, i })).sort((a, b) => rank(a.l) - rank(b.l) || a.l.seq - b.l.seq || a.i - b.i);
    for (let i = 0; i < ordered.length; i++) if (ordered[i].l.seq !== i + 1) await t('UPDATE pay_sov_lines SET seq=$2 WHERE id=$1', [ordered[i].l.id, i + 1]);
  } else if (starting) {
    const billed = await billedLines(t, projectId);
    for (const l of lines.filter((x) => x.kind === 'Change Order' && !billed.has(x.id) && !approved.some((c) => c.id === x.change_order_id))) await t('DELETE FROM pay_sov_lines WHERE id=$1', [l.id]);
    let seq = Math.max(0, ...lines.map((l) => l.seq));
    // a trade added after the first application has no line yet: without one its contract amount could never be billed here
    for (const tr of trades) if (toCents(tr.original_amount) !== 0 && !lines.some((l) => l.kind === 'Trade' && l.project_trade_id === tr.id)) await add('Trade', tr.id, null, tr.name, toCents(tr.original_amount), ++seq);
    // a billed line whose change order was deleted is taken back by the change order entered again for it, so the schedule can be repaired
    const orphans = lines.filter((l) => l.kind === 'Change Order' && !l.change_order_id && billed.has(l.id));
    for (const c of approved) {
      if (toCents(c.amount) === 0 || lines.some((l) => l.change_order_id === c.id)) continue;
      const i = orphans.findIndex((l) => l.project_trade_id === c.project_trade_id && toCents(l.scheduled_value) === toCents(c.amount));
      if (i >= 0) await t('UPDATE pay_sov_lines SET change_order_id=$2 WHERE id=$1', [orphans.splice(i, 1)[0].id, c.id]); else await add('Change Order', c.project_trade_id, c.id, coName(c), toCents(c.amount), ++seq);
    }
    // a change order moved to another trade: a line nobody billed follows it, so its billing lands on the right trade's invoice row
    for (const l of lines.filter((x) => x.kind === 'Change Order' && x.change_order_id && !billed.has(x.id))) { const c = approved.find((x) => x.id === l.change_order_id); if (c && c.project_trade_id !== l.project_trade_id) await t('UPDATE pay_sov_lines SET project_trade_id=$2 WHERE id=$1', [l.id, c.project_trade_id]); }
  }
  return { trades, cos, approved, locked };
}
// The schedule as the screen shows it: the lines with their item numbers, what is wrong with any of them, and whether it adds up.
async function schedule(t, projectId, src = null) {
  const { trades, cos, approved } = src ?? await sources(t, projectId), locked = await anyApplication(t, projectId), rows = await linesOf(t, projectId), billed = locked ? await billedLines(t, projectId) : null;
  const LEAVES = ' Nothing was billed on it, so it leaves the schedule when the next pay application is started.';
  const bySrc = new Map(); for (const l of rows) { const k = srcOf(l); bySrc.set(k, (bySrc.get(k) ?? 0) + toCents(l.scheduled_value)); }
  const lines = rows.map((l, i) => {
    const tr = trades.find((x) => x.id === l.project_trade_id), co = l.kind === 'Change Order' ? cos.find((c) => c.id === l.change_order_id) : null, have = bySrc.get(srcOf(l)), flags = [];
    if (l.kind === 'Trade' && tr && toCents(tr.original_amount) !== have) flags.push(`The contract amount of ${tr.name} is now ${usd(toCents(tr.original_amount))}, but the schedule has ${usd(have)} for it.`);
    const leaves = billed && !billed.has(l.id) ? LEAVES : '';
    if (l.kind === 'Change Order' && !co) flags.push('The change order this line came from was deleted.' + leaves);
    else if (co && co.status !== 'Approved') flags.push(`Change order ${co.number} is no longer approved (it is ${co.status}).${leaves}`);
    else if (co && toCents(co.amount) !== have) flags.push(`Change order ${co.number} is now ${usd(toCents(co.amount))}, but the schedule has ${usd(have)} for it.`);
    if (co && co.status === 'Approved' && co.project_trade_id !== l.project_trade_id) flags.push(`Change order ${co.number} was moved to another trade after this line was made.`);
    return { id: l.id, item: i + 1, source: srcOf(l), kind: l.kind, projectTradeId: l.project_trade_id, trade: tr?.name ?? '', changeOrderId: l.change_order_id, changeOrder: co?.number ?? null, description: l.description, cents: toCents(l.scheduled_value), flags };
  });
  // approved change orders that have no line yet: on a locked schedule they wait for the next application
  const waiting = approved.filter((c) => toCents(c.amount) !== 0 && !rows.some((l) => l.change_order_id === c.id)).map((c) => ({ id: c.id, number: c.number, description: c.description, cents: toCents(c.amount) }));
  const contract = sum(trades, (x) => toCents(x.original_amount)) + sum(approved, (c) => toCents(c.amount)), total = sum(lines, (l) => l.cents);
  return { locked, lines, waiting, contractCents: contract, totalCents: total, addsUp: contract === total };
}
// Why no application is started or submitted on a locked schedule that drifted, and what puts it right.
const drifted = (s) => `The schedule of values adds up to ${usd(s.totalCents)}, but the contract plus approved change orders is now ${usd(s.contractCents)} (${usd(Math.abs(s.totalCents - s.contractCents))} apart). The schedule is locked, so it does not follow a contract amount or change order that was changed, un-approved or deleted after the first pay application; the flagged lines under Pay Applications say which. Put that amount or change order back as it was, and enter the difference as a new change order: once approved it gets its own line.`;
const scheduleOut = (s) => ({ locked: s.locked, addsUp: s.addsUp, contract: toDollars(s.contractCents), total: toDollars(s.totalCents), waiting: s.waiting.map((w) => ({ id: w.id, number: w.number, description: w.description, amount: toDollars(w.cents) })),
  lines: s.lines.map(({ cents, ...l }) => ({ ...l, scheduledValue: toDollars(cents) })) });

// Saving the schedule. Open: the whole list is sent (each line names its source), a source's lines must add up to it, and the total must
// equal the contract plus approved change orders. Locked: only the descriptions of the lines that exist may differ.
export async function saveSchedule(projectId, b) {
  const list = Array.isArray(b?.lines) ? b.lines : null; if (!list || !list.length) throw bad('The schedule needs at least one line.');
  if (list.length > 300) throw bad('That is too many lines for one schedule.');
  const sent = list.map((x) => ({ id: x?.id || null, source: String(x?.source || ''), description: text(x?.description, 'Description Of Work', { max: 300 }), cents: toCents(money(x?.scheduledValue, 'Scheduled Value', { negative: true })) }));
  return tx(async (t) => {
    await lockProjects(t, [projectId]);
    const src = await sync(t, projectId), cur = await schedule(t, projectId, src);
    if (cur.locked) {
      // renamed, never re-valued: the same lines with the same values must come back
      const moved = sent.length !== cur.lines.length || sent.some((s) => { const l = cur.lines.find((x) => x.id === s.id); return !l || l.cents !== s.cents; });
      if (moved) throw new HttpError(409, 'This project already has a pay application, so the schedule of values is locked: lines can be renamed, but not added, removed, split or re-valued. A change to the contract goes in as a change order; once it is approved it gets its own line when the next pay application is started.');
      for (const s of sent) await t('UPDATE pay_sov_lines SET description=$2 WHERE id=$1 AND project_id=$3', [s.id, s.description, projectId]);
      return scheduleOut(await schedule(t, projectId, src));
    }
    const want = new Map([...src.trades.map((x) => ['T:' + x.id, { name: x.name, cents: toCents(x.original_amount), kind: 'Trade', ptId: x.id, coId: null }]), ...src.approved.map((c) => ['C:' + c.id, { name: `change order ${c.number}`, cents: toCents(c.amount), kind: 'Change Order', ptId: c.project_trade_id, coId: c.id }])]);
    const have = new Map();
    for (const s of sent) {
      const w = want.get(s.source); if (!w) throw bad(`"${s.description}" does not belong to a trade or an approved change order of this project. Reload the page.`);
      if (s.cents === 0 || (s.cents < 0) !== (w.cents < 0)) throw bad(`"${s.description}": type an amount ${w.cents < 0 ? 'below' : 'above'} zero. The lines of ${w.name} share its ${usd(w.cents)}.`);
      have.set(s.source, (have.get(s.source) ?? 0) + s.cents);
    }
    for (const [k, w] of want) {
      const got = have.get(k) ?? 0; if (got === w.cents) continue;
      throw bad(`The lines of ${w.name} add up to ${usd(got)}, but its amount is ${usd(w.cents)}. ${got < w.cents ? `${usd(w.cents - got)} is still to place.` : `That is ${usd(got - w.cents)} too much.`}`);
    }
    const keep = new Set(sent.map((s) => s.id).filter(Boolean)); if (sent.some((s) => s.id && !cur.lines.some((l) => l.id === s.id))) throw bad('A line on this schedule no longer exists. Reload the page.');
    for (const l of cur.lines) if (!keep.has(l.id)) await t('DELETE FROM pay_sov_lines WHERE id=$1', [l.id]);
    for (let i = 0; i < sent.length; i++) {
      const s = sent[i], w = want.get(s.source);
      if (s.id) await t('UPDATE pay_sov_lines SET description=$2, scheduled_value=$3, seq=$4, kind=$5, project_trade_id=$6, change_order_id=$7 WHERE id=$1 AND project_id=$8', [s.id, s.description, toDollars(s.cents), i + 1, w.kind, w.ptId, w.coId, projectId]);
      else await t('INSERT INTO pay_sov_lines(project_id,project_trade_id,kind,change_order_id,seq,description,scheduled_value) VALUES ($1,$2,$3,$4,$5,$6,$7)', [projectId, w.ptId, w.kind, w.coId, i + 1, s.description, toDollars(s.cents)]);
    }
    await sync(t, projectId);   // item numbers back in their order
    const out = await schedule(t, projectId); if (!out.addsUp) throw bad(`The schedule adds up to ${usd(out.totalCents)}, but the contract plus approved change orders is ${usd(out.contractCents)}.`);
    return scheduleOut(out);
  });
}

// ------------------------------------------------------------------ the worksheet of one application
// Largest shares first, the last one takes what is left: `total` cents shared by `weights`, adding up exactly.
function share(total, weights) {
  const all = sum(weights, (w) => w); if (!all) return weights.map(() => 0);
  const out = weights.map((w) => Math.floor(total * w / all)); let left = total - sum(out, (x) => x);
  for (let i = out.length - 1; i >= 0 && left; i--) if (weights[i] > 0) { out[i] += left; left = 0; }
  return out;
}
// One line's figures, from what is typed and what came before. All in cents.
function figure(l, pct) {
  const total = l.prev + l.thisPeriod + l.stored, billing = l.thisPeriod + l.stored - l.prevStored;
  const retainage = l.frozenRetainage ?? Math.round(billing * pct / 100);
  return { ...l, total, billing, retainage, retainageToDate: l.prevRetainage + retainage, balance: l.cents - total, percent: l.cents ? Math.round(total / l.cents * 10000) / 100 : 0 };
}
// Refuses a line that goes past its scheduled value or below what was already billed. Says which line and by how much.
function check(l) {
  const name = `Item ${l.item} (${l.description})`, was = l.prev + l.prevStored;
  if (l.cents >= 0) {
    if (l.thisPeriod < 0 || l.stored < 0) throw bad(`${name}: This Period and Stored Materials cannot be below zero. A pay application never takes back what was already billed; a mistake on an earlier application is corrected by billing less on this one.`);
    if (l.total > l.cents) throw bad(`${name}: ${usd(l.total)} completed and stored is ${usd(l.total - l.cents)} more than its scheduled value of ${usd(l.cents)}. A line cannot be billed past its scheduled value. Extra work goes in as a change order.`);
    if (l.total < was) throw bad(`${name}: ${usd(l.total)} completed and stored is less than the ${usd(was)} already billed on it. Stored materials that were installed since move into This Period.`);
  } else {
    if (l.thisPeriod > 0 || l.stored !== 0) throw bad(`${name}: this line is a deduction (${usd(l.cents)}). Type the part of it taken this period as an amount below zero, and leave Stored Materials empty.`);
    if (l.total < l.cents) throw bad(`${name}: ${usd(l.total)} is more than the whole deduction of ${usd(l.cents)}.`);
    if (l.total > was) throw bad(`${name}: ${usd(l.total)} takes back part of the ${usd(was)} already deducted on it.`);
  }
}
// The nine figures of the summary, from the lines. Every one is a sum of the lines, so the summary and the sheet always agree to the cent.
function summary(lines) {
  const s = (f) => sum(lines, f), original = s((l) => (l.kind === 'Trade' ? l.cents : 0)), changes = s((l) => (l.kind === 'Trade' ? 0 : l.cents)), completed = s((l) => l.total), retainage = s((l) => l.retainageToDate);
  const previous = s((l) => l.prev + l.prevStored - l.prevRetainage), earned = completed - retainage;
  return { originalContract: original, changeOrders: changes, contractToDate: original + changes, completedAndStored: completed, retainage, earnedLessRetainage: earned, previousCertificates: previous, currentPaymentDue: earned - previous, balanceToFinish: original + changes - earned,
    additions: s((l) => (l.kind !== 'Trade' && l.cents > 0 ? l.cents : 0)), deductions: s((l) => (l.kind !== 'Trade' && l.cents < 0 ? l.cents : 0)),
    totals: { scheduled: original + changes, previous: s((l) => l.prev), thisPeriod: s((l) => l.thisPeriod), stored: s((l) => l.stored), total: completed, balance: s((l) => l.balance), retainage, billing: s((l) => l.billing), retainageThisPeriod: s((l) => l.retainage) } };
}
// Everything one application shows. A submitted one is read back as it was written; a draft is worked out from the schedule, the
// applications before it and the invoices nobody made through an application. `typed` (line id -> cents) replaces what is saved.
async function worksheet(t, app, typed = null) {
  const projectId = app.project_id;
  if (app.status === 'Submitted') {
    const rows = await t('SELECT * FROM pay_application_lines WHERE pay_application_id=$1 ORDER BY item_no', [app.id]), pct = Number(app.retainage_pct);
    const lines = rows.map((r) => figure({ id: r.sov_line_id, item: r.item_no, description: r.description, kind: r.kind, projectTradeId: r.project_trade_id, cents: toCents(r.scheduled_value), prev: toCents(r.previous), prevStored: toCents(r.previous_stored), prevRetainage: toCents(r.previous_retainage),
      thisPeriod: toCents(r.this_period), stored: toCents(r.stored), frozenRetainage: toCents(r.retainage), flags: [] }, pct));
    return { pct, lines, figures: summary(lines), schedule: null };
  }
  const [p] = await t('SELECT retainage_pct FROM projects_all WHERE id=$1', [projectId]), pct = Number(p.retainage_pct), sch = await schedule(t, projectId);
  // the submitted applications before this one: work billed and retainage per line, and the stored materials of the latest
  const before = await t(`SELECT l.sov_line_id, a.number, l.this_period, l.stored, l.retainage FROM pay_application_lines l JOIN pay_applications a ON a.id=l.pay_application_id
    WHERE a.project_id=$1 AND a.status='Submitted' AND a.number < $2 AND l.sov_line_id IS NOT NULL ORDER BY a.number`, [projectId, app.number]);
  const last = Math.max(0, ...before.map((r) => r.number)), prior = new Map();
  for (const r of before) { const x = prior.get(r.sov_line_id) ?? prior.set(r.sov_line_id, { work: 0, ret: 0, stored: 0 }).get(r.sov_line_id); x.work += toCents(r.this_period); x.ret += toCents(r.retainage ?? 0); if (r.number === last) x.stored = toCents(r.stored); }
  // invoices no application made: by trade, they fill that trade's lines in order (what is over goes on the trade's last line)
  const outside = await t(`SELECT project_trade_id, SUM(amount) AS amount, SUM(retainage_held) AS held FROM client_invoices WHERE project_id=$1 AND pay_application_id IS NULL AND NOT is_retainage AND project_trade_id IS NOT NULL GROUP BY project_trade_id`, [projectId]);
  const extra = new Map();
  for (const o of outside) {
    const mine = sch.lines.filter((l) => l.projectTradeId === o.project_trade_id && l.cents > 0); if (!mine.length) continue;
    let left = toCents(o.amount); const got = mine.map((l) => { const b = prior.get(l.id), room = Math.max(0, l.cents - (b?.work ?? 0) - (b?.stored ?? 0)), take = Math.min(room, left); left -= take; return take; });
    got[got.length - 1] += left;
    const held = share(toCents(o.held), got); mine.forEach((l, i) => extra.set(l.id, { work: got[i], ret: held[i] }));
  }
  const saved = new Map((await t('SELECT sov_line_id, this_period, stored FROM pay_application_lines WHERE pay_application_id=$1', [app.id])).map((r) => [r.sov_line_id, { thisPeriod: toCents(r.this_period), stored: toCents(r.stored) }]));
  const lines = sch.lines.map((l) => {
    const b = prior.get(l.id), o = extra.get(l.id), v = typed?.get(l.id) ?? saved.get(l.id);
    return figure({ ...l, prev: (b?.work ?? 0) + (o?.work ?? 0), prevStored: b?.stored ?? 0, prevRetainage: (b?.ret ?? 0) + (o?.ret ?? 0), billedOutside: o?.work ?? 0, thisPeriod: v?.thisPeriod ?? 0, stored: v?.stored ?? (b?.stored ?? 0) }, pct);
  });
  return { pct, lines, figures: summary(lines), schedule: sch };
}
const D = toDollars;
const figuresOut = (f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === 'number' ? D(v) : Object.fromEntries(Object.entries(v).map(([a, b]) => [a, D(b)]))]));
const lineOut = (l) => ({ id: l.id, item: l.item, description: l.description, kind: l.kind, projectTradeId: l.projectTradeId, scheduledValue: D(l.cents), previous: D(l.prev), previousStored: D(l.prevStored), thisPeriod: D(l.thisPeriod), stored: D(l.stored),
  total: D(l.total), percent: l.percent, balance: D(l.balance), retainage: D(l.retainageToDate), retainageThisPeriod: D(l.retainage), billedThisPeriod: D(l.billing), billedOutside: D(l.billedOutside ?? 0), flags: l.flags ?? [] });
const appOut = (a, w, more = {}) => ({ id: a.id, number: a.number, periodTo: a.period_to, status: a.status, retainagePct: w.pct, invoiceNumber: a.invoice_number, invoiceDate: a.invoice_date, dueDate: a.due_date, submittedAt: a.submitted_at,
  figures: figuresOut(w.figures), lines: w.lines.map(lineOut), ...more });
const load = async (t, projectId, id, lock = false) => { const [a] = await t(`SELECT * FROM pay_applications WHERE id=$1 AND project_id=$2${lock ? ' FOR UPDATE' : ''}`, [id, projectId]); if (!a) throw gone(); return a; };

// ------------------------------------------------------------------ what the Progress Billing tab shows
export async function overview(projectId, user) {
  // the schedule is built the first time the tab is opened, and follows the trades and change orders until the first application
  const sch = await tx(async (t) => { await lockProjects(t, [projectId]); const src = await sync(t, projectId); return schedule(t, projectId, src); });
  const apps = await q('SELECT * FROM pay_applications WHERE project_id=$1 ORDER BY number', [projectId]), out = [];
  for (const a of apps) { const w = await worksheet(q, a); out.push({ id: a.id, number: a.number, periodTo: a.period_to, status: a.status, invoiceNumber: a.invoice_number, invoiceDate: a.invoice_date, completedAndStored: D(w.figures.completedAndStored), currentPaymentDue: D(w.figures.currentPaymentDue), retainage: D(w.figures.retainage) }); }
  const [p] = await q('SELECT retainage_pct FROM projects WHERE id=$1', [projectId]);
  return { schedule: scheduleOut(sch), applications: out, nextNumber: (apps.at(-1)?.number ?? 0) + 1, draftId: apps.find((a) => a.status === 'Draft')?.id ?? null, retainagePct: Number(p?.retainage_pct ?? 0), company: await company(), mayReopen: user?.role === 'Super Admin' };
}
export async function getApplication(projectId, id) {
  const a = await load(q, projectId, id), w = await worksheet(q, a);
  return appOut(a, w, { scheduleAddsUp: w.schedule ? w.schedule.addsUp : true, waiting: w.schedule ? scheduleOut(w.schedule).waiting : [] });
}

// ------------------------------------------------------------------ new, save, delete
// New Pay Application: the next number, with Period To. Change orders approved since the last one get their lines now.
export async function create(projectId, user, b) {
  const periodTo = dateStr(b?.periodTo, 'Period To', true);
  return tx(async (t) => {
    await lockProjects(t, [projectId]);
    const apps = await t('SELECT number, status, period_to FROM pay_applications WHERE project_id=$1 ORDER BY number', [projectId]), draft = apps.find((a) => a.status === 'Draft'), last = apps.at(-1);
    if (draft) throw new HttpError(409, `Pay Application ${draft.number} is still a draft. Submit it or delete it before starting the next one.`);
    if (last && periodTo < last.period_to) throw bad(`Period To cannot be before ${longDay(last.period_to)}, the period end of Pay Application ${last.number}.`);
    const src = await sync(t, projectId, { starting: true }), sch = await schedule(t, projectId, src);
    if (!sch.lines.length) throw bad('This project has no contract amount yet. Add its trades and their contract amounts on Trade Overview first.');
    if (!sch.addsUp) throw bad(apps.length ? `Not started. ${drifted(sch)}` : `The schedule of values adds up to ${usd(sch.totalCents)}, but the contract plus approved change orders is ${usd(sch.contractCents)}. Open Edit Schedule Of Values and make it add up first.`);
    const [a] = await t('INSERT INTO pay_applications(project_id,number,period_to,created_by) VALUES ($1,$2,$3,$4) RETURNING *', [projectId, (last?.number ?? 0) + 1, periodTo, user?.id ?? null]);
    const w = await worksheet(t, a);
    return appOut(a, w, { scheduleAddsUp: w.schedule.addsUp, waiting: [] });
  });
}
// What the office typed on the lines: Percent Complete (to date) or This Period in dollars, and Stored Materials. The one not typed is
// worked out here, so the screen and the server can never disagree.
function readTyped(list, lines) {
  if (!Array.isArray(list)) throw bad('Send the lines of the application.');
  const typed = new Map();
  for (const x of list) {
    const l = lines.find((y) => y.id === x?.lineId); if (!l) throw bad('A line on this application is no longer on the schedule. Reload the page.');
    const name = `Item ${l.item} (${l.description})`;
    const stored = x.stored === undefined || x.stored === '' || x.stored === null ? l.stored : toCents(money(x.stored, `${name}: Stored Materials`));
    let thisPeriod;
    if (x.percent !== undefined && x.percent !== '' && x.percent !== null) {
      const pc = Number(x.percent); if (!Number.isFinite(pc) || pc < 0 || pc > 100) throw bad(`${name}: Percent Complete is a number from 0 to 100. A line cannot be billed past its scheduled value.`);
      thisPeriod = Math.round(l.cents * pc / 100) - l.prev - stored;
    } else if (x.thisPeriod !== undefined && x.thisPeriod !== '' && x.thisPeriod !== null) thisPeriod = toCents(money(x.thisPeriod, `${name}: This Period`, { negative: true }));
    else thisPeriod = l.thisPeriod;
    typed.set(l.id, { thisPeriod, stored });
  }
  return typed;
}
export async function save(projectId, id, b) {
  return tx(async (t) => {
    await lockProjects(t, [projectId]);
    const a = await load(t, projectId, id, true); if (a.status !== 'Draft') throw new HttpError(409, `Pay Application ${a.number} was submitted and is locked. Correct it with the next pay application.`);
    if (b.periodTo !== undefined) {
      a.period_to = dateStr(b.periodTo, 'Period To', true);
      const [prev] = await t('SELECT number, period_to FROM pay_applications WHERE project_id=$1 AND number < $2 ORDER BY number DESC LIMIT 1', [projectId, a.number]);
      if (prev && a.period_to < prev.period_to) throw bad(`Period To cannot be before ${longDay(prev.period_to)}, the period end of Pay Application ${prev.number}.`);
      await t('UPDATE pay_applications SET period_to=$2 WHERE id=$1', [id, a.period_to]);
    }
    if (b.lines !== undefined) {
      const typed = readTyped(b.lines, (await worksheet(t, a)).lines), w = await worksheet(t, a, typed);
      for (const l of w.lines) if (typed.has(l.id)) { check(l); await t(`INSERT INTO pay_application_lines(pay_application_id,sov_line_id,this_period,stored) VALUES ($1,$2,$3,$4) ON CONFLICT (pay_application_id, sov_line_id) DO UPDATE SET this_period=$3, stored=$4`, [id, l.id, D(l.thisPeriod), D(l.stored)]); }
    }
    const w = await worksheet(t, a);
    return appOut(a, w, { scheduleAddsUp: w.schedule.addsUp, waiting: [] });
  });
}
export async function remove(projectId, id) {
  return tx(async (t) => {
    await lockProjects(t, [projectId]);
    const a = await load(t, projectId, id, true); if (a.status !== 'Draft') throw new HttpError(409, `Pay Application ${a.number} was submitted and cannot be deleted. Correct it with the next pay application; the owner may reopen it while its invoice has no payment and is not matched to QuickBooks.`);
    await t('DELETE FROM pay_applications WHERE id=$1', [id]);
    return { ok: true };
  });
}

// ------------------------------------------------------------------ submit and reopen
// Marking it Submitted makes the invoice: one Progress Billing row per trade for what the application bills on that trade's lines, with
// the retainage logged beside it, written by the same function as New Invoice. Then every line is written down as it was sent.
export async function submit(projectId, id, user, b) {
  const number = text(b?.invoiceNumber, 'Invoice #', { max: 60 }), date = dateStr(b?.invoiceDate, 'Invoice Date', true), due = dateStr(b?.dueDate, 'Due Date');
  if (due && due < date) throw bad('Due Date cannot be before the Invoice Date.');
  try {
    return await tx(async (t) => {
      await lockProjects(t, [projectId]);
      const a = await load(t, projectId, id, true); if (a.status !== 'Draft') throw new HttpError(409, `Pay Application ${a.number} was already submitted.`);
      // The number is free, or it is refused. An invoice of that number that came in from QuickBooks before this application was submitted
      // is the one case with a way out: it was counted as billed before, so it comes off the project first and is matched afterwards.
      const taken = await t('SELECT qb_invoice_id, pay_application_id FROM client_invoices WHERE project_id=$1 AND lower(btrim(number))=lower($2)', [projectId, number]);
      if (taken.length && taken.every((r) => r.qb_invoice_id && !r.pay_application_id)) throw new HttpError(409, `Not submitted. QuickBooks invoice ${number} is already on this project: it was imported from QuickBooks before this application was submitted, and the application counts it as billed before. To make it this application's invoice: on the QuickBooks tab press Update From QuickBooks on it (that takes it off the project), mark this application Submitted with Invoice # ${number}, then import it again so it is matched to the application and counted once.`);
      if (taken.length) throw new HttpError(409, `Invoice # ${number} is already used on this project. Type the number this application's invoice has.`);
      const w = await worksheet(t, a); for (const l of w.lines) check(l);
      if (!w.schedule.addsUp) throw bad(`Not submitted. ${drifted(w.schedule)} A line nothing was billed on leaves by itself when the application is started again: delete this draft and start it again once the two agree.`);
      const byTrade = new Map(); for (const l of w.lines) { const x = byTrade.get(l.projectTradeId) ?? byTrade.set(l.projectTradeId, { billing: 0, retainage: 0, name: l.trade }).get(l.projectTradeId); x.billing += l.billing; x.retainage += l.retainage; }
      const ids = [];
      for (const [ptId, x] of byTrade) {
        if (x.billing < 0) throw bad(`${x.name}: this application takes ${usd(-x.billing)} more off this trade than it bills on it. A deduction is billed together with enough work on the same trade to cover it.`);
        if (x.billing === 0) continue;
        // the invoice asks for the billing less the retainage; the retainage is logged beside it (never taken off the invoice afterwards)
        const row = { projectTradeId: ptId, number, date, dueDate: due, payable: D(x.billing - x.retainage), retainageHeld: D(x.retainage) };
        ids.push((await insertInvoice(t, projectId, row, invoiceFields(row))).id);
      }
      if (!ids.length) throw bad('Nothing is billed on this application. Type Percent Complete or This Period on at least one line first.');
      await t('UPDATE client_invoices SET pay_application_id=$1 WHERE id = ANY($2::uuid[])', [id, ids]);
      for (const l of w.lines) await t(`INSERT INTO pay_application_lines(pay_application_id,sov_line_id,this_period,stored,item_no,description,kind,project_trade_id,scheduled_value,previous,previous_stored,previous_retainage,retainage) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
        ON CONFLICT (pay_application_id, sov_line_id) DO UPDATE SET this_period=$3, stored=$4, item_no=$5, description=$6, kind=$7, project_trade_id=$8, scheduled_value=$9, previous=$10, previous_stored=$11, previous_retainage=$12, retainage=$13`,
        [id, l.id, D(l.thisPeriod), D(l.stored), l.item, l.description, l.kind, l.projectTradeId, D(l.cents), D(l.prev), D(l.prevStored), D(l.prevRetainage), D(l.retainage)]);
      const [done] = await t(`UPDATE pay_applications SET status='Submitted', retainage_pct=$2, invoice_number=$3, invoice_date=$4, due_date=$5, submitted_by=$6, submitted_at=now() WHERE id=$1 RETURNING *`, [id, w.pct, number, date, due, user?.id ?? null]);
      try { await assertValid(t, projectId); } catch (e) { throw e instanceof HttpError && e.status === 400 ? bad(`Not submitted. ${e.message}`) : e; }
      const after = await worksheet(t, done);
      return appOut(done, after, { invoiceRows: ids.length, scheduleAddsUp: true, waiting: [] });
    });
  } catch (e) { throw e.code === '23505' ? new HttpError(409, `Invoice # ${number} is already used on this project.`) : e; }
}
// The owner takes a submitted application back to Draft. Only the latest one, and only while its invoice is untouched: no payment on
// it and not matched to a QuickBooks invoice. Its invoice is removed from Progress Billing the way Delete removes one. Lien waivers
// already produced for that invoice may be with the general contractor, so the owner is asked first (b.confirmWaivers); they stay
// listed, marked as made for an earlier version of the invoice, and never attach to the invoice that takes the number next.
export async function reopen(projectId, id, b = {}) {
  return tx(async (t) => {
    await lockProjects(t, [projectId]);
    const a = await load(t, projectId, id, true); if (a.status !== 'Submitted') throw new HttpError(409, `Pay Application ${a.number} is a draft already.`);
    const [later] = await t('SELECT number, status FROM pay_applications WHERE project_id=$1 AND number > $2 ORDER BY number LIMIT 1', [projectId, a.number]);
    if (later) throw new HttpError(409, `Pay Application ${later.number} was started after this one and builds on it. ${later.status === 'Draft' ? 'Delete that draft' : 'Reopen that one'} first.`);
    const rows = await t('SELECT id, qb_invoice_id FROM client_invoices WHERE pay_application_id=$1 AND project_id=$2', [id, projectId]);
    if (rows.some((r) => r.qb_invoice_id)) throw new HttpError(409, `Invoice ${a.invoice_number} is matched to a QuickBooks invoice, so Pay Application ${a.number} cannot be reopened. Correct it with the next pay application.`);
    const [{ n }] = await t('SELECT count(*)::int AS n FROM client_payments WHERE client_invoice_id = ANY($1::uuid[])', [rows.map((r) => r.id)]);
    if (n) throw new HttpError(409, `Invoice ${a.invoice_number} has ${n === 1 ? 'a payment' : n + ' payments'} recorded on it, so Pay Application ${a.number} cannot be reopened. Correct it with the next pay application.`);
    const made = await t('SELECT amount FROM lien_waivers WHERE project_id=$1 AND superseded_at IS NULL AND (pay_application_id=$2 OR invoice_number=$3) ORDER BY created_at DESC', [projectId, id, a.invoice_number]);
    if (made.length && b?.confirmWaivers !== true) throw new HttpError(409, `${made.length === 1 ? 'A lien waiver' : made.length + ' lien waivers'} for ${usd(toCents(made[0].amount))} ${made.length === 1 ? 'was' : 'were'} already produced for Invoice ${a.invoice_number} and may be with the general contractor. Reopening removes that invoice; ${made.length === 1 ? 'the waiver stays' : 'the waivers stay'} listed, marked as made for an earlier version of it. Reopen anyway?`);
    for (const r of rows) await dropInvoice(t, projectId, r.id);   // (marks those waivers as made for an earlier version)
    const [back] = await t(`UPDATE pay_applications SET status='Draft', retainage_pct=NULL, invoice_number=NULL, invoice_date=NULL, due_date=NULL, submitted_by=NULL, submitted_at=NULL WHERE id=$1 RETURNING *`, [id]);
    await t('DELETE FROM pay_application_lines WHERE pay_application_id=$1 AND sov_line_id IS NULL', [id]);   // a line whose schedule line is gone has nothing to be typed on
    await assertValid(t, projectId);
    const w = await worksheet(t, back);
    return appOut(back, w, { removedInvoiceRows: rows.length, scheduleAddsUp: w.schedule.addsUp, waiting: [] });
  });
}

// ------------------------------------------------------------------ the document
// Our own layout with the columns contractors know (A to I). Nothing here is copied from a published form.
// What the document says, as plain data: the PDF prints exactly this, and the tests read it.
export const COLUMNS = [['A', 'Item'], ['B', 'Description Of Work'], ['C', 'Scheduled Value'], ['D', 'From Previous Application'], ['E', 'This Period'], ['F', 'Materials Presently Stored'], ['G', 'Total Completed And Stored To Date'], ['G / C', 'Percent'], ['H', 'Balance To Finish'], ['I', 'Retainage']];
export const FIGURES = [['originalContract', 'Original Contract Sum'], ['changeOrders', 'Net Change By Change Orders'], ['contractToDate', 'Contract Sum To Date (Line 1 + 2)'], ['completedAndStored', 'Total Completed And Stored To Date (Column G)'], ['retainage', 'Retainage (Column I)'],
  ['earnedLessRetainage', 'Total Earned Less Retainage (Line 4 - 5)'], ['previousCertificates', 'Less Previous Certificates For Payment'], ['currentPaymentDue', 'Current Payment Due'], ['balanceToFinish', 'Balance To Finish, Including Retainage (Line 3 - 6)']];
export async function printable(projectId, id) {
  const a = await load(q, projectId, id), w = await worksheet(q, a);
  const [p] = await q(`SELECT p.name, p.address, p.city, p.state, p.zip, g.name AS gc, g.address AS gc_address, g.city AS gc_city, g.state AS gc_state, g.zip AS gc_zip,
      (SELECT r.contract_date FROM contract_runs r WHERE r.project_id=p.id AND r.status='Applied' AND r.contract_date IS NOT NULL ORDER BY r.applied_at DESC NULLS LAST LIMIT 1) AS contract_date
    FROM projects_all p JOIN gcs g ON g.id=p.gc_id WHERE p.id=$1`, [projectId]);
  const place = (street, city, state, zip) => [street, city, [state, zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const f = w.figures, pc = (l) => (l.cents ? l.percent.toFixed(2) + '%' : '');
  return { title: 'Application For Payment', retainageNote: `Retainage is ${w.pct}% of the work completed and materials stored that each application bills, rounded to the cent on each line.`, draft: a.status === 'Draft', number: a.number, periodTo: a.period_to, invoiceNumber: a.invoice_number, invoiceDate: a.invoice_date, contractDate: p.contract_date ?? null, retainagePct: w.pct,
    from: (await company()).name, to: p.gc, toAddress: place(p.gc_address, p.gc_city, p.gc_state, p.gc_zip), project: p.name, projectAddress: place(p.address, p.city, p.state, p.zip),
    figures: FIGURES.map(([k, label], i) => ({ line: i + 1, label, amount: usd(f[k]) })), additions: usd(f.additions), deductions: usd(f.deductions),
    rows: w.lines.map((l) => [String(l.item), l.description, usd(l.cents), usd(l.prev), usd(l.thisPeriod), usd(l.stored), usd(l.total), pc(l), usd(l.balance), usd(l.retainageToDate)]),
    cents: w.lines.map((l) => [l.cents, l.prev, l.thisPeriod, l.stored, l.total, l.balance, l.retainageToDate]),
    totals: ['', 'Grand Total', usd(f.totals.scheduled), usd(f.totals.previous), usd(f.totals.thisPeriod), usd(f.totals.stored), usd(f.totals.total), f.totals.scheduled ? (Math.round(f.totals.total / f.totals.scheduled * 10000) / 100).toFixed(2) + '%' : '', usd(f.totals.balance), usd(f.totals.retainage)] };
}
export async function pdf(projectId, id) {
  const m = await printable(projectId, id);
  const bytes = await new Promise((resolve, reject) => {
    const M = 36, PW = 792, PH = 612, W = PW - 2 * M, BOTTOM = PH - M;
    const doc = new PDFDocument({ size: 'LETTER', layout: 'landscape', margins: { top: M, bottom: M, left: M, right: M }, info: { Title: `${m.title} ${m.number} - ${m.project}`, Author: m.from || m.title } });
    const chunks = []; doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    doc.registerFont('r', FONT('Carlito-Regular.ttf')); doc.registerFont('b', FONT('Carlito-Bold.ttf'));
    const say = (t, x, y, { font = 'r', size = 10, width = W, align = 'left', color = '#000' } = {}) => { doc.font(font).fontSize(size).fillColor(color).text(String(t ?? ''), x, y, { width, align, lineBreak: false, ellipsis: true }); };
    const rule = (x, y, w, weight = 0.6) => { doc.lineWidth(weight).strokeColor('#000').moveTo(x, y).lineTo(x + w, y).stroke(); };
    const head = (sub) => {
      say(m.title, M, M, { font: 'b', size: 18, width: W - 260 }); say(sub, M, M + 22, { size: 11, color: '#444', width: W - 260 });
      say(`Application No. ${m.number}`, PW - M - 250, M, { font: 'b', size: 13, width: 250, align: 'right' }); say(`Period To: ${longDay(m.periodTo)}`, PW - M - 250, M + 18, { size: 11, width: 250, align: 'right' });
      if (m.draft) say('DRAFT - NOT SUBMITTED', PW - M - 250, M + 33, { font: 'b', size: 10, color: '#C00000', width: 250, align: 'right' });
      rule(M, M + 48, W, 1);
    };
    // ---- page 1: the summary
    head('Summary');
    let y = M + 58; const half = W / 2 - 12, RX = M + W / 2 + 12;
    const pair = (label, value, x, yy, w = half) => { say(label, x, yy, { font: 'b', size: 10, width: 120 }); if (value) say(value, x + 124, yy, { size: 10, width: w - 124 }); else rule(x + 124, yy + 11, w - 124, 0.4); };
    const left = [['To (General Contractor)', m.to], ['', m.toAddress || ' '], ['Project', m.project], ['', m.projectAddress || ' ']];
    const right = [['From (Subcontractor)', m.from], ['Application No.', String(m.number)], ['Period To', longDay(m.periodTo)], ['Contract Date', longDay(m.contractDate)], ...(m.invoiceNumber ? [['Invoice #', m.invoiceNumber], ['Invoice Date', longDay(m.invoiceDate)]] : [])];
    left.forEach(([k, v], i) => pair(k, v, M, y + i * 14)); right.forEach(([k, v], i) => pair(k, v, RX, y + i * 14)); y += Math.max(left.length, right.length) * 14;
    y += 8; rule(M, y, W); y += 8;
    const top = y;
    say('Summary Of This Application', M, y, { font: 'b', size: 12 }); y += 18;
    for (const g of m.figures) {
      const strong = g.line === 8;
      say(`${g.line}.`, M, y, { font: strong ? 'b' : 'r', size: 10.5, width: 18 }); say(g.label, M + 20, y, { font: strong ? 'b' : 'r', size: 10.5, width: half - 116 }); say(g.amount, M + half - 92, y, { font: strong ? 'b' : 'r', size: 10.5, width: 92, align: 'right' });
      rule(M + half - 92, y + 13, 92, 0.4); y += 19;
    }
    y += 4; doc.font('r').fontSize(8.5).fillColor('#444').text(m.retainageNote, M, y, { width: half }); y += 23;   // two lines
    say(`Change orders approved to date: additions ${m.additions}, deductions ${m.deductions}.`, M, y, { size: 8.5, color: '#444', width: half });
    // right side: the statement and the places to sign, all left blank
    let ry = top;
    const blank = (label, x, yy, w) => { const lw = label ? doc.font('r').fontSize(9.5).widthOfString(label) + 4 : 0; if (label) say(label, x, yy, { size: 9.5, width: lw }); rule(x + lw, yy + 11, w - lw, 0.4); };
    say('Subcontractor', RX, ry, { font: 'b', size: 12 }); ry += 18;
    doc.font('r').fontSize(9.5).fillColor('#000').text('The undersigned states that, to the best of its knowledge, the work this application covers was done as the contract requires, that amounts paid on earlier applications were used to pay for that work, and that the current payment shown is now due.', RX, ry, { width: half }); ry += 44;
    blank('By:', RX, ry, half * 0.6); blank('Date:', RX + half * 0.64, ry, half * 0.36); ry += 20;
    blank('Name And Title:', RX, ry, half); ry += 26;
    say('Notary', RX, ry, { font: 'b', size: 12 }); ry += 18;
    blank('State Of:', RX, ry, half * 0.48); blank('County Of:', RX + half * 0.52, ry, half * 0.48); ry += 20;
    say('Sworn to and signed before me on:', RX, ry, { size: 9.5, width: half }); rule(RX + 150, ry + 11, half - 150, 0.4); ry += 20;
    blank('Notary Public:', RX, ry, half); ry += 20;
    blank('My Commission Expires:', RX, ry, half); ry += 26;
    say('Certificate For Payment', RX, ry, { font: 'b', size: 12 }); ry += 18;
    doc.font('r').fontSize(9.5).fillColor('#000').text('Filled in by the party that approves this application. An amount certified that differs from the current payment due is explained on the continuation sheet.', RX, ry, { width: half }); ry += 30;
    blank('Amount Certified:  $', RX, ry, half); ry += 20;
    blank('By:', RX, ry, half * 0.6); blank('Date:', RX + half * 0.64, ry, half * 0.36);
    // ---- page 2 on: the continuation sheet
    const widths = [30, 190, 72, 72, 68, 62, 72, 40, 62, 52], HH = 34;
    const cells = (vals, yy, { font = 'r', size = 8.5 } = {}) => { let x = M; vals.forEach((v, i) => { say(v, x + 3, yy, { font, size, width: widths[i] - 6, align: i < 2 ? 'left' : 'right' }); x += widths[i]; }); };
    const sheetHead = () => {
      doc.addPage(); head('Continuation Sheet'); y = M + 56;
      say(`${m.project}   ·   To: ${m.to}`, M, y, { size: 9.5, width: W }); y += 16;
      doc.rect(M, y, W, HH).fill('#E7E6E6'); let x = M;
      COLUMNS.forEach(([letter, label], i) => { doc.font('b').fontSize(8.5).fillColor('#000').text(letter, x + 3, y + 3, { width: widths[i] - 6, align: 'center', lineBreak: false }); doc.font('r').fontSize(7).text(label, x + 3, y + 14, { width: widths[i] - 6, align: 'center', height: 18 }); x += widths[i]; });
      y += HH; rule(M, y, W);
    };
    sheetHead();
    const run = [0, 0, 0, 0, 0, 0, 0], carried = () => ['', 'Total To Here', ...[0, 1, 2, 3, 4].map((i) => usd(run[i])), '', usd(run[5]), usd(run[6])];
    m.rows.forEach((r, n) => {
      doc.font('r').fontSize(8.5); const hh = Math.max(13, doc.heightOfString(r[1], { width: widths[1] - 6 }) + 4);
      // a page that continues ends with the totals so far, and the next page starts with the column headings again
      if (y + hh > BOTTOM - 34) { rule(M, y, W); cells(carried(), y + 3, { font: 'b' }); say('Continued On The Next Page', M, BOTTOM - 10, { size: 8, color: '#444', width: W, align: 'right' }); sheetHead(); }
      let x = M; r.forEach((v, i) => { if (i === 1) doc.font('r').fontSize(8.5).fillColor('#000').text(v, x + 3, y + 2, { width: widths[i] - 6 }); else say(v, x + 3, y + 2, { size: 8.5, width: widths[i] - 6, align: i < 2 ? 'left' : 'right' }); x += widths[i]; });
      y += hh; doc.lineWidth(0.3).strokeColor('#BFBFBF').moveTo(M, y).lineTo(M + W, y).stroke();
      m.cents[n].forEach((c, i) => { run[i] += c; });
    });
    rule(M, y, W, 1); cells(m.totals, y + 4, { font: 'b' });
    doc.end();
  });
  return { name: `Pay Application ${m.number} - ${m.project.replace(/[^\w .-]+/g, ' ').trim().slice(0, 60)}.pdf`, mime: 'application/pdf', bytes };
}
