-- Vendor payments, statement reminders and statement reconciling (Compliance, Vendor Balances).

-- The day of the month the vendor closes its statement (1 to 31). Empty when the vendor sends no statement.
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS statement_day int CHECK (statement_day BETWEEN 1 AND 31);

-- A payment made to a vendor as a whole (check, ACH, card). It is applied to the oldest open bills first; what is left over is a
-- credit on the vendor's account and is applied to the next bills entered.
CREATE TABLE IF NOT EXISTS vendor_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  paid_date date NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  method text CHECK (method IN ('Check','ACH','Card','Cash','Other')),
  reference text,
  note text,
  document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vendor_payments_supplier ON vendor_payments(supplier_id, paid_date);
-- the share of a vendor payment applied to one bill; removing the vendor payment removes its shares
ALTER TABLE supplier_payments ADD COLUMN IF NOT EXISTS vendor_payment_id uuid REFERENCES vendor_payments(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS supplier_payments_vendor_payment ON supplier_payments(vendor_payment_id);

-- A vendor statement uploaded each billing cycle, and its lines, matched against what was entered.
CREATE TABLE IF NOT EXISTS vendor_statements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  statement_date date NOT NULL,
  closing_balance numeric(14,2),
  document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  read_warnings jsonb NOT NULL DEFAULT '[]',
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vendor_statements_supplier ON vendor_statements(supplier_id, statement_date);
CREATE TABLE IF NOT EXISTS vendor_statement_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  statement_id uuid NOT NULL REFERENCES vendor_statements(id) ON DELETE CASCADE,
  seq int NOT NULL DEFAULT 0,
  kind text NOT NULL CHECK (kind IN ('Charge','Credit','Payment','Finance Charge')),
  line_date date,
  reference text,
  description text,
  job_hint text,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'Open' CHECK (status IN ('Open','Matched','Added','Explained')),
  supplier_invoice_id uuid REFERENCES supplier_invoices(id) ON DELETE SET NULL,
  vendor_payment_id uuid REFERENCES vendor_payments(id) ON DELETE SET NULL,
  supplier_payment_id uuid REFERENCES supplier_payments(id) ON DELETE SET NULL,
  note text,
  resolved_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  resolved_at timestamptz
);
CREATE INDEX IF NOT EXISTS vendor_statement_lines_statement ON vendor_statement_lines(statement_id, seq);

-- bills added from a statement line
ALTER TABLE supplier_invoices DROP CONSTRAINT IF EXISTS supplier_invoices_source_check;
ALTER TABLE supplier_invoices ADD CONSTRAINT supplier_invoices_source_check CHECK (source IN ('Manual','AI','QuickBooks','Import','Statement'));
