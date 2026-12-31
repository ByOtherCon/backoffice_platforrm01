// Labor budget per trade: Budget Hours and Added Hours from approved change orders, hours worked against them (the labor rows the
// Time Clock posts), the 80% and 100% lines, percent complete typed or from the latest submitted pay application, the projection,
// who may read and write, and the three alerts (once each, re-armed only by a higher budget, safe to run twice).
// Names, jobs, hours and rates here are made up.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
const { pool, q } = await import('../server/db.js');
const { server, _routes } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const lb = await import('../server/laborBudget.js');

let base, owner, office, pm, pmOther, est, gc, tDry, tPaint, pid, dry, paint, ann, sam, dayNo = 1;
async function call(method, p, body, cookie) {
  const res = await fetch(base + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}
const login = async (email) => (await call('POST', '/api/login', { email, password: 'correct horse battery' })).cookie;
const ok = async (r) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const refused = (r, status, re) => { assert.equal(r.status, status, JSON.stringify(r.body)); if (re) assert.match(r.body.error, re); };
const budget = (id = pid) => `/api/projects/${id}/labor-budget`;
const trade = async (ptId, id = pid, who = office) => (await ok(await call('GET', budget(id), null, who))).trades.find((t) => t.id === ptId);
const set = (ptId, b, id = pid) => call('PUT', `${budget(id)}/${ptId}`, b, office);
// one more day typed by the office for an employee on a trade: each call uses an earlier day, so no day is ever over 16 hours
const day = () => { const d = new Date(); d.setUTCDate(d.getUTCDate() - 2 - dayNo++); return d.toISOString().slice(0, 10); };
const work = async (emp, ptId, hours, id = pid) => { let left = hours; while (left > 0) { const h = Math.min(10, left); left -= h; await ok(await call('POST', '/api/time/entries', { employeeId: emp.id, date: day(), projectId: id, hours: h, ...(ptId ? { lines: [{ projectTradeId: ptId, hours: h }] } : {}) }, office)); } };
const job = async (name) => { const id = (await ok(await call('POST', '/api/projects', { name, gcId: gc, client: 'C', address: '5 Test Way', trades: [{ tradeId: tDry, amount: 40000 }, { tradeId: tPaint, amount: 10000 }] }, office))).id;
  const pts = await q('SELECT pt.id, t.name FROM project_trades pt JOIN trades t ON t.id=pt.trade_id WHERE pt.project_id=$1', [id]); return { id, dry: pts.find((x) => x.name === 'Drywall').id, paint: pts.find((x) => x.name === 'Painting').id }; };
const alerts = (like = 'Labor%') => q(`SELECT u.email, n.title, n.body, n.link, n.kind FROM notifications n JOIN app_users u ON u.id=n.user_id WHERE n.title LIKE $1 ORDER BY n.created_at, u.email`, [like]);
const mails = async (like = 'Labor%') => (await q(`SELECT to_email, subject, body FROM email_outbox WHERE kind='user_alert' AND subject LIKE $1 ORDER BY to_email`, [like]));

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, r] of [['owner@x.net', 'Super Admin'], ['office@x.net', 'Exec Assistant'], ['pm@x.net', 'Project Manager'], ['pmother@x.net', 'Project Manager'], ['est@x.net', 'Estimator']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$1,$2,$3)', [e, r, h]);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
  owner = await login('owner@x.net'); office = await login('office@x.net'); pm = await login('pm@x.net'); pmOther = await login('pmother@x.net'); est = await login('est@x.net');
  tDry = (await call('POST', '/api/admin/trades', { name: 'Drywall' }, office)).body.id; tPaint = (await call('POST', '/api/admin/trades', { name: 'Painting' }, office)).body.id;
  gc = (await call('POST', '/api/admin/gcs', { name: 'Sample Builders' }, office)).body.id;
  ({ id: pid, dry, paint } = await job('Cedar Point Fit-Out'));
  await q('INSERT INTO project_members SELECT $1, id FROM app_users WHERE email=$2', [pid, 'pm@x.net']);
  ann = (await call('POST', '/api/admin/employees', { name: 'Ann Example', hourly_rate: 21 }, owner)).body;
  sam = (await call('POST', '/api/admin/employees', { name: 'Sam Sample', hourly_rate: 33, position: 'Supervisor' }, owner)).body;
});
after(async () => { server.close(); await pool.end(); });

