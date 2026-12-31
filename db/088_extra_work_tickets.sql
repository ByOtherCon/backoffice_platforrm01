-- Extra work tickets from the field. A supervisor (or the office) writes down work the GC asked for that is not in the contract:
-- who asked, crew hours by trade, materials and photos. The GC's superintendent signs it on the phone, or it is saved Not Signed
-- with a reason. The office then makes one pending change order from it. A ticket carries no price: the price is on the change order.
CREATE TABLE IF NOT EXISTS extra_work_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number bigserial UNIQUE,                                  -- "Ticket 12" on the screens, the alerts and the PDF
  project_id uuid NOT NULL REFERENCES projects_all(id) ON DELETE CASCADE,
  work_date date NOT NULL,
  request text NOT NULL,                                    -- what the GC asked for
  asked_by_name text NOT NULL,
  asked_by_company text NOT NULL,
  labor jsonb NOT NULL DEFAULT '[]'::jsonb,                 -- [{ tradeId, trade, people, hours }]: hours are for each person
  materials jsonb NOT NULL DEFAULT '[]'::jsonb,             -- [{ description, quantity, unit }]
  status text NOT NULL DEFAULT 'Open' CHECK (status IN ('Open','Signed','Not Signed','Void')),
  employee_id uuid REFERENCES employees(id) ON DELETE SET NULL,      -- the supervisor who wrote it on the time clock
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,       -- or the office person who wrote it on the project
  signed_name text,                                         -- the printed name typed by the person who signed
  signature_png bytea,                                      -- the signature as drawn, checked to be a real PNG before it is kept
  signed_at timestamptz,                                    -- the server's time, never the phone's
  not_signed_reason text,
  closed_at timestamptz,                                    -- when it was first signed or saved Not Signed: the 7-day reminder counts from here
  office_note text,
  void_reason text, voided_at timestamptz, voided_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  change_order_id uuid REFERENCES change_orders(id) ON DELETE SET NULL,   -- the one change order made from it; a deleted change order frees the ticket
  stale_alert_at timestamptz,                               -- the owner was told once that it has waited over 7 days
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'Signed' OR (signed_name IS NOT NULL AND signature_png IS NOT NULL AND signed_at IS NOT NULL)),
  CHECK (status <> 'Not Signed' OR not_signed_reason IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS extra_work_tickets_project ON extra_work_tickets(project_id, work_date DESC);
CREATE INDEX IF NOT EXISTS extra_work_tickets_employee ON extra_work_tickets(employee_id, work_date DESC);
-- one change order belongs to at most one ticket
CREATE UNIQUE INDEX IF NOT EXISTS extra_work_tickets_co ON extra_work_tickets(change_order_id) WHERE change_order_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS extra_work_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES extra_work_tickets(id) ON DELETE CASCADE,
  seq int NOT NULL DEFAULT 0,
  name text NOT NULL,
  mime text NOT NULL,
  size bigint NOT NULL,
  storage_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS extra_work_photos_ticket ON extra_work_photos(ticket_id, seq);
