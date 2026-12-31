// A signed change order: the office is told once, Mark Approved is offered with the signed date (nothing approves by itself),
// and every pending change order and proposal shows how many days it has been waiting. All names here are made up.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
process.env.PUBLIC_URL = 'https://desk.example.com'; process.env.SECRET_KEY ||= 'test-secret-key-0123456789';
delete process.env.ANTHROPIC_API_KEY; delete process.env.SMTP_URL; Object.assign(process.env, { DOCUSIGN_INTEGRATION_KEY: 'ik-123', DOCUSIGN_SECRET_KEY: 'sk-456' }); delete process.env.DOCUSIGN_ENVIRONMENT;
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const esign = await import('../server/esign.js');

// a stand-in for the e-signature service: each envelope has its own status, set by the test
const envs = new Map(); let envN = 0, tokN = 0;
const J = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, arrayBuffer: async () => new Uint8Array(0).buffer });
esign.setDocusignFetch(async (url, init = {}) => {
  const u = new URL(url), m = init.method || 'GET';
  if (u.pathname === '/oauth/token') return J({ access_token: 'at' + ++tokN, refresh_token: 'rt' + tokN, expires_in: 28800 });
  if (u.pathname === '/oauth/userinfo') return J({ email: 'owner@example.com', name: 'Owner', accounts: [{ account_id: 'acc-1', account_name: 'Test Interiors', base_uri: 'https://demo.docusign.net', is_default: true }] });
  const p = u.pathname.replace('/restapi/v2.1/accounts/acc-1', ''), id = (p.match(/^\/envelopes\/(env-\d+)/) || [])[1];
  if (m === 'POST' && p === '/envelopes') { const e = 'env-' + ++envN; envs.set(e, { status: 'sent' }); return J({ envelopeId: e, status: 'sent' }, 201); }
  if (m === 'GET' && id && p === `/envelopes/${id}`) { const e = envs.get(id); return J({ status: e.status, ...(e.status === 'completed' ? { completedDateTime: e.at } : {}) }); }
  if (m === 'GET' && /\/documents\/combined$/.test(p)) { const b = Buffer.from(`%PDF-1.4\n% signed copy ${p}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF`); return { ok: true, status: 200, json: async () => ({}), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; }
  return J({ errorCode: 'NOT_FOUND' }, 404);
});

let base, owner, office, pid, ptId, coDoc, subDoc, propDoc, coId, co2Id, propId;
const call = async (method, path, body, cookie) => { const r = await fetch(base + path, { method, redirect: 'manual', headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: r.status, body: b }; };
const up = async (path, text, name) => (await (await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name), cookie: office }, body: Buffer.from(`%PDF-1.4\n% ${text}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF`) })).json()).id;
const login = async (email) => (await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) })).headers.get('set-cookie').split(';')[0];
const send = async (docId) => { const r = await call('POST', `/api/documents/${docId}/esign`, { signers: [{ name: 'Gina Contractor', email: 'gina@gc.example' }] }, office); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const sign = async (env, at) => { const [{ envelope_id }] = await q('SELECT envelope_id FROM esign_envelopes WHERE id=$1', [env.id]); envs.set(envelope_id, { status: 'completed', at }); return call('POST', `/api/esign/${env.id}/refresh`, {}, office); };
const alerts = () => q(`SELECT u.email, n.title, n.body, n.link FROM notifications n JOIN app_users u ON u.id=n.user_id WHERE n.kind='changeorder' ORDER BY n.title, u.email`);
const mails = () => q(`SELECT to_email, subject, body FROM email_outbox WHERE kind='user_alert' AND subject LIKE 'Change order signed%' ORDER BY subject, to_email`);
const cos = async () => (await call('GET', `/api/projects/${pid}`, null, office)).body.changeOrders;

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  await q(`INSERT INTO app_users(email,name,role,password_hash) VALUES ('owner@x.example','Olive Owner','Super Admin',$1), ('sub@x.example','Sid Subadmin','Sub Admin',$1), ('office@x.example','Opal Office','Exec Assistant',$1),
    ('pm@x.example','Pat Manager','Project Manager',$1), ('est@x.example','Eli Estimator','Estimator',$1), ('gone@x.example','Former Admin','Sub Admin',$1)`, [h]);
  await q(`UPDATE app_users SET active=false WHERE email='gone@x.example'`);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
  owner = await login('owner@x.example'); office = await login('office@x.example');
  const url = new URL((await call('GET', '/api/docusign/connect', null, owner)).body.url);
  assert.equal((await call('GET', `/api/docusign/callback?code=good&state=${encodeURIComponent(url.searchParams.get('state'))}`, null, owner)).status, 302);
  const [g] = await q(`INSERT INTO gcs(name) VALUES ('Harbor Builders') RETURNING id`); [{ id: pid }] = await q(`INSERT INTO projects(name,gc_id,client,address) VALUES ('Maple Suite 200',$1,'Client','1 Test Way') RETURNING id`, [g.id]);
  const [t] = await q(`INSERT INTO trades(name) VALUES ('Drywall Test') RETURNING id`); [{ id: ptId }] = await q('INSERT INTO project_trades(project_id,trade_id,original_amount) VALUES ($1,$2,10000) RETURNING id', [pid, t.id]);
  coDoc = await up(`/api/documents/upload?category=Other&projectId=${pid}`, 'change order 4', 'CO-04 Added Walls.pdf'); subDoc = await up(`/api/documents/upload?category=Contract&projectId=${pid}`, 'subcontract', 'Subcontract.pdf'); propDoc = await up(`/api/documents/upload?category=Proposal&projectId=${pid}`, 'proposal 5', 'CO-05 Proposal.pdf');
  coId = (await call('POST', `/api/projects/${pid}/change-orders`, { number: 'CO-04', description: 'Added walls', projectTradeId: ptId, status: 'Pending', approvedDate: null, amount: 2500 }, office)).body.id;
  co2Id = (await call('POST', `/api/projects/${pid}/change-orders`, { number: 'CO-06', description: 'Soffit', projectTradeId: ptId, status: 'Pending', approvedDate: null, amount: 800 }, office)).body.id;
  await q('UPDATE change_orders SET document_id=$2 WHERE id=$1', [coId, coDoc]);
  [{ id: propId }] = await q(`INSERT INTO project_proposals(project_id,number,title) VALUES ($1,'CO-05','Extra Ceiling') RETURNING id`, [pid]);
  await q(`INSERT INTO project_proposal_revisions(proposal_id,rev,input,total,pdf_document_id) VALUES ($1,0,$2,1200,$3)`, [propId, JSON.stringify({ title: 'Extra Ceiling', date: '2026-11-01', trades: [{ tradeId: t.id, name: 'Drywall Test', scope: 'Hang ceiling', exclusions: '', price: 1200 }] }), propDoc]);
});
after(async () => { server.close(); await pool.end(); });

