import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { applyAll } from '../db/migrate.js';
process.env.DATABASE_URL ||= 'postgres://bo_test:bo_test_pw@localhost/byother_test';
const { pool, q } = await import('../server/db.js');
const { server } = await import('../server/index.js');
const { hashPassword } = await import('../server/auth.js');
const addr = await import('../server/address.js');

let base, owner, asst, pm, emp, gc, trade;
const census = async (url) => { const u = new URL(url), street = u.searchParams.get('street'); const hit = !/nowhere/i.test(street);
  if (u.pathname !== '/geocoder/locations/address') return { ok: false, status: 404, json: async () => ({}) };   // the Census service answers 404 at any other address
  return { ok: true, json: async () => ({ result: { addressMatches: hit ? [{ matchedAddress: street, addressComponents: { city: u.searchParams.get('city').toUpperCase(), state: u.searchParams.get('state'), zip: u.searchParams.get('zip') } }] : [] } }) }; };
const call = async (method, path, body, cookie) => { const r = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: r.status, body: b }; };
const login = async (email) => (await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'correct horse battery' }) })).headers.get('set-cookie').split(';')[0];
const verified = async (street, city, zip, kind = 'project', state = 'FL', who = asst) => { const r = (await call('POST', '/api/address/verify', { street, city, state, zip, kind }, who)).body; assert.equal(r.verified, true, JSON.stringify(r)); return { ...r.address, token: r.token }; };

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); await applyAll(pool);
  const h = await hashPassword('correct horse battery');
  for (const [e, r] of [['owner@x.net', 'Super Admin'], ['asst@x.net', 'Exec Assistant'], ['pm@x.net', 'Project Manager']]) await q('INSERT INTO app_users(email,name,role,password_hash) VALUES ($1,$2,$3,$4)', [e, e.split('@')[0], r, h]);
  addr.setAddressFetch(census);
  [gc] = await q(`INSERT INTO gcs(name) VALUES ('GC') RETURNING id`); [trade] = await q(`INSERT INTO trades(name,sort) VALUES ('Demo',1) RETURNING id`);
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
  owner = await login('owner@x.net'); asst = await login('asst@x.net'); pm = await login('pm@x.net');
});
after(async () => { server.close(); await pool.end(); });

test('the address box works for every office role, in three kinds: project (Florida only), GC and other (any state)', async () => {
  assert.equal((await call('POST', '/api/address/verify', { street: '1 Main St', city: 'Orlando', state: 'FL', zip: '32801', kind: 'other' }, pm)).body.verified, true);
  assert.equal((await call('POST', '/api/address/verify', { street: '1 Peachtree St', city: 'Atlanta', state: 'GA', zip: '30303', kind: 'other' }, asst)).body.verified, true);   // a vendor can be anywhere
  const fl = (await call('POST', '/api/address/verify', { street: '1 Peachtree St', city: 'Atlanta', state: 'GA', zip: '30303', kind: 'project' }, asst)).body; assert.equal(fl.verified, false); assert.match(fl.errors[0], /Florida/);
  assert.equal((await call('POST', '/api/address/verify', { street: '1 Main St', city: 'Orlando', state: 'FL', zip: '32801' })).status, 401);
});

test('a new project takes street, city, state and ZIP with the green check; the one-line address is gone from the form', async () => {
  const body = { name: 'Wingstop', gcId: gc.id, client: 'C', retainagePct: 10, trades: [{ tradeId: trade.id, amount: 1000 }] };
  const none = await call('POST', '/api/projects', { ...body, addr: {} }, asst); assert.equal(none.status, 400); assert.match(none.body.error, /Project address is required/);
  const unchecked = await call('POST', '/api/projects', { ...body, addr: { street: '1200 13th St', city: 'St Cloud', state: 'FL', zip: '34769' } }, asst); assert.equal(unchecked.status, 400); assert.match(unchecked.body.error, /Verify/);
  const out = await call('POST', '/api/projects', { ...body, addr: { street: '1200 13th St', city: 'St Cloud', state: 'GA', zip: '34769', token: 'census.fake' } }, asst); assert.equal(out.status, 400);
  const a = await verified('1200 13th St', 'St Cloud', '34769'); const r = await call('POST', '/api/projects', { ...body, addr: a }, asst); assert.equal(r.status, 200, JSON.stringify(r.body));
  const p = (await call('GET', `/api/projects/${r.body.id}`, null, asst)).body.project;
  assert.deepEqual(p.addr, { street: '1200 13th St', city: 'St Cloud', state: 'FL', zip: '34769', verified: true }); assert.equal(p.address, '1200 13th St, St Cloud, FL 34769');
  assert.equal((await call('GET', '/api/projects', null, asst)).body.find((x) => x.id === r.body.id).address, '1200 13th St, St Cloud, FL 34769');
  // a token for one address cannot be reused for another
  const other = await call('POST', '/api/projects', { ...body, name: 'Other', addr: { ...a, street: '99 Elsewhere Rd' } }, asst); assert.equal(other.status, 400);
});

