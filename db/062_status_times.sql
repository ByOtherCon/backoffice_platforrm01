-- How long each lead spends in each estimating status, to find where the estimating process gets clogged.
-- One row per stay in a status: when the lead entered it, when it left (empty while it is still there) and who moved it there
-- (empty when the system did: a new lead from email, the clean-up sweep, a split). "estimated" marks rows rebuilt from older records below.
CREATE TABLE IF NOT EXISTS opportunity_status_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id uuid NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  status text NOT NULL,
  entered_at timestamptz NOT NULL,
  left_at timestamptz,
  changed_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  estimated boolean NOT NULL DEFAULT false,
  CHECK (left_at IS NULL OR left_at >= entered_at)
);
CREATE INDEX IF NOT EXISTS opportunity_status_log_opp ON opportunity_status_log(opportunity_id, entered_at);
CREATE UNIQUE INDEX IF NOT EXISTS opportunity_status_log_open ON opportunity_status_log(opportunity_id) WHERE left_at IS NULL;   -- one current status per lead

-- ---- backfill: the history of every existing lead not logged yet, as well as the records allow
-- Exact: each "Status changed A → B by ..." System note (its time and the person who wrote it).
-- Estimates (estimated = true):
--   * the status a lead started in, when it has no status note (taken as New at the time the lead was created);
--   * Accepted on the accepted date, Submitted on the first submission date, Awarded on the awarded date, Declined / Decided Not To Submit
--     at the declined time, each used only when no note records that move; a date with no time is taken as noon Eastern, and never later
--     than the next move a note records;
--   * the current status, when the notes and dates do not end in it (it is then taken to start when the last known stay ended);
--   * notes of a bundled duplicate moved to the kept lead, so the kept lead can show the duplicate's early moves.
WITH labels(label, status, rank) AS (VALUES ('New', 'New', 0), ('Reviewing', 'Reviewing', 1), ('Accepted', 'Accepted', 2), ('Started', 'Started', 3), ('Submitted', 'Submitted', 4),
    ('Declined', 'Declined', 5), ('Decided Not To Submit', 'Decided Not To Submit', 5), ('Awarded', 'Awarded', 5), ('Not Awarded', 'Not Awarded', 5),
    ('No Communication From GC', 'No Communication', 5), ('No Communication', 'No Communication', 5)),
ev AS (   -- every status change a note records
  SELECT DISTINCT ON (n.id) n.opportunity_id AS opp, n.created_at AS at, t.status, t.rank, n.user_id AS who, f.status AS from_status
  FROM opportunity_notes n JOIN labels t ON n.body LIKE '% → ' || t.label || ' by %' LEFT JOIN labels f ON n.body LIKE 'Status changed ' || f.label || ' → %'
  WHERE n.kind = 'System' AND n.body LIKE 'Status changed % → %' ORDER BY n.id, length(t.label) DESC),
first_ev AS (SELECT DISTINCT ON (opp) opp, from_status FROM ev ORDER BY opp, at),
noon AS (SELECT o.id AS opp, o.created_at, o.status AS cur, o.estimator_id, o.added_by,
    (o.accepted_date + time '12:00') AT TIME ZONE 'America/New_York' AS accepted_at,
    (SELECT (MIN(s.submitted_date) + time '12:00') AT TIME ZONE 'America/New_York' FROM submissions s WHERE s.opportunity_id = o.id AND s.voided_at IS NULL) AS submitted_at,
    (SELECT s.estimator_id FROM submissions s WHERE s.opportunity_id = o.id AND s.voided_at IS NULL ORDER BY s.submitted_date, s.version LIMIT 1) AS submitted_by,
    CASE WHEN o.status = 'Awarded' THEN (o.awarded_date + time '12:00') AT TIME ZONE 'America/New_York' END AS awarded_at,
    CASE WHEN o.status IN ('Declined', 'Decided Not To Submit') THEN o.declined_at END AS declined_at
  FROM opportunities o),
dated AS (   -- moves known only from a date on the lead
  SELECT n.opp, x.status, x.rank, x.who, x.at FROM noon n
  CROSS JOIN LATERAL (VALUES ('Accepted', 2, n.estimator_id, n.accepted_at), ('Submitted', 4, n.submitted_by, n.submitted_at), ('Awarded', 5, n.estimator_id, n.awarded_at), (n.cur, 5, NULL::uuid, n.declined_at)) AS x(status, rank, who, at)
  WHERE x.at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ev WHERE ev.opp = n.opp AND ev.status = x.status)),
points AS (
  SELECT n.opp, n.created_at AS at, 0 AS kind, 0 AS rank, COALESCE(f.from_status, 'New') AS status, n.added_by AS who, f.opp IS NULL AS estimated FROM noon n LEFT JOIN first_ev f ON f.opp = n.opp
  UNION ALL SELECT opp, at, 1, rank, status, who, false FROM ev
  UNION ALL SELECT d.opp, GREATEST(n.created_at, LEAST(d.at, (SELECT MIN(ev.at) FROM ev WHERE ev.opp = d.opp AND ev.rank > d.rank))), 1, d.rank, d.status, d.who, true FROM dated d JOIN noon n ON n.opp = d.opp),
last_point AS (SELECT DISTINCT ON (opp) opp, at, status FROM points ORDER BY opp, at DESC, kind DESC, rank DESC),
all_points AS (
  SELECT * FROM points
  UNION ALL SELECT n.opp, l.at, 2, 9, n.cur, NULL::uuid, true FROM noon n JOIN last_point l ON l.opp = n.opp WHERE l.status <> n.cur),
ordered AS (SELECT p.*, LAG(status) OVER w AS prev FROM all_points p WINDOW w AS (PARTITION BY opp ORDER BY at, kind, rank)),
stays AS (SELECT opp, status, at, who, estimated, LEAD(at) OVER w AS next_at, LEAD(estimated) OVER w AS next_estimated FROM ordered WHERE prev IS DISTINCT FROM status WINDOW w AS (PARTITION BY opp ORDER BY at, kind, rank))
INSERT INTO opportunity_status_log(opportunity_id, status, entered_at, left_at, changed_by, estimated)
SELECT opp, status, at, next_at, who, estimated OR COALESCE(next_estimated, false) FROM stays
WHERE NOT EXISTS (SELECT 1 FROM opportunity_status_log l WHERE l.opportunity_id = stays.opp);   -- leads already logged are left as they are

-- ---- from now on: every status change is recorded by the database itself, whichever part of the app makes it
-- (a person, the clean-up sweep, a submission, an award, a split or a bundle). The app names the person with set_config('app.user_id', ...).
CREATE OR REPLACE FUNCTION log_opportunity_status() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE who uuid := NULLIF(current_setting('app.user_id', true), '')::uuid; at timestamptz := clock_timestamp();
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
  UPDATE opportunity_status_log SET left_at = GREATEST(at, entered_at) WHERE opportunity_id = NEW.id AND left_at IS NULL;
  INSERT INTO opportunity_status_log(opportunity_id, status, entered_at, changed_by) VALUES (NEW.id, NEW.status, at, who);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS opportunity_status_log ON opportunities;
CREATE TRIGGER opportunity_status_log AFTER INSERT OR UPDATE OF status ON opportunities FOR EACH ROW EXECUTE FUNCTION log_opportunity_status();
