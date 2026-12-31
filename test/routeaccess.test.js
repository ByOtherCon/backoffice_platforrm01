// Every API route, tried without signing in and with a time-clock-only (employee) session. A new route that forgets its guard fails here.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
const { pool, q } = await import('../server/db.js');
const { server, _routes } = await import('../server/index.js');
const { hashPassword, COOKIE } = await import('../server/auth.js');

// Routes that are public on purpose: signing in, the Google sign-in steps, password reset, the field clock's name list and PIN sign-in, the health check.
const PUBLIC = new Set(['POST /api/login', 'GET /api/auth/options', 'GET /api/auth/google/start', 'GET /api/auth/google/callback', 'POST /api/logout', 'POST /api/password/forgot', 'GET /api/password/reset/:token', 'POST /api/password/reset', 'GET /api/clock/roster', 'POST /api/clock/login', 'GET /api/health',
  'GET /api/calendar/bids.ics']);   // a calendar app cannot sign in: the long private key in the link is the pass (a wrong or missing key gets 404)
// What a time-clock-only session may use.
const FIELD = /^(GET \/api\/me|GET \/api\/clock\/home|POST \/api\/clock\/(in|out|manual)|PUT \/api\/clock\/entries\/:id|POST \/api\/clock\/entries\/:id\/request)$/;
const ID = '00000000-0000-0000-0000-000000000000';
let base, empCookie, estCookie, pmCookie;
const label = (r) => `${r.method} ${r.pattern}`;
const fill = (r) => r.pattern.replace(/:[a-z]+/gi, ID);
const hit = async (r, cookie) => { const init = { method: r.method, headers: { ...(cookie ? { cookie } : {}) } }; if (r.method !== 'GET' && r.method !== 'DELETE') { init.headers['content-type'] = r.raw ? 'application/octet-stream' : 'application/json'; init.headers['x-file-name'] = 'a.pdf'; init.body = r.raw ? Buffer.from('x') : '{}'; } return (await fetch(base + fill(r), init)).status; };

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  await q(`INSERT INTO app_users(email,name,role,password_hash) VALUES ('est@x.net','E','Estimator',$1), ('pm@x.net','P','Project Manager',$1)`, [h]);
  const [emp] = await q(`INSERT INTO employees(name,phone) VALUES ('Field Guy','4075550100') RETURNING id`);
  const tok = crypto.randomBytes(24).toString('hex'); await q(`INSERT INTO sessions(token_hash, employee_id, expires_at) VALUES ($1,$2, now() + interval '1 day')`, [crypto.createHash('sha256').update(tok).digest('hex'), emp.id]); empCookie = `${COOKIE}=${tok}`;
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
  const login = async (email) => (await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) })).headers.get('set-cookie').split(';')[0];
  estCookie = await login('est@x.net'); pmCookie = await login('pm@x.net');
});
after(async () => { server.close(); await pool.end(); });

test('every API route refuses someone who is not signed in, except the public ones', async () => {
  assert.ok(_routes.length > 200);
  const open = [];
  for (const r of _routes) { if (PUBLIC.has(label(r))) continue; const s = await hit(r); if (s !== 401) open.push(`${s} ${label(r)}`); }
  assert.deepEqual(open, [], 'These routes answered a stranger. Add a sign-in or role check, or list them as public on purpose:\n' + open.join('\n'));
});

test('a time-clock session can use only the clock routes', async () => {
  const reach = [];
  for (const r of _routes) { if (PUBLIC.has(label(r)) || FIELD.test(label(r)) || /logout/.test(r.pattern)) continue; const s = await hit(r, empCookie); if (![401, 403].includes(s)) reach.push(`${s} ${label(r)}`); }
  assert.deepEqual(reach, [], 'A field session reached office routes:\n' + reach.join('\n'));
});

