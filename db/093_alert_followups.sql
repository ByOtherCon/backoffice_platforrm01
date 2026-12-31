-- Follow-up alert emails for messages and to-dos: the first alert email goes out when a message or a to-do reaches a person; a second
-- goes 24 hours later and a third and last 3 days after the second, unless the person opened or answered the conversation, or acted on
-- the to-do. One row (a "chain") per person and conversation, or per person and to-do. A row is written only at the moment a first
-- alert is sent, so nothing that was sent before this table existed is ever reminded about.
CREATE TABLE IF NOT EXISTS alert_followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('message','todo')),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,        -- who the alert went to
  thread_id uuid REFERENCES threads(id) ON DELETE CASCADE,                 -- a deleted conversation or to-do takes its chain with it
  todo_id uuid REFERENCES todos(id) ON DELETE CASCADE,
  from_id uuid REFERENCES app_users(id) ON DELETE SET NULL,                -- who wrote or assigned it (named in the reminder)
  round int NOT NULL DEFAULT 1,                                            -- goes up each time the chain starts again (a newer message, assigned again)
  stage int NOT NULL DEFAULT 1 CHECK (stage BETWEEN 1 AND 3),              -- the last alert sent: 1 first, 2 reminder, 3 final reminder
  first_sent_at timestamptz NOT NULL DEFAULT now(),
  last_sent_at timestamptz NOT NULL DEFAULT now(),                         -- when the alert of this stage was put in the outbox; the next one also waits on the time it really left (email_outbox.sent_at)
  closed_at timestamptz,                                                   -- set when the person acted, or the chain stopped for another reason
  closed_reason text,
  CHECK ((kind = 'message' AND thread_id IS NOT NULL AND todo_id IS NULL) OR (kind = 'todo' AND todo_id IS NOT NULL AND thread_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS alert_followups_thread ON alert_followups(user_id, thread_id);   -- never two chains for one person and conversation
CREATE UNIQUE INDEX IF NOT EXISTS alert_followups_todo ON alert_followups(user_id, todo_id);
CREATE INDEX IF NOT EXISTS alert_followups_due ON alert_followups(last_sent_at) WHERE closed_at IS NULL AND stage < 3;
