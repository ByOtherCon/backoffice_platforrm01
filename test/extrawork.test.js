// Extra work tickets from the field: who may write one, what is recorded, the signature, the lock after signing, the alerts,
// the one pending change order with its PDF, the 7-day reminder, Void and Delete. Names, jobs and numbers here are made up.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'bo-ewt-'));
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const xw = await import('../server/extraWork.js');
const { todayEastern, shift } = await import('../src/lib/estimating.ts');
const today = todayEastern();

let base, owner, office, pm, pmOther, est, pid, pidOld, tDry, tPaint, ptDry, sam, sue, carl, samC, sueC, carlC;
async function call(method, p, body, cookie) {
  const res = await fetch(base + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}
const raw = async (p, bytes, name, cookie) => { const res = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name), cookie }, body: bytes }); return { status: res.status, body: await res.json().catch(() => null) }; };
const file = async (p, cookie) => { const res = await fetch(base + p, { headers: { cookie } }); return { status: res.status, type: res.headers.get('content-type'), bytes: Buffer.from(await res.arrayBuffer()) }; };
const login = async (email) => (await call('POST', '/api/login', { email, password: 'correct horse battery' })).cookie;
const give = async (e, own) => { assert.equal((await call('PUT', `/api/admin/employees/${e.id}/pin`, { pin: '9153' }, office)).status, 200); const r = await call('POST', '/api/clock/login', { employeeId: e.id, pin: '9153', newPin: own }); assert.equal(r.status, 200); return r.cookie; };
// A real PNG made here: grey picture data with a line of changing values (a drawn stroke), or nothing drawn at all.
// color: 6 = colour with see-through, 2 = colour, 0 = grey, 3 = palette. filter: the byte that starts every row (0 to 4 are real ones).
// junk: the picture data is not packed data at all. trns: a separate transparency block. bomb: unpacks to far more than the header states.
function png({ w = 120, h = 40, drawn = true, breakCrc = false, color = 6, filter = 0, junk = false, trns = false, bomb = false } = {}) {
  const ch = { 0: 1, 2: 3, 3: 1, 6: 4 }[color], stride = 1 + w * ch;
  const rows = Buffer.alloc(h * stride, 255); for (let y = 0; y < h; y++) { rows[y * stride] = filter; if (drawn && y > 10 && y < 30) for (let x = 10; x < w - 10; x++) { const i = y * stride + 1 + x * ch, v = (x * 7 + y * 13) % 200; for (let c = 0; c < Math.min(ch, 3); c++) rows[i + c] = v; } }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'latin1'), data]), crc = Buffer.alloc(4); crc.writeUInt32BE((zlib.crc32(td) + (breakCrc && type === 'IDAT' ? 1 : 0)) >>> 0); return Buffer.concat([len, td, crc]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = color;
  const idat = junk ? Buffer.from('this is not packed picture data, only words') : zlib.deflateSync(bomb ? Buffer.alloc(30 * 1024 * 1024) : rows);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), ...(trns ? [chunk('tRNS', Buffer.from([0, 0, 0, 0, 0, 0]))] : []), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}
const dataUrl = (b) => 'data:image/png;base64,' + b.toString('base64');
const SIG = dataUrl(png());
const ticket = (over = {}) => ({ projectId: pid, request: 'Frame and board a new closet at the east corridor.', askedByName: 'Pat Example', askedByCompany: 'Sample Builders', labor: [{ tradeId: tDry, people: 2, hours: 4 }, { tradeId: tPaint, people: 1, hours: 1.5 }], materials: [{ description: 'Drywall sheets', quantity: 10, unit: 'sheets' }], ...over });
const settle = async () => { for (let i = 0; i < 10; i++) { await new Promise((r) => setTimeout(r, 30)); const [{ n }] = await q(`SELECT count(*)::int AS n FROM email_outbox WHERE status='Queued'`); if (!n) return; } };   // with no mail account the emails stay queued
const alerts = (like) => q(`SELECT u.email, n.title, n.body, n.link FROM notifications n JOIN app_users u ON u.id=n.user_id WHERE n.title LIKE $1 ORDER BY u.email`, [like]);
const pdfText = (bytes) => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bo-ewt-pdf-')), 'x.pdf'); fs.writeFileSync(f, bytes); try { return execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }); } catch { return null; } };
// No answer to the crew may name money in any form.
const noPrices = (v) => { const keys = []; JSON.stringify(v, (k, x) => { keys.push(k); return x; }); assert.deepEqual(keys.filter((k) => /amount|price|rate|cost|pay|dollar|revenue/i.test(k)), []); assert.doesNotMatch(JSON.stringify(v).replace(STATEMENT_RE, ''), /\$\s?\d/); };
const STATEMENT_RE = /does not show or set a price\. The price is to follow by change order\./g;

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, r] of [['owner@x.net', 'Super Admin'], ['office@x.net', 'Exec Assistant'], ['pm@x.net', 'Project Manager'], ['pmother@x.net', 'Project Manager'], ['est@x.net', 'Estimator']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$1,$2,$3)', [e, r, h]);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
  owner = await login('owner@x.net'); office = await login('office@x.net'); pm = await login('pm@x.net'); pmOther = await login('pmother@x.net'); est = await login('est@x.net');
  tDry = (await call('POST', '/api/admin/trades', { name: 'Drywall' }, office)).body.id; tPaint = (await call('POST', '/api/admin/trades', { name: 'Painting' }, office)).body.id;
  const gc = (await call('POST', '/api/admin/gcs', { name: 'Sample Builders' }, office)).body.id;
  pid = (await call('POST', '/api/projects', { name: 'Cedar Plaza Suite 200', gcId: gc, client: 'C', address: '1 Test Way', trades: [{ tradeId: tDry, amount: 50000 }] }, office)).body.id;
  pidOld = (await call('POST', '/api/projects', { name: 'Old Mill Fit-Out', gcId: gc, client: 'C', address: '2 Test Way', trades: [{ tradeId: tDry, amount: 1000 }] }, office)).body.id;
  await q('UPDATE projects_all SET active=false WHERE id=$1', [pidOld]);
  await q(`INSERT INTO project_members(project_id,user_id) SELECT $1, id FROM app_users WHERE email='pm@x.net'`, [pid]);
  ptDry = (await call('GET', `/api/projects/${pid}`, null, office)).body.trades.find((t) => t.name === 'Drywall').id;
  sam = (await call('POST', '/api/admin/employees', { name: 'Sam Lead', position: 'Supervisor', hourly_rate: 41 }, owner)).body;
  sue = (await call('POST', '/api/admin/employees', { name: 'Sue Lead', position: 'Supervisor', hourly_rate: 43 }, owner)).body;
  carl = (await call('POST', '/api/admin/employees', { name: 'Carl Crew', position: 'Carpenter', hourly_rate: 27 }, owner)).body;
  samC = await give(sam, '4826'); sueC = await give(sue, '5937'); carlC = await give(carl, '6048');
});
after(async () => { server.close(); await pool.end(); fs.rmSync(process.env.UPLOAD_DIR, { recursive: true, force: true }); });

