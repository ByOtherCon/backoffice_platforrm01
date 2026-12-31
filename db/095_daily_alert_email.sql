-- One daily alert email per person. The separate alert emails stop (only an injury report still emails at once): every business day
-- at 7:00 AM Eastern each person gets one email listing the platform alerts raised since their last daily email that they have not
-- read in the platform. Messages and to-dos keep their three steps (new, Reminder, Final Reminder) inside that email.

-- When an alert was put in a daily email, and in which one (the outbox row). An alert is marked in the same transaction that puts the
-- email in the outbox, so it is never in two emails and never dropped. emailed_at with no emailed_in: left out on purpose (its record
-- is gone, or the person was inactive).
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS emailed_at timestamptz;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS emailed_in uuid;
-- No burst on the first morning: every alert raised before this change is counted as already emailed. They stay in the bell as they are.
UPDATE notifications SET emailed_at = created_at WHERE emailed_at IS NULL;
-- No alert ever for a lead that is New: alerts raised earlier for leads that are still New are taken out from under the bell (cleared;
-- the row stays, so the same alert is not raised again).
UPDATE notifications n SET cleared_at = now(), read_at = COALESCE(n.read_at, now()) FROM opportunities o WHERE n.kind='estimating' AND n.cleared_at IS NULL
  AND (n.dedupe_key LIKE 'lead-mail:%' OR n.dedupe_key LIKE 'bid-due:%') AND o.id::text = split_part(n.dedupe_key, ':', 2) AND o.status='New';
-- A separate alert email from before this change that is still waiting or failed in the outbox is taken out, so it does not go out on
-- its own afterwards: its alert stays under the bell and is counted as emailed above. An injury report email is kept; it still goes at once.
DELETE FROM email_outbox WHERE kind='user_alert' AND status <> 'Sent' AND COALESCE(dedupe_key,'') NOT LIKE 'alert:inj:%';
CREATE INDEX IF NOT EXISTS notifications_to_email ON notifications(user_id) WHERE emailed_at IS NULL AND read_at IS NULL;
CREATE INDEX IF NOT EXISTS notifications_emailed_in ON notifications(emailed_in) WHERE emailed_in IS NOT NULL;

-- One row per person and business day (Eastern): the claim that makes the daily email go out once, however many times the timer runs,
-- on however many servers, and across a restart. A day with nothing to list is claimed as well (items 0, no email), so what is raised
-- later that day waits for the next business day's email.
CREATE TABLE IF NOT EXISTS alert_digests (
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  day date NOT NULL,
  items int NOT NULL DEFAULT 0,
  outbox_id uuid,                                  -- the email in the outbox; NULL when there was nothing to list
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, day)
);

-- The message and to-do chains now move inside the daily email. Stage 0 is new: it arrived and has not been in a daily email yet.
-- 1: listed as new; 2: listed as Reminder; 3: listed as Final Reminder. A chain open before this change keeps its stage (its first
-- alert was already emailed), so its Reminder and Final Reminder simply come in the daily email.
ALTER TABLE alert_followups DROP CONSTRAINT IF EXISTS alert_followups_stage_check;
ALTER TABLE alert_followups ADD CONSTRAINT alert_followups_stage_check CHECK (stage BETWEEN 0 AND 3);
-- The daily email in the outbox that carries this chain's next stage, and which stage. The chain moves to that stage only when that
-- email has really left (its sent time then starts the wait for the next step); a chain being carried is not put in another email.
ALTER TABLE alert_followups ADD COLUMN IF NOT EXISTS carry_outbox_id uuid;
ALTER TABLE alert_followups ADD COLUMN IF NOT EXISTS carry_stage int;
CREATE INDEX IF NOT EXISTS alert_followups_carry ON alert_followups(carry_outbox_id) WHERE carry_outbox_id IS NOT NULL;
