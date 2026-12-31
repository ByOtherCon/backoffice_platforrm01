// Extra work tickets from the field. When the GC asks for work that is not in the contract, a supervisor writes it down on the Time Clock
// (or the office writes it on the project): who asked, crew hours by trade, materials and photos. The GC's superintendent reads it on the
// phone, types a printed name and signs with a finger; or it is saved Not Signed with a reason. What was signed is then locked.
// The office makes one pending change order from the ticket, with the ticket attached as a PDF.
// A ticket never carries a price or a rate: nothing here can show one to the crew. The price is on the change order. The office's Create
// Change Order form starts with a suggested price worked out from the estimating sheet (calc/ticketPrice.js), which the office can change.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { q, tx, lockProjects } from './db.js';
import { bad, text, dateStr, money, HttpError } from './http.js';
import { MANAGE, SUPER } from './auth.js';
import { can } from './access.js';
import { notifyUser } from './compliance.js';
import { photoType, PHOTO_MAX_BYTES } from './messaging.js';
import { saveFile, reusedId, UPLOAD_DIR } from './documents.js';
import * as folders from './folders.js';
import { coFields, insertChangeOrder, coNumberTaken } from './projectApi.js';
import { workbookInUse } from './calc/index.js';
import { ticketPrice, MIN_LABEL } from './calc/ticketPrice.js';
import { todayEastern, shift } from '../src/lib/estimating.ts';

// What the signature covers. The same words are on the signing screen and on the PDF.
export const STATEMENT = 'By signing, the person named below confirms that the extra work described on this ticket was requested and was performed. This ticket does not show or set a price. The price is to follow by change order.';
export const BACK_DAYS = 14;            // a supervisor can date a ticket today or this many days back, like a day added by hand on the Time Clock
export const MAX_PHOTOS = 8, MAX_LABOR = 12, MAX_MATERIALS = 30;
export const SIGNATURE_MAX_BYTES = 300 * 1024;
export const MAX_OPEN = 20, MAX_DAY = 40;   // one supervisor: tickets still being written at once, and tickets written in a day. Far above real use; they only stop a runaway phone or a stolen PIN from filling the disk
export const STALE_DAYS = 7;            // signed or saved Not Signed this long with no change order: the owner is told, once
const HERE = path.dirname(fileURLToPath(import.meta.url)), FONT = (f) => path.join(HERE, 'estimator', 'fonts', f);
const r2 = (n) => Math.round(n * 100) / 100;
const dayName = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const easternStamp = (d) => new Date(d).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' Eastern';
const daysBetween = (from, to) => Math.round((new Date(to + 'T12:00:00Z') - new Date(from + 'T12:00:00Z')) / 86400000);
const isId = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v));
const photoPath = (key) => path.join(UPLOAD_DIR, path.basename(key));
const dropFiles = (keys) => Promise.all(keys.map((k) => fs.promises.rm(photoPath(k), { force: true }).catch(() => {})));
const gone = () => new HttpError(404, 'Ticket not found.');
const LOCKED = 'This ticket was signed or saved Not Signed, so what it says can no longer be changed.';

// ------------------------------------------------------------------ who may
// A supervisor is an employee whose Position is Supervisor (the same test the Time Clock uses for whole-job days).
export async function supervisor(employeeId) {
  const [e] = await q('SELECT id, name, position FROM employees WHERE id=$1 AND active', [employeeId]);
  if (e?.position !== 'Supervisor') throw new HttpError(403, 'Only a supervisor can write an extra work ticket.');
  return e;
}
// scope: { employeeId } = a supervisor on the Time Clock, who reaches only tickets they wrote; { projectId } = the office, on that project.
const COLS = `k.id, k.number, k.project_id, k.work_date, k.request, k.asked_by_name, k.asked_by_company, k.labor, k.materials, k.status, k.employee_id, k.created_by, k.signed_name, k.signed_at,
  k.not_signed_reason, k.closed_at, k.office_note, k.night, k.return_trip, k.price_basis, k.void_reason, k.voided_at, k.change_order_id, k.created_at, (extract(epoch FROM k.updated_at) * 1000000)::bigint::text AS version, p.name AS project, COALESCE(e.name, u.name, u.email) AS maker, c.number AS co_number`;
const FROM = `FROM extra_work_tickets k JOIN projects p ON p.id=k.project_id LEFT JOIN employees e ON e.id=k.employee_id LEFT JOIN app_users u ON u.id=k.created_by LEFT JOIN change_orders c ON c.id=k.change_order_id`;
const scoped = (scope) => (scope.employeeId ? ['k.employee_id=$2', scope.employeeId] : ['k.project_id=$2', scope.projectId]);
async function one(run, id, scope, { lock = false } = {}) {
  const [w, v] = scoped(scope), [k] = await run(`SELECT ${COLS} ${FROM} WHERE k.id=$1 AND ${w}${lock ? ' FOR UPDATE OF k' : ''}`, [id, v]);
  if (!k) throw gone();
  return k;
}
const photosOf = async (run, ids) => (ids.length ? run('SELECT id, ticket_id, name FROM extra_work_photos WHERE ticket_id = ANY($1::uuid[]) ORDER BY seq, created_at', [ids]) : []);
// The status people see: a ticket with its change order shows Change Order Created.
const shown = (k) => (k.status !== 'Void' && k.change_order_id ? 'Change Order Created' : k.status);
// version: changes whenever what the ticket says or its photos change. The signing screen sends it back, so a signature is only ever
// put on the ticket exactly as it was read (see sign()).
// office: the office also sees its own note, why a ticket was voided, the change order and how its price was suggested (priceBasis).
// What the crew gets carries no price, no rate and no suggestion.
function shape(k, photos, { office = false } = {}) {
  const labor = (k.labor || []).map((l) => ({ tradeId: l.tradeId, trade: l.trade, people: l.people, hours: l.hours, totalHours: r2(l.people * l.hours) }));
  return { id: k.id, number: Number(k.number), projectId: k.project_id, project: k.project, date: k.work_date, request: k.request, askedByName: k.asked_by_name, askedByCompany: k.asked_by_company, night: !!k.night, returnTrip: !!k.return_trip,
    labor, totalHours: r2(labor.reduce((n, l) => n + l.totalHours, 0)), materials: k.materials || [], status: shown(k), ageDays: Math.max(0, daysBetween(k.work_date, todayEastern())), madeBy: k.maker ?? null,
    printedName: k.signed_name ?? null, signedAt: k.signed_at ?? null, notSignedReason: k.not_signed_reason ?? null, photos: photos.filter((p) => p.ticket_id === k.id).map((p) => ({ id: p.id, name: p.name })),
    version: k.version, canEdit: k.status === 'Open', canSign: (k.status === 'Open' || k.status === 'Not Signed') && !k.change_order_id, statement: STATEMENT,
    ...(office ? { officeNote: k.office_note ?? null, voidReason: k.void_reason ?? null, voidedAt: k.voided_at ?? null, closedAt: k.closed_at ?? null, changeOrder: k.change_order_id ? { id: k.change_order_id, number: k.co_number } : null, priceBasis: k.change_order_id ? k.price_basis ?? null : null,
      canVoid: ['Signed', 'Not Signed'].includes(k.status) && !k.change_order_id, canMakeChangeOrder: ['Signed', 'Not Signed'].includes(k.status) && !k.change_order_id } : {}) };
}

