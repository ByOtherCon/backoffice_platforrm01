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
-- Exact: each "Status changed A → B by ..." System note (its time and the person who wrote it), with these exceptions:
--   * a note written before the lead was created is left out (it came from a bundled duplicate, whose notes moved to the kept lead);
--   * a move into New or Reviewing after the lead was already Accepted or later is left out, unless the lead was Declined or Decided Not
--     To Submit in between: accepted work only goes back to New or Reviewing from those two, so the note is a bundled duplicate's.
-- Estimates (estimated = true):
--   * the status a lead started in, when it has no status note (taken as New at the time the lead was created);
--   * Accepted on the accepted date, Submitted on the first submission date, Awarded on the awarded date, Declined / Decided Not To Submit
--     at the declined time, each used only when no note records that move; a date with no time is taken as noon Eastern, never later than
--     now or than the next move a note records, and never earlier than the last move a note records before it;
--   * the current status, when the notes and dates do not end in it (it is then taken to start when the last known stay ended);
--   * on a lead that had duplicates bundled into it, the kept moves among New, Reviewing, Declined and Decided Not To Submit: a duplicate is
--     never accepted, so these are the only moves its notes can record, and they cannot always be told from the lead's own;
--   * each GC's own proposal of a job split by GC (P…-B, P…-C): the job's history up to the split, taken from the main lead's (below).
DROP TABLE IF EXISTS pg_temp.status_log_todo;
CREATE TEMP TABLE status_log_todo AS SELECT o.id FROM opportunities o WHERE NOT EXISTS (SELECT 1 FROM opportunity_status_log l WHERE l.opportunity_id = o.id);   -- leads already logged are left as they are
WITH labels(label, status, rank) AS (VALUES ('New', 'New', 0), ('Reviewing', 'Reviewing', 1), ('Accepted', 'Accepted', 2), ('Started', 'Started', 3), ('Submitted', 'Submitted', 4),
    ('Declined', 'Declined', 5), ('Decided Not To Submit', 'Decided Not To Submit', 5), ('Awarded', 'Awarded', 5), ('Not Awarded', 'Not Awarded', 5),
    ('No Communication From GC', 'No Communication', 5), ('No Communication', 'No Communication', 5)),
ev AS (   -- every status change a note records, from the time the lead was created
  SELECT DISTINCT ON (n.id) n.opportunity_id AS opp, n.created_at AS at, t.status, t.rank, n.user_id AS who, f.status AS from_status
  FROM opportunity_notes n JOIN status_log_todo d ON d.id = n.opportunity_id JOIN opportunities o ON o.id = n.opportunity_id
  JOIN labels t ON n.body LIKE '% → ' || t.label || ' by %' LEFT JOIN labels f ON n.body LIKE 'Status changed ' || f.label || ' → %'
  WHERE n.kind = 'System' AND n.body LIKE 'Status changed % → %' AND n.created_at >= o.created_at ORDER BY n.id, length(t.label) DESC),
ev_ok AS (   -- without a bundled duplicate's moves into New or Reviewing that came after the lead was accepted
  SELECT e.*, e.status IN ('New', 'Reviewing', 'Declined', 'Decided Not To Submit') AND COALESCE(e.from_status, 'New') IN ('New', 'Reviewing', 'Declined', 'Decided Not To Submit')
    AND EXISTS (SELECT 1 FROM opportunities x WHERE x.merged_into = e.opp) AS estimated
  FROM ev e
  WHERE NOT (e.rank <= 1 AND EXISTS (SELECT 1 FROM ev a WHERE a.opp = e.opp AND a.rank >= 2 AND a.at < e.at
    AND NOT EXISTS (SELECT 1 FROM ev r WHERE r.opp = e.opp AND r.status IN ('Declined', 'Decided Not To Submit') AND r.at >= a.at AND r.at < e.at)))),
first_ev AS (SELECT DISTINCT ON (opp) opp, from_status FROM ev_ok ORDER BY opp, at),
noon AS (SELECT o.id AS opp, o.created_at, o.status AS cur, o.estimator_id, o.added_by,
    (o.accepted_date + time '12:00') AT TIME ZONE 'America/New_York' AS accepted_at,
    (SELECT (MIN(s.submitted_date) + time '12:00') AT TIME ZONE 'America/New_York' FROM submissions s WHERE s.opportunity_id = o.id AND s.voided_at IS NULL) AS submitted_at,
    (SELECT s.estimator_id FROM submissions s WHERE s.opportunity_id = o.id AND s.voided_at IS NULL ORDER BY s.submitted_date, s.version LIMIT 1) AS submitted_by,
    CASE WHEN o.status = 'Awarded' THEN (o.awarded_date + time '12:00') AT TIME ZONE 'America/New_York' END AS awarded_at,
    CASE WHEN o.status IN ('Declined', 'Decided Not To Submit') THEN o.declined_at END AS declined_at
  FROM opportunities o JOIN status_log_todo d ON d.id = o.id),