test('every pending change order shows its age: since it was sent for signature, or since it was added when it never went out', async () => {
  let [a, b] = await cos(); assert.deepEqual([a.number, a.ageDays, a.ageFrom, a.signedDate, b.number, b.ageDays, b.ageFrom], ['CO-04', 0, 'added', null, 'CO-06', 0, 'added']);
  await q(`UPDATE change_orders SET created_at = now() - interval '20 days' WHERE project_id=$1`, [pid]); [a, b] = await cos(); assert.deepEqual([a.ageDays, b.ageDays], [20, 20]);
  const env = await send(coDoc); await q(`UPDATE esign_envelopes SET sent_at = now() - interval '12 days' WHERE id=$1`, [env.id]);
  [a, b] = await cos(); assert.deepEqual([a.ageDays, a.ageFrom, b.ageDays, b.ageFrom], [12, 'sent', 20, 'added']);
  // one added before the date was kept: counted from when its file was saved, and no age at all without a file
  await q('UPDATE change_orders SET created_at = NULL WHERE project_id=$1', [pid]); await q(`UPDATE esign_envelopes SET status='voided' WHERE id=$1`, [env.id]); await q(`UPDATE documents SET created_at = now() - interval '3 days' WHERE id=$1`, [coDoc]);
  [a, b] = await cos(); assert.deepEqual([a.ageDays, a.ageFrom, b.ageDays], [3, 'added', null]);   // a cancelled request does not count as sent
  await q(`UPDATE esign_envelopes SET status='sent' WHERE id=$1`, [env.id]);
  // the proposals list: Draft and never sent counts from when it was written; Mark Sent starts the count again from that day
  await q(`UPDATE project_proposals SET created_at = now() - interval '9 days' WHERE id=$1`, [propId]);
  let [p] = (await call('GET', `/api/projects/${pid}/proposals`, null, office)).body.proposals; assert.deepEqual([p.number, p.ageDays, p.ageFrom, p.signedDate], ['CO-05', 9, 'written', null]);
  assert.equal((await call('POST', `/api/projects/${pid}/proposals/${propId}/status`, { status: 'Sent' }, office)).status, 200); await q(`UPDATE project_proposals SET sent_at = now() - interval '4 days' WHERE id=$1`, [propId]);
  [p] = (await call('GET', `/api/projects/${pid}/proposals`, null, office)).body.proposals; assert.deepEqual([p.ageDays, p.ageFrom], [4, 'sent']);
});