// ------------------------------------------------------------------ what a ticket says
// field: written on the Time Clock (the job must be one the crew can clock in to, and the date at most BACK_DAYS back).
async function fields(run, b, { field }) {
  const today = todayEastern(), date = dateStr(b.date || today, 'Date', true);
  if (date > today) throw bad('The date cannot be in the future.');
  if (field && date < shift(today, -BACK_DAYS)) throw bad(`You can write a ticket yourself only for the last ${BACK_DAYS} days (back to ${dayName(shift(today, -BACK_DAYS))}). For older work, ask the office to write it.`);
  const request = text(b.request, 'What the GC asked for', { max: 2000 }), name = text(b.askedByName, 'Who asked (name)', { max: 120 }), company = text(b.askedByCompany, 'Who asked (company)', { max: 160 });
  if (!Array.isArray(b.labor) || !b.labor.length) throw bad('Add the crew hours: at least one trade with the number of people and the hours each.');
  if (b.labor.length > MAX_LABOR) throw bad(`A ticket takes up to ${MAX_LABOR} lines of crew hours.`);
  if (b.labor.some((l) => !isId(l?.tradeId))) throw bad('Choose a trade for every line of crew hours.');
  const names = new Map((await run('SELECT id, name FROM trades WHERE id = ANY($1::uuid[]) AND NOT archived', [b.labor.map((l) => l.tradeId)])).map((t) => [t.id, t.name]));
  const labor = b.labor.map((l) => {
    const trade = names.get(String(l.tradeId).toLowerCase()); if (!trade) throw bad('Choose a trade from the list.');
    const people = Number(l.people), hours = Number(l.hours);
    if (!Number.isInteger(people) || people < 1 || people > 50) throw bad(`${trade}: the number of people is a whole number from 1 to 50.`);
    if (!Number.isFinite(hours) || hours <= 0 || hours > 24 || Math.abs(hours * 4 - Math.round(hours * 4)) > 1e-9) throw bad(`${trade}: hours each are between 0.25 and 24, in quarter hours.`);
    return { tradeId: String(l.tradeId).toLowerCase(), trade, people, hours };
  });
  const given = b.materials ?? []; if (!Array.isArray(given)) throw bad('Materials were not sent correctly.');
  if (given.length > MAX_MATERIALS) throw bad(`A ticket takes up to ${MAX_MATERIALS} lines of materials.`);
  const materials = given.map((m) => {
    const description = text(m?.description, 'Material description', { max: 200 }), unit = text(m?.unit, `Unit for ${description}`, { max: 20 }), quantity = Number(m?.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1e6 || Math.abs(quantity * 100 - Math.round(quantity * 100)) > 1e-6) throw bad(`${description}: the quantity is a number above 0 with at most two decimals.`);
    return { description, quantity, unit };
  });
  // night or after-hours work: a fact written on the ticket and signed with it, never a price
  if (b.night !== undefined && b.night !== null && typeof b.night !== 'boolean') throw bad('Night or after-hours work was not sent correctly.');
  // a return trip to the job: the same kind of fact (the office decides on the form whether a trip charge is added for it)
  if (b.returnTrip !== undefined && b.returnTrip !== null && typeof b.returnTrip !== 'boolean') throw bad('Return trip to the job was not sent correctly.');
  return { date, request, name, company, labor, materials, night: b.night === true, returnTrip: b.returnTrip === true };
}
const jobFor = async (run, projectId) => { if (!isId(projectId) || !(await run('SELECT 1 FROM projects WHERE id=$1 AND active', [projectId])).length) throw bad('Choose an active project.'); return projectId; };

export async function list(scope) {
  const [w, v] = scoped(scope);
  // a supervisor sees their own tickets of the last 30 days; the office sees every ticket on the project
  const rows = await q(`SELECT ${COLS} ${FROM} WHERE ${w.replace('$2', '$1')}${scope.employeeId ? ` AND k.work_date >= $2` : ''} ORDER BY k.work_date DESC, k.created_at DESC LIMIT 500`, scope.employeeId ? [v, shift(todayEastern(), -30)] : [v]);
  const photos = await photosOf(q, rows.map((r) => r.id));
  return rows.map((k) => shape(k, photos, { office: !scope.employeeId }));
}
export async function get(scope, id) { const k = await one(q, id, scope); return shape(k, await photosOf(q, [k.id]), { office: !scope.employeeId }); }