test('only a supervisor can write a ticket on the Time Clock: an ordinary crew member, a stranger and office logins are refused', async () => {
  for (const [m, p, b] of [['GET', '/api/clock/tickets'], ['POST', '/api/clock/tickets', ticket()]]) {
    assert.equal((await call(m, p, b, carlC)).status, 403, `${m} ${p} crew`); assert.equal((await call(m, p, b)).status, 401, `${m} ${p} stranger`); assert.equal((await call(m, p, b, office)).status, 401, `${m} ${p} office login on the clock route`);
  }
  assert.equal((await call('GET', '/api/clock/home', null, carlC)).body.employee.wholeJob, false); assert.equal((await call('GET', '/api/clock/home', null, samC)).body.employee.wholeJob, true);
  assert.equal(await q('SELECT count(*)::int AS n FROM extra_work_tickets').then((r) => r[0].n), 0);
});

test('what a ticket records, and its limits', async () => {
  const bad = async (over, re) => { const r = await call('POST', '/api/clock/tickets', ticket(over), samC); assert.equal(r.status, 400, JSON.stringify(over)); assert.match(r.body.error, re); };
  await bad({ request: ' ' }, /What the GC asked for is required/); await bad({ askedByName: '' }, /name/); await bad({ askedByCompany: '' }, /company/);
  await bad({ labor: [] }, /crew hours/); await bad({ labor: [{ tradeId: '00000000-0000-0000-0000-000000000000', people: 1, hours: 1 }] }, /trade from the list/);
  await bad({ labor: [{ tradeId: tDry, people: 0, hours: 1 }] }, /1 to 50/); await bad({ labor: [{ tradeId: tDry, people: 1.5, hours: 1 }] }, /1 to 50/); await bad({ labor: [{ tradeId: tDry, people: 1, hours: 0.3 }] }, /quarter hours/); await bad({ labor: [{ tradeId: tDry, people: 1, hours: 25 }] }, /quarter hours/);
  await bad({ labor: Array.from({ length: 13 }, () => ({ tradeId: tDry, people: 1, hours: 1 })) }, /up to 12/);
  await bad({ materials: [{ description: 'Screws', quantity: 0, unit: 'box' }] }, /quantity/); await bad({ materials: [{ description: 'Screws', quantity: 1, unit: '' }] }, /Unit/);
  await bad({ date: shift(today, 1) }, /future/); await bad({ date: shift(today, -15) }, /last 14 days/); await bad({ projectId: pidOld }, /active project/); await bad({ projectId: 'x' }, /active project/);
  const r = await call('POST', '/api/clock/tickets', ticket({ date: shift(today, -14) }), samC); assert.equal(r.status, 200);
  const k = r.body; assert.equal(k.status, 'Open'); assert.equal(k.date, shift(today, -14)); assert.equal(k.ageDays, 14); assert.equal(k.project, 'Cedar Plaza Suite 200'); assert.equal(k.madeBy, 'Sam Lead');
  assert.deepEqual(k.labor.map((l) => [l.trade, l.people, l.hours, l.totalHours]), [['Drywall', 2, 4, 8], ['Painting', 1, 1.5, 1.5]]); assert.equal(k.totalHours, 9.5);
  assert.deepEqual(k.materials, [{ description: 'Drywall sheets', quantity: 10, unit: 'sheets' }]); assert.match(k.statement, /requested and was performed/); assert.match(k.statement, /price is to follow by change order/i);
  noPrices(k);
  const d = (await call('POST', '/api/clock/tickets', ticket({ date: undefined, materials: [] }), samC)).body; assert.equal(d.date, today, 'today, Eastern, when no date is given'); assert.equal(d.ageDays, 0);
  // their own tickets only
  const mine = (await call('GET', '/api/clock/tickets', null, samC)).body; assert.deepEqual(mine.map((x) => x.id).sort(), [k.id, d.id].sort()); noPrices(mine);
  assert.deepEqual((await call('GET', '/api/clock/tickets', null, sueC)).body, []);
  for (const [m, p, b] of [['GET', `/api/clock/tickets/${k.id}`], ['PUT', `/api/clock/tickets/${k.id}`, ticket()], ['DELETE', `/api/clock/tickets/${k.id}`], ['POST', `/api/clock/tickets/${k.id}/sign`, { printedName: 'Pat Example', signature: SIG }], ['POST', `/api/clock/tickets/${k.id}/not-signed`, { reason: 'x' }]]) {
    assert.equal((await call(m, p, b, sueC)).status, 404, `another supervisor ${m} ${p}`); assert.equal((await call(m, p, b, carlC)).status, 403, `crew ${m} ${p}`); }
  // a ticket older than 30 days leaves the supervisor's list (the office still has it)
  await q(`UPDATE extra_work_tickets SET work_date=$2 WHERE id=$1`, [d.id, shift(today, -31)]);
  assert.deepEqual((await call('GET', '/api/clock/tickets', null, samC)).body.map((x) => x.id), [k.id]);
  assert.equal((await call('GET', `/api/projects/${pid}/extra-work`, null, office)).body.length, 2);
  assert.equal((await call('DELETE', `/api/clock/tickets/${d.id}`, null, samC)).status, 200);
});

