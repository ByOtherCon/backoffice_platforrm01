-- What a bid email already changed on a lead (a new bid date, an addendum), one row per lead and change. The Gmail feed reads a
-- thread again whenever a message is added to it; this is how the same email never adds a second note or a second alert.
CREATE TABLE IF NOT EXISTS opportunity_mail_events (
  opportunity_id uuid NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  event_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (opportunity_id, event_key)
);

-- When a person last typed the bid due date: a bid email written before that never changes the date back.
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS due_edited_at timestamptz;
