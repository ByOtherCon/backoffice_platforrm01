import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'bo-photos-'));
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');

let base, owner, juliana, silvia, pm, ids = {};
// a real (tiny) PNG, a JPEG header, and a file that only says it is a picture
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 1)]);
before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, r] of [['owner@x.net', 'Super Admin'], ['juliana@x.net', 'Sub Admin'], ['silvia@x.net', 'Estimator'], ['pm@x.net', 'Project Manager']])
    ids[e] = (await q('INSERT INTO app_users(email,name,role,password_hash,active) VALUES ($1,$1,$2,$3,true) RETURNING id', [e, r, h]))[0].id;
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
});
after(async () => { server.close(); await pool.end(); fs.rmSync(process.env.UPLOAD_DIR, { recursive: true, force: true }); });
async function call(method, p, body, cookie) {
  const res = await fetch(base + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b };
}
const up = async (bytes, name, cookie) => { const r = await fetch(base + '/api/message-photos', { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name), cookie }, body: bytes }); return { status: r.status, body: await r.json() }; };
const see = async (id, cookie) => { const r = await fetch(base + `/api/message-photos/${id}`, { headers: { cookie } }); return { status: r.status, type: r.headers.get('content-type'), bytes: Buffer.from(await r.arrayBuffer()) }; };
const login = async (email) => { const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) }); return r.headers.get('set-cookie').split(';')[0]; };
const files = () => fs.readdirSync(process.env.UPLOAD_DIR).length;

test('a photo is uploaded first: only pictures, up to 10 MB, the type read from the file, seen only by the uploader until sent', async () => {
  owner = await login('owner@x.net'); juliana = await login('juliana@x.net'); silvia = await login('silvia@x.net'); pm = await login('pm@x.net');
  assert.equal((await up(PNG, 'image.png')).status, 401);
  assert.equal((await up(Buffer.from('%PDF-1.4 hello'), 'plans.png', owner)).status, 400);           // a PDF named .png is not a picture
  assert.equal((await up(Buffer.alloc(0), 'x.png', owner)).status, 400);
  assert.equal((await up(Buffer.concat([JPG, Buffer.alloc(10 * 1024 * 1024)]), 'big.jpg', owner)).status, 400);
  const p = await up(JPG, 'Screen Shot <1>.png', owner); assert.equal(p.status, 200, JSON.stringify(p.body));
  assert.equal(p.body.name, 'Screen Shot 1.jpg');                                                    // the type comes from the bytes, odd characters are dropped
  const mine = await see(p.body.id, owner); assert.equal(mine.status, 200); assert.equal(mine.type, 'image/jpeg'); assert.ok(mine.bytes.equals(JPG));
  assert.equal((await see(p.body.id, juliana)).status, 404);                                         // not sent yet: nobody else sees it
  // the person can take it off before sending; the file goes too
  const before = files(); assert.equal((await call('DELETE', `/api/message-photos/${p.body.id}`, null, juliana)).status, 404);
  assert.equal((await call('DELETE', `/api/message-photos/${p.body.id}`, null, owner)).status, 200); assert.equal(files(), before - 1);
  assert.equal((await see(p.body.id, owner)).status, 404);
});

