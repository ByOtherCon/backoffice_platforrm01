// First start on a fresh database: create the Super Admin and the starter trades from ADMIN_EMAIL / ADMIN_PASSWORD.
// After the first sign-in, delete ADMIN_PASSWORD from the host's settings. It is only ever used when there are no users.
import crypto from 'node:crypto';
import { q } from './db.js';
import { hashPassword, MIN_PASSWORD } from './auth.js';
import { notifyUser } from './compliance.js';
export const STARTER_TRADES = ['Demolition', 'Framing & Drywall', 'ACT', 'Concrete Cutting', 'Carpentry', 'Painting', 'Plumbing'];
export async function bootstrapOwner(env = process.env) {
  const [{ n }] = await q('SELECT count(*)::int n FROM app_users'); if (n > 0) return { created: false, reason: 'users exist' };
  const email = String(env.ADMIN_EMAIL || '').trim().toLowerCase(), pw = String(env.ADMIN_PASSWORD || '');
  if (!email || pw.length < MIN_PASSWORD) return { created: false, reason: `Set ADMIN_EMAIL and ADMIN_PASSWORD (at least ${MIN_PASSWORD} characters) to create the owner login.` };
  for (const [i, name] of STARTER_TRADES.entries()) await q('INSERT INTO trades(name,sort) VALUES ($1,$2) ON CONFLICT (name) DO NOTHING', [name, i]);
  await q(`INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$3,'Super Admin',$2)`, [email, await hashPassword(pw), env.ADMIN_NAME || 'Owner']);
  return { created: true, email };
}

// The owner's last way back in, for when Google sign-in is down and the password is forgotten: OWNER_NEW_PASSWORD on the host.
// Each value works once. Only a one-way fingerprint of the value is remembered, so a restart with the variable still set does not
// sign the owner out again or undo a password chosen since. The value itself is never stored as text and never logged.
const REMOVE = 'Remove OWNER_NEW_PASSWORD from the host settings now.';
export async function recoverOwner(env = process.env) {
  const pw = String(env.OWNER_NEW_PASSWORD || ''); if (!pw) return { done: false };
  if (pw.length < MIN_PASSWORD) return { done: false, log: `OWNER_NEW_PASSWORD is shorter than ${MIN_PASSWORD} characters, so it was ignored. ${REMOVE.replace('Remove', 'Set a longer one, or remove')}` };
  const [o] = await q(`SELECT id, email FROM app_users WHERE role='Super Admin' ORDER BY created_at LIMIT 1`); if (!o) return { done: false, log: `OWNER_NEW_PASSWORD is set but there is no owner login yet. ${REMOVE}` };
  // slow on purpose, like the password hash itself, so the fingerprint cannot be used to guess the value
  const mark = crypto.scryptSync(pw, 'owner-recovery:' + o.id, 32).toString('hex'), [was] = await q(`SELECT value FROM app_settings WHERE key='owner_recovery'`);
  if (was?.value?.mark === mark) return { done: false, email: o.email, log: `OWNER_NEW_PASSWORD was already used once and changes nothing now. ${REMOVE}` };
  await q('UPDATE app_users SET password_hash=$2, active=true WHERE id=$1', [o.id, await hashPassword(pw)]);
  await q('DELETE FROM sessions WHERE user_id=$1', [o.id]); await q('DELETE FROM login_attempts WHERE email=$1', [o.email]);
  await q(`INSERT INTO app_settings(key,value) VALUES ('owner_recovery',$1) ON CONFLICT (key) DO UPDATE SET value=$1, updated_at=now()`, [{ mark, at: new Date().toISOString() }]);
  await notifyUser(o.id, { kind: 'security', title: 'The owner password was set from the server settings', body: 'OWNER_NEW_PASSWORD was used at server start and every device signed in as the owner was signed out. If that was not you, check who can open the hosting account, then set a new password on your own row in Admin, Users & Access.', link: '#/admin/users' }).catch(() => {});
  return { done: true, email: o.email, log: `OWNER_NEW_PASSWORD was used: the owner password is set. Sign in at /?password with the login ${o.email}. ${REMOVE}` };
}
