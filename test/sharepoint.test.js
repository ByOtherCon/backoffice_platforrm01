import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
process.env.ANTHROPIC_API_KEY = 'test-key';
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const SP = await import('../server/sharepoint.js');
const ai = await import('../server/ai.js');
const addr = await import('../server/address.js');
const folders = await import('../server/folders.js');
const { todayEastern, shift } = await import('../src/lib/estimating.ts');
const today = todayEastern(), YEAR = today.slice(0, 4);

// ---- a small in-memory stand-in for Microsoft Graph: one site, one library, folders and files
let nodes, seq, graphDown, uploads;
const reset = () => { nodes = new Map([['root', { id: 'root', name: '', parent: null, folder: true }]]); seq = 0; graphDown = false; uploads = {}; };
const pathOf = (n) => (n.parent ? [...pathOf(nodes.get(n.parent)), n.name] : []);
const item = (n) => ({ id: n.id, name: n.name, webUrl: 'https://byother.sharepoint.com/sites/ByOther/Shared Documents/' + pathOf(n).map(encodeURIComponent).join('/'), size: n.size ?? 0, lastModifiedDateTime: n.mtime, ...(n.folder ? { folder: {} } : { file: { hashes: { quickXorHash: n.hash ?? 'q' + (n.size ?? 0) } } }), ...(n.parent ? { parentReference: { path: '/drives/drv1/root:' + pathOf(nodes.get(n.parent)).map((x) => '/' + encodeURIComponent(x)).join('') } } : {}) });
const kids = (id) => [...nodes.values()].filter((n) => n.parent === id);
const T0 = Date.now();
const add = (parent, name, folder = true, extra = {}) => { const n = { id: 'i' + ++seq, name, parent, folder, mtime: new Date(T0 + seq * 1000).toISOString(), ...extra }; nodes.set(n.id, n); return n; };   // each new item is a second newer than the last
// a file saved where its name is taken, as SharePoint does it
const putFile = (parent, name, how, extra) => {
  const there = kids(parent).find((n) => !n.folder && n.name.toLowerCase() === name.toLowerCase());
  if (!there) return add(parent, name, false, extra);
  if (how === 'fail') return null;
  if (how === 'replace') { Object.assign(there, extra, { mtime: new Date(T0 + ++seq * 1000).toISOString(), versions: (there.versions || 1) + 1 }); return there; }
  const dot = name.lastIndexOf('.'), stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : ''; let i = 1; while (kids(parent).some((n) => n.name.toLowerCase() === `${stem} ${i}${ext}`.toLowerCase())) i++;
  return add(parent, `${stem} ${i}${ext}`, false, extra);
};
const drop = (id) => { for (const k of kids(id)) drop(k.id); nodes.delete(id); };
const res = (body, status = 200) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => body });
const graph = async (url, init = {}) => {
  const u = new URL(url), p = decodeURIComponent(u.pathname + (u.hostname === 'graph.microsoft.com' ? '' : '')), m = init.method || 'GET';
  if (u.hostname === 'login.microsoftonline.com') return res({ access_token: 'tok', expires_in: 3600 });
  if (u.hostname === 'upload.fake') { const part = Buffer.from(init.body), range = init.headers['content-range'].match(/bytes (\d+)-(\d+)\/(\d+)/); uploads[u.pathname] = [...(uploads[u.pathname] || []), part]; const done = Number(range[2]) + 1 === Number(range[3]); if (!done) return res({}, 202); const n = putFile(uploads.parent[u.pathname], uploads.name[u.pathname], uploads.how?.[u.pathname] || 'rename', { size: Buffer.concat(uploads[u.pathname]).length }); return n ? res(item(n), 201) : res({ error: { code: 'nameAlreadyExists' } }, 409); }
  if (graphDown) return res({ error: { code: 'serviceNotAvailable' } }, 500);
  const base = '/v1.0'; if (!p.startsWith(base)) return res({}, 404); const r = p.slice(base.length);
  let g;
  if ((g = r.match(/^\/sites\/([^/:]+):(.+)$/))) return /^\/sites\/ByOther$/i.test(g[2]) ? res({ id: 'site1' }) : res({}, 404);
  if (r === '/sites') return res({ value: [{ webUrl: 'https://byother.sharepoint.com/sites/ByOther' }, { webUrl: 'https://byother-my.sharepoint.com/personal/x' }] });
  if (r === '/sites/site1/drives') return res({ value: [{ id: 'drv1', name: 'Documents' }] });
  if (r === '/drives/drv1/root') return res({ name: 'Documents', webUrl: 'https://byother.sharepoint.com/sites/ByOther/Shared Documents' });
  if ((g = r.match(/^\/drives\/drv1\/(root|items\/([^/]+))\/children$/))) { const id = g[2] || 'root';
    if (m === 'GET') return res({ value: kids(id).map(item) });
    const b = JSON.parse(init.body); if (kids(id).some((n) => n.name.toLowerCase() === b.name.toLowerCase())) return res({ error: { code: 'nameAlreadyExists' } }, 409); return res(item(add(id, b.name)), 201); }
  if ((g = r.match(/^\/drives\/drv1\/items\/([^/]+):\/(.+):\/children$/)) && m === 'GET') { let cur = nodes.get(g[1]); for (const seg of g[2].split('/')) cur = cur && kids(cur.id).find((n) => n.name === seg); return cur ? res({ value: kids(cur.id).map(item) }) : res({}, 404); }
  if ((g = r.match(/^\/drives\/drv1\/items\/([^/]+)\/copy$/)) && m === 'POST') { const src = nodes.get(g[1]), to = JSON.parse(init.body).parentReference.id; if (!src || !nodes.get(to)) return res({}, 404); if (kids(to).some((n) => n.name.toLowerCase() === src.name.toLowerCase())) return res({ error: { code: 'nameAlreadyExists' } }, 409); const dup = (n, parent) => { const c = add(parent, n.name, n.folder, { size: n.size, bytes: n.bytes }); for (const k of kids(n.id)) dup(k, c.id); }; dup(src, to); return res({}, 202); }
  if ((g = r.match(/^\/drives\/drv1\/items\/([^/]+)$/)) && m === 'DELETE') { if (!nodes.get(g[1])) return res({}, 404); drop(g[1]); return res({}, 204); }
  if ((g = r.match(/^\/drives\/drv1\/items\/([^/]+)$/)) && m === 'PATCH') { const n = nodes.get(g[1]); if (!n) return res({}, 404); n.name = JSON.parse(init.body).name; return res(item(n)); }
  if ((g = r.match(/^\/drives\/drv1\/items\/([^/]+):\/(.+):\/content$/)) && m === 'PUT') { const n = putFile(g[1], g[2], u.searchParams.get('@microsoft.graph.conflictBehavior') || 'replace', { size: init.body.length, text: Buffer.from(init.body).toString('latin1').slice(0, 20), bytes: init.body.length < 2e6 ? Buffer.from(init.body) : null }); return n ? res(item(n), 201) : res({ error: { code: 'nameAlreadyExists' } }, 409); }
  // a file by its name in a folder
  if ((g = r.match(/^\/drives\/drv1\/items\/([^/:]+):\/([^:]+)$/)) && m === 'GET') { const n = kids(g[1]).find((k) => k.name.toLowerCase() === g[2].toLowerCase()); return n ? res(item(n)) : res({}, 404); }
  // reading a file back: its details, then its bytes
  if ((g = r.match(/^\/drives\/drv1\/items\/([^/]+)\/content$/)) && m === 'GET') { const n = nodes.get(g[1]); if (n?.unreadable) return res({ error: { code: 'serviceNotAvailable' } }, 503); if (!n?.bytes) return res({}, 404); return { ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => n.bytes.buffer.slice(n.bytes.byteOffset, n.bytes.byteOffset + n.bytes.length) }; }
  if ((g = r.match(/^\/drives\/drv1\/items\/([^/]+)$/)) && m === 'GET') { const n = nodes.get(g[1]); if (!n) return res({}, 404); return res(item(n)); }
  if ((g = r.match(/^\/drives\/drv1\/items\/([^/]+):\/(.+):\/createUploadSession$/))) { const key = '/' + (++seq); uploads.parent = { ...(uploads.parent || {}), [key]: g[1] }; uploads.name = { ...(uploads.name || {}), [key]: g[2] }; uploads.how = { ...(uploads.how || {}), [key]: JSON.parse(init.body || '{}').item?.['@microsoft.graph.conflictBehavior'] || 'rename' }; return res({ uploadUrl: 'https://upload.fake' + key }); }
  // a web address looked up through /shares/u!<base64url>/driveItem
  if ((g = r.match(/^\/shares\/u!([^/]+)\/driveItem$/)) && m === 'GET') { const want = Buffer.from(g[1], 'base64url').toString(); const n = [...nodes.values()].find((x) => x.parent && item(x).webUrl === want); return n ? res(item(n)) : res({}, 404); }
  return res({ error: { code: 'notFound' } }, 404);
};
const tree = () => { const out = []; const walk = (id, depth) => { for (const n of kids(id).sort((a, b) => a.name.localeCompare(b.name))) { out.push('  '.repeat(depth) + n.name + (n.folder ? '/' : '')); if (n.folder) walk(n.id, depth + 1); } }; walk('root', 0); return out; };
const find = (...segs) => { let cur = 'root'; for (const s of segs) { const n = kids(cur).find((x) => x.name === s); if (!n) return null; cur = n.id; } return nodes.get(cur); };

let base, owner, est, pm, estId, tDemo;
const addrOk = async (street, city, zip) => { const r = (await call('POST', '/api/address/verify', { street, city, state: 'FL', zip, kind: 'project' }, est)).body; return { ...r.address, token: r.token }; };
before(async () => {
  reset(); SP.setGraphFetch(graph); SP.resetCache();
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, r] of [['owner@x.net', 'Super Admin'], ['est@x.net', 'Estimator'], ['pm@x.net', 'Project Manager']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4)', [e, e.split('@')[0], r, h]);
  addr.setAddressFetch(async (url) => { const u = new URL(url), c = (k) => u.searchParams.get(k); return { ok: true, json: async () => ({ result: { addressMatches: [{ addressComponents: { city: c('city'), state: c('state'), zip: c('zip') } }] } }) }; });
  ai.setFetch(async () => ({ ok: true, json: async () => ({ content: [{ type: 'tool_use', name: 'record_proposal', input: { trades: [{ trade: 'Demolition', amount: 5000 }], total: 5000, warnings: [] } }], usage: { input_tokens: 10, output_tokens: 5 } }) }));
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
});
after(async () => { server.close(); await pool.end(); });
async function call(method, path, body, cookie, raw) {
  const r = await fetch(base + path, { method, headers: { ...(body && !raw ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(raw ? { 'x-file-name': raw } : {}) }, body: body ? (raw ? body : JSON.stringify(body)) : undefined });
  const t = await r.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: r.status, body: b };
}
const login = async (email) => { const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) }); return r.headers.get('set-cookie').split(';')[0]; };
const mk = async (o = {}) => (await call('POST', '/api/opportunities', { name: 'Wingstop', client: 'Wingstop', gc: 'CW Hayes Construction', addr: await addrOk('1200 13th St', 'St Cloud', '34769'), sourceType: 'PlanHub', estimatorId: estId, due: shift(today, 7), type: 'Restaurant', ...o }, est)).body.id;
const opp = async (id) => (await call('GET', `/api/opportunities/${id}`, null, est)).body;
let pdfN = 0; const mkPdf = () => Buffer.from('%PDF-1.4\n% sample ' + (++pdfN) + '\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');

test('without Microsoft settings nothing breaks, and the folder button explains what is missing', async () => {
  owner = await login('owner@x.net'); est = await login('est@x.net'); pm = await login('pm@x.net'); estId = (await q(`SELECT id FROM app_users WHERE email='est@x.net'`))[0].id;
  tDemo = (await call('POST', '/api/admin/trades', { name: 'Demolition' }, owner)).body.id;
  const a = await mk({ name: 'Early lead' }); assert.equal((await call('POST', `/api/opportunities/${a}/status`, { status: 'Accepted' }, est)).status, 200);   // accepting works without SharePoint
  const f = await call('POST', `/api/opportunities/${a}/folder`, {}, est); assert.equal(f.status, 503); assert.match(f.body.error, /SharePoint is not connected/);
  assert.deepEqual((await call('GET', '/api/sharepoint/status', null, est)).body, { configured: false });
  Object.assign(process.env, { MS_TENANT_ID: 't', MS_CLIENT_ID: 'c', MS_CLIENT_SECRET: 's', MS_SITE_URL: 'https://byother.sharepoint.com/sites/ByOther' }); SP.resetCache();
});

test('status check: anyone on the team sees whether it is set up; only the owner can run the live test', async () => {
  assert.deepEqual((await call('GET', '/api/sharepoint/status', null, est)).body, { configured: true });
  assert.equal((await call('GET', '/api/sharepoint/status', null, pm)).status, 403);
  const t = (await call('GET', '/api/sharepoint/status?test=1', null, owner)).body; assert.deepEqual([t.configured, t.connected, t.library, t.root], [true, true, 'Documents', 'ByOther']);
  graphDown = true; SP.resetCache(); const bad = (await call('GET', '/api/sharepoint/status?test=1', null, owner)).body; assert.equal(bad.connected, false); assert.match(bad.error, /SharePoint answered with an error/); graphDown = false; SP.resetCache();
});

test('a messy or wrong MS_SITE_URL is cleaned up, or explained with the sites the app can see', async () => {
  assert.deepEqual(SP.siteParts('https://byother.sharepoint.com/sites/ByOther/Shared%20Documents/Forms/AllItems.aspx?id=%2Fx'), { host: 'byother.sharepoint.com', path: '/sites/ByOther', personal: false });
  assert.deepEqual(SP.siteParts('https://byothercon.sharepoint.com/:u:/r/sites/ByOtherProjects/SitePages/CollabHome.aspx?d=w8&csf=1&web=2&share=abc&e=o9'), { host: 'byothercon.sharepoint.com', path: '/sites/ByOtherProjects', personal: false });   // a pasted share link
  assert.deepEqual(SP.siteParts('byother.sharepoint.com'), { host: 'byother.sharepoint.com', path: '', personal: false }); assert.equal(SP.siteParts('https://x-my.sharepoint.com/personal/a_b').personal, true); assert.equal(SP.siteParts('not a url at all'), null);
  const check = async (url) => { process.env.MS_SITE_URL = url; SP.resetCache(); return (await call('GET', '/api/sharepoint/status?test=1', null, owner)).body; };
  assert.equal((await check('https://byother.sharepoint.com/sites/ByOther/Shared%20Documents/Forms/AllItems.aspx?id=%2Fsites%2FByOther')).connected, true);
  const wrong = await check('https://byother.sharepoint.com/sites/Wrong'); assert.equal(wrong.connected, false);
  assert.match(wrong.error, /no site at byother\.sharepoint\.com\/sites\/Wrong/); assert.match(wrong.error, /Sites this app can see: https:\/\/byother\.sharepoint\.com\/sites\/ByOther\./); assert.doesNotMatch(wrong.error, /-my\./);
  assert.match((await check('https://byother-my.sharepoint.com/personal/ben_byother_net')).error, /personal OneDrive/);
  assert.match((await check('hello world')).error, /is not a web address/);
  await check('https://byother.sharepoint.com/sites/ByOther'); SP.resetCache();
});

