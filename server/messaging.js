import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { q, tx } from './db.js';
import { bad, text, dateStr, HttpError } from './http.js';
import { notifyUser, emailUser, alertsCanSend, sendQueued } from './compliance.js';
import { UPLOAD_DIR } from './documents.js';
import { todayEastern } from '../src/lib/estimating.ts';

export const STAFF = ['Super Admin', 'Sub Admin', 'Exec Assistant', 'Estimator', 'Project Manager'];
// What a message or to-do can point at. `label` is shown to the user; `route` is where it opens.
export const LINKABLE = {
  project: { sql: 'SELECT name AS label FROM projects WHERE id=$1', route: (id) => `#/projects/${id}` },
  document: { sql: `SELECT name AS label FROM documents WHERE id=$1 AND category <> 'Employee ID' AND NOT restricted`, route: (id) => `/api/documents/${id}/file` },
  vendor: { sql: 'SELECT name AS label FROM subcontractors WHERE id=$1', route: () => '#/compliance' },
  supplier: { sql: 'SELECT name AS label FROM suppliers WHERE id=$1', route: () => '#/admin' },
  receipt: { sql: `SELECT s.name || ' ' || si.reference AS label FROM supplier_invoices si JOIN suppliers s ON s.id=si.supplier_id WHERE si.id=$1`, route: () => '#/projects/receipts' },
  payment_request: { sql: `SELECT s.name || ' payment ' || pr.amount AS label FROM payment_requests pr JOIN sub_invoices si ON si.id=pr.sub_invoice_id JOIN sub_commitments sc ON sc.id=si.commitment_id JOIN subcontractors s ON s.id=sc.subcontractor_id WHERE pr.id=$1`, route: () => '#/compliance' },
};
export const registerLinkable = (kind, spec) => { LINKABLE[kind] = spec; };
const routeFor = (kind, id) => LINKABLE[kind]?.route(id) ?? null;

async function resolveLinks(t, links) {
  if (!Array.isArray(links)) return [];
  if (links.length > 10) throw bad('Link up to 10 records.');
  const out = [];
  for (const l of links) {
    const spec = LINKABLE[l?.kind]; if (!spec) throw bad('That kind of record cannot be linked.');
    if (!/^[0-9a-f-]{36}$/i.test(String(l.id))) throw bad('A linked record was not found.');
    const [r] = await t(spec.sql, [l.id]); if (!r) throw bad('A linked record was not found.');
    out.push({ kind: l.kind, id: l.id, label: r.label });
  }
  return out;
}
const saveLinks = async (t, ownerKind, ownerId, links) => { for (const l of links) await t('INSERT INTO record_links(owner_kind,owner_id,kind,record_id,label) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING', [ownerKind, ownerId, l.kind, l.id, l.label]); };
const linksOf = async (ownerKind, ids) => ids.length ? (await q('SELECT owner_id, kind, record_id, label FROM record_links WHERE owner_kind=$1 AND owner_id = ANY($2::uuid[])', [ownerKind, ids])).map((l) => ({ ownerId: l.owner_id, kind: l.kind, id: l.record_id, label: l.label, route: routeFor(l.kind, l.record_id) })) : [];

export const directory = () => q(`SELECT id, name, email, title, role FROM app_users WHERE active AND role = ANY($1::text[]) ORDER BY name`, [STAFF]);
export async function searchRecords(kind, term) {
  const t = `%${String(term || '').trim().replace(/[%_]/g, '')}%`;
  const sql = { project: `SELECT id, name AS label FROM projects WHERE name ILIKE $1 ORDER BY name LIMIT 15`, vendor: `SELECT id, name AS label FROM subcontractors WHERE name ILIKE $1 ORDER BY name LIMIT 15`, supplier: `SELECT id, name AS label FROM suppliers WHERE name ILIKE $1 ORDER BY name LIMIT 15`,
    document: `SELECT id, name AS label FROM documents WHERE name ILIKE $1 AND category <> 'Employee ID' AND NOT restricted ORDER BY created_at DESC LIMIT 15`, receipt: `SELECT si.id, s.name || ' ' || si.reference AS label FROM supplier_invoices si JOIN suppliers s ON s.id=si.supplier_id WHERE s.name || ' ' || si.reference ILIKE $1 ORDER BY si.invoice_date DESC NULLS LAST LIMIT 15`,
    opportunity: `SELECT id, name AS label FROM opportunities WHERE merged_into IS NULL AND name ILIKE $1 ORDER BY due_date DESC NULLS LAST LIMIT 15` }[kind];
  if (!sql || !LINKABLE[kind]) throw bad('Choose what to search for.');
  return (await q(sql, [t])).map((r) => ({ kind, id: r.id, label: r.label }));
}