export async function create(scope, b, user = null) {
  const field = !!scope.employeeId; if (field) await supervisor(scope.employeeId);
  const id = await tx(async (t) => {
    const projectId = field ? await jobFor(t, b.projectId) : scope.projectId, f = await fields(t, b, { field });
    if (field) {   // counted under a lock for this supervisor, so many requests sent at once cannot all slip under the limit
      await t('SELECT pg_advisory_xact_lock(hashtext($1))', ['ewt:' + scope.employeeId]);
      const [n] = await t(`SELECT COUNT(*) FILTER (WHERE status='Open')::int AS open, COUNT(*) FILTER (WHERE created_at > now() - interval '1 day')::int AS today FROM extra_work_tickets WHERE employee_id=$1`, [scope.employeeId]);
      if (n.open >= MAX_OPEN) throw bad(`You have ${MAX_OPEN} tickets still being written. Finish or delete one first.`);
      if (n.today >= MAX_DAY) throw bad(`You have written ${MAX_DAY} tickets in the last day. Ask the office to write the next one.`);
    }
    const [k] = await t(`INSERT INTO extra_work_tickets(project_id,work_date,request,asked_by_name,asked_by_company,labor,materials,employee_id,created_by,night,return_trip) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [projectId, f.date, f.request, f.name, f.company, JSON.stringify(f.labor), JSON.stringify(f.materials), scope.employeeId ?? null, user?.id ?? null, f.night, f.returnTrip]);
    return k.id;
  });
  return get(scope, id);
}
// Before signing, the supervisor who wrote it and the office can change everything. After that only the office note can change.
const CONTENT = ['projectId', 'date', 'request', 'askedByName', 'askedByCompany', 'labor', 'materials', 'night', 'returnTrip'];
export async function update(scope, id, b) {
  const field = !!scope.employeeId; if (field) await supervisor(scope.employeeId);
  await tx(async (t) => {
    const k = await one(t, id, scope, { lock: true }), content = CONTENT.some((c) => b[c] !== undefined);
    const note = !field && b.officeNote !== undefined ? text(b.officeNote, 'Office note', { max: 2000, required: false }) || null : undefined;
    if (content && k.status !== 'Open') throw new HttpError(409, `${LOCKED}${field ? '' : ' Only the office note can be added.'}`);
    if (!content && note === undefined) throw bad('Nothing to save.');
    if (content) {
      const f = await fields(t, b, { field }), projectId = field && b.projectId !== undefined && b.projectId !== k.project_id ? await jobFor(t, b.projectId) : k.project_id;
      await t(`UPDATE extra_work_tickets SET project_id=$2, work_date=$3, request=$4, asked_by_name=$5, asked_by_company=$6, labor=$7, materials=$8, night=$9, return_trip=$10, updated_at=now() WHERE id=$1`,
        [id, projectId, f.date, f.request, f.name, f.company, JSON.stringify(f.labor), JSON.stringify(f.materials), b.night === undefined ? !!k.night : f.night, b.returnTrip === undefined ? !!k.return_trip : f.returnTrip]);   // a page loaded before a tick existed sends none: the saved tick stays
    }
    if (note !== undefined) await t('UPDATE extra_work_tickets SET office_note=$2 WHERE id=$1', [id, note]);   // not part of what is signed, so the ticket's version stays
  });
  return get(scope, id);
}
// Only a ticket still being written can be deleted. A signed (or Not Signed) ticket is a record: the office can mark it Void instead.
export async function remove(scope, id) {
  if (scope.employeeId) await supervisor(scope.employeeId);
  const keys = await tx(async (t) => {
    const k = await one(t, id, scope, { lock: true });
    if (k.status !== 'Open') throw new HttpError(409, 'A ticket that was signed or saved Not Signed is never deleted. The office can mark it Void with a reason.');
    const ph = await t('SELECT storage_key FROM extra_work_photos WHERE ticket_id=$1', [id]);
    await t('DELETE FROM extra_work_tickets WHERE id=$1', [id]);
    return ph.map((x) => x.storage_key);
  });
  await dropFiles(keys);
  return { ok: true };
}

// ------------------------------------------------------------------ photos
// Taken with the phone's camera or picked from its pictures. The type is read from the file's first bytes with the platform's own
// photo check and the same 10 MB limit. Only JPG and PNG are taken here, because those are the two the ticket's PDF can print.
// A PNG is also read through (pngRead below): a damaged one would stop the PDF library, and with it the whole server, when the PDF is made.
export async function addPhoto(scope, id, filename, bytes) {
  if (scope.employeeId) await supervisor(scope.employeeId);
  if (!bytes?.length) throw bad('The photo is empty.');
  if (bytes.length > PHOTO_MAX_BYTES) throw bad('A photo can be up to 10 MB. Send it at a smaller size (on a phone: share it as Medium or Large).');
  const type = photoType(bytes);
  if (!type || !['image/png', 'image/jpeg'].includes(type[0])) throw bad('Attach a picture: JPG or PNG.');
  if (type[0] === 'image/png' && !pngRead(bytes)) throw bad('This picture is damaged. Take the photo again.');
  // looked up before the file is written, so a ticket that is not theirs, is locked or is full costs no disk; checked again under the lock below
  const k0 = await one(q, id, scope); if (k0.status !== 'Open') throw new HttpError(409, `${LOCKED} Photos cannot be added.`);
  if ((await q('SELECT COUNT(*)::int AS n FROM extra_work_photos WHERE ticket_id=$1', [id]))[0].n >= MAX_PHOTOS) throw bad(`A ticket takes up to ${MAX_PHOTOS} photos.`);
  const [mime, ext] = type, base = path.basename(String(filename || ''), path.extname(String(filename || ''))).replace(/[^\w .()-]+/g, '').trim().slice(0, 120) || 'photo';
  const name = base + ext, key = crypto.randomBytes(16).toString('hex') + ext;
  await fs.promises.mkdir(UPLOAD_DIR, { recursive: true }); await fs.promises.writeFile(photoPath(key), bytes, { mode: 0o600 });
  try {
    return await tx(async (t) => {
      const k = await one(t, id, scope, { lock: true });   // the lock makes two photos sent at once take turns, so the count holds
      if (k.status !== 'Open') throw new HttpError(409, `${LOCKED} Photos cannot be added.`);
      const [{ n, top }] = await t('SELECT COUNT(*)::int AS n, COALESCE(MAX(seq),0)::int AS top FROM extra_work_photos WHERE ticket_id=$1', [id]);
      if (n >= MAX_PHOTOS) throw bad(`A ticket takes up to ${MAX_PHOTOS} photos.`);
      const [p] = await t('INSERT INTO extra_work_photos(ticket_id,seq,name,mime,size,storage_key) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [id, top + 1, name, mime, bytes.length, key]);
      await t('UPDATE extra_work_tickets SET updated_at=now() WHERE id=$1', [id]);   // a photo is part of what is read before signing
      return { id: p.id, name };
    });
  } catch (e) { await dropFiles([key]); throw e; }
}
export async function photoFile(scope, id, photoId) {
  if (scope.employeeId) await supervisor(scope.employeeId);
  await one(q, id, scope);
  const [p] = await q('SELECT name, mime, storage_key FROM extra_work_photos WHERE id=$1 AND ticket_id=$2', [photoId, id]); if (!p) throw new HttpError(404, 'Photo not found.');
  return { name: p.name, mime: p.mime, file: photoPath(p.storage_key) };
}
export async function removePhoto(scope, id, photoId) {
  if (scope.employeeId) await supervisor(scope.employeeId);
  const key = await tx(async (t) => {
    const k = await one(t, id, scope, { lock: true });
    if (k.status !== 'Open') throw new HttpError(409, `${LOCKED} Photos cannot be removed.`);
    const [p] = await t('DELETE FROM extra_work_photos WHERE id=$1 AND ticket_id=$2 RETURNING storage_key', [photoId, id]); if (!p) throw new HttpError(404, 'Photo not found.');
    await t('UPDATE extra_work_tickets SET updated_at=now() WHERE id=$1', [id]);
    return p.storage_key;
  });
  await dropFiles([key]);
  return { ok: true };
}

// ------------------------------------------------------------------ the signature
// Reads a PNG all the way through, the way the PDF library will: the header, every block's check sum, a sensible size, picture data
// that unpacks to exactly the size the header states, and a known filter at the start of every row. Returns null for a picture that
// fails any of these. This matters beyond tidiness: the PDF library unpacks some PNGs after its own call has returned, where no
// try/catch reaches, so one damaged picture would stop the whole server every time that ticket's PDF was made.
// printable: the kinds the PDF prints (8 bits, no palette, no separate transparency block, not interlaced). Others are kept and named.
const PNG_HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), PNG_DEPTHS = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
export function pngRead(b, { maxSide = 8000, maxRaw = 64 * 1024 * 1024 } = {}) {
  if (!b || b.length < 57 || !b.subarray(0, 8).equals(PNG_HEAD)) return null;
  let at = 8, head = null, ended = false, trns = false; const data = [];
  while (at + 12 <= b.length && !ended) {
    const len = b.readUInt32BE(at), type = b.subarray(at + 4, at + 8).toString('latin1'), end = at + 12 + len; if (end > b.length) return null;
    if (zlib.crc32(b.subarray(at + 4, at + 8 + len)) !== b.readUInt32BE(at + 8 + len)) return null;
    const body = b.subarray(at + 8, at + 8 + len);
    if (!head) { if (type !== 'IHDR' || len !== 13) return null; head = { w: body.readUInt32BE(0), h: body.readUInt32BE(4), depth: body[8], color: body[9], interlace: body[12] }; }
    else if (type === 'IDAT') data.push(body); else if (type === 'tRNS') trns = true; else if (type === 'IEND') ended = true;
    at = end;
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[head?.color];
  if (!head || !ended || !channels || !PNG_DEPTHS[head.color].includes(head.depth) || head.interlace > 1 || !head.w || !head.h || head.w > maxSide || head.h > maxSide) return null;
  const stride = 1 + Math.ceil((head.w * channels * head.depth) / 8), want = head.h * stride; if (want > maxRaw) return null;
  // the unpacking stops just past the stated size, so a small file that unpacks to something huge is refused without filling memory
  let raw; try { raw = zlib.inflateSync(Buffer.concat(data), { maxOutputLength: head.interlace ? want * 2 + 64 : want + 1 }); } catch { return null; }
  if (!head.interlace) { if (raw.length !== want) return null; for (let r = 0; r < head.h; r++) if (raw[r * stride] > 4) return null; }
  return { ...head, raw, whole: at === b.length, printable: !head.interlace && head.depth === 8 && head.color !== 3 && !trns };
}
// The drawing arrives as a PNG. It is kept only when it really is one (pngRead above), in full colour as a phone's drawing box makes it,
// of a sensible size and with nothing after its end. A picture with nothing drawn on it is refused.
export function checkSignature(dataUrl) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || '')); if (!m) throw bad('Sign in the box first.');
  if (m[1].length > SIGNATURE_MAX_BYTES * 1.4) throw bad('The signature picture is too large. Press Clear and sign again.');
  const b = Buffer.from(m[1], 'base64'), no = () => bad('The signature could not be read. Press Clear and sign again.');
  if (b.length > SIGNATURE_MAX_BYTES) throw bad('The signature picture is too large. Press Clear and sign again.');
  const g = pngRead(b, { maxSide: 2400 });
  if (!g || !g.whole || !g.printable || ![2, 6].includes(g.color) || g.w < 40 || g.h < 20 || g.h > 1600) throw no();
  // an empty box unpacks to one or two values repeated; a drawn line has many (the soft edge of the stroke)
  const seen = new Set(); for (let i = 0; i < g.raw.length && seen.size < 6; i++) seen.add(g.raw[i]);
  if (seen.size < 6) throw bad('The signature box is empty. Sign in the box with a finger.');
  return b;
}
// Who is told when a ticket is signed or saved Not Signed: the owner, Sub Admins and the Exec Assistant (the roles that enter change
// orders) and the project managers on that project, unless their Projects area was switched off. An alert in the platform at once (it
// carries who asked and the crew hours, as the email that used to go with it did) and a line in each person's daily alert email, once per person. Runs after the ticket is saved, and nothing here can undo or stop that save.
async function closedAlert(id) {
  try {
    const [k] = await q(`SELECT ${COLS} ${FROM} WHERE k.id=$1`, [id]); if (!k || !['Signed', 'Not Signed'].includes(k.status)) return 0;
    const signed = k.status === 'Signed', title = `Extra work ticket ${signed ? 'signed' : 'not signed'}: ${k.project}`, link = `#/projects/${k.project_id}/cos`;
    const more = `Work of ${dayName(k.work_date)}. Asked by: ${k.asked_by_name}, ${k.asked_by_company}. Crew hours: ${k.labor.map((l) => `${l.trade} ${l.people} x ${l.hours} h`).join('; ')}.${k.night ? ' Night or after-hours work.' : ''}${k.return_trip ? ' Return trip to the job.' : ''}`;
    const people = (await q(`SELECT id, role, access FROM app_users WHERE active AND (role = ANY($1::text[]) OR (role='Project Manager' AND id IN (SELECT user_id FROM project_members WHERE project_id=$2)))`, [MANAGE, k.project_id])).filter((u) => can(u, 'projects'));
    let n = 0;
    for (const u of people) {
      try {   // one person who cannot be told never stops the others
        n += (await notifyUser(u.id, { kind: 'extra_work', title, body: `Ticket ${k.number}: ${k.request.slice(0, 160)}. ${signed ? `Signed by ${k.signed_name}.` : `Not signed: ${k.not_signed_reason.slice(0, 120)}`} Price it and create the change order on the project's Change Orders tab. ${more}`, link, dedupe: `ewt:${id}:${k.status}` })).length;
      } catch (err) { console.error('extra work alert not raised for one person:', err.message); }
    }
    return n;
  } catch (err) { console.error('extra work alert not raised:', err.message); return 0; }
}
// Signing. An Open ticket, or one saved Not Signed that has no change order yet (the superintendent was not on site that day).
// The phone sends back the version of the ticket it showed. If the ticket or its photos changed since (the office, or the supervisor on
// another phone), nothing is signed and the phone shows the ticket again: a signature goes only on what the person read.
const CHANGED = 'The ticket was changed after it was opened. Read it again, then sign.';
const sameVersion = (k, b) => { if (b.version === undefined || b.version === null || String(b.version) !== k.version) throw new HttpError(409, CHANGED); };
export async function sign(scope, id, b) {
  if (scope.employeeId) await supervisor(scope.employeeId);
  const name = text(b.printedName, 'Printed name', { max: 120 }); if (name.length < 2) throw bad('Type the printed name of the person signing.');
  const png = checkSignature(b.signature);
  await tx(async (t) => {
    const k = await one(t, id, scope, { lock: true });
    if (k.status === 'Signed') throw new HttpError(409, 'This ticket is already signed.');
    if (k.status === 'Void' || k.change_order_id) throw new HttpError(409, k.status === 'Void' ? 'This ticket was voided and cannot be signed.' : 'This ticket already has a change order and cannot be signed now.');
    sameVersion(k, b);
    await t(`UPDATE extra_work_tickets SET status='Signed', signed_name=$2, signature_png=$3, signed_at=now(), closed_at=COALESCE(closed_at, now()), updated_at=now() WHERE id=$1`, [id, name, png]);
  });
  await closedAlert(id);
  return get(scope, id);
}
export async function notSigned(scope, id, b) {
  if (scope.employeeId) await supervisor(scope.employeeId);
  const reason = text(b.reason, 'The reason it was not signed', { max: 500 });
  await tx(async (t) => {
    const k = await one(t, id, scope, { lock: true });
    if (k.status !== 'Open') throw new HttpError(409, k.status === 'Not Signed' ? 'This ticket is already saved as Not Signed.' : LOCKED);
    sameVersion(k, b);
    await t(`UPDATE extra_work_tickets SET status='Not Signed', not_signed_reason=$2, closed_at=now(), updated_at=now() WHERE id=$1`, [id, reason]);
  });
  await closedAlert(id);
  return get(scope, id);
}
export async function signatureFile(projectId, id) {
  const [k] = await q('SELECT number, signature_png FROM extra_work_tickets WHERE id=$1 AND project_id=$2', [id, projectId]); if (!k?.signature_png) throw new HttpError(404, 'Signature not found.');
  return { name: `Ticket ${k.number} signature.png`, mime: 'image/png', bytes: k.signature_png };
}
// The office voids a signed (or Not Signed) ticket that should not become a change order: written twice, or covered by the contract after all.
// A voided ticket stays on the list, raises no alert and cannot become a change order.
export async function voidTicket(user, projectId, id, b) {
  const reason = text(b.reason, 'The reason it is voided', { max: 500 });
  await tx(async (t) => {
    const k = await one(t, id, { projectId }, { lock: true });
    if (k.status === 'Void') throw new HttpError(409, 'This ticket is already voided.');
    if (k.status === 'Open') throw new HttpError(409, 'This ticket is still being written. Delete it instead.');
    if (k.change_order_id) throw new HttpError(409, `This ticket already has change order ${k.co_number}. Delete that change order first.`);
    await t(`UPDATE extra_work_tickets SET status='Void', void_reason=$2, voided_at=now(), voided_by=$3, updated_at=now() WHERE id=$1`, [id, reason, user.id]);
  });
  return get({ projectId }, id);
}

// ------------------------------------------------------------------ the ticket as a PDF (no prices)
export async function pdf(projectId, id) {
  const [k] = await q(`SELECT ${COLS}, k.signature_png, g.name AS gc, p.address, p.city, p.state, p.zip ${FROM} JOIN gcs g ON g.id=p.gc_id WHERE k.id=$1 AND k.project_id=$2`, [id, projectId]); if (!k) throw gone();
  const photos = await q('SELECT name, mime, size, storage_key FROM extra_work_photos WHERE ticket_id=$1 ORDER BY seq, created_at', [id]);
  const pics = []; for (const p of photos) { let bytes = null; if (p.size <= 4 * 1024 * 1024) bytes = await fs.promises.readFile(photoPath(p.storage_key)).catch(() => null);
    if (bytes && p.mime === 'image/png' && !pngRead(bytes)?.printable) bytes = null;   // a PNG the PDF library cannot safely print is named, not printed
    pics.push({ name: p.name, bytes }); }   // a very large photo is named, not printed, so the PDF stays a size that can be emailed
  const bytes = await new Promise((resolve, reject) => {
    const M = 54, W = 612 - 2 * M, BOTTOM = 792 - M, doc = new PDFDocument({ size: 'LETTER', margins: { top: M, bottom: M, left: M, right: M }, info: { Title: `Extra Work Ticket ${k.number}`, Author: 'byOther Construction, LLC' } });
    const chunks = []; doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    doc.registerFont('r', FONT('Carlito-Regular.ttf')); doc.registerFont('b', FONT('Carlito-Bold.ttf'));
    let y = M;
    const room = (hh) => { if (y + hh > BOTTOM) { doc.addPage(); y = M; } };
    const para = (t, { font = 'r', size = 11, color = '#000', gap = 6, x = M, width = W } = {}) => { doc.font(font).fontSize(size); const hh = doc.heightOfString(String(t), { width }); room(hh); doc.fillColor(color).text(String(t), x, y, { width }); y += hh + gap; };
    const pair = (label, value) => { doc.font('r').fontSize(11); const hh = doc.heightOfString(String(value), { width: W - 120 }); room(hh); doc.font('b').fontSize(11).fillColor('#000').text(label, M, y, { width: 115 }); doc.font('r').text(String(value), M + 120, y, { width: W - 120 }); y += hh + 4; };
    const table = (cols, rows) => {
      const head = () => { room(40); let x = M; doc.rect(M, y, W, 18).fill('#44546A'); for (const [t, w, a] of cols) { doc.font('b').fontSize(10.5).fillColor('#fff').text(t, x + 4, y + 4, { width: w - 8, align: a || 'left', lineBreak: false }); x += w; } y += 18; };
      head();
      for (const r of rows) {
        const hh = Math.max(...r.map((c, i) => { doc.font('r').fontSize(10.5); return doc.heightOfString(String(c), { width: cols[i][1] - 8 }); })) + 8;
        if (y + hh > BOTTOM) { doc.addPage(); y = M; head(); }
        let x = M; r.forEach((c, i) => { doc.font('r').fontSize(10.5).fillColor('#000').text(String(c), x + 4, y + 4, { width: cols[i][1] - 8, align: cols[i][2] || 'left' }); x += cols[i][1]; });
        doc.lineWidth(0.5).strokeColor('#BFBFBF').moveTo(M, y + hh).lineTo(M + W, y + hh).stroke(); y += hh;
      }
      y += 10;
    };
    para(`Extra Work Ticket ${k.number}`, { font: 'b', size: 20, gap: 2 }); para('byOther Construction, LLC', { color: '#555', gap: 12 });
    pair('Project', k.project); pair('General Contractor', k.gc);
    const where = [k.address, k.city, [k.state, k.zip].filter(Boolean).join(' ')].filter(Boolean).join(', '); if (where) pair('Jobsite', where);
    pair('Date Of The Work', dayName(k.work_date)); if (k.night) pair('Night Or After Hours', 'Yes: this work was done at night or after hours'); if (k.return_trip) pair('Return Trip To The Job', 'Yes: we came back to the job for this work'); pair('Asked By', `${k.asked_by_name}, ${k.asked_by_company}`); if (k.maker) pair('Written By', k.maker);
    y += 6; para('What The GC Asked For', { font: 'b', size: 12, gap: 3 }); para(k.request, { gap: 12 });
    para('Crew Hours By Trade', { font: 'b', size: 12, gap: 4 });
    table([['Trade', W - 240], ['People', 70, 'right'], ['Hours Each', 85, 'right'], ['Total Hours', 85, 'right']], [...k.labor.map((l) => [l.trade, l.people, l.hours.toFixed(2), r2(l.people * l.hours).toFixed(2)]), ['Total', '', '', r2(k.labor.reduce((n, l) => n + l.people * l.hours, 0)).toFixed(2)]]);
    para('Materials Used', { font: 'b', size: 12, gap: 4 });
    if (k.materials.length) table([['Description', W - 170], ['Quantity', 85, 'right'], ['Unit', 85]], k.materials.map((m) => [m.description, m.quantity, m.unit])); else para('No materials were listed.', { color: '#555', gap: 12 });
    room(150);
    para('What The Signature Covers', { font: 'b', size: 12, gap: 3 }); para(STATEMENT, { gap: 10 });
    if (k.status === 'Signed' || (k.signature_png && k.signed_at)) {
      room(110); try { if (pngRead(k.signature_png)?.printable) doc.image(k.signature_png, M, y, { fit: [260, 80] }); } catch { /* a picture the PDF library cannot draw: the printed name and time still stand */ }
      y += 84; doc.lineWidth(0.8).strokeColor('#000').moveTo(M, y).lineTo(M + 260, y).stroke(); y += 5;
      pair('Printed Name', k.signed_name); pair('Signed', easternStamp(k.signed_at));
    } else { para(k.status === 'Not Signed' ? 'Not Signed' : 'Not Signed Yet', { font: 'b', size: 12, gap: 3 }); if (k.not_signed_reason) pair('Reason', k.not_signed_reason); }
    if (k.status === 'Void') para(`VOID: ${k.void_reason || ''}`, { font: 'b', size: 12, color: '#C00000' });
    if (pics.length) {
      doc.addPage(); y = M; para('Photos', { font: 'b', size: 12, gap: 8 });
      const bw = (W - 16) / 2, bh = 200; let col = 0;
      for (const p of pics) {
        if (col === 0) room(bh + 26);
        const x = M + col * (bw + 16);
        let drawn = false; if (p.bytes) { try { doc.image(p.bytes, x, y, { fit: [bw, bh] }); drawn = true; } catch { /* named below instead */ } }
        doc.font('r').fontSize(9).fillColor('#555').text(drawn ? p.name : `${p.name} (kept on the platform, not printed here)`, x, y + bh + 3, { width: bw, lineBreak: false, ellipsis: true });
        if (col === 1) y += bh + 26; col = 1 - col;
      }
    }
    doc.end();
  });
  return { name: `Extra Work Ticket ${k.number}.pdf`, mime: 'application/pdf', bytes };
}

// ------------------------------------------------------------------ becoming a pending change order
// The suggested price for a ticket's crew hours, from the estimating sheet in use (calc/ticketPrice.js). The sheet is read from SharePoint;
// when that fails for any reason the answer is no price with the reason, never an error that would stop the form or the change order.
// book: an already loaded sheet ({ wb, connected, chosen, problems }) or a promise of one, so a caller that has one does not read it twice.
// SharePoint can take minutes to answer when it is slow. The form and the change order never wait for it longer than SHEET_WAIT_MS:
// after that the answer is no price with the reason, and the read goes on in the background for the next time.
export const SHEET_WAIT_MS = 8000;
// The Minimum Ticket / Trip Charge: one dollar amount per trade, typed by the owner in Admin, AI Estimating (app_settings
// 'ticket_minimums': { amounts: { trade id: dollars }, setAt, setBy }). Nothing is set until the owner types it, and no amount lives in
// the code. An empty box or 0 means that trade has none. The one amount does two things on Create Change Order (calc/ticketPrice.js):
// it is added as the trip charge, on top of labor and materials, when we returned to the job; and it is the least any ticket in that
// trade starts at. Office only, like every price.
export const MAX_TICKET_MINIMUM = 100000;
const savedMinimums = async () => (await q(`SELECT value FROM app_settings WHERE key='ticket_minimums'`))[0]?.value ?? {};
// the amounts in force, by trade id, for the price suggestion
const minimumAmounts = async () => Object.fromEntries(Object.entries((await savedMinimums()).amounts || {}).filter(([, a]) => Number(a) > 0).map(([id, a]) => [id, Number(a)]));
// The Admin card: every trade on the Trades list with its amount (null when none is set). An archived trade is listed only while it holds one.
export async function ticketMinimums() {
  const v = await savedMinimums(), a = v.amounts || {}, trades = await q('SELECT id, name, archived FROM trades ORDER BY lower(name)');
  return { trades: trades.filter((t) => !t.archived || Number(a[t.id]) > 0).map((t) => ({ id: t.id, name: t.name, archived: !!t.archived, amount: Number(a[t.id]) > 0 ? Number(a[t.id]) : null })), max: MAX_TICKET_MINIMUM, setAt: v.setAt ?? null, setBy: v.setBy ?? null };
}
// b: { amounts: { trade id: dollars, or '' for none } }. A trade that is not sent keeps what it has.
export async function saveTicketMinimums(user, b) {
  if (!b?.amounts || typeof b.amounts !== 'object' || Array.isArray(b.amounts)) throw bad('Send the minimum for each trade.');
  const names = new Map((await q('SELECT id, name FROM trades')).map((t) => [t.id, t.name])), next = { ...((await savedMinimums()).amounts || {}) };
  for (const [id, raw] of Object.entries(b.amounts)) {
    if (!names.has(id)) throw bad('One of the trades is no longer on the Trades list. Open the page again.');
    const label = `${MIN_LABEL} for ${names.get(id)}`;
    if (raw === '' || raw === null) { delete next[id]; continue; }
    if (typeof raw !== 'number' && typeof raw !== 'string') throw bad(`${label} must be a dollar amount.`);
    const n = money(typeof raw === 'string' ? raw.trim() : raw, label);
    if (n > MAX_TICKET_MINIMUM) throw bad(`${label} cannot be more than $${MAX_TICKET_MINIMUM.toLocaleString('en-US')}.`);
    if (n > 0) next[id] = n; else delete next[id];   // 0 is the same as none
  }
  await q(`INSERT INTO app_settings(key,value) VALUES ('ticket_minimums',$1) ON CONFLICT (key) DO UPDATE SET value=$1, updated_at=now()`, [{ amounts: next, setAt: new Date().toISOString(), setBy: user.name || user.email || null }]);
  return ticketMinimums();
}
// typed: what the office set on the form ({ materials: dollars, trip: Add Trip Charge }). Without it: no materials, and the trip charge follows the ticket's Return Trip tick.
async function suggested(k, book = null, waitMs = SHEET_WAIT_MS, typed = {}) {
  const ticket = { labor: k.labor || [], materials: k.materials || [], night: !!k.night, signed: k.status === 'Signed', returnTrip: !!k.return_trip, tripCharge: typed.trip ?? !!k.return_trip, materialsAmount: typed.materials ?? 0,
    minimums: await minimumAmounts().catch((e) => { console.error('ticket minimums not read:', e.message); return {}; }) };
  let timer;
  try {
    const reading = Promise.resolve(book ?? workbookInUse()); reading.catch(() => {});   // if it fails after the wait is over, nobody is left to hear it
    const late = new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error('the estimating sheet took too long to read'), { slow: true })), waitMs); });
    return ticketPrice(await Promise.race([reading, late]), ticket);
  } catch (err) { console.error('extra work price not suggested:', err.message);
    // the sheet did not come: no price from it, said with the reason (a ticket of trades the sheet never prices by the hour still gets its starting figure)
    return ticketPrice({ wb: null, reason: err.slow ? 'The estimating sheet took too long to read from SharePoint, so no price was worked out. Open the ticket again in a minute to see it.' : 'The estimating sheet could not be read just now, so no price could be worked out.' }, ticket);
  } finally { clearTimeout(timer); }
}
// What the Create Change Order form starts with. Revenue Change starts at the price the estimating sheet gives for the ticket's crew
// hours (the same rates and rules as the Price Calculator), shown with its working so the office can check and change it. When the sheet
// gives no price by the hour or the day for a trade on the ticket, or cannot be read, Revenue Change starts empty with the exact reason.
// Materials have no price on the sheet: the office types their price in Materials on the form and it is added. The owner's Trip Charge
// is added when Add Trip Charge is ticked, which starts ticked on a ticket that says Return Trip To The Job, and the total never starts
// below the owner's Minimum Ticket (see above). Nothing here invents a rate, and employee pay is never used.
export async function prefill(projectId, id, { book = null, waitMs = SHEET_WAIT_MS } = {}) {
  const k = await one(q, id, { projectId }), pricing = await suggested(k, book, waitMs);
  const pts = await q('SELECT pt.id, pt.trade_id FROM project_trades pt WHERE pt.project_id=$1', [projectId]);
  // the trade with the most hours on the ticket, when the project has it; otherwise the office chooses
  const byHours = [...k.labor].sort((a, b) => b.people * b.hours - a.people * a.hours), pick = byHours.map((l) => pts.find((p) => p.trade_id === l.tradeId)).find(Boolean);
  // The description holds 1,000 characters. Who asked, the hours, the materials and who signed are what the office prices from, so they
  // are kept whole and a long request is the part that is shortened (the full request stays on the ticket and its PDF).
  const head = `Extra work ticket ${k.number} (${k.work_date}): `, ask = k.request.replace(/\s+/g, ' ').trim().replace(/[.]$/, '');
  const tail = [`Asked by ${k.asked_by_name}, ${k.asked_by_company}.`, `Labor: ${k.labor.map((l) => `${l.trade} ${l.people} x ${l.hours} h = ${r2(l.people * l.hours)} h`).join('; ')}.`,
    k.materials.length ? `Materials: ${k.materials.map((m) => `${m.quantity} ${m.unit} ${m.description}`).join('; ')}.` : null,
    k.night ? 'Night or after-hours work.' : null, k.return_trip ? 'Return trip to the job.' : null, k.status === 'Signed' ? `Signed by ${k.signed_name}.` : 'Not signed by the GC.'].filter(Boolean).join(' ');
  const room = Math.max(200, 1000 - head.length - tail.length - 1);   // the request always keeps at least 200 characters
  let description = `${head}${ask.length + 1 > room ? ask.slice(0, room - 3).trimEnd() + '...' : ask + '.'} ${tail}`;
  if (description.length > 1000) description = description.slice(0, 997) + '...';   // only when the hours and materials alone do not fit
  // The note at the top of the form is printed once and never redrawn, so it does not restate the parts of the price (they change as
  // the office types Materials or changes the tick): it points to the box below, which is worked out again each time.
  return { number: '', projectTradeId: pick?.id ?? null, description, amount: pricing.suggested, status: 'Pending', pricing, materials: '', tripCharge: !!k.return_trip,
    priceNote: pricing.suggested === null ? 'Revenue Change starts empty; the reason is in the box below. Type the price agreed with the GC.'
      : pricing.minimum?.starting ? 'Revenue Change starts at the starting figure shown below and follows it as you type Materials or change Add Trip Charge. The estimating sheet does not price this labor by the hour, so price the hours on the ticket yourself, add them, and change it to the price agreed with the GC.'
      : 'Revenue Change starts at the suggested price shown below and follows it as you type Materials or change Add Trip Charge. It is a suggestion: change it to the price agreed with the GC.' };
}
// One ticket makes at most one change order. The ticket is locked while the change order is added, so a second press, or a second
// person at the same moment, waits and is then told one already exists. The change order is always Pending: only a person approves it later.
// How the price was suggested is kept with the ticket (price_basis): labor, materials, the trip charge, whether the minimum raised it,
// and the amount the office entered, so it can be explained later. b.materials (dollars, optional) and b.tripCharge (yes or no; a page
// that sends none follows the ticket's Return Trip tick) are what the office set on the form; the total is worked out again here.
export async function createChangeOrder(user, projectId, id, b, { book = null, waitMs = SHEET_WAIT_MS } = {}) {
  const v = coFields({ number: b.number, description: b.description, projectTradeId: b.projectTradeId, amount: b.amount, status: 'Pending', approvedDate: null });
  // Materials is optional: nothing sent, an empty box or only spaces is none. Anything that is not text or a number (yes/no, a list) is refused, never read as an amount.
  const raw = typeof b.materials === 'string' ? b.materials.trim() : b.materials; if (raw !== undefined && raw !== null && typeof raw !== 'string' && typeof raw !== 'number') throw bad('Materials must be a dollar amount.');
  const typed = { materials: raw === undefined || raw === null || raw === '' ? 0 : money(raw, 'Materials') };
  if (b.tripCharge !== undefined && b.tripCharge !== null) { if (typeof b.tripCharge !== 'boolean') throw bad('Add Trip Charge was not sent correctly.'); typed.trip = b.tripCharge; }
  const before = await one(q, id, { projectId });
  const refuse = (k) => { if (k.change_order_id) throw new HttpError(409, `This ticket already has a change order${k.co_number ? ` (${k.co_number})` : ''}. One ticket makes one change order.`); if (k.status === 'Void') throw new HttpError(409, 'A voided ticket cannot become a change order.'); if (!['Signed', 'Not Signed'].includes(k.status)) throw new HttpError(409, 'Get the ticket signed, or save it as Not Signed, before creating the change order.'); };
  refuse(before);
  // worked out again here from the sheet, never taken from the browser, and before the lock is taken (reading the sheet can be slow)
  const p = await suggested(before, book, waitMs, typed), basis = { at: new Date().toISOString(), by: user.name || user.email || null, entered: v.amount, suggested: p.suggested, labor: p.labor, materials: p.materials, tripCharge: p.trip, minimumRaised: !!p.minimum?.applied, returnTrip: !!before.return_trip, sheet: p.sheet, sheetLine: p.sheetLine, rows: p.rows, reasons: p.reasons, notes: p.notes, notIncluded: p.notIncluded, night: p.night, minimum: p.minimum, text: p.text };
  // the PDF is what was signed; it is written before the lock is taken (a signed ticket no longer changes) and removed again if the change order is not made
  const file = await pdf(projectId, id), saved = await saveFile(file.bytes, file.name, { reuse: true }), again = reusedId(saved, projectId);
  let made;
  try {
    made = await tx(async (t) => {
      await lockProjects(t, [projectId]);
      const k = await one(t, id, { projectId }, { lock: true }); refuse(k);
      if (k.status !== before.status || String(k.signed_at) !== String(before.signed_at)) throw new HttpError(409, 'The ticket changed while the change order was being created. Open it again.');
      const docId = again ?? (await t(`INSERT INTO documents(category,name,storage_key,mime,size,project_id,created_by,sha256) VALUES ('Approved CO',$1,$2,$3,$4,$5,$6,$7) RETURNING id`, [file.name, saved.key, saved.mime, saved.size, projectId, user.id, saved.sha256]))[0].id;
      const c = await insertChangeOrder(t, projectId, v, docId);
      await t('UPDATE extra_work_tickets SET change_order_id=$2, price_basis=$3, updated_at=now() WHERE id=$1', [id, c.id, JSON.stringify(basis)]);
      return { id: c.id, documentId: docId };
    });
  } catch (e) { if (!again && saved.key) await dropFiles([saved.key]); throw coNumberTaken(e); }
  // a copy goes to the project's change order folder in SharePoint when that is connected; a failure there never undoes the change order
  if (!again) { const up = await folders.pushProjectFile(projectId, { category: 'Approved CO', filename: file.name, bytes: file.bytes, mime: file.mime }).catch(() => null); if (up?.webUrl) await q('UPDATE documents SET sp_url=$2 WHERE id=$1', [made.documentId, up.webUrl]).catch(() => {}); }
  return { id: made.id, number: v.number, documentId: made.documentId, ticket: await get({ projectId }, id) };
}

