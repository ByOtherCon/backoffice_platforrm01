-- A signed change order: when the signature request of a change order's PDF is finished the office is told, once.
-- signed_alert_at remembers that the alert for a request was raised, so the same finished request never raises it again.
ALTER TABLE esign_envelopes ADD COLUMN IF NOT EXISTS signed_alert_at timestamptz;
-- Requests that were already finished before this change are marked as told: nobody gets an alert about an old signature.
UPDATE esign_envelopes SET signed_alert_at = COALESCE(completed_at, now()) WHERE status = 'completed' AND signed_alert_at IS NULL;
-- When a change order was added, for the age of a pending one on the Change Orders list. Change orders added before this change
-- have no date here (it was never kept); new ones get it by themselves.
ALTER TABLE change_orders ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE change_orders ALTER COLUMN created_at SET DEFAULT now();
