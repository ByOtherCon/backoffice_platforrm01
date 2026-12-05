// Login time: records each office sign-in and sign-out, marks activity at most once a minute per session, and keeps
// active minutes per person and day (America/New_York) in user_activity_days so reports read totals directly.
// Active time is the sum of the gaps between a person's activity marks that are 15 minutes or less; a longer gap ends a stretch.
// The time clock's crew sessions (employee_id) are not tracked.
import { q } from './db.js';

export const MARK_EVERY_MS = 60_000;     // a session's activity is written at most once a minute
export const ACTIVE_GAP_MIN = 15;        // gaps between marks up to this many minutes count as active time
const TZ = 'America/New_York';

// Requests the page makes by itself on a timer. They do not mean the person is working, so they do not mark activity.
const BACKGROUND = [/^\/api\/messages\/badge$/];
export const isBackground = (url) => { const p = String(url || '').split('?')[0]; return BACKGROUND.some((re) => re.test(p)); };

// Called with the session's last mark (from the sign-in lookup). True when it is time to write a new mark.
export const markDue = (lastSeenAt, now = Date.now()) => !lastSeenAt || now - new Date(lastSeenAt).getTime() >= MARK_EVERY_MS;

// Writes one activity mark for the session and adds the gap since the person's previous mark (any session) to today's total.
// One statement: the session's mark (skipped if marked in the last minute), the person's latest mark, and the day row.
// A gap that runs past midnight is counted on the day it ends.
export async function markActivity(tokenHash, { signIn = false } = {}) {
  const [r] = await q(`
    WITH s AS (
      UPDATE sessions SET last_seen_at = now()
       WHERE token_hash = $1 AND user_id IS NOT NULL AND (last_seen_at IS NULL OR last_seen_at <= now() - interval '1 minute')
      RETURNING user_id, last_seen_at AS at),
    p AS (
      INSERT INTO user_presence(user_id, last_active_at) SELECT user_id, at FROM s
      ON CONFLICT (user_id) DO UPDATE SET prev_active_at = user_presence.last_active_at, last_active_at = GREATEST(user_presence.last_active_at, EXCLUDED.last_active_at)
      RETURNING user_id, prev_active_at AS prev, last_active_at AS at)
    INSERT INTO user_activity_days(user_id, day, minutes_active, first_activity, last_activity, sign_ins)
    SELECT user_id, (at AT TIME ZONE '${TZ}')::date,
           CASE WHEN prev IS NOT NULL AND at - prev <= interval '${ACTIVE_GAP_MIN} minutes' THEN extract(epoch FROM at - prev) / 60 ELSE 0 END,
           at, at, $2::int
      FROM p
    ON CONFLICT (user_id, day) DO UPDATE SET minutes_active = user_activity_days.minutes_active + EXCLUDED.minutes_active,
      first_activity = LEAST(user_activity_days.first_activity, EXCLUDED.first_activity), last_activity = GREATEST(user_activity_days.last_activity, EXCLUDED.last_activity),
      sign_ins = user_activity_days.sign_ins + EXCLUDED.sign_ins
    RETURNING minutes_active`, [tokenHash, signIn ? 1 : 0]);
  return !!r;
}

// A new sign-in row (method is 'Password' or 'Google'). Returns its id for the session.
export async function recordSignIn(userId, method) {
  const [r] = await q('INSERT INTO user_sign_ins(user_id, method) VALUES ($1,$2) RETURNING id', [userId, method]);
  return r.id;
}
// The person pressed Sign Out. (Sessions removed any other way are closed by the trigger in db/066_login_time.sql.)
export const recordSignOut = (tokenHash) => q(`UPDATE user_sign_ins SET signed_out_at = now(), ended_how = 'Signed Out' WHERE signed_out_at IS NULL AND id = (SELECT sign_in_id FROM sessions WHERE token_hash=$1)`, [tokenHash]);

// Times are shown as 24-hour HH:MM in the company's time zone, as the time clock reports show them.
const hm = (d) => (d ? new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(d)) : null);
const md = (d) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric' }).format(new Date(d));
const whenHm = (d) => (d ? `${md(d)}, ${hm(d)}` : null);   // a sign-in can be days old (sessions last 14 days), so it carries its date
const hours1 = (minutes) => Math.round(Number(minutes) / 6) / 10;   // minutes to hours, one decimal (the Admin card)
// The report keeps hours to four decimals so the week and month totals add up the real minutes; rounding each day first
// would lose up to 3 minutes a day (a day of 1 or 2 minutes would count as 0). The reports page shows two decimals.
export const reportHours = (minutes) => Math.round(Number(minutes) / 60 * 10000) / 10000;

// Report rows: one per person and day.
export async function dayRows() {
  const rows = await q(`
    SELECT d.day, u.name, u.email, u.role, d.minutes_active::float AS minutes, d.first_activity, d.last_activity, d.sign_ins,
           (SELECT min(si.signed_in_at) FROM user_sign_ins si WHERE si.user_id = d.user_id AND (si.signed_in_at AT TIME ZONE '${TZ}')::date = d.day) AS first_sign_in,
           date_trunc('week', d.day)::date AS week, to_char(d.day, 'YYYY-MM') AS month,
           date_trunc('week', d.day) = date_trunc('week', (now() AT TIME ZONE '${TZ}')::date) AS this_week,
           date_trunc('month', d.day) = date_trunc('month', (now() AT TIME ZONE '${TZ}')::date) AS this_month
      FROM user_activity_days d JOIN app_users u ON u.id = d.user_id
     ORDER BY d.day DESC, u.name`);
  return rows.map((r) => ({ date: r.day, week: r.week, month: r.month, user: r.name || r.email, email: r.email, role: r.role, firstSignIn: hm(r.first_sign_in), firstActivity: hm(r.first_activity), lastActivity: hm(r.last_activity), activeHours: reportHours(r.minutes), signIns: r.sign_ins, thisWeek: r.this_week, thisMonth: r.this_month }));
}

// The Admin card: who is signed in and active in the last 15 minutes, and today's active hours per person.
export async function today() {
  const now = await q(`
    SELECT DISTINCT ON (u.id) u.name, u.email, u.role, s.last_seen_at, si.method, si.signed_in_at
      FROM sessions s JOIN app_users u ON u.id = s.user_id LEFT JOIN user_sign_ins si ON si.id = s.sign_in_id
     WHERE s.expires_at > now() AND u.active AND s.last_seen_at > now() - interval '${ACTIVE_GAP_MIN} minutes'
     ORDER BY u.id, s.last_seen_at DESC`);
  const day = await q(`
    SELECT u.name, u.email, d.minutes_active::float AS minutes, d.first_activity, d.last_activity, d.sign_ins
      FROM user_activity_days d JOIN app_users u ON u.id = d.user_id
     WHERE d.day = (now() AT TIME ZONE '${TZ}')::date ORDER BY d.minutes_active DESC, u.name`);
  const [{ date }] = await q(`SELECT (now() AT TIME ZONE '${TZ}')::date AS date`);
  return {
    date,
    now: now.sort((a, b) => b.last_seen_at - a.last_seen_at).map((r) => ({ user: r.name || r.email, role: r.role, lastActive: hm(r.last_seen_at), method: r.method, signedIn: whenHm(r.signed_in_at) })),
    today: day.map((r) => ({ user: r.name || r.email, activeHours: hours1(r.minutes), firstActivity: hm(r.first_activity), lastActivity: hm(r.last_activity), signIns: r.sign_ins })),
  };
}