test('when everyone has signed, the owner and the office are told once, by alert and by email; the change order stays pending with the signed date offered', async () => {
  const [env] = (await call('GET', `/api/projects/${pid}/esign`, null, office)).body.envelopes;
  const r = await sign(env, '2026-11-18T15:00:00Z'); assert.deepEqual([r.status, r.body.status], [200, 'completed']); assert.ok(r.body.signedDocumentId);
  const a = await alerts(); assert.deepEqual(a.map((x) => x.email), ['office@x.example', 'owner@x.example', 'sub@x.example']);   // not the project manager, the estimator, or someone no longer active
  assert.equal(a[0].title, 'Change order signed: CO-04, Maple Suite 200'); assert.match(a[0].body, /Everyone signed CO-04 on Maple Suite 200 \(Harbor Builders\) on Nov 18, 2026\. It is not approved yet\./); assert.equal(a[0].link, `#/projects/${pid}/cos`);
  const m = await mails(); assert.deepEqual(m.map((x) => x.to_email), ['office@x.example', 'owner@x.example', 'sub@x.example']); assert.equal(m[0].subject, 'Change order signed: CO-04, Maple Suite 200'); assert.match(m[0].body, new RegExp(`https://desk\\.example\\.com/#/projects/${pid}/cos`));
  const [c, other] = await cos(); assert.deepEqual([c.status, c.approvedDate, c.signedDate, other.signedDate], ['Pending', null, '2026-11-18', null]);   // nothing approved by itself
  // the same news again: Check Now, the timer, and two checks at the same moment after the mark was lost
  await call('POST', `/api/esign/${env.id}/refresh`, {}, office); await esign.pollOpen();
  await q('UPDATE esign_envelopes SET signed_alert_at=NULL WHERE id=$1', [env.id]); await Promise.all([esign.changeOrderSignedAlert(env.id), esign.changeOrderSignedAlert(env.id), esign.refresh(env.id)]);
  assert.equal((await alerts()).length, 3); assert.equal((await mails()).length, 3);
  const [{ signed_alert_at }] = await q('SELECT signed_alert_at FROM esign_envelopes WHERE id=$1', [env.id]); assert.ok(signed_alert_at);
});

test('Mark Approved saves the offered date, or another one; an approved change order no longer offers it', async () => {
  assert.equal((await call('PUT', `/api/projects/${pid}/change-orders/${coId}`, { status: 'Approved' }, office)).status, 400);   // a date is still required
  assert.equal((await call('PUT', `/api/projects/${pid}/change-orders/${coId}`, { status: 'Approved', approvedDate: '2026-11-18' }, office)).status, 200);
  const [c, other] = await cos(); assert.deepEqual([c.status, c.approvedDate, c.signedDate, c.ageDays, other.status], ['Approved', '2026-11-18', null, undefined, 'Pending']);
});

test('a signed subcontract, or a change order that is already approved, raises no change order alert', async () => {
  await sign(await send(subDoc), '2026-11-20T15:00:00Z'); await sign(await send(coDoc), '2026-11-21T15:00:00Z');
  assert.equal((await alerts()).length, 3);
});