test('accepting creates ByOther / year / GC / P-code folder with the numbered sub-folders, and links it', async () => {
  const id = await mk(); const r = await call('POST', `/api/opportunities/${id}/status`, { status: 'Accepted' }, est); assert.equal(r.status, 200);
  const o = await opp(id); const pid = o.proposalId, name = `${pid}_Wingstop_St Cloud`;
  assert.ok(pid.startsWith('P'), pid); assert.equal(o.spPath, `ByOther/${YEAR}/CW Hayes Construction/${name}`); assert.match(o.folderUrl, /^https:\/\/byother\.sharepoint\.com\//); assert.equal(r.body.folderUrl, o.folderUrl);
  assert.deepEqual(kids(find('ByOther', YEAR, 'CW Hayes Construction', name).id).map((n) => n.name).sort(), ['01. DL', '02. Proposal', '03. Change Orders', '04. Documents', '05. Material & Equipment Specs']);
  assert.ok(o.notes.some((n) => /Created the SharePoint folder ByOther \/ \d{4} \/ CW Hayes Construction/.test(n.body)));
  assert.equal((await call('POST', `/api/opportunities/${id}/folder`, {}, est)).status, 200); assert.equal(kids(find('ByOther', YEAR, 'CW Hayes Construction').id).length, 1);   // pressing it again changes nothing
});

test('an existing GC folder (any capitalisation) and a hand-made project folder are reused, never duplicated', async () => {
  const gc = add(find('ByOther', YEAR).id, 'Epic Construction Services, LLC'); const hand = add(gc.id, 'Dollar Tree - 11636_Palm Bay');
  const id = await mk({ name: 'Dollar Tree - 11636', gc: 'EPIC construction services LLC', addr: await addrOk('5 Main St', 'Palm Bay', '32905') });
  await call('POST', `/api/opportunities/${id}/status`, { status: 'Accepted' }, est); const o = await opp(id);
  assert.equal(kids(find('ByOther', YEAR).id).filter((n) => /epic/i.test(n.name)).length, 1); assert.equal(o.spPath, `ByOther/${YEAR}/Epic Construction Services, LLC/Dollar Tree - 11636_Palm Bay`);
  assert.equal(kids(gc.id).length, 1); assert.equal(kids(hand.id).length, 5);                                                         // the old folder got the numbered sub-folders it lacked
  assert.ok((await opp(id)).notes.some((n) => /Linked the existing SharePoint folder/.test(n.body)));
});

test('Reviewing makes the folder before there is a P number; Accepting renames that same folder', async () => {
  const id = await mk({ name: 'Old Navy Refresh', gc: 'Weekes Construction', addr: await addrOk('9 Plaza Dr', 'Tampa', '33625') });
  await call('POST', `/api/opportunities/${id}/status`, { status: 'Reviewing' }, est); let o = await opp(id); assert.equal(o.proposalId, null); assert.equal(o.spPath, `ByOther/${YEAR}/Weekes Construction/Old Navy Refresh_Tampa`);
  const itemId = (await q('SELECT sp_item_id FROM opportunities WHERE id=$1', [id]))[0].sp_item_id;
  await call('POST', `/api/opportunities/${id}/status`, { status: 'Accepted' }, est); o = await opp(id);
  assert.equal((await q('SELECT sp_item_id FROM opportunities WHERE id=$1', [id]))[0].sp_item_id, itemId); assert.equal(o.spPath, `ByOther/${YEAR}/Weekes Construction/${o.proposalId}_Old Navy Refresh_Tampa`);
  assert.equal(kids(find('ByOther', YEAR, 'Weekes Construction').id).length, 1); assert.ok(o.notes.some((n) => /SharePoint folder renamed to P\d+_Old Navy Refresh_Tampa/.test(n.body)));
});

let wing, wingCode;
test('the proposal PDF is saved in the app and copied into 02. Proposal; a SharePoint outage only adds a note', async () => {
  wing = await mk({ name: 'Wingstop 2', gc: 'Hayes GC', addr: await addrOk('7 Elm St', 'Orlando', '32801'), due: shift(today, 9) }); await call('POST', `/api/opportunities/${wing}/status`, { status: 'Accepted' }, est);
  const up = await call('POST', `/api/opportunities/${wing}/files?kind=Proposal`, mkPdf(), est, 'Proposal v1.pdf'); assert.deepEqual([up.status, up.body.sharepoint], [200, true]);
  const o = await opp(wing); wingCode = o.proposalId; const folder = find('ByOther', YEAR, 'Hayes GC', `${wingCode}_Wingstop 2_Orlando`); const f = find('ByOther', YEAR, 'Hayes GC', `${wingCode}_Wingstop 2_Orlando`, '02. Proposal', 'Proposal v1.pdf'); assert.ok(folder && f); assert.equal(f.size, mkPdf().length);
  assert.ok((await q('SELECT sp_url FROM opportunity_files WHERE opportunity_id=$1', [wing]))[0].sp_url.startsWith('https://byother.sharepoint.com/'));
  graphDown = true; const down = await call('POST', `/api/opportunities/${wing}/files?kind=Submittal`, mkPdf(), est, 'notes.pdf'); graphDown = false;
  assert.deepEqual([down.status, down.body.sharepoint], [200, false]); assert.equal((await opp(wing)).files.length, 2); assert.ok((await opp(wing)).notes.some((n) => /Saved in the app, but not copied to SharePoint/.test(n.body)));
  const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(9 * 1024 * 1024, 65)]);                                              // a large file goes up in pieces
  assert.equal((await call('POST', `/api/opportunities/${wing}/files?kind=Submittal`, big, est, 'Big plans.pdf')).body.sharepoint, true); assert.equal(find('ByOther', YEAR, 'Hayes GC', `${wingCode}_Wingstop 2_Orlando`, '02. Proposal', 'Big plans.pdf').size, big.length);
});

test('awarding turns P into C on the folder and the project; later documents carry the C code and land in the right folder', async () => {
  const f = (await call('POST', `/api/opportunities/${wing}/files?kind=Proposal`, mkPdf(), est, 'Final.pdf')).body.fileId;
  assert.equal((await call('POST', `/api/opportunities/${wing}/submissions`, { fileId: f, date: today, method: 'Email', prices: [{ tradeId: tDemo, amount: 5000 }] }, est)).status, 200);
  const r = await call('POST', `/api/opportunities/${wing}/status`, { status: 'Awarded' }, est); assert.equal(r.status, 200); const code = 'C' + wingCode.slice(1);
  assert.equal(r.body.refCode, code); assert.match(r.body.folderUrl, /byother\.sharepoint\.com/);
  assert.ok(find('ByOther', YEAR, 'Hayes GC', `${code}_Wingstop 2_Orlando`)); assert.equal(find('ByOther', YEAR, 'Hayes GC', `${wingCode}_Wingstop 2_Orlando`), null);
  const p = (await call('GET', `/api/projects/${r.body.projectId}`, null, owner)).body.project; assert.deepEqual([p.refCode, p.proposalId, p.spPath], [code, wingCode, `ByOther/${YEAR}/Hayes GC/${code}_Wingstop 2_Orlando`]); assert.match(p.folderUrl, /byother\.sharepoint\.com/);
  assert.ok((await opp(wing)).notes.some((n) => /renamed to C\d+.*P became C/.test(n.body)));
  // documents added to the project from now on: named with the contract code, filed by kind
  const doc = async (category, name) => call('POST', `/api/documents/upload?category=${encodeURIComponent(category)}&projectId=${r.body.projectId}`, mkPdf(), owner, name);
  assert.equal((await doc('Contract', 'Subcontract.pdf')).status, 200); assert.equal((await doc('Approved CO', 'CO 1.pdf')).status, 200); assert.equal((await doc('Plans', 'A1.pdf')).status, 200);
  const root = ['ByOther', YEAR, 'Hayes GC', `${code}_Wingstop 2_Orlando`];
  assert.ok(find(...root, '04. Documents', `${code} - Subcontract.pdf`)); assert.ok(find(...root, '03. Change Orders', `${code} - CO 1.pdf`)); assert.ok(find(...root, '01. DL', `${code} - A1.pdf`));
  assert.equal((await q(`SELECT ref_code FROM documents WHERE name='Subcontract.pdf'`))[0].ref_code, code);
});

test('a project that did not come from an estimate gets its own folder on request', async () => {
  const gc = (await call('POST', '/api/admin/gcs', { name: 'Direct GC' }, owner)).body.id;
  const pid = (await call('POST', '/api/projects', { name: 'Direct job', gcId: gc, client: 'C', address: 'A', trades: [{ tradeId: tDemo, amount: 1000 }] }, owner)).body.id;
  const f = await call('POST', `/api/projects/${pid}/folder`, {}, owner); assert.equal(f.status, 200); assert.ok(find('ByOther', YEAR, 'Direct GC', 'Direct job')); assert.equal((await call('POST', `/api/projects/${pid}/folder`, {}, pm)).status, 403);
});

test('the GC list fills itself from the GC folders already in the year folder: new ones only, nothing removed, run again and nothing changes', async () => {
  const year = find('ByOther', YEAR).id;
  for (const n of ['Sachse Construction', 'axxys construction group', 'S.A Casey Construction, Inc', '_old stuff', '00. Proposal Kit', '05. Administration', '2026 Regions Bank Docs']) add(year, n);
  await q(`INSERT INTO gcs(name) VALUES ('Axxys Construction Group')`); await q(`INSERT INTO gcs(name, archived) VALUES ('Archived GC', true)`);
  const before = (await q('SELECT count(*)::int n FROM gcs'))[0].n; const r = await folders.syncGcs();
  const names = (await q('SELECT name, archived FROM gcs ORDER BY name')).map((g) => g.name);
  assert.ok(names.includes('Sachse Construction') && names.includes('S.A Casey Construction, Inc')); assert.ok(!names.includes('axxys construction group'));   // same GC, different capitalisation: not added twice
  assert.ok(!names.includes('_old stuff') && !names.includes('00. Proposal Kit') && !names.includes('05. Administration') && !names.includes('2026 Regions Bank Docs'));   // office folders are not GCs
   assert.equal((await q(`SELECT archived FROM gcs WHERE name='Archived GC'`))[0].archived, true);              // nothing re-activated or removed
  assert.ok(r.added >= 2); const after = (await q('SELECT count(*)::int n FROM gcs'))[0].n; assert.equal(after, before + r.added);
  assert.deepEqual(await folders.syncGcs(), { added: 0, found: r.found });                                                                              // run again: nothing new
  const known = (await call('GET', '/api/gcs/known', null, est)).body.map((g) => g.name); assert.ok(known.includes('Sachse Construction'));             // and the opportunity form's GC list offers them
});

test('Upload plans: a zip is streamed to disk, filed with the opportunity, copied to 01. DL in the background, and the local copy is then removed', async () => {
  const id = await mk({ name: 'Plans job', gc: 'Plans GC', addr: await addrOk('11 Plan St', 'Orlando', '32801') }); await call('POST', `/api/opportunities/${id}/status`, { status: 'Accepted' }, est);
  const zip = (mb) => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(mb * 1024 * 1024, 7)]); const up = (b, name, who = est) => call('POST', `/api/opportunities/${id}/plans`, b, who, name);
  assert.equal((await up(Buffer.from('MZ not a zip'), 'plans BID SET.zip')).status, 400);
  const noBid = await up(zip(0), 'plans.zip'); assert.equal(noBid.status, 400); assert.match(noBid.body.error, /only plans with BID SET in the file name are used/i);   // only the bid set is the plans
  assert.equal((await up(zip(0), 'plans.exe')).status, 400); assert.equal((await up(zip(0), 'plans BID SET.zip', pm)).status, 403); assert.equal((await up(Buffer.alloc(0), 'plans BID SET.zip')).status, 400);
  const big = zip(9); const r = await up(big, 'Plans Bid Set.zip'); assert.deepEqual([r.status, r.body.size, r.body.sharepoint], [200, big.length, true]);
  const o0 = await opp(id); assert.equal(o0.files[0].kind, 'Plans');
  // the copy runs after the answer: first the local file is released, then the "copied" note is written, so wait for both
  for (let i = 0; i < 200 && !((await q('SELECT storage_key FROM opportunity_files WHERE opportunity_id=$1', [id]))[0].storage_key === null && (await q(`SELECT 1 FROM opportunity_notes WHERE opportunity_id=$1 AND body LIKE '%copied to the 01. DL folder%'`, [id])).length); i++) await new Promise((ok) => setTimeout(ok, 50));
  const row = (await q('SELECT storage_key, sp_url FROM opportunity_files WHERE opportunity_id=$1', [id]))[0]; assert.equal(row.storage_key, null); assert.match(row.sp_url, /byother\.sharepoint\.com/);
  const o = await opp(id); const code = o.proposalId; const f = find('ByOther', YEAR, 'Plans GC', `${code}_Plans job_Orlando`, '01. DL', 'Plans Bid Set.zip'); assert.ok(f); assert.equal(f.size, big.length);   // came up in pieces
  assert.deepEqual([o.files[0].local, !!o.files[0].spUrl], [false, true]); const nb = o.notes.map((n) => n.body); assert.ok(nb.some((b) => /Plans "Plans Bid Set\.zip" \(9\.0 MB\) uploaded by est\. Copying/.test(b))); assert.ok(nb.some((b) => /Plans "Plans Bid Set\.zip" copied to the 01\. DL folder/.test(b)));
  const dl = await fetch(`${base}/api/opportunity-files/${o.files[0].id}`, { headers: { cookie: est } }); assert.equal(dl.status, 404);                                       // the open link for such a file is its SharePoint link
  // when SharePoint is down the app keeps its own copy, and says so
  graphDown = true; const r2 = await up(zip(1), 'More plans BID SET.zip'); assert.equal(r2.status, 200); await new Promise((ok) => setTimeout(ok, 400)); graphDown = false;
  const kept = (await q(`SELECT storage_key FROM opportunity_files WHERE name='More plans BID SET.zip'`))[0]; assert.ok(kept.storage_key); assert.ok((await opp(id)).notes.some((n) => /Saved in the app, but not copied to SharePoint/.test(n.body)));
  const dl2 = await fetch(`${base}/api/opportunity-files/${(await opp(id)).files.find((x) => x.name === 'More plans BID SET.zip').id}`, { headers: { cookie: est } }); assert.equal(dl2.status, 200); assert.equal(dl2.headers.get('content-type'), 'application/zip');
});