test('office-only areas stay closed to an estimator and a project manager who is on no project', async () => {
  const mustBlock = /^(GET|POST|PUT|DELETE) \/api\/(admin\/(users|access|password-resets)|quickbooks|access|ai|google|microsoft|sharepoint\/test|compliance\/receivables)/;   // receivables: money owed by GCs and the reminders sent to them
  const leaks = [];
  for (const r of _routes) { if (!mustBlock.test(label(r)) || PUBLIC.has(label(r))) continue; for (const [who, c] of [['estimator', estCookie], ['project manager', pmCookie]]) { const s = await hit(r, c); if (![401, 403].includes(s)) leaks.push(`${who} ${s} ${label(r)}`); } }
  assert.deepEqual(leaks, [], leaks.join('\n'));
  assert.equal(_routes.filter((r) => /^\/api\/compliance\/receivables/.test(r.pattern)).length, 5);   // the list, the draft, send, log a chase, remove a chase
  // a project manager not on the project cannot read it, whichever tab
  for (const r of _routes.filter((x) => x.method === 'GET' && /^\/api\/projects\/:id/.test(x.pattern))) { const s = await hit(r, pmCookie); assert.ok([403, 404].includes(s), `${s} ${label(r)}`); }
});

test('a project manager sees only names in the Admin lists, not addresses, phones or tax status', async () => {
  const pm = (k) => fetch(`${base}/api/admin/${k}`, { headers: { cookie: pmCookie } }).then((r) => r.json());
  await q(`INSERT INTO employees(name,phone,email,address,city,state,zip) VALUES ('Crew','4075550111','crew@x.net','1 Home St','Orlando','FL','32801')`);
  await q(`INSERT INTO subcontractors(name,email,phone,address) VALUES ('Sub Co','s@x.net','4075550122','2 Shop Rd')`);
  for (const k of ['employees', 'subcontractors']) { const rows = await pm(k); assert.ok(rows.length); for (const row of rows) assert.deepEqual(Object.keys(row).filter((x) => !['id', 'name', 'archived', 'active', 'position'].includes(x)), [], k); }
});

// Extra work tickets. The Time Clock routes are for supervisors only: the field session above is an ordinary crew member and is refused
// on every one of them (the test before this one), a supervisor gets past the check, and an office login cannot use them at all.
// The project routes follow the change order rules: the office, or a project manager who is on the project.
test('extra work tickets: every route is listed here, and each side is closed to the other', async () => {
  const crew = _routes.filter((r) => /^\/api\/clock\/tickets/.test(r.pattern)).map(label), proj = _routes.filter((r) => /^\/api\/projects\/:id\/extra-work/.test(r.pattern)).map(label);
  assert.deepEqual(crew.sort(), ['DELETE /api/clock/tickets/:id', 'DELETE /api/clock/tickets/:id/photos/:pid', 'GET /api/clock/tickets', 'GET /api/clock/tickets/:id', 'GET /api/clock/tickets/:id/photos/:pid', 'POST /api/clock/tickets', 'POST /api/clock/tickets/:id/not-signed',
    'POST /api/clock/tickets/:id/photos', 'POST /api/clock/tickets/:id/sign', 'PUT /api/clock/tickets/:id']);
  assert.deepEqual(proj.sort(), ['DELETE /api/projects/:id/extra-work/:tid', 'DELETE /api/projects/:id/extra-work/:tid/photos/:pid', 'GET /api/projects/:id/extra-work', 'GET /api/projects/:id/extra-work/:tid', 'GET /api/projects/:id/extra-work/:tid/pdf', 'GET /api/projects/:id/extra-work/:tid/photos/:pid',
    'GET /api/projects/:id/extra-work/:tid/signature', 'POST /api/projects/:id/extra-work', 'POST /api/projects/:id/extra-work/:tid/change-order', 'POST /api/projects/:id/extra-work/:tid/not-signed', 'POST /api/projects/:id/extra-work/:tid/photos', 'POST /api/projects/:id/extra-work/:tid/sign',
    'POST /api/projects/:id/extra-work/:tid/void', 'PUT /api/projects/:id/extra-work/:tid']);
  const [boss] = await q(`INSERT INTO employees(name,phone,position) VALUES ('Field Lead','4075550133','Supervisor') RETURNING id`);
  const tok = crypto.randomBytes(24).toString('hex'); await q(`INSERT INTO sessions(token_hash, employee_id, expires_at) VALUES ($1,$2, now() + interval '1 day')`, [crypto.createHash('sha256').update(tok).digest('hex'), boss.id]); const supCookie = `${COOKIE}=${tok}`;
  const [gc] = await q(`INSERT INTO gcs(name) VALUES ('Access GC') RETURNING id`), [p] = await q(`INSERT INTO projects_all(name,gc_id,client,address) VALUES ('Access Job',$1,'C','1 Test Way') RETURNING id`, [gc.id]);
  const at = (r) => ({ ...r, pattern: r.pattern.replace(':id/extra-work', `${p.id}/extra-work`) });   // a real project, so the answer is about the person and not a missing project
  for (const r of _routes.filter((x) => crew.includes(label(x)))) {
    assert.equal(await hit(r, empCookie), 403, `ordinary crew ${label(r)}`); assert.equal(await hit(r), 401, `stranger ${label(r)}`);
    for (const [who, c] of [['estimator', estCookie], ['project manager', pmCookie]]) assert.equal(await hit(r, c), 401, `${who} ${label(r)}`);   // an office login is not a PIN sign-in
    assert.ok(![401, 403, 500].includes(await hit(r, supCookie)), `supervisor ${label(r)}`);
  }
  for (const r of _routes.filter((x) => proj.includes(label(x)))) {
    assert.equal(await hit(at(r)), 401, `stranger ${label(r)}`);
    for (const [who, c] of [['ordinary crew', empCookie], ['supervisor', supCookie], ['estimator', estCookie], ['project manager not on the project', pmCookie]]) assert.equal(await hit(at(r), c), 403, `${who} ${label(r)}`);
  }
});

