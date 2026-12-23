-- Each AI call keeps what it cost, worked out from list prices when it was made (server/aiPrices.js), so the AI Usage page shows real
-- dollars as they happen and a later price change does not rewrite the past. Calls made before this are priced once here, the same way.
-- Each estimating chat answer keeps its own cost too. There is no longer a monthly token cap.
ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS cost_usd numeric(14,6);
ALTER TABLE estimate_messages ADD COLUMN IF NOT EXISTS cost_usd numeric(14,6);
WITH p(pid, inp, outp, readp) AS (VALUES
  ('claude-fable-5-2', 8, 40, 0.20), ('claude-fable-5-1', 10, 50, 0.25), ('claude-fable-5', 10, 50, 1),
  ('claude-opus-5-6', 4, 20, 0.20), ('claude-opus-5-5', 4, 20, 0.20), ('claude-opus-4-8', 5, 25, 0.50), ('claude-opus-4-7', 5, 25, 0.50), ('claude-opus-4-6', 5, 25, 0.50), ('claude-opus-5', 5, 25, 0.50),
  ('claude-sonnet-5-6', 2, 10, 0.10), ('claude-sonnet-5-5', 2, 10, 0.10), ('claude-sonnet-4-6', 3, 15, 0.30), ('claude-sonnet-5', 2, 10, 0.20),
  ('claude-haiku-5-5', 0.10, 0.50, 0.01), ('claude-haiku-4-5', 1, 5, 0.10)),
m AS (SELECT DISTINCT ON (a.id) a.id, p.*, (p.pid = 'claude-haiku-5-5' AND COALESCE(a.input_tokens,0) + COALESCE(a.cache_read_tokens,0) > 100000) AS hi FROM ai_usage a JOIN p ON a.model = p.pid OR a.model LIKE p.pid || '-%' WHERE a.cost_usd IS NULL ORDER BY a.id, length(p.pid) DESC)
-- Haiku 5.5 is dearer when the prompt (input plus cache reads) is over 100,000 tokens: 0.50 / 2.50 / 0.05, cache writes 0.625
UPDATE ai_usage a SET cost_usd = round((
  GREATEST(COALESCE(a.input_tokens,0) - COALESCE(a.cache_write_tokens,0), 0) * CASE WHEN m.hi THEN 0.5 ELSE m.inp END
  + COALESCE(a.cache_write_tokens,0) * CASE WHEN m.hi THEN 0.625 ELSE m.inp * 1.25 END
  + COALESCE(a.cache_read_tokens,0) * CASE WHEN m.hi THEN 0.05 ELSE m.readp END
  + COALESCE(a.output_tokens,0) * CASE WHEN m.hi THEN 2.5 ELSE m.outp END) / 1e6, 6)
FROM m WHERE a.id = m.id;
UPDATE app_settings SET value = value - 'monthlyTokenCap' - 'inputPerM' - 'outputPerM' WHERE key = 'ai';
