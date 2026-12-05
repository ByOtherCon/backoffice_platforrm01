-- Login time: each sign-in and sign-out, and how long each person is active in the platform per day.
-- Only office logins (app_users) are tracked; the time clock's crew sessions (employee_id) are not.

-- One row per sign-in: when, how (Password or Google), and when and how it ended.
CREATE TABLE IF NOT EXISTS user_sign_ins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  method text NOT NULL,
  signed_in_at timestamptz NOT NULL DEFAULT now(),
  signed_out_at timestamptz,
  ended_how text            -- 'Signed Out' (pressed Sign Out), 'Expired', or 'Session Ended' (password changed or login switched off)
);
CREATE INDEX IF NOT EXISTS user_sign_ins_user ON user_sign_ins(user_id, signed_in_at DESC);

-- Each session knows its sign-in row and when it was last used (written at most once a minute).
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS sign_in_id uuid REFERENCES user_sign_ins(id) ON DELETE SET NULL;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;

-- The person's latest activity mark across all their sessions, and the one before it (used to measure the gap).
CREATE TABLE IF NOT EXISTS user_presence (
  user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  last_active_at timestamptz NOT NULL,
  prev_active_at timestamptz
);

-- Totals per person and day (America/New_York), kept up to date as activity is marked so reports read them directly.
CREATE TABLE IF NOT EXISTS user_activity_days (
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  day date NOT NULL,
  minutes_active numeric(8,2) NOT NULL DEFAULT 0,
  first_activity timestamptz NOT NULL,
  last_activity timestamptz NOT NULL,
  sign_ins int NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
CREATE INDEX IF NOT EXISTS user_activity_days_day ON user_activity_days(day);

-- A session removed any other way than Sign Out (expired and cleared, password changed, login switched off) closes its sign-in row.
CREATE OR REPLACE FUNCTION close_sign_in() RETURNS trigger AS $$
BEGIN
  IF OLD.sign_in_id IS NOT NULL THEN
    UPDATE user_sign_ins SET signed_out_at = LEAST(now(), OLD.expires_at), ended_how = CASE WHEN OLD.expires_at <= now() THEN 'Expired' ELSE 'Session Ended' END
     WHERE id = OLD.sign_in_id AND signed_out_at IS NULL;
  END IF;
  RETURN OLD;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS sessions_close_sign_in ON sessions;
CREATE TRIGGER sessions_close_sign_in AFTER DELETE ON sessions FOR EACH ROW EXECUTE FUNCTION close_sign_in();
