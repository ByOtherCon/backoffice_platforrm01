import { q } from './db.js';
import { bad, money, text, HttpError } from './http.js';
import crypto from 'node:crypto';
import { hashPassword, MIN_PASSWORD } from './auth.js';
import { options as signInOptions } from './googleLogin.js';
import { parseAccess } from './access.js';
import { WIDGETS } from './dashboard.js';
import { addressColumns, legacyAddressColumns } from './address.js';
import { applyDefaultPin } from './timeclock.js';
import { vendorCompliance, employeeTax, notifyUser } from './compliance.js';
import { tryEnsureSubFolder } from './subVerify.js';

const bool = (v, l) => { if (typeof v !== 'boolean') throw bad(`${l} must be true or false.`); return v; };
const oneOf = (list) => (v, l) => { if (!list.includes(v)) throw bad(`Choose a valid ${l}.`); return v; };
const optText = (max) => (v, l) => text(v, l, { max, required: false }) || null;
export const KINDS = {
  trades: { table: 'trades', order: 'sort, name', cols: { name: (v) => text(v, 'Name', { max: 100 }), sort: (v) => { const n = Number(v); if (!Number.isInteger(n)) throw bad('Sort must be a whole number.'); return n; }, archived: (v) => bool(v, 'Archived') }, required: ['name'] },
  gcs: { table: 'gcs', order: 'name', cols: { name: (v) => text(v, 'Name', { max: 200 }), contact_name: optText(120), email: optText(200), phone: optText(50), archived: (v) => bool(v, 'Archived') }, required: ['name'], address: true },
  subcontractors: { table: 'subcontractors', order: 'name', cols: { name: (v) => text(v, 'Name', { max: 200 }), contact_name: optText(120), email: optText(200), phone: optText(50), archived: (v) => bool(v, 'Archived') }, required: ['name'], address: true },
  suppliers: { table: 'suppliers', order: 'name', cols: { name: (v) => text(v, 'Name', { max: 200 }), one_time: (v) => bool(v, 'One-time'), website: (v) => { const w = text(v, 'Website', { max: 200, required: false }); if (!w) return null; if (/\s/.test(w) || !/^(https?:\/\/)?[^\s/]+\.[^\s/]+/i.test(w)) throw bad('Enter the website like www.example.com.'); return /^https?:\/\//i.test(w) ? w : 'https://' + w; }, provider_type: oneOf(['Materials', 'Hotel / Lodging', 'Equipment', 'Other purchase']), credit_limit: (v) => money(v, 'Credit limit'), statement_day: (v) => { if (v === '' || v == null) return null; const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 31) throw bad('Statement day must be a day of the month, 1 to 31.'); return n; }, email: optText(200), phone: optText(50), archived: (v) => bool(v, 'Archived') }, required: ['name'], address: true },
  employees: { table: 'employees', order: 'name', address: true, cols: { name: (v) => text(v, 'Name', { max: 200 }), position: (v) => (v ? oneOf(['Skilled Labor', 'Carpenter', 'Carpenter Helper', 'Foreman', 'Supervisor'])(v, 'position') : null), hourly_rate: (v) => money(v, 'Rate'), pay_type: oneOf(['hourly', 'daily']), phone: optText(50), email: optText(200), active: (v) => bool(v, 'Active') }, required: ['name'] },
};
// Vendors and subcontractors carry a street / city / state / ZIP address with its green check (any U.S. state; the address is optional).
// A form sends it as body.addr; one text line in body.address is still accepted from older callers and is split up, unchecked.
function addressPart(kind, body, old) {
  if (!KINDS[kind].address) return {};
  if (body.addr !== undefined) return addressColumns(body.addr, { florida: false, label: 'Address', old });
  if (body.address !== undefined) return legacyAddressColumns(text(body.address, 'Address', { max: 300, required: false }));
  return {};
}
function parse(kind, body, creating, old = null) {
  const cfg = KINDS[kind]; const out = {};
  for (const [k, fn] of Object.entries(cfg.cols)) if (body[k] !== undefined) out[k] = fn(body[k], k);
  Object.assign(out, addressPart(kind, body, old));
  if (creating) for (const r of cfg.required) if (out[r] === undefined) throw bad(`${r} is required.`);
  if (!Object.keys(out).length) throw bad('Nothing to save.');
  return out;
}
const dbError = (e) => {
  if (e.code === '23505') return new HttpError(409, 'A record with that name already exists.');
  if (e.code === '23503') return new HttpError(409, 'This record is used elsewhere. Archive it instead of deleting.');
  return e;
};
const strip = (r) => { if ('pin_hash' in r) { r.has_pin = !!r.pin_hash; delete r.pin_hash; delete r.pin_failed; delete r.pin_locked_until; } return r; };
// Pay rates are for the Super Admin only. Everyone else gets employee records without them.
const PAY_FIELDS = ['hourly_rate', 'pay_type'];
// What one person may see of a record: every answer that carries an employee (the list, and the record handed back after adding or
// saving one) goes through here, so a pay rate never rides along in the reply to a save.
export const shown = (kind, r, { rates = false, approver = false } = {}) => { if (kind === 'employees' && r) { if (!rates) for (const f of PAY_FIELDS) delete r[f]; if (!approver) delete r.w9_document_id; } return r; };   // the W-9 file itself is for approvers; everyone else gets whether there is one (w9)
export const list = async (kind, { rates = false, approver = false } = {}) => {
  const rows = (await q(`SELECT * FROM ${KINDS[kind].table} ORDER BY ${KINDS[kind].order}`)).map(strip).map((r) => shown(kind, r, { rates, approver }));
  if (kind === 'subcontractors') { const v = new Map((await vendorCompliance()).map((x) => [x.id, x])); for (const r of rows) { const x = v.get(r.id); r.verified = !!x?.verified; r.blockers = x?.blockers ?? []; r.docs = x?.docs ?? {}; r.address_match = x?.addressMatch ?? 'None'; r.override = !!x?.override; } }   // is this subcontractor verified, and what is missing
  if (kind === 'employees') { const t = new Map((await employeeTax()).map((x) => [x.id, x])); for (const r of rows) { const x = t.get(r.id); r.tax_ready = !!x?.ready; r.tax_blockers = x?.blockers ?? []; r.address_match = x?.addressMatch ?? 'None'; r.w9 = x?.w9 ?? null; r.w9_name = x?.w9Name ?? null; r.name_note = x?.nameNote ?? null; } }   // is the 1099 information complete, and what is missing
  return rows;
};
export const touchesPay = (kind, body) => kind === 'employees' && PAY_FIELDS.some((f) => body && body[f] !== undefined);
export async function create(kind, body) {
  const v = parse(kind, body, true), keys = Object.keys(v);
  let row; try { row = (await q(`INSERT INTO ${KINDS[kind].table} (${keys.join(',')}) VALUES (${keys.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING *`, keys.map((k) => v[k])))[0]; } catch (e) { throw dbError(e); }
  if (kind === 'employees') { await applyDefaultPin(row.id); return strip((await q('SELECT * FROM employees WHERE id=$1', [row.id]))[0]); }   // with a phone number on file the starter PIN is its last 4 digits, so the crew can sign in from day one; no usable phone = no PIN
  if (kind === 'subcontractors') await tryEnsureSubFolder(row.id);   // saved to SharePoint: ByOther / Subcontractors / <name>
  return strip(row);
}
export async function update(kind, id, body) {
  const old = KINDS[kind].address && (body.addr !== undefined) ? (await q(`SELECT address, city, state, zip, address_verified FROM ${KINDS[kind].table} WHERE id=$1`, [id]))[0] ?? null : null;
  const v = parse(kind, body, false, old), keys = Object.keys(v);
  try {
    const r = await q(`UPDATE ${KINDS[kind].table} SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(',')} WHERE id=$1 RETURNING *`, [id, ...keys.map((k) => v[k])]);
    if (!r.length) throw new HttpError(404, 'Not found.');
    if (kind === 'subcontractors' && body.name !== undefined) await tryEnsureSubFolder(id);   // a renamed subcontractor's folder is renamed
    if (kind === 'employees' && body.phone !== undefined) { await applyDefaultPin(id); return strip((await q('SELECT * FROM employees WHERE id=$1', [id]))[0]); }   // an automatic starter follows the phone number; a typed starter or the person's own PIN never changes, and a save never removes a PIN
    return strip(r[0]);
  } catch (e) { throw dbError(e); }
}
export async function remove(kind, id) {
  try { await q(`DELETE FROM ${KINDS[kind].table} WHERE id=$1`, [id]); } catch (e) { throw dbError(e); }
}

// ---- users (Admin only) ----
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
export const ROLES = ['Super Admin', 'Sub Admin', 'Exec Assistant', 'Estimator', 'Project Manager', 'Employee'];
const ASSIGNABLE = ROLES.filter((r) => r !== 'Super Admin'); // there is exactly one Super Admin, set when the system is seeded
export const listUsers = () => q('SELECT u.id,u.email,u.name,u.title,u.phone,u.role,u.active,u.employee_id,e.name AS employee,u.access FROM app_users u LEFT JOIN employees e ON e.id=u.employee_id ORDER BY u.email');
export async function createUser(b) {
  const email = text(b.email, 'Email', { max: 200 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('Enter a valid email.');
  if (!ASSIGNABLE.includes(b.role)) throw bad('Choose a valid role. There is only one Super Admin.');
  // With Google sign-in set up, a new person needs no password: unless the owner types one (for someone who cannot use Google), an unusable random one is stored so the account can only be reached through Google.
  if (!b.password && signInOptions().google) b = { ...b, password: crypto.randomBytes(24).toString('base64url') };
  if (String(b.password || '').length < MIN_PASSWORD) throw bad(`Password must be at least ${MIN_PASSWORD} characters.`);
  try {
    const [u] = await q('INSERT INTO app_users(email,name,title,phone,role,password_hash) VALUES ($1,$2,$3,$6,$4,$5) RETURNING id,email,name,title,phone,role,active,access', [email, text(b.name, 'Name', { required: false }), text(b.title, 'Title', { max: 80, required: false }) || null, b.role, await hashPassword(b.password), text(b.phone, 'Phone', { max: 40, required: false }) || null]);
    if (b.access !== undefined) { const ac = parseAccess(b.access, WIDGETS); if (ac) { await q('UPDATE app_users SET access=$2 WHERE id=$1', [u.id, ac]); u.access = ac; } }
    if (b.employeeId) { try { await updateUser(u.id, { employeeId: b.employeeId }); } catch (e) { await q('DELETE FROM app_users WHERE id=$1', [u.id]); throw e; } u.employee_id = b.employeeId; }   // the login is only kept if the link is valid
    // someone added today gets their first daily alert email the next business day, not one of their own in the middle of today (the claim is the same row the daily run takes: server/dailyAlerts.js)
    await q(`INSERT INTO alert_digests(user_id,day) VALUES ($1,(now() AT TIME ZONE 'America/New_York')::date) ON CONFLICT DO NOTHING`, [u.id]).catch((e) => console.error('daily alert day not claimed for the new person:', e.message));
    return u;
  } catch (e) { throw dbError(e); }
}
// acting: the signed-in owner making the change (their session is kept when they set their own password).
export async function updateUser(id, b, acting) {
  const sets = [], vals = [id];
  const add = (c, v) => { vals.push(v); sets.push(`${c}=$${vals.length}`); };
  if (b.name !== undefined) add('name', text(b.name, 'Name', { required: false }));
  if (b.title !== undefined) add('title', text(b.title, 'Title', { max: 80, required: false }) || null);
  if (b.phone !== undefined) add('phone', text(b.phone, 'Phone', { max: 40, required: false }) || null);
  const [cur] = await q('SELECT role FROM app_users WHERE id=$1', [id]), own = !!acting?.id && acting.id === id;
  if (!cur) throw new HttpError(404, 'Not found.');
  if (b.role !== undefined) { if (!ASSIGNABLE.includes(b.role)) throw bad('Choose a valid role. There is only one Super Admin.'); add('role', b.role); }
  if (b.active !== undefined) { bool(b.active, 'Active'); add('active', b.active); }
  if (b.access !== undefined) { if (cur.role === 'Super Admin') throw bad('The owner always has access to everything.'); add('access', parseAccess(b.access, WIDGETS)); }
  if (b.employeeId !== undefined) {
    if (b.employeeId) {
      if (!(await q('SELECT 1 FROM employees WHERE id=$1 AND active', [b.employeeId])).length) throw bad('Choose an active employee.');
      if ((await q('SELECT 1 FROM app_users WHERE employee_id=$1 AND id <> $2', [b.employeeId, id])).length) throw bad('That employee is already linked to another login.');
    }
    add('employee_id', b.employeeId || null);
  }
  if (b.password !== undefined) { if (String(b.password).length < MIN_PASSWORD) throw bad(`Password must be at least ${MIN_PASSWORD} characters.`); 
    if (own && b.password !== b.passwordAgain) throw bad('The two passwords do not match.');   // on your own row a typing mistake would lock you out, so it is typed twice
    add('password_hash', await hashPassword(b.password)); }
  if (!sets.length) throw bad('Nothing to save.');
  if (cur.role === 'Super Admin' && (b.active === false || b.role !== undefined)) throw bad('The Super Admin cannot be demoted or deactivated.');
  const r = await q(`UPDATE app_users SET ${sets.join(',')} WHERE id=$1 RETURNING id,email,name,title,phone,role,active,employee_id,access`, vals);
  if (!r.length) throw new HttpError(404, 'Not found.');
  // A new password signs that person out everywhere. The owner changing their own stays signed in on the device in use only.
  if (b.active === false || b.password !== undefined) await q('DELETE FROM sessions WHERE user_id=$1 AND token_hash IS DISTINCT FROM $2', [id, own && b.password !== undefined && acting.token ? sha(acting.token) : null]);
  if (b.password !== undefined) {
    await q('DELETE FROM login_attempts WHERE email=$1', [r[0].email]);   // a too-many-wrong-tries lock would keep them out of the new password
    // Never silent: the person sees it at their next sign-in, so a password change nobody expected is noticed. In the app only; an email would sit in a shared mailbox.
    await notifyUser(id, own ? { kind: 'security', title: 'Your password was changed', body: 'It was changed on your own row in Admin, Users & Access. Your other devices were signed out. If that was not you, set a new one now.', link: '#/admin/users' }
      : { kind: 'security', title: 'Your password was set by the owner', body: 'Your password was set by the owner. If you did not expect this, tell the owner.', link: '#/dashboard' }).catch(() => {});
  }
  return r[0];
}
