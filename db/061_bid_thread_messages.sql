-- How many messages a thread had when the AI last read it: a thread is read again only when a message was added (not when it was opened,
-- starred, archived or labelled, which also changes Gmail's history id).
ALTER TABLE bid_threads ADD COLUMN IF NOT EXISTS msg_count int;
