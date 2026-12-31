-- Extra work tickets: one new column, nothing existing is changed and no row is rewritten.
-- return_trip : the ticket says we came back to the job for this work (an add-on, or to fix something that is not our fault or not part
--               of our scope). A fact about the work, written and signed with the ticket like night work, never a price. On the office's
--               Create Change Order form it starts the Add Trip Charge tick. Tickets written before this are not return trips.
ALTER TABLE extra_work_tickets ADD COLUMN IF NOT EXISTS return_trip boolean NOT NULL DEFAULT false;