test('a job bundled under several GCs has a folder under each GC once it is Accepted; plans go into all of them, each GC keeps its own proposal, and the GC that awards it gets the C folder', async () => {
  const addrB = await addrOk('55 Orange Ave', 'Orlando', '32801');
  const a = await mk({ name: 'Bundle Store', gc: 'GC Alpha', addr: addrB, due: shift(today, 9) }), b = await mk({ name: 'Bundle Store - Orlando', gc: 'GC Beta', addr: await addrOk('55 Orange Ave', 'Orlando', '32801'), due: shift(today, 9) });
  // bundled while still New: no folder anywhere; Accepting makes one under each GC
  assert.equal((await call('POST', '/api/opportunities/bundle', { primaryId: a, otherIds: [b] }, est)).status, 200); assert.equal(find('ByOther', YEAR, 'GC Alpha'), null); assert.equal(find('ByOther', YEAR, 'GC Beta'), null);
  assert.equal((await call('POST', `/api/opportunities/${a}/status`, { status: 'Accepted' }, est)).status, 200); const code = (await opp(a)).proposalId, dir = `${code}_Bundle Store_Orlando`, A = ['ByOther', YEAR, 'GC Alpha', dir], B = ['ByOther', YEAR, 'GC Beta', dir];
  assert.ok(find(...A, '02. Proposal')); assert.ok(find(...B, '02. Proposal'), 'the same folder exists under the second GC'); assert.ok((await opp(a)).notes.some((n) => /SharePoint folder for GC Beta/.test(n.body)));
  // plans: uploaded in the app they go into both folders; dropped into the main folder by hand they are copied across by the sync
  assert.equal((await call('POST', `/api/opportunities/${a}/plans`, mkPdf(), est, 'BID SET.pdf')).status, 200);
  for (let i = 0; i < 200 && !find(...B, '01. DL', 'BID SET.pdf'); i++) await new Promise((ok) => setTimeout(ok, 50));
  assert.ok(find(...A, '01. DL', 'BID SET.pdf')); assert.ok(find(...B, '01. DL', 'BID SET.pdf'));
  add(find(...A, '01. DL').id, 'Addendum 1.pdf', false, { size: 4 }); const specs = add(find(...A, '01. DL').id, 'Specs'); add(specs.id, 'Div 09.pdf', false, { size: 6 });
  let v = await syncNow(a); assert.equal(v.sync.plansCopied, 2); assert.ok(find(...B, '01. DL', 'Addendum 1.pdf')); assert.ok(find(...B, '01. DL', 'Specs', 'Div 09.pdf')); assert.ok((await opp(a)).notes.some((n) => /Plans copied to the GC Beta folder: Addendum 1\.pdf, Specs/.test(n.body)));
  // a proposal belongs to one GC: the lead's own goes into the main GC's folder only
  const up = await call('POST', `/api/opportunities/${a}/files?kind=Proposal`, mkPdf(), est, 'Bundle proposal.pdf'); assert.equal(up.status, 200);
  assert.ok(find(...A, '02. Proposal', 'Bundle proposal.pdf')); assert.equal(find(...B, '02. Proposal', 'Bundle proposal.pdf'), null);
  // one made for the other GC goes into that GC's folder only, and is listed under that GC
  const upB = await call('POST', `/api/opportunities/${a}/files?kind=Proposal&gc=${encodeURIComponent('gc beta')}`, mkPdf(), est, 'Beta price.pdf'); assert.deepEqual([upB.status, upB.body.sharepoint], [200, true]);
  assert.ok(find(...B, '02. Proposal', 'Beta price.pdf')); assert.equal(find(...A, '02. Proposal', 'Beta price.pdf'), null);
  assert.equal((await call('POST', `/api/opportunities/${a}/files?kind=Proposal&gc=Nobody`, mkPdf(), est, 'x.pdf')).status, 400);
  add(find(...B, '02. Proposal').id, 'Beta price edited.docx', false, { size: 3 });   // and its Word file, saved there by hand
  drop(find(...B, '01. DL', 'Addendum 1.pdf').id);   // taken out of the second GC's folder by hand: it is not copied there again
  v = await syncNow(a); assert.deepEqual([v.sync.pushed, v.sync.plansCopied, v.sync.failed], [0, 0, []]); assert.equal(find(...A, '02. Proposal', 'Beta price.pdf'), null); assert.equal(find(...B, '01. DL', 'Addendum 1.pdf'), null);
  assert.deepEqual([v.gc, v.latestPdf.name, v.total], ['GC Alpha', 'Bundle proposal.pdf', 1]);
  assert.deepEqual(v.gcs.map((g) => [g.gc, g.latestPdf?.name, g.latestWord?.name, g.total]), [['GC Beta', 'Beta price.pdf', 'Beta price edited.docx', 2]]); assert.match(v.gcs[0].proposalFolderUrl, /GC%20Beta\/.*\/02\.%20Proposal$/);
  folders.forgetLatestPdfs(); const lp = (await call('GET', `/api/opportunities/${a}/latest-pdfs`, null, est)).body; assert.equal(lp.perGc, true); assert.deepEqual(lp.pdfs.map((x) => [x.gc, x.name]), [['GC Alpha', 'Bundle proposal.pdf'], ['GC Beta', 'Beta price.pdf']]);
  // Beta awards it: its folder is the contract folder; Alpha keeps its own proposal, the submitted one goes with the award
  assert.equal((await call('POST', `/api/opportunities/${a}/submissions`, { fileId: upB.body.fileId, date: today, method: 'Email', prices: [{ tradeId: tDemo, amount: 5000 }] }, est)).status, 200);
  const r = await call('POST', `/api/opportunities/${a}/status`, { status: 'Awarded', awardedGc: 'GC Beta' }, est); assert.equal(r.status, 200, JSON.stringify(r.body)); const c = 'C' + code.slice(1), W = ['ByOther', YEAR, 'GC Beta', `${c}_Bundle Store_Orlando`];
  assert.ok(find(...W), 'the winner\'s folder is the contract folder'); assert.equal(find(...B), null);
  assert.ok(find(...A), 'the other GC keeps its proposal folder'); assert.equal(find('ByOther', YEAR, 'GC Alpha', `${c}_Bundle Store_Orlando`), null);
  const p = (await call('GET', `/api/projects/${r.body.projectId}`, null, owner)).body.project; assert.equal(p.spPath, `ByOther/${YEAR}/GC Beta/${c}_Bundle Store_Orlando`);
  v = await syncNow(a); assert.deepEqual([v.sync.pushed, v.sync.failed], [0, []]); assert.equal(find(...W, '02. Proposal', 'Bundle proposal.pdf'), null);   // Alpha's proposal is not copied into the winner's folder
  assert.deepEqual([v.gc, v.latestPdf.name], ['GC Beta', 'Beta price.pdf']); assert.deepEqual(v.gcs.map((g) => [g.gc, g.latestPdf?.name]), [['GC Alpha', 'Bundle proposal.pdf']]);
});

test('plans that live in SharePoint are read from there for the estimating chat: uploaded ones the app no longer keeps, and ones dropped straight into 01. DL', async () => {
  const plans = await import('../server/plans.js'); const sent = [];
  ai.setFetch(async (url, init) => { if (String(url).endsWith('/v1/files')) { const f = init.body.get('file'); sent.push([f.name, Buffer.from(await f.arrayBuffer()).toString()]); return { ok: true, status: 200, json: async () => ({ id: 'file_sp_' + sent.length }) }; } return { ok: false, status: 500, json: async () => ({}) }; });
  process.env.ANTHROPIC_API_KEY = 'test-key';
  const id = await mk({ name: 'SP plans job', gc: 'SP Plans GC', addr: await addrOk('12 Plan St', 'Orlando', '32801') }); await call('POST', `/api/opportunities/${id}/status`, { status: 'Accepted' }, est);
  const body = Buffer.from('%PDF-1.4\n% bid set from the app\n%%EOF'); assert.equal((await call('POST', `/api/opportunities/${id}/plans`, body, est, 'BID SET.pdf')).status, 200);
  for (let i = 0; i < 200 && (await q('SELECT storage_key FROM opportunity_files WHERE opportunity_id=$1', [id]))[0].storage_key !== null; i++) await new Promise((ok) => setTimeout(ok, 50));
  assert.equal((await q('SELECT storage_key FROM opportunity_files WHERE opportunity_id=$1', [id]))[0].storage_key, null);   // the app's own copy is gone; SharePoint has it
  const o = await opp(id), dl = find('ByOther', YEAR, 'SP Plans GC', `${o.proposalId}_SP plans job_Orlando`, '01. DL'); const extra = Buffer.from('%PDF-1.4\n% dropped into the folder by hand\n%%EOF'); add(dl.id, 'Addendum 2 BID SET.pdf', false, { size: extra.length, bytes: extra });
  // a download saved into 01. DL without BID SET in its name is not the plans: listed as not read, never sent
  add(dl.id, 'FullSet (3).pdf', false, { size: 40, bytes: Buffer.from('%PDF-1.4\n% a download, not the bid set\n%%EOF') });
  const src = await plans.planSources(id); assert.deepEqual(src.map((x) => [x.name, x.where, !!x.spId]), [['BID SET.pdf', 'SharePoint', true], ['Addendum 2 BID SET.pdf', 'SharePoint', true]]);
  assert.deepEqual((await plans.planFiles(id)).skipped, [{ name: 'FullSet (3).pdf', where: 'SharePoint' }]);
  const side = (await call('GET', `/api/opportunities/${id}/estimate-chat`, null, est)).body; assert.deepEqual([side.plans.map((p) => p.name), side.skippedPlans], [['BID SET.pdf', 'Addendum 2 BID SET.pdf'], [{ name: 'FullSet (3).pdf', where: 'SharePoint' }]]);
  const prep = await plans.preparePlans(id); assert.deepEqual(prep.problems, []); assert.deepEqual(prep.docs.map((d) => [d.name, d.fileId]), [['BID SET.pdf', 'file_sp_1'], ['Addendum 2 BID SET.pdf', 'file_sp_2']]);
  assert.deepEqual(sent.map((x) => x[0]), ['BID SET.pdf', 'Addendum 2 BID SET.pdf']); assert.match(sent[0][1], /bid set from the app/); assert.match(sent[1][1], /dropped into the folder by hand/);
  const again = await plans.preparePlans(id); assert.equal(again.docs.length, 2); assert.equal(sent.length, 2);   // nothing is fetched or sent a second time
});

test('plans: BID SET in the name is the rule everywhere; the same file under another name is read once; a renamed or missing file is handled', async () => {
  const plans = await import('../server/plans.js');
  const id = await mk({ name: 'Winter Garden Plans Job', gc: 'WG Plans GC', addr: await addrOk('5 Garden Rd', 'Winter Garden', '34787') }); await call('POST', `/api/opportunities/${id}/status`, { status: 'Accepted' }, est);
  const o = await opp(id), dl = find('ByOther', YEAR, 'WG Plans GC', `${o.proposalId}_Winter Garden Plans Job_Winter Garden`, '01. DL'); assert.ok(dl);
  // Add Revised Plans takes only a BID SET file too
  const rev = await call('POST', `/api/opportunities/${id}/plans?revision=1`, Buffer.from('%PDF-1.4 rev'), est, 'Rev 2.pdf'); assert.equal(rev.status, 400); assert.match(rev.body.error, /BID SET/);
  // the same download saved twice under other names (SharePoint gives the same content fingerprint) is listed once; Bid_Set and Bid-Set count
  add(dl.id, '1756 Winter Garden Bid_Set.pdf', false, { size: 2000000, hash: 'H-full' }); add(dl.id, '1756 Winter Garden Bid-Set (2) copy.pdf', false, { size: 2000000, hash: 'H-full' });
  // the same size but other content (a different set) is kept
  add(dl.id, 'Winter Garden Addendum 1 BID SET.pdf', false, { size: 500, hash: 'H-a1' }); add(dl.id, 'Winter Garden Addendum 2 BID SET.pdf', false, { size: 500, hash: 'H-a2' });
  let pf = await plans.planFiles(id); assert.deepEqual(pf.plans.map((p) => p.name), ['1756 Winter Garden Bid_Set.pdf', 'Winter Garden Addendum 1 BID SET.pdf', 'Winter Garden Addendum 2 BID SET.pdf']);
  // a plan row on the lead whose file was renamed in 01. DL to add BID SET counts, under its new name; a row kept only in the app without BID SET is "not read" with where 'app'
  const old = add(dl.id, 'Old Plans.pdf', false, { size: 77, hash: 'H-old' });
  await q(`INSERT INTO opportunity_files(opportunity_id,kind,name,mime,size,sp_item_id,sp_url) VALUES ($1,'Plans','Old Plans.pdf','application/pdf',77,$2,'https://byother.sharepoint.com/x/Old%20Plans.pdf')`, [id, old.id]);
  await q(`INSERT INTO opportunity_files(opportunity_id,kind,name,mime,size,storage_key) VALUES ($1,'Plans','Local Plans.pdf','application/pdf',9,'nothing-here.pdf')`, [id]);
  pf = await plans.planFiles(id); assert.deepEqual(pf.skipped, [{ name: 'Old Plans.pdf', where: 'SharePoint' }, { name: 'Local Plans.pdf', where: 'app' }]);
  old.name = 'Old Plans BID SET.pdf'; pf = await plans.planFiles(id);
  assert.ok(pf.plans.some((p) => p.name === 'Old Plans BID SET.pdf' && p.spId === old.id)); assert.deepEqual(pf.skipped, [{ name: 'Local Plans.pdf', where: 'app' }]);
  // a plan recorded on the lead but no longer found does not hide the same plans saved again in 01. DL
  await q(`INSERT INTO opportunity_files(opportunity_id,kind,name,mime,size,sp_item_id) VALUES ($1,'Plans','Gone BID SET.pdf','application/pdf',3000000,'no-such-item')`, [id]);
  add(dl.id, 'Gone BID SET (1).pdf', false, { size: 3000000, hash: 'H-gone' });
  pf = await plans.planFiles(id); assert.ok(pf.plans.some((p) => p.name === 'Gone BID SET.pdf' && p.missing)); assert.ok(pf.plans.some((p) => p.name === 'Gone BID SET (1).pdf' && !p.missing));
  // Open Plans and the lead's plans list use the same rule
  const ff = (await call('GET', `/api/opportunities/${id}/folder-files`, null, est)).body; assert.ok(ff.plans.some((p) => p.name === '1756 Winter Garden Bid_Set.pdf'));
});

// ---------------------------------------------------------------- the lead and its library folder kept in step
const syncNow = async (id, force) => (await call('POST', `/api/opportunities/${id}/sync`, { force: !!force }, est)).body;
test('opening a new lead makes no folder; Sync With SharePoint does; a reader cannot run it', async () => {
  const id = await mk({ name: 'Quiet lead', gc: 'Quiet GC', addr: await addrOk('3 Calm St', 'Orlando', '32801') });
  const v = await syncNow(id); assert.equal(v.sync.waiting, true); assert.equal(v.linked, false); assert.equal(find('ByOther', YEAR, 'Quiet GC'), null);
  assert.equal((await call('POST', `/api/opportunities/${id}/sync`, { force: true }, pm)).status, 403);
  const f = await syncNow(id, true); assert.equal(f.sync.linked, true); assert.equal(f.linked, true); assert.ok(find('ByOther', YEAR, 'Quiet GC', 'Quiet lead_Orlando', '02. Proposal')); assert.match(f.proposalFolderUrl, /02\.%20Proposal$/);
});