test('before signing the maker and the office can change it; photos are checked by type, size and count', async () => {
  const k = (await call('GET', '/api/clock/tickets', null, samC)).body[0];
  const e = await call('PUT', `/api/clock/tickets/${k.id}`, ticket({ request: 'Frame, board and tape a new closet at the east corridor.', date: today }), samC); assert.equal(e.status, 200); assert.match(e.body.request, /tape/); assert.equal(e.body.date, today);
  assert.equal((await call('PUT', `/api/projects/${pid}/extra-work/${k.id}`, ticket({ request: e.body.request, askedByName: 'Pat Q. Example', date: today }), office)).body.askedByName, 'Pat Q. Example');
  assert.equal((await call('PUT', `/api/clock/tickets/${k.id}`, { officeNote: 'x' }, samC)).status, 400, 'the office note is not the supervisor\'s to write');
  const up = `/api/clock/tickets/${k.id}/photos`, jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
  assert.equal((await raw(up, Buffer.from('%PDF-1.4 not a picture'), 'a.jpg', samC)).status, 400); assert.equal((await raw(up, Buffer.from('GIF89a' + 'x'.repeat(50)), 'a.gif', samC)).status, 400, 'only JPG and PNG');
  assert.equal((await raw(up, Buffer.concat([jpg, Buffer.alloc(10 * 1024 * 1024)]), 'big.jpg', samC)).status, 400, 'over 10 MB');
  assert.equal((await raw(up, jpg, 'a.jpg', carlC)).status, 403); assert.equal((await raw(up, jpg, 'a.jpg', sueC)).status, 404);
  const first = await raw(up, png({ w: 60, h: 40 }), 'closet <1>.png', samC); assert.equal(first.status, 200); assert.equal(first.body.name, 'closet 1.png');
  for (let i = 2; i <= 8; i++) assert.equal((await raw(up, Buffer.concat([jpg, Buffer.from([i])]), `p${i}.jpg`, samC)).status, 200);
  const ninth = await raw(up, jpg, 'p9.jpg', samC); assert.equal(ninth.status, 400); assert.match(ninth.body.error, /up to 8 photos/);
  const got = await file(`/api/clock/tickets/${k.id}/photos/${first.body.id}`, samC); assert.equal(got.status, 200); assert.equal(got.type, 'image/png'); assert.ok(got.bytes.equals(png({ w: 60, h: 40 })));
  assert.equal((await file(`/api/clock/tickets/${k.id}/photos/${first.body.id}`, sueC)).status, 404); assert.equal((await file(`/api/clock/tickets/${k.id}/photos/${first.body.id}`, carlC)).status, 403);
  assert.equal((await file(`/api/projects/${pid}/extra-work/${k.id}/photos/${first.body.id}`, office)).status, 200); assert.equal((await file(`/api/projects/${pid}/extra-work/${k.id}/photos/${first.body.id}`, samC)).status, 403, 'a clock session never reaches the office routes');
  const last = (await call('GET', `/api/clock/tickets/${k.id}`, null, samC)).body.photos.at(-1);
  assert.equal((await call('DELETE', `/api/clock/tickets/${k.id}/photos/${last.id}`, null, samC)).status, 200); assert.equal((await call('GET', `/api/clock/tickets/${k.id}`, null, samC)).body.photos.length, 7);
  assert.equal(fs.readdirSync(process.env.UPLOAD_DIR).length, 7, 'a removed or refused photo leaves no file behind');
});

test('the signature is a real PNG with something drawn, checked on the server', () => {
  assert.ok(xw.checkSignature(SIG).equals(png()));
  for (const [v, re] of [['', /Sign in the box/], ['data:image/jpeg;base64,AAAA', /Sign in the box/], [dataUrl(Buffer.from('not a png at all, just text that is long enough to pass the first length check')), /could not be read/], [dataUrl(png({ breakCrc: true })), /could not be read/],
    [dataUrl(png().subarray(0, 60)), /could not be read/], [dataUrl(png({ drawn: false })), /empty/], [dataUrl(png({ w: 10, h: 10 })), /could not be read/], [dataUrl(Buffer.concat([png(), Buffer.from('extra')])), /could not be read/], ['data:image/png;base64,' + 'A'.repeat(600000), /too large/],
    // pictures that pass the header and the check sums but would stop the PDF library later: all refused before anything is kept
    [dataUrl(png({ w: 60, h: 30, filter: 9 })), /could not be read/], [dataUrl(png({ junk: true })), /could not be read/], [dataUrl(png({ bomb: true })), /could not be read/], [dataUrl(png({ color: 3 })), /could not be read/], [dataUrl(png({ color: 2, trns: true })), /could not be read/]])
    assert.throws(() => xw.checkSignature(v), re, v.slice(0, 40));
  assert.ok(xw.checkSignature(dataUrl(png({ color: 2 }))), 'a drawing with no see-through part is a signature too');
});