test('editing a project: an unchanged checked address is kept, a changed one needs a new check, name-only edits do not touch it', async () => {
  const a = await verified('50 Oak Ave', 'Orlando', '32801'); const id = (await call('POST', '/api/projects', { name: 'Oak', gcId: gc.id, client: 'C', addr: a, trades: [{ tradeId: trade.id, amount: 500 }] }, asst)).body.id;
  assert.equal((await call('PUT', `/api/projects/${id}`, { name: 'Oak Ave Job' }, asst)).status, 200);
  assert.equal((await call('PUT', `/api/projects/${id}`, { addr: { street: '50 Oak Ave', city: 'Orlando', state: 'FL', zip: '32801' } }, asst)).status, 200);   // same address, already checked
  const moved = await call('PUT', `/api/projects/${id}`, { addr: { street: '51 Oak Ave', city: 'Orlando', state: 'FL', zip: '32801' } }, asst); assert.equal(moved.status, 400);
  const b = await verified('51 Oak Ave', 'Orlando', '32801'); assert.equal((await call('PUT', `/api/projects/${id}`, { addr: b }, asst)).status, 200);
  assert.equal((await call('GET', `/api/projects/${id}`, null, asst)).body.project.addr.street, '51 Oak Ave');
  assert.equal((await call('PUT', `/api/projects/${id}`, { addr: {} }, asst)).status, 400);   // a project always has an address
});

test('vendors and subcontractors take the same address (any state, optional); an old one-line address is split up and marked unchecked', async () => {
  const a = await verified('1 Peachtree St', 'Atlanta', '30303', 'other', 'GA');
  const v = await call('POST', '/api/admin/suppliers', { name: 'Atlanta Supply', provider_type: 'Materials', addr: a }, asst); assert.equal(v.status, 200, JSON.stringify(v.body));
  const row = (await call('GET', '/api/admin/suppliers', null, asst)).body.find((x) => x.name === 'Atlanta Supply');
  assert.deepEqual([row.address, row.city, row.state, row.zip, row.address_verified], ['1 Peachtree St', 'Atlanta', 'GA', '30303', true]);
  assert.equal((await call('POST', '/api/admin/subcontractors', { name: 'No Address Sub' }, asst)).status, 200);   // optional
  assert.equal((await call('POST', '/api/admin/subcontractors', { name: 'Unchecked Sub', addr: { street: '5 Fake St', city: 'Miami', state: 'FL', zip: '33101' } }, asst)).status, 400);
  const legacy = await call('POST', '/api/admin/subcontractors', { name: 'Old Sub', address: '8001 South Orange Blossom Trail, Suite 606, Orlando, FL 32809' }, asst); assert.equal(legacy.status, 200);
  const o = (await call('GET', '/api/admin/subcontractors', null, asst)).body.find((x) => x.name === 'Old Sub'); assert.deepEqual([o.address, o.city, o.state, o.zip, o.address_verified], ['8001 South Orange Blossom Trail, Suite 606', 'Orlando', 'FL', '32809', false]);
  assert.equal((await call('PUT', `/api/admin/subcontractors/${legacy.body.id}`, { phone: '407-555-0100' }, asst)).status, 200);   // editing the phone leaves the address alone
  assert.equal((await call('GET', '/api/admin/subcontractors', null, asst)).body.find((x) => x.name === 'Old Sub').city, 'Orlando');
  const clear = await call('PUT', `/api/admin/suppliers/${v.body.id}`, { addr: {} }, asst); assert.equal(clear.status, 200); assert.equal(clear.body.city, null);
  const fake = await call('PUT', `/api/admin/suppliers/${v.body.id}`, { address_verified: true, city: 'Nowhere' }, asst); assert.equal(fake.status, 400);   // the checked flag cannot be set directly
});