// Pay applications follow Progress Billing: read by whoever reads the project's billing, written by the office only, reopened by the owner only.
test('pay applications: every route is listed here; a stranger, the crew, an estimator and a project manager off the project are refused', async () => {
  const mine = _routes.filter((r) => /^\/api\/projects\/:id\/pay-apps/.test(r.pattern));
  assert.deepEqual(mine.map(label).sort(), ['DELETE /api/projects/:id/pay-apps/:aid', 'GET /api/projects/:id/pay-apps', 'GET /api/projects/:id/pay-apps/:aid', 'GET /api/projects/:id/pay-apps/:aid/pdf', 'POST /api/projects/:id/pay-apps', 'POST /api/projects/:id/pay-apps/:aid/reopen',
    'POST /api/projects/:id/pay-apps/:aid/submit', 'PUT /api/projects/:id/pay-apps/:aid', 'PUT /api/projects/:id/pay-apps/schedule']);
  const [gc] = await q(`INSERT INTO gcs(name) VALUES ('Pay App Access GC') RETURNING id`), [p] = await q(`INSERT INTO projects_all(name,gc_id,client,address) VALUES ('Pay App Access Job',$1,'C','1 Test Way') RETURNING id`, [gc.id]);
  const at = (r) => ({ ...r, pattern: r.pattern.replace(':id/pay-apps', `${p.id}/pay-apps`) });   // a real project, so the answer is about the person
  const settings = _routes.filter((r) => r.pattern === '/api/settings/company'); assert.equal(settings.length, 2);
  for (const r of [...mine.map(at), ...settings]) {
    assert.equal(await hit(r), 401, `stranger ${label(r)}`);
    for (const [who, c] of [['crew', empCookie], ['estimator', estCookie], ['project manager not on the project', pmCookie]]) assert.equal(await hit(r, c), 403, `${who} ${label(r)}`);
  }
  // on the project, a project manager reads and nothing more
  const [pm] = await q(`SELECT id FROM app_users WHERE email='pm@x.net'`); await q('INSERT INTO project_members(project_id,user_id) VALUES ($1,$2)', [p.id, pm.id]);
  for (const r of mine.map(at)) { const s = await hit(r, pmCookie); if (r.method === 'GET') assert.ok([200, 404].includes(s), `${s} ${label(r)}`); else assert.equal(s, 403, `project manager ${label(r)}`); }
  await q('DELETE FROM project_members WHERE project_id=$1', [p.id]);
});