test('the figures of one trade: budget, percent used, hours left, the 80% and 100% lines, and the projection from 10% complete', () => {
  const s = (o) => lb.standing(o);
  assert.deepEqual(s({ budgetHours: null, worked: 12 }), { budget: null, worked: 12, percentUsed: null, hoursLeft: null, level: null, noBudget: true, projected: null, overHours: null, overPct: null, projectedOver: false });
  assert.equal(s({ budgetHours: null, worked: 0 }).noBudget, false);   // nothing worked, nothing to flag
  assert.deepEqual([s({ budgetHours: 200, worked: 159.9 }).level, s({ budgetHours: 200, worked: 160 }).level, s({ budgetHours: 200, worked: 199.99 }).level, s({ budgetHours: 200, worked: 200 }).level, s({ budgetHours: 200, worked: 260 }).level], ['ok', 'amber', 'amber', 'red', 'red']);
  const near = s({ budgetHours: 200, worked: 159.92 }); assert.deepEqual([near.percentUsed, near.level], [79.9, 'ok']);   // 79.96% never reads 80% while the bar is green
  const co = s({ budgetHours: 200, addedHours: 50, worked: 100 }); assert.deepEqual([co.budget, co.percentUsed, co.hoursLeft], [250, 40, 150]);
  assert.equal(s({ budgetHours: 200, worked: 30, percent: 9.99 }).projected, null); assert.equal(s({ budgetHours: 200, worked: 0, percent: 50 }).projected, null);
  const p = s({ budgetHours: 200, worked: 120, percent: 50 }); assert.deepEqual([p.projected, p.overHours, p.overPct], [240, 40, 20]);
  const u = s({ budgetHours: 200, worked: 60, percent: 40 }); assert.deepEqual([u.projected, u.overHours, u.overPct], [150, -50, -25]);
  assert.deepEqual([s({ budgetHours: null, worked: 60, percent: 40 }).projected, s({ budgetHours: null, worked: 60, percent: 40 }).overHours], [150, null]);   // projected without a budget, nothing to compare it with
  // more than 10% over is decided on the hours, not on the rounded percent: 110.01 of 100 is over the line although it reads 10%
  const edge = s({ budgetHours: 100, worked: 30, percent: 27.27 }); assert.deepEqual([edge.projected, edge.overPct, edge.projectedOver], [110.01, 10, true]);
  assert.deepEqual([s({ budgetHours: 1000, worked: 110, percent: 10 }).projectedOver, p.projectedOver, u.projectedOver, s({ budgetHours: null, worked: 60, percent: 40 }).projectedOver], [false, true, false, false]);   // exactly 10% over is not more than 10%
});

test('who may read and who may type: it reads like the Labor tab, only the roles that edit trades write, and no pay or cost is in it', async () => {
  assert.deepEqual(_routes.filter((r) => /labor-budget/.test(r.pattern)).map((r) => `${r.method} ${r.pattern}`).sort(), ['GET /api/projects/:id/labor-budget', 'PUT /api/projects/:id/labor-budget/:tid']);
  refused(await call('GET', budget()), 401); refused(await call('PUT', `${budget()}/${dry}`, { budgetHours: 5 }), 401);
  for (const who of [est, pmOther]) { refused(await call('GET', budget(), null, who), 403); refused(await call('PUT', `${budget()}/${dry}`, { budgetHours: 5 }, who), 403); }
  await ok(await call('GET', budget(), null, pm)); refused(await call('PUT', `${budget()}/${dry}`, { budgetHours: 5 }, pm), 403);   // the project manager on the project reads, never types
  assert.equal((await trade(dry)).budgetHours, null, 'nothing a refused person sent was saved');
  await work(ann, dry, 8);
  for (const who of [owner, office, pm]) { const o = await ok(await call('GET', budget(), null, who)); assert.doesNotMatch(JSON.stringify(o), /pay(?!App)|rate|cost|\$|"21"|:21[,}]/i, 'hours only'); }
  refused(await set('00000000-0000-0000-0000-000000000000', { budgetHours: 5 }), 404, /Trade not found on this project/);
  const other = await job('Birch Lane Suite 4'); refused(await set(other.dry, { budgetHours: 5 }), 404);   // a trade of another project is not reachable through this one
  refused(await call('GET', '/api/projects/not-an-id/labor-budget', null, office), 404);
});

