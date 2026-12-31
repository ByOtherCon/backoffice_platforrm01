import pg from 'pg';
pg.types.setTypeParser(1700, (v) => parseFloat(v)); // numeric -> number (cents math happens in costing.ts)
pg.types.setTypeParser(1082, (v) => v);              // date -> 'YYYY-MM-DD'
export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10000, idleTimeoutMillis: 30000 });
// A resting connection the database closes (a restart, a network blip) reports an error on the pool. With nobody listening that error
// stops the whole server; the pool has already dropped the connection and opens a fresh one on the next query, so it is only written down.
pool.on('error', (e) => console.error('database connection dropped', e.message));
export const q = (text, params = []) => pool.query(text, params).then((r) => r.rows);
export async function tx(fn) {
  const c = await pool.connect(), quiet = () => {};
  c.on('error', quiet);   // a connection the database closes mid-transaction: the query in flight fails and is answered; without a listener it would stop the server
  try {
    await c.query('BEGIN');
    const out = await fn((text, params = []) => c.query(text, params).then((r) => r.rows));
    await c.query('COMMIT');
    return out;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.removeListener('error', quiet); c.release(); }
}

// Money rules (never pay more than is owed, never bill past the contract) are checked by reading the totals first and writing after, so two people
// working on the same project at the same moment could both pass. Each money-changing transaction takes this lock first, so they take turns.
// Ids are locked in a fixed order so two projects locked together can never wait on each other.
// One vendor's bills and payments are changed one transaction at a time (payments applied to its oldest bills, credit, statement lines).
// Taken before any project lock, so the order is always vendor, then projects.
export async function lockVendor(t, supplierId) { if (supplierId) await t('SELECT pg_advisory_xact_lock(hashtext($1))', ['vendor:' + supplierId]); }
export async function lockProjects(t, ids) {
  const u = [...new Set((ids || []).filter(Boolean))].sort(); if (!u.length) return;
  await t('SELECT id FROM projects_all WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [u]);   // projects_all: a deleted project's rows are locked too (its old receipts and time can still be fixed)
}
