// One job, several GCs. The same project often arrives once for each GC that invited us, and we quote it once with the same prices.
// A bundle is ONE lead: the main lead keeps the proposal and the submission, and lists every GC we pitched. Any of those GCs can award it.
// The other rows stay in the database (nothing is deleted) but point at the main lead through merged_into and are hidden from every list.
import { q, tx } from './db.js';
import { HttpError, bad } from './http.js';
import * as R from '../src/lib/bidrules.ts';
import * as folders from './folders.js';
import { asUser } from './statusTimes.js';

const OPEN = ['New', 'Reviewing', 'Accepted', 'Started', 'Submitted'];
const RANK = { Submitted: 5, Started: 4, Accepted: 3, Reviewing: 2, New: 1 };
const note = (t, id, user, body) => t(`INSERT INTO opportunity_notes(opportunity_id,user_id,kind,body) VALUES ($1,$2,'System',$3)`, [id, user?.id ?? null, body]);
const who = (u) => u?.name || u?.email || 'the system';

export const gcList = (o) => R.gcNames(o.gc_name, o.invitations);
const jobOf = (o) => ({ name: o.name, city: o.city, address: o.address, threadId: o.gmail_thread_id });
// the GC's own entry in the invitation list, built from the lead's contact fields
const ownInvite = (o) => ({ gc: o.gc_name, contactName: o.contact_name || '', email: o.contact_email || '', phone: o.contact_phone || '', link: o.invitation_link || '', threadId: o.gmail_thread_id || null, nda: false });
const additional = (primaryGc, invs) => invs.filter((x) => R.gcKey(x.gc) !== R.gcKey(primaryGc)).map((x) => x.gc).join('; ') || null;

async function submissionCounts(ids) {
  const rows = await q('SELECT opportunity_id, COUNT(*)::int AS n FROM submissions WHERE opportunity_id = ANY($1::uuid[]) AND voided_at IS NULL GROUP BY 1', [ids]);
  return new Map(rows.map((r) => [r.opportunity_id, r.n]));
}
const score = (o, subs) => (o.project_id ? 1000 : 0) + (subs.get(o.id) ? 500 : 0) + (o.proposal_id ? 100 : 0) + (RANK[o.status] || 0) * 10;

// Jobs that appear under more than one GC. Two leads are linked when they are the same job under different GCs.
export async function findDuplicates() {
  // a job already split into one proposal per GC is not offered for bundling again
  const rows = await q(`SELECT o.*, u.name AS estimator FROM opportunities o LEFT JOIN app_users u ON u.id=o.estimator_id WHERE o.merged_into IS NULL AND o.split_group IS NULL AND o.status = ANY($1::text[]) ORDER BY o.created_at`, [OPEN]);
  const subs = await submissionCounts(rows.map((r) => r.id)), parent = rows.map((_, i) => i), find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) if (R.gcKey(rows[i].gc_name) !== R.gcKey(rows[j].gc_name) && R.sameJob(jobOf(rows[i]), jobOf(rows[j]))) parent[find(j)] = find(i);
  const groups = new Map(); rows.forEach((r, i) => (groups.get(find(i)) ?? groups.set(find(i), []).get(find(i))).push(r));
  const out = [];
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const ranked = [...g].sort((a, b) => score(b, subs) - score(a, subs)), primary = ranked[0];
    const own = g.filter((o) => subs.get(o.id) || o.proposal_id || o.project_id);
    const blocked = own.length > 1 ? `${own.length} of these already have their own proposal or submission, so they cannot be joined automatically. Open them and decide which one to keep.` : null;
    out.push({ primaryId: primary.id, blocked, leads: ranked.map((o) => ({ id: o.id, name: o.name, gc: o.gc_name, city: o.city, address: o.address, due: o.due_date, status: o.status, tier: o.tier, proposalId: o.proposal_id, submissions: subs.get(o.id) || 0, estimator: o.estimator })) });
  }
  return out;
}