test('Budget Hours: typed, corrected and cleared by the office; a trade with hours and no budget says No Budget', async () => {
  let t = await trade(dry); assert.deepEqual([t.budget, t.worked, t.noBudget, t.percentUsed, t.hoursLeft, t.level], [null, 8, true, null, null, null]);
  assert.equal((await trade(paint)).noBudget, false);   // no hours, no budget: nothing to say
  for (const [v, re] of [[0, /more than 0/], [-5, /more than 0/], ['abc', /number with at most two decimals/], [10.555, /at most two decimals/], [1000000, /cannot be more than 999,999/], [true, /number/], [[40], /number/]]) refused(await set(dry, { budgetHours: v }), 400, re);
  refused(await set(dry, {}), 400, /Nothing to save/);
  t = await ok(await set(dry, { budgetHours: '100' })); assert.deepEqual([t.budgetHours, t.budget, t.worked, t.percentUsed, t.hoursLeft, t.level, t.noBudget], [100, 100, 8, 8, 92, 'ok', false]);
  t = await ok(await set(dry, { budgetHours: 40.5 })); assert.deepEqual([t.budget, t.percentUsed, t.hoursLeft], [40.5, 19.7, 32.5]);
  t = await ok(await set(dry, { budgetHours: '' })); assert.deepEqual([t.budget, t.noBudget], [null, true]);
  await ok(await set(dry, { budgetHours: 100 }));
  const o = await ok(await call('GET', budget(), null, pm)); assert.deepEqual([o.totals.budget, o.totals.workedOnBudget, o.totals.worked], [100, 8, 8]); assert.deepEqual(o.rules, { amberPct: 80, redPct: 100, projectionFromPct: 10, overPct: 10 });
  // a project created without an estimate that holds hours starts with every budget empty
  const fresh = await job('Aspen Row Unit 9'); assert.ok((await ok(await call('GET', budget(fresh.id), null, office))).trades.every((x) => x.budgetHours === null && x.budget === null));
});

test('hours worked are the days costed to the trade; a supervisor\'s whole-job day and hours with no trade count against no budget', async () => {
  await work(ann, dry, 22); await work(sam, null, 9); await work(ann, null, 3);
  const o = await ok(await call('GET', budget(), null, office)), t = o.trades.find((x) => x.id === dry);
  assert.deepEqual([t.worked, t.percentUsed, t.hoursLeft], [30, 30, 70]);
  assert.deepEqual([o.wholeJobHours, o.projectLevelHours, o.totals.worked, o.totals.workedOnBudget], [9, 3, 42, 30]);
  // the same rows the Labor tab adds up
  const costs = await ok(await call('GET', `/api/projects/${pid}/costs`, null, office)), by = (n) => costs.labor.filter((l) => l.trade === n).reduce((s, l) => s + l.hours, 0);
  assert.deepEqual([by('Drywall'), by('Whole Job'), by(null)], [30, 9, 3]);
});

