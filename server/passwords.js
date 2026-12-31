// Changing your own password. The emailed reset link for people who forgot it is switched off; its record is kept.
import crypto from 'node:crypto';
import { q } from './db.js';
import { bad, HttpError } from './http.js';
import { hashPassword, verifyPassword, MIN_PASSWORD } from './auth.js';

const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const checkNew = (pw) => { if (String(pw || '').length < MIN_PASSWORD) throw bad(`Password must be at least ${MIN_PASSWORD} characters.`); return String(pw); };

// Signed-in person changes their own password. Their other sessions are signed out; this one stays.
export async function changeOwn(user, current, next) {
  if (!user?.id) throw new HttpError(403, 'Time-clock sign-ins use a PIN, not a password.');
  const [u] = await q('SELECT password_hash FROM app_users WHERE id=$1', [user.id]);
  if (!u || !(await verifyPassword(String(current || ''), u.password_hash))) throw bad('Your current password is not right.');
  const pw = checkNew(next); if (pw === String(current)) throw bad('Choose a password different from the current one.');
  await q('UPDATE app_users SET password_hash=$2 WHERE id=$1', [user.id, await hashPassword(pw)]);
  await q('DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2', [user.id, sha(user.token)]);
  return { ok: true };
}

// Reset links by email are switched off: a link sent through a shared mailbox lets anyone who can read that mailbox take over a login.
// Nothing is sent, no link is made, and every email gets the same answer. The owner sets a new password in Admin, Users & Access.
const OFF = 'Password reset links are switched off. Sign in with Google, or ask the owner.';
export async function requestReset() { return { ok: true, message: OFF }; }
export async function checkReset() { throw bad(OFF); }
export async function finishReset() { throw bad(OFF); }   // a link made before the change is refused too
// Every reset link ever asked for (Admin, Password Resets). Read-only: these rows are the only lasting record, so nothing deletes them.
export const listResets = () => q(`SELECT p.id, u.email, u.name, p.created_at AS "askedAt", p.used_at AS "usedAt" FROM password_resets p JOIN app_users u ON u.id=p.user_id ORDER BY p.created_at DESC`);
