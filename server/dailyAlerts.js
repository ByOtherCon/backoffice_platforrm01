// The one daily alert email. Every business day (Monday to Friday, never a United States bank holiday) from 7:00 AM Eastern, each person
// gets ONE email listing the platform alerts raised since their last daily email that they have not read in the platform, under plain
// headings. Nothing to list: no email. Alerts raised on a weekend, a holiday or after that morning's email wait for the next business
// day. No alert emails on its own any more, except an injury report (timeclock.js), which still emails at once as well.
//
// Messages and to-dos keep their three steps inside this email (their chains are rows in alert_followups, see messaging.js): listed as
// new in the first daily email after they arrive; listed again under Reminders in the next business day's email, about a day later
// (counted from when that one really left), if the person has not opened the conversation or acted on the to-do; and once more as a
// Final Reminder in the first daily email about three days after the Reminder really left. Then never again.
//
// Safe and exact:
//  - once per person and day: the person's row in alert_digests is the claim, taken in the same transaction that puts the email in the
//    outbox and marks its alerts as emailed. Two timers, two servers or a restart cannot send a second one, and a stop halfway leaves
//    nothing marked and nothing claimed.
//  - the server was down at 7:00: the email goes when it is back up, any time that business day; otherwise the next business day.
//  - mail cannot leave the platform (nothing connected): nothing is claimed and nothing piles up; the alerts wait for the first
//    business morning mail works again.
//  - only this run sends a daily email, and only on that email's own business day (sendQueued leaves them alone for every other run),
//    so one can never leave on a weekend, on a holiday or as a second email on a later day.
//  - a send that fails is not sent again as it is: the next run (five minutes later, or the next business morning) takes it back and
//    builds one fresh email with everything not yet emailed, checked again. The chains move on only once an email has really left.
//  - a person who is inactive, has no email address or was added today has the day claimed with no email, so switching them on or
//    giving them an address later today does not send them one mid-day; they are in the next business day's email.
//  - checked when the email is built: a conversation the person is no longer in, a to-do that is done or went to someone else, an
//    alert whose record was deleted and an alert about a lead that is New (again) are left out. An alert already under a person's bell
//    is still listed after their role or projects change: the email shows nothing the bell does not.
import { q, tx } from './db.js';
import { baseUrl } from './bids.js';
import { alertsCanSend, sendQueued, dailySent, SEND_BATCH } from './compliance.js';
import { todayEastern } from '../src/lib/estimating.ts';
import { isBankBusinessDay } from '../src/lib/workflow.ts';

export const DAILY_ALERT_HOUR = 7;                 // 7:00 AM Eastern: the daily email goes out from this hour on
export const REMINDER_HOURS = { 1: 24, 2: 72 };    // hours after the daily email that listed it as new (1) or as a Reminder (2) really left
// (counted from the start of the hour that email left in, so the few minutes between one morning's run and the next never push a reminder
// back a day; a wait can therefore be up to an hour short of 24 or 72: the rule is "the next business day's email" and "about three days")
export const MAX_PER_HEADING = 15;                 // a longer list shows its newest ones and ends with "and N more in the platform"; Reminders are never cut

// The heading each kind of alert is listed under, in this order. A kind not named here goes under Other.
const HEADINGS = [['Messages', ['message']], ['To-Dos', ['todo']], ['Payments', ['approval', 'receivable', 'statement']], ['Projects', ['changeorder', 'extra_work', 'labor_budget', 'Delivery']],
  ['Estimating', ['estimating', 'followup']], ['Compliance', ['compliance', 'nto']], ['Time Clock', ['time', 'injury']], ['Account Security', ['security']]];
const headingOf = (kind) => HEADINGS.find(([, kinds]) => kinds.includes(kind))?.[0] ?? 'Other';
const ORDER = ['Reminders', ...HEADINGS.map(([h]) => h), 'Other'];