test('Added Hours on a change order add to the budget only while it is Approved, and only the office may type them', async () => {
  const cos = `/api/projects/${pid}/change-orders`;
  for (const [v, re] of [[-1, /0 or more/], ['x', /Added Hours must be a number/], [1.234, /two decimals/], [1e7, /Added Hours/]]) refused(await call('POST', cos, { number: 'CO 9', description: 'd', projectTradeId: dry, status: 'Pending', amount: 100, addedHours: v }, office), 400, re);
  const a = (await ok(await call('POST', cos, { number: 'CO 1', description: 'Added soffit', projectTradeId: dry, status: 'Pending', amount: 900, addedHours: 20 }, office))).id;
  let t = await trade(dry); assert.deepEqual([t.addedHours, t.budget], [0, 100], 'pending adds nothing');
  assert.equal((await ok(await call('GET', `/api/projects/${pid}`, null, office))).changeOrders.find((c) => c.id === a).addedHours, 20);
  await ok(await call('PUT', `${cos}/${a}`, { status: 'Approved', approvedDate: '2026-12-01' }, office));
  t = await trade(dry); assert.deepEqual([t.budgetHours, t.addedHours, t.budget, t.percentUsed, t.hoursLeft], [100, 20, 120, 25, 90]);
  await ok(await call('PUT', `${cos}/${a}`, { addedHours: '30.5' }, office)); assert.equal((await trade(dry)).budget, 130.5);
  await ok(await call('PUT', `${cos}/${a}`, { status: 'Rejected' }, office)); assert.equal((await trade(dry)).budget, 100, 'rejected adds nothing');
  await ok(await call('PUT', `${cos}/${a}`, { status: 'Approved', addedHours: '' }, office)); t = await trade(dry); assert.deepEqual([t.addedHours, t.budget], [0, 100]);   // emptied
  // a change order without hours still saves as before, and one with hours on a trade that has no budget does not make a budget
  const b = (await ok(await call('POST', cos, { number: 'CO 2', description: 'Touch-up', projectTradeId: paint, status: 'Approved', approvedDate: '2026-12-02', amount: 300, addedHours: 12 }, office))).id;
  t = await trade(paint); assert.deepEqual([t.budgetHours, t.addedHours, t.budget], [null, 12, null]);
  // the project manager adds and edits change orders as before, but cannot touch the hours
  refused(await call('POST', cos, { number: 'CO 3', description: 'd', projectTradeId: dry, status: 'Pending', amount: 50, addedHours: 500 }, pm), 403, /Only the office sets Added Hours/);
  refused(await call('PUT', `${cos}/${a}`, { addedHours: 500 }, pm), 403); refused(await call('PUT', `${cos}/${b}`, { addedHours: '' }, pm), 403);
  await ok(await call('POST', cos, { number: 'CO 3', description: 'By the PM', projectTradeId: dry, status: 'Pending', amount: 50 }, pm)); await ok(await call('PUT', `${cos}/${a}`, { description: 'Added soffit, east wall' }, pm));
  assert.equal((await trade(dry)).budget, 100); assert.equal((await q('SELECT added_hours FROM change_orders WHERE id=$1', [b]))[0].added_hours, 12);
});

test('Percent Complete: typed with its date, replaced by a pay application submitted later, and typed again after that', async () => {
  for (const [v, re] of [[-1, /cannot be below 0/], [100.01, /cannot be more than 100/], ['half', /number/], [33.333, /two decimals/]]) refused(await set(dry, { percentComplete: v }), 400, re);
  let t = await ok(await set(dry, { percentComplete: 5 })); const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  assert.deepEqual(t.percent, { value: 5, source: 'typed', date: today, by: 'office@x.net' }); assert.deepEqual([t.projected, t.overHours], [null, null], 'under 10% complete nothing is projected');
  t = await ok(await set(dry, { percentComplete: '25' })); assert.deepEqual([t.worked, t.projected, t.overHours, t.overPct, t.budget], [30, 120, 20, 20, 100]);
  t = await ok(await set(dry, { percentComplete: 60 })); assert.deepEqual([t.projected, t.overHours, t.overPct], [50, -50, -50]);
  t = await ok(await set(dry, { budgetHours: 110 })); assert.equal(t.percent.value, 60, 'saving the budget alone leaves the percent and its date');
  await ok(await set(dry, { budgetHours: 100 }));
  // a draft pay application changes nothing; submitted, it is newer than what was typed and takes over
  const apps = `/api/projects/${pid}/pay-apps`, a = await ok(await call('POST', apps, { periodTo: '2026-12-31' }, office)), mine = a.lines.filter((l) => l.projectTradeId === dry);
  assert.equal(mine.length, 2, 'the trade and its approved change order');   // the percent is taken across both lines
  await ok(await call('PUT', `${apps}/${a.id}`, { lines: mine.map((l) => ({ lineId: l.id, percent: 37.5 })) }, office));
  assert.equal((await trade(dry)).percent.source, 'typed');
  await ok(await call('POST', `${apps}/${a.id}/submit`, { invoiceNumber: 'INV-501', invoiceDate: '2026-12-31' }, office));
  t = await trade(dry); assert.deepEqual([t.percent.value, t.percent.source, t.percent.payApplication, t.percent.date], [37.5, 'payapp', 1, today]); assert.deepEqual(t.typedPercent, { value: 60, date: today, by: 'office@x.net' });
  assert.deepEqual([t.projected, t.overHours], [80, -20]);
  // Painting: nothing typed, nothing billed on it yet, so the application says 0% (and the $300 change order line is part of its scheduled value)
  t = await trade(paint); assert.deepEqual([t.percent.value, t.percent.source, t.projected], [0, 'payapp', null]);
  // but an application that bills nothing on a trade never replaces what the office typed for it, however old the typed number is
  await ok(await set(paint, { percentComplete: 40 })); await q(`UPDATE project_trades SET percent_complete_at = now() - interval '2 days' WHERE id=$1`, [paint]);
  t = await trade(paint); assert.deepEqual([t.percent.value, t.percent.source], [40, 'typed'], 'Painting is not billed yet: the typed 40% stays');
  t = await ok(await set(paint, { percentComplete: '' })); assert.deepEqual([t.percent.value, t.percent.source], [0, 'payapp']);
  // typed after the application: the office's number is used again, until the next application is submitted
  t = await ok(await set(dry, { percentComplete: 50 })); assert.deepEqual([t.percent.value, t.percent.source, t.projected], [50, 'typed', 60]);
  // an application older than the typed value stays out, whatever its number
  await q(`UPDATE project_trades SET percent_complete_at = now() - interval '2 days' WHERE id=$1`, [dry]); assert.equal((await trade(dry)).percent.source, 'payapp');
  await q(`UPDATE project_trades SET percent_complete_at = now() WHERE id=$1`, [dry]);
  t = await ok(await set(dry, { percentComplete: '' })); assert.deepEqual([t.typedPercent, t.percent.source, t.percent.value], [null, 'payapp', 37.5]);   // cleared: back to the application
  assert.equal((await q('SELECT percent_complete_at, percent_complete_by FROM project_trades WHERE id=$1', [dry]))[0].percent_complete_at, null);
});

