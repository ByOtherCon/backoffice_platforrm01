import crypto from 'node:crypto';
import { q } from './db.js';
import { HttpError, parseCookies } from './http.js';
import { areasFor } from './access.js';
import * as lt from './loginTime.js';

const scrypt = (pw, salt) => new Promise((res, rej) => crypto.scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? rej(e) : res(k))));
export const MIN_PASSWORD = 10;
export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString('base64')}$${(await scrypt(pw, salt)).toString('base64')}`;
}
export async function verifyPassword(pw, stored) {
  if (!stored) return false;
  const [kind, s, h] = stored.split('$');
  if (kind !== 'scrypt') return false;
  const got = await scrypt(pw, Buffer.from(s, 'base64'));
  const want = Buffer.from(h, 'base64');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const SESSION_DAYS = 14;
export const COOKIE = 'bo_session';

// method is how the person signed in ('Password' or 'Google'); it is kept with the sign-in for the login time report.
export async function createSession(userId, method = 'Password') {
  const token = crypto.randomBytes(32).toString('base64url');
  // Login time must never stop a sign-in: if its writes fail, the session is made without a sign-in row (sign_in_id stays null).
  const signInId = await lt.recordSignIn(userId, method).catch((e) => (console.error('login time', e.message), null));
  await q(`INSERT INTO sessions(token_hash,user_id,expires_at,sign_in_id) VALUES ($1,$2, now() + ($3 || ' days')::interval, $4)`, [sha(token), userId, String(SESSION_DAYS), signInId]);
  await lt.markActivity(sha(token), { signIn: true }).catch((e) => console.error('login time', e.message));
  return token;
}
// Checking a password is slow on purpose, and the server can run only a few at once. People who are not signed in (the sign-in page and
// the time clock's PIN) take turns, two at a time, so a burst of guesses cannot hold up everyone who is already working.
let checking = 0; const waiting = [];
export async function oneAtATime(fn) {
  if (checking >= 2) { if (waiting.length >= 40) throw new HttpError(429, 'The server is busy. Try again in a moment.'); await new Promise((go) => waiting.push(go)); } else checking++;
  try { return await fn(); } finally { const next = waiting.shift(); if (next) next(); else checking--; }
}
export async function login(email, password) {
  email = String(email || '').trim().toLowerCase();
  if (email.length > 254 || (!/^[^\s@]+@[^\s@]+$/.test(email) && !(email && email === String(process.env.ADMIN_EMAIL || '').trim().toLowerCase()))) throw new HttpError(401, 'Email or password is incorrect.');   // not an email address: nothing is checked and nothing is written down
  const [{ n }] = await q(`SELECT count(*)::int n FROM login_attempts WHERE email=$1 AND NOT success AND attempted_at > now() - interval '15 minutes'`, [email]);
  if (n >= 5) throw new HttpError(429, 'Too many failed attempts. Try again in 15 minutes.');
  const [user] = await q('SELECT * FROM app_users WHERE email=$1 AND active', [email]);
  const ok = await oneAtATime(async () => (user ? verifyPassword(String(password || ''), user.password_hash) : (await scrypt('x', Buffer.alloc(16)), false)));
  await q('INSERT INTO login_attempts(email, success) VALUES ($1,$2)', [email, ok]);
  if (!ok) throw new HttpError(401, 'Email or password is incorrect.');
  const token = await createSession(user.id, 'Password');
  return { token, user: publicUser(user) };
}
export const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, areas: areasFor(u), clock: !!(u.employee_id ?? u.linkedEmployeeId) });
export async function userFromRequest(req) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (!token) return null;
  const [r] = await q(`SELECT s.user_id, s.employee_id, s.last_seen_at, u.email, u.name, u.role, u.access, u.employee_id AS linked_employee_id, u.active AS user_active, e.name AS emp_name, e.active AS emp_active
                       FROM sessions s LEFT JOIN app_users u ON u.id=s.user_id LEFT JOIN employees e ON e.id=s.employee_id
                       WHERE s.token_hash=$1 AND s.expires_at>now()`, [sha(token)]);
  if (!r) return null;
  if (r.employee_id) return r.emp_active ? { id: null, employeeId: r.employee_id, email: null, name: r.emp_name, role: 'Employee', token } : null;
  if (!r.user_active) return null;
  // Login time: mark this person active, at most once a minute per session, and not for the page's own timed requests.
  if (lt.markDue(r.last_seen_at) && !lt.isBackground(req.url)) await lt.markActivity(sha(token)).catch((e) => console.error('login time', e.message));
  return { id: r.user_id, email: r.email, name: r.name, role: r.role, access: r.access, linkedEmployeeId: r.linked_employee_id, token };
}
export async function logout(token) { await lt.recordSignOut(sha(token)).catch((e) => console.error('login time', e.message)); await q('DELETE FROM sessions WHERE token_hash=$1', [sha(token)]); }
export const sessionCookie = (token, secure) => `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}${secure ? '; Secure' : ''}`;
export const clearCookie = (secure) => `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure ? '; Secure' : ''}`;

// Access tiers. MANAGE = enters money and master records. APPROVERS = approve vendor payments. SUPER = the owner only.
export const SUPER = ['Super Admin'];
export const APPROVERS = ['Super Admin', 'Sub Admin'];
export const MANAGE = ['Super Admin', 'Sub Admin', 'Exec Assistant'];
export const requireRole = (user, roles) => { if (!user) throw new HttpError(401, 'Sign in required.'); if (!roles.includes(user.role)) throw new HttpError(403, 'Your role does not permit this.'); };
export async function requireProject(user, projectId) {
  if (!user) throw new HttpError(401, 'Sign in required.');
  // a project deleted from the platform (or one that never existed) cannot be opened or changed
  if (!/^[0-9a-f-]{36}$/i.test(String(projectId)) || !(await q('SELECT 1 FROM projects WHERE id=$1', [projectId])).length) throw new HttpError(404, 'Project not found.');
  if (MANAGE.includes(user.role)) return;
  if (user.role === 'Project Manager') {
    const r = await q('SELECT 1 FROM project_members WHERE project_id=$1 AND user_id=$2', [projectId, user.id]);
    if (r.length) return;
  }
  throw new HttpError(403, 'You do not have access to this project.');
}