dated AS (   -- moves known only from a date on the lead
  SELECT n.opp, x.status, x.rank, x.who, x.at FROM noon n
  CROSS JOIN LATERAL (VALUES ('Accepted', 2, n.estimator_id, n.accepted_at), ('Submitted', 4, n.submitted_by, n.submitted_at), ('Awarded', 5, n.estimator_id, n.awarded_at), (n.cur, 5, NULL::uuid, n.declined_at)) AS x(status, rank, who, at)
  WHERE x.at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ev_ok ev WHERE ev.opp = n.opp AND ev.status = x.status)),
points AS (
  SELECT n.opp, n.created_at AS at, 0 AS kind, 0 AS rank, COALESCE(f.from_status, 'New') AS status, n.added_by AS who, f.opp IS NULL AS estimated FROM noon n LEFT JOIN first_ev f ON f.opp = n.opp
  UNION ALL SELECT opp, at, 1, rank, status, who, estimated FROM ev_ok
  UNION ALL SELECT d.opp, GREATEST(n.created_at, b.before_at, LEAST(d.at, now(), b.after_at)), 1, d.rank, d.status, d.who, true FROM dated d JOIN noon n ON n.opp = d.opp
    CROSS JOIN LATERAL (SELECT (SELECT MIN(ev.at) FROM ev_ok ev WHERE ev.opp = d.opp AND ev.rank > d.rank) AS after_at) a
    CROSS JOIN LATERAL (SELECT (SELECT MAX(ev.at) FROM ev_ok ev WHERE ev.opp = d.opp AND ev.rank < d.rank AND ev.at < COALESCE(a.after_at, 'infinity')) AS before_at, a.after_at) b),
last_point AS (SELECT DISTINCT ON (opp) opp, at, status FROM points ORDER BY opp, at DESC, kind DESC, rank DESC),
all_points AS (
  SELECT * FROM points
  UNION ALL SELECT n.opp, l.at, 2, 9, n.cur, NULL::uuid, true FROM noon n JOIN last_point l ON l.opp = n.opp WHERE l.status <> n.cur),
ordered AS (SELECT p.*, LAG(status) OVER w AS prev FROM all_points p WINDOW w AS (PARTITION BY opp ORDER BY at, kind, rank)),
stays AS (SELECT opp, status, at, who, estimated, LEAD(at) OVER w AS next_at, LEAD(estimated) OVER w AS next_estimated FROM ordered WHERE prev IS DISTINCT FROM status WINDOW w AS (PARTITION BY opp ORDER BY at, kind, rank))
INSERT INTO opportunity_status_log(opportunity_id, status, entered_at, left_at, changed_by, estimated)
SELECT opp, status, at, next_at, who, estimated OR COALESCE(next_estimated, false) FROM stays;

-- Each GC's own proposal of a job split by GC starts as Started at the split, with the main lead's estimator and accepted date. Its history
-- up to the split is the main lead's: the main lead's stays up to the split are copied to it (as estimates) in place of its own, the one the
-- main lead was in at the split (Started) lasting until the proposal's own next move. The split is when "Started as its own proposal" was
-- noted on it (its creation, when there is no such note).
DROP TABLE IF EXISTS pg_temp.status_log_split;
CREATE TEMP TABLE status_log_split AS
SELECT s.id AS opp, s.split_group AS main, COALESCE((SELECT MIN(n.created_at) FROM opportunity_notes n WHERE n.opportunity_id = s.id AND n.kind = 'System' AND n.body LIKE 'Started as its own proposal for %'), s.created_at) AS at
FROM opportunities s JOIN status_log_todo d ON d.id = s.id WHERE s.split_group IS NOT NULL AND s.split_group <> s.id;
DELETE FROM status_log_split f WHERE NOT EXISTS (SELECT 1 FROM opportunity_status_log m WHERE m.opportunity_id = f.main AND m.entered_at <= f.at);
DELETE FROM opportunity_status_log l USING status_log_split f WHERE l.opportunity_id = f.opp AND l.entered_at <= f.at;
INSERT INTO opportunity_status_log(opportunity_id, status, entered_at, left_at, changed_by, estimated)
SELECT f.opp, m.status, m.entered_at,
  CASE WHEN m.left_at IS NULL OR m.left_at > f.at THEN (SELECT MIN(l.entered_at) FROM opportunity_status_log l WHERE l.opportunity_id = f.opp) ELSE m.left_at END, m.changed_by, true
FROM status_log_split f JOIN opportunity_status_log m ON m.opportunity_id = f.main AND m.entered_at <= f.at;
DROP TABLE status_log_split;
DROP TABLE status_log_todo;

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