// ------------------------------------------------------------------ photos on messages, to-dos and comments
// A photo is uploaded on its own first (a picked file, or a screenshot pasted into the text box) and is attached when the message,
// to-do or comment is sent. The type is read from the file's first bytes, never from its name (a pasted screenshot is just "image.png").
const PHOTO_TYPES = [
  ['image/png', '.png', (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
  ['image/jpeg', '.jpg', (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/gif', '.gif', (b) => b.length > 6 && /^GIF8[79]a$/.test(b.subarray(0, 6).toString('latin1'))],
  ['image/webp', '.webp', (b) => b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'],
];
export const PHOTO_MAX_BYTES = 10 * 1024 * 1024, PHOTOS_PER_ITEM = 10;
// The picture type read from a file's first bytes ([mime, extension]), or nothing: the same check for every photo taken into the platform.
export const photoType = (bytes) => PHOTO_TYPES.find(([, , ok]) => ok(bytes)) ?? null;
const ADMINS = ['Super Admin', 'Sub Admin'];
const photoPath = (key) => path.join(UPLOAD_DIR, path.basename(key));
const dropFiles = (keys) => Promise.all(keys.map((k) => fs.promises.rm(photoPath(k), { force: true }).catch(() => {})));
export async function uploadPhoto(user, filename, bytes) {
  if (!bytes?.length) throw bad('The photo is empty.');
  if (bytes.length > PHOTO_MAX_BYTES) throw bad('A photo can be up to 10 MB. Send it at a smaller size (on a phone: share it as Medium or Large).');
  const type = PHOTO_TYPES.find(([, , ok]) => ok(bytes));
  if (!type) throw bad('Attach a picture: PNG, JPG, GIF or WebP. A screenshot pasted with Ctrl+V works.');
  const [mime, ext] = type;
  const base = path.basename(String(filename || ''), path.extname(String(filename || ''))).replace(/[^\w .()-]+/g, '').trim().slice(0, 120) || 'photo';
  const name = base + ext, key = crypto.randomBytes(16).toString('hex') + ext;
  await fs.promises.mkdir(UPLOAD_DIR, { recursive: true }); await fs.promises.writeFile(photoPath(key), bytes, { mode: 0o600 });
  const [r] = await q('INSERT INTO message_photos(name,mime,size,storage_key,created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id', [name, mime, bytes.length, key, user.id]);
  // photos uploaded but never sent (the page was closed) are cleared after two days
  q(`DELETE FROM message_photos WHERE owner_id IS NULL AND created_at < now() - interval '2 days' RETURNING storage_key`).then((rows) => dropFiles(rows.map((x) => x.storage_key))).catch(() => {});
  return { id: r.id, name, size: bytes.length };
}
// The photo ids sent with a message, to-do or comment (checked before anything is saved).
const photoIdsOf = (v) => {
  if (v == null) return [];
  if (!Array.isArray(v)) throw bad('Photos were not sent correctly.');
  const ids = [...new Set(v.map(String))];
  if (ids.length > PHOTOS_PER_ITEM) throw bad(`Attach up to ${PHOTOS_PER_ITEM} photos at a time.`);
  if (ids.some((x) => !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x))) throw bad('A photo was not found. Attach it again.');
  return ids;
};
// Attaches photos the person uploaded and has not sent yet, in the order given.
async function takePhotos(t, user, ids, kind, ownerId) {
  if (!ids.length) return 0;
  const [{ n }] = await t('SELECT COALESCE(MAX(seq),0)::int AS n FROM message_photos WHERE owner_kind=$1 AND owner_id=$2', [kind, ownerId]);
  for (const [i, id] of ids.entries()) {
    const r = await t('UPDATE message_photos SET owner_kind=$1, owner_id=$2, seq=$3 WHERE id=$4 AND owner_id IS NULL AND created_by=$5 RETURNING id', [kind, ownerId, n + i + 1, id, user.id]);
    if (!r.length) throw bad('A photo was already sent or removed. Attach it again.');
  }
  return ids.length;
}
const photosOf = async (kind, ids) => {
  const by = new Map(ids.map((id) => [id, []]));
  if (ids.length) for (const p of await q('SELECT id, owner_id, name, created_by FROM message_photos WHERE owner_kind=$1 AND owner_id = ANY($2::uuid[]) ORDER BY seq, created_at', [kind, ids])) by.get(p.owner_id)?.push({ id: p.id, name: p.name, byId: p.created_by });
  return by;
};
const photoWords = (n) => (n === 1 ? 'a photo' : `${n} photos`);
// Who may open a photo: the uploader while it is not sent; then the people in the conversation, or the people who can see the to-do.
export async function photoFile(user, id) {
  const [p] = await q('SELECT owner_kind, owner_id, name, mime, storage_key, created_by FROM message_photos WHERE id=$1', [id]);
  const gone = () => new HttpError(404, 'Photo not found.'); if (!p) throw gone();
  if (!p.owner_kind) { if (p.created_by !== user.id) throw gone(); }
  else if (p.owner_kind === 'message') { const [m] = await q('SELECT thread_id FROM messages WHERE id=$1', [p.owner_id]); if (!m) throw gone(); await member(q, m.thread_id, user.id); }
  else if (p.owner_kind === 'todo') { if (!(await q('SELECT 1 FROM todos WHERE id=$1', [p.owner_id])).length) throw gone(); }   // like a to-do's notes: every office user sees the to-do list
  else { const [c] = await q('SELECT todo_id FROM todo_comments WHERE id=$1', [p.owner_id]); if (!c) throw gone(); await canSee(user, c.todo_id); }
  return { name: p.name, mime: p.mime, file: photoPath(p.storage_key) };
}
// A photo not sent yet can be taken off by the person who added it. A photo on a to-do can be taken off by whoever added
// that photo, the person who added the to-do, or an admin. Photos in a message or a comment stay, like the words.
export async function removePhoto(user, id) {
  const r = await tx(async (t) => {
    const [p] = await t('SELECT p.owner_kind, p.owner_id, p.created_by, p.storage_key, td.created_by AS todo_by FROM message_photos p LEFT JOIN todos td ON p.owner_kind=\'todo\' AND td.id=p.owner_id WHERE p.id=$1 FOR UPDATE OF p', [id]);
    if (!p || (!p.owner_kind && p.created_by !== user.id)) throw new HttpError(404, 'That photo was already sent or removed.');
    if (p.owner_kind && (p.owner_kind !== 'todo' || ![p.created_by, p.todo_by].includes(user.id) && !ADMINS.includes(user.role))) throw new HttpError(403, p.owner_kind === 'todo' ? 'Only the person who added the photo or the to-do, or an admin, can take it off.' : 'A photo that was sent cannot be taken off.');
    await t('DELETE FROM message_photos WHERE id=$1', [id]);
    if (p.owner_kind === 'todo') await note(t, p.owner_id, null, `A photo was taken off by ${user.name || user.email}.`);
    return { key: p.storage_key, todoId: p.owner_kind === 'todo' ? p.owner_id : null };
  });
  if (r.todoId) await endChainSafe('todo', user.id, r.todoId, 'edited');
  await dropFiles([r.key]); return { ok: true };
}

// ------------------------------------------------------------------ conversations
const member = async (t, threadId, userId) => { if (!(await t('SELECT 1 FROM thread_members WHERE thread_id=$1 AND user_id=$2', [threadId, userId])).length) throw new HttpError(404, 'Conversation not found.'); };
export const listThreads = (userId) => q(`SELECT th.id, th.subject, th.updated_at,
    (SELECT COALESCE(NULLIF(body,''), 'Sent a photo.') FROM messages WHERE thread_id=th.id ORDER BY created_at DESC LIMIT 1) AS last_body,
    (SELECT u.name FROM messages m JOIN app_users u ON u.id=m.sender_id WHERE m.thread_id=th.id ORDER BY m.created_at DESC LIMIT 1) AS last_from,
    (SELECT COUNT(*)::int FROM messages m WHERE m.thread_id=th.id AND m.sender_id <> $1 AND (tm.last_read_at IS NULL OR m.created_at > tm.last_read_at)) AS unread,
    (SELECT json_agg(u.name ORDER BY u.name) FROM thread_members x JOIN app_users u ON u.id=x.user_id WHERE x.thread_id=th.id) AS members
  FROM threads th JOIN thread_members tm ON tm.thread_id=th.id AND tm.user_id=$1 ORDER BY th.updated_at DESC LIMIT 100`, [userId]);
// The email that goes with a new message or a to-do from someone else.
const clip = (s, n) => (String(s).length > n ? String(s).slice(0, n) + '…' : String(s));
const mailMessage = (to, user, subject, body, threadId, messageId, photos = 0) => emailUser(to, { subject: `New message from ${user.name || user.email}: ${subject}`, dedupe: `alert:msg:${messageId}:${to}`,
  text: (base) => `${user.name || user.email} sent you a message.\n\nSubject: ${subject}${body ? `\n\n${clip(body, 2000)}` : ''}${photos ? `\n\n(${photoWords(photos)} attached. Open the message in the app to see ${photos === 1 ? 'it' : 'them'}.)` : ''}${base ? `\n\nOpen it and reply: ${base}/#/messages/${threadId}` : ''}` });
// The short line on an alert: the start of the text, or that photos were sent.
const alertLine = (body, photos) => (body ? body.slice(0, 140) : `Sent ${photoWords(photos)}.`);
const mailTodo = (to, user, todo, id, fresh, round) => emailUser(to, { subject: `${fresh ? 'New to-do' : 'To-do assigned to you'} from ${user.name || user.email}: ${todo.title}`, dedupe: `alert:todo:${id}:${to}:r${round}`,   // one email each time it is given to this person
  text: (base) => `${user.name || user.email} assigned you a to-do.\n\n${todo.title}\nPriority: ${todo.priority || 'Normal'}${todo.due ? `\nDue: ${todo.due}` : ''}${todo.notes ? `\n\n${clip(todo.notes, 1500)}` : ''}${todo.photos ? `\n\n(${photoWords(todo.photos)} attached. Open the to-do in the app to see ${todo.photos === 1 ? 'it' : 'them'}.)` : ''}${base ? `\n\nOpen your to-dos: ${base}/#/messages/todos` : ''}` });
export async function createThread(user, b, { copyPhotosFrom = null } = {}) {   // copyPhotosFrom: set only by sendAsMessage, never from the request
  const photoIds = photoIdsOf(b.photoIds), subject = text(b.subject, 'Subject', { max: 200 }), body = text(b.body, 'Message', { max: 5000, required: !photoIds.length });
  const ids = [...new Set([user.id, ...(Array.isArray(b.memberIds) ? b.memberIds : [])])];
  const r = await tx(async (t) => {
    const ok = await t('SELECT id FROM app_users WHERE id = ANY($1::uuid[]) AND active AND role = ANY($2::text[])', [ids, STAFF]);
    if (ok.length !== ids.length) throw bad('Choose people from the team list.');
    const links = await resolveLinks(t, b.links);
    const [th] = await t('INSERT INTO threads(subject,created_by) VALUES ($1,$2) RETURNING id', [subject, user.id]);
    for (const id of ids) await t('INSERT INTO thread_members(thread_id,user_id,last_read_at) VALUES ($1,$2,$3)', [th.id, id, id === user.id ? new Date() : null]);
    const [m] = await t('INSERT INTO messages(thread_id,sender_id,body) VALUES ($1,$2,$3) RETURNING id', [th.id, user.id, body]); await saveLinks(t, 'message', m.id, links);
    await takePhotos(t, user, photoIds, 'message', m.id);
    const copied = copyPhotosFrom ? await copyPhotos(t, copyPhotosFrom, m.id, user) : 0;
    return { id: th.id, messageId: m.id, ids, photos: photoIds.length + copied };
  });
  for (const id of r.ids.filter((x) => x !== user.id)) { await notifyUser(id, { kind: 'message', title: `${user.name || user.email}: ${subject}`, body: alertLine(body, r.photos), link: `#/messages/${r.id}`, dedupe: `msg:${r.messageId}` }); await startChain('message', id, r.id, user.id); await mailMessage(id, user, subject, body, r.id, r.messageId, r.photos); }
  return { id: r.id };
}
export async function getThread(user, id) {
  const [th] = await q('SELECT id, subject, created_by FROM threads WHERE id=$1', [id]); if (!th) throw new HttpError(404, 'Conversation not found.');
  await member(q, id, user.id);
  const msgs = await q('SELECT m.id, m.body, m.created_at, m.sender_id, u.name AS sender FROM messages m JOIN app_users u ON u.id=m.sender_id WHERE m.thread_id=$1 ORDER BY m.created_at', [id]);
  const links = await linksOf('message', msgs.map((m) => m.id)), photos = await photosOf('message', msgs.map((m) => m.id));
  const members = await q('SELECT u.id, u.name, u.title FROM thread_members tm JOIN app_users u ON u.id=tm.user_id WHERE tm.thread_id=$1 ORDER BY u.name', [id]);
  const todos = await listTodos(user, { threadId: id });
  await q('UPDATE thread_members SET last_read_at=now() WHERE thread_id=$1 AND user_id=$2', [id, user.id]);
  await endChainSafe('message', user.id, id, 'opened');   // opening the conversation is the answer the reminders wait for
  return { ...th, members, todos, messages: msgs.map((m) => ({ id: m.id, body: m.body, at: m.created_at, from: m.sender, mine: m.sender_id === user.id, links: links.filter((l) => l.ownerId === m.id), photos: photos.get(m.id) || [] })) };
}
export async function reply(user, id, b) {
  const photoIds = photoIdsOf(b.photoIds), body = text(b.body, 'Message', { max: 5000, required: !photoIds.length });
  const r = await tx(async (t) => {
    await member(t, id, user.id); const links = await resolveLinks(t, b.links);
    const [m] = await t('INSERT INTO messages(thread_id,sender_id,body) VALUES ($1,$2,$3) RETURNING id', [id, user.id, body]); await saveLinks(t, 'message', m.id, links);
    await takePhotos(t, user, photoIds, 'message', m.id);
    await t('UPDATE threads SET updated_at=now() WHERE id=$1', [id]); await t('UPDATE thread_members SET last_read_at=now() WHERE thread_id=$1 AND user_id=$2', [id, user.id]);
    return { mid: m.id, subject: (await t('SELECT subject FROM threads WHERE id=$1', [id]))[0].subject, others: (await t('SELECT user_id FROM thread_members WHERE thread_id=$1 AND user_id <> $2', [id, user.id])).map((x) => x.user_id) };
  });
  await endChainSafe('message', user.id, id, 'replied');
  for (const u of r.others) { await notifyUser(u, { kind: 'message', title: `${user.name || user.email}: ${r.subject}`, body: alertLine(body, photoIds.length), link: `#/messages/${id}`, dedupe: `msg:${r.mid}` }); await startChain('message', u, id, user.id); await mailMessage(u, user, r.subject, body, id, r.mid, photoIds.length); }
  return { id: r.mid };
}
export async function addMember(user, id, userId) {
  const r = await tx(async (t) => { await member(t, id, user.id); if (!(await t('SELECT 1 FROM app_users WHERE id=$1 AND active AND role = ANY($2::text[])', [userId, STAFF])).length) throw bad('Choose someone from the team list.');
    const added = (await t('INSERT INTO thread_members(thread_id,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING user_id', [id, userId])).length;
    return added ? { subject: (await t('SELECT subject FROM threads WHERE id=$1', [id]))[0].subject, n: (await t('SELECT COUNT(*)::int AS n FROM messages WHERE thread_id=$1 AND sender_id <> $2', [id, userId]))[0].n } : null; });
  // the person added has the whole conversation unread: they are told like anyone a message is sent to (once: adding them again does nothing)
  if (r) { const who = user.name || user.email;
    await notifyUser(userId, { kind: 'message', title: `${who} added you to a conversation: ${r.subject}`, body: `${r.n} message${r.n === 1 ? '' : 's'} to read.`, link: `#/messages/${id}`, dedupe: `msgadd:${id}` }); await startChain('message', userId, id, user.id);
    await emailUser(userId, { subject: `New message from ${who}: ${r.subject}`, dedupe: `alert:msgadd:${id}:${userId}`, text: (base) => `${who} added you to a conversation.\n\nSubject: ${r.subject}\n${r.n} message${r.n === 1 ? '' : 's'} to read.${base ? `\n\nOpen it and reply: ${base}/#/messages/${id}` : ''}` }); }
}

// ------------------------------------------------------------------ to-dos
const todoShape = (r, links, photos) => ({ id: r.id, title: r.title, notes: r.notes, startDate: r.start_date, dueDate: r.due_date, status: r.status, createdBy: r.created_by_name, createdById: r.created_by, assignedTo: r.assigned_to_name, assignedToId: r.assigned_to, threadId: r.thread_id, doneAt: r.done_at,
  overdue: r.status === 'Open' && !!r.due_date && r.due_date < new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()), priority: r.priority, isNew: r.status === 'Open' && !!r.assigned_to && r.assigned_to !== r.created_by && !r.seen_at, links: links.filter((l) => l.ownerId === r.id), photos: photos?.get(r.id) || [] });
export async function listTodos(user, { assignedTo, status, threadId, linkedKind, linkedId, all } = {}) {
  const w = [], v = [];
  if (status) { v.push(status); w.push(`t.status=$${v.length}`); }
  if (threadId) { v.push(threadId); w.push(`t.thread_id=$${v.length}`); }
  if (assignedTo === 'me') { v.push(user.id); w.push(`t.assigned_to=$${v.length}`); } else if (assignedTo) { v.push(assignedTo); w.push(`t.assigned_to=$${v.length}`); }
  if (linkedKind && linkedId) { v.push(linkedKind, linkedId); w.push(`EXISTS (SELECT 1 FROM record_links rl WHERE rl.owner_kind='todo' AND rl.owner_id=t.id AND rl.kind=$${v.length - 1} AND rl.record_id=$${v.length})`); }
  if (!all && !assignedTo && !threadId && !linkedKind) { v.push(user.id); w.push(`(t.assigned_to=$${v.length} OR t.created_by=$${v.length})`); }
  const rows = await q(`SELECT t.*, c.name AS created_by_name, a.name AS assigned_to_name FROM todos t JOIN app_users c ON c.id=t.created_by LEFT JOIN app_users a ON a.id=t.assigned_to ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY (t.status='Done'), CASE t.priority WHEN 'Urgent' THEN 0 WHEN 'High' THEN 1 WHEN 'Normal' THEN 2 ELSE 3 END, t.due_date NULLS LAST, t.created_at DESC LIMIT 500`, v);
  const links = await linksOf('todo', rows.map((r) => r.id)), photos = await photosOf('todo', rows.map((r) => r.id));
  return rows.map((r) => todoShape(r, links, photos));
}
export const PRIORITIES = ['Low', 'Normal', 'High', 'Urgent'];
const todoFields = (b, creating) => {
  const v = {};
  if (creating || b.title !== undefined) v.title = text(b.title, 'To-do', { max: 300 });
  if (b.notes !== undefined) v.notes = text(b.notes, 'Notes', { max: 2000, required: false }) || null;
  if (b.startDate !== undefined) v.start_date = dateStr(b.startDate, 'Start date');
  if (b.dueDate !== undefined) v.due_date = dateStr(b.dueDate, 'Due date');
  if (b.assignedToId !== undefined) v.assigned_to = b.assignedToId || null;
  if (b.priority !== undefined) { if (!PRIORITIES.includes(b.priority)) throw bad('Choose Low, Normal, High or Urgent.'); v.priority = b.priority; }
  return v;
};
export async function createTodo(user, b) {
  const photoIds = photoIdsOf(b.photoIds), v = todoFields(b, true); if (v.assigned_to === undefined) v.assigned_to = user.id;
  // the start date is today unless one is chosen (a to-do already overdue starts on its own due date, which cannot be before the start)
  if (!v.start_date) { const today = todayEastern(); v.start_date = v.due_date && v.due_date < today ? v.due_date : today; }
  const r = await tx(async (t) => {
    if (v.assigned_to && !(await t('SELECT 1 FROM app_users WHERE id=$1 AND active AND role = ANY($2::text[])', [v.assigned_to, STAFF])).length) throw bad('Choose someone from the team list.');
    if (b.threadId && !(await t('SELECT 1 FROM thread_members WHERE thread_id=$1 AND user_id=$2', [b.threadId, user.id])).length) throw bad('Conversation not found.');
    const links = await resolveLinks(t, b.links);
    const [row] = await t('INSERT INTO todos(title,notes,start_date,due_date,assigned_to,created_by,thread_id,priority,seen_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id', [v.title, v.notes ?? null, v.start_date ?? null, v.due_date ?? null, v.assigned_to, user.id, b.threadId || null, v.priority ?? 'Normal', v.assigned_to === user.id ? new Date() : null]);
    await note(t, row.id, null, `Added by ${user.name || user.email}${v.assigned_to && v.assigned_to !== user.id ? ' and assigned to ' + ((await t('SELECT name FROM app_users WHERE id=$1', [v.assigned_to]))[0]?.name || 'a teammate') : ''}.`);
    await saveLinks(t, 'todo', row.id, links); await takePhotos(t, user, photoIds, 'todo', row.id); return row.id;
  }).catch((e) => { throw e.code === '23514' ? bad('The due date cannot be before the start date.') : e; });
  if (v.assigned_to && v.assigned_to !== user.id) { await notifyUser(v.assigned_to, { kind: 'todo', title: `New to-do from ${user.name || user.email}`, body: v.title, link: '#/messages/todos', dedupe: `todo:${r}` }); await mailTodo(v.assigned_to, user, { title: v.title, priority: v.priority, due: v.due_date, notes: v.notes, photos: photoIds.length }, r, true, await startChain('todo', v.assigned_to, r, user.id)); }
  return { id: r };
}
export async function updateTodo(user, id, b) {
  const photoIds = photoIdsOf(b.photoIds), v = todoFields(b, false);
  if (b.status !== undefined) { if (!['Open', 'Done'].includes(b.status)) throw bad('Choose Open or Done.'); v.status = b.status; v.done_at = b.status === 'Done' ? new Date() : null; v.done_by = b.status === 'Done' ? user.id : null; }
  const keys = Object.keys(v); if (!keys.length && !b.links && !photoIds.length) throw bad('Nothing to save.');
  const saved = await tx(async (t) => {
    const [cur] = await t('SELECT * FROM todos WHERE id=$1 FOR UPDATE', [id]); if (!cur) throw new HttpError(404, 'To-do not found.');
    const moved = v.assigned_to !== undefined && v.assigned_to !== cur.assigned_to;
    const who = user.name || user.email, nameOf = async (uid) => (uid ? (await t('SELECT name FROM app_users WHERE id=$1', [uid]))[0]?.name || 'a teammate' : 'nobody');
    if (v.status && v.status !== cur.status) await note(t, id, null, v.status === 'Done' ? `Marked done by ${who}.` : `Reopened by ${who}.`);
    if (moved) { await note(t, id, null, `Assigned to ${await nameOf(v.assigned_to)} by ${who}.`); v.seen_at = v.assigned_to === user.id ? new Date() : null; }
    if (v.priority && v.priority !== cur.priority) await note(t, id, null, `Priority changed from ${cur.priority} to ${v.priority} by ${who}.`);
    if (v.due_date !== undefined && String(v.due_date ?? '') !== String(cur.due_date ? new Date(cur.due_date).toISOString().slice(0, 10) : '')) await note(t, id, null, `Due date ${v.due_date ? 'set to ' + v.due_date : 'cleared'} by ${who}.`);
    if (v.assigned_to && !(await t('SELECT 1 FROM app_users WHERE id=$1 AND active AND role = ANY($2::text[])', [v.assigned_to, STAFF])).length) throw bad('Choose someone from the team list.');
    if (keys.length) await t(`UPDATE todos SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(',')} WHERE id=$1`, [id, ...keys.map((k) => v[k])]);
    if (b.links) await saveLinks(t, 'todo', id, await resolveLinks(t, b.links));
    if (await takePhotos(t, user, photoIds, 'todo', id)) await note(t, id, null, `${photoWords(photoIds.length).replace(/^a/, 'A')} added by ${who}.`);
    // the reminders stop when the person it is assigned to changes anything on it, when anyone marks it done, and when it goes to someone else
    return { moved, end: cur.assigned_to && (moved || user.id === cur.assigned_to || (v.status === 'Done' && cur.status !== 'Done')) ? [cur.assigned_to, moved ? 'reassigned' : v.status === 'Done' && cur.status !== 'Done' ? 'done' : 'edited'] : null };
  }).catch((e) => { throw e.code === '23514' ? bad('The due date cannot be before the start date.') : e; });
  if (saved.end) await endChainSafe('todo', saved.end[0], id, saved.end[1]);   // after the save, so a fault in the reminders never undoes it
  const handed = saved.moved;
  // told only when it really changed hands (saving it again with the same person tells nobody); the round keeps a to-do handed back to someone from being swallowed as a repeat
  if (handed && v.assigned_to && v.assigned_to !== user.id) { const round = await startChain('todo', v.assigned_to, id, user.id);
    await notifyUser(v.assigned_to, { kind: 'todo', title: `To-do assigned to you by ${user.name || user.email}`, link: '#/messages/todos', dedupe: `todo:${id}:${v.assigned_to}${round > 1 ? ':r' + round : ''}` });
    const [td] = await q(`SELECT title, priority, notes, due_date::text AS due, (SELECT COUNT(*)::int FROM message_photos WHERE owner_kind='todo' AND owner_id=$1) AS photos FROM todos WHERE id=$1`, [id]); if (td) await mailTodo(v.assigned_to, user, td, id, false, round); }
}
export async function deleteTodo(user, id) {
  const [t] = await q('SELECT created_by FROM todos WHERE id=$1', [id]); if (!t) throw new HttpError(404, 'To-do not found.');
  if (t.created_by !== user.id && !['Super Admin', 'Sub Admin'].includes(user.role)) throw new HttpError(403, 'Only the person who added it, or an admin, can delete a to-do.');
  const keys = await tx(async (c) => {
    // lock the to-do first: a photo or comment being saved on it at this moment is committed before its photos are gathered
    if (!(await c('SELECT 1 FROM todos WHERE id=$1 FOR UPDATE', [id])).length) return [];
    const gone = await c(`DELETE FROM message_photos WHERE (owner_kind='todo' AND owner_id=$1) OR (owner_kind='todo_comment' AND owner_id IN (SELECT id FROM todo_comments WHERE todo_id=$1)) RETURNING storage_key`, [id]);
    await c('DELETE FROM record_links WHERE owner_kind=$1 AND owner_id=$2', ['todo', id]); await c('DELETE FROM todos WHERE id=$1', [id]);
    return gone.map((x) => x.storage_key);
  });
  await dropFiles(keys);
}
export const unlink = (ownerKind, ownerId, linkKind, recordId) => q('DELETE FROM record_links WHERE owner_kind=$1 AND owner_id=$2 AND kind=$3 AND record_id=$4', [ownerKind, ownerId, linkKind, recordId]);
// What is attached to a record: to-dos and messages that point at it (shown on the record's own page).
export async function forRecord(kind, id) {
  const todos = await listTodos({ id: null }, { linkedKind: kind, linkedId: id });
  const msgs = await q(`SELECT DISTINCT th.id, th.subject, th.updated_at FROM record_links rl JOIN messages m ON rl.owner_kind='message' AND rl.owner_id=m.id JOIN threads th ON th.id=m.thread_id WHERE rl.kind=$1 AND rl.record_id=$2 ORDER BY th.updated_at DESC LIMIT 20`, [kind, id]);
  return { todos, threads: msgs };
}

// ------------------------------------------------------------------ to-do notes log, comments, sending, and the alert bubble
// System lines (who did what) and people's comments share one log on each to-do.
const note = async (t, todoId, userId, body) => (await t(`INSERT INTO todo_comments(todo_id,user_id,kind,body) VALUES ($1,$2,$3,$4) RETURNING id`, [todoId, userId, userId ? 'Comment' : 'System', body]))[0].id;
async function canSee(user, todoId) {
  const [t] = await q(`SELECT created_by, assigned_to, thread_id FROM todos WHERE id=$1`, [todoId]); if (!t) throw new HttpError(404, 'To-do not found.');
  if (t.created_by === user.id || t.assigned_to === user.id || ['Super Admin', 'Sub Admin'].includes(user.role)) return t;
  if (t.thread_id && (await q('SELECT 1 FROM thread_members WHERE thread_id=$1 AND user_id=$2', [t.thread_id, user.id])).length) return t;
  throw new HttpError(403, 'You can only open to-dos that were assigned to you, that you added, or that came up in a conversation you are in.');
}
export async function listComments(user, todoId) {
  await canSee(user, todoId);
  const rows = await q(`SELECT c.id, c.kind, c.body, c.created_at, u.name AS who FROM todo_comments c LEFT JOIN app_users u ON u.id=c.user_id WHERE c.todo_id=$1 ORDER BY c.created_at, c.id`, [todoId]);
  const photos = await photosOf('todo_comment', rows.map((r) => r.id));
  return rows.map((r) => ({ id: r.id, kind: r.kind, body: r.body, at: r.created_at, who: r.who, photos: photos.get(r.id) || [] }));
}
export async function addComment(user, todoId, b) {
  const photoIds = photoIdsOf(b.photoIds), body = text(b.body, 'Comment', { max: 2000, required: !photoIds.length }); const t = await canSee(user, todoId);
  await tx(async (c) => { const cid = await note(c, todoId, user.id, body); await takePhotos(c, user, photoIds, 'todo_comment', cid); });
  await endChainSafe('todo', user.id, todoId, 'commented');   // a comment from the person it is assigned to is an answer
  const [row] = await q('SELECT title FROM todos WHERE id=$1', [todoId]);
  for (const uid of new Set([t.created_by, t.assigned_to].filter((x) => x && x !== user.id))) await notifyUser(uid, { kind: 'todo', title: `${user.name || user.email} commented on a to-do`, body: `${row.title}: ${body ? body.slice(0, 120) : `Sent ${photoWords(photoIds.length)}.`}`, link: '#/messages/todos', dedupe: `todocomment:${todoId}:${uid}:${Date.now()}` });
  return { ok: true };
}
// The to-do's photos go with it when it is sent as a message: each is copied, so taking one off the to-do later leaves the message as sent.
async function copyPhotos(t, from, messageId, user) {
  const rows = await t('SELECT name, mime, size, storage_key FROM message_photos WHERE owner_kind=$1 AND owner_id=$2 ORDER BY seq, created_at', [from.kind, from.id]);
  let n = 0;
  for (const p of rows) {
    const key = crypto.randomBytes(16).toString('hex') + path.extname(p.storage_key);
    try { await fs.promises.copyFile(photoPath(p.storage_key), photoPath(key)); } catch { continue; }   // a file missing from the disk is left out, not a failed send
    n += 1; await t('INSERT INTO message_photos(owner_kind,owner_id,seq,name,mime,size,storage_key,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', ['message', messageId, n, p.name, p.mime, p.size, key, user.id]);
  }
  return n;
}
// Sends a to-do to other people as a message conversation; the to-do is attached to that conversation.
export async function sendAsMessage(user, todoId, b) {
  const t = await canSee(user, todoId); const [todo] = await q('SELECT title, notes, due_date, priority FROM todos WHERE id=$1', [todoId]);
  const ids = Array.isArray(b.userIds) ? b.userIds.filter((x) => x !== user.id) : []; if (!ids.length) throw bad('Choose who to send it to.');
  const extra = text(b.body, 'Message', { max: 3000, required: false });
  const due = todo.due_date ? ` Due ${new Date(todo.due_date).toISOString().slice(0, 10)}.` : '';
  const body = `${extra ? extra + '\n\n' : ''}To-do: ${todo.title}\nPriority: ${todo.priority}.${due}${todo.notes ? '\n' + todo.notes : ''}`;
  const [{ n }] = await q(`SELECT COUNT(*)::int AS n FROM message_photos WHERE owner_kind='todo' AND owner_id=$1`, [todoId]);
  const th = await createThread(user, { subject: `To-do: ${todo.title}`.slice(0, 200), body, memberIds: ids }, { copyPhotosFrom: n ? { kind: 'todo', id: todoId } : null });
  await q('UPDATE todos SET thread_id=$2 WHERE id=$1', [todoId, th.id]);
  const names = (await q('SELECT name FROM app_users WHERE id = ANY($1::uuid[])', [ids])).map((r) => r.name).join(', ');
  await note(q, todoId, null, `Sent to ${names} as a message by ${user.name || user.email}.`); await endChainSafe('todo', user.id, todoId, 'sent on');
  return { threadId: th.id };
}
// The bubble on the Messages tab: unread messages, plus to-dos that are new to you, due today or overdue.
export async function badge(user) {
  const today = todayEastern();
  const [m] = await q(`SELECT COALESCE(SUM((SELECT COUNT(*) FROM messages x WHERE x.thread_id=tm.thread_id AND x.sender_id <> $1 AND (tm.last_read_at IS NULL OR x.created_at > tm.last_read_at))),0)::int AS n FROM thread_members tm WHERE tm.user_id=$1`, [user.id]);
  const [t] = await q(`SELECT count(*) FILTER (WHERE seen_at IS NULL AND created_by <> $1)::int AS fresh, count(*) FILTER (WHERE due_date = $2)::int AS today, count(*) FILTER (WHERE due_date < $2)::int AS overdue,
                              count(*) FILTER (WHERE (seen_at IS NULL AND created_by <> $1) OR due_date <= $2)::int AS alerts FROM todos WHERE assigned_to=$1 AND status='Open'`, [user.id, today]);
  return { unread: m.n, newTodos: t.fresh, dueToday: t.today, overdue: t.overdue, total: m.n + t.alerts };
}
export const markSeen = (user) => q('UPDATE todos SET seen_at=now() WHERE assigned_to=$1 AND seen_at IS NULL', [user.id]);

// ------------------------------------------------------------------ follow-up alert emails (the second and third alert)
// The first alert email goes out when a message or a to-do reaches a person. If they do nothing, a second ("Reminder") goes 24 hours
// later and a third and last ("Final Reminder") 3 days after the second was really sent; then nothing more.
// A chain is one row in alert_followups: one per person and conversation, or per person and to-do. It is written when the first alert
// goes out, so things sent before this was switched on have no row and get no reminders. A newer message in the same conversation, or
// the to-do being given to the person again, starts the same row over (never two chains for one conversation and person).
// What ends a chain. Message: the person opened the conversation (the only thing that marks it read; the list, the bubble and the
// dashboard card do not) or replied in it. To-do: the person it is assigned to edited it, marked it done, commented on it, took a photo
// off or sent it on as a message; or anyone marked it done, deleted it or gave it to someone else. Seeing it in the to-do list (seen_at,
// which only takes the New mark off) is not an action.
export const FOLLOW_UP_HOURS = { 1: 24, 2: 72 };   // hours after the alert of that stage before the next one
const startChain = async (kind, userId, refId, fromId) => {
  const col = kind === 'message' ? 'thread_id' : 'todo_id';
  try {
    return (await q(`INSERT INTO alert_followups(kind,user_id,${col},from_id) VALUES ($1,$2,$3,$4) ON CONFLICT (user_id, ${col}) DO UPDATE
      SET from_id=EXCLUDED.from_id, round=alert_followups.round+1, stage=1, first_sent_at=now(), last_sent_at=now(), closed_at=NULL, closed_reason=NULL RETURNING round`, [kind, userId, refId, fromId]))[0].round;
  } catch (e) { console.error('follow-up alerts', e.message); return 0; }   // the message or to-do is already saved: it only goes without reminders
};
// Always run after the message, to-do or comment is saved and never inside its transaction: a fault here is written to the log and the
// save stands. The hourly check looks again at the unread messages, the to-do's status and who it is assigned to before it sends
// anything, so a chain that was not ended here still sends no reminder for a conversation that was read or a to-do that is done or moved on.
const endChainSafe = (kind, userId, refId, reason) => q(`UPDATE alert_followups SET closed_at=now(), closed_reason=$3 WHERE user_id=$1 AND ${kind === 'message' ? 'thread_id' : 'todo_id'}=$2 AND closed_at IS NULL`, [userId, refId, reason]).catch((e) => console.error('follow-up alerts', e.message));
const easternTime = (d) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(d)) + ' Eastern';
const listNames = (a) => (a.length < 3 ? a.join(' and ') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
// Run every hour. `now` is passed in so a test does not wait for the clock.
// Once only: the row moves to the next stage and the email is put in the outbox in one transaction (both or neither), and only if the row
// is still open, in the same round and at the stage that was read. So two runs at once or a restart send a reminder once, and a stop
// between the two steps loses nothing; the email carries its own key as well.
// Never two together: nothing is claimed while mail cannot leave the platform, or while an earlier alert email to that person since
// the chain started is still waiting to go out. The 24 hours count from when the first alert really left, and the 72 hours from when
// the Reminder really left (the outbox's sent time), not from when it was put in the outbox. So after the server or the mail was off
// for days, the first alert goes, the Reminder a day after it, and the Final Reminder 3 days after that.
const FIRST_ALERT = `(SELECT max(o.sent_at) FROM email_outbox o WHERE o.kind='user_alert' AND o.related_id=f.user_id AND o.status='Sent' AND o.dedupe_key NOT LIKE 'alert:followup:%' AND o.created_at >= f.first_sent_at AND o.created_at < f.first_sent_at + interval '1 minute')`;
export async function followUpAlerts(now = new Date()) {
  if (!(await alertsCanSend())) return { sent: 0, closed: 0 };   // mail is not connected: reminders wait instead of piling up in the outbox
  const due = await q(`SELECT f.id, f.kind, f.user_id, f.thread_id, f.todo_id, f.round, f.stage, f.first_sent_at, u.active, u.email, COALESCE(w.name, w.email) AS from_name
    FROM alert_followups f JOIN app_users u ON u.id=f.user_id LEFT JOIN app_users w ON w.id=f.from_id
    LEFT JOIN email_outbox r ON f.stage = 2 AND r.dedupe_key = 'alert:followup:' || f.id || ':r' || f.round || ':2' AND r.status='Sent'
    WHERE f.closed_at IS NULL AND f.stage < 3 AND (f.stage = 1 OR r.sent_at IS NOT NULL)
      AND GREATEST(f.last_sent_at, CASE f.stage WHEN 1 THEN ${FIRST_ALERT} ELSE r.sent_at END) <= $1::timestamptz - make_interval(hours => CASE f.stage WHEN 1 THEN $2::int ELSE $3::int END)
      AND NOT EXISTS (SELECT 1 FROM email_outbox o WHERE o.kind='user_alert' AND o.related_id=f.user_id AND o.created_at >= f.first_sent_at AND (o.status='Queued' OR (o.status='Failed' AND o.created_at > now() - interval '2 days')))
    ORDER BY f.last_sent_at LIMIT 500`, [now, FOLLOW_UP_HOURS[1], FOLLOW_UP_HOURS[2]]);
  let sent = 0, closed = 0;
  for (const f of due) {
    try {
      const stop = async (reason) => { closed += (await q('UPDATE alert_followups SET closed_at=$2, closed_reason=$3 WHERE id=$1 AND closed_at IS NULL AND round=$4 RETURNING id', [f.id, now, reason, f.round])).length; };
      if (!f.active) { await stop('inactive'); continue; }
      if (!f.email) { await stop('no email'); continue; }
      const last = f.stage === 2, label = last ? 'Final Reminder' : 'Reminder', first = `The first alert about it was emailed to you on ${easternTime(f.first_sent_at)}.`;
      let subject, text;
      if (f.kind === 'message') {
        const [th] = await q('SELECT th.subject FROM threads th JOIN thread_members tm ON tm.thread_id=th.id AND tm.user_id=$2 WHERE th.id=$1', [f.thread_id, f.user_id]);
        if (!th) { await stop('removed'); continue; }   // no longer in the conversation
        const unread = await q(`SELECT COALESCE(u.name, u.email) AS who FROM messages m JOIN app_users u ON u.id=m.sender_id JOIN thread_members tm ON tm.thread_id=m.thread_id AND tm.user_id=$2
          WHERE m.thread_id=$1 AND m.sender_id <> $2 AND (tm.last_read_at IS NULL OR m.created_at > tm.last_read_at) ORDER BY m.created_at`, [f.thread_id, f.user_id]);
        if (!unread.length) { await stop('read'); continue; }
        const n = unread.length, who = listNames([...new Set(unread.map((x) => x.who))]);
        subject = `${label}: ${n === 1 ? 'New message' : `${n} unread messages`} from ${who}: ${th.subject}`;
        text = (base) => `You have ${n === 1 ? 'an unread message' : `${n} unread messages`} from ${who} that you have not opened.\n\nSubject: ${th.subject}\n${first}${last ? '\n\nThis is the final reminder. No more emails will be sent about this conversation unless a new message arrives in it.' : ''}${base ? `\n\nOpen it and reply: ${base}/#/messages/${f.thread_id}` : ''}`;
      } else {
        const [td] = await q('SELECT title, priority, due_date::text AS due, status, assigned_to FROM todos WHERE id=$1', [f.todo_id]);
        if (!td || td.status !== 'Open' || td.assigned_to !== f.user_id) { await stop(td?.status === 'Done' ? 'done' : 'reassigned'); continue; }
        const who = f.from_name || 'A teammate';
        subject = `${label}: To-do from ${who}: ${td.title}`;
        text = (base) => `${who} assigned you a to-do and nothing has been done on it yet.\n\n${td.title}\nPriority: ${td.priority}${td.due ? `\nDue: ${td.due}` : ''}\n${first}${last ? '\n\nThis is the final reminder. No more emails will be sent about this to-do.' : ''}\n\nTo stop the reminders, mark it done or add a comment on it.${base ? `\n\nOpen your to-dos: ${base}/#/messages/todos` : ''}`;
      }
      const key = `alert:followup:${f.id}:r${f.round}:${f.stage + 1}`;
      sent += await tx(async (t) => {
        if (!(await t('UPDATE alert_followups SET stage=stage+1, last_sent_at=$2 WHERE id=$1 AND closed_at IS NULL AND round=$3 AND stage=$4 RETURNING id', [f.id, now, f.round, f.stage])).length) return 0;   // another run has it, or the person just acted
        // no email in the outbox for it (the person was just made inactive, say): the claim is undone with it and the next run looks again
        if (!(await emailUser(f.user_id, { subject, text, dedupe: key }, t)) && !(await t('SELECT 1 FROM email_outbox WHERE dedupe_key=$1', [key])).length) throw new Error('a reminder email could not be put in the outbox');
        return 1;
      });
    } catch (e) { console.error('follow-up alerts', e.message); }
  }
  if (sent) sendQueued({ only: 'user_alert' }).catch((e) => console.error('alert email not sent:', e.message));
  return { sent, closed };
}
