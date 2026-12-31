-- Lien waivers (Florida progress-payment waivers, section 713.20, Florida Statutes).
--
-- lien_waivers        : a waiver the office produced for the GC, from an invoice in Progress Billing (and so from the pay application that
--                       made the invoice). Each row is one PDF: which kind, for how much, through which date, when and by whom. The PDF
--                       itself is kept on the project's documents. Nothing is signed here: the paper is signed by hand.
-- sub_payment_waivers : the waiver on file for one payment to a subcontractor: the signed waiver the sub sent back (a document), or
--                       "Not Required" with the reason. A payment with no row has no waiver on file yet.

-- a new kind of document, so the waivers can be found together on the Documents tab
ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_category_check;
ALTER TABLE documents ADD CONSTRAINT documents_category_check CHECK (category IN ('Contract','Proposal','COI','W-9','Exemption','Approved CO','Invoice','Client Invoice','Vendor Invoice','Receipt','Plans','Notice to Owner','Supplier Statement','Employee ID','Lien Waiver','Other'));

CREATE TABLE IF NOT EXISTS lien_waivers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects_all(id) ON DELETE CASCADE,
  invoice_number text NOT NULL,                             -- the invoice in Progress Billing it was produced for (one invoice can have a row per trade)
  pay_application_id uuid REFERENCES pay_applications(id) ON DELETE SET NULL,   -- the application that made that invoice, when one did
  kind text NOT NULL CHECK (kind IN ('Conditional','Unconditional')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),         -- the sum printed on the waiver: what the invoice asks for
  through_date date NOT NULL,                               -- labor, services or materials furnished through this date
  dated date NOT NULL,                                      -- the date printed on the waiver
  lienor text NOT NULL DEFAULT '',                          -- as printed: our company name at that moment (blank when none was set)
  customer text NOT NULL DEFAULT '',                        -- as printed: the GC
  owner_name text NOT NULL DEFAULT '',                      -- as printed: the owner of the property
  property text NOT NULL DEFAULT '',                        -- as printed: the project name and address
  document_id uuid REFERENCES documents(id) ON DELETE SET NULL,   -- the PDF; the row stays as the record when the file is deleted
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  superseded_at timestamptz                                 -- set when its invoice was removed (a reopened pay application, a deleted invoice): made for an earlier version
);
ALTER TABLE lien_waivers ADD COLUMN IF NOT EXISTS superseded_at timestamptz;
CREATE INDEX IF NOT EXISTS lien_waivers_project ON lien_waivers(project_id, invoice_number);

CREATE TABLE IF NOT EXISTS sub_payment_waivers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sub_payment_id uuid NOT NULL UNIQUE REFERENCES sub_payments(id) ON DELETE CASCADE,   -- one answer per payment; it goes when the payment is deleted
  status text NOT NULL CHECK (status IN ('On File','Not Required')),
  document_id uuid REFERENCES documents(id) ON DELETE CASCADE,    -- the signed waiver; deleting the file takes the "on file" away with it
  reason text,                                                    -- why none is needed
  recorded_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  own_file boolean NOT NULL DEFAULT true,                         -- the file was saved by a waiver upload; false when the upload found it already on Documents, so taking the waiver off never deletes it
  CHECK ((status = 'On File' AND document_id IS NOT NULL) OR (status = 'Not Required' AND reason IS NOT NULL AND document_id IS NULL))
);
ALTER TABLE sub_payment_waivers ADD COLUMN IF NOT EXISTS own_file boolean NOT NULL DEFAULT true;
CREATE INDEX IF NOT EXISTS sub_payment_waivers_document ON sub_payment_waivers(document_id);
