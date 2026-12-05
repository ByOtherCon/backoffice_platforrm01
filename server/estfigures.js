// The figures strip at the top of the Estimating page. Two kinds of figure:
//  - period figures: counted for the chosen period (This Month by default), each by its own date
//    (accepted on, submitted on, awarded on, marked Not Awarded on, declined on);
//  - right-now figures: what is open today (New, Reviewing, Working Now, Follow-ups Due, Awaiting Award), whatever the period.
import { q } from './db.js';
import { bad, dateStr } from './http.js';
import * as E from '../src/lib/estimating.ts';
import * as W from '../src/lib/workflow.ts';

export const PERIODS = ['month', 'lastMonth', 'quarter', 'year', 'all', 'custom'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n) => String(n).padStart(2, '0');
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();   // m is 1-12
const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const short = (s) => { const [y, m, d] = s.split('-').map(Number); return `${MONTH_NAMES[m - 1].slice(0, 3)} ${d}, ${y}`; };

// The first and last day (YYYY-MM-DD, Eastern) of the chosen period, and the words shown for it. All Time has no limits (null).
export function periodRange(period, from, to, today = E.todayEastern()) {
  const p = PERIODS.includes(period) ? period : 'month';
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  if (p === 'month') return { period: p, from: ymd(y, m, 1), to: ymd(y, m, lastDay(y, m)), label: `This Month (${MONTH_NAMES[m - 1]} ${y})` };
  if (p === 'lastMonth') { const ly = m === 1 ? y - 1 : y, lm = m === 1 ? 12 : m - 1; return { period: p, from: ymd(ly, lm, 1), to: ymd(ly, lm, lastDay(ly, lm)), label: `Last Month (${MONTH_NAMES[lm - 1]} ${ly})` }; }
  if (p === 'quarter') { const qs = Math.floor((m - 1) / 3) * 3 + 1, qe = qs + 2; return { period: p, from: ymd(y, qs, 1), to: ymd(y, qe, lastDay(y, qe)), label: `This Quarter (Q${(qs + 2) / 3} ${y}: ${MONTH_NAMES[qs - 1].slice(0, 3)} – ${MONTH_NAMES[qe - 1].slice(0, 3)})` }; }
  if (p === 'year') return { period: p, from: ymd(y, 1, 1), to: ymd(y, 12, 31), label: `This Year (${y})` };
  if (p === 'all') return { period: p, from: null, to: null, label: 'All Time' };
  const f = dateStr(from, 'From date', true), t = dateStr(to, 'To date', true);
  if (f > t) throw bad('The From date must be on or before the To date.');
  return { period: p, from: f, to: t, label: `${short(f)} – ${short(t)}` };
}

const inRange = (d, r) => !!d && (!r.from || d >= r.from) && (!r.to || d <= r.to);
const eastern = (ts) => (ts ? E.todayEastern(new Date(ts)) : null);
const cents = (n) => Math.round(Number(n || 0) * 100);

// The day each lead was last marked Not Awarded, read from its status history (every status change writes a System note).
export async function lostDates(ids) {
  if (!ids.length) return new Map();
  const rows = await q(`SELECT opportunity_id AS id, max((created_at AT TIME ZONE 'America/New_York')::date)::text AS d FROM opportunity_notes
    WHERE opportunity_id = ANY($1::uuid[]) AND kind='System' AND body LIKE 'Status changed % → Not Awarded by %' GROUP BY opportunity_id`, [ids]);
  return new Map(rows.map((r) => [r.id, r.d]));
}

// all: every lead (loadAll); mine: the leads counted for the chosen person (or all of them); range: from periodRange.
export function figures({ all, mine, scope, range, lost, today = E.todayEastern() }) {
  const submittedIn = mine.map((o) => [o, o.submissions.filter((s) => inRange(s.date, range))]).filter(([, ss]) => ss.length);
  const won = mine.filter((o) => o.status === 'Awarded' && inRange(o.awardedDate, range));
  // A lead marked Not Awarded before the status history existed (migration 012 renamed Lost without a note) counts on its last
  // submission date, or on its due date when it has no submission.
  const lostIn = mine.filter((o) => o.status === 'Not Awarded' && inRange(lost.get(o.id) ?? o.lastSubmission?.date ?? o.due, range));
  const fu = mine.filter((o) => o.followup);
  return {
    scope, period: range,
    // counted for the period
    accepted: mine.filter((o) => inRange(o.acceptedDate, range)).length,
    submitted: submittedIn.length,
    submittedValue: submittedIn.reduce((n, [, ss]) => n + cents(ss.at(-1).price), 0) / 100,   // the last price sent in the period, once per lead
    awarded: won.length,
    awardedValue: won.reduce((n, o) => n + cents(o.lastSubmission?.price ?? o.total), 0) / 100,
    lost: lostIn.length,
    winRate: won.length + lostIn.length ? Math.round((won.length / (won.length + lostIn.length)) * 1000) / 10 : null,   // awarded ÷ (awarded + not awarded), in percent
    // a lead declined before declined_at existed (migration 012 turned No Bid into these without it) counts on the day it was last seen, as in list()
    declined: mine.filter((o) => ['Declined', 'Decided Not To Submit'].includes(o.status) && inRange(eastern(o.declinedAt ?? o.lastSeenAt), range)).length,
    // right now, whatever the period; New and Reviewing are always company-wide
    openLeads: all.filter((o) => W.inBids(o.status)).length,
    reviewing: all.filter((o) => o.status === 'Reviewing').length,
    working: mine.filter((o) => ['Accepted', 'Started'].includes(o.status)).length,
    awaitingFollowUp: fu.filter((o) => o.followup.status === 'Active' && o.followup.due && o.followup.due <= today).length + fu.filter((o) => o.followup.status === 'Replied / Action Needed').length,
    interested: fu.filter((o) => ['Awaiting GC Award', 'Selected / Awaiting Contract'].includes(o.followup.status)).length,
  };
}