test('the old single-line project address is split in the migration and by older callers', async () => {
  const r = await call('POST', '/api/projects', { name: 'Legacy', gcId: gc.id, client: 'C', address: '10 Pine St, Tampa, FL 33602', trades: [{ tradeId: trade.id, amount: 100 }] }, asst); assert.equal(r.status, 200);
  const p = (await call('GET', `/api/projects/${r.body.id}`, null, asst)).body.project; assert.deepEqual(p.addr, { street: '10 Pine St', city: 'Tampa', state: 'FL', zip: '33602', verified: false });
  const odd = await call('POST', '/api/projects', { name: 'Odd', gcId: gc.id, client: 'C', address: 'A', trades: [{ tradeId: trade.id, amount: 100 }] }, asst); assert.equal(odd.status, 200);
  assert.equal((await call('GET', `/api/projects/${odd.body.id}`, null, asst)).body.project.addr.street, 'A');
  // the migration's text split gives the same answer
  const [m] = await q(`SELECT trim((regexp_match('8001 South Orange Blossom Trail, Suite 606, Orlando, FL 32809', '^(.+),\\s*([^,]+),\\s*([A-Za-z]{2})(?:\\s+(\\d{5})(?:-\\d{4})?)?\\.?$'))[1]) AS street`); assert.equal(m.street, '8001 South Orange Blossom Trail, Suite 606');
});

