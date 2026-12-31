-- Once this system has read a live QuickBooks company, Clear Test Data must never run again: after a Disconnect the rows read from
-- the real company look exactly like test rows. The mark is written the first time the live servers answer (server/quickbooks.js);
-- this sets it for a system that is connected to a live company today and has already read invoices or costs from it.
INSERT INTO app_settings(key, value)
SELECT 'qbo_live_since', to_jsonb(i.data->>'connectedAt') FROM integrations i
WHERE i.name = 'quickbooks' AND i.data->>'environment' = 'production' AND i.data->>'connectedAt' IS NOT NULL
  AND (EXISTS (SELECT 1 FROM qb_invoices WHERE synced_at >= (i.data->>'connectedAt')::timestamptz)
    OR EXISTS (SELECT 1 FROM qb_costs WHERE synced_at >= (i.data->>'connectedAt')::timestamptz))
ON CONFLICT (key) DO NOTHING;