// Lien waivers. Ours to the GC follow Progress Billing (read by whoever reads the project's billing, produced by the office). The
// subcontractors' follow Costs & Payables: only the office files one against a payment, marks it Not Required, removes it, or prints the form.
test('lien waivers: every route is listed here; only the office writes, and a project manager on the project reads the list', async () => {
  const mine = _routes.filter((r) => /\/lien-waivers$|\/waiver(-form)?$/.test(r.pattern));
  assert.deepEqual(mine.map(label).sort(), ['DELETE /api/projects/:id/sub-payments/:pid/waiver', 'GET /api/projects/:id/commitments/:cid/waiver-form', 'GET /api/projects/:id/lien-waivers', 'POST /api/projects/:id/lien-waivers',
    'POST /api/projects/:id/sub-payments/:pid/waiver', 'PUT /api/projects/:id/sub-payments/:pid/waiver']);
  const [gc] = await q(`INSERT INTO gcs(name) VALUES ('Waiver Access GC') RETURNING id`), [p] = await q(`INSERT INTO projects_all(name,gc_id,client,address) VALUES ('Waiver Access Job',$1,'C','1 Test Way') RETURNING id`, [gc.id]);
  const at = (r) => ({ ...r, pattern: r.pattern.replace('/projects/:id/', `/projects/${p.id}/`) });   // a real project, so the answer is about the person
  for (const r of mine.map(at)) {
    assert.equal(await hit(r), 401, `stranger ${label(r)}`);
    for (const [who, c] of [['crew', empCookie], ['estimator', estCookie], ['project manager not on the project', pmCookie]]) assert.equal(await hit(r, c), 403, `${who} ${label(r)}`);
  }
  // on the project, a project manager reads our waivers and nothing more
  const [pm] = await q(`SELECT id FROM app_users WHERE email='pm@x.net'`); await q('INSERT INTO project_members(project_id,user_id) VALUES ($1,$2)', [p.id, pm.id]);
  for (const r of mine.map(at)) { const s = await hit(r, pmCookie); if (r.method === 'GET' && r.pattern.endsWith('/lien-waivers')) assert.equal(s, 200); else assert.equal(s, 403, `project manager ${label(r)}`); }
  await q('DELETE FROM project_members WHERE project_id=$1', [p.id]);
});

// The labor budget reads like the Labor tab (whoever can open the project) and is written like a project's trades (the office only).
test('labor budget: both routes are listed here; a stranger, the crew, an estimator and a project manager off the project are refused', async () => {
  const mine = _routes.filter((r) => /^\/api\/projects\/:id\/labor-budget/.test(r.pattern));
  assert.deepEqual(mine.map(label).sort(), ['GET /api/projects/:id/labor-budget', 'PUT /api/projects/:id/labor-budget/:tid']);
  const [gc] = await q(`INSERT INTO gcs(name) VALUES ('Labor Budget Access GC') RETURNING id`), [p] = await q(`INSERT INTO projects_all(name,gc_id,client,address) VALUES ('Labor Budget Access Job',$1,'C','1 Test Way') RETURNING id`, [gc.id]);
  const at = (r) => ({ ...r, pattern: r.pattern.replace(':id/labor-budget', `${p.id}/labor-budget`) });   // a real project, so the answer is about the person
  for (const r of mine.map(at)) {
    assert.equal(await hit(r), 401, `stranger ${label(r)}`);
    for (const [who, c] of [['crew', empCookie], ['estimator', estCookie], ['project manager not on the project', pmCookie]]) assert.equal(await hit(r, c), 403, `${who} ${label(r)}`);
  }
  // on the project, a project manager reads and nothing more; nor may they send Added Hours on a change order
  const [pm] = await q(`SELECT id FROM app_users WHERE email='pm@x.net'`); await q('INSERT INTO project_members(project_id,user_id) VALUES ($1,$2)', [p.id, pm.id]);
  for (const r of mine.map(at)) assert.equal(await hit(r, pmCookie), r.method === 'GET' ? 200 : 403, `project manager ${label(r)}`);
  const co = await fetch(`${base}/api/projects/${p.id}/change-orders`, { method: 'POST', headers: { cookie: pmCookie, 'content-type': 'application/json' }, body: JSON.stringify({ number: 'CO 1', description: 'd', status: 'Pending', amount: 1, addedHours: 40 }) });
  assert.equal(co.status, 403);
  await q('DELETE FROM project_members WHERE project_id=$1', [p.id]);
});

