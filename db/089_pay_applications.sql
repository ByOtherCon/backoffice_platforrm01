-- Pay applications: a project's schedule of values, and the numbered applications for payment made from it.
-- (The table sov_lines from the first schema was never used and is left alone.)
--
-- pay_sov_lines : one line of the schedule. A line comes from a trade (its original contract amount) or from one approved change order.
--                 Before the first application the office may split a source over several lines; the lines of one source add up to it.
--   kind             'Trade' or 'Change Order' (kept on the line, so a line whose change order was deleted still says where it came from)
--   change_order_id  the change order it came from; empty for a trade line, and emptied when that change order is deleted
--   seq              the order on the schedule (item 1, 2, 3)
CREATE TABLE IF NOT EXISTS pay_sov_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects_all(id) ON DELETE CASCADE,
  project_trade_id uuid NOT NULL REFERENCES project_trades(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'Trade' CHECK (kind IN ('Trade','Change Order')),
  change_order_id uuid REFERENCES change_orders(id) ON DELETE SET NULL,
  seq integer NOT NULL DEFAULT 0,
  description text NOT NULL CHECK (length(description) BETWEEN 1 AND 300),
  scheduled_value numeric(14,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pay_sov_lines_project ON pay_sov_lines(project_id, seq);

-- pay_applications : application 1, 2, 3 of a project. Draft changes nothing in billing. Submitted made the invoice and is locked.
--   retainage_pct   the project's percent when it was submitted (a Draft follows the project)
--   invoice_number  the invoice it made in Progress Billing (client_invoices rows of that number carry pay_application_id)
-- A later document about one application (a lien waiver, a signed copy) hangs on pay_applications.id.
CREATE TABLE IF NOT EXISTS pay_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects_all(id) ON DELETE CASCADE,
  number integer NOT NULL CHECK (number > 0),
  period_to date NOT NULL,
  status text NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Submitted')),
  retainage_pct numeric(5,2) CHECK (retainage_pct IS NULL OR retainage_pct BETWEEN 0 AND 100),
  invoice_number text,
  invoice_date date,
  due_date date,
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  submitted_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  submitted_at timestamptz,
  UNIQUE (project_id, number)
);

-- pay_application_lines : what one application says about one schedule line.
--   this_period, stored : typed by the office (work completed this period; materials presently stored, a to-date figure)
--   the other columns are written when the application is submitted, so a submitted application always prints as it was sent:
--   item_no, description, kind, scheduled_value, previous (column D), previous_stored, previous_retainage, retainage (this period's)
CREATE TABLE IF NOT EXISTS pay_application_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pay_application_id uuid NOT NULL REFERENCES pay_applications(id) ON DELETE CASCADE,
  sov_line_id uuid REFERENCES pay_sov_lines(id) ON DELETE SET NULL,
  this_period numeric(14,2) NOT NULL DEFAULT 0,
  stored numeric(14,2) NOT NULL DEFAULT 0,
  item_no integer, description text, kind text, project_trade_id uuid REFERENCES project_trades(id) ON DELETE SET NULL,
  scheduled_value numeric(14,2), previous numeric(14,2), previous_stored numeric(14,2), previous_retainage numeric(14,2), retainage numeric(14,2),
  UNIQUE (pay_application_id, sov_line_id)
);
CREATE INDEX IF NOT EXISTS pay_application_lines_line ON pay_application_lines(sov_line_id);

-- The invoice rows a submitted application made. They are ordinary Progress Billing rows; this only says where they came from, so they
-- are locked against edits there and a QuickBooks invoice with the same number is tied to them instead of being added a second time.
ALTER TABLE client_invoices ADD COLUMN IF NOT EXISTS pay_application_id uuid REFERENCES pay_applications(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS client_invoices_pay_application ON client_invoices(pay_application_id) WHERE pay_application_id IS NOT NULL;
