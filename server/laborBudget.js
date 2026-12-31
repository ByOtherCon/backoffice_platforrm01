// Labor budget per trade on a project, and where each trade stands against it.
//
// Budget: the Budget Hours the office typed for the trade, plus the Added Hours of that trade's APPROVED change orders. A pending or
// rejected change order adds nothing. A trade with no Budget Hours typed has no budget: nothing is measured and no alert is raised.
// Hours worked: the same labor rows the Labor tab already adds up (labor_entries, posted from the Time Clock when a day is complete),
// by the trade they were costed to. A supervisor's whole-job days and hours with no trade belong to no trade, so they count against
// no trade's budget; they are shown on their own lines so nothing looks missing. Someone still clocked in is not counted until they clock out.
// Percent complete: typed by the office with the moment it was typed, or, when a pay application was submitted after that moment, the
// trade's percent on the latest submitted application (completed and stored to date over scheduled value, across the trade's lines).
// An application that bills nothing on the trade yet says nothing about it, so a typed percent stays until the trade is billed.
// Nothing here reads or returns a pay rate or a labor cost: it is hours only, so everyone who can open the project may read it.
import { q } from './db.js';
import { bad, HttpError } from './http.js';
import { SUPER } from './auth.js';
import { can } from './access.js';
import { notifyUser, emailUser } from './compliance.js';