// Quantities installed read like the Labor tab and are typed by the office; leaving a job out of the company average is the owner's
// alone; the production rates card is for the people who see Admin, AI Estimating (the owner and a Sub Admin).
test('production rates: every route is listed here; quantities are closed to a stranger, the crew, an estimator and a project manager off the project, and the card to everyone below a Sub Admin', async () => {
  const mine = _routes.filter((r) => /^\/api\/projects\/:id\/quantities|^\/api\/estimating\/production-rates/.test(r.pattern));
  assert.deepEqual(mine.map(label).sort(), ['GET /api/estimating/production-rates', 'GET /api/projects/:id/quantities', 'PUT /api/projects/:id/quantities', 'PUT /api/projects/:id/quantities/:tid/leave-out']);
  const [gc] = await q(`INSERT INTO gcs(name) VALUES ('Production Rates Access GC') RETURNING id`), [p] = await q(`INSERT INTO projects_all(name,gc_id,client,address) VALUES ('Production Rates Access Job',$1,'C','1 Test Way') RETURNING id`, [gc.id]);
  const at = (r) => ({ ...r, pattern: r.pattern.replace(':id/quantities', `${p.id}/quantities`) });   // a real project, so the answer is about the person
  for (const r of mine.map(at)) {
    assert.equal(await hit(r), 401, `stranger ${label(r)}`);
    for (const [who, c] of [['crew', empCookie], ['estimator', estCookie], ['project manager not on the project', pmCookie]]) assert.equal(await hit(r, c), 403, `${who} ${label(r)}`);
  }
  // on the project, a project manager reads the quantities and nothing more
  const [pm] = await q(`SELECT id FROM app_users WHERE email='pm@x.net'`); await q('INSERT INTO project_members(project_id,user_id) VALUES ($1,$2)', [p.id, pm.id]);
  for (const r of mine.map(at)) assert.equal(await hit(r, pmCookie), r.method === 'GET' && r.pattern.endsWith('/quantities') ? 200 : 403, `project manager ${label(r)}`);
  await q('DELETE FROM project_members WHERE project_id=$1', [p.id]);
});

// The Minimum Ticket / Trip Charge is a price: it is read by the people who see Admin, AI Estimating (the owner and a Sub Admin) and set
// by the owner alone.
test('ticket minimums: both routes are listed here; closed to a stranger, the crew, an estimator, a project manager and the office; a Sub Admin reads and does not set', async () => {
  const mine = _routes.filter((r) => /^\/api\/settings\/ticket-minimums/.test(r.pattern));
  assert.deepEqual(mine.map(label).sort(), ['GET /api/settings/ticket-minimums', 'PUT /api/settings/ticket-minimums']);
  const h = await hashPassword('correct horse battery');
  await q(`INSERT INTO app_users(email,name,role,password_hash) VALUES ('tm-owner@x.net','O','Super Admin',$1), ('tm-sub@x.net','S','Sub Admin',$1), ('tm-office@x.net','A','Exec Assistant',$1)`, [h]);
  const login = async (email) => (await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) })).headers.get('set-cookie').split(';')[0];
  const ownerCookie = await login('tm-owner@x.net'), subCookie = await login('tm-sub@x.net'), officeCookie = await login('tm-office@x.net');
  for (const r of mine) {
    assert.equal(await hit(r), 401, `stranger ${label(r)}`);
    for (const [who, c] of [['crew', empCookie], ['estimator', estCookie], ['project manager', pmCookie], ['office assistant', officeCookie]]) assert.equal(await hit(r, c), 403, `${who} ${label(r)}`);
    assert.equal(await hit(r, subCookie), r.method === 'GET' ? 200 : 403, `sub admin ${label(r)}`);
    assert.equal(await hit(r, ownerCookie), r.method === 'GET' ? 200 : 400, `owner ${label(r)}`);   // the owner's empty save is refused for what it holds, not for who sent it
  }
  await q(`DELETE FROM app_users WHERE email LIKE 'tm-%@x.net'`);
});