test('a lead whose folder was missed gets it at Started, and the files it already holds are copied in as a backup', async () => {
  const id = await mk({ name: 'Allstate Pavilion', gc: 'Pavilion GC', addr: await addrOk('8 Arena Way', 'Orlando', '32801') });
  graphDown = true; await call('POST', `/api/opportunities/${id}/status`, { status: 'Accepted' }, est);
  await call('POST', `/api/opportunities/${id}/files?kind=Proposal`, mkPdf(), est, 'Pavilion v1.pdf'); await call('POST', `/api/opportunities/${id}/files?kind=Submittal`, mkPdf(), est, 'Scope notes.pdf'); graphDown = false;
  assert.equal(find('ByOther', YEAR, 'Pavilion GC'), null);
  const r = await call('POST', `/api/opportunities/${id}/status`, { status: 'Started' }, est); assert.equal(r.status, 200); assert.match(r.body.folderUrl, /byother\.sharepoint\.com/);
  const o = await opp(id), root = ['ByOther', YEAR, 'Pavilion GC', `${o.proposalId}_Allstate Pavilion_Orlando`]; assert.ok(find(...root)); assert.equal(find(...root, '02. Proposal', 'Pavilion v1.pdf'), null);
  const v = await syncNow(id); assert.equal(v.sync.pushed, 2); assert.deepEqual(v.sync.failed, []);
  assert.ok(find(...root, '02. Proposal', 'Pavilion v1.pdf')); assert.ok(find(...root, '02. Proposal', 'Scope notes.pdf'));
  assert.ok((await q('SELECT sp_url FROM opportunity_files WHERE opportunity_id=$1', [id])).every((f) => /byother\.sharepoint\.com/.test(f.sp_url)));
  assert.ok((await opp(id)).notes.some((n) => /Copied to the SharePoint folder as a backup: Pavilion v1\.pdf, Scope notes\.pdf/.test(n.body)));
  const again = await syncNow(id); assert.equal(again.sync.pushed, 0); assert.equal(kids(find(...root, '02. Proposal').id).length, 2);   // nothing is copied twice
});

test('a folder deleted from the library is made again and the files kept in the app are copied back into it', async () => {
  const id = await mk({ name: 'Lost folder job', gc: 'Lost GC', addr: await addrOk('4 Gone Rd', 'Tampa', '33625') }); await call('POST', `/api/opportunities/${id}/status`, { status: 'Accepted' }, est);
  assert.equal((await call('POST', `/api/opportunities/${id}/files?kind=Proposal`, mkPdf(), est, 'Lost v1.pdf')).body.sharepoint, true);
  const o = await opp(id), root = ['ByOther', YEAR, 'Lost GC', `${o.proposalId}_Lost folder job_Tampa`]; drop(find(...root).id); assert.equal(find(...root), null);
  const seen = (await call('GET', `/api/opportunities/${id}/proposal-files`, null, est)).body; assert.equal(seen.linked, false); assert.match(seen.error, /no longer in the library/); assert.equal(seen.latestPdf.name, 'Lost v1.pdf');   // still opens from the app
  const v = await syncNow(id); assert.equal(v.sync.pushed, 1); assert.equal(v.linked, true); assert.ok(find(...root, '02. Proposal', 'Lost v1.pdf')); assert.equal(kids(find(...root).id).length, 5);
  assert.ok((await opp(id)).notes.some((n) => /was no longer in the library/.test(n.body))); assert.match((await opp(id)).folderUrl, /Lost%20folder%20job_Tampa$/);
});

test('a proposal saved straight into 02. Proposal shows as the latest on the lead, on the project, and keeps the C folder', async () => {
  const id = await mk({ name: 'Hand saved job', gc: 'Hand GC', addr: await addrOk('6 Desk Ln', 'Orlando', '32801') }); await call('POST', `/api/opportunities/${id}/status`, { status: 'Accepted' }, est);
  const fid = (await call('POST', `/api/opportunities/${id}/files?kind=Proposal`, mkPdf(), est, 'byOther Proposal v1.pdf')).body.fileId;
  let o = await opp(id); const root = () => ['ByOther', YEAR, 'Hand GC', `${o.proposalId}_Hand saved job_Orlando`]; add(find(...root(), '02. Proposal').id, 'byOther Proposal v1.docx', false, { size: 500 });
  let v = (await call('GET', `/api/opportunities/${id}/proposal-files`, null, est)).body; assert.deepEqual([v.latestPdf.name, v.latestWord.name, v.total], ['byOther Proposal v1.pdf', 'byOther Proposal v1.docx', 2]); assert.equal(v.latestPdf.where, 'App and SharePoint');
  // edited in Word and saved in the library by hand, with a new PDF beside it; Word's lock file is ignored
  const prop = find(...root(), '02. Proposal'); add(prop.id, 'byOther Proposal v2 edited.docx', false, { size: 900 }); add(prop.id, 'byOther Proposal v2 edited.pdf', false, { size: 700 }); add(prop.id, '~$Other Proposal v2 edited.docx', false, { size: 1 });
  v = await syncNow(id); assert.deepEqual([v.latestPdf.name, v.latestWord.name, v.total], ['byOther Proposal v2 edited.pdf', 'byOther Proposal v2 edited.docx', 4]);
  assert.deepEqual([v.latestPdf.where, v.latestPdf.fileId], ['SharePoint', null]); assert.match(v.latestPdf.href, /02\.%20Proposal\/byOther%20Proposal%20v2%20edited\.pdf$/); assert.deepEqual(v.earlier.map((x) => x.name).sort(), ['byOther Proposal v1.docx', 'byOther Proposal v1.pdf']);
  assert.equal(v.sync.pushed, 0);
  // awarded: the project shows the same, and syncing does not turn the C folder back into P
  assert.equal((await call('POST', `/api/opportunities/${id}/submissions`, { fileId: fid, date: today, method: 'Email', prices: [{ tradeId: tDemo, amount: 4000 }] }, est)).status, 200);
  const aw = await call('POST', `/api/opportunities/${id}/status`, { status: 'Awarded' }, est); assert.equal(aw.status, 200); const code = 'C' + o.proposalId.slice(1);
  await syncNow(id); assert.ok(find('ByOther', YEAR, 'Hand GC', `${code}_Hand saved job_Orlando`)); assert.equal(find(...root()), null);
  const cprop = find('ByOther', YEAR, 'Hand GC', `${code}_Hand saved job_Orlando`, '02. Proposal'); add(cprop.id, 'byOther Proposal v3 after award.pdf', false, { size: 800 });
  const pv = (await call('GET', `/api/projects/${aw.body.projectId}/lead-proposals`, null, owner)).body; assert.deepEqual([pv.latestPdf.name, pv.latestWord.name], ['byOther Proposal v3 after award.pdf', 'byOther Proposal v2 edited.docx']); assert.match(pv.proposalFolderUrl, new RegExp(`${code}_Hand%20saved%20job_Orlando/02\\.%20Proposal$`));
});

test('a long file name keeps its .pdf / .docx in SharePoint, and copies saved without it are given their full name, not copied again', async () => {
  const { cleanFileName, cleanName } = await import('../src/lib/estimating.ts');
  const long = 'byOther Proposal-P11151_Allstate Construction, Inc_Gandy and Palonis Park - Picnic Shelters_Tampa_11-16-2026';
  assert.equal(cleanFileName(long + '.pdf'), long + '.pdf'); assert.equal(cleanFileName(long + '.docx'), long + '.docx'); assert.equal(cleanName(long + '.pdf').length, 90);
  const huge = cleanFileName('x'.repeat(400) + '.docx'); assert.equal(huge.length, 180); assert.ok(huge.endsWith('.docx')); assert.equal(cleanFileName('a<b>:c?.PDF'), 'a b c.PDF'); assert.equal(cleanFileName('no ending'), 'no ending');
  const id = await mk({ name: 'Gandy and Palonis Park - Picnic Shelters', gc: 'Allstate Construction, Inc', addr: await addrOk('1 Park Rd', 'Tampa', '33625') }); await call('POST', `/api/opportunities/${id}/status`, { status: 'Accepted' }, est);
  const o = await opp(id), root = ['ByOther', YEAR, 'Allstate Construction, Inc', `${o.proposalId}_Gandy and Palonis Park - Picnic Shelters_Tampa`];
  // a new upload: the whole name, with its ending
  const a = mkPdf(); assert.equal((await call('POST', `/api/opportunities/${id}/files?kind=Proposal`, a, est, long + '.pdf')).body.sharepoint, true); assert.ok(find(...root, '02. Proposal', long + '.pdf'));
  // two copies as they were saved before the fix: cut at 90 characters, no ending, the second one numbered by SharePoint
  const b = Buffer.concat([mkPdf(), Buffer.from('second')]), c = Buffer.concat([mkPdf(), Buffer.from('third one')]), prop = find(...root, '02. Proposal'), cut = cleanName(long + ' (2).pdf');
  for (const [name, bytes] of [[long + ' (2).pdf', b], [long + ' (3).pdf', c]]) { graphDown = true; await call('POST', `/api/opportunities/${id}/files?kind=Submittal`, bytes, est, name); graphDown = false; }
  const old1 = add(prop.id, cut, false, { size: b.length, bytes: b }), old2 = add(prop.id, cut + ' 1', false, { size: c.length, bytes: c });   // the same files, cut names
  await q('UPDATE opportunity_files SET sp_url=$2 WHERE opportunity_id=$1 AND name=$3', [id, 'https://byother.sharepoint.com/old1', long + ' (2).pdf']); await q('UPDATE opportunity_files SET sp_url=$2 WHERE opportunity_id=$1 AND name=$3', [id, 'https://byother.sharepoint.com/old2', long + ' (3).pdf']);
  const v = await syncNow(id); assert.deepEqual([v.sync.fixed, v.sync.pushed, v.sync.failed], [2, 0, []]);
  assert.deepEqual(kids(prop.id).map((n) => n.name).sort(), [long + ' (2).pdf', long + ' (3).pdf', long + '.pdf']); assert.equal(nodes.get(old1.id).name, long + ' (2).pdf'); assert.equal(nodes.get(old2.id).name, long + ' (3).pdf');   // renamed in place, by size
  assert.ok((await q('SELECT sp_url FROM opportunity_files WHERE opportunity_id=$1', [id])).every((f) => /\.pdf$/.test(decodeURIComponent(f.sp_url))));
  assert.ok((await opp(id)).notes.some((n) => /had lost their ending/.test(n.body)));
  const again = await syncNow(id); assert.deepEqual([again.sync.fixed, again.sync.pushed], [0, 0]); assert.equal(kids(prop.id).length, 3);
});

test('Submittal Tracker: the latest proposal PDF only (never Word or plans), newest of app and library, and one per GC for a bundled job with a folder under each', async () => {
  const latest = async (id) => { folders.forgetLatestPdfs(); return (await call('GET', `/api/opportunities/${id}/latest-pdfs`, null, est)).body; };
  const id = await mk({ name: 'Tracker job', gc: 'Tracker GC', addr: await addrOk('2 List Ave', 'Orlando', '32801') }); await call('POST', `/api/opportunities/${id}/status`, { status: 'Accepted' }, est);
  assert.deepEqual(await latest(id), { pdfs: [], perGc: false, error: null });
  await call('POST', `/api/opportunities/${id}/plans`, mkPdf(), est, 'Site Plan BID SET.pdf'); await call('POST', `/api/opportunities/${id}/files?kind=Proposal`, mkPdf(), est, 'Tracker v1.pdf'); await call('POST', `/api/opportunities/${id}/files?kind=Proposal`, mkPdf(), est, 'Tracker v2.pdf');
  let r = await latest(id); assert.deepEqual(r.pdfs.map((x) => [x.gc, x.name, x.where]), [['Tracker GC', 'Tracker v2.pdf', 'SharePoint']]); assert.equal(r.perGc, false);
  const o = await opp(id), prop = find('ByOther', YEAR, 'Tracker GC', `${o.proposalId}_Tracker job_Orlando`, '02. Proposal'); add(prop.id, 'Tracker v3 by hand.docx', false, { size: 9 }); add(prop.id, 'Tracker v3 by hand.pdf', false, { size: 9 });
  r = await latest(id); assert.deepEqual(r.pdfs.map((x) => x.name), ['Tracker v3 by hand.pdf']); assert.match(r.pdfs[0].href, /02\.%20Proposal\/Tracker%20v3%20by%20hand\.pdf$/);
  graphDown = true; const down = await latest(id); graphDown = false; assert.deepEqual(down.pdfs.map((x) => [x.name, x.where]), [['Tracker v2.pdf', 'App']]); assert.ok(down.error);   // SharePoint down: the app's own latest still shows
  assert.equal((await call('GET', `/api/opportunities/${id}/latest-pdfs`, null, pm)).status, 403);
  // a job that keeps a folder under a second GC: that GC's own latest PDF, which can be a different file
  const xf = add(add(find('ByOther', YEAR).id, 'Second GC').id, 'Tracker job_Orlando'), xp = add(xf.id, '02. Proposal'); add(xp.id, 'Tracker for Second GC.pdf', false, { size: 5 });
  await q('UPDATE opportunities SET folder_per_gc=true WHERE id=$1', [id]); await q('INSERT INTO opportunity_folders(opportunity_id, gc_name, sp_item_id, sp_path, folder_url) VALUES ($1,$2,$3,$4,$5)', [id, 'Second GC', xf.id, 'x', 'https://byother.sharepoint.com/x']);
  r = await latest(id); assert.equal(r.perGc, true); assert.deepEqual(r.pdfs.map((x) => [x.gc, x.name]), [['Tracker GC', 'Tracker v3 by hand.pdf'], ['Second GC', 'Tracker for Second GC.pdf']]);
});