test('signing on the phone: printed name, signature and the server\'s time are kept; the office is told; what was signed is locked', async () => {
  const k = (await call('GET', '/api/clock/tickets', null, samC)).body[0], sign = `/api/clock/tickets/${k.id}/sign`;
  assert.equal((await call('POST', sign, { printedName: '', signature: SIG }, samC)).status, 400); assert.equal((await call('POST', sign, { printedName: 'Pat Example', signature: dataUrl(png({ drawn: false })) }, samC)).status, 400);
  assert.equal((await call('POST', sign, { printedName: 'Pat Example', signature: SIG, signedAt: '2001-01-01T00:00:00Z' }, carlC)).status, 403);
  const t0 = Date.now(), r = await call('POST', sign, { printedName: 'Pat Example', signature: SIG, version: k.version, signedAt: '2001-01-01T00:00:00Z' }, samC); assert.equal(r.status, 200);
  assert.equal(r.body.status, 'Signed'); assert.equal(r.body.printedName, 'Pat Example'); assert.ok(Math.abs(new Date(r.body.signedAt) - t0) < 60000, 'the time is the server\'s, not what the phone sent'); assert.equal(r.body.canEdit, false); noPrices(r.body);
  const [row] = await q('SELECT signature_png, signed_name FROM extra_work_tickets WHERE id=$1', [k.id]); assert.ok(row.signature_png.equals(png()));
  // locked for everyone: the text, hours, materials, date, project, the photos, and it cannot be deleted or signed again
  for (const [m, p, b, c] of [['PUT', `/api/clock/tickets/${k.id}`, ticket(), samC], ['PUT', `/api/projects/${pid}/extra-work/${k.id}`, ticket(), office], ['PUT', `/api/projects/${pid}/extra-work/${k.id}`, { request: 'Something else' }, owner], ['PUT', `/api/projects/${pid}/extra-work/${k.id}`, { date: today, officeNote: 'n' }, owner],
    ['DELETE', `/api/clock/tickets/${k.id}`, null, samC], ['DELETE', `/api/projects/${pid}/extra-work/${k.id}`, null, owner], ['POST', sign, { printedName: 'Someone Else', signature: SIG }, samC], ['POST', `/api/clock/tickets/${k.id}/not-signed`, { reason: 'changed my mind' }, samC],
    ['DELETE', `/api/clock/tickets/${k.id}/photos/${r.body.photos[0].id}`, null, samC], ['DELETE', `/api/projects/${pid}/extra-work/${k.id}/photos/${r.body.photos[0].id}`, null, owner]]) assert.equal((await call(m, p, b, c)).status, 409, `${m} ${p}`);
  assert.equal((await raw(`/api/clock/tickets/${k.id}/photos`, png(), 'late.png', samC)).status, 409);
  const after = (await call('GET', `/api/projects/${pid}/extra-work/${k.id}`, null, office)).body; assert.match(after.request, /tape/); assert.equal(after.askedByName, 'Pat Q. Example'); assert.equal(after.photos.length, 7); assert.equal(after.officeNote, null);
  // the office may only add its note
  const n = await call('PUT', `/api/projects/${pid}/extra-work/${k.id}`, { officeNote: 'Price with the closet door hardware.' }, office); assert.equal(n.status, 200); assert.equal(n.body.officeNote, 'Price with the closet door hardware.');
  assert.equal((await call('GET', `/api/clock/tickets/${k.id}`, null, samC)).body.officeNote, undefined);
  const sig = await file(`/api/projects/${pid}/extra-work/${k.id}/signature`, office); assert.equal(sig.status, 200); assert.equal(sig.type, 'image/png'); assert.ok(sig.bytes.equals(png()));
  for (const c of [samC, carlC, est, pmOther]) assert.ok([401, 403].includes((await file(`/api/projects/${pid}/extra-work/${k.id}/signature`, c)).status));
  // told: the owner, the office and the project manager on this project, with the project's name; in the app at once (no email of its own: it is in each person's daily alert email)
  await settle(); const told = await alerts('Extra work ticket signed:%');
  assert.deepEqual(told.map((a) => a.email), ['office@x.net', 'owner@x.net', 'pm@x.net']); assert.equal(told[0].title, 'Extra work ticket signed: Cedar Plaza Suite 200'); assert.equal(told[0].link, `#/projects/${pid}/cos`); assert.match(told[0].body, /Signed by Pat Example/);
  assert.equal((await q(`SELECT count(*)::int AS n FROM email_outbox WHERE kind='user_alert'`))[0].n, 0);
  assert.match(told[0].body, /Asked by: /); assert.match(told[0].body, /Crew hours: Drywall 2 x 4 h/); assert.doesNotMatch(told[0].body, /\$\s?\d/);   // the alert carries what the email used to, and still no price
});

test('saved as Not Signed with a reason: the office is told; it can still be signed later while it has no change order', async () => {
  const k = (await call('POST', '/api/clock/tickets', ticket({ request: 'Patch the ceiling at the server room.' }), sueC)).body;
  assert.equal((await call('POST', `/api/clock/tickets/${k.id}/not-signed`, { reason: '  ' }, sueC)).status, 400);
  const r = await call('POST', `/api/clock/tickets/${k.id}/not-signed`, { reason: 'The superintendent left the site before the work was done.', version: k.version }, sueC);
  assert.equal(r.status, 200); assert.equal(r.body.status, 'Not Signed'); assert.match(r.body.notSignedReason, /left the site/); assert.equal(r.body.canEdit, false); assert.equal(r.body.canSign, true);
  assert.equal((await call('PUT', `/api/clock/tickets/${k.id}`, ticket(), sueC)).status, 409); assert.equal((await call('DELETE', `/api/clock/tickets/${k.id}`, null, sueC)).status, 409);
  assert.equal((await call('POST', `/api/clock/tickets/${k.id}/not-signed`, { reason: 'again' }, sueC)).status, 409);
  await settle(); const told = await alerts('Extra work ticket not signed:%'); assert.deepEqual(told.map((a) => a.email), ['office@x.net', 'owner@x.net', 'pm@x.net']); assert.match(told[0].body, /Not signed: The superintendent left/);
  const s = await call('POST', `/api/clock/tickets/${k.id}/sign`, { printedName: 'Pat Example', signature: SIG, version: r.body.version }, sueC); assert.equal(s.status, 200); assert.equal(s.body.status, 'Signed'); assert.match(s.body.notSignedReason, /left the site/);
  assert.equal((await alerts('Extra work ticket signed:%')).length, 6, 'the later signature is told too, once per person');
});