test('alerts: 80%, 100% and projected over, once each to the owner and the project managers on the project; a higher budget re-arms them', async () => {
  const p = await job('Maple Court Buildout'); await q('INSERT INTO project_members SELECT $1, id FROM app_users WHERE email=$2', [p.id, 'pm@x.net']);
  const at = (ptId) => trade(ptId, p.id), put = (ptId, b) => set(ptId, b, p.id), like = '%Maple Court Buildout%';
  // no budget: hours alone never raise anything
  await work(ann, p.dry, 70, p.id); assert.deepEqual(await lb.budgetAlerts(), { raised: 0 }); assert.equal((await alerts(like)).length, 0);
  await ok(await put(p.dry, { budgetHours: 100 })); assert.equal((await at(p.dry)).level, 'ok');
  assert.deepEqual(await lb.budgetAlerts(), { raised: 0 }, '70% of the budget: nothing yet');
  await work(ann, p.dry, 12, p.id);   // 82 of 100
  assert.deepEqual(await lb.budgetAlerts(), { raised: 1 });
  let got = await alerts(like);
  assert.deepEqual(got.map((n) => [n.email, n.title, n.link, n.kind]), ['owner@x.net', 'pm@x.net'].map((e) => [e, 'Labor at 80% of budget: Maple Court Buildout · Drywall', `#/projects/${p.id}/labor`, 'labor_budget']));
  assert.match(got[0].body, /^Drywall: 82 of 100 budget hours worked \(82%\)\. 18 hours left\. Open the project's Labor tab\.$/);
  // run again, and twice at the same moment: nobody is told twice
  assert.deepEqual(await lb.budgetAlerts(), { raised: 0 }); await Promise.all([lb.budgetAlerts(), lb.budgetAlerts()]); assert.equal((await alerts(like)).length, 2);
  let mail = await mails(like); assert.deepEqual(mail.map((m) => [m.to_email, m.subject]), ['owner@x.net', 'pm@x.net'].map((e) => [e, 'Labor at 80% of budget: Maple Court Buildout · Drywall']));
  assert.match(mail[0].body, /Project: Maple Court Buildout\nDrywall: 82 of 100 budget hours worked \(82%\)\. 18 hours left\./); assert.doesNotMatch(mail.map((m) => m.body).join(), /\$|\brate\b|\bcost\b|\bpay\b/i);
  // 100%
  await work(ann, p.dry, 23, p.id);   // 105 of 100
  assert.deepEqual(await lb.budgetAlerts(), { raised: 1 }); got = await alerts('Labor budget used up%');
  assert.deepEqual(got.map((n) => n.email), ['owner@x.net', 'pm@x.net']); assert.match(got[0].body, /^Drywall: 105 of 100 budget hours worked \(105%\)\. 5 hours over the budget\./);
  assert.deepEqual(await lb.budgetAlerts(), { raised: 0 });
  // hours corrected down below the line and back up: still told only once
  const [e] = await q(`SELECT id, work_date FROM time_entries WHERE employee_id=$1 AND project_id=$2 AND total_hours=10 ORDER BY work_date LIMIT 1`, [ann.id, p.id]);
  const lines = (id, h) => call('PUT', `/api/time/entries/${id}`, { totalHours: h, date: e.work_date, lunchHours: 0, lines: [{ projectTradeId: p.dry, hours: h }] }, office);
  await ok(await lines(e.id, 1)); assert.equal((await at(p.dry)).worked, 96); assert.deepEqual(await lb.budgetAlerts(), { raised: 0 });
  await ok(await lines(e.id, 10)); assert.deepEqual(await lb.budgetAlerts(), { raised: 0 }); assert.equal((await alerts(like)).length, 4);
  // an approved change order raises the budget to 150: back under both lines, so both alerts are armed again
  await ok(await call('POST', `/api/projects/${p.id}/change-orders`, { number: 'CO 1', description: 'More walls', projectTradeId: p.dry, status: 'Approved', approvedDate: '2026-12-03', amount: 2000, addedHours: 50 }, office));
  const armed = async () => (await q('SELECT kind, active FROM labor_budget_alerts WHERE project_trade_id=$1 ORDER BY kind', [p.dry])).map((r) => [r.kind, r.active]);
  assert.deepEqual(await armed(), [['100', false], ['80', false]], 'armed again right when the change order is saved, not only at the next check');
  let t = await at(p.dry); assert.deepEqual([t.budget, t.percentUsed, t.level], [150, 70, 'ok']); assert.deepEqual(await lb.budgetAlerts(), { raised: 0 });
  assert.deepEqual((await q('SELECT kind, active FROM labor_budget_alerts WHERE project_trade_id=$1 ORDER BY kind', [p.dry])).map((r) => [r.kind, r.active]), [['100', false], ['80', false]]);
  // straight past 100% of the new budget in one step: only the 100% alert is sent, the 80% one is marked as raised with it
  await work(ann, p.dry, 50, p.id);   // 155 of 150
  assert.deepEqual(await lb.budgetAlerts(), { raised: 1 }); assert.deepEqual(await lb.budgetAlerts(), { raised: 0 });
  got = await alerts(like); assert.equal(got.length, 6); assert.deepEqual(got.slice(4).map((n) => [n.email, n.title]), ['owner@x.net', 'pm@x.net'].map((x) => [x, 'Labor budget used up: Maple Court Buildout · Drywall']));
  assert.deepEqual((await q('SELECT kind, active, round, budget_hours FROM labor_budget_alerts WHERE project_trade_id=$1 ORDER BY kind', [p.dry])).map((r) => [r.kind, r.active, r.round, Number(r.budget_hours)]), [['100', true, 2, 150], ['80', true, 2, 150]]);
  // projected: Painting has 30 of 100 hours at 20% complete, so 150 hours at finish, 50% over
  await ok(await put(p.paint, { budgetHours: 100 })); await work(ann, p.paint, 30, p.id); await ok(await put(p.paint, { percentComplete: 28 }));
  assert.deepEqual(await lb.budgetAlerts(), { raised: 0 }, '107 projected hours is within 10% of the budget');
  await ok(await put(p.paint, { percentComplete: 20 })); assert.deepEqual(await lb.budgetAlerts(), { raised: 1 }); assert.deepEqual(await lb.budgetAlerts(), { raised: 0 });
  got = await alerts('Labor projected%'); assert.deepEqual(got.map((n) => [n.email, n.title]), ['owner@x.net', 'pm@x.net'].map((x) => [x, 'Labor projected 50% over budget: Maple Court Buildout · Painting']));
  assert.match(got[0].body, /^Painting: 30 hours worked at 20% complete \(from the percent typed on \d{4}-\d\d-\d\d\) projects 150 hours at finish, 50 over the budget of 100\./);
  // nobody else was told: not the office, not a project manager who is not on the project
  assert.deepEqual([...new Set((await alerts('Labor%')).map((n) => n.email))].sort(), ['owner@x.net', 'pm@x.net']);
  assert.equal((await mails('Labor%')).length, (await alerts('Labor%')).length, 'one email for each alert');
  // the total line: Drywall is 5 hours over, Painting has 70 left; the count of trades over keeps the overrun from being hidden
  const o = await ok(await call('GET', budget(p.id), null, pm)); assert.deepEqual([o.totals.budget, o.totals.workedOnBudget, o.totals.tradesOver], [250, 185, 1]);
  assert.equal((await ok(await call('GET', budget(), null, pm))).totals.tradesOver, 0);
});

test('alerts: a budget raised while the trade is over it is armed again at once, so hours posted before the next check still raise the alert for the new budget', async () => {
  const p = await job('Poplar Square Shell'), like = '%Poplar Square Shell%', rows = async () => (await q('SELECT kind, active FROM labor_budget_alerts WHERE project_trade_id=$1 ORDER BY kind', [p.dry])).map((r) => [r.kind, r.active]);
  await ok(await set(p.dry, { budgetHours: 100 }, p.id)); await work(ann, p.dry, 105, p.id);
  assert.deepEqual(await lb.budgetAlerts(), { raised: 1 }); assert.deepEqual(await rows(), [['100', true], ['80', true]]);
  // the office raises the budget to 120: 105 hours are under the new 100% line (and still past the new 80% line)
  await ok(await set(p.dry, { budgetHours: 120 }, p.id)); assert.deepEqual(await rows(), [['100', false], ['80', true]]);
  await work(ann, p.dry, 16, p.id);   // 121 of 120, all before the next check
  assert.deepEqual(await lb.budgetAlerts(), { raised: 1 }); assert.deepEqual(await lb.budgetAlerts(), { raised: 0 });
  assert.deepEqual((await alerts(like)).map((n) => n.title), ['Labor budget used up: Poplar Square Shell · Drywall', 'Labor budget used up: Poplar Square Shell · Drywall']);
  assert.match((await alerts(like))[1].body, /^Drywall: 121 of 120 budget hours worked/);
  // a budget typed lower, or the same, arms nothing
  await ok(await set(p.dry, { budgetHours: 110 }, p.id)); assert.deepEqual(await rows(), [['100', true], ['80', true]]); assert.deepEqual(await lb.budgetAlerts(), { raised: 0 });
  // just past the projected line: 110.01 projected hours of 100 reads 10% once rounded, so the alert says more than 10%
  await ok(await set(p.paint, { budgetHours: 100 }, p.id)); await work(ann, p.paint, 30, p.id); await ok(await set(p.paint, { percentComplete: 27.27 }, p.id));
  assert.deepEqual(await lb.budgetAlerts(), { raised: 1 }); assert.equal((await alerts('Labor projected%Poplar%'))[0].title, 'Labor projected more than 10% over budget: Poplar Square Shell · Painting');
});

test('a deleted project takes no Budget Hours or Percent Complete: the write is refused and nothing is saved', async () => {
  const p = await job('Spruce Hall Annex'); await ok(await call('POST', `/api/projects/${p.id}/delete`, { confirmName: 'Spruce Hall Annex' }, owner));
  refused(await set(p.dry, { budgetHours: 50, percentComplete: 20 }, p.id), 404, /not found/i); refused(await call('PUT', `${budget(p.id)}/${p.dry}`, { budgetHours: 50 }, owner), 404);
  refused(await call('PUT', `${budget(p.id)}/${p.dry}`, { budgetHours: 50 }, pm), 403);   // still the role first
  assert.deepEqual((await q('SELECT budget_hours, percent_complete FROM project_trades WHERE id=$1', [p.dry]))[0], { budget_hours: null, percent_complete: null });
});

test('alerts: nothing for an inactive project, and a project manager whose Projects area is switched off is not told', async () => {
  const p = await job('Willow Park Suite 2'); await q('INSERT INTO project_members SELECT $1, id FROM app_users WHERE email = ANY($2::text[])', [p.id, ['pm@x.net', 'pmother@x.net']]);
  await ok(await set(p.dry, { budgetHours: 10 }, p.id)); await work(ann, p.dry, 9, p.id);
  await ok(await call('PUT', `/api/projects/${p.id}`, { active: false }, office)); assert.deepEqual(await lb.budgetAlerts(), { raised: 0 });
  await ok(await call('PUT', `/api/projects/${p.id}`, { active: true }, office));
  const [{ id: uid }] = await q(`SELECT id FROM app_users WHERE email='pmother@x.net'`); await ok(await call('PUT', `/api/admin/users/${uid}`, { access: { areas: ['reports'] } }, owner));
  assert.deepEqual(await lb.budgetAlerts(), { raised: 1 });
  assert.deepEqual((await alerts('%Willow Park Suite 2%')).map((n) => n.email), ['owner@x.net', 'pm@x.net']);
});