test('a proposal name too long for Word on a PC leaves out the GC, then the project name; ones already saved are renamed in the library and in the app', async () => {
  const gandy = { proposal_id: 'P11151', gc_name: 'Allstate Construction, Inc', name: 'Gandy and Palonis Park - Picnic Shelters', city: 'Tampa', sp_path: 'ByOther/2026/Allstate Construction, Inc/P11151_Gandy and Palonis Park - Picnic Shelters_Tampa' };
  assert.equal(folders.proposalStem(gandy, '2026-11-16'), 'byOther Proposal-P11151_Tampa_11-16-2026');
  assert.equal(folders.proposalStem({ proposal_id: 'P26011', gc_name: 'CW Hayes Construction', name: 'Wingstop - St Cloud', city: 'St Cloud', sp_path: 'ByOther/2026/CW Hayes Construction/P26011_Wingstop - St Cloud_St Cloud' }, '2026-11-16'), 'byOther Proposal-P26011_CW Hayes Construction_Wingstop - St Cloud_St Cloud_11-16-2026');   // fits: the full name
  assert.equal(folders.proposalStem({ proposal_id: 'P1', gc_name: 'A Fairly Long General Contractor Name LLC', name: 'Medium Project Name Here', city: 'Orlando', sp_path: 'ByOther/2026/A Fairly Long General Contractor Name LLC/P1_Medium Project Name Here_Orlando' }, '2026-01-05'), 'byOther Proposal-P1_Medium Project Name Here_Orlando_01-05-2026');   // the GC goes first
  const id = await mk({ name: 'Gandy Park Picnic Shelters And Pavilions Phase Two', gc: 'Allstate Builders Of Florida, Inc', addr: await addrOk('5151 W Gandy Blvd', 'Tampa', '33611') }); await call('POST', `/api/opportunities/${id}/status`, { status: 'Accepted' }, est);
  const o = await opp(id), root = ['ByOther', YEAR, 'Allstate Builders Of Florida, Inc', `${o.proposalId}_Gandy Park Picnic Shelters And Pavilions Phase Two_Tampa`], long = `byOther Proposal-${o.proposalId}_Allstate Builders Of Florida, Inc_Gandy Park Picnic Shelters And Pavilions Phase Two_Tampa_11-16-2026`, short = `byOther Proposal-${o.proposalId}_Tampa_11-16-2026`;
  for (const n of [long + '.pdf', long + ' (2).pdf', 'Hand named by the estimator with a very long name that stays exactly as it is because the app did not write it - 11-16-2026.pdf']) assert.equal((await call('POST', `/api/opportunities/${id}/files?kind=Proposal`, mkPdf(), est, n)).body.sharepoint, true);
  await q(`UPDATE opportunity_files SET version=1 WHERE opportunity_id=$1 AND name LIKE 'byOther Proposal-%'`, [id]);   // as the estimating chat writes them
  const prop = find(...root, '02. Proposal'), ids = kids(prop.id).map((n) => n.id).sort();
  const v = await syncNow(id); assert.deepEqual([v.sync.shortened, v.sync.pushed, v.sync.failed], [2, 0, []]);
  assert.deepEqual(kids(prop.id).map((n) => n.name).sort(), ['Hand named by the estimator with a very long name that stays exactly as it is because the app did not write it - 11-16-2026.pdf', short + ' (2).pdf', short + '.pdf'].sort()); assert.deepEqual(kids(prop.id).map((n) => n.id).sort(), ids);   // renamed in place, nothing copied
  assert.deepEqual((await q(`SELECT name FROM opportunity_files WHERE opportunity_id=$1 AND version=1 ORDER BY name`, [id])).map((r) => r.name), [short + ' (2).pdf', short + '.pdf']);
  assert.ok((await q(`SELECT sp_url FROM opportunity_files WHERE opportunity_id=$1 AND version=1`, [id])).every((r) => decodeURIComponent(r.sp_url).includes(short)));
  assert.ok((await opp(id)).notes.some((n) => /given a shorter name so Word can open and save them/.test(n.body)));
  const again = await syncNow(id); assert.deepEqual([again.sync.shortened, again.sync.pushed], [0, 0]); assert.equal(kids(prop.id).length, 3); assert.equal(again.total, 3);
});

test('a file deleted in SharePoint stays deleted: it is not copied back and drops off the lead; a renamed one keeps its new name; my own newer file is the latest', async () => {
  const id = await mk({ name: 'Cleanup job', gc: 'Cleanup GC', addr: await addrOk('9 Tidy Ct', 'Orlando', '32801') }); await call('POST', `/api/opportunities/${id}/status`, { status: 'Accepted' }, est);
  for (const n of ['Old v1.pdf', 'Old v2.pdf', 'Old v3.pdf']) assert.equal((await call('POST', `/api/opportunities/${id}/files?kind=Proposal`, mkPdf(), est, n)).body.sharepoint, true);
  assert.equal((await call('POST', `/api/opportunities/${id}/plans`, mkPdf(), est, 'BID SET.pdf')).status, 200);
  for (let i = 0; i < 200 && (await q(`SELECT storage_key FROM opportunity_files WHERE opportunity_id=$1 AND kind='Plans'`, [id]))[0].storage_key !== null; i++) await new Promise((ok) => setTimeout(ok, 50));
  const o = await opp(id), root = ['ByOther', YEAR, 'Cleanup GC', `${o.proposalId}_Cleanup job_Orlando`], prop = find(...root, '02. Proposal'); assert.equal(o.files.length, 4);
  assert.equal((await syncNow(id)).sync.removed, 0);
  // in Explorer: two old proposals and the plan set deleted, one proposal renamed, and my own final PDF saved in
  drop(find(...root, '02. Proposal', 'Old v1.pdf').id); drop(find(...root, '02. Proposal', 'Old v2.pdf').id); drop(find(...root, '01. DL', 'BID SET.pdf').id);
  find(...root, '02. Proposal', 'Old v3.pdf').name = 'Renamed by me.pdf'; add(prop.id, 'My own final.pdf', false, { size: 8 });
  const v = await syncNow(id); assert.deepEqual([v.sync.removed, v.sync.pushed, v.sync.failed], [3, 0, []]);
  assert.deepEqual(kids(prop.id).map((n) => n.name).sort(), ['My own final.pdf', 'Renamed by me.pdf']); assert.equal(kids(find(...root, '01. DL').id).length, 0);   // nothing was put back
  assert.deepEqual([v.latestPdf.name, v.latestPdf.where, v.total], ['My own final.pdf', 'SharePoint', 2]); assert.deepEqual(v.earlier.map((x) => [x.name, x.where]), [['Renamed by me.pdf', 'App and SharePoint']]);
  const after = await opp(id); assert.deepEqual(after.files.map((f) => f.name), ['Renamed by me.pdf']); assert.ok(after.notes.some((n) => /Deleted from the SharePoint folder by hand, so no longer listed on the lead and not copied back: Old v1\.pdf, Old v2\.pdf, BID SET\.pdf/.test(n.body)));
  assert.match((await q(`SELECT sp_url FROM opportunity_files WHERE opportunity_id=$1 AND name='Renamed by me.pdf'`, [id]))[0].sp_url, /Renamed%20by%20me\.pdf$/);
  folders.forgetLatestPdfs(); assert.deepEqual((await call('GET', `/api/opportunities/${id}/latest-pdfs`, null, est)).body.pdfs.map((x) => x.name), ['My own final.pdf']);
  const again = await syncNow(id); assert.deepEqual([again.sync.removed, again.sync.pushed], [0, 0]); assert.equal(kids(prop.id).length, 2);
  // moved into a folder of my own inside the job folder: left alone, still listed
  const mineDir = add(prop.id, 'Old versions'); find(...root, '02. Proposal', 'Renamed by me.pdf').parent = mineDir.id;
  const moved = await syncNow(id); assert.deepEqual([moved.sync.removed, moved.sync.pushed], [0, 0]); assert.equal(kids(prop.id).filter((n) => !n.folder).length, 1); assert.deepEqual((await opp(id)).files.map((f) => f.name), ['Renamed by me.pdf']);
});

test('proposals are uploaded and removed on the lead like plans: PDF or Word; Remove takes the file off the lead and out of SharePoint, and the next newest shows', async () => {
  const id = await mk({ name: 'Proposal desk job', gc: 'Desk GC', addr: await addrOk('3 Paper St', 'Orlando', '32801') }); await call('POST', `/api/opportunities/${id}/status`, { status: 'Accepted' }, est);
  const view = async () => (await call('GET', `/api/opportunities/${id}/proposal-files`, null, est)).body, remove = (b, who = est) => call('POST', `/api/opportunities/${id}/proposals/remove`, b, who);
  const docx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('word/document.xml a small word file')]);
  const p1 = await call('POST', `/api/opportunities/${id}/files?kind=Proposal`, mkPdf(), est, 'Price v1.pdf'); assert.equal(p1.status, 200);
  const w1 = await call('POST', `/api/opportunities/${id}/files?kind=Proposal`, docx, est, 'Price v1.docx'); assert.equal(w1.status, 200, JSON.stringify(w1.body)); assert.equal(w1.body.parsed, null);
  assert.match((await call('POST', `/api/opportunities/${id}/files?kind=Proposal`, Buffer.from('hello'), est, 'notes.txt')).body.error, /PDF or a Word/);
  assert.equal((await call('POST', `/api/opportunities/${id}/submissions`, { fileId: w1.body.fileId, date: today, method: 'Email', prices: [{ tradeId: tDemo, amount: 100 }] }, est)).status, 400);   // only a PDF can be submitted
  const o = await opp(id), root = ['ByOther', YEAR, 'Desk GC', `${o.proposalId}_Proposal desk job_Orlando`], prop = find(...root, '02. Proposal'); add(prop.id, 'Hand saved.pdf', false, { size: 8 });
  let v = await view(); assert.deepEqual([v.latestPdf.name, v.latestPdf.fileId, !!v.latestPdf.itemId, v.latestWord.name], ['Hand saved.pdf', null, true, 'Price v1.docx']); assert.deepEqual(v.earlier.map((x) => x.name), ['Price v1.pdf']);
  // a file saved into the folder by hand: removed from the folder
  let r = await remove({ itemId: v.latestPdf.itemId }); assert.deepEqual([r.status, r.body.library, r.body.name], [200, true, 'Hand saved.pdf']); assert.equal(find(...root, '02. Proposal', 'Hand saved.pdf'), null);
  assert.equal((await remove({ itemId: find(...root, '01. DL').id })).status, 404); assert.equal((await remove({ itemId: 'nope' })).status, 404); assert.equal((await remove({})).status, 400); assert.equal((await remove({ fileId: p1.body.fileId }, pm)).status, 403);
  // one the app holds: off the lead and out of the folder, and the sync does not bring it back
  v = await view(); assert.equal(v.latestPdf.name, 'Price v1.pdf'); r = await remove({ fileId: v.latestPdf.fileId, itemId: v.latestPdf.itemId }); assert.deepEqual([r.status, r.body.library, r.body.kept], [200, true, false]);
  assert.equal(find(...root, '02. Proposal', 'Price v1.pdf'), null); assert.deepEqual((await opp(id)).files.map((f) => f.name), ['Price v1.docx']);
  const s1 = await syncNow(id); assert.deepEqual([s1.sync.pushed, s1.sync.removed, s1.latestPdf], [0, 0, null]); assert.equal(s1.latestWord.name, 'Price v1.docx');
  assert.ok((await opp(id)).notes.some((n) => /Proposal file "Price v1\.pdf" removed by est \(also from the SharePoint folder/.test(n.body)));
  // one that was submitted: gone from the folder and the list, kept on the submission
  const p2 = await call('POST', `/api/opportunities/${id}/files?kind=Proposal`, mkPdf(), est, 'Sent.pdf');
  assert.equal((await call('POST', `/api/opportunities/${id}/submissions`, { fileId: p2.body.fileId, date: today, method: 'Email', prices: [{ tradeId: tDemo, amount: 4000 }] }, est)).status, 200);
  r = await remove({ fileId: p2.body.fileId }); assert.deepEqual([r.status, r.body.kept, r.body.library], [200, true, true]); assert.equal(find(...root, '02. Proposal', 'Sent.pdf'), null);
  const after = await opp(id); assert.ok(after.files.some((f) => f.name === 'Sent.pdf' && f.removed)); assert.equal(after.submissions[0].fileId, p2.body.fileId); assert.equal((await view()).latestPdf, null);
  assert.equal((await fetch(`${base}/api/opportunity-files/${p2.body.fileId}`, { headers: { cookie: est } })).status, 200);   // still opens from the submission
});

test('Started with several GCs: each GC gets its own proposal with the folder under that GC (renamed to its own number) and the plans in its 01. DL', async () => {
  const a = await mk({ name: 'Fan Out Store', gc: 'Fan GC One', addr: await addrOk('40 Fan Rd', 'Orlando', '32801'), due: shift(today, 9) }), b = await mk({ name: 'Fan Out Store - Orlando', gc: 'Fan GC Two', addr: await addrOk('40 Fan Rd', 'Orlando', '32801'), due: shift(today, 9) });
  assert.equal((await call('POST', '/api/opportunities/bundle', { primaryId: a, otherIds: [b] }, est)).status, 200); assert.equal((await call('POST', `/api/opportunities/${a}/status`, { status: 'Accepted' }, est)).status, 200);
  const pid = (await opp(a)).proposalId, dir = `${pid}_Fan Out Store_Orlando`, A = ['ByOther', YEAR, 'Fan GC One', dir];
  assert.equal((await call('POST', `/api/opportunities/${a}/plans`, mkPdf(), est, 'BID SET.pdf')).status, 200);
  for (let i = 0; i < 200 && !find('ByOther', YEAR, 'Fan GC Two', dir, '01. DL', 'BID SET.pdf'); i++) await new Promise((ok) => setTimeout(ok, 50));
  add(find(...A, '01. DL').id, 'Addendum 3.pdf', false, { size: 5 });   // dropped into the main folder by hand, not yet under the second GC
  const st = await call('POST', `/api/opportunities/${a}/status`, { status: 'Started' }, est); assert.equal(st.status, 200, JSON.stringify(st.body)); assert.deepEqual(st.body.split.map((m) => [m.gc, m.proposalId]), [['Fan GC Two', pid + '-B']]);
  const B = ['ByOther', YEAR, 'Fan GC Two', `${pid}-B_Fan Out Store_Orlando`]; assert.ok(find(...B), 'the folder under the second GC carries that proposal\'s own number'); assert.equal(find('ByOther', YEAR, 'Fan GC Two', dir), null);
  assert.ok(find(...B, '01. DL', 'BID SET.pdf')); assert.ok(find(...B, '01. DL', 'Addendum 3.pdf')); assert.ok(find(...A, '01. DL', 'BID SET.pdf'));   // the plans are in both
  const two = await opp(st.body.split[0].id); assert.deepEqual([two.status, two.gc, two.spPath], ['Started', 'Fan GC Two', B.join('/')]); assert.equal((await opp(a)).spPath, A.join('/'));
  assert.equal((await q('SELECT count(*)::int AS n FROM opportunity_folders WHERE opportunity_id=$1', [a]))[0].n, 0);
  // a proposal uploaded on the second GC's proposal goes into that GC's folder, and only there
  assert.equal((await call('POST', `/api/opportunities/${two.id}/files?kind=Proposal`, mkPdf(), est, 'Two price.pdf')).body.sharepoint, true);
  assert.ok(find(...B, '02. Proposal', 'Two price.pdf')); assert.equal(find(...A, '02. Proposal', 'Two price.pdf'), null);
  const v = await syncNow(two.id); assert.deepEqual([v.sync.pushed, v.sync.failed, v.latestPdf.name, v.gcs], [0, [], 'Two price.pdf', []]);
});