test('an address missing its state (or not found) is looked up and offered with how sure the match is; nothing is used until the person picks it', async () => {
  const seen = [];
  addr.setAddressFetch(async (url) => { const u = new URL(url); seen.push(u.pathname);
    if (u.pathname.endsWith('/onelineaddress')) { const line = u.searchParams.get('address');
      const m = /35995/.test(line) ? [{ matchedAddress: '35995 US HWY 27, HAINES CITY, FL, 33844', addressComponents: { city: 'HAINES CITY', state: 'FL', zip: '33844' } }, { matchedAddress: '35959 US HWY 27, HAINES CITY, FL, 33844', addressComponents: { city: 'HAINES CITY', state: 'FL', zip: '33844' } }] : [];
      return { ok: true, json: async () => ({ result: { addressMatches: m } }) }; }
    return census(url); });
  try {
    // a GC address with no state: two found, the right street number first and confident, the other one a poor match
    let r = (await call('POST', '/api/address/verify', { street: '35995 Highway 27 North', city: 'Haines City', state: '', zip: '', kind: 'gc' }, asst)).body;
    assert.equal(r.verified, false); assert.match(r.errors[0], /state/); assert.equal(r.suggestions.length, 2);
    assert.equal(r.suggestions[0].address.street, '35995 Us Hwy 27'); assert.equal(r.suggestions[0].address.zip, '33844'); assert.equal(r.suggestions[0].address.state, 'FL'); assert.ok(r.suggestions[0].confidence >= 0.85, String(r.suggestions[0].confidence));
    assert.ok(r.suggestions[1].confidence < 0.5); assert.equal(r.suggestions[1].address.street, '35959 Us Hwy 27');
    // the one picked saves with its token, like any checked address
    const pick = r.suggestions[0], p = await call('POST', '/api/projects', { name: 'Taco Bell', gcId: gc.id, client: 'C', retainagePct: 10, trades: [{ tradeId: trade.id, amount: 1000 }], addr: { ...pick.address, token: pick.token } }, asst); assert.equal(p.status, 200, JSON.stringify(p.body));
    // not found as typed: the near ones are offered, and "use it as entered" is still possible
    r = (await call('POST', '/api/address/verify', { street: '35995 Nowhere Hwy 27', city: 'Haines City', state: 'FL', zip: '33844', kind: 'project' }, asst)).body;
    assert.equal(r.noMatch, true); assert.match(r.errors[0], /Did you mean/); assert.ok(r.suggestions.length >= 1); assert.ok(r.token);
    // nothing to look up when the street has no number
    r = (await call('POST', '/api/address/verify', { street: 'Main', city: 'Tampa', state: '', zip: '', kind: 'gc' }, asst)).body; assert.equal(r.suggestions, undefined);
  } finally { addr.setAddressFetch(census); }
  assert.ok(seen.some((p) => p.endsWith('/onelineaddress')));
  // East and West Main: both offered as possible, with the street Census found; a typed suite is kept
  addr.setAddressFetch(async () => ({ ok: true, json: async () => ({ result: { addressMatches: [{ matchedAddress: '100 E MAIN ST, TAMPA, FL, 33602', addressComponents: { city: 'TAMPA', state: 'FL', zip: '33602' } }, { matchedAddress: '100 W MAIN ST, TAMPA, FL, 33602', addressComponents: { city: 'TAMPA', state: 'FL', zip: '33602' } }] } }) }));
  try {
    const r = (await call('POST', '/api/address/verify', { street: '100 Main St Suite 210', city: 'Tampa', state: '', zip: '', kind: 'gc' }, asst)).body;
    assert.deepEqual(r.suggestions.map((x) => x.address.street).sort(), ['100 E Main St Suite 210', '100 W Main St Suite 210']); assert.ok(r.suggestions.every((x) => x.confidence < 0.85));
    const one = await addr.suggestAddresses({ street: '100 E Main St Suite 210', city: 'Tampa' }); assert.equal(one[0].address.street, '100 E Main St Suite 210'); assert.ok(one[0].confidence >= 0.85); assert.ok(one[1].confidence < 0.85); assert.equal(one[1].address.street, '100 W Main St Suite 210');   // a direction typed after the number is not a house letter   // typed exactly: that one stays sure
  } finally { addr.setAddressFetch(census); }
  assert.equal(addr.matchConfidence({ street: '12-A Oak St Suite 4', city: 'Tampa' }, { street: '12 Oak St', city: 'Tampa', zip: '33602' }), 1);
  assert.ok(addr.matchConfidence({ street: '100 E Main St', city: 'Tampa' }, { street: '100 W Main St', city: 'Tampa', zip: '33602' }) < 0.85);   // the other side of town
  // street names that contain a unit word are not units
  addr.setAddressFetch(async (url) => { const line = new URL(url).searchParams.get('address'); return { ok: true, json: async () => ({ result: { addressMatches: [{ matchedAddress: line.split(',')[0].toUpperCase() + ', TITUSVILLE, FL, 32780', addressComponents: { city: 'TITUSVILLE', state: 'FL', zip: '32780' } }] } }) }; });
  try { for (const st of ['505 Space Commerce Way', '100 Unit Rd', '200 Building Dr']) { const [x] = await addr.suggestAddresses({ street: st, city: 'Titusville' }); assert.equal(x.address.street, st); }
    const [y] = await addr.suggestAddresses({ street: '505 Space Commerce Way Unit B', city: 'Titusville' }); assert.equal(y.address.street, '505 Space Commerce Way Unit B');
    for (const st of ['12541 FL-535', '1000 FL A1A', '12541 FL 535', '1200 FL 436']) { const [z] = await addr.suggestAddresses({ street: st, city: 'Titusville' }); assert.equal(z.address.street, st); }   // Florida state roads, not floors
    for (const st of ['505 Space Commerce Way Suite PH', '505 Space Commerce Way Fl 2', '505 Space Commerce Way Apt-3', '505 Space Commerce Way Floor 2A']) { const [z] = await addr.suggestAddresses({ street: st, city: 'Titusville' }); assert.equal(z.address.street, st); } } finally { addr.setAddressFetch(census); }
  addr.setAddressFetch(async () => ({ ok: true, json: async () => ({ result: { addressMatches: [{ matchedAddress: '12 OAK ST, TAMPA, FL, 33602', addressComponents: { city: 'TAMPA', state: 'FL', zip: '33602' } }] } }) }));
  try { const [x] = await addr.suggestAddresses({ street: '12-A Oak Street Fl 2, Suite 4', city: 'Tampa' }); assert.equal(x.address.street, '12-A Oak St Fl 2 Suite 4'); } finally { addr.setAddressFetch(census); }
  assert.ok(addr.matchConfidence({ street: '100 Main St', city: 'Tampa' }, { street: '100 Main Ave', city: 'Tampa', zip: '33602' }) < 0.85);
  assert.equal(addr.matchConfidence({ street: '1401 S Hiawassee Rd', city: 'Orlando' }, { street: '1401 South Hiawassee Road', city: 'Orlando', zip: '32835' }), 1);
});

