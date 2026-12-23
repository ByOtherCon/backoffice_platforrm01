-- Each estimating conversation keeps the instructions it started with (the AI's system prompt, word for word), so the plans stay in the
-- AI service's cache and its earlier reasoning stays valid. When the estimating sheet, the Estimating Instructions, what the AI learned
-- from submitted proposals, or the platform's rules change later, the new version is given to the AI once, as a note with the estimator's
-- next message (kept on that message so every later answer sends exactly the same conversation).
ALTER TABLE estimate_chats ADD COLUMN IF NOT EXISTS frozen_system text;
ALTER TABLE estimate_chats ADD COLUMN IF NOT EXISTS told jsonb;
ALTER TABLE estimate_messages ADD COLUMN IF NOT EXISTS system_note text;