test('a message can carry photos (with or without words); only people in the conversation see them; a photo is sent once', async () => {
  const a = (await up(PNG, 'image.png', owner)).body, b = (await up(JPG, 'site.jpg', owner)).body, other = (await up(PNG, 'x.png', juliana)).body;
  // someone else's photo, or a made-up id, is refused and nothing is sent
  assert.equal((await call('POST', '/api/threads', { subject: 'Look', body: '', memberIds: [ids['juliana@x.net']], photoIds: [other.id] }, owner)).status, 400);
  assert.equal((await call('POST', '/api/threads', { subject: 'Look', body: 'x', memberIds: [ids['juliana@x.net']], photoIds: ['nope'] }, owner)).status, 400);
  assert.equal((await call('POST', '/api/threads', { subject: 'Look', body: '', memberIds: [ids['juliana@x.net']] }, owner)).status, 400);   // no words and no photo
  assert.equal((await q('SELECT COUNT(*)::int AS n FROM threads'))[0].n, 0);
  const th = await call('POST', '/api/threads', { subject: 'Look at this', body: '', memberIds: [ids['juliana@x.net']], photoIds: [b.id, a.id] }, owner); assert.equal(th.status, 200, JSON.stringify(th.body));
  const t = (await call('GET', `/api/threads/${th.body.id}`, null, juliana)).body;
  assert.deepEqual(t.messages[0].photos.map((p) => p.id), [b.id, a.id]); assert.equal(t.messages[0].body, '');   // in the order attached
  assert.equal((await see(a.id, juliana)).status, 200); assert.equal((await see(a.id, silvia)).status, 404);      // not in the conversation
  assert.equal((await call('GET', '/api/threads', null, juliana)).body[0].last_body, 'Sent a photo.');
  const n = (await call('GET', '/api/notifications', null, juliana)).body.find((x) => x.kind === 'message'); assert.equal(n.body, 'Sent 2 photos.');
  assert.equal((await q(`SELECT count(*)::int AS n FROM email_outbox`))[0].n, 0);   // no email when it arrives: the bell has it, and the daily alert email lists it (below)
  // a photo already sent cannot be sent again, and cannot be taken off
  assert.equal((await call('POST', `/api/threads/${th.body.id}/messages`, { body: 'again', photoIds: [a.id] }, owner)).status, 400);
  assert.equal((await call('DELETE', `/api/message-photos/${a.id}`, null, owner)).status, 403);
  // a reply with words and a photo
  const c = (await up(PNG, 'reply.png', juliana)).body;
  assert.equal((await call('POST', `/api/threads/${th.body.id}/messages`, { body: 'Got it', photoIds: [c.id] }, juliana)).status, 200);
  const t2 = (await call('GET', `/api/threads/${th.body.id}`, null, owner)).body; assert.deepEqual(t2.messages[1].photos.map((p) => p.name), ['reply.png']);
  assert.equal((await see(c.id, owner)).status, 200);
  // at most 10 at a time
  const many = []; for (let i = 0; i < 11; i++) many.push((await up(PNG, `p${i}.png`, owner)).body.id);
  assert.equal((await call('POST', `/api/threads/${th.body.id}/messages`, { body: 'lots', photoIds: many }, owner)).status, 400);
  assert.equal((await call('POST', `/api/threads/${th.body.id}/messages`, { body: 'ten', photoIds: many.slice(0, 10) }, owner)).status, 200);
});