test('the office starts a ticket from the project: the change-order roles and the project access rules apply', async () => {
  const u = `/api/projects/${pid}/extra-work`, body = ticket({ projectId: undefined, date: shift(today, -40), request: 'Move two outlets at the north wall.' });
  for (const [c, s] of [[null, 401], [est, 403], [pmOther, 403], [carlC, 403], [samC, 403]]) { assert.equal((await call('POST', u, body, c)).status, s); assert.equal((await call('GET', u, null, c)).status, s); }
  const r = await call('POST', u, body, pm); assert.equal(r.status, 200, 'a project manager on the project; the office is not held to 14 days'); assert.equal(r.body.madeBy, 'pm@x.net'); assert.equal(r.body.ageDays, 40); assert.equal(r.body.status, 'Open');
  assert.equal((await call('POST', u, { ...body, date: shift(today, 1) }, office)).status, 400);
  assert.equal((await call('GET', `/api/projects/${pidOld}/extra-work/${r.body.id}`, null, office)).status, 404, 'a ticket is reached only through its own project');
  assert.equal((await call('GET', `/api/clock/tickets/${r.body.id}`, null, samC)).status, 404, 'an office ticket is not a supervisor\'s');
  const list = (await call('GET', u, null, office)).body; assert.deepEqual(list.map((x) => x.status).sort(), ['Open', 'Signed', 'Signed']);
  const open = await call('POST', `${u}/${r.body.id}/change-order`, { number: 'CO-9', projectTradeId: ptDry, description: 'x', amount: 100 }, office); assert.equal(open.status, 409); assert.match(open.body.error, /signed, or save it as Not Signed/);
  assert.equal((await call('POST', `${u}/${r.body.id}/void`, { reason: 'x' }, office)).status, 409, 'an Open ticket is deleted, not voided');
  assert.equal((await call('POST', `${u}/${r.body.id}/sign`, { printedName: 'Pat Example', signature: SIG, version: r.body.version }, pm)).status, 200, 'the office can take the signature too');
});