export const AMBER_PCT = 80, RED_PCT = 100;   // the bar turns amber, then red; the first two alerts are raised at the same lines
export const PROJECTION_FROM_PCT = 10;        // below this much done, hours ÷ percent swings too wildly to show
export const OVER_PCT = 10;                   // projected to finish more than this far over the budget: the third alert
const r2 = (n) => Math.round(n * 100) / 100, r1 = (n) => Math.round(n * 10) / 10;
const hrs = (n) => (Math.round(n * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
const easternDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(d));

// One trade's figures from its budget, hours and percent complete. Pure arithmetic, used by the tab and by the alerts.
//   budgetHours: typed (null = none) · addedHours: approved change orders · worked: hours so far · percent: 0-100 or null
export function standing({ budgetHours, addedHours = 0, worked = 0, percent = null }) {
  const budget = budgetHours === null || budgetHours === undefined ? null : r2(Number(budgetHours) + Number(addedHours || 0));
  const out = { budget, worked: r2(worked), percentUsed: null, hoursLeft: null, level: null, noBudget: budget === null && worked > 0, projected: null, overHours: null, overPct: null, projectedOver: false };
  if (budget !== null) {
    out.percentUsed = Math.floor(out.worked / budget * 1000 + 1e-6) / 10; out.hoursLeft = r2(budget - out.worked);   // rounded down, so 79.96% never reads 80% while the bar is still green
    // the lines are compared on the hours themselves, not on the rounded percent
    out.level = out.worked >= budget * RED_PCT / 100 ? 'red' : out.worked >= budget * AMBER_PCT / 100 ? 'amber' : 'ok';
  }
  if (percent !== null && percent >= PROJECTION_FROM_PCT && out.worked > 0) {
    out.projected = r2(out.worked / (percent / 100));
    // projectedOver is decided on the hours themselves: 10.04% over is past the line although it reads 10% once rounded
    if (budget !== null) { out.overHours = r2(out.projected - budget); out.overPct = r1(out.overHours / budget * 100); out.projectedOver = out.projected > budget * (1 + OVER_PCT / 100); }
  }
  return out;
}

// Everything the figures need for the given projects, read in four queries.
async function load(projectIds) {
  if (!projectIds.length) return [];
  const pts = await q(`SELECT pt.id, pt.project_id, t.name, pt.budget_hours, pt.percent_complete, pt.percent_complete_at, u.name AS percent_by FROM project_trades pt JOIN trades t ON t.id=pt.trade_id
                       LEFT JOIN app_users u ON u.id=pt.percent_complete_by WHERE pt.project_id = ANY($1::uuid[]) ORDER BY t.sort, t.name`, [projectIds]);
  const worked = new Map((await q(`SELECT project_trade_id, SUM(hours)::float8 AS h FROM labor_entries WHERE project_id = ANY($1::uuid[]) AND project_trade_id IS NOT NULL AND NOT whole_job GROUP BY 1`, [projectIds])).map((r) => [r.project_trade_id, r.h]));
  const added = new Map((await q(`SELECT project_trade_id, SUM(added_hours)::float8 AS h FROM change_orders WHERE project_id = ANY($1::uuid[]) AND status='Approved' AND added_hours IS NOT NULL GROUP BY 1`, [projectIds])).map((r) => [r.project_trade_id, r.h]));
  // each project's latest submitted pay application, by trade: completed and stored to date, and scheduled value
  const apps = new Map((await q(`SELECT l.project_trade_id, a.number, a.submitted_at, SUM(COALESCE(l.previous,0) + l.this_period + l.stored)::float8 AS done, SUM(l.scheduled_value)::float8 AS scheduled
      FROM pay_applications a JOIN pay_application_lines l ON l.pay_application_id=a.id
      WHERE a.project_id = ANY($1::uuid[]) AND a.status='Submitted' AND l.project_trade_id IS NOT NULL
        AND a.number = (SELECT MAX(b.number) FROM pay_applications b WHERE b.project_id=a.project_id AND b.status='Submitted')
      GROUP BY l.project_trade_id, a.number, a.submitted_at`, [projectIds])).map((r) => [r.project_trade_id, r]));
  return pts.map((pt) => {
    const typed = pt.percent_complete === null ? null : { value: Number(pt.percent_complete), at: pt.percent_complete_at, date: pt.percent_complete_at ? easternDay(pt.percent_complete_at) : null, by: pt.percent_by ?? null };
    const a = apps.get(pt.id), fromApp = a && a.scheduled > 0 ? { value: Math.min(100, Math.max(0, r2(a.done / a.scheduled * 100))), number: a.number, at: a.submitted_at, date: a.submitted_at ? easternDay(a.submitted_at) : null } : null;
    // the pay application wins only when it was submitted after the office typed its number (or the office typed none), and never
    // with 0%: an application that bills only other trades must not wipe out what the office typed for this one
    const useApp = fromApp && (!typed || !typed.at || (fromApp.value > 0 && fromApp.at && new Date(fromApp.at) > new Date(typed.at)));
    const percent = useApp ? { value: fromApp.value, source: 'payapp', payApplication: fromApp.number, date: fromApp.date } : typed ? { value: typed.value, source: 'typed', date: typed.date, by: typed.by } : null;
    const budgetHours = pt.budget_hours === null ? null : Number(pt.budget_hours), addedHours = r2(added.get(pt.id) ?? 0);
    return { id: pt.id, projectId: pt.project_id, name: pt.name, budgetHours, addedHours, typedPercent: typed ? { value: typed.value, date: typed.date, by: typed.by } : null, percent,
      ...standing({ budgetHours, addedHours, worked: worked.get(pt.id) ?? 0, percent: percent?.value ?? null }) };
  });
}

// What the Labor tab shows. Hours only.
export async function overview(projectId) {
  const trades = (await load([projectId])).map(({ projectId: _p, ...t }) => t);
  const [o] = await q(`SELECT COALESCE(SUM(hours) FILTER (WHERE whole_job),0)::float8 AS whole, COALESCE(SUM(hours) FILTER (WHERE NOT whole_job AND project_trade_id IS NULL),0)::float8 AS loose FROM labor_entries WHERE project_id=$1`, [projectId]);
  const withBudget = trades.filter((t) => t.budget !== null), sum = (list, k) => r2(list.reduce((n, t) => n + t[k], 0));
  // tradesOver: how many trades are past their own budget, so the total line cannot hide one behind another trade's spare hours
  return { trades, wholeJobHours: r2(o.whole), projectLevelHours: r2(o.loose),
    totals: { budget: withBudget.length ? sum(withBudget, 'budget') : null, workedOnBudget: sum(withBudget, 'worked'), tradesOver: withBudget.filter((t) => t.hoursLeft < 0).length, worked: r2(sum(trades, 'worked') + o.whole + o.loose) },
    rules: { amberPct: AMBER_PCT, redPct: RED_PCT, projectionFromPct: PROJECTION_FROM_PCT, overPct: OVER_PCT } };
}

// A number of hours or a percent as typed: '' or null clears it.
function typedNumber(v, label, { min, max, above = false }) {
  if (v === '' || v === null) return null;
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n) || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) throw bad(`${label} must be a number with at most two decimals.`);
  if (above ? n <= min : n < min) throw bad(above ? `${label} must be more than ${min}. Leave it empty for no budget.` : `${label} cannot be below ${min}.`);
  if (n > max) throw bad(`${label} cannot be more than ${max.toLocaleString('en-US')}.`);
  return Math.round(n * 100) / 100;
}