// ------------------------------------------------------------------ the periodic check
// A ticket signed or saved Not Signed more than STALE_DAYS days ago that still has no change order: the owner is told, once per ticket
// (an alert in the platform, listed in the owner's daily alert email). Voided tickets and tickets on deleted projects raise nothing. The ticket is
// marked as told only after the owner was told, so a failure is tried again at the next check and nobody is told twice.
export async function staleAlerts() {
  try {
    const rows = await q(`SELECT k.id, k.number, k.project_id, k.status, k.work_date, k.request, k.closed_at, p.name AS project FROM extra_work_tickets k JOIN projects p ON p.id=k.project_id
      WHERE k.status IN ('Signed','Not Signed') AND k.change_order_id IS NULL AND k.stale_alert_at IS NULL AND k.closed_at < now() - ($1 || ' days')::interval ORDER BY k.closed_at`, [String(STALE_DAYS)]);
    if (!rows.length) return { raised: 0 };
    const owners = await q('SELECT id FROM app_users WHERE active AND role = ANY($1::text[])', [SUPER]); if (!owners.length) return { raised: 0 };
    let raised = 0;
    for (const k of rows) {
      try {
        const title = `Extra work ticket waiting over ${STALE_DAYS} days: ${k.project}`, link = `#/projects/${k.project_id}/cos`, since = easternStamp(k.closed_at);
        const body = `Ticket ${k.number} (${k.status}, work of ${dayName(k.work_date)}) has had no change order since ${since}: ${k.request.slice(0, 160)}`;
        for (const u of owners) { await notifyUser(u.id, { kind: 'extra_work', title, body: `${body}. Create the change order on the project's Change Orders tab, or mark the ticket Void.`, link, dedupe: `ewt:stale:${k.id}` }); }
        await q('UPDATE extra_work_tickets SET stale_alert_at=now() WHERE id=$1 AND stale_alert_at IS NULL', [k.id]); raised++;
      } catch (err) { console.error('extra work reminder not raised for one ticket:', err.message); }
    }
    return { raised };
  } catch (err) { console.error('extra work reminders', err.message); return { raised: 0 }; }
}
