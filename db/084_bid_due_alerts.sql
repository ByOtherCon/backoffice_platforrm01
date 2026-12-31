-- The alerts sent before a bid is due and before a lead closes by itself, one row per lead, kind of alert and bid date:
--   due2 = two days before the bid date, due1 = the day before, close = the day before the clean-up closes the lead.
-- due_key is the bid date the alert was about ('' for a lead with no bid date), so a lead whose bid date moves is alerted again.
-- For close it is the bid date, a bar and the day the lead closes, so a lead that is about to close a second time is alerted again.
CREATE TABLE IF NOT EXISTS opportunity_due_alerts (
  opportunity_id uuid NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  kind text NOT NULL,
  due_key text NOT NULL DEFAULT '',
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (opportunity_id, kind, due_key)
);