test('a file Windows saved under a short name (BYOTHE-1.PDF) is given its proper name and type, read from the file itself', async () => {
  const id = await mk({ name: 'Short Name Job', gc: 'Short GC', addr: await addrOk('8 Short St', 'Orlando', '32801') }); await call('POST', `/api/opportunities/${id}/status`, { status: 'Accepted' }, est);
  const o = await opp(id), prop = find('ByOther', YEAR, 'Short GC', `${o.proposalId}_Short Name Job_Orlando`, '02. Proposal');
  const word = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('[Content_Types].xml word/document.xml')]), pdf = mkPdf();
  add(prop.id, 'BYOTHE-1.PDF', false, { size: word.length, bytes: word }); add(prop.id, 'BYOTHE~2.PDF', false, { size: pdf.length, bytes: pdf }); add(prop.id, 'Notes.PDF', false, { size: pdf.length, bytes: pdf });
  const v = await syncNow(id); assert.equal(v.sync.renamedShort, 2, JSON.stringify(v.sync));
  const names = kids(prop.id).map((n) => n.name).sort(), md = (d) => `${d.slice(5, 7)}-${d.slice(8, 10)}-${d.slice(0, 4)}`;
  assert.ok(names.includes('Notes.PDF')); assert.ok(names.some((n) => new RegExp(`^byOther Proposal-${o.proposalId}_.*\\d\\d-\\d\\d-\\d{4}\\.docx$`).test(n)), names.join(' | ')); assert.ok(names.some((n) => /^byOther Proposal-.*\.pdf$/.test(n)), names.join(' | '));
  assert.ok(!names.some((n) => /^BYOTHE/.test(n))); assert.ok((await opp(id)).notes.some((n) => /given their proper name and type: BYOTHE-1\.PDF is now byOther Proposal-/.test(n.body)));
  assert.equal((await syncNow(id)).sync.renamedShort, 0);
});

