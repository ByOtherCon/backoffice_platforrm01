-- Money owed to us: when an invoice to a GC is due, the record of every time it was chased, and the reminders to chase it.
--   payment_terms_days : the days the GC has to pay on this project (0 to 180). Empty means 30 days from the invoice date.
--                        An invoice that carries its own due date (from QuickBooks or typed in) keeps that date.
ALTER TABLE projects_all ADD COLUMN IF NOT EXISTS payment_terms_days integer CHECK (payment_terms_days IS NULL OR payment_terms_days BETWEEN 0 AND 180);
CREATE OR REPLACE VIEW projects AS SELECT * FROM projects_all WHERE deleted_at IS NULL;
-- One row per chase of one invoice. An invoice is kept as one row per trade, and QuickBooks can bring its rows in again, so the chase
-- is tied to the project and the invoice number (what the GC sees), not to one of those rows.
CREATE TABLE IF NOT EXISTS invoice_chases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects_all(id) ON DELETE CASCADE,
  invoice_number text NOT NULL,
  chased_on date NOT NULL,
  method text NOT NULL CHECK (method IN ('Email','Phone','Other')),
  note text,
  to_email text,                          -- where the reminder went: sent by the platform, or typed in To and logged with Log As Sent
  user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invoice_chases_invoice ON invoice_chases(project_id, invoice_number);
-- The reminders to chase: one row per invoice and step (7, 30 and 60 days overdue), so each is raised once however often the check runs.
CREATE TABLE IF NOT EXISTS invoice_overdue_alerts (
  project_id uuid NOT NULL REFERENCES projects_all(id) ON DELETE CASCADE,
  invoice_number text NOT NULL,
  step integer NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, invoice_number, step)
);