test('to-dos and comments carry photos; who sees them; sending a to-do as a message takes its photos; deleting a to-do removes them', async () => {
  const a = (await up(PNG, 'todo.png', owner)).body;
  const td = await call('POST', '/api/todos', { title: 'Fix the soffit', assignedToId: ids['juliana@x.net'], photoIds: [a.id] }, owner); assert.equal(td.status, 200, JSON.stringify(td.body));
  const list = (await call('GET', '/api/todos?assignedTo=me', null, juliana)).body; assert.deepEqual(list[0].photos.map((p) => p.id), [a.id]);
  assert.equal((await see(a.id, silvia)).status, 200);                                               // like the to-do's notes, any office user sees it
  assert.equal((await q(`SELECT count(*)::int AS n FROM email_outbox`))[0].n, 0);
  // more photos added on Edit, and noted in the log
  const b = (await up(JPG, 'more.jpg', juliana)).body;
  assert.equal((await call('PUT', `/api/todos/${td.body.id}`, { photoIds: [b.id] }, juliana)).status, 200);
  assert.deepEqual((await call('GET', '/api/todos?assignedTo=me', null, juliana)).body[0].photos.map((p) => p.id), [a.id, b.id]);
  // a comment can be just a photo; only people who can open the to-do see comment photos
  const c = (await up(PNG, 'comment.png', juliana)).body;
  assert.equal((await call('POST', `/api/todos/${td.body.id}/comments`, { body: '', photoIds: [c.id] }, juliana)).status, 200);
  const log = (await call('GET', `/api/todos/${td.body.id}/comments`, null, owner)).body;
  assert.ok(log.some((x) => x.kind === 'System' && /A photo added by juliana@x.net/.test(x.body)));
  assert.deepEqual(log.find((x) => x.kind === 'Comment').photos.map((p) => p.id), [c.id]);
  assert.equal((await see(c.id, owner)).status, 200); assert.equal((await see(c.id, silvia)).status, 403);
  // taking a photo off a to-do: the person who added it, the person who added the to-do, or an admin; never someone else
  assert.equal((await call('DELETE', `/api/message-photos/${b.id}`, null, silvia)).status, 403);
  assert.equal((await call('DELETE', `/api/message-photos/${b.id}`, null, owner)).status, 200);
  assert.deepEqual((await call('GET', '/api/todos?assignedTo=me', null, juliana)).body[0].photos.map((p) => p.id), [a.id]);
  // sent on as a message: the to-do's photo is copied into the message
  const s = await call('POST', `/api/todos/${td.body.id}/send`, { userIds: [ids['pm@x.net']] }, owner); assert.equal(s.status, 200, JSON.stringify(s.body));
  const msg = (await call('GET', `/api/threads/${s.body.threadId}`, null, pm)).body.messages[0]; assert.equal(msg.photos.length, 1); assert.notEqual(msg.photos[0].id, a.id);
  assert.ok((await see(msg.photos[0].id, pm)).bytes.equals(PNG));
  // deleting the to-do removes its photos and its comments' photos, files and all; the message keeps its copy
  const before = files();
  assert.equal((await call('DELETE', `/api/todos/${td.body.id}`, null, owner)).status, 200);
  assert.equal(files(), before - 2); assert.equal((await see(a.id, owner)).status, 404); assert.equal((await see(c.id, juliana)).status, 404);
  assert.equal((await see(msg.photos[0].id, pm)).status, 200);
});

test('photos never sent are cleared after two days', async () => {
  const p = (await up(PNG, 'left.png', silvia)).body;
  await q(`UPDATE message_photos SET created_at = now() - interval '3 days' WHERE id=$1`, [p.id]);
  await up(PNG, 'next.png', silvia); await new Promise((r) => setTimeout(r, 200));
  assert.equal((await q('SELECT 1 FROM message_photos WHERE id=$1', [p.id])).length, 0);
});

test('the daily alert email says how many photos a new message or to-do carries and where to see them (the photos are not in the email)', async () => {
  const { setTransport } = await import('../server/compliance.js'), { dailyAlertEmails } = await import('../server/dailyAlerts.js');
  const mail = []; setTransport({ sendMail: async (m) => { mail.push(m); } });   // a mail account stands in
  const a = (await up(PNG, 'one.png', owner)).body, b = (await up(PNG, 'two.png', owner)).body, c = (await up(PNG, 'three.png', owner)).body;
  assert.equal((await call('POST', '/api/threads', { subject: 'Sample site photos', body: '', memberIds: [ids['pm@x.net']], photoIds: [a.id, b.id] }, owner)).status, 200);
  assert.equal((await call('POST', '/api/todos', { title: 'Sample check the corner bead', assignedToId: ids['pm@x.net'], photoIds: [c.id] }, owner)).status, 200);
  try { await dailyAlertEmails(new Date('2027-01-04T08:00:00-05:00')); } finally { setTransport(null); }
  const mine = mail.find((m) => m.to === 'pm@x.net'); assert.ok(mine, 'the project manager got the daily email');
  assert.match(mine.text, /Sample site photos\nAn unread message from owner@x\.net\. \(2 photos are attached: open the conversation in the platform to see them\.\)/);
  assert.match(mine.text, /Sample check the corner bead\nAssigned to you by owner@x\.net\. Priority: Normal\. \(A photo is attached: open the to-do in the platform to see it\.\)/);
});