// The office types or corrects a trade's Budget Hours and Percent Complete. Only what is sent changes. A typed percent is stamped
// with this moment and the person, so a pay application submitted later takes over and one submitted earlier does not.
export async function save(projectId, ptId, user, b) {
  const sets = [], vals = [ptId, projectId];
  if (b?.budgetHours !== undefined) { vals.push(typedNumber(b.budgetHours, 'Budget Hours', { min: 0, max: 999999, above: true })); sets.push(`budget_hours=$${vals.length}`); }
  if (b?.percentComplete !== undefined) {
    const p = typedNumber(b.percentComplete, 'Percent Complete', { min: 0, max: 100 });
    vals.push(p); sets.push(`percent_complete=$${vals.length}`); sets.push(`percent_complete_at=${p === null ? 'NULL' : 'now()'}`);
    vals.push(p === null ? null : user?.id ?? null); sets.push(`percent_complete_by=$${vals.length}`);
  }
  if (!sets.length) throw bad('Nothing to save.');
  const r = await q(`UPDATE project_trades SET ${sets.join(', ')} WHERE id=$1 AND project_id=$2 RETURNING id`, vals);
  if (!r.length) throw new HttpError(404, 'Trade not found on this project.');
  if (b?.budgetHours !== undefined) await rearm(projectId);
  return (await overview(projectId)).trades.find((t) => t.id === ptId);
}

