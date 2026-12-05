// Time in each estimating status: how long accepted leads stay Accepted, Started, Submitted and after, to find where estimating gets clogged.
// The database records every status change itself (table opportunity_status_log, migration 062); this file reads it for the report and the
// dashboard card. Times are calendar days with one decimal; a status the lead is still in counts up to now.
import { q } from './db.js';
import { statusName } from '../src/lib/workflow.ts';

// Names the person making a change inside a transaction, so the status log records who moved the lead (cleared when the transaction ends).
export const asUser = (t, user) => t(`SELECT set_config('app.user_id', $1, true)`, [user?.id ? String(user.id) : '']);

// The statuses an accepted lead moves through, in order, with the report column for each. Decided Not To Submit can still go to Declined.
export const STAGES = [['Accepted', 'daysAccepted'], ['Started', 'daysStarted'], ['Submitted', 'daysSubmitted'], ['No Communication', 'daysNoCommunication'], ['Not Awarded', 'daysNotAwarded'], ['Awarded', 'daysAwarded'], ['Decided Not To Submit', 'daysNotSubmitted'], ['Declined', 'daysDeclined']];
// A lead brought back from Decided Not To Submit can also go back to New or Reviewing: that time, after it was first accepted, has its own column
// (its time in New and Reviewing before it was accepted is not counted).
export const BACK = ['New', 'Reviewing'];
// The statuses the dashboard card counts: work an estimator has in hand.
export const PIPELINE = ['Accepted', 'Started', 'Submitted'];
const d1 = (n) => (n == null ? null : Math.round(Number(n) * 10) / 10);
const DAYS = (from, to) => `EXTRACT(EPOCH FROM (${to} - ${from})) / 86400`;

// One row per lead that was ever Accepted (bundled duplicates left out): the days spent in each status, added up when it was there more than once.
export async function leadRows() {
  const rows = await q(`SELECT o.id, o.proposal_id, o.name, o.gc_name, o.project_type, o.accepted_date, o.status, u.name AS estimator, u.email AS estimator_email,
      COALESCE(json_object_agg(s.status, s.days) FILTER (WHERE s.status IS NOT NULL), '{}') AS days,
      (SELECT ${DAYS('l.entered_at', 'now()')} FROM opportunity_status_log l WHERE l.opportunity_id=o.id AND l.left_at IS NULL) AS in_status,
      (SELECT MIN(entered_at) FROM opportunity_status_log l WHERE l.opportunity_id=o.id AND l.status='Accepted') AS accepted_at,
      (SELECT MIN(entered_at) FROM opportunity_status_log l WHERE l.opportunity_id=o.id AND l.status='Submitted') AS submitted_at,
      (SELECT COUNT(*) FROM opportunity_status_log l WHERE l.opportunity_id=o.id AND l.status='Started' AND EXISTS (SELECT 1 FROM opportunity_status_log p WHERE p.opportunity_id=o.id AND p.status='Submitted' AND p.left_at = l.entered_at))::int AS reopened,
      (SELECT SUM(${DAYS('l.entered_at', 'COALESCE(l.left_at, now())')}) FROM opportunity_status_log l WHERE l.opportunity_id=o.id AND l.status = ANY($1::text[])
        AND l.entered_at > (SELECT MIN(a.entered_at) FROM opportunity_status_log a WHERE a.opportunity_id=o.id AND a.status='Accepted')) AS back,
      bool_or(s.estimated) AS estimated
    FROM opportunities o LEFT JOIN app_users u ON u.id=o.estimator_id
    LEFT JOIN (SELECT opportunity_id, status, SUM(${DAYS('entered_at', 'COALESCE(left_at, now())')}) AS days, bool_or(estimated) AS estimated FROM opportunity_status_log GROUP BY 1, 2) s ON s.opportunity_id=o.id
    WHERE o.merged_into IS NULL AND (o.accepted_date IS NOT NULL OR EXISTS (SELECT 1 FROM opportunity_status_log l WHERE l.opportunity_id=o.id AND l.status='Accepted'))
    GROUP BY o.id, u.name, u.email ORDER BY o.accepted_date DESC NULLS LAST, o.proposal_id DESC`, [BACK]);
  return rows.map((r) => {
    const days = Object.fromEntries(STAGES.map(([s, key]) => [key, r.days[s] == null ? null : d1(r.days[s])]));
    // the estimating work itself: Accepted plus Started (still counting while the lead is being worked on)
    const working = r.days.Accepted == null && r.days.Started == null ? null : d1((r.days.Accepted ?? 0) + (r.days.Started ?? 0));
    const accAt = r.accepted_at ?? (r.accepted_date ? new Date(r.accepted_date + 'T12:00:00-05:00') : null);
    return { id: r.id, proposalId: r.proposal_id, name: r.name, gc: r.gc_name, estimator: r.estimator || r.estimator_email || '(none)', type: r.project_type === 'Office / Medical / Other' ? 'Medical / Office' : r.project_type, acceptedDate: r.accepted_date,
      status: statusName(r.status), daysInStatus: d1(r.in_status), ...days, daysBackInReview: d1(r.back), daysWorking: working,
      daysToSubmit: r.submitted_at && accAt ? d1(Math.max(0, (new Date(r.submitted_at) - new Date(accAt)) / 864e5)) : null, reopened: r.reopened, estimated: !!r.estimated };
  });
}

// The dashboard card: leads in each working status right now, with how long they have been in it (average and the oldest).
// Everyone sees their own leads; managers also get the whole company and each estimator's line.
export async function pipeline(user, { company = false } = {}) {
  const rows = await q(`SELECT o.id, o.name, o.proposal_id, o.status, o.estimator_id, COALESCE(u.name, u.email, '(none)') AS estimator, ${DAYS('l.entered_at', 'now()')} AS days
    FROM opportunities o JOIN opportunity_status_log l ON l.opportunity_id=o.id AND l.left_at IS NULL LEFT JOIN app_users u ON u.id=o.estimator_id
    WHERE o.merged_into IS NULL AND o.status = ANY($1::text[])`, [PIPELINE]);
  const sum = (list) => PIPELINE.map((status) => {
    const in_ = list.filter((r) => r.status === status), old = in_.reduce((a, r) => (!a || r.days > a.days ? r : a), null);
    return { status, label: statusName(status), count: in_.length, avgDays: in_.length ? d1(in_.reduce((n, r) => n + Number(r.days), 0) / in_.length) : null, oldest: old ? { id: old.id, name: old.name, proposalId: old.proposal_id, days: d1(old.days) } : null };
  });
  const out = { mine: sum(rows.filter((r) => r.estimator_id === user.id)) };
  if (company) {
    out.company = sum(rows);
    const names = [...new Set(rows.map((r) => r.estimator))].sort((a, b) => a.localeCompare(b));
    out.byEstimator = names.map((estimator) => ({ estimator, stages: sum(rows.filter((r) => r.estimator === estimator)) }));
  }
  return out;
}