test('the estimating sheet is whatever is in ByOther / Estimating Sheet: shown by name, given to the AI, read again only when it changes', async () => {
  const ec = await import('../server/estimateChat.js'), JSZip = (await import('jszip')).default;
  const book = async (rate) => { const x = new JSZip(); x.file('xl/workbook.xml', '<workbook><sheets><sheet name="Rates" sheetId="1"/></sheets></workbook>'); x.file('xl/worksheets/sheet1.xml', `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Demo ACT per SF</t></is></c><c r="B1"><v>${rate}</v></c></row></sheetData></worksheet>`); return x.generateAsync({ type: 'nodebuffer' }); };
  let sh = await ec.estimatingSheet({ fresh: true }); assert.equal(sh.connected, true); assert.deepEqual(sh.files, []); assert.ok(find('ByOther', 'Estimating Sheet'), 'the folder is made');
  const dir = find('ByOther', 'Estimating Sheet'), b1 = await book(1.25);
  const f = add(dir.id, 'byOther Estimating 2.45.xlsx', false, { bytes: b1, size: b1.length }); add(dir.id, '~$byOther Estimating 2.45.xlsx', false, { bytes: Buffer.from('lock'), size: 4 }); add(dir.id, 'old.pdf', false, { bytes: Buffer.from('%PDF'), size: 4 });
  sh = await ec.estimatingSheet({ fresh: true }); assert.deepEqual(sh.files.map((x) => x.name), ['byOther Estimating 2.45.xlsx']); assert.deepEqual(sh.problems, ['old.pdf is not read (use Excel, Word, CSV, text or Markdown).']);
  let sys = await ec.systemPrompt(sh); assert.match(sys, /current estimating sheet \(from the "Estimating Sheet" folder in SharePoint\)/); assert.match(sys, /## File: byOther Estimating 2\.45\.xlsx \(last changed \d{4}-\d\d-\d\d\)\n```\nSheet: Rates\nDemo ACT per SF\t1\.25/);
  // the chat page shows it by name
  const [{ id: lead }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ('Sheet Job','GC','Orlando','Accepted','sheet1') RETURNING id`);
  const page = (await call('GET', `/api/opportunities/${lead}/estimate-chat`, null, est)).body; assert.deepEqual(page.sheet.files.map((x) => x.name), ['byOther Estimating 2.45.xlsx']); assert.match(page.sheet.folderUrl, /ByOther\/Estimating%20Sheet$/);
  // a new file in place of the old one: read again; the same file is not downloaded twice
  const b2 = await book(1.4); Object.assign(nodes.get(f.id), { bytes: b2, size: b2.length, mtime: new Date(Date.now() + 60000).toISOString() });
  sys = await ec.systemPrompt(await ec.estimatingSheet({ fresh: true })); assert.match(sys, /Demo ACT per SF\t1\.4\n/); assert.ok(!/\t1\.25/.test(sys));
  nodes.get(f.id).bytes = await book(9.99); sys = await ec.systemPrompt(await ec.estimatingSheet({ fresh: true })); assert.match(sys, /\t1\.4\n/);   // same date: the copy already read is used
  drop(f.id); await ec.estimatingSheet({ fresh: true });
});

test('the Price Calculator: rates from the sheet in SharePoint, prices saved on the lead, a PlanSwift takeoff read and what each line fills in kept for the company', async () => {
  const { book: calcBook, SHEETS } = await import('./calcbook.js'), ec = await import('../server/estimateChat.js');
  const dir = find('ByOther', 'Estimating Sheet'), b = await calcBook(SHEETS()), f = add(dir.id, 'Estimating v9.9 - test.xlsx', false, { bytes: b, size: b.length }); await ec.estimatingSheet({ fresh: true });
  const [{ id: lead }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ('Calc Job','GC','Orlando','Accepted','calc1') RETURNING id`);
  await q('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) VALUES ($1,$2)', [lead, tDemo]);
  let g = (await call('GET', `/api/opportunities/${lead}/calc`, null, est)).body;
  assert.deepEqual([g.sheet.name, g.sheet.version, g.chosen, g.saved], ['Estimating v9.9 - test.xlsx', 'v9.9', ['demolition'], null]); assert.ok(!/No Excel/.test(g.sheet.problems.join(' ')));   // the lead's trades are ticked to start with
  assert.ok(g.defs.trades.find((t) => t.key === 'framing').inputs.some((i) => i.key === 'walls' && i.type === 'rows'));
  const r = await call('POST', `/api/opportunities/${lead}/calc`, { inputs: { on: ['demolition', 'nope'], trades: { demolition: { actSf: '2,400', deck: 18, signs: -3 } } } }, est);
  assert.equal(r.status, 200); assert.equal(r.body.result.trades[0].total, 3400); assert.match(r.body.text, /^Use these prices from the Price Calculator/);   // 3 crew days + a week of lift
  g = (await call('GET', `/api/opportunities/${lead}/calc`, null, est)).body; assert.deepEqual([g.saved.result.total, g.saved.updatedBy, g.saved.inputs.on, g.saved.inputs.trades.demolition.signs], [3400, 'est', ['demolition'], 0]);
  // a takeoff: each line guessed to a box by its words and unit; a choice is kept for the whole company, "nothing" stops the guessing
  const csv = 'Name,Quantity,Units\nDemo ACT ceiling,900,SF\nWall Type 1D-6,316,LF\nMystery,5,EA\n', load = () => call('POST', `/api/opportunities/${lead}/calc/takeoff`, Buffer.from(csv), est, 'takeoff.csv');
  let tk = (await load()).body; assert.deepEqual(tk.rows.map((x) => [x.name, x.match]), [['Demo ACT ceiling', { trade: 'demolition', input: 'actSf' }], ['Wall Type 1D-6', { trade: 'framing', input: 'walls' }], ['Mystery', null]]);
  assert.equal((await call('PUT', '/api/estimating/calc-matches', { name: 'Mystery', trade: 'carpentry', input: 'mirrors' }, est)).status, 200);
  assert.equal((await call('PUT', '/api/estimating/calc-matches', { name: 'wall type  1D-6 ', trade: 'framing', input: '' }, est)).status, 200);
  assert.equal((await call('PUT', '/api/estimating/calc-matches', { name: 'X', trade: 'carpentry', input: 'kitchenette' }, est)).status, 400);   // a tick box is not a takeoff box
  tk = (await load()).body; assert.deepEqual(tk.rows.map((x) => x.match), [{ trade: 'demolition', input: 'actSf' }, null, { trade: 'carpentry', input: 'mirrors', saved: true }]);
  assert.equal((await call('GET', `/api/opportunities/${lead}/calc`, null, est)).body.saved.takeoff.rows.length, 3);
  assert.equal((await call('POST', `/api/opportunities/${lead}/calc/takeoff`, Buffer.from('x'), est, 'plans.pdf')).status, 400);
  assert.equal((await call('GET', `/api/opportunities/${lead}/calc`, null, pm)).status, 403);   // estimating only
  // with no Excel sheet in the folder nothing is priced, and the window says why
  drop(f.id); await ec.estimatingSheet({ fresh: true });
  assert.match((await call('GET', `/api/opportunities/${lead}/calc`, null, est)).body.sheet.problems.join(' '), /No Excel estimating sheet was found/);
  assert.equal((await call('POST', `/api/opportunities/${lead}/calc`, { inputs: { on: ['demolition'] } }, est)).status, 400);
});

test('plans: SharePoint\'s own second copy of a plan file ("name 1.pdf", same size) is not listed twice, and an upload never makes one', async () => {
  const plans = await import('../server/plans.js');
  const id = await mk({ name: 'Bunnell Plans Job', gc: 'Plans GC', addr: await addrOk('9 Plan St', 'Bunnell', '32110') }); await call('POST', `/api/opportunities/${id}/status`, { status: 'Accepted' }, est);
  const o = await opp(id), dl = find('ByOther', YEAR, 'Plans GC', `${o.proposalId}_Bunnell Plans Job_Bunnell`, '01. DL'); assert.ok(dl);
  const body = Buffer.from('%PDF-1.4 combined set'), mine = add(dl.id, '01 CK Bunnell, FL- Combined- OTB BID SET.pdf', false, { size: body.length, bytes: body });
  // the estimator's upload of the same file: linked to the one already there, not copied as "… 1.pdf"
  const r = await call('POST', `/api/opportunities/${id}/plans`, body, est, '01 CK Bunnell, FL- Combined- OTB BID SET.pdf'); assert.equal(r.status, 200); await new Promise((res) => setTimeout(res, 300));
  assert.deepEqual(kids(dl.id).map((n) => n.name), ['01 CK Bunnell, FL- Combined- OTB BID SET.pdf']);
  assert.equal((await q('SELECT sp_item_id FROM opportunity_files WHERE id=$1', [r.body.fileId]))[0].sp_item_id, mine.id);
  // a copy SharePoint made earlier is left alone in the folder but listed once
  add(dl.id, '01 CK Bunnell, FL- Combined- OTB BID SET 1.pdf', false, { size: body.length, bytes: body }); add(dl.id, 'A-2.0 Other Sheet BID SET.pdf', false, { size: 9, bytes: Buffer.from('%PDF-1.4 ') });
  add(dl.id, '01 CK Bunnell, FL- Combined- OTB BID SET (2) (3).pdf', false, { size: body.length, bytes: body });   // saved again from Downloads
  add(dl.id, 'A-3.0 Sheet BID SET 1.pdf', false, { size: 12, bytes: Buffer.from('%PDF-1.4 abc') }); add(dl.id, 'A-3.0 Sheet BID SET 2.pdf', false, { size: 13, bytes: Buffer.from('%PDF-1.4 abcd') });   // not copies: different sizes
  assert.deepEqual((await plans.planSources(id)).map((p) => p.name), ['01 CK Bunnell, FL- Combined- OTB BID SET.pdf', 'A-2.0 Other Sheet BID SET.pdf', 'A-3.0 Sheet BID SET 1.pdf', 'A-3.0 Sheet BID SET 2.pdf']);
});

test('a subcontractor\'s W-9 and insurance are filed in ByOther / Subcontractors / <name>, never a project folder; an old project copy is moved there', async () => {
  const fs = await import('node:fs'), path = await import('node:path'), { UPLOAD_DIR } = await import('../server/documents.js'), sv = await import('../server/subVerify.js');
  await fs.promises.mkdir(UPLOAD_DIR, { recursive: true });
  const save = async (key, text) => { await fs.promises.writeFile(path.join(UPLOAD_DIR, key), Buffer.from('%PDF-1.4 ' + text)); return key; };
  const [{ id: subId }] = await q(`INSERT INTO subcontractors(name) VALUES ('Rivera Drywall LLC') RETURNING id`);
  const [{ id: pid }] = await q('SELECT id FROM projects LIMIT 1');
  // the COI was filed in a project folder before; the W-9 was never copied anywhere
  const projDir = SP.settings().root.reduce((at, n) => kids(at.id).find((x) => x.name === n) || add(at.id, n), nodes.get('root'));
  const old = add(add(projDir.id, 'Some Project').id, 'COI - rivera coi.pdf', false, { size: 10 });
  const [{ id: coi }] = await q(`INSERT INTO documents(category,name,mime,storage_key,project_id,sp_url) VALUES ('COI','rivera coi.pdf','application/pdf',$1,$2,$3) RETURNING id`, [await save('fil-coi.pdf', 'coi'), pid, item(old).webUrl]);
  const [{ id: w9 }] = await q(`INSERT INTO documents(category,name,mime,storage_key) VALUES ('W-9','rivera w9.pdf','application/pdf',$1) RETURNING id`, [await save('fil-w9.pdf', 'w9')]);
  await q('UPDATE subcontractors SET coi_document_id=$2, w9_document_id=$3 WHERE id=$1', [subId, coi, w9]);
  assert.deepEqual(await sv.fileComplianceDocs(), { filed: 2, removed: 1 });
  const folder = find(...SP.settings().root, 'Subcontractors', 'Rivera Drywall LLC'); assert.ok(folder);
  assert.deepEqual(kids(folder.id).map((n) => n.name).sort(), ['COI - rivera coi.pdf', 'W-9 - rivera w9.pdf']);
  assert.ok(!nodes.get(old.id));   // the project copy is gone (SharePoint keeps it in its recycle bin)
  const docs = await q('SELECT category, project_id, sp_url FROM documents WHERE id = ANY($1::uuid[]) ORDER BY category', [[coi, w9]]);
  assert.ok(docs.every((d) => d.project_id === null && /\/Subcontractors\/Rivera%20Drywall%20LLC\//.test(d.sp_url)), JSON.stringify(docs));
  assert.deepEqual(await sv.fileComplianceDocs(), { filed: 0, removed: 0 });   // run again: nothing to do
});

test('no "name 1.pdf": the same file again is used as it is, a different file of the same name gets "name (2)", and copies made before are removed', async () => {
  const id = await mk({ name: 'No Copies', gc: 'Copy GC', addr: await addrOk('7 Copy St', 'Orlando', '32801') });
  const f = await syncNow(id, true); assert.equal(f.linked, true);
  const dir = find('ByOther', YEAR, 'Copy GC', 'No Copies_Orlando', '02. Proposal'); assert.ok(dir);
  const pdfA = Buffer.from('%PDF-1.4 the proposal'), pdfB = Buffer.from('%PDF-1.4 the proposal, changed');
  const a = await SP.uploadFile(dir.id, 'byOther Proposal-No Copies.pdf', pdfA, 'application/pdf');
  const again = await SP.uploadFile(dir.id, 'byOther Proposal-No Copies.pdf', pdfA, 'application/pdf'); assert.equal(again.existed, true); assert.equal(again.id, a.id);
  const other = await SP.uploadFile(dir.id, 'BYOTHER Proposal-No Copies.pdf', pdfB, 'application/pdf');   // names are not case sensitive; nothing is written over
  assert.equal(other.name, 'BYOTHER Proposal-No Copies (2).pdf'); assert.notEqual(other.id, a.id); assert.equal(nodes.get(a.id).size, pdfA.length);
  // a file that is already another record's is never "the same file"
  const mine = await SP.uploadFile(dir.id, 'byOther Proposal-No Copies.pdf', pdfA, 'application/pdf', { skip: [a.id] }); assert.equal(mine.name, 'byOther Proposal-No Copies (3).pdf');
  assert.deepEqual(kids(dir.id).map((n) => n.name).sort(), ['BYOTHER Proposal-No Copies (2).pdf', 'byOther Proposal-No Copies (3).pdf', 'byOther Proposal-No Copies.pdf']);
  for (const x of [other, mine]) drop(x.id);
  // a copy SharePoint made before ("name 1.pdf", same size and content) is removed by the next sync; the lead's record of it points at the original
  const copy = add(dir.id, 'byOther Proposal-No Copies 1.pdf', false, { size: pdfA.length }), unit = add(dir.id, 'Unit 1.pdf', false, { size: 5 });
  const look = add(dir.id, 'byOther Proposal-No Copies 2.pdf', false, { size: pdfA.length, hash: 'different' });   // same size, different content: kept
  const [{ id: fid }] = await q(`INSERT INTO opportunity_files(opportunity_id,kind,name,mime,size,sp_item_id,sp_url) VALUES ($1,'Proposal','byOther Proposal-No Copies 1.pdf','application/pdf',$2,$3,$4) RETURNING id`, [id, pdfA.length, copy.id, item(copy).webUrl]);
  const s = await syncNow(id, true); assert.equal(s.sync.copies, 1, JSON.stringify(s.sync));
  assert.deepEqual(kids(dir.id).map((n) => n.name).sort(), ['Unit 1.pdf', 'byOther Proposal-No Copies 2.pdf', 'byOther Proposal-No Copies.pdf']); assert.ok(nodes.get(unit.id)); assert.ok(nodes.get(look.id));
  assert.deepEqual(await q('SELECT name, sp_item_id FROM opportunity_files WHERE id=$1', [fid]), [{ name: 'byOther Proposal-No Copies.pdf', sp_item_id: a.id }]);
  assert.ok((await q('SELECT body FROM opportunity_notes WHERE opportunity_id=$1', [id])).some((n) => /^Duplicate copies removed from the SharePoint folder/.test(n.body)));
  // when the original already belongs to another record, the copy's record is no longer listed (and removing that record never deletes the original)
  const copy2 = add(dir.id, 'byOther Proposal-No Copies 1.pdf', false, { size: pdfA.length });
  const [{ id: f2 }] = await q(`INSERT INTO opportunity_files(opportunity_id,kind,name,mime,size,sp_item_id,sp_url) VALUES ($1,'Proposal','dup.pdf','application/pdf',$2,$3,$4) RETURNING id`, [id, pdfA.length, copy2.id, item(copy2).webUrl]);
  assert.equal((await syncNow(id, true)).sync.copies, 1); assert.ok(!nodes.get(copy2.id));
  const r2 = (await q('SELECT sp_item_id, sp_removed_at FROM opportunity_files WHERE id=$1', [f2]))[0]; assert.equal(r2.sp_item_id, null); assert.ok(r2.sp_removed_at);
});

test('two different plan sets with the same name (an original and a revised one) each keep their own file; nothing is written over or lost', async () => {
  const fs = await import('node:fs'), path = await import('node:path'), { UPLOAD_DIR } = await import('../server/documents.js');
  const id = await mk({ name: 'Two Sets', gc: 'Set GC', addr: await addrOk('9 Set St', 'Orlando', '32801') });
  await fs.promises.mkdir(UPLOAD_DIR, { recursive: true });
  const put = async (key, text) => { await fs.promises.writeFile(path.join(UPLOAD_DIR, key), Buffer.from(text)); return Buffer.byteLength(text); };
  // both were uploaded before SharePoint was connected: waiting for the sync to back them up
  const s1 = await put('two-a.pdf', '%PDF-1.4 original set'), s2 = await put('two-b.pdf', '%PDF-1.4 revised set, more sheets');
  const [r1] = await q(`INSERT INTO opportunity_files(opportunity_id,kind,name,storage_key,mime,size,created_at) VALUES ($1,'Plans','Bid Set.pdf','two-a.pdf','application/pdf',$2,now()-interval '1 hour') RETURNING id`, [id, s1]);
  const [r2] = await q(`INSERT INTO opportunity_files(opportunity_id,kind,name,storage_key,mime,size,meta) VALUES ($1,'Plans','Bid Set.pdf','two-b.pdf','application/pdf',$2,'{"revision":true}') RETURNING id`, [id, s2]);
  await syncNow(id, true);
  const dl = find('ByOther', YEAR, 'Set GC', 'Two Sets_Orlando', '01. DL'); assert.deepEqual(kids(dl.id).map((n) => [n.name, n.size]).sort(), [['Bid Set (2).pdf', s2], ['Bid Set.pdf', s1]]);
  const rows = await q('SELECT id, name, sp_item_id FROM opportunity_files WHERE id = ANY($1::uuid[]) ORDER BY created_at', [[r1.id, r2.id]]);
  assert.deepEqual(rows.map((r) => r.name), ['Bid Set.pdf', 'Bid Set (2).pdf']); assert.notEqual(rows[0].sp_item_id, rows[1].sp_item_id);
  // the same plans pushed again after an upload are recognised, a different file of that name gets its own name
  const again = await folders.pushOpportunityFilePath(id, { kind: 'Plans', filename: 'Bid Set.pdf', filePath: path.join(UPLOAD_DIR, 'two-x.pdf'), size: await put('two-x.pdf', '%PDF-1.4 original set'), mime: 'application/pdf' });
  assert.equal(again.existed, true); assert.equal(again.name, 'Bid Set.pdf');
  const third = await folders.pushOpportunityFilePath(id, { kind: 'Plans', filename: 'Bid Set.pdf', filePath: path.join(UPLOAD_DIR, 'two-y.pdf'), size: await put('two-y.pdf', '%PDF-1.4 a third set'), mime: 'application/pdf' });
  assert.equal(third.name, 'Bid Set (3).pdf'); assert.equal(kids(dl.id).length, 3);
});

test('a revised plan set whose copy did not reach SharePoint is never tied to the original by its name, and same-size different files are not taken as the same', async () => {
  const fs = await import('node:fs'), path = await import('node:path'), { UPLOAD_DIR } = await import('../server/documents.js');
  const id = await mk({ name: 'Revised Set', gc: 'Rev GC', addr: await addrOk('11 Rev St', 'Orlando', '32801') });
  await syncNow(id, true); const dl = SP.settings() && find('ByOther', YEAR, 'Rev GC', 'Revised Set_Orlando', '01. DL'); assert.ok(dl);
  // the original is in the library only (the app's copy was removed after it was copied)
  const orig = add(dl.id, 'Bid Set.pdf', false, { size: 21, bytes: Buffer.from('%PDF-1.4 original 001') });
  await q(`INSERT INTO opportunity_files(opportunity_id,kind,name,mime,size,sp_item_id,sp_url) VALUES ($1,'Plans','Bid Set.pdf','application/pdf',21,$2,$3)`, [id, orig.id, item(orig).webUrl]);
  // the revised one, same name, is still only in the app
  const text = '%PDF-1.4 revised set with more sheets'; await fs.promises.writeFile(path.join(UPLOAD_DIR, 'rev-b.pdf'), text);
  const [rev] = await q(`INSERT INTO opportunity_files(opportunity_id,kind,name,storage_key,mime,size,meta) VALUES ($1,'Plans','Bid Set.pdf','rev-b.pdf','application/pdf',$2,'{"revision":true}') RETURNING id`, [id, Buffer.byteLength(text)]);
  await syncNow(id, true);
  const r = (await q('SELECT name, sp_item_id, storage_key FROM opportunity_files WHERE id=$1', [rev.id]))[0];
  assert.notEqual(r.sp_item_id, orig.id); assert.equal(r.name, 'Bid Set (2).pdf'); assert.equal(nodes.get(r.sp_item_id).size, Buffer.byteLength(text)); assert.equal(nodes.get(orig.id).size, 21);
  // same name and same size but different bytes: a file of its own
  const dir = find('ByOther', YEAR, 'Rev GC', 'Revised Set_Orlando', '02. Proposal'), p1 = Buffer.from('%PDF-1.4 AAAA'), p2 = Buffer.from('%PDF-1.4 BBBB');
  const a = await SP.uploadFile(dir.id, 'P.pdf', p1, 'application/pdf'), b = await SP.uploadFile(dir.id, 'P.pdf', p2, 'application/pdf'), c = await SP.uploadFile(dir.id, 'P.pdf', p1, 'application/pdf');
  assert.equal(b.name, 'P (2).pdf'); assert.equal(c.id, a.id); assert.equal(c.existed, true);
  // removing a proposal record whose SharePoint file another record still uses leaves that file in the folder
  const [x1] = await q(`INSERT INTO opportunity_files(opportunity_id,kind,name,mime,size,sp_item_id,sp_url) VALUES ($1,'Proposal','P.pdf','application/pdf',$2,$3,$4) RETURNING id`, [id, p1.length, a.id, a.webUrl]);
  const [x2] = await q(`INSERT INTO opportunity_files(opportunity_id,kind,name,mime,size,sp_item_id,sp_url) VALUES ($1,'Proposal','P copy.pdf','application/pdf',$2,$3,$4) RETURNING id`, [id, p1.length, a.id, a.webUrl]);
  const del = await call('POST', `/api/opportunities/${id}/proposals/remove`, { fileId: x2.id }, est); assert.equal(del.status, 200, JSON.stringify(del.body)); assert.equal(del.body.library, false);
  assert.ok(nodes.get(a.id)); assert.equal((await q('SELECT count(*)::int AS n FROM opportunity_files WHERE id=$1', [x1.id]))[0].n, 1);
});

test('a big plan set of the same name and size but different content is its own file; removing a record never deletes a hand-saved file that only shares its name', async () => {
  const fs = await import('node:fs'), path = await import('node:path'), { UPLOAD_DIR } = await import('../server/documents.js');
  const id = await mk({ name: 'Big Same', gc: 'Big GC', addr: await addrOk('13 Big St', 'Orlando', '32801') });
  await syncNow(id, true); const dl = find('ByOther', YEAR, 'Big GC', 'Big Same_Orlando', '01. DL');
  const size = 5 * 1024 * 1024, A = Buffer.alloc(size, 1), B = Buffer.alloc(size, 2);
  add(dl.id, 'Bid Set.zip', false, { size, bytes: A });
  await fs.promises.writeFile(path.join(UPLOAD_DIR, 'big-b.zip'), B); await fs.promises.writeFile(path.join(UPLOAD_DIR, 'big-a.zip'), A);
  const other = await folders.pushOpportunityFilePath(id, { kind: 'Plans', filename: 'Bid Set.zip', filePath: path.join(UPLOAD_DIR, 'big-b.zip'), size, mime: 'application/zip' });
  assert.equal(other.name, 'Bid Set (2).zip');   // same name and size, different bytes
  const same = await folders.pushOpportunityFilePath(id, { kind: 'Plans', filename: 'Bid Set.zip', filePath: path.join(UPLOAD_DIR, 'big-a.zip'), size, mime: 'application/zip' });
  assert.equal(same.existed, true); assert.equal(same.name, 'Bid Set.zip');   // the very same file is used as it is
  // a record whose copy never reached the library, and a different file of that name saved by hand: removing the record leaves the file
  const pd = find('ByOther', YEAR, 'Big GC', 'Big Same_Orlando', '02. Proposal'), hand = add(pd.id, 'Proposal.pdf', false, { size: 9 });
  await fs.promises.writeFile(path.join(UPLOAD_DIR, 'rec-p.pdf'), '%PDF-1.4 mine');
  const [rec] = await q(`INSERT INTO opportunity_files(opportunity_id,kind,name,storage_key,mime,size) VALUES ($1,'Proposal','Proposal.pdf','rec-p.pdf','application/pdf',13) RETURNING id`, [id]);
  const del = await call('POST', `/api/opportunities/${id}/proposals/remove`, { fileId: rec.id, itemId: hand.id }, est); assert.equal(del.status, 200, JSON.stringify(del.body));
  assert.equal(del.body.library, false); assert.ok(nodes.get(hand.id));
});

test('the sync never takes a hand-saved file of the same name and size but other content as a record\'s copy, and never removes the local file for it', async () => {
  const fs = await import('node:fs'), path = await import('node:path'), { UPLOAD_DIR, sha256 } = await import('../server/documents.js');
  const id = await mk({ name: 'Look Alike', gc: 'Alike GC', addr: await addrOk('15 Alike St', 'Orlando', '32801') });
  await syncNow(id, true); const dl = find('ByOther', YEAR, 'Alike GC', 'Look Alike_Orlando', '01. DL');
  const mine = Buffer.from('%PDF-1.4 the lead plans'), theirs = Buffer.from('%PDF-1.4 other content!'); assert.equal(mine.length, theirs.length);
  const hand = add(dl.id, 'Bid Set.pdf', false, { size: theirs.length, bytes: theirs });
  await fs.promises.writeFile(path.join(UPLOAD_DIR, 'alike.pdf'), mine);
  const [r] = await q(`INSERT INTO opportunity_files(opportunity_id,kind,name,storage_key,mime,size,sha256) VALUES ($1,'Plans','Bid Set.pdf','alike.pdf','application/pdf',$2,$3) RETURNING id`, [id, mine.length, sha256(mine)]);
  await syncNow(id, true);
  const row = (await q('SELECT name, sp_item_id FROM opportunity_files WHERE id=$1', [r.id]))[0];
  assert.notEqual(row.sp_item_id, hand.id); assert.equal(row.name, 'Bid Set (2).pdf'); assert.equal(Buffer.compare(nodes.get(row.sp_item_id).bytes, mine), 0); assert.equal(nodes.get(hand.id).name, 'Bid Set.pdf');
});

test('the same proposal for another GC of a bundled job is that GC\'s own record; a library file that cannot be read is left for the next sync, never taken as different', async () => {
  const fs = await import('node:fs'), path = await import('node:path'), { UPLOAD_DIR, sha256 } = await import('../server/documents.js');
  const id = await mk({ name: 'Two GCs', gc: 'Alpha GC', addr: await addrOk('17 Two St', 'Orlando', '32801') });
  await q(`UPDATE opportunities SET invitations=$2 WHERE id=$1`, [id, JSON.stringify([{ gc: 'Alpha GC' }, { gc: 'Beta GC' }])]);
  const pdf = mkPdf();
  const a = await call('POST', `/api/opportunities/${id}/files?kind=Proposal`, pdf, est, 'Price.pdf'); assert.equal(a.status, 200, JSON.stringify(a.body));
  const b = await call('POST', `/api/opportunities/${id}/files?kind=Proposal&gc=${encodeURIComponent('Beta GC')}`, pdf, est, 'Price.pdf'); assert.equal(b.status, 200, JSON.stringify(b.body));
  assert.notEqual(b.body.fileId, a.body.fileId); assert.equal((await q('SELECT meta FROM opportunity_files WHERE id=$1', [b.body.fileId]))[0].meta.gc, 'Beta GC');
  const again = await call('POST', `/api/opportunities/${id}/files?kind=Proposal`, pdf, est, 'Price.pdf'); assert.equal(again.body.fileId, a.body.fileId);   // the same file for the same GC: the one record
  // a library file of the same name and size that SharePoint will not hand over: the record is left as it is, no copy is made
  await syncNow(id, true); const dl = find('ByOther', YEAR, 'Alpha GC', 'Two GCs_Orlando', '01. DL');
  const body = Buffer.from('%PDF-1.4 plans here'), hand = add(dl.id, 'Plans.pdf', false, { size: body.length, bytes: body, unreadable: true });
  await fs.promises.writeFile(path.join(UPLOAD_DIR, 'unread.pdf'), body);
  const [r] = await q(`INSERT INTO opportunity_files(opportunity_id,kind,name,storage_key,mime,size,sha256) VALUES ($1,'Plans','Plans.pdf','unread.pdf','application/pdf',$2,$3) RETURNING id`, [id, body.length, sha256(body)]);
  await syncNow(id, true);
  const row = (await q('SELECT sp_item_id, storage_key, sp_removed_at FROM opportunity_files WHERE id=$1', [r.id]))[0];
  assert.deepEqual([row.sp_item_id, row.storage_key, row.sp_removed_at], [null, 'unread.pdf', null]); assert.deepEqual(kids(dl.id).map((n) => n.name), ['Plans.pdf']);
  delete hand.unreadable; await syncNow(id, true);   // readable again: it is the same file, so it is used as it is
  assert.equal((await q('SELECT sp_item_id FROM opportunity_files WHERE id=$1', [r.id]))[0].sp_item_id, hand.id); assert.deepEqual(kids(dl.id).map((n) => n.name), ['Plans.pdf']);
});

// Open The Project Folder goes through the app, which asks SharePoint where the folder is now
const openFolder = async (path, cookie, extra = {}) => { const r = await fetch(base + path, { redirect: 'manual', headers: { ...(cookie ? { cookie } : {}), ...extra } }); return { status: r.status, to: r.headers.get('location'), text: r.status === 302 ? '' : await r.text() }; };
test('the project folder button opens the folder where it is now, after it was renamed or moved, and every record follows it', async () => {
  const [p] = await q('SELECT id, sp_item_id, folder_url FROM projects WHERE opportunity_id=$1', [wing]); const code = 'C' + wingCode.slice(1), path = `/api/projects/${p.id}/folder/open`;
  let r = await openFolder(path, owner); assert.equal(r.status, 302); assert.equal(r.to, p.folder_url); assert.equal(item(nodes.get(p.sp_item_id)).webUrl, r.to);
  // the app renames the folder when the lead's name changes: the project's saved address follows at once
  await q(`UPDATE opportunities SET name='Wingstop Two' WHERE id=$1`, [wing]); await folders.ensureOpportunityFolder(wing);
  let [now] = await q('SELECT sp_path, folder_url FROM projects WHERE id=$1', [p.id]); assert.equal(now.sp_path, `ByOther/${YEAR}/Hayes GC/${code}_Wingstop Two_Orlando`); assert.match(now.folder_url, /Wingstop%20Two_Orlando$/);
  // moved by hand into another folder: the old address leads nowhere, the button finds it by its id and saves the new address everywhere
  const n = nodes.get(p.sp_item_id), old = item(n).webUrl; n.parent = add(find('ByOther', YEAR).id, 'Done Jobs').id;
  r = await openFolder(path, owner); assert.equal(r.status, 302); assert.notEqual(r.to, old); assert.equal(r.to, item(n).webUrl); assert.match(r.to, /Done%20Jobs/);
  [now] = await q('SELECT sp_path, folder_url FROM projects WHERE id=$1', [p.id]); assert.deepEqual([now.sp_path, now.folder_url], [`ByOther/${YEAR}/Done Jobs/${code}_Wingstop Two_Orlando`, r.to]);
  assert.equal((await q('SELECT folder_url FROM opportunities WHERE id=$1', [wing]))[0].folder_url, r.to);
  assert.equal((await openFolder(`/api/opportunities/${wing}/folder/open`, est)).to, r.to);
  // signed out, or a Project Manager not on the job: a page saying why, never SharePoint
  assert.equal((await openFolder(path)).status, 401);
  const pmId = (await q(`SELECT id FROM app_users WHERE email='pm@x.net'`))[0].id; let x = await openFolder(path, pm); assert.equal(x.status, 403); assert.match(x.text, /The Folder Could Not Be Opened/);
  await q('INSERT INTO project_members(project_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [p.id, pmId]);
  assert.equal((await openFolder(path, pm)).to, r.to);
  // deleted from the library: a Project Manager is told who can make it again; the owner's click makes it again and opens it
  drop(p.sp_item_id); x = await openFolder(path, pm); assert.equal(x.status, 404); assert.match(x.text, /no longer in SharePoint/);
  x = await openFolder(path, owner, { 'sec-fetch-site': 'cross-site' }); assert.equal(x.status, 404); assert.equal(find('ByOther', YEAR, 'Hayes GC', `${code}_Wingstop Two_Orlando`), null);   // a link from another website never makes a folder
  r = await openFolder(path, owner); assert.equal(r.status, 302); assert.ok(find('ByOther', YEAR, 'Hayes GC', `${code}_Wingstop Two_Orlando`)); assert.match(r.to, /Hayes%20GC\/C\d+_Wingstop%20Two_Orlando$/);
  [now] = await q('SELECT sp_item_id, folder_url FROM projects WHERE id=$1', [p.id]); assert.equal(now.folder_url, r.to); assert.ok(nodes.get(now.sp_item_id));
  assert.equal((await openFolder(path, pm)).to, r.to);
  // SharePoint down: a page saying so, and nothing saved is cleared
  graphDown = true; x = await openFolder(path, owner); graphDown = false; assert.equal(x.status, 502); assert.equal((await q('SELECT folder_url FROM projects WHERE id=$1', [p.id]))[0].folder_url, r.to);
});

test('the bid set: the BID SET plans in the job folder (or the plans uploaded on the lead by the bid day) and the proposal that was submitted', async () => {
  const [p] = await q('SELECT id, sp_item_id FROM projects WHERE opportunity_id=$1', [wing]); const get = async (who = owner) => (await call('GET', `/api/projects/${p.id}/bid-set`, null, who)).body;
  let b = await get(); assert.equal(b.submitted.version, 1); assert.equal(b.submitted.file.name, 'Final.pdf'); assert.match(b.submitted.file.url, new RegExp(`^/api/projects/${p.id}/lead-files/`)); assert.equal(b.plans, null);
  // plans uploaded on the lead: the one uploaded by the day of the bid, not one uploaded later
  const sub = (await q('SELECT submitted_date::text AS d FROM submissions WHERE opportunity_id=$1', [wing]))[0].d;
  const [early] = await q(`INSERT INTO opportunity_files(opportunity_id, kind, name, size, mime, sp_url, created_at) VALUES ($1,'Plans','Plans rev 1.pdf',10,'application/pdf','https://byother.sharepoint.com/x/Plans%20rev%201.pdf',($2::date - 1)::timestamptz + interval '15 hours') RETURNING id`, [wing, sub]);
  await q(`INSERT INTO opportunity_files(opportunity_id, kind, name, size, mime, sp_url, created_at) VALUES ($1,'Plans','Plans rev 2.pdf',10,'application/pdf','https://byother.sharepoint.com/x/Plans%20rev%202.pdf',($2::date + 3)::timestamptz + interval '15 hours')`, [wing, sub]);
  b = await get(); assert.deepEqual([b.plans.name, b.plans.from], ['Plans rev 1.pdf', 'Lead']); assert.ok(early);
  await q('UPDATE opportunity_files SET sp_removed_at=now() WHERE id=$1', [early.id]); assert.equal((await get()).plans, null);   // only a set uploaded after the bid: none is shown
  await q('UPDATE opportunity_files SET sp_removed_at=NULL WHERE id=$1', [early.id]);
  // a PDF named BID SET in 01. DL wins
  const folder = (await q('SELECT sp_item_id FROM opportunities WHERE id=$1', [wing]))[0].sp_item_id, dl = kids(folder).find((n) => n.name === '01. DL');
  add(dl.id, 'Wingstop BID SET.pdf', false, { size: 5 }); assert.equal((await get()).plans.from, 'Lead');   // what SharePoint held is remembered for a minute
  folders.forgetBidSets(); b = await get(); assert.deepEqual([b.plans.name, b.plans.from], ['Wingstop BID SET.pdf', 'SharePoint']); assert.match(b.plans.url, /BID%20SET\.pdf$/);
  // SharePoint down: the lead's plans, and a note
  graphDown = true; assert.equal((await get()).plans.from, 'SharePoint'); folders.forgetBidSets(); b = await get(); graphDown = false; assert.equal(b.plans.name, 'Plans rev 1.pdf'); assert.ok(b.problem);   // within the minute nothing is asked; after it, the note
  // a Project Manager not on the job cannot see it
  await q(`INSERT INTO app_users(email,name,role,password_hash) SELECT 'pm2@x.net','pm2','Project Manager',password_hash FROM app_users WHERE email='pm@x.net'`); const outsider = await login('pm2@x.net');
  assert.equal((await call('GET', `/api/projects/${p.id}/bid-set`, null, outsider)).status, 403);
});

test('Admin, AI Estimating: the owner chooses which file in the Estimating Sheet folder is the sheet; only that one is read, until it is gone', async () => {
  const ec = await import('../server/estimateChat.js'), { book: calcBook, SHEETS } = await import('./calcbook.js');
  const dir = find('ByOther', 'Estimating Sheet'); for (const k of kids(dir.id)) drop(k.id);
  const b = await calcBook(SHEETS()), v30 = add(dir.id, 'Estimating v3.0 - test.xlsx', false, { bytes: b, size: b.length }), v31 = add(dir.id, 'Estimating v3.1 - test.xlsx', false, { bytes: b, size: b.length });
  add(dir.id, 'notes.pdf', false, { bytes: Buffer.from('%PDF'), size: 4 });
  const setup = async (who = owner) => call('GET', '/api/estimating/setup', null, who);
  // no version chosen: every readable file is read, as before
  let s = (await setup()).body; assert.equal(s.sheet.choice, null); assert.deepEqual(s.sheet.all.map((f) => [f.name, f.version, f.readable, f.used]), [['Estimating v3.1 - test.xlsx', 'v3.1', true, true], ['Estimating v3.0 - test.xlsx', 'v3.0', true, true], ['notes.pdf', null, false, false]]);   // highest version first; a file that is not read is not marked read
  assert.deepEqual(s.sheet.inUse, ['Estimating v3.0 - test.xlsx', 'Estimating v3.1 - test.xlsx']);
  assert.equal((await setup(est)).status, 403);
  assert.equal((await (await import('../server/calc/index.js')).workbookInUse(await ec.estimatingSheet({ fresh: true }))).wb.version, 'v3.1');   // with no choice the calculator uses the highest version
  // only the owner chooses; a file that cannot be read or is not in the folder is refused
  assert.equal((await call('PUT', '/api/estimating/setup/sheet', { id: v31.id }, est)).status, 403);
  assert.match((await call('PUT', '/api/estimating/setup/sheet', { id: [...kids(dir.id)].find((k) => k.name === 'notes.pdf').id }, owner)).body.error, /notes\.pdf cannot be read/);
  assert.match((await call('PUT', '/api/estimating/setup/sheet', { id: 'nope' }, owner)).body.error, /no longer in the Estimating Sheet folder/);
  s = (await call('PUT', '/api/estimating/setup/sheet', { id: v31.id }, owner)).body; assert.deepEqual([s.sheet.choice.name, s.sheet.choice.setBy, s.sheet.inUse, s.sheet.problems], ['Estimating v3.1 - test.xlsx', 'owner', ['Estimating v3.1 - test.xlsx'], []]);
  // the AI, the chat page and the Price Calculator use only the chosen version
  const sys = await ec.systemPrompt(await ec.estimatingSheet()); assert.match(sys, /## File: Estimating v3\.1 - test\.xlsx/); assert.ok(!/Estimating v3\.0/.test(sys));
  const [{ id: lead }] = await q(`INSERT INTO opportunities(name,gc_name,city,status,source_key) VALUES ('Version Job','GC','Orlando','Accepted','ver1') RETURNING id`);
  const page = (await call('GET', `/api/opportunities/${lead}/estimate-chat`, null, est)).body; assert.deepEqual([page.sheet.chosen, page.sheet.files.map((f) => f.name)], ['Estimating v3.1 - test.xlsx', ['Estimating v3.1 - test.xlsx']]);
  assert.equal((await call('GET', `/api/opportunities/${lead}/calc`, null, est)).body.sheet.version, 'v3.1');
  // back to the earlier version
  s = (await call('PUT', '/api/estimating/setup/sheet', { id: v30.id }, owner)).body; assert.deepEqual(s.sheet.inUse, ['Estimating v3.0 - test.xlsx']);
  assert.equal((await call('GET', `/api/opportunities/${lead}/calc`, null, est)).body.sheet.version, 'v3.0');
  // the chosen file is deleted from the folder: every file is read again, and everyone is told why
  drop(v30.id); s = (await setup()).body; assert.equal(s.sheet.choice, null); assert.deepEqual(s.sheet.inUse, ['Estimating v3.1 - test.xlsx']);
  assert.match(s.sheet.problems.join(' '), /The sheet chosen in Admin \(Estimating v3\.0 - test\.xlsx\) is no longer in the Estimating Sheet folder/);
  s = (await call('PUT', '/api/estimating/setup/sheet', { id: null }, owner)).body; assert.ok(!/chosen in Admin/.test(s.sheet.problems.join(' ')));
  for (const k of kids(dir.id)) drop(k.id); await ec.estimatingSheet({ fresh: true });
});