const hourEastern = (d) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(d));
const easternTime = (d) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(d)) + ' Eastern';
const easternDay = (d) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(d));
const longDay = (day) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
const listNames = (a) => (a.length < 3 ? a.join(' and ') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
// Photos are not in the email: the line says how many there are and where to see them.
const photoNote = (n, where) => (n ? ` (${n === 1 ? 'A photo is' : `${n} photos are`} attached: open the ${where} in the platform to see ${n === 1 ? 'it' : 'them'}.)` : '');
const clip = (s, n) => { const x = String(s ?? '').replace(/\s+/g, ' ').trim(); return x.length > n ? x.slice(0, n) + '…' : x; };

// An alert about a record that is no longer there is left out. The record is read from the alert's own key or its link; an alert
// that names no record (a list page, a reminder to upload a statement) is always listed.
const UUID = '([0-9a-f]{8}-[0-9a-f-]{27})';
const RECORDS = [[new RegExp(`^ewt:(?:stale:)?${UUID}`), 'extra_work_tickets'], [new RegExp(`^cosign:${UUID}`), 'esign_envelopes'], [new RegExp(`^(?:lead-mail|bid-due):${UUID}`), 'opportunities'],
  [new RegExp(`^labor:${UUID}`), 'project_trades'], [new RegExp(`^(?:req|app|rej):${UUID}`), 'payment_requests'], [new RegExp(`^inj:${UUID}`), 'time_entries'], [new RegExp(`^todocomment:${UUID}`), 'todos']];
async function stillThere(t, n) {
  const key = String(n.dedupe_key || '');
  for (const [re, table] of RECORDS) {
    const id = key.match(re)?.[1]; if (!id) continue;
    if (table === 'todos') return (await t('SELECT 1 FROM todos WHERE id=$1 AND (created_by=$2 OR assigned_to=$2)', [id, n.user_id])).length > 0;   // a comment on a to-do that is still theirs
    if (!(await t(`SELECT 1 FROM ${table} WHERE id=$1${table === 'opportunities' ? ` AND merged_into IS NULL AND status <> 'New'` : ''}`, [id])).length) return false;   // table: one of the fixed names above; a lead that went back to New has no alert of any kind
  }
  const project = String(n.link || '').match(new RegExp(`^#/projects/${UUID}`))?.[1];
  return !project || (await t('SELECT 1 FROM projects WHERE id=$1', [project])).length > 0;   // a deleted project is not in this list
}

// What one person's email lists right now. Chains that no longer apply are closed and alerts whose record is gone are marked, here.
async function gather(t, u, now) {
  const lines = [], carried = [], noted = [];
  const add = (heading, at, title, body, link) => lines.push({ heading, at, title: clip(title, 300), body, link });   // a title is one line: a line break typed into a subject or a lead name cannot make a heading or a link of its own
  const chains = await t(`SELECT f.id, f.kind, f.thread_id, f.todo_id, f.round, f.stage, f.first_sent_at, COALESCE(w.name, w.email) AS from_name FROM alert_followups f LEFT JOIN app_users w ON w.id=f.from_id
    WHERE f.user_id=$1 AND f.closed_at IS NULL AND f.carry_outbox_id IS NULL AND (f.stage=0 OR (f.stage=1 AND date_trunc('hour', f.last_sent_at) <= $2::timestamptz - make_interval(hours => $3::int)) OR (f.stage=2 AND date_trunc('hour', f.last_sent_at) <= $2::timestamptz - make_interval(hours => $4::int)))
    ORDER BY f.first_sent_at, f.id FOR UPDATE OF f`, [u.id, now, REMINDER_HOURS[1], REMINDER_HOURS[2]]);
  for (const f of chains) {
    const stop = (reason) => t('UPDATE alert_followups SET closed_at=$2, closed_reason=$3 WHERE id=$1', [f.id, now, reason]);
    const mark = f.stage === 1 ? 'Reminder: ' : f.stage === 2 ? 'Final Reminder: ' : '', listed = f.stage ? ` First listed in your daily email of ${easternDay(f.first_sent_at)}.` : '';
    if (f.kind === 'message') {
      const [th] = await t('SELECT th.subject FROM threads th JOIN thread_members tm ON tm.thread_id=th.id AND tm.user_id=$2 WHERE th.id=$1', [f.thread_id, u.id]);
      if (!th) { await stop('removed'); continue; }   // no longer in the conversation
      const unread = await t(`SELECT m.id, COALESCE(s.name, s.email) AS who, m.body, m.created_at FROM messages m JOIN app_users s ON s.id=m.sender_id JOIN thread_members tm ON tm.thread_id=m.thread_id AND tm.user_id=$2
        WHERE m.thread_id=$1 AND m.sender_id <> $2 AND (tm.last_read_at IS NULL OR m.created_at > tm.last_read_at) ORDER BY m.created_at`, [f.thread_id, u.id]);
      if (!unread.length) { await stop('read'); continue; }
      const n = unread.length, who = listNames([...new Set(unread.map((x) => x.who))]), last = unread.at(-1);
      const pics = photoNote((await t(`SELECT count(*)::int AS n FROM message_photos WHERE owner_kind='message' AND owner_id = ANY($1::uuid[])`, [unread.map((x) => x.id)]))[0].n, 'conversation');
      add(f.stage ? 'Reminders' : 'Messages', last.created_at, `${mark}${f.stage ? 'Message: ' : ''}${th.subject}`,
        `${n === 1 ? 'An unread message' : `${n} unread messages`} from ${who}${f.stage ? ' that you have not opened.' : `${clip(last.body, 200) ? ': ' + clip(last.body, 200) : '.'}`}${f.stage ? '' : pics}${listed}${f.stage === 2 ? ' This is the final reminder: nothing more will be emailed about this conversation unless a new message arrives in it.' : ''}`, `#/messages/${f.thread_id}`);
    } else {
      const [td] = await t(`SELECT title, priority, due_date::text AS due, notes, status, assigned_to, (SELECT count(*)::int FROM message_photos WHERE owner_kind='todo' AND owner_id=todos.id) AS photos FROM todos WHERE id=$1`, [f.todo_id]);
      if (!td || td.status !== 'Open' || td.assigned_to !== u.id) { await stop(td?.status === 'Done' ? 'done' : 'reassigned'); continue; }
      const who = f.from_name || 'A teammate';
      add(f.stage ? 'Reminders' : 'To-Dos', f.first_sent_at, `${mark}${f.stage ? 'To-Do: ' : ''}${td.title}`,
        `${f.stage ? `Assigned to you by ${who}, and nothing has been done on it yet.` : `Assigned to you by ${who}.`} Priority: ${td.priority}.${td.due ? ` Due: ${td.due}.` : ''}${!f.stage && td.notes ? ` ${clip(td.notes, 200)}` : ''}${f.stage ? '' : photoNote(td.photos, 'to-do')}${listed}${f.stage ? ` To stop the reminders, mark it done or add a comment on it.${f.stage === 2 ? ' This is the final reminder: nothing more will be emailed about this to-do.' : ''}` : ''}`, '#/messages/todos');
    }
    carried.push(f);
  }
  // Every other alert: raised since the last daily email (never in one yet) and not read or cleared in the platform. A new message and
  // a to-do given to the person come from their chains above, where only opening the conversation or acting on the to-do counts.
  const alerts = await t(`SELECT id, user_id, kind, title, body, link, dedupe_key, created_at FROM notifications WHERE user_id=$1 AND emailed_at IS NULL AND read_at IS NULL AND cleared_at IS NULL
    AND NOT (kind='message' OR (kind='todo' AND COALESCE(dedupe_key,'') NOT LIKE 'todocomment:%')) ORDER BY created_at, id FOR UPDATE`, [u.id]);
  const gone = [];   // (the overdue invoice alert is a list of invoices: its text is not cut part-way)
  for (const n of alerts) { if (await stillThere(t, n)) { noted.push(n.id); add(headingOf(n.kind), n.created_at, n.title, clip(n.body, n.kind === 'receivable' ? 3000 : 500), n.link); } else gone.push(n.id); }
  if (gone.length) await t('UPDATE notifications SET emailed_at=$2 WHERE id = ANY($1::uuid[])', [gone, now]);
  return { lines, carried, noted };
}

function compose(u, day, lines, base) {
  const n = lines.length, name = clip(u.name, 100), out = [`Hello${name ? ' ' + name : ''},`, '', `You have ${n} alert${n === 1 ? '' : 's'} in by Other Desk Platform that you have not opened yet.`];
  for (const h of ORDER) {
    const mine = lines.filter((l) => l.heading === h); if (!mine.length) continue;
    out.push('', '', `${h.toUpperCase()} (${mine.length})`);
    // over the cap the newest are printed (the list is oldest first). Reminders are all printed: each one uses up a step, so none may go unseen.
    const shown = h === 'Reminders' ? mine : mine.slice(-MAX_PER_HEADING);
    for (const l of shown) out.push('', l.title, ...(l.body ? [l.body] : []), `Raised ${easternTime(l.at)}`, ...(base && /^#\//.test(l.link || '') ? [`Open: ${base}/${l.link}`] : []));
    if (mine.length > shown.length) out.push('', `and ${mine.length - shown.length} more in the platform.`);
  }
  out.push('', '', `This email goes out once each business day at ${DAILY_ALERT_HOUR}:00 AM Eastern, and only when there is something to list. Alerts raised after it, on a weekend or on a bank holiday are in the next business day's email. Every alert is also under the bell in the platform${base ? `: ${base}` : '.'}`, '');
  return { subject: `Your Alerts For ${longDay(day)}: ${n} Item${n === 1 ? '' : 's'}`, body: out.join('\n') };
}

// One person, one day. Gives back 1 when an email was put in the outbox.
const digestFor = (u, day, now, base) => tx(async (t) => {
  if (!(await t('INSERT INTO alert_digests(user_id,day) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING 1', [u.id, day])).length) return 0;   // another run has this person's day
  const { lines, carried, noted } = await gather(t, u, now);
  if (!lines.length) return 0;   // nothing to list: no email; the day stays claimed, so what comes later today waits for the next business day
  const mail = compose(u, day, lines, base);
  const [o] = await t(`INSERT INTO email_outbox(to_email,subject,body,kind,related_id,dedupe_key) VALUES ($1,$2,$3,'user_alert',$4,$5) ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`, [u.email, mail.subject, mail.body, u.id, `alert:daily:${u.id}:${day}`]);
  if (!o) throw new Error('the daily alert email could not be put in the outbox');   // everything above is undone with it; the next run looks again
  if (noted.length) await t('UPDATE notifications SET emailed_at=$2, emailed_in=$3 WHERE id = ANY($1::uuid[])', [noted, now, o.id]);
  for (const f of carried) await t('UPDATE alert_followups SET carry_outbox_id=$2, carry_stage=$3 WHERE id=$1', [f.id, o.id, f.stage + 1]);
  await t('UPDATE alert_digests SET items=$3, outbox_id=$4 WHERE user_id=$1 AND day=$2', [u.id, day, lines.length, o.id]);
  return 1;
});

// A daily email that did not leave is never sent later as it is: one whose send failed, or one still waiting from an earlier day (the
// server stopped before sending). It is taken out of the outbox, its alerts and chains are free again, and for today the person's
// claim is undone, so this run builds them one fresh email with today's checks. Nothing is lost and nobody gets two.
const takeBack = (day) => tx(async (t) => {
  const ids = (await t(`SELECT id FROM email_outbox WHERE kind='user_alert' AND dedupe_key LIKE 'alert:daily:%' AND (status='Failed' OR (status='Queued' AND dedupe_key NOT LIKE '%:' || $1)) FOR UPDATE`, [day])).map((o) => o.id);
  if (!ids.length) return 0;
  await t('UPDATE notifications SET emailed_at=NULL, emailed_in=NULL WHERE emailed_in = ANY($1::uuid[])', [ids]);
  await t('UPDATE alert_followups SET carry_outbox_id=NULL, carry_stage=NULL WHERE carry_outbox_id = ANY($1::uuid[])', [ids]);
  await t('DELETE FROM alert_digests WHERE outbox_id = ANY($1::uuid[]) AND day=$2', [ids, day]);
  await t('DELETE FROM email_outbox WHERE id = ANY($1::uuid[])', [ids]);
  return ids.length;
});

// Run every few minutes. `now` is passed in so a test does not wait for the clock.
export async function dailyAlertEmails(now = new Date()) {
  const day = todayEastern(now);
  if (!isBankBusinessDay(day) || hourEastern(now) < DAILY_ALERT_HOUR) return { day, queued: 0, sent: 0, skipped: !isBankBusinessDay(day) ? 'not a business day' : 'before the hour' };
  if (!(await alertsCanSend())) return { day, queued: 0, sent: 0, skipped: 'mail not connected' };
  await dailySent();
  await takeBack(day);
  // a person who is inactive or has no email address gets nothing, now or later: what was waiting for them is closed, not saved up
  await q(`UPDATE alert_followups f SET closed_at=$1, closed_reason=CASE WHEN u.active THEN 'no email' ELSE 'inactive' END, carry_outbox_id=NULL, carry_stage=NULL FROM app_users u WHERE u.id=f.user_id AND f.closed_at IS NULL AND (NOT u.active OR COALESCE(u.email,'')='')`, [now]);
  await q(`UPDATE notifications n SET emailed_at=$1 FROM app_users u WHERE u.id=n.user_id AND n.emailed_at IS NULL AND (NOT u.active OR COALESCE(u.email,'')='')`, [now]);
  // their day is claimed with no email, so being switched on or given an address later today does not send them one mid-day
  await q(`INSERT INTO alert_digests(user_id,day) SELECT id, $1 FROM app_users WHERE NOT active OR COALESCE(email,'')='' ON CONFLICT DO NOTHING`, [day]);
  let base = ''; try { base = baseUrl(); } catch { /* the server does not know its address: the email goes without links */ }
  const people = await q(`SELECT u.id, u.email, u.name FROM app_users u WHERE u.active AND COALESCE(u.email,'') <> '' AND NOT EXISTS (SELECT 1 FROM alert_digests d WHERE d.user_id=u.id AND d.day=$1) ORDER BY u.email`, [day]);
  let queued = 0;
  for (const u of people) { try { queued += await digestFor(u, day, now, base); } catch (e) { console.error('daily alert email', e.message); } }   // one person who cannot be done never stops the others; they are tried again at the next run
  // This run is the only sender of daily emails, so it sends on every run, not only when it queued something: an email left waiting
  // (the server stopped, or more than one batch) leaves five minutes later at most. A full batch means there may be more: go on.
  let sent = 0;
  for (let i = 0; i < 40; i++) {
    const r = await sendQueued({ only: 'user_alert', daily: day, at: now }).catch((e) => { console.error('alert email not sent:', e.message); return { sent: 0, failed: 0 }; });
    sent += r.sent; if (r.sent + r.failed < SEND_BATCH) break;
  }
  return { day, queued, sent };
}