// Leads that look like the one about to be entered, under another GC (asked before a new lead is saved).
export async function similarFor(spec) {
  const gc = String(spec.gc || '').trim(); if (!String(spec.name || '').trim()) return [];
  const rows = await q(`SELECT id, name, gc_name, city, address, due_date, status, invitations, gmail_thread_id FROM opportunities WHERE merged_into IS NULL AND split_group IS NULL AND status = ANY($1::text[])`, [OPEN]);
  const mine = { name: spec.name, city: spec.city || '', address: spec.address || '' };
  return rows.filter((o) => R.gcKey(o.gc_name) !== R.gcKey(gc) && !gcList(o).some((g) => R.gcKey(g) === R.gcKey(gc)) && R.sameJob(jobOf(o), mine))
    .map((o) => ({ id: o.id, name: o.name, gc: o.gc_name, gcs: gcList(o), city: o.city, due: o.due_date, status: o.status }));
}

// Joins `otherIds` into the main lead. Everything on the others (notes, files, messages, takeoffs, trades considered) moves to the main lead.
export async function mergeInto(user, primaryId, otherIds, { folderPerGc } = {}) {
  const others = [...new Set(otherIds || [])].filter((x) => x !== primaryId);
  if (!others.length) throw bad('Choose at least one more lead to join.');
  if (others.length > 8) throw bad('Join up to 8 leads at a time.');
  const ids = [primaryId, ...others].sort();
  const done = await tx(async (t) => {
    const rows = await t('SELECT * FROM opportunities WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [ids]);
    if (rows.length !== ids.length) throw new HttpError(404, 'Opportunity not found.');
    const by = new Map(rows.map((r) => [r.id, r])), main = by.get(primaryId);
    for (const o of rows) {
      if (o.merged_into) throw new HttpError(409, `${o.name} (${o.gc_name}) is already part of another bundle.`);
      if (!OPEN.includes(o.status)) throw new HttpError(409, `${o.name} (${o.gc_name}) is ${o.status}. Only open leads can be bundled.`);
      if (o.project_id) throw new HttpError(409, `${o.name} (${o.gc_name}) already has a project.`);
    }
    for (const id of others) {
      const o = by.get(id);
      const [{ n }] = await t('SELECT COUNT(*)::int AS n FROM submissions WHERE opportunity_id=$1', [id]);
      if (n || o.proposal_id) throw new HttpError(409, `${o.name} (${o.gc_name}) has its own proposal or submission. Keep that one as the main lead and join the others into it.`);
    }
    const invs = Array.isArray(main.invitations) ? [...main.invitations] : [];
    if (!invs.some((x) => R.gcKey(x.gc) === R.gcKey(main.gc_name))) invs.unshift(ownInvite(main));
    const joined = [];
    for (const id of others) {
      const o = by.get(id), list = Array.isArray(o.invitations) && o.invitations.length ? o.invitations : [ownInvite(o)];
      if (!list.some((x) => R.gcKey(x.gc) === R.gcKey(o.gc_name))) list.unshift(ownInvite(o));
      for (const inv of list) { const i = invs.findIndex((x) => R.gcKey(x.gc) === R.gcKey(inv.gc)); if (i < 0) invs.push(inv); else for (const k of ['contactName', 'email', 'phone', 'link', 'threadId']) if (inv[k] && !invs[i][k]) invs[i][k] = inv[k]; }
      joined.push(o);
      await t('UPDATE opportunity_notes SET opportunity_id=$1 WHERE opportunity_id=$2', [primaryId, id]);
      await t('UPDATE opportunity_files SET opportunity_id=$1 WHERE opportunity_id=$2', [primaryId, id]);
      await t('UPDATE communications SET opportunity_id=$1 WHERE opportunity_id=$2', [primaryId, id]);
      await t('UPDATE takeoff_runs SET opportunity_id=$1 WHERE opportunity_id=$2', [primaryId, id]);
      await t('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) SELECT $1, trade_id FROM opportunity_considered_trades WHERE opportunity_id=$2 ON CONFLICT DO NOTHING', [primaryId, id]);
      await t(`UPDATE record_links SET record_id=$1 WHERE kind='opportunity' AND record_id=$2 AND NOT EXISTS (SELECT 1 FROM record_links x WHERE x.owner_kind=record_links.owner_kind AND x.owner_id=record_links.owner_id AND x.kind='opportunity' AND x.record_id=$1)`, [primaryId, id]);
      await t('UPDATE opportunities SET merged_into=$2 WHERE id=$1', [id, primaryId]);
      await note(t, id, user, `Bundled by ${who(user)} into the lead for ${main.gc_name}. It is the same job, so it is now one lead with one proposal. Its notes and files moved there.`);
    }
    const set = { invitations: JSON.stringify(invs), additional_gcs: additional(main.gc_name, invs) };
    set.folder_per_gc = true;   // every GC of a bundle has its own project folder (made once the lead has its P number)
    // keep the earliest bid date among the bundle so nothing is missed
    const dues = rows.map((r) => r.due_date).filter(Boolean).sort(); if (dues.length && (!main.due_date || dues[0] < main.due_date) && ['New', 'Reviewing'].includes(main.status)) set.due_date = dues[0];
    const keys = Object.keys(set); await t(`UPDATE opportunities SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(',')} WHERE id=$1`, [primaryId, ...keys.map((k) => set[k])]);
    await note(t, primaryId, user, `Bundled by ${who(user)}: ${joined.map((o) => o.gc_name).join(', ')} invited us to the same job as ${main.gc_name}. It counts as one submission, and any of these GCs can award it. Each GC has its own project folder once the lead is Accepted or Started: plans are copied to all of them, and each GC keeps its own proposal.`);
    return { id: primaryId, gcs: gcList({ ...main, invitations: invs }), folderPerGc: true };
  });
  await folders.tryEnsureGcFolders(primaryId);   // nothing is made before the lead has its P number
  return done;
}

// Takes one GC back out of a bundle as its own lead again (only while that GC has not been given the award).
export async function unmerge(user, leadId) {
  return tx(async (t) => {
    const [o] = await t('SELECT * FROM opportunities WHERE id=$1 FOR UPDATE', [leadId]); if (!o) throw new HttpError(404, 'Opportunity not found.');
    if (!o.merged_into) throw bad('This lead is not part of a bundle.');
    const [main] = await t('SELECT * FROM opportunities WHERE id=$1 FOR UPDATE', [o.merged_into]); if (!main) throw new HttpError(404, 'The main lead was not found.');
    if (R.gcKey(main.gc_name) === R.gcKey(o.gc_name)) throw bad('This GC is the main lead for the bundle.');
    if (['Awarded', 'Not Awarded', 'No Communication'].includes(main.status)) throw new HttpError(409, 'The job already has a result, so it cannot be split again.');
    const invs = (Array.isArray(main.invitations) ? main.invitations : []).filter((x) => R.gcKey(x.gc) !== R.gcKey(o.gc_name));
    await t('UPDATE opportunities SET merged_into=NULL WHERE id=$1', [leadId]);
    await t('UPDATE opportunities SET invitations=$2, additional_gcs=$3 WHERE id=$1', [main.id, JSON.stringify(invs), additional(main.gc_name, invs)]);
    await t('DELETE FROM opportunity_folders WHERE opportunity_id=$1 AND lower(gc_name)=lower($2)', [main.id, o.gc_name]);
    await note(t, leadId, user, `Taken out of the bundle by ${who(user)}. It is a separate lead again; the notes and files stay with the main lead.`);
    await note(t, main.id, user, `${o.gc_name} was taken out of this bundle by ${who(user)} and is its own lead again.`);
    return { id: leadId, mainId: main.id };
  });
}

// ------------------------------------------------------------------ the same job from the same GC, on the list twice
// It happens when the same invitation arrives again worded a little differently (a place name in front of the address, the city added to
// the project name, a second contact at the GC). Those are one lead. They are combined without asking: the one that is furthest along
// keeps everything, the other's notes and files move to it, and the other is hidden (nothing is deleted). Two that each have their own
// proposal or submission are left alone for a person to decide. The same job under different GCs is not touched here; that is a bundle.
const KEEP_RANK = { Submitted: 7, 'Not Awarded': 6, 'No Communication': 6, Started: 5, Accepted: 4, Reviewing: 3, New: 2, 'Decided Not To Submit': 1, Declined: 0 };
const hasStreet = (a) => /(^|,)\s*\d+[a-z]?\s+\S/i.test(String(a || ''));
export async function combineDuplicates() {
  const rows = await q(`SELECT * FROM opportunities WHERE merged_into IS NULL AND project_id IS NULL AND status <> 'Awarded' ORDER BY created_at`);
  if (rows.length < 2) return { combined: 0, groups: 0 };
  const subs = await submissionCounts(rows.map((r) => r.id)), parent = rows.map((_, i) => i), find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const byGc = new Map(); rows.forEach((r, i) => { for (const k of new Set(gcList(r).map((g) => R.gcKey(g)))) (byGc.get(k) ?? byGc.set(k, []).get(k)).push(i); });
  for (const list of byGc.values()) for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) { const i = list[x], j = list[y]; if (find(i) !== find(j) && R.sameJob(jobOf(rows[i]), jobOf(rows[j]))) parent[find(j)] = find(i); }
  const groups = new Map(); rows.forEach((r, i) => (groups.get(find(i)) ?? groups.set(find(i), []).get(find(i))).push(r));
  let combined = 0, done = 0;
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const own = g.filter((o) => subs.get(o.id) || o.proposal_id); if (own.length > 1) continue;
    const seen = (o) => new Date(o.last_seen_at || o.created_at).getTime();
    const ranked = [...g].sort((a, b) => (own.includes(b) ? 1 : 0) - (own.includes(a) ? 1 : 0) || (KEEP_RANK[b.status] ?? 0) - (KEEP_RANK[a.status] ?? 0) || (b.due_date ? 1 : 0) - (a.due_date ? 1 : 0) || gcList(b).length - gcList(a).length || seen(b) - seen(a));
    try { combined += await absorbDuplicates(ranked[0].id, ranked.slice(1).map((o) => o.id)); done++; } catch (e) { console.error('combining duplicate leads failed', e.message); }
  }
  return { combined, groups: done };
}
async function absorbDuplicates(primaryId, otherIds, user = null) {
  return tx(async (t) => {
    const rows = await t('SELECT * FROM opportunities WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[primaryId, ...otherIds].sort()]);
    const by = new Map(rows.map((r) => [r.id, r])), main = by.get(primaryId); if (!main || main.merged_into || main.project_id) return 0;
    const invs = Array.isArray(main.invitations) ? [...main.invitations] : []; if (!invs.some((x) => R.gcKey(x.gc) === R.gcKey(main.gc_name))) invs.unshift(ownInvite(main));
    const set = {}; let n = 0;
    for (const id of otherIds) {
      const o = by.get(id); if (!o || o.merged_into || o.project_id || o.proposal_id) continue;
      if ((await t('SELECT 1 FROM submissions WHERE opportunity_id=$1 LIMIT 1', [id])).length) continue;
      const list = Array.isArray(o.invitations) && o.invitations.length ? [...o.invitations] : [ownInvite(o)]; if (!list.some((x) => R.gcKey(x.gc) === R.gcKey(o.gc_name))) list.unshift(ownInvite(o));
      for (const inv of list) { const i = invs.findIndex((x) => R.gcKey(x.gc) === R.gcKey(inv.gc)); if (i < 0) invs.push(inv); else for (const k of ['contactName', 'email', 'phone', 'link', 'threadId']) if (inv[k] && !invs[i][k]) invs[i][k] = inv[k]; }
      // what the kept lead is missing is taken from the duplicate; a street address wins over a place name
      for (const c of ['due_date', 'due_time', 'city', 'zip', 'contact_name', 'contact_email', 'contact_phone', 'invitation_link', 'email_link', 'gmail_thread_id', 'planned_start', 'client_name']) if (!(set[c] ?? main[c]) && o[c]) set[c] = o[c];
      const cur = set.address ?? main.address; if (o.address && (!cur || (!hasStreet(cur) && hasStreet(o.address)))) set.address = o.address;
      await t('UPDATE opportunity_notes SET opportunity_id=$1 WHERE opportunity_id=$2', [primaryId, id]);
      await t('UPDATE opportunity_files SET opportunity_id=$1 WHERE opportunity_id=$2', [primaryId, id]);
      await t('UPDATE communications SET opportunity_id=$1 WHERE opportunity_id=$2', [primaryId, id]);
      await t('UPDATE takeoff_runs SET opportunity_id=$1 WHERE opportunity_id=$2', [primaryId, id]);
      await t('UPDATE estimate_chats SET opportunity_id=$1 WHERE opportunity_id=$2', [primaryId, id]);
      await t('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) SELECT $1, trade_id FROM opportunity_considered_trades WHERE opportunity_id=$2 ON CONFLICT DO NOTHING', [primaryId, id]);
      await t(`UPDATE record_links SET record_id=$1 WHERE kind='opportunity' AND record_id=$2 AND NOT EXISTS (SELECT 1 FROM record_links x WHERE x.owner_kind=record_links.owner_kind AND x.owner_id=record_links.owner_id AND x.kind='opportunity' AND x.record_id=$1)`, [primaryId, id]);
      await t('UPDATE opportunities SET merged_into=$2 WHERE id=$1', [id, primaryId]);
      await note(t, id, user, `This was the same job from the same GC as "${main.name}" (${main.gc_name}), on the list twice. The two were combined into that lead${user ? ` by ${who(user)}` : ''}; this one's notes and files moved there.`);
      await note(t, primaryId, user, `${user ? `Joined by ${who(user)}: c` : 'C'}ombined with a duplicate of this job from ${o.gc_name}: "${o.name}"${o.address ? ', ' + o.address : ''}. Same job and same GC, so it is one lead; the duplicate's notes and files are here now.`);
      n++;
    }
    if (!n) return 0;
    set.invitations = JSON.stringify(invs); set.additional_gcs = additional(main.gc_name, invs);
    const keys = Object.keys(set); await t(`UPDATE opportunities SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(',')} WHERE id=$1`, [primaryId, ...keys.map((k) => set[k])]);
    return n;
  });
}

// ------------------------------------------------------------------ Started: one proposal for each GC
// While a job is only being looked at (New, Reviewing, Accepted) it is one lead that lists every GC. Once it is Started, each GC needs its
// own proposal, its own price and its own submission, so the lead becomes one Started proposal per GC:
//  - the lead itself stays with its main GC and keeps its P number;
//  - every other GC gets a proposal of its own, numbered after the same job (P11031-B, P11031-C), with that GC's contact, the same
//    job details, estimator and trades, and the project folder already made under that GC (with the plans copied into its 01. DL);
//  - a proposal file that was made for that GC moves to it.
// The row that was hidden when the leads were bundled is used again when there is one; nothing is deleted.
const LETTERS = 'BCDEFGHJKLMNPQRSTUVWXYZ';
export async function splitByGc(user, id) {
  const made = await tx(async (t) => {
    await asUser(t, user);   // the status log names the person who started the job (each GC's proposal starts as Started)
    const [main] = await t('SELECT * FROM opportunities WHERE id=$1 FOR UPDATE', [id]);
    if (!main || main.merged_into || main.project_id || main.status !== 'Started' || !main.proposal_id) return [];
    const invs = Array.isArray(main.invitations) ? main.invitations : [], gcs = gcList(main); if (gcs.length < 2) return [];
    const group = main.split_group || main.id, base = main.proposal_id.replace(/-[A-Z]$/, ''), out = [];
    const taken = new Set((await t('SELECT proposal_id FROM opportunities WHERE proposal_id LIKE $1', [base + '-%'])).map((x) => x.proposal_id));
    const extra = await t('SELECT * FROM opportunity_folders WHERE opportunity_id=$1', [id]), hidden = await t('SELECT * FROM opportunities WHERE merged_into=$1', [id]);
    const tagged = await t(`SELECT id, meta FROM opportunity_files WHERE opportunity_id=$1 AND meta->>'gc' IS NOT NULL`, [id]);
    for (const gc of gcs.slice(1)) {
      const key = R.gcKey(gc), inv = invs.find((x) => R.gcKey(x.gc) === key) || { gc }, f = extra.find((x) => R.gcKey(x.gc_name) === key), old = hidden.find((o) => R.gcKey(o.gc_name) === key);
      const letter = [...LETTERS].find((l) => !taken.has(`${base}-${l}`)); if (!letter) break; const pid = `${base}-${letter}`; taken.add(pid);
      const [g] = await t('SELECT id FROM gcs WHERE lower(name)=lower($1)', [gc]);
      // the same job as the lead, under this GC
      const client = !main.client_name || gcs.some((x) => R.gcKey(x) === R.gcKey(main.client_name)) ? R.clientFromName(main.name, main.city) || main.client_name : main.client_name;
      const row = { ...main, client_name: client, gc_name: gc, gc_id: g?.id ?? null, contact_name: inv.contactName || null, contact_email: inv.email || null, contact_phone: inv.phone || null, invitation_link: /^https:\/\//.test(inv.link || '') ? inv.link : null,
        gmail_thread_id: inv.threadId || null, invitations: JSON.stringify([inv]), additional_gcs: null, proposal_id: pid, status: 'Started', progress: 'In Progress', result: 'Pending', merged_into: null, split_group: group,
        sp_item_id: f?.sp_item_id ?? null, sp_path: f?.sp_path ?? null, folder_url: f?.folder_url ?? null, sp_error: null, folder_per_gc: false, gc_street: old?.gc_street ?? null, gc_city: old?.gc_city ?? null, gc_state: old?.gc_state ?? null, gc_zip: old?.gc_zip ?? null, gc_address_verified: old?.gc_address_verified ?? false,
        source_key: old?.source_key ?? `split:${id}:${key}` };
      for (const k of ['id', 'created_at']) delete row[k];
      const keys = Object.keys(row); let nid;
      if (old) { await t(`UPDATE opportunities SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(',')} WHERE id=$1`, [old.id, ...keys.map((k) => row[k])]); nid = old.id; }
      else nid = (await t(`INSERT INTO opportunities(${keys.join(',')}) VALUES (${keys.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING id`, keys.map((k) => row[k])))[0].id;
      // the job's history up to now is the main lead's (New, Accepted, ...), and this GC's proposal has been Started as long as the main lead
      await t('DELETE FROM opportunity_status_log WHERE opportunity_id=$1 AND left_at IS NOT NULL', [nid]);
      await t('INSERT INTO opportunity_status_log(opportunity_id,status,entered_at,left_at,changed_by,estimated) SELECT $1,status,entered_at,left_at,changed_by,estimated FROM opportunity_status_log WHERE opportunity_id=$2 AND left_at IS NOT NULL', [nid, id]);
      await t('UPDATE opportunity_status_log l SET entered_at=m.entered_at, changed_by=m.changed_by, estimated=m.estimated FROM opportunity_status_log m WHERE l.opportunity_id=$1 AND l.left_at IS NULL AND m.opportunity_id=$2 AND m.left_at IS NULL', [nid, id]);
      await t('INSERT INTO opportunity_considered_trades(opportunity_id,trade_id) SELECT $1, trade_id FROM opportunity_considered_trades WHERE opportunity_id=$2 ON CONFLICT DO NOTHING', [nid, id]);
      for (const x of tagged) if (R.gcKey(x.meta.gc) === key) await t(`UPDATE opportunity_files SET opportunity_id=$2, meta = meta - 'gc' WHERE id=$1`, [x.id, nid]);   // a proposal made for this GC goes with it
      await note(t, nid, user, `Started as its own proposal for ${gc}, number ${pid}. The job is pitched to ${gcs.join(', ')}; once it was Started each GC got its own proposal so each can be priced and submitted on its own. The lead for ${main.gc_name} is ${main.proposal_id}.`);
      out.push({ id: nid, gc, proposalId: pid });
    }
    if (!out.length) return [];
    await t('UPDATE opportunities SET invitations=$2, additional_gcs=NULL, split_group=$3, folder_per_gc=false WHERE id=$1', [id, JSON.stringify(invs.filter((x) => R.gcKey(x.gc) === R.gcKey(main.gc_name))), group]);
    await t('DELETE FROM opportunity_folders WHERE opportunity_id=$1', [id]);
    await note(t, id, user, `Started, so each GC now has its own proposal: ${out.map((x) => `${x.gc} is ${x.proposalId}`).join(', ')}. This one stays with ${main.gc_name}. Each is submitted on its own.`);
    return out;
  });
  for (const m of made) await folders.tryEnsureOpportunityFolder(m.id).catch(() => null);   // each folder takes its own proposal number
  return made;
}
// Jobs that were already Started with several GCs before this rule existed.
export async function splitStartedBundles() {
  const rows = await q(`SELECT id FROM opportunities WHERE merged_into IS NULL AND project_id IS NULL AND status='Started' AND proposal_id IS NOT NULL AND jsonb_array_length(invitations) > 1`); let n = 0;
  for (const r of rows) { try { n += (await splitByGc(null, r.id)).length; } catch (e) { console.error('splitting a started bundle failed', e.message); } }
  return n;
}

// ------------------------------------------------------------------ an invitation that landed on the wrong lead
// A GC's invitation that was joined to a lead by mistake (another store at the same mall, for example) is taken off it. Its email is
// marked unread for the feed, so the next refresh reads it again and, now that it no longer matches, makes it a lead of its own.
// A GC that came in as a lead of its own and was bundled is taken out with Split Out instead.
export async function removeInvitation(user, id, b) {
  const gc = String(b?.gc || '').trim(); if (!gc) throw bad('Choose the GC to take out.');
  const out = await tx(async (t) => {
    const [o] = await t('SELECT * FROM opportunities WHERE id=$1 FOR UPDATE', [id]); if (!o) throw new HttpError(404, 'Opportunity not found.');
    if (o.merged_into) throw new HttpError(409, 'This job was bundled into another lead. Open the main lead.');
    if (['Awarded'].includes(o.status) || o.project_id) throw new HttpError(409, 'The job is already awarded.');
    if (R.gcKey(gc) === R.gcKey(o.gc_name)) throw bad('That is the main GC of this lead.');
    const invs = Array.isArray(o.invitations) ? o.invitations : [], inv = invs.find((x) => R.gcKey(x.gc) === R.gcKey(gc)); if (!inv) throw bad('That GC is not on this lead.');
    const [own] = await t('SELECT id FROM opportunities WHERE merged_into=$1 AND lower(gc_name)=lower($2)', [id, inv.gc]); if (own) throw new HttpError(409, `${inv.gc} came in as its own lead. Use Split Out ${inv.gc} instead.`);
    const left = invs.filter((x) => x !== inv);
    await t('UPDATE opportunities SET invitations=$2, additional_gcs=$3, gmail_thread_id = CASE WHEN gmail_thread_id=$4 THEN NULL ELSE gmail_thread_id END WHERE id=$1', [id, JSON.stringify(left), additional(o.gc_name, left), inv.threadId || '']);
    await t('DELETE FROM opportunity_folders WHERE opportunity_id=$1 AND lower(gc_name)=lower($2)', [id, inv.gc]);
    if (inv.threadId) await t('DELETE FROM bid_threads WHERE thread_id=$1', [inv.threadId]);
    await note(t, id, user, `${who(user)} took ${inv.gc}'s invitation off this lead: it is a different job.${inv.threadId ? ' Its email will be read again on the next refresh and become a lead of its own.' : ''}${o.folder_per_gc || o.sp_item_id ? ' A SharePoint folder already made under that GC stays where it is.' : ''}`);
    return { ok: true, gc: inv.gc, reread: !!inv.threadId };
  });
  return out;
}

// ------------------------------------------------------------------ the client is the store, not a GC
// Leads from email used to carry the GC's name as the client, and a job split by GC copied that name onto every GC's proposal. Where the
// client is the name of a GC (this lead's, one of its invitations', one of the job's other proposals', or any GC on the list), it is
// replaced by the client the project name points to ("Abercrombie - Mall at Millenia" gives "Abercrombie & Fitch"). Runs once at start.
export async function fixClientNames() {
  const [done] = await q(`SELECT 1 FROM app_settings WHERE key='client_fix_v1'`); if (done) return 0;
  const gcs = new Set((await q('SELECT name FROM gcs')).map((g) => R.gcKey(g.name))), rows = await q(`SELECT id, name, city, client_name, gc_name, invitations, split_group FROM opportunities WHERE client_name IS NOT NULL`);
  const groupGcs = new Map(); for (const r of rows) if (r.split_group) (groupGcs.get(r.split_group) ?? groupGcs.set(r.split_group, new Set()).get(r.split_group)).add(R.gcKey(r.gc_name));
  let n = 0;
  for (const r of rows) {
    const k = R.gcKey(r.client_name); if (!k) continue;
    const isGc = k === R.gcKey(r.gc_name) || gcList(r).some((g) => R.gcKey(g) === k) || gcs.has(k) || (r.split_group && groupGcs.get(r.split_group)?.has(k));
    if (!isGc) continue; const c = R.clientFromName(r.name, r.city); if (!c || R.gcKey(c) === k) continue;
    await q('UPDATE opportunities SET client_name=$2 WHERE id=$1', [r.id, c]);
    await q(`INSERT INTO opportunity_notes(opportunity_id,kind,body) VALUES ($1,'System',$2)`, [r.id, `Client changed from ${r.client_name} (a GC) to ${c}: the client is the store the work is for, not the GC.`]); n++;
  }
  await q(`INSERT INTO app_settings(key,value) VALUES ('client_fix_v1',$1) ON CONFLICT (key) DO NOTHING`, [{ fixed: n, at: new Date().toISOString() }]);
  return n;
}

// ------------------------------------------------------------------ the same job, found or joined by a person
const pair = (x, y) => (x < y ? [x, y] : [y, x]);
const hasOwn = async (t, o) => !!o.proposal_id || (await t('SELECT 1 FROM submissions WHERE opportunity_id=$1 AND voided_at IS NULL LIMIT 1', [o.id])).length > 0;
const sameGc = (a, b) => gcList(a).some((g) => gcList(b).some((x) => R.gcKey(g) === R.gcKey(x)));
// What joining `other` into `keep` would do, or why it cannot: the same GC is combined into one lead; another GC is bundled with it.
async function mergeCheck(t, keep, other) {
  if (keep.id === other.id) return 'Choose a different lead.';
  if (keep.merged_into || other.merged_into) return 'One of them is already joined into another lead.';
  if (other.project_id) return `"${other.name}" already has a project. Open it and join this one into it instead.`;
  if (keep.project_id && !sameGc(keep, other)) return 'This lead already has a project.';
  if (await hasOwn(t, other)) return (await hasOwn(t, keep)) ? 'Both leads have their own P number or submission, so they stay as two leads.' : `"${other.name}" already has its own P number or submission. Open that lead and join this one into it instead.`;
  if (!sameGc(keep, other)) { if (keep.split_group || other.split_group) return 'One of them is already one GC\'s own proposal for a job split by GC.'; if (![keep, other].every((o) => OPEN.includes(o.status))) return 'Only open leads can be bundled.'; }
  return null;
}
// A person joins two leads that are the same job: `otherId` goes into `keepId` (its notes, files, messages, chats and GC contacts move).
export async function mergeLeads(user, keepId, otherId) {
  const [keep] = await q('SELECT * FROM opportunities WHERE id=$1', [keepId]), [other] = await q('SELECT * FROM opportunities WHERE id=$1', [otherId]);
  if (!keep || !other) throw new HttpError(404, 'Opportunity not found.');
  const why = await mergeCheck(q, keep, other); if (why) throw new HttpError(409, why);
  if (!sameGc(keep, other)) return { ...(await mergeInto(user, keepId, [otherId])), how: 'bundled' };
  const n = await absorbDuplicates(keepId, [otherId], user); if (!n) throw new HttpError(409, 'Those two could not be joined. Open both and check them.');
  return { id: keepId, how: 'combined' };
}
export async function notSameJob(user, id, otherId) {
  if (id === otherId) throw bad('Choose a different lead.');
  const [a, b] = pair(id, otherId); await q('INSERT INTO lead_not_same(a,b,by_user) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [a, b, user.id]); return { ok: true };
}
// Open leads that may be the same job as this one but were not joined on their own: asked about after a proposal is submitted. Each says
// why it looks alike, whether it can be joined in, and whether a proposal can be submitted on it too (Accepted or Started).
export async function possibleMatches(id) {
  const [o] = await q('SELECT * FROM opportunities WHERE id=$1', [id]); if (!o) throw new HttpError(404, 'Opportunity not found.');
  if (o.merged_into) return [];
  const rows = await q(`SELECT o.*, (SELECT count(*)::int FROM submissions s WHERE s.opportunity_id=o.id AND s.voided_at IS NULL) AS subs FROM opportunities o
    WHERE o.id <> $1 AND o.merged_into IS NULL AND o.project_id IS NULL AND o.status = ANY($2::text[]) AND ($3::uuid IS NULL OR o.split_group IS DISTINCT FROM $3::uuid)
      AND NOT EXISTS (SELECT 1 FROM lead_not_same x WHERE (x.a=$1 AND x.b=o.id) OR (x.b=$1 AND x.a=o.id))`, [id, OPEN, o.split_group ?? null]);
  const me = { ...jobOf(o), client: o.client_name }, out = [];
  for (const r of rows) {
    const why = R.maybeSameJob(me, { ...jobOf(r), client: r.client_name }); if (!why) continue;
    const block = await mergeCheck(q, o, r);
    out.push({ id: r.id, name: r.name, gc: r.gc_name, gcs: gcList(r), city: r.city, address: r.address, due: r.due_date, status: r.status, proposalId: r.proposal_id, why, sameGc: sameGc(o, r),
      canMerge: !block, mergeNote: block, canSubmit: ['Accepted', 'Started'].includes(r.status) && !r.subs });
  }
  return out.slice(0, 10);
}
