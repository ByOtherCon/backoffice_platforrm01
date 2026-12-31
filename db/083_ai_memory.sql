-- Estimate With AI now asks the AI service to keep what it saved to memory (the instructions, the plans, the conversation) for one hour
-- instead of five minutes. Saving for an hour costs 2 times the input price where five minutes costs 1.25, so the part of each call's
-- saved tokens that was kept one hour is recorded on its own. cache_write_tokens stays the total saved; rows from before this have none
-- kept one hour (they were all five-minute saves).
ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS cache_write_1h_tokens int;
-- True for a call made for a message after the first in its conversation, false for the first message. AI Usage counts Cold Starts among
-- the true ones (the plans had to be read again). Empty on rows from before this: which message they belonged to was not recorded.
ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS follow_up boolean;