test('Create Change Order: pre-filled with no invented price, one pending change order per ticket, the signed ticket attached as a PDF', async () => {
  const u = `/api/projects/${pid}/extra-work`, list = (await call('GET', u, null, office)).body, k = list.find((x) => /closet/.test(x.request)), k2 = list.find((x) => /ceiling/.test(x.request));
  const d = (await call('GET', `${u}/${k.id}`, null, office)).body; assert.equal(d.canMakeChangeOrder, true);
  assert.deepEqual([d.changeOrderDraft.number, d.changeOrderDraft.amount, d.changeOrderDraft.status, d.changeOrderDraft.projectTradeId], ['', null, 'Pending', ptDry], 'the sheet cannot be read here, so no price is offered; the trade with the most hours is chosen');
  assert.match(d.changeOrderDraft.description, /^Extra work ticket \d+ \(\d{4}-\d\d-\d\d\): Frame, board and tape a new closet at the east corridor\. Asked by Pat Q\. Example, Sample Builders\. Labor: Drywall 2 x 4 h = 8 h; Painting 1 x 1\.5 h = 1\.5 h\. Materials: 10 sheets Drywall sheets\. Signed by Pat Example\.$/);
  assert.equal(d.changeOrderDraft.priceNote, 'Revenue Change starts empty; the reason is in the box below. Type the price agreed with the GC.'); assert.match(d.changeOrderDraft.pricing.reasons.join(' '), /^Drywall: the Metal Framing and Drywall tab prices labor by the amount of work .*so the 8 hours are not priced\. Painting: the Paint tab prices labor by the amount of work .*so the 1\.5 hours are not priced\.$/, 'no invented price: neither trade is priced by the hour, no amount is set and no materials are typed (the suggested price is covered in test/extraworkprice.test.js)'); assert.ok(d.changeOrderDraft.description.length <= 1000);
  // the PDF of the ticket: everything that was signed, the statement, and no prices
  const pdf = await file(`${u}/${k.id}/pdf`, office); assert.equal(pdf.status, 200); assert.equal(pdf.type, 'application/pdf'); assert.equal(pdf.bytes.subarray(0, 5).toString(), '%PDF-');
  const t = pdfText(pdf.bytes); if (t !== null) { for (const w of ['Extra Work Ticket', 'Cedar Plaza Suite 200', 'Sample Builders', 'Pat Q. Example', 'tape a new closet', 'Drywall', 'Painting', '8.00', '9.50', 'Drywall sheets', 'sheets', 'requested and was performed', 'follow by change order', 'Pat Example', 'Eastern', 'Photos', 'closet 1.png']) assert.ok(t.replace(/\s+/g, ' ').includes(w), `the PDF says "${w}"`);
    assert.doesNotMatch(t, /\$/); assert.doesNotMatch(t, /\b(41|43|27)\.00\b/, 'no pay rate'); assert.doesNotMatch(t, /hardware/, 'the office note is not on the paper the GC signed'); }
  assert.equal((await file(`${u}/${k.id}/pdf`, samC)).status, 403);
  const body = { number: 'CO-7', projectTradeId: ptDry, description: d.changeOrderDraft.description, amount: 1234.5, status: 'Approved', approvedDate: today };
  assert.equal((await call('POST', `${u}/${k.id}/change-order`, { ...body, amount: '' }, office)).status, 400, 'the office types the price');
  for (const c of [est, pmOther, samC, null]) assert.ok([401, 403].includes((await call('POST', `${u}/${k.id}/change-order`, body, c)).status));
  // pressed twice at the same moment, with different numbers so only the ticket's own lock can stop the second
  const both = await Promise.all([call('POST', `${u}/${k.id}/change-order`, body, office), call('POST', `${u}/${k.id}/change-order`, { ...body, number: 'CO-8' }, owner)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]); assert.match(both.find((r) => r.status === 409).body.error, /already has a change order/);
  const made = both.find((r) => r.status === 200).body, p = (await call('GET', `/api/projects/${pid}`, null, office)).body;
  assert.equal(p.changeOrders.length, 1); const co = p.changeOrders[0]; assert.equal(co.id, made.id); assert.equal(co.status, 'Pending', 'always Pending, whatever was sent'); assert.equal(co.approvedDate, null); assert.equal(co.amount, 1234.5); assert.equal(co.trade, 'Drywall');
  assert.match(co.documentName, /^Extra Work Ticket \d+\.pdf$/); assert.equal(p.coTotals.pending, 1234.5); assert.equal(p.coTotals.approved, 0);
  const doc = await file(`/api/documents/${co.documentId}/file`, office); assert.equal(doc.status, 200); assert.equal(doc.bytes.subarray(0, 5).toString(), '%PDF-');
  assert.equal((await q('SELECT count(*)::int AS n FROM documents WHERE project_id=$1', [pid]))[0].n, 1, 'the refused second press left no file behind');
  const after = (await call('GET', `${u}/${k.id}`, null, office)).body; assert.equal(after.status, 'Change Order Created'); assert.deepEqual(after.changeOrder, { id: co.id, number: co.number }); assert.equal(after.canMakeChangeOrder, false); assert.equal(after.changeOrderDraft, undefined);
  assert.equal((await call('POST', `${u}/${k.id}/change-order`, { ...body, number: 'CO-10' }, office)).status, 409); assert.equal((await call('POST', `${u}/${k.id}/void`, { reason: 'x' }, office)).status, 409);
  const crew = (await call('GET', `/api/clock/tickets/${k.id}`, null, samC)).body; assert.equal(crew.status, 'Change Order Created'); assert.equal(crew.changeOrder, undefined); noPrices(crew);
  // a CO number already used is refused and the ticket stays free
  const dup = await call('POST', `${u}/${k2.id}/change-order`, { ...body, number: co.number }, office); assert.equal(dup.status, 409); assert.match(dup.body.error, /CO # is already used/);
  assert.equal((await call('GET', `${u}/${k2.id}`, null, office)).body.status, 'Signed'); assert.equal((await q('SELECT count(*)::int AS n FROM documents WHERE project_id=$1', [pid]))[0].n, 1);
  // deleting the change order frees the ticket again
  assert.equal((await call('DELETE', `/api/projects/${pid}/change-orders/${co.id}`, null, office)).status, 200);
  const freed = (await call('GET', `${u}/${k.id}`, null, office)).body; assert.equal(freed.status, 'Signed'); assert.equal(freed.canMakeChangeOrder, true);
});

test('Void: a signed ticket is never deleted; a voided one cannot become a change order', async () => {
  const u = `/api/projects/${pid}/extra-work`, k = (await call('GET', u, null, office)).body.find((x) => /outlets/.test(x.request));
  assert.equal((await call('POST', `${u}/${k.id}/void`, { reason: '' }, office)).status, 400); for (const c of [est, pmOther, samC]) assert.equal((await call('POST', `${u}/${k.id}/void`, { reason: 'x' }, c)).status, 403);
  const v = await call('POST', `${u}/${k.id}/void`, { reason: 'Written twice: the same work is on another ticket.' }, office); assert.equal(v.status, 200); assert.equal(v.body.status, 'Void'); assert.match(v.body.voidReason, /Written twice/); assert.equal(v.body.canMakeChangeOrder, false);
  assert.equal((await call('POST', `${u}/${k.id}/void`, { reason: 'again' }, office)).status, 409); assert.equal((await call('DELETE', `${u}/${k.id}`, null, owner)).status, 409);
  const co = await call('POST', `${u}/${k.id}/change-order`, { number: 'CO-20', projectTradeId: ptDry, description: 'x', amount: 5 }, office); assert.equal(co.status, 409); assert.match(co.body.error, /voided/);
  assert.equal((await call('POST', `${u}/${k.id}/sign`, { printedName: 'Pat Example', signature: SIG }, office)).status, 409);
  assert.equal((await q('SELECT count(*)::int AS n FROM extra_work_tickets WHERE id=$1', [k.id]))[0].n, 1);
});

test('signed or Not Signed for more than 7 days with no change order: one alert to the owner, once per ticket', async () => {
  const u = `/api/projects/${pid}/extra-work`, list = (await call('GET', u, null, office)).body, closet = list.find((x) => /closet/.test(x.request)), ceiling = list.find((x) => /ceiling/.test(x.request)), outlets = list.find((x) => /outlets/.test(x.request));
  assert.deepEqual(await xw.staleAlerts(), { raised: 0 }, 'nothing is 7 days old yet');
  await q(`UPDATE extra_work_tickets SET closed_at = now() - interval '7 days 1 hour'`);
  const made = (await call('POST', `${u}/${ceiling.id}/change-order`, { number: 'CO-30', projectTradeId: ptDry, description: 'Ceiling patch', amount: 300 }, office)).body; assert.ok(made.id);
  assert.deepEqual(await xw.staleAlerts(), { raised: 1 }, 'not the voided one, not the one with a change order'); assert.deepEqual(await xw.staleAlerts(), { raised: 0 });
  await settle(); const told = await alerts('Extra work ticket waiting over 7 days:%'); assert.deepEqual(told.map((a) => a.email), ['owner@x.net']); assert.equal(told[0].title, 'Extra work ticket waiting over 7 days: Cedar Plaza Suite 200'); assert.match(told[0].body, new RegExp(`Ticket ${closet.number} `));
  assert.equal((await q(`SELECT count(*)::int AS n FROM email_outbox WHERE kind='user_alert'`))[0].n, 0);   // no email of its own
  assert.equal((await q('SELECT stale_alert_at FROM extra_work_tickets WHERE id=$1', [outlets.id]))[0].stale_alert_at, null);
  // the change order is deleted later: the ticket waits again, and is announced once
  assert.equal((await call('DELETE', `/api/projects/${pid}/change-orders/${made.id}`, null, office)).status, 200);
  assert.deepEqual(await xw.staleAlerts(), { raised: 1 }); assert.deepEqual(await xw.staleAlerts(), { raised: 0 });
});

test('Delete: only a ticket still being written, by the supervisor who wrote it or the office; its photos go with it', async () => {
  const before = fs.readdirSync(process.env.UPLOAD_DIR).length;
  const a = (await call('POST', '/api/clock/tickets', ticket({ request: 'Started by mistake.' }), samC)).body; assert.equal((await raw(`/api/clock/tickets/${a.id}/photos`, png({ w: 50, h: 30 }), 'x.png', samC)).status, 200);
  assert.equal((await call('DELETE', `/api/clock/tickets/${a.id}`, null, sueC)).status, 404); assert.equal((await call('DELETE', `/api/clock/tickets/${a.id}`, null, carlC)).status, 403); assert.equal((await call('DELETE', `/api/projects/${pid}/extra-work/${a.id}`, null, pmOther)).status, 403);
  assert.equal((await call('DELETE', `/api/clock/tickets/${a.id}`, null, samC)).status, 200); assert.equal((await call('GET', `/api/clock/tickets/${a.id}`, null, samC)).status, 404); assert.equal(fs.readdirSync(process.env.UPLOAD_DIR).length, before);
  const b = (await call('POST', '/api/clock/tickets', ticket({ request: 'Also by mistake.' }), samC)).body; assert.equal((await call('DELETE', `/api/projects/${pid}/extra-work/${b.id}`, null, office)).status, 200);
  // someone who is no longer a supervisor loses the tickets screen
  await q(`UPDATE employees SET position='Carpenter' WHERE id=$1`, [sue.id]); assert.equal((await call('GET', '/api/clock/tickets', null, sueC)).status, 403);
});

test('a damaged PNG never reaches the PDF: refused when sent, and one already stored is named instead of printed', async () => {
  const k = (await call('POST', '/api/clock/tickets', ticket({ request: 'Box in the pipe at the lobby.' }), samC)).body, up = `/api/clock/tickets/${k.id}/photos`, files = fs.readdirSync(process.env.UPLOAD_DIR).length;
  for (const [bytes, why] of [[png({ w: 4, h: 4, drawn: false, junk: true }), 'picture data that is not packed data'], [png({ w: 60, h: 30, filter: 9 }), 'a row filter that does not exist'], [png({ w: 4, h: 4, drawn: false, bomb: true }), 'unpacks to far more than it states'], [png({ breakCrc: true }), 'a wrong check sum'], [png().subarray(0, 90), 'cut short']]) {
    const r = await raw(up, bytes, 'bad.png', samC); assert.equal(r.status, 400, why); assert.match(r.body.error, /damaged/); }
  assert.equal(fs.readdirSync(process.env.UPLOAD_DIR).length, files, 'nothing refused was written to disk');
  for (const [bytes, name] of [[png({ color: 2 }), 'colour.png'], [png({ color: 0 }), 'grey.png'], [png({ color: 3 }), 'palette.png']]) assert.equal((await raw(up, bytes, name, samC)).status, 200, name);
  // a damaged picture that is already stored (saved before this check existed): the PDF is still made and the server keeps running
  for (const [name, bytes] of [['old junk.png', png({ w: 4, h: 4, drawn: false, junk: true })], ['old filter.png', png({ w: 60, h: 30, filter: 9 })]]) { const key = `${name.replace(/\W/g, '')}.png`; fs.writeFileSync(path.join(process.env.UPLOAD_DIR, key), bytes); await q(`INSERT INTO extra_work_photos(ticket_id,seq,name,mime,size,storage_key) VALUES ($1,90,$2,'image/png',$3,$4)`, [k.id, name, bytes.length, key]); }
  const pdf = await file(`/api/projects/${pid}/extra-work/${k.id}/pdf`, office); assert.equal(pdf.status, 200); assert.equal(pdf.bytes.subarray(0, 5).toString(), '%PDF-');
  await new Promise((r) => setTimeout(r, 300));   // the old failure came a moment after the PDF call returned
  assert.equal((await call('GET', `/api/clock/tickets/${k.id}`, null, samC)).status, 200, 'the server is still running');
  const t = pdfText(pdf.bytes); if (t !== null) { const flat = t.replace(/\s+/g, ' '); for (const n of ['old junk.png (kept on the platform, not printed', 'old filter.png (kept on the platform, not printed', 'palette.png (kept on the platform, not printed']) assert.ok(flat.includes(n.slice(0, 34)), n); assert.ok(flat.includes('colour.png') && !flat.includes('colour.png (kept'), 'a sound picture is printed'); }
  assert.equal((await call('DELETE', `/api/clock/tickets/${k.id}`, null, samC)).status, 200);
});

test('the signature goes only on the ticket as it was read: a change after the signing screen was opened is refused', async () => {
  const k = (await call('POST', '/api/clock/tickets', ticket({ request: 'Add blocking for a wall cabinet.' }), samC)).body, u = `/api/clock/tickets/${k.id}`, o = `/api/projects/${pid}/extra-work/${k.id}`;
  assert.match(k.version, /^\d+$/);
  // the office note is not part of what is signed
  assert.equal((await call('PUT', o, { officeNote: 'Check the cabinet size.' }, office)).body.version, k.version);
  // the office changes the hours while the superintendent is reading the phone
  const e = await call('PUT', o, ticket({ projectId: undefined, request: k.request, labor: [{ tradeId: tDry, people: 6, hours: 10 }] }), office); assert.equal(e.status, 200); assert.notEqual(e.body.version, k.version);
  const old = await call('POST', `${u}/sign`, { printedName: 'Pat Example', signature: SIG, version: k.version }, samC); assert.equal(old.status, 409); assert.match(old.body.error, /was changed after it was opened\. Read it again, then sign\./);
  assert.equal((await call('POST', `${u}/sign`, { printedName: 'Pat Example', signature: SIG }, samC)).status, 409, 'no version sent: nothing is signed');
  assert.equal((await call('POST', `${u}/not-signed`, { reason: 'Left the site.', version: k.version }, samC)).status, 409);
  assert.equal((await call('GET', u, null, samC)).body.status, 'Open', 'nothing was signed or locked');
  // a photo added or removed counts as a change too
  const v1 = (await call('GET', u, null, samC)).body.version, ph = await raw(`${u}/photos`, png({ w: 50, h: 30 }), 'cabinet.png', samC); assert.equal(ph.status, 200);
  assert.equal((await call('POST', `${u}/sign`, { printedName: 'Pat Example', signature: SIG, version: v1 }, samC)).status, 409);
  const v2 = (await call('GET', u, null, samC)).body.version; assert.equal((await call('DELETE', `${u}/photos/${ph.body.id}`, null, samC)).status, 200);
  assert.equal((await call('POST', `${u}/not-signed`, { reason: 'Left the site.', version: v2 }, samC)).status, 409);
  // read again, then sign: accepted, with the hours the office entered
  const now = (await call('GET', u, null, samC)).body, ok = await call('POST', `${u}/sign`, { printedName: 'Pat Example', signature: SIG, version: now.version }, samC); assert.equal(ok.status, 200); assert.equal(ok.body.status, 'Signed'); assert.equal(ok.body.totalHours, 60);
});

test('a long request is shortened so the hours, materials and who signed stay in the change order description; a trade the project lacks is left for the office to choose', async () => {
  const u = `/api/projects/${pid}/extra-work`, long = Array.from({ length: 150 }, (_, i) => `detail${i}`).join(' ').padEnd(1990, 'x');
  const k = (await call('POST', u, ticket({ projectId: undefined, request: long, labor: [{ tradeId: tPaint, people: 3, hours: 2 }] }), office)).body; assert.equal(k.request.length, 1990);
  assert.equal((await call('POST', `${u}/${k.id}/sign`, { printedName: 'Pat Example', signature: SIG, version: k.version }, office)).status, 200);
  const d = (await call('GET', `${u}/${k.id}`, null, office)).body.changeOrderDraft, text = d.description;
  assert.ok(text.length <= 1000); assert.match(text, /^Extra work ticket \d+ \(\d{4}-\d\d-\d\d\): detail0 detail1 /); assert.match(text, /\.\.\. Asked by Pat Example, Sample Builders\. Labor: Painting 3 x 2 h = 6 h\. Materials: 10 sheets Drywall sheets\. Signed by Pat Example\.$/);
  assert.equal(d.projectTradeId, null, 'Painting is not a trade on this project, so no trade is chosen for the office');
  const none = await call('POST', `${u}/${k.id}/change-order`, { number: 'CO-40', projectTradeId: '', description: text, amount: 10 }, office); assert.equal(none.status, 400, 'no trade sent: no change order');
  assert.equal((await call('GET', `${u}/${k.id}`, null, office)).body.canMakeChangeOrder, true);
  assert.equal((await call('POST', `${u}/${k.id}/void`, { reason: 'Only written to check the description.' }, office)).status, 200);
});

test('one supervisor cannot pile up tickets: at most 20 still being written and 40 written in a day; the office is not held to this', async () => {
  const fill = (n, status, when) => q(`INSERT INTO extra_work_tickets(project_id,work_date,request,asked_by_name,asked_by_company,labor,status,not_signed_reason,employee_id,created_at)
    SELECT $1,$2,'Filler ticket','Pat Example','Sample Builders','[]'::jsonb,$3,'filler',$4,$5::timestamptz FROM generate_series(1,$6::int)`, [pid, today, status, sam.id, when, n]);
  const mineOpen = (await q(`SELECT count(*)::int AS n FROM extra_work_tickets WHERE employee_id=$1 AND status='Open'`, [sam.id]))[0].n;
  await fill(20 - mineOpen, 'Open', new Date(Date.now() - 3 * 86400000).toISOString());
  const full = await call('POST', '/api/clock/tickets', ticket(), samC); assert.equal(full.status, 400); assert.match(full.body.error, /20 tickets still being written\. Finish or delete one first\./);
  await q(`DELETE FROM extra_work_tickets WHERE request='Filler ticket'`);
  const one = await call('POST', '/api/clock/tickets', ticket({ request: 'Room for one more.' }), samC); assert.equal(one.status, 200, 'with one deleted there is room again');
  const day = (await q(`SELECT count(*)::int AS n FROM extra_work_tickets WHERE employee_id=$1 AND created_at > now() - interval '1 day'`, [sam.id]))[0].n;
  await fill(40 - day, 'Not Signed', new Date().toISOString());
  const many = await call('POST', '/api/clock/tickets', ticket(), samC); assert.equal(many.status, 400); assert.match(many.body.error, /40 tickets in the last day/);
  // sent at the same moment, they are still counted one by one
  await q(`DELETE FROM extra_work_tickets WHERE id IN (SELECT id FROM extra_work_tickets WHERE request='Filler ticket' LIMIT 2)`);
  const burst = await Promise.all(Array.from({ length: 6 }, () => call('POST', '/api/clock/tickets', ticket({ request: 'Sent in a burst.' }), samC)));
  assert.deepEqual(burst.map((r) => r.status).sort(), [200, 200, 400, 400, 400, 400]);
  assert.equal((await call('POST', `/api/projects/${pid}/extra-work`, ticket({ projectId: undefined, request: 'Written by the office.' }), office)).status, 200);
  await q(`DELETE FROM extra_work_tickets WHERE request IN ('Filler ticket','Sent in a burst.','Room for one more.','Written by the office.')`);
  // a photo for a ticket that is locked or not theirs is refused before it is written to disk
  const files = fs.readdirSync(process.env.UPLOAD_DIR).length, signed = (await call('GET', '/api/clock/tickets', null, samC)).body.find((x) => x.status !== 'Open');
  assert.equal((await raw(`/api/clock/tickets/${signed.id}/photos`, png(), 'late.png', samC)).status, 409); assert.equal(fs.readdirSync(process.env.UPLOAD_DIR).length, files);
});