// ------------------------------------------------------------------ alerts
// Three alerts per trade: 80% of the budget hours used, all of them used, and projected to finish more than 10% over. Each goes to
// the owner and to the Project Managers on that project (an alert in the platform and the staff alert email), once.
// Raised by the periodic check and not at the moment hours are saved: hours change in many places (clock out, a day added by hand, the
// office fixing a punch, a change request, a recalculation), and the projection also moves when a pay application is submitted or a
// percent is typed. One check that reads everything catches all of them and cannot slow down or break a clock-out.
// Once: labor_budget_alerts remembers what was raised. An alert can be raised again only after the budget was raised (typed higher,
// or an approved change order added hours) and the trade dropped back under the line. Hours corrected downward alone do not re-arm
// it, so a number hovering at the line never sends the same alert again and again.
// Reaching 100% without having been told about 80% sends only the 100% alert; the 80% one is marked as raised.
// Safe to run twice, or twice at the same moment: every alert carries a key the database refuses a second time.
// Trades with no budget, inactive projects and deleted projects raise nothing.
const KINDS = ['100', '80', 'projected'];
const holds = (t, kind) => (kind === '100' ? t.level === 'red' : kind === '80' ? t.level === 'red' || t.level === 'amber' : t.projectedOver);
// An alert already raised may be raised again once the trade is back under its line with a higher budget than when it was raised.
const rearmed = (t, kind, row) => row?.active && !holds(t, kind) && t.budget > Number(row.budget_hours);
// Run right when a budget may have gone up (Budget Hours typed, a change order saved): the hourly check alone could miss it when
// enough hours are posted before the next check to put the trade over the new line too, and the alert would then stay silent.
// It never stops the save it follows.
export async function rearm(projectId) {
  try {
    const trades = (await load([projectId])).filter((t) => t.budget !== null); if (!trades.length) return;
    for (const row of await q('SELECT project_trade_id, kind, active, budget_hours FROM labor_budget_alerts WHERE active AND project_trade_id = ANY($1::uuid[])', [trades.map((t) => t.id)])) {
      if (rearmed(trades.find((t) => t.id === row.project_trade_id), row.kind, row)) await q('UPDATE labor_budget_alerts SET active=false WHERE project_trade_id=$1 AND kind=$2', [row.project_trade_id, row.kind]);
    }
  } catch (err) { console.error('labor budget alerts not re-armed:', err.message); }
}
function wording(t, kind, project) {
  const used = `${hrs(t.worked)} of ${hrs(t.budget)} budget hours worked (${t.percentUsed}%)`;
  if (kind === '80') return { title: `Labor at ${AMBER_PCT}% of budget: ${project} · ${t.name}`, body: `${t.name}: ${used}. ${hrs(Math.max(0, t.hoursLeft))} hours left.` };
  if (kind === '100') return { title: `Labor budget used up: ${project} · ${t.name}`, body: `${t.name}: ${used}.${t.hoursLeft < 0 ? ` ${hrs(-t.hoursLeft)} hours over the budget.` : ' No hours left.'}` };
  const from = t.percent.source === 'payapp' ? `Pay Application ${t.percent.payApplication}` : `the percent typed${t.percent.date ? ' on ' + t.percent.date : ''}`;
  // just past the line (10.04% over) rounds to 10%: say more than 10%, which is the rule
  return { title: `Labor projected ${t.overPct <= OVER_PCT ? `more than ${OVER_PCT}` : t.overPct}% over budget: ${project} · ${t.name}`, body: `${t.name}: ${hrs(t.worked)} hours worked at ${t.percent.value}% complete (from ${from}) projects ${hrs(t.projected)} hours at finish, ${hrs(t.overHours)} over the budget of ${hrs(t.budget)}.` };
}
export async function budgetAlerts() {
  try {
    const projects = new Map((await q(`SELECT p.id, p.name FROM projects p WHERE p.active AND EXISTS (SELECT 1 FROM project_trades pt WHERE pt.project_id=p.id AND pt.budget_hours IS NOT NULL)`)).map((p) => [p.id, p.name]));
    if (!projects.size) return { raised: 0 };
    const trades = (await load([...projects.keys()])).filter((t) => t.budget !== null);
    const state = new Map((await q('SELECT a.project_trade_id, a.kind, a.round, a.active, a.budget_hours FROM labor_budget_alerts a WHERE a.project_trade_id = ANY($1::uuid[])', [trades.map((t) => t.id)])).map((r) => [`${r.project_trade_id}:${r.kind}`, r]));
    const people = new Map(), owners = await q('SELECT id, role, access FROM app_users WHERE active AND role = ANY($1::text[])', [SUPER]);
    const toTell = async (projectId) => people.get(projectId) ?? people.set(projectId, [...owners, ...await q(`SELECT u.id, u.role, u.access FROM app_users u JOIN project_members m ON m.user_id=u.id WHERE u.active AND u.role='Project Manager' AND m.project_id=$1`, [projectId])].filter((u) => can(u, 'projects'))).get(projectId);
    let raised = 0;
    for (const t of trades) {
      try {   // one trade that cannot be handled never stops the others
        const due = KINDS.filter((k) => holds(t, k) && !state.get(`${t.id}:${k}`)?.active), quiet = due.includes('100') ? ['80'] : [];
        for (const kind of KINDS) {
          const row = state.get(`${t.id}:${kind}`);
          if (!due.includes(kind)) {   // back under the line with a higher budget than when it was raised: it may be raised again
            if (rearmed(t, kind, row)) await q('UPDATE labor_budget_alerts SET active=false WHERE project_trade_id=$1 AND kind=$2', [t.id, kind]);
            continue;
          }
          const round = (row?.round ?? 0) + 1;
          if (!quiet.includes(kind)) {
            const w = wording(t, kind, projects.get(t.projectId)), link = `#/projects/${t.projectId}/labor`;
            for (const u of await toTell(t.projectId)) {
              await notifyUser(u.id, { kind: 'labor_budget', title: w.title, body: `${w.body} Open the project's Labor tab.`, link, dedupe: `labor:${t.id}:${kind}:${round}` });
              await emailUser(u.id, { subject: w.title, dedupe: `alert:labor:${t.id}:${kind}:${round}:${u.id}`, text: (base) => `Project: ${projects.get(t.projectId)}\n${w.body}\n\nHours come from the Time Clock days costed to this trade. Budget Hours and Percent Complete are kept on the project's Labor tab.${base ? `\n\nOpen the Labor tab: ${base}/${link}` : ''}` });
            }
            raised++;
          }
          // marked only after everyone was told, so a failure is tried again at the next check (the keys above keep anyone from being told twice)
          await q(`INSERT INTO labor_budget_alerts(project_trade_id,kind,round,active,budget_hours) VALUES ($1,$2,$3,true,$4)
                   ON CONFLICT (project_trade_id, kind) DO UPDATE SET round=EXCLUDED.round, active=true, budget_hours=EXCLUDED.budget_hours, raised_at=now() WHERE NOT labor_budget_alerts.active`, [t.id, kind, round, t.budget]);
        }
      } catch (err) { console.error('labor budget alert not raised for one trade:', err.message); }
    }
    return { raised };
  } catch (err) { console.error('labor budget alerts', err.message); return { raised: 0 }; }
}