test('the map point for a jobsite comes from the Census address lookup at its right web address, then the one-line lookup; a service out of reach says so', async () => {
  const seen = [];
  addr.setAddressFetch(async (url) => { const u = new URL(url); seen.push(u.pathname);
    if (u.pathname === '/geocoder/locations/address') return { ok: true, json: async () => ({ result: { addressMatches: /Columbus/.test(u.searchParams.get('street')) ? [{ coordinates: { x: -82.483039740181, y: 27.966628323355 }, addressComponents: { zip: '33607' } }] : [] } }) };
    if (u.pathname === '/geocoder/locations/onelineaddress') return { ok: true, json: async () => ({ result: { addressMatches: /Kennedy/.test(u.searchParams.get('address')) ? [{ coordinates: { x: -82.5, y: 27.95 } }] : [] } }) };
    return { ok: false, status: 404, json: async () => ({}) }; });
  try {
    assert.deepEqual(await addr.geocode({ street: '2318 W Columbus Dr', city: 'Tampa', state: 'FL', zip: '33607' }), { lat: 27.966628, lng: -82.48304 });
    assert.deepEqual(seen, ['/geocoder/locations/address']);
    assert.deepEqual(await addr.geocode({ street: '100 W Kennedy Blvd', city: 'Tampa', state: 'FL' }), { lat: 27.95, lng: -82.5 });   // found by the one-line lookup
    assert.equal(await addr.geocode({ street: '1 Nowhere Rd', city: 'Tampa', state: 'FL' }), null);
    addr.setAddressFetch(async () => { throw new Error('offline'); });
    await assert.rejects(addr.geocode({ street: '2318 W Columbus Dr', city: 'Tampa', state: 'FL' }), /could not be reached/);
  } finally { addr.setAddressFetch(census); }
});

test('an address that Census only finds in another ZIP, or as more than one street, is never checked quietly: the person picks, and the map lookup finds nothing', async () => {
  addr.setAddressFetch(async (url) => { const u = new URL(url);
    if (u.pathname === '/geocoder/locations/address') { const st = u.searchParams.get('street');
      const m = /Robinson/.test(st) ? [{ matchedAddress: '200 W ROBINSON ST, ORLANDO, FL, 32835', coordinates: { x: -81.46, y: 28.54 }, addressComponents: { city: 'ORLANDO', state: 'FL', zip: '32835' } }]
        : /Pine/.test(st) ? ['E', 'W'].map((d) => ({ matchedAddress: `10 ${d} PINE ST, ORLANDO, FL, 32801`, coordinates: { x: d === 'E' ? -81.37 : -81.38, y: 28.54 }, addressComponents: { city: 'ORLANDO', state: 'FL', zip: '32801' } })) : [];
      return { ok: true, json: async () => ({ result: { addressMatches: m } }) }; }
    return { ok: true, json: async () => ({ result: { addressMatches: [] } }) }; });
  try {
    const r = await addr.verifyAddress({ street: '200 W Robinson St', city: 'Orlando', state: 'FL', zip: '32801' }, { florida: true });
    assert.equal(r.verified, false); assert.match(r.errors[0], /another ZIP/);
    assert.equal(await addr.geocode({ street: '200 W Robinson St', city: 'Orlando', state: 'FL', zip: '32801' }), null);
    assert.equal((await addr.verifyAddress({ street: '10 Pine St', city: 'Orlando', state: 'FL', zip: '32801' }, { florida: true })).verified, false);
    assert.equal(await addr.geocode({ street: '10 Pine St', city: 'Orlando', state: 'FL' }), null);
  } finally { addr.setAddressFetch(census); }
});
