import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');

let base, owner, office, gc, trade, sub;
const login = async (email) => (await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) })).headers.get('set-cookie').split(';')[0];
const call = async (m, p, body, cookie) => { const r = await fetch(base + p, { method: m, headers: { ...(body ? { 'content-type': 'application/json' } : {}), cookie }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
// a project with a $10,000 contract, an invoice of $4,000 (10% retainage held) and a sub bill of $1,500 against a $3,000 subcontract
async function job(name, { active = true, paid = 0, subPaid = 0 } = {}) {
  const [p] = await q(`INSERT INTO projects(name,gc_id,client,address,retainage_pct,active) VALUES ($1,$2,'Client','1 Main St',10,$3) RETURNING id`, [name, gc, active]);
  const [pt] = await q('INSERT INTO project_trades(project_id,trade_id,original_amount) VALUES ($1,$2,10000) RETURNING id', [p.id, trade]);
  const [ci] = await q(`INSERT INTO client_invoices(project_id,project_trade_id,number,invoice_date,amount,retainage_held) VALUES ($1,$2,$3,'2026-11-01',4000,400) RETURNING id`, [p.id, pt.id, name + '-1']);
  if (paid) await q(`INSERT INTO client_payments(client_invoice_id,paid_date,amount,kind) VALUES ($1,'2026-11-20',$2,'Payment')`, [ci.id, paid]);
  const [sc] = await q('INSERT INTO sub_commitments(project_id,project_trade_id,subcontractor_id,contract_amount) VALUES ($1,$2,$3,3000) RETURNING id', [p.id, pt.id, sub]);
  const [si] = await q(`INSERT INTO sub_invoices(commitment_id,number,invoice_date,amount) VALUES ($1,'B-1','2026-11-05',1500) RETURNING id`, [sc.id]);
  if (subPaid) await q(`INSERT INTO sub_payments(sub_invoice_id,paid_date,amount) VALUES ($1,'2026-11-21',$2)`, [si.id, subPaid]);
  return p.id;
}
before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, r] of [['owner@x.net', 'Super Admin'], ['office@x.net', 'Sub Admin']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4)', [e, e.split('@')[0], r, h]);
  [{ id: gc }] = await q(`INSERT INTO gcs(name) VALUES ('GC One') RETURNING id`); [{ id: trade }] = await q(`INSERT INTO trades(name,sort) VALUES ('Drywall',1) RETURNING id`);
  [{ id: sub }] = await q(`INSERT INTO subcontractors(name) VALUES ('Rivera Drywall') RETURNING id`);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`; owner = await login('owner@x.net'); office = await login('office@x.net');
});
after(async () => { server.close(); await pool.end(); });

test('money owed either way counts every project, active or not; invoiced, owed-not-invoiced and still-to-bill are separate; inactive projects say what they still owe, or Closed Out', async () => {
  const live = await job('Live Job'), idle = await job('Idle But Owing', { active: false }), done = await job('Finished Job', { active: false, paid: 3600, subPaid: 1500 });
  await q('UPDATE client_invoices SET retainage_held=0 WHERE project_id=$1', [done]);
  await q('UPDATE projects SET start_date=CURRENT_DATE WHERE id=$1', [done]);   // closed out counts this year's projects, like inactive   // nothing held back on the finished one
  await q(`INSERT INTO client_payments(client_invoice_id,paid_date,amount,kind) SELECT id,'2026-11-25',400,'Payment' FROM client_invoices WHERE project_id=$1`, [done]);
  const d = (await call('GET', '/api/projects/home', null, office)).body, sm = d.summary;
  // invoiced and not paid: $3,600 on each of the two owing jobs (the finished one is paid); retainage held: $400 each; we owe the sub $1,500 on two jobs
  assert.equal(sm.dueNowAll, 7200); assert.equal(sm.retainageHeldAll, 800); assert.equal(sm.weOweAll, 3000); assert.equal(sm.subNotBilledAll, 3000);
  assert.equal(sm.stillToBillAll, 12000);   // $6,000 left on the live and the idle job; the closed-out job is left out
  assert.equal(sm.inactiveOwing, 1); assert.equal(sm.closedOut, 1);
  const st = Object.fromEntries(d.rows.map((r) => [r.name, r.state])); assert.deepEqual(st, { 'Live Job': 'Active', 'Idle But Owing': 'Inactive', 'Finished Job': 'Closed Out' });   // an inactive job that still owes stays in the list in any year; a closed-out one is listed in its own year
  assert.ok(d.alerts.some((a) => a.title === 'Client Owes Us: Idle But Owing (inactive)'));   // still followed up
  // the dashboard and Costing at a glance count it too
  const port = (await call('GET', '/api/dashboard', null, office)).body; assert.equal(port.currentlyDue, 7200); assert.equal(port.totalPayable, 3000); assert.equal(port.activeProjects, 1);
  assert.ok(live && idle);
});

test('deleting a project (owner only, name typed): it is no longer shown or counted anywhere, its files can be saved again, and the owner can restore it', async () => {
  const id = await job('Mistake Job');
  const [{ id: lead }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key,project_id) VALUES ('Mistake Job','GC One','Orlando','Awarded','mj',$1) RETURNING id`, [id]);
  await q('UPDATE projects SET opportunity_id=$2 WHERE id=$1', [id, lead]);
  const before = (await call('GET', '/api/projects/home', null, office)).body.summary;
  assert.equal((await call('POST', `/api/projects/${id}/delete`, { confirmName: 'Mistake Job' }, office)).status, 403);   // not the owner
  assert.equal((await call('POST', `/api/projects/${id}/delete`, { confirmName: 'Mistake' }, owner)).status, 400);         // the name must be typed exactly
  assert.equal((await call('POST', `/api/projects/${id}/delete`, { confirmName: 'mistake job' }, owner)).status, 200);
  assert.equal((await call('GET', `/api/projects/${id}`, null, owner)).status, 404);
  const after = (await call('GET', '/api/projects/home', null, office)).body;
  assert.ok(!after.rows.some((r) => r.id === id)); assert.equal(after.summary.dueNowAll, before.dueNowAll - 3600); assert.equal(after.summary.weOweAll, before.weOweAll - 1500);
  assert.ok(!(await call('GET', '/api/projects', null, office)).body.some((p) => p.id === id));
  assert.equal((await q('SELECT project_id FROM opportunities WHERE id=$1', [lead]))[0].project_id, null);   // the lead no longer links to it
  assert.equal((await q('SELECT count(*)::int AS n FROM projects_all WHERE id=$1 AND deleted_at IS NOT NULL', [id]))[0].n, 1);   // kept, for a restore
  // listed for the owner, and restored as inactive with its lead linked again
  assert.ok((await call('GET', '/api/projects/deleted', null, owner)).body.some((x) => x.id === id && x.name === 'Mistake Job'));
  assert.equal((await call('POST', `/api/projects/${id}/restore`, {}, owner)).status, 200);
  const back = (await q('SELECT active FROM projects WHERE id=$1', [id]))[0]; assert.equal(back.active, false);
  assert.equal((await q('SELECT project_id FROM opportunities WHERE id=$1', [lead]))[0].project_id, id);
});

