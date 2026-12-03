import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
process.env.ANTHROPIC_API_KEY = 'test-key';
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const ai = await import('../server/ai.js');
const sd = await import('../server/signedDocs.js');

// the AI stand-in answers with whatever the test sets
let answer = null, calls = 0;
ai.setFetch(async (url, init) => { calls++; const b = JSON.parse(init.body); return { ok: true, status: 200, json: async () => ({ content: [{ type: 'tool_use', id: 'tu', name: b.tools[0].name, input: answer }], usage: { input_tokens: 10, output_tokens: 10 }, stop_reason: 'tool_use' }) }; });
const pdf = (n) => Buffer.from(`%PDF-1.4\n% signed ${n}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF`);
const blank = { kind: 'Subcontract', title: '', projectName: '', client: '', gc: '', street: '', city: '', zip: '', codes: [], signers: [], signedDate: '', completed: true };

let base, office, pm, haines, ocala, ocala2;
const login = async (email) => (await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) })).headers.get('set-cookie').split(';')[0];
const up = async (path, bytes, name, as = office) => { const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name), cookie: as }, body: bytes }); return { status: r.status, body: await r.json().catch(() => null) }; };
before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, r] of [['office@x.net', 'Super Admin'], ['pm@x.net', 'Project Manager']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4)', [e, e.split('@')[0], r, h]);
  const [cw] = await q(`INSERT INTO gcs(name) VALUES ('CW Hayes Construction Company') RETURNING id`), [el] = await q(`INSERT INTO gcs(name) VALUES ('Elkins Constructors') RETURNING id`);
  [haines] = await q(`INSERT INTO projects(name,gc_id,client,address,city,ref_code) VALUES ('Taco Bell - Haines City',$1,'Taco Bell','35995 Highway 27 North','Haines City','C26001') RETURNING id`, [cw.id]);
  [ocala] = await q(`INSERT INTO projects(name,gc_id,client,address,city) VALUES ('Old Navy 5904',$1,'Old Navy','3100 SW College Rd','Ocala') RETURNING id`, [el.id]);
  [ocala2] = await q(`INSERT INTO projects(name,gc_id,client,address,city) VALUES ('Old Navy Ocala Remodel',$1,'Old Navy','3100 SW College Rd','Ocala') RETURNING id`, [el.id]);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`; office = await login('office@x.net'); pm = await login('pm@x.net');
});
after(async () => { server.close(); await pool.end(); });

test('a signed PDF is read and matched to its project; nothing is saved until it is confirmed, then it is in that project\'s Documents', async () => {
  answer = { ...blank, title: 'Subcontract Agreement', projectName: 'Taco Bell Haines City', gc: 'CW Hayes Construction Co.', street: '35995 Hwy 27 N', city: 'Haines City', codes: ['SC-2041'], signers: ['Rob Richardson', 'Benny De Jesus'], signedDate: '2026-12-02' };
  const r = await up('/api/documents/signed/read', pdf(1), 'Subcontract - Taco Bell.pdf'); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.matches[0].projectId, haines.id); assert.equal(r.body.sure, true); assert.equal(r.body.category, 'Contract'); assert.equal(r.body.name, 'Subcontract - Taco Bell - signed.pdf');
  assert.ok(r.body.matches[0].why.includes('Same job address')); assert.deepEqual(r.body.read.signers, ['Rob Richardson', 'Benny De Jesus']);
  assert.equal((await q('SELECT count(*)::int AS n FROM documents'))[0].n, 0);   // reading saves nothing
  // confirmed: saved through the normal upload, on the project
  const s = await up(`/api/documents/upload?category=Contract&projectId=${haines.id}&contractFile=1&name=${encodeURIComponent(r.body.name)}`, pdf(1), 'Subcontract - Taco Bell.pdf'); assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.deepEqual(await q('SELECT name, category, project_id FROM documents'), [{ name: 'Subcontract - Taco Bell - signed.pdf', category: 'Contract', project_id: haines.id }]);
  assert.equal((await q('SELECT contract_document_id FROM projects WHERE id=$1', [haines.id]))[0].contract_document_id, s.body.id);   // the project's contract file (it had none)
  const later = await up(`/api/documents/upload?category=Contract&projectId=${haines.id}&contractFile=1&name=other.pdf`, pdf(9), 'other.pdf'); assert.equal(later.status, 200);
  assert.equal((await q('SELECT contract_document_id FROM projects WHERE id=$1', [haines.id]))[0].contract_document_id, s.body.id);   // never replaced
  // the same file again: says where it already is, and the AI is not asked
  const n = calls, again = await up('/api/documents/signed/read', pdf(1), 'copy.pdf'); assert.equal(again.body.duplicate.projectId, haines.id); assert.equal(again.body.duplicate.project, 'Taco Bell - Haines City'); assert.equal(calls, n);
});

test('a contract code on the document settles it; two projects at the same address are offered to pick from; nothing fitting leaves the choice open', async () => {
  answer = { ...blank, kind: 'Change Order', title: 'Change Order 3', codes: ['C26001-CO3'] };
  let r = await up('/api/documents/signed/read', pdf(2), 'CO3.pdf'); assert.equal(r.body.matches[0].projectId, haines.id); assert.equal(r.body.matches[0].score, 1); assert.equal(r.body.category, 'Approved CO'); assert.equal(r.body.sure, true);
  answer = { ...blank, projectName: 'Old Navy', client: 'Old Navy', gc: 'Elkins Constructors', street: '3100 SW College Road', city: 'Ocala' };
  r = await up('/api/documents/signed/read', pdf(3), 'Old Navy sub.pdf'); assert.deepEqual(r.body.matches.slice(0, 2).map((m) => m.projectId).sort(), [ocala.id, ocala2.id].sort()); assert.equal(r.body.sure, false);
  answer = { ...blank, projectName: 'Wingstop Tampa', street: '1 Nowhere Ave', city: 'Tampa' };
  r = await up('/api/documents/signed/read', pdf(4), 'Wingstop.pdf'); assert.deepEqual(r.body.matches, []); assert.equal(r.body.sure, false);
  // only a PDF, only the office
  assert.equal((await up('/api/documents/signed/read', Buffer.from('x'), 'note.txt')).status, 400);
  assert.equal((await up('/api/documents/signed/read', pdf(5), 'x.pdf', pm)).status, 403);
});

test('the same street is not enough for another store at the same plaza, nor for an old project when an active one fits; blank cities never match', async () => {
  const [el] = await q(`SELECT id FROM gcs WHERE name='Elkins Constructors'`);
  const [navy] = await q(`INSERT INTO projects(name,gc_id,client,address,city) VALUES ('Old Navy Millenia',$1,'Old Navy','4200 Conroy Rd, Space #C-196','Orlando') RETURNING id`, [el.id]);
  // a Gap contract at the same mall: Old Navy is not preselected
  answer = { ...blank, projectName: 'Gap Mall at Millenia', client: 'Gap', gc: 'Elkins Constructors', street: '4200 Conroy Road, Suite 983', city: 'Orlando' };
  let r = await up('/api/documents/signed/read', pdf(20), 'Gap.pdf'); assert.equal(r.body.sure, false); assert.ok(!r.body.matches.some((m) => m.projectId === navy.id && m.why.includes('Same job address')));
  // the address only (no store named): still sure
  answer = { ...blank, street: '4200 Conroy Rd, Space C-196', city: 'Orlando' };
  r = await up('/api/documents/signed/read', pdf(21), 'Space C-196.pdf'); assert.equal(r.body.matches[0].projectId, navy.id); assert.equal(r.body.sure, true);
  // an inactive project at the same storefront, and an active one: not sure
  const [old] = await q(`INSERT INTO projects(name,gc_id,client,address,city,active) VALUES ('Old Navy Millenia 2019',$1,'Old Navy','4200 Conroy Rd, Space #C-196','Orlando',false) RETURNING id`, [el.id]);
  const sd = await import('../server/signedDocs.js');
  const p = (o) => ({ ref_code: null, proposal_id: null, client: '', gc: '', city: '', address: '', name: '', active: true, ...o });
  assert.deepEqual(sd.scoreProject(p({ name: 'Wingstop', city: 'FL' }), { ...blank, city: 'Florida', codes: [] }).why, []);   // "FL" and "Florida" are no city
  answer = { ...blank, projectName: 'Old Navy Millenia 2019', street: '4200 Conroy Rd, Space C-196', city: 'Orlando' };
  r = await up('/api/documents/signed/read', pdf(22), 'Old Navy 2019.pdf'); assert.ok(r.body.matches.some((m) => m.projectId === old.id)); assert.ok(r.body.matches.some((m) => m.projectId === navy.id)); assert.equal(r.body.sure, false);
});
