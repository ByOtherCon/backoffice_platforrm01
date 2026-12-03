-- A request for proposal emailed straight to us (estimates@byother.net), with no BuildingConnected, PlanHub or portal link: source Email.
ALTER TABLE opportunities DROP CONSTRAINT IF EXISTS opportunities_source_type_check;
ALTER TABLE opportunities ADD CONSTRAINT opportunities_source_type_check CHECK (source_type IS NULL OR source_type IN ('Building Connected','PlanHub','GC Bid Portal','Email','Website','In-Person','Referral'));