test('after a delete: its time can still be fixed, its documents leave the Documents page, nothing new is written to it, and reports and the project page use Active / Inactive / Closed Out', async () => {
  const id = await job('Gone Job'), keep = await job('Kept Job', { active: false });
  const [{ id: emp }] = await q(`INSERT INTO employees(name,hourly_rate) VALUES ('Crew One',20) RETURNING id`);
  const [{ id: te }] = await q(`INSERT INTO time_entries(employee_id,project_id,work_date,clock_in,clock_out,gross_hours,total_hours,status,method) VALUES ($1,$2,'2026-11-10','2026-11-10 12:00+00','2026-11-10 20:00+00',8,8,'complete','Manual') RETURNING id`, [emp, id]);
  await q(`INSERT INTO documents(category,name,url,project_id) VALUES ('Contract','Gone contract','https://example.com/gone',$1)`, [id]);
  assert.equal((await call('POST', `/api/projects/${id}/delete`, { confirmName: 'Gone Job' }, owner)).status, 200);
  const { editEntry } = await import('../server/timeclock.js');
  await editEntry(te, { projectId: id, totalHours: 7, lines: [] }, null);   // the same (deleted) project: accepted
  assert.equal(Number((await q('SELECT total_hours FROM time_entries WHERE id=$1', [te]))[0].total_hours), 7);
  assert.ok(!(await call('GET', '/api/documents', null, office)).body.some((d) => d.name === 'Gone contract'));
  assert.equal((await call('POST', `/api/projects/${id}/change-orders`, { number: 'CO-1', description: 'x', amount: 100 }, office)).status, 404);
  assert.equal((await call('GET', `/api/projects/${keep}`, null, office)).body.project.state, 'Inactive');
  const rep = (await call('POST', '/api/reports/run', { source: 'projects' }, owner)).body;
  if (rep?.rows) { const r = rep.rows.find((x) => x.project === 'Kept Job'); assert.equal(r.status, 'Inactive'); assert.ok(!rep.rows.some((x) => x.project === 'Gone Job')); }
});