test('a signed change order proposal is told the same way and is approved with the signed date; an earlier revision does not count', async () => {
  const env = await send(propDoc); const r = await sign(env, '2026-11-25T04:30:00Z');   // 11:30 pm on Nov 24 in Florida
  assert.equal(r.body.status, 'completed');
  const a = (await alerts()).filter((x) => /CO-05/.test(x.title)); assert.equal(a.length, 3); assert.equal(a[0].title, 'Change order signed: CO-05, Maple Suite 200'); assert.match(a[0].body, /on Nov 24, 2026/);
  let [p] = (await call('GET', `/api/projects/${pid}/proposals`, null, office)).body.proposals; assert.deepEqual([p.status, p.signedDate, p.changeOrders], ['Sent', '2026-11-24', 0]);
  // a newer revision is written: the signature was on the old PDF, so it is no longer offered
  const newer = await up(`/api/documents/upload?category=Proposal&projectId=${pid}`, 'proposal 5 rev 1', 'CO-05 Proposal Rev 1.pdf');
  const [rv] = await q(`INSERT INTO project_proposal_revisions(proposal_id,rev,input,total,pdf_document_id) SELECT proposal_id,1,input,total,$2 FROM project_proposal_revisions WHERE proposal_id=$1 RETURNING id`, [propId, newer]);
  [p] = (await call('GET', `/api/projects/${pid}/proposals`, null, office)).body.proposals; assert.equal(p.signedDate, null);
  await q('DELETE FROM project_proposal_revisions WHERE id=$1', [rv.id]);
  const ok = await call('POST', `/api/projects/${pid}/proposals/${propId}/approve`, { approvedDate: p.signedDate ?? '2026-11-24' }, office); assert.equal(ok.status, 200, JSON.stringify(ok.body));
  [p] = (await call('GET', `/api/projects/${pid}/proposals`, null, office)).body.proposals; assert.deepEqual([p.status, p.approvedDate, p.signedDate, p.ageDays, p.changeOrders], ['Approved', '2026-11-24', null, undefined, 1]);
});

test('one person who cannot be told does not stop the others, and the timer tells that person later; a request finished long ago is left alone', async () => {
  const doc = await up(`/api/documents/upload?category=Other&projectId=${pid}`, 'change order 6', 'CO-06 Soffit.pdf'); await q('UPDATE change_orders SET document_id=$2 WHERE id=$1', [co2Id, doc]);
  const told = async () => (await alerts()).filter((x) => /CO-06/.test(x.title)).map((x) => x.email), mailed = async () => (await mails()).filter((x) => /CO-06/.test(x.subject)).map((x) => x.to_email);
  const mark = async (id) => (await q('SELECT signed_alert_at, last_checked_at FROM esign_envelopes WHERE id=$1', [id]))[0];
  // the alert for the Sub Admin is made to fail in the database, whoever comes first in the list
  await q(`CREATE FUNCTION test_block() RETURNS trigger AS $$ BEGIN IF NEW.kind='changeorder' AND NEW.user_id=(SELECT id FROM app_users WHERE email='sub@x.example') THEN RAISE EXCEPTION 'made to fail'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
  await q('CREATE TRIGGER test_block BEFORE INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION test_block()');
  let env;
  try { env = await send(doc); const r = await sign(env, new Date().toISOString()); assert.ok(r.body.signedDocumentId);
    assert.deepEqual(await told(), ['office@x.example', 'owner@x.example']); assert.deepEqual(await mailed(), ['office@x.example', 'owner@x.example']); assert.equal((await mark(env.id)).signed_alert_at, null);
  } finally { await q('DROP TRIGGER test_block ON notifications'); await q('DROP FUNCTION test_block()'); }
  // the signed copy is saved, so only the missing alert brings the timer back to it
  await q(`UPDATE esign_envelopes SET last_checked_at = now() - interval '11 minutes' WHERE id=$1`, [env.id]); await esign.pollOpen();
  assert.deepEqual(await told(), ['office@x.example', 'owner@x.example', 'sub@x.example']); assert.deepEqual(await mailed(), ['office@x.example', 'owner@x.example', 'sub@x.example']); assert.ok((await mark(env.id)).signed_alert_at);
  // finished more than two days ago with the alert still missing: not checked for ever
  await q(`UPDATE esign_envelopes SET signed_alert_at=NULL, completed_at = now() - interval '3 days', last_checked_at = now() - interval '11 minutes' WHERE id=$1`, [env.id]);
  const before = (await mark(env.id)).last_checked_at; await esign.pollOpen(); assert.deepEqual((await mark(env.id)).last_checked_at, before); assert.equal((await told()).length, 3);
});
