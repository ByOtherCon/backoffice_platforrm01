-- Proposals and change order proposals written for a project that is already live (Change Orders tab → New Proposal / Change Order).
-- A proposal has a number, a title and a status; every save of its form is a revision with its own .docx and .pdf (Rev 0 is the original).
-- Approving it adds one change order per trade (change_orders.proposal_id points back to it, so it is never added twice).
CREATE TABLE project_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  number text NOT NULL,                     -- the CO number it is written under (for example CO-03); the change orders use it
  title text NOT NULL,
  status text NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Sent','Approved','Rejected')),
  sent_at timestamptz,
  approved_date date,
  approved_by uuid REFERENCES app_users(id),
  rejected_at timestamptz,
  created_by uuid REFERENCES app_users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'Approved' OR approved_date IS NOT NULL)
);
CREATE UNIQUE INDEX project_proposals_number ON project_proposals (project_id, lower(number));

-- One row per saved version of the form. The files are project documents (category Proposal); they cannot be deleted while listed here.
CREATE TABLE project_proposal_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id uuid NOT NULL REFERENCES project_proposals(id) ON DELETE CASCADE,
  rev int NOT NULL CHECK (rev >= 0),
  input jsonb NOT NULL,                     -- what was typed in the form: title, date, and each trade with its scope, exclusions and price
  total numeric(14,2),
  pdf_document_id uuid REFERENCES documents(id),
  docx_document_id uuid REFERENCES documents(id),
  created_by uuid REFERENCES app_users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (proposal_id, rev)
);

ALTER TABLE change_orders ADD COLUMN proposal_id uuid REFERENCES project_proposals(id) ON DELETE SET NULL;
CREATE INDEX change_orders_proposal ON change_orders (proposal_id) WHERE proposal_id IS NOT NULL;
