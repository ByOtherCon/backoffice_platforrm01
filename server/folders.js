// Ties the app to the shared SharePoint folders. The layout matches the team's existing one:
//   ByOther / <year> / <GC name> / <P11011_Project_City> / 01. DL, 02. Proposal, 03. Change Orders, 04. Documents, 05. Material & Equipment Specs
// When a proposal is awarded its P becomes a C (C11011_…), and the project's documents carry that code.
// Every function here is safe to call when SharePoint is not set up (it does nothing) and never lets a SharePoint problem break the caller.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { q, tx } from './db.js';
import { HttpError } from './http.js';
import * as SP from './sharepoint.js';
import { cleanName, cleanFileName, todayEastern } from '../src/lib/estimating.ts';
import * as R from '../src/lib/bidrules.ts';
// Plan files with BID SET in their name are the plans ("BID SET", "Bid Set", "Bid_Set", "Bid-Set", "BidSet"): the one rule everywhere
export const isBidSet = (name) => /bid[\s_-]*set/i.test(String(name || ''));

export const enabled = () => SP.configured();
const key = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const oneLine = (e) => (e instanceof HttpError ? e.message : 'SharePoint could not be reached.');
const note = (id, body) => q(`INSERT INTO opportunity_notes(opportunity_id,kind,body) VALUES ($1,'System',$2)`, [id, body]);

// Which numbered folder a kind of file belongs in.
export const SUBFOLDER = { Proposal: '02. Proposal', Submittal: '02. Proposal', Plans: '01. DL', Contract: '04. Documents', 'Approved CO': '03. Change Orders', Specs: '05. Material & Equipment Specs', Other: '04. Documents' };

export const projectFolderName = ({ code, name, city }) => [code, name, city].filter(Boolean).map(cleanName).filter(Boolean).join('_');
// An older or hand-made folder for the same job is reused instead of creating a second one.
function matcher({ code, name }) {
  const n = key(name);
  return (found) => { const f = key(found); return (!!code && (found.startsWith(code + '_') || found.startsWith(code + ' '))) || (n.length >= 6 && f.includes(n)); };
}

// A folder's web address holds its path, so it changes when the folder (or the year or GC folder above it) is renamed or moved, by hand
// in SharePoint or by the app (a lead renamed, P becoming C). Its item id never changes. Every record kept on that folder (the lead, the
// project, a bundled GC's folder) takes the new address together, so no link is left pointing at the old one. A null path keeps the saved one.
export async function followItem(itemId, path, webUrl) {
  if (!itemId || !webUrl) return;
  for (const t of ['opportunities', 'projects', 'opportunity_folders']) await q(`UPDATE ${t} SET sp_path=COALESCE($2, sp_path), folder_url=$3 WHERE sp_item_id=$1`, [itemId, path ?? null, webUrl]);
}
// A lead's folder made again after the old one left the library: the project that was on the old folder moves to the new one.
async function remade(oldItemId, d) {
  if (oldItemId && d?.id) await q('UPDATE projects SET sp_item_id=$2, sp_path=$3, folder_url=$4 WHERE sp_item_id=$1', [oldItemId, d.id, d.path, d.webUrl]);
  return d;
}
const liveFolder = async (itemId) => { if (!itemId) return null; const it = await SP.getItem(itemId); return it?.folder && it.webUrl ? it : null; };
const followed = async (it, saved) => { if (it.webUrl !== saved.folder_url || (it.path && it.path !== saved.sp_path)) await followItem(it.id, it.path, it.webUrl); return it.webUrl; };
const GONE = 'The folder is no longer in SharePoint (deleted, or moved where the app cannot see it).';

// Open The Project Folder: the saved address can be out of date (see followItem), and an old one answers 404. So the button asks
// SharePoint where the folder is now, by its item id, saves that address and opens it. A folder no longer in the library is found or
// made again, as Create Folder In SharePoint does, when the person may do that (canMake); otherwise they are told who can.
export async function projectFolderLink(projectId, { canMake = false } = {}) {
  const [p] = await q('SELECT id, opportunity_id, sp_item_id, sp_path, folder_url FROM projects WHERE id=$1', [projectId]); if (!p) throw new HttpError(404, 'Project not found.');
  if (!enabled()) { if (p.folder_url) return p.folder_url; throw new HttpError(503, 'SharePoint is not connected yet.'); }
  let it = await liveFolder(p.sp_item_id); if (it) return followed(it, p);
  if (p.opportunity_id) {   // the lead's folder, when the project's own record is missing or out of date
    const [o] = await q('SELECT sp_item_id, sp_path, folder_url FROM opportunities WHERE id=$1', [p.opportunity_id]);
    if ((it = await liveFolder(o?.sp_item_id))) { await q('UPDATE projects SET sp_item_id=$2, sp_path=$3, folder_url=$4 WHERE id=$1', [p.id, o.sp_item_id, o.sp_path, o.folder_url]); return followed(it, o); }
  }
  if (!p.sp_item_id && p.folder_url && (it = await SP.itemFromUrl(p.folder_url)) && it.folder) { await q('UPDATE projects SET sp_item_id=$2 WHERE id=$1', [p.id, it.id]); return it.webUrl; }   // saved before item ids were kept
  if (!canMake) throw new HttpError(404, `${GONE} The owner, a Sub Admin or the Exec Assistant can click Open The Project Folder to find or make it again.`);
  await q('UPDATE projects SET sp_item_id=NULL, sp_path=NULL, folder_url=NULL WHERE id=$1', [p.id]);
  return (await ensureProjectFolder(p.id)).webUrl;
}
// The bid set of a project: the plans the submitted price was based on, and the proposal that was submitted (the lead's last
// submission that was not voided). Plans: the newest PDF named BID SET in the job folder's 01. DL (the lead's folder, or the project's
// own when it did not come from a lead); otherwise the plans uploaded on the lead, the newest one uploaded by the day of the last
// submission (a set uploaded after the bid is not what was priced). SharePoint out of reach only leaves its part out.
const bidSetSeen = new Map();
export const forgetBidSets = () => bidSetSeen.clear();   // tests change what SharePoint holds between two looks
export async function projectBidSet(projectId) {
  const [p] = await q('SELECT id, sp_item_id FROM projects WHERE id=$1', [projectId]); if (!p) throw new HttpError(404, 'Project not found.');
  const [o] = await q('SELECT id, sp_item_id FROM opportunities WHERE project_id=$1', [projectId]);
  const fileUrl = (f) => (f.local ? `/api/projects/${p.id}/lead-files/${f.id}` : f.sp_url || null);
  let submitted = null, plans = null, problem = null;
  if (o) {
    const [s] = await q(`SELECT s.version, s.submitted_date::text AS date, s.price, s.method, f.id, f.name, f.sp_url, (f.storage_key IS NOT NULL) AS local
      FROM submissions s LEFT JOIN opportunity_files f ON f.id=s.file_id WHERE s.opportunity_id=$1 AND s.voided_at IS NULL ORDER BY s.version DESC LIMIT 1`, [o.id]);
    if (s) submitted = { version: s.version, date: s.date, price: Number(s.price), method: s.method, file: s.id && fileUrl(s) ? { name: s.name, url: fileUrl(s) } : null };
  }
  const folderId = o?.sp_item_id || p.sp_item_id;
  if (folderId && enabled()) {
    // The project page asks for this every time it is drawn (after every save too), and the answer takes several requests to SharePoint.
    // What was found is kept for a minute for that folder; a problem is never kept, so the next look tries again.
    const kept = bidSetSeen.get(folderId);
    if (kept && kept.until > Date.now()) plans = kept.plans;
    else try {
      const dl = (await SP.listFolder(folderId)).find((k) => k.folder && k.name === '01. DL');
      const found = dl ? (await SP.findFiles(dl.id, (n) => /\.pdf$/i.test(n) && isBidSet(n), 3)).sort((a, b) => String(b.modified || '').localeCompare(String(a.modified || ''))) : [];
      if (found[0]?.webUrl) plans = { name: found[0].name, url: found[0].webUrl, from: 'SharePoint' };
      if (bidSetSeen.size > 500) bidSetSeen.clear(); bidSetSeen.set(folderId, { plans, until: Date.now() + 60000 });
    } catch (e) { problem = oneLine(e); }
  }
  if (!plans && o) {
    const files = await q(`SELECT id, name, sp_url, (storage_key IS NOT NULL) AS local, (created_at AT TIME ZONE 'America/New_York')::date::text AS day FROM opportunity_files
      WHERE opportunity_id=$1 AND kind='Plans' AND sp_removed_at IS NULL ORDER BY created_at DESC`, [o.id]);
    const usable = files.filter((f) => fileUrl(f)), f = submitted ? usable.find((x) => x.day <= submitted.date) : usable[0];   // never a set uploaded after the bid
    if (f) plans = { name: f.name, url: fileUrl(f), from: 'Lead' };
  }
  return { plans, submitted, problem };
}
// The same for a lead's folder, or (gc) the folder of one more GC of a bundled job.
export async function opportunityFolderLink(id, gc, { canMake = false } = {}) {
  const [o] = await q('SELECT id, gc_name, invitations, sp_item_id, sp_path, folder_url FROM opportunities WHERE id=$1', [id]); if (!o) throw new HttpError(404, 'Opportunity not found.');
  const row = gc ? (await q('SELECT * FROM opportunity_folders WHERE opportunity_id=$1', [id])).find((r) => R.gcKey(r.gc_name) === R.gcKey(gc)) : o;
  if (!row) throw new HttpError(404, `This lead has no folder under ${gc}.`);
  if (!enabled()) { if (row.folder_url) return row.folder_url; throw new HttpError(503, 'SharePoint is not connected yet.'); }
  const it = await liveFolder(row.sp_item_id); if (it) return followed(it, row);
  if (!canMake) throw new HttpError(404, `${GONE} An estimator can click Open The Project Folder to find or make it again.`);
  if (!gc) return (await ensureOpportunityFolder(id)).webUrl;
  if (!R.gcNames(o.gc_name, o.invitations).slice(1).some((g) => R.gcKey(g) === R.gcKey(row.gc_name))) throw new HttpError(404, `${GONE} ${row.gc_name} is no longer one of this lead's GCs, so it is not made again.`);
  // the row may spell the GC differently from the invitation (a GC renamed on the lead): it is removed, made again under the
  // invitation's spelling, and found again by the GC, not by the exact name
  await q('DELETE FROM opportunity_folders WHERE opportunity_id=$1 AND gc_name=$2', [id, row.gc_name]);
  await ensureGcFolders(id);
  const again = (await q('SELECT gc_name, folder_url FROM opportunity_folders WHERE opportunity_id=$1 AND sp_item_id IS NOT NULL', [id])).find((r) => R.gcKey(r.gc_name) === R.gcKey(row.gc_name));
  if (!again?.folder_url) throw new HttpError(502, `The folder under ${row.gc_name} could not be made again. Try again shortly.`);
  return again.folder_url;
}
// Makes sure this opportunity has its folder in the current year. Creates the year, GC and project folders when missing, renames a
// folder that was made before the P number existed, and remembers where it is.
async function ensureMainFolder(id) {
  if (!enabled()) throw new HttpError(503, 'SharePoint is not connected yet. Add the Microsoft settings on the server first.');
  const [o] = await q('SELECT * FROM opportunities WHERE id=$1', [id]); if (!o) throw new HttpError(404, 'Opportunity not found.');
  const want = projectFolderName({ code: o.project_id && o.proposal_id ? 'C' + o.proposal_id.slice(1) : o.proposal_id, name: o.name, city: o.city });   // once awarded the folder carries the C code
  if (o.sp_item_id) {
    // the folder on record may have been deleted or moved out of the library by hand: then it is made again instead of failing quietly forever
    const live = await SP.getItem(o.sp_item_id);
    if (!live || !live.folder) { await q('UPDATE opportunities SET sp_item_id=NULL, sp_path=NULL, folder_url=NULL WHERE id=$1', [id]); await q('UPDATE opportunity_files SET sp_url=NULL, sp_item_id=NULL WHERE opportunity_id=$1 AND storage_key IS NOT NULL', [id]); await note(id, 'The SharePoint folder for this lead was no longer in the library (deleted or moved). It is being made again and the files kept in the app are copied back into it.'); return remade(o.sp_item_id, await ensureMainFolder(id)); }
    const cur = live.name, at = live.path ?? o.sp_path ?? '', url = live.webUrl ?? o.folder_url;
    if (key(cur) !== key(want)) { try { const r = await SP.renameItem(o.sp_item_id, want); const path = [...at.split('/').slice(0, -1), r.name].join('/'); await q('UPDATE opportunities SET sp_error=NULL WHERE id=$1', [id]); await followItem(o.sp_item_id, path, r.webUrl ?? url); await note(id, `SharePoint folder renamed to ${r.name}.`); return { id: o.sp_item_id, path, webUrl: r.webUrl ?? url, renamed: true }; }
      catch (e) { if (e.graph === 404) { await q('UPDATE opportunities SET sp_item_id=NULL WHERE id=$1', [id]); return remade(o.sp_item_id, await ensureMainFolder(id)); } throw e; } }
    if (url !== o.folder_url || at !== o.sp_path) await followItem(o.sp_item_id, at, url);   // moved or renamed by hand in SharePoint: its address changed
    return { id: o.sp_item_id, path: at, webUrl: url };
  }
  const year = (o.accepted_date || todayEastern()).slice(0, 4);
  const f = await SP.ensureProjectFolder({ year, gc: o.gc_name, folderName: want, alsoMatch: matcher({ code: o.proposal_id, name: o.name }) });
  await q('UPDATE opportunities SET sp_item_id=$2, sp_path=$3, folder_url=$4, sp_error=NULL WHERE id=$1', [id, f.id, f.path.join('/'), f.webUrl]);
  syncGcs(year);   // a new GC folder may have just appeared
  await note(id, `${f.existed ? 'Linked the existing' : 'Created the'} SharePoint folder ${f.path.join(' / ')}.`);
  return { id: f.id, path: f.path.join('/'), webUrl: f.webUrl, existed: f.existed };
}
export async function ensureOpportunityFolder(id) {
  const d = await ensureMainFolder(id);
  await ensureGcFolders(id).catch(() => {});   // a bundled job that keeps a folder under each GC gets them all
  return d;
}
// A job pitched to several GCs (bundled) has its project folder under every one of them once it has its P number (Accepted or Started).
// The main folder is the one on the lead; the others are listed in opportunity_folders. Plans are copied into all of them. Proposals are
// not: each GC keeps its own, because the price to each GC can differ.
export async function ensureGcFolders(id) {
  if (!enabled()) return [];
  const [o] = await q('SELECT * FROM opportunities WHERE id=$1', [id]); if (!o || !o.sp_item_id || !o.proposal_id) return [];
  const want = projectFolderName({ code: o.proposal_id, name: o.name, city: o.city }), year = (o.accepted_date || todayEastern()).slice(0, 4), out = [];
  const have = new Map((await q('SELECT * FROM opportunity_folders WHERE opportunity_id=$1', [id])).map((r) => [R.gcKey(r.gc_name), r]));
  for (const gc of R.gcNames(o.gc_name, o.invitations).slice(1)) {
    const row = have.get(R.gcKey(gc));
    if (row?.sp_item_id) {
      if (key((row.sp_path || '').split('/').pop()) !== key(want)) { try { const r = await SP.renameItem(row.sp_item_id, want); const path = [...row.sp_path.split('/').slice(0, -1), r.name].join('/'); await followItem(row.sp_item_id, path, r.webUrl ?? row.folder_url); out.push({ gc, path }); continue; } catch { /* made again below */ } }
      else { out.push({ gc, path: row.sp_path }); continue; }
    }
    const f = await SP.ensureProjectFolder({ year, gc, folderName: want, alsoMatch: matcher({ code: o.proposal_id, name: o.name }) });
    await q(`INSERT INTO opportunity_folders(opportunity_id,gc_name,sp_item_id,sp_path,folder_url) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (opportunity_id,gc_name) DO UPDATE SET sp_item_id=$3, sp_path=$4, folder_url=$5`, [id, gc, f.id, f.path.join('/'), f.webUrl]);
    await note(id, `${f.existed ? 'Linked the existing' : 'Created the'} SharePoint folder for ${gc}: ${f.path.join(' / ')}.`);
    out.push({ gc, path: f.path.join('/') });
  }
  return out;
}
export async function tryEnsureGcFolders(id) {
  if (!enabled()) return null;
  const [o] = await q('SELECT proposal_id FROM opportunities WHERE id=$1', [id]); if (!o?.proposal_id) return null;   // nothing is made before the lead is Accepted
  try { await tryEnsureOpportunityFolder(id); return await ensureGcFolders(id); } catch (e) { await note(id, `The folders under the other GCs were not created: ${oneLine(e)}`).catch(() => {}); return null; }
}
// The GC that awarded a bundled job becomes the lead's main GC: its folder takes the main place (and is the one renamed to C), the old main folder is kept as an extra.
export async function promoteGc(id, winner, oldMain) {
  // Proposals made for the GC that was the main one stay that GC's: they are marked with its name before the winner takes the main place.
  // The proposal that was submitted (and its Word file) is the job's own and goes with the award.
  await q(`UPDATE opportunity_files f SET meta = COALESCE(f.meta, '{}'::jsonb) || jsonb_build_object('gc', $2::text) WHERE f.opportunity_id=$1 AND f.kind IN ('Proposal','Submittal') AND (f.meta->>'gc') IS NULL AND f.submission_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM opportunity_files s WHERE s.opportunity_id=$1 AND s.submission_id IS NOT NULL AND s.version IS NOT NULL AND s.version = f.version)`, [id, oldMain]).catch(() => {});
  await q(`UPDATE opportunity_files SET sp_url=NULL, sp_item_id=NULL WHERE opportunity_id=$1 AND kind IN ('Proposal','Submittal') AND (meta->>'gc') IS NULL AND storage_key IS NOT NULL AND sp_removed_at IS NULL`, [id]).catch(() => {});
  if (!enabled()) return null;
  try {
    let [o] = await q('SELECT * FROM opportunities WHERE id=$1', [id]); if (!o) return null;
    let [row] = (await q('SELECT * FROM opportunity_folders WHERE opportunity_id=$1', [id])).filter((r) => R.gcKey(r.gc_name) === R.gcKey(winner));
    if (!row?.sp_item_id) {   // one folder was kept: the winner gets its own under its GC so the project lives under the GC that awarded it
      const want = projectFolderName({ code: o.proposal_id, name: o.name, city: o.city });
      const f = await SP.ensureProjectFolder({ year: (o.accepted_date || todayEastern()).slice(0, 4), gc: winner, folderName: want, alsoMatch: matcher({ code: o.proposal_id, name: o.name }) });
      row = { gc_name: winner, sp_item_id: f.id, sp_path: f.path.join('/'), folder_url: f.webUrl };
      await note(id, `${f.existed ? 'Linked the existing' : 'Created the'} SharePoint folder under ${winner}: ${f.path.join(' / ')}.${o.sp_path ? ` Files saved earlier are in ${o.sp_path}.` : ''}`);
    }
    await q('DELETE FROM opportunity_folders WHERE opportunity_id=$1 AND lower(gc_name)=lower($2)', [id, winner]);
    if (o.sp_item_id) await q(`INSERT INTO opportunity_folders(opportunity_id,gc_name,sp_item_id,sp_path,folder_url) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (opportunity_id,gc_name) DO UPDATE SET sp_item_id=$3, sp_path=$4, folder_url=$5`, [id, oldMain, o.sp_item_id, o.sp_path, o.folder_url]);
    await q('UPDATE opportunities SET sp_item_id=$2, sp_path=$3, folder_url=$4, sp_error=NULL WHERE id=$1', [id, row.sp_item_id, row.sp_path, row.folder_url]);
    return { id: row.sp_item_id, path: row.sp_path, webUrl: row.folder_url };
  } catch (e) { await note(id, `The folder under ${winner} could not be set up: ${oneLine(e)}`).catch(() => {}); return null; }
}
// Best-effort wrappers: report a problem in the record's Notes, never throw.
export async function tryEnsureOpportunityFolder(id) {
  if (!enabled()) return null;
  try { return await ensureOpportunityFolder(id); } catch (e) { await q('UPDATE opportunities SET sp_error=$2 WHERE id=$1', [id, oneLine(e)]).catch(() => {}); await note(id, `SharePoint folder not created: ${oneLine(e)}`).catch(() => {}); return null; }
}
const extraFolders = (oppId) => q(`SELECT f.* FROM opportunity_folders f WHERE f.opportunity_id=$1 AND f.sp_item_id IS NOT NULL ORDER BY f.gc_name`, [oppId]);
// The other GCs of a bundled job (everyone but the lead's main GC), each with its folder when it has one. A proposal made for one of
// them carries that GC's name (meta.gc) and is that GC's: it is listed under it and saved in its folder, never in the main GC's.
async function otherGcs(oppId, o) {
  const extras = await extraFolders(oppId), main = R.gcKey(o.gc_name), out = [];
  for (const g of [...R.gcNames(o.gc_name, o.invitations).slice(1), ...extras.map((x) => x.gc_name)]) { const key = R.gcKey(g); if (key === main || out.some((x) => x.key === key)) continue; out.push({ key, gc: g, folder: extras.find((x) => R.gcKey(x.gc_name) === key) ?? null }); }
  return out;
}
const ownerOf = (others, gc) => (gc ? others.find((x) => x.key === R.gcKey(gc)) ?? null : null);
const mirrored = (kind) => (SUBFOLDER[kind] || SUBFOLDER.Other) !== SUBFOLDER.Proposal;   // everything but proposals goes into every GC's folder
// Saves a copy of a file into the right numbered folder of an opportunity.
export async function pushOpportunityFile(oppId, { kind, filename, bytes, mime, gc = null }) {
  pdfSeen.delete(oppId);
  if (!enabled()) return null;
  try {
    const dir = await ensureOpportunityFolder(oppId), extras = await extraFolders(oppId), [o] = await q('SELECT gc_name, invitations FROM opportunities WHERE id=$1', [oppId]);
    const owner = mirrored(kind) ? null : ownerOf(await otherGcs(oppId, o), gc);   // a proposal for another GC goes into that GC's folder
    if (owner && !owner.folder) return null;   // that GC has no folder yet (the lead is not Accepted): the sync copies it once it has
    const sub = await SP.ensureFolder(owner?.folder.sp_item_id ?? dir.id, SUBFOLDER[kind] || SUBFOLDER.Other);
    const up = await SP.uploadFile(sub.id, filename, bytes, mime);
    if (mirrored(kind)) for (const x of extras) { try { const xs = await SP.ensureFolder(x.sp_item_id, SUBFOLDER[kind] || SUBFOLDER.Other); await SP.uploadFile(xs.id, filename, bytes, mime); } catch (e) { await note(oppId, `Not copied to the ${x.gc_name} folder: ${oneLine(e)}`).catch(() => {}); } }
    return up;
  } catch (e) { await note(oppId, `Saved in the app, but not copied to SharePoint: ${oneLine(e)}`).catch(() => {}); return null; }
}
// Same, for a big file already on disk (plans). Returns the SharePoint item or null.
export async function pushOpportunityFilePath(oppId, { kind, filename, filePath, size, mime }) {
  if (!enabled()) return null;
  // the same file (same name and size) already in the folder is used as it is: SharePoint would otherwise save a second copy as "name 1.pdf"
  const put = (folderId) => SP.uploadFromPath(folderId, filename, filePath, size, mime);   // the same file already there is used; a different one of that name gets "name (2)"
  try { const dir = await ensureOpportunityFolder(oppId); const sub = await SP.ensureFolder(dir.id, SUBFOLDER[kind] || SUBFOLDER.Other); const up = await put(sub.id);
    if (mirrored(kind)) for (const x of await extraFolders(oppId)) { try { const xs = await SP.ensureFolder(x.sp_item_id, SUBFOLDER[kind] || SUBFOLDER.Other); await put(xs.id); } catch (e) { await note(oppId, `Not copied to the ${x.gc_name} folder: ${oneLine(e)}`).catch(() => {}); } }
    return up; }
  catch (e) { await note(oppId, `Saved in the app, but not copied to SharePoint: ${oneLine(e)}`).catch(() => {}); return null; }
}
// At award: the folder and the project take the C code.
export async function onAwarded(oppId, projectId) {
  if (!enabled()) return null;
  const [o] = await q('SELECT proposal_id FROM opportunities WHERE id=$1', [oppId]); if (!o?.proposal_id) return null;
  const code = 'C' + o.proposal_id.slice(1);
  try {
    // rename the folder P… -> C…
    const [row] = await q('SELECT * FROM opportunities WHERE id=$1', [oppId]); let dir = null;
    if (row.sp_item_id) { const cur = (row.sp_path || '').split('/').pop(); const next = cur.replace(/^P(?=\d)/i, 'C'); const r = await SP.renameItem(row.sp_item_id, next); const path = [...row.sp_path.split('/').slice(0, -1), r.name].join('/'); await followItem(row.sp_item_id, path, r.webUrl ?? row.folder_url); dir = { id: row.sp_item_id, path, webUrl: r.webUrl ?? row.folder_url }; await note(oppId, `SharePoint folder renamed to ${r.name} (P became C: this is now a contract).`); }
    else dir = await ensureOpportunityFolder(oppId).then(async (d) => { const r = await SP.renameItem(d.id, projectFolderName({ code, name: (await q('SELECT name FROM opportunities WHERE id=$1', [oppId]))[0].name, city: (await q('SELECT city FROM opportunities WHERE id=$1', [oppId]))[0].city })); const path = [...d.path.split('/').slice(0, -1), r.name].join('/'); await followItem(d.id, path, r.webUrl ?? d.webUrl); return { id: d.id, path, webUrl: r.webUrl ?? d.webUrl }; });
    await q('UPDATE projects SET sp_item_id=$2, sp_path=$3, folder_url=$4 WHERE id=$1', [projectId, dir.id, dir.path, dir.webUrl]); return dir;
  } catch (e) { await note(oppId, `The project was created, but its SharePoint folder could not be renamed to ${code}: ${oneLine(e)}`).catch(() => {}); return null; }
}
// A project that did not come from an opportunity gets its own folder.
export async function ensureProjectFolder(projectId) {
  if (!enabled()) throw new HttpError(503, 'SharePoint is not connected yet. Add the Microsoft settings on the server first.');
  const [p] = await q('SELECT p.*, g.name AS gc FROM projects p JOIN gcs g ON g.id=p.gc_id WHERE p.id=$1', [projectId]); if (!p) throw new HttpError(404, 'Project not found.');
  if (p.sp_item_id) return { id: p.sp_item_id, path: p.sp_path, webUrl: p.folder_url };
  if (p.opportunity_id) { const d = await ensureOpportunityFolder(p.opportunity_id); await q('UPDATE projects SET sp_item_id=$2, sp_path=$3, folder_url=$4 WHERE id=$1', [projectId, d.id, d.path, d.webUrl]); return d; }
  const f = await SP.ensureProjectFolder({ year: String(p.logged_date || todayEastern()).slice(0, 4), gc: p.gc, folderName: projectFolderName({ code: p.ref_code || p.proposal_id, name: p.name }), alsoMatch: matcher({ code: p.ref_code, name: p.name }) });
  await q('UPDATE projects SET sp_item_id=$2, sp_path=$3, folder_url=$4 WHERE id=$1', [projectId, f.id, f.path.join('/'), f.webUrl]); return { id: f.id, path: f.path.join('/'), webUrl: f.webUrl, existed: f.existed };
}
// A project document (contract, change order, plans...) goes into its numbered folder, named with the contract code.
export async function pushProjectFile(projectId, { category, filename, bytes, mime }) {
  if (!enabled()) return null;
  try {
    const [p] = await q('SELECT ref_code FROM projects WHERE id=$1', [projectId]); const dir = await ensureProjectFolder(projectId);
    const sub = await SP.ensureFolder(dir.id, SUBFOLDER[category] || SUBFOLDER.Other); const name = p?.ref_code && !filename.startsWith(p.ref_code) ? `${p.ref_code} - ${filename}` : filename;
    return await SP.uploadFile(sub.id, name, bytes, mime);
  } catch (e) { return null; }
}

// The GC list fills itself from the folders that already exist: every GC folder under <root>/<year> becomes a GC (once). Nothing is
// ever removed or re-activated, and a name that matches an existing GC (ignoring case and punctuation) is not added again. Folders that start with zz, _ or a dot,
// numbered office folders ("00. Proposal Kit") and year-prefixed ones ("2026 Regions Bank Docs") are skipped.
export async function syncGcs(year = todayEastern().slice(0, 4)) {
  if (!enabled()) return { added: 0, found: 0 };
  try {
    const names = await SP.listFolderNames([...SP.settings().root, String(year)]); if (!names.length) return { added: 0, found: 0 };
    const have = new Set((await q('SELECT name FROM gcs')).map((g) => key(g.name))); let added = 0;
    for (const raw of names) { const name = raw.trim(); if (!name || have.has(key(name)) || /^(zz|_|\.)/i.test(name) || /^\d{1,2}\.\s/.test(name) || /^20\d\d\b/.test(name)) continue; await q('INSERT INTO gcs(name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [name]); have.add(key(name)); added++; }
    return { added, found: names.length };
  } catch { return { added: 0, found: 0 }; }
}

// ---- the name of a proposal file
// byOther Proposal-P#_GC_Project Name_City_MM-DD-YYYY. Word and Excel on Windows cannot open or save a file whose whole path on the PC is
// longer than 259 characters, and the synced path already holds the GC and the project (…/GC/P#_Project_City/02. Proposal/). So when the
// full name would not fit, the parts the folders already say are left out: first the GC, then the project name. Nothing is cut mid-word.
// PC_PATH_PREFIX_CHARS is the part of the path before the library's top folder on the PC ("C:\Users\name\OneDrive - company\shortcut\").
const PC_PREFIX = Number(process.env.PC_PATH_PREFIX_CHARS) || 80, WORD_LIMIT = 259;
export function proposalStem(o, date) {
  const part = (x, n) => cleanName(String(x || '')).slice(0, n).trim();
  const folder = o.sp_path || ['ByOther', date.slice(0, 4), cleanName(o.gc_name || ''), projectFolderName({ code: o.proposal_id, name: o.name, city: o.city })].join('/');
  const room = WORD_LIMIT - PC_PREFIX - folder.length - 1 - SUBFOLDER.Proposal.length - 1 - 9;   // 9: " (2)" and ".docx"
  const md = `${date.slice(5, 7)}-${date.slice(8, 10)}-${date.slice(0, 4)}`, gc = part(o.gc_name, 60), name = part(o.name, 80), city = part(o.city, 40);
  const forms = [[o.proposal_id, gc, name, city, md], [o.proposal_id, name, city, md], [o.proposal_id, city, md]].map((x) => 'byOther Proposal-' + x.filter(Boolean).join('_'));
  return forms.find((x) => x.length <= room) ?? forms.at(-1);
}
// A proposal the app wrote earlier under a name too long for Word: the shorter name it should have (same date, same "(2)"), or its own name.
const fittedName = (o, f) => {
  if (f.kind !== 'Proposal' || f.version == null) return f.name;
  const m = f.name.match(/^byOther Proposal-.*_(\d\d)-(\d\d)-(\d{4})( \(\d+\))?(\.pdf|\.docx)$/i); if (!m) return f.name;
  const fit = proposalStem(o, `${m[3]}-${m[1]}-${m[2]}`) + (m[4] || '') + m[5];
  return fit.length < f.name.length ? fit : f.name;
};

// ---- keeping the lead and its library folder in step
// Makes sure the folder is there, then copies every file the app holds for the lead that the library does not have yet (a backup, in the
// right numbered folder). Safe to run as often as wanted: a file already copied is not copied again.
const syncing = new Set();
export async function syncOpportunity(id, { force = false } = {}) {
  pdfSeen.delete(id);
  if (!enabled()) return { enabled: false, pushed: 0 };
  // Opening a lead runs this. A new or declined lead that has no folder, no P number and nothing to back up is left alone (no folder is
  // made just by looking); `force` is the Sync button, which always makes the folder.
  const [o] = await q('SELECT sp_item_id, proposal_id, status FROM opportunities WHERE id=$1', [id]); if (!o) throw new HttpError(404, 'Opportunity not found.');
  const [{ n }] = await q('SELECT count(*)::int AS n FROM opportunity_files WHERE opportunity_id=$1 AND storage_key IS NOT NULL AND sp_url IS NULL AND sp_removed_at IS NULL', [id]);
  if (!force && !o.sp_item_id && !o.proposal_id && ['New', 'Declined'].includes(o.status) && !n) return { enabled: true, linked: false, pushed: 0, waiting: true };
  if (syncing.has(id)) return { enabled: true, busy: true, pushed: 0 };
  syncing.add(id);
  try {
    let dir; try { dir = await ensureOpportunityFolder(id); } catch (e) { await q('UPDATE opportunities SET sp_error=$2 WHERE id=$1', [id, oneLine(e)]).catch(() => {}); return { enabled: true, linked: false, pushed: 0, error: oneLine(e) }; }
    // Every file the app holds is copied into the library ONCE. After that the library decides: a copy renamed there keeps its new name
    // here, one moved elsewhere is left alone, and one deleted there is not put back and is no longer listed on the lead.
    const rows = await q(`SELECT id, kind, name, storage_key, mime, size, sp_url, sp_item_id, version, meta, sha256 FROM opportunity_files WHERE opportunity_id=$1 AND storage_key IS NOT NULL AND sp_removed_at IS NULL ORDER BY created_at`, [id]);
    const extras = await extraFolders(id);
    const [lead] = await q('SELECT name, gc_name, city, proposal_id, sp_path, invitations FROM opportunities WHERE id=$1', [id]), others = await otherGcs(id, lead);
    const taken = new Set((await q('SELECT lower(name) AS n FROM opportunity_files WHERE opportunity_id=$1', [id])).map((r) => r.n));
    const owned = new Map((await q('SELECT id, sp_item_id FROM opportunity_files WHERE opportunity_id=$1 AND sp_item_id IS NOT NULL AND sp_removed_at IS NULL', [id])).map((r) => [r.sp_item_id, r.id]));
    const { UPLOAD_DIR } = await import('./documents.js'), subs = new Map(), done = [], fixed = [], shortened = [], removed = [], failed = [];
    const gone = async (f) => { await q('UPDATE opportunity_files SET sp_removed_at=now() WHERE id=$1', [f.id]); removed.push(f.name); };
    const rename = async (f, name) => { await q('UPDATE opportunity_files SET name=$2 WHERE id=$1', [f.id, name]); taken.delete(f.name.toLowerCase()); taken.add(name.toLowerCase()); };
    for (const f of rows) {
      const file = path.join(UPLOAD_DIR, path.basename(f.storage_key)); if (!fs.existsSync(file)) continue;
      try {
        const subName = SUBFOLDER[f.kind] || SUBFOLDER.Other, owner = mirrored(f.kind) ? null : ownerOf(others, f.meta?.gc); if (owner && !owner.folder) continue;   // another GC's proposal waits for that GC's folder
        const home = owner?.folder ?? null, base = home?.sp_item_id ?? dir.id, key = base + '|' + subName;
        if (!subs.has(key)) { const sf = await SP.ensureFolder(base, subName); subs.set(key, { id: sf.id, kids: await SP.listFolder(sf.id) }); }
        const sub = subs.get(key), same = (x, y) => (cleanFileName(x) || x).toLowerCase() === (cleanFileName(y) || y).toLowerCase();
        // a library file another record of this lead already points at is that record's, never this one's; a match by name must be the same size
        const free = (k) => !k.folder && !k.claimed && !(owned.has(k.id) && owned.get(k.id) !== f.id), named = (n) => sub.kids.find((k) => free(k) && same(k.name, n) && (k.size == null || Number(k.size) === Number(f.size)));
        // a proposal the app wrote under a name too long for Word gets the shorter one (in the library and here), unless that name is in use
        let target = fittedName(home ? { ...lead, gc_name: home.gc_name, sp_path: home.sp_path } : lead, f); if (target !== f.name && taken.has(target.toLowerCase())) target = f.name;
        if (f.sp_item_id) {   // copied before: found again by the library's own id
          const mine = sub.kids.find((k) => !k.folder && k.id === f.sp_item_id);
          if (!mine) { const live = await SP.getItem(f.sp_item_id); if (!live) await gone(f); else if (live.webUrl && live.webUrl !== f.sp_url) await q('UPDATE opportunity_files SET sp_url=$2 WHERE id=$1', [f.id, live.webUrl]); continue; }
          mine.claimed = true; let url = mine.webUrl ?? f.sp_url;
          if (same(mine.name, f.name)) { if (target !== f.name) { try { const r = await SP.renameFile(mine.id, target); mine.name = r.name; url = r.webUrl ?? url; await rename(f, target); shortened.push(target); } catch { /* open in Word: next time */ } } }
          else if (!taken.has(mine.name.toLowerCase())) await rename(f, mine.name);   // renamed by hand in the library: the lead shows the same name
          if (url !== f.sp_url) await q('UPDATE opportunity_files SET sp_url=$2 WHERE id=$1', [f.id, url]);
          continue;
        }
        // a file found by its name counts as this one's copy only when its bytes are the same (SHA-256); its own earlier copy (by address) always does
        let mineSha = null; const sha = async () => (mineSha ??= f.sha256 || (await SP.fileSha(file)));
        const verified = async (k) => (k && (await SP.contentSha(k.id)) === (await sha()) ? k : null);   // a download that fails throws: this record waits for the next sync
        const there = (await verified(named(target))) ?? (f.sp_url ? sub.kids.find((k) => free(k) && k.webUrl === f.sp_url) ?? null : null), prev = !there && target !== f.name ? await verified(named(f.name)) : null;
        // A copy saved before file names kept their ending: the name was cut at 90 characters, which dropped ".pdf" or ".docx" from a long
        // one. The same file (same size, the cut name, no ending) is given its real name instead of being copied a second time.
        const cut = cleanName(f.name).toLowerCase(), broken = there || prev || cut === (cleanFileName(f.name) || f.name).toLowerCase() ? null : sub.kids.find((k) => free(k) && !/\.[a-z0-9]{1,8}$/i.test(k.name) && k.name.toLowerCase().startsWith(cut) && Number(k.size) === Number(f.size)) ?? null;
        const brokenOk = broken ? await verified(broken) : null;
        let up = there, how = there ? 'there' : 'copied';
        const old = prev || brokenOk;
        if (old) { try { up = await SP.renameFile(old.id, target); old.name = up.name; how = broken ? 'fixed' : 'there'; } catch { target = f.name; up = prev; how = 'there'; } }   // a rename that is refused (the file is open) leaves everything as it was
        if (up) (there || old).claimed = true;
        if (!up && f.sp_url) { await gone(f); continue; }   // it was copied before and is not there any more: taken out by hand, so it is not put back
        if (!up) { up = await SP.uploadFromPath(sub.id, target, file, Number(f.size) || fs.statSync(file).size, f.mime || 'application/octet-stream', { skip: sub.kids.filter((k) => k.claimed).map((k) => k.id) }); if (up.name && up.name !== target && !taken.has(up.name.toLowerCase())) target = up.name; sub.kids.push({ id: up.id, name: up.name ?? target, folder: false, webUrl: up.webUrl, size: f.size, claimed: true }); how = 'copied'; }
        if (target !== f.name) { await rename(f, target); shortened.push(target); }
        const sizeOk = how === 'copied' || up.size == null || Number(up.size) === Number(f.size) || Number((there || old)?.size) === Number(f.size);
        if (f.kind === 'Plans' && sizeOk) { await q('UPDATE opportunity_files SET sp_url=$2, sp_item_id=$3, storage_key=NULL WHERE id=$1', [f.id, up.webUrl ?? null, up.id ?? null]); await fs.promises.rm(file, { force: true }); }   // big plan sets live in the library only, as when they are uploaded
        else await q('UPDATE opportunity_files SET sp_url=$2, sp_item_id=$3 WHERE id=$1', [f.id, up.webUrl ?? null, up.id ?? null]);
        if (up.id) owned.set(up.id, f.id);
        if (how === 'copied') done.push(target); else if (how === 'fixed') fixed.push(target);
      } catch (e) { if (e instanceof SP.Unreadable) continue; failed.push(`${f.name}: ${oneLine(e)}`); }   // could not compare with the library: left as it is, tried at the next sync
    }
    // plans the app keeps only in the library: one deleted from 01. DL by hand is no longer listed on the lead
    const planRows = await q(`SELECT id, name, sp_url, sp_item_id FROM opportunity_files WHERE opportunity_id=$1 AND kind='Plans' AND storage_key IS NULL AND sp_url IS NOT NULL AND sp_removed_at IS NULL`, [id]);
    let src = null; if (planRows.length || extras.length) { try { src = await SP.listPath(dir.id, SUBFOLDER.Plans); } catch { /* tried again next time */ } }
    if (src) for (const f of planRows) {
      try {
        const cutName = cleanName(f.name).toLowerCase(), hit = (f.sp_item_id && src.find((k) => k.id === f.sp_item_id)) || src.find((k) => !k.folder && (k.webUrl === f.sp_url || k.name.toLowerCase() === (cleanFileName(f.name) || f.name).toLowerCase() || k.name.toLowerCase() === cutName));
        if (hit) { if (hit.id !== f.sp_item_id) await q('UPDATE opportunity_files SET sp_item_id=$2 WHERE id=$1', [f.id, hit.id]); continue; }
        if (f.sp_item_id && (await SP.getItem(f.sp_item_id))) continue;   // moved into another folder by hand
        await gone(f);
      } catch { /* tried again next time */ }
    }
    // a bundled job: whatever is in the main folder's 01. DL (files and folders) is copied under each other GC once; taken out there by hand, it is not copied again
    let plansCopied = 0;
    if (extras.length && src) {
      for (const x of extras) {
        try { const dst = await SP.ensureFolder(x.sp_item_id, SUBFOLDER.Plans), have = new Set((await SP.listFolder(dst.id)).map((k) => k.name.toLowerCase())), seen = new Set(Array.isArray(x.plans_copied) ? x.plans_copied : []), names = []; let changed = false;
          for (const k of src) { if (seen.has(k.id)) continue; if (!have.has(k.name.toLowerCase())) { await SP.copyItem(k.id, dst.id); names.push(k.name); } seen.add(k.id); changed = true; }
          if (changed) await q('UPDATE opportunity_folders SET plans_copied=$3 WHERE opportunity_id=$1 AND gc_name=$2', [id, x.gc_name, JSON.stringify([...seen])]);
          if (names.length) { plansCopied += names.length; await note(id, `Plans copied to the ${x.gc_name} folder: ${names.slice(0, 12).join(', ')}${names.length > 12 ? ` and ${names.length - 12} more` : ''}.`); }
        } catch (e) { failed.push(`Plans for ${x.gc_name}: ${oneLine(e)}`); }
      }
    }
    // Files Windows saved under a short "8.3" name (BYOTHE-1.PDF) when the full path was too long: often a Word file with .PDF on it, which
    // SharePoint then cannot open. The real kind is read from the file itself and it is given a proper proposal name.
    let renamedShort = [];
    try { renamedShort = await repairShortNames(id, lead, dir, extras); } catch (e) { failed.push(`Short file names: ${oneLine(e)}`); }
    // second copies SharePoint saved as "name 1.pdf" next to "name.pdf" (the same file, same size) are taken out (to the recycle bin)
    let copies = [];
    try { copies = await removeCopies(id, dir, extras); } catch (e) { failed.push(`Duplicate copies: ${oneLine(e)}`); }
    if (copies.length) await note(id, `Duplicate copies removed from the SharePoint folder (the same file saved twice, as "name 1"; they are in the SharePoint recycle bin): ${copies.slice(0, 12).join(', ')}${copies.length > 12 ? ` and ${copies.length - 12} more` : ''}.`);
    if (renamedShort.length) await note(id, `Files saved by Windows under a short name were given their proper name and type: ${renamedShort.join('; ')}. This happens when the full path on the PC is too long for Word; keep proposal names short when saving into the folder.`);
    if (removed.length) await note(id, `Deleted from the SharePoint folder by hand, so no longer listed on the lead and not copied back: ${removed.slice(0, 12).join(', ')}${removed.length > 12 ? ` and ${removed.length - 12} more` : ''}.`);
    if (done.length) await note(id, `Copied to the SharePoint folder as a backup: ${done.slice(0, 12).join(', ')}${done.length > 12 ? ` and ${done.length - 12} more` : ''}.`);
    if (fixed.length) await note(id, `Files in the SharePoint folder that had lost their ending (.pdf, .docx) were given their full name: ${fixed.slice(0, 12).join(', ')}.`);
    if (shortened.length) await note(id, `Proposal files were given a shorter name so Word can open and save them from File Explorer (the GC and the project are already in the folder path): ${shortened.slice(0, 12).join(', ')}.`);
    if (failed.length) await note(id, `Not copied to SharePoint: ${failed.slice(0, 5).join('; ')}`);
    return { enabled: true, linked: true, pushed: done.length, fixed: fixed.length, shortened: shortened.length, plansCopied, removed: removed.length, renamedShort: renamedShort.length, copies: copies.length, failed, folderUrl: dir.webUrl };
  } finally { syncing.delete(id); }
}

// "name 1.pdf" (or "name 2.pdf") beside "name.pdf" of the same size, in 01. DL and 02. Proposal of the job's folders: the copy SharePoint
// made when the same file was saved twice. It is deleted (to the recycle bin) and anything on the lead that pointed at it points at the original.
const COPY = /^(.*\S) (\d{1,2})(\.[a-z0-9]{1,8})$/i;
export async function removeCopies(id, dir, extras = []) {
  const out = [];
  for (const folderId of [dir.id, ...extras.map((x) => x.sp_item_id)]) {
    for (const sub of [SUBFOLDER.Plans, SUBFOLDER.Proposal]) {
      let kids = []; try { kids = (await SP.listPath(folderId, sub)).filter((k) => !k.folder); } catch { continue; }
      for (const k of kids) {
        const m = k.name.match(COPY); if (!m) continue;
        // the same file: same size and the same content fingerprint SharePoint keeps for every file (no fingerprint, no removal)
        const orig = kids.find((x) => x.id !== k.id && x.name.toLowerCase() === (m[1] + m[3]).toLowerCase() && x.size != null && Number(x.size) === Number(k.size) && x.hash && x.hash === k.hash);
        if (!orig) continue;
        try {
          await SP.deleteItem(k.id); out.push(k.name);
          await tx(async (t) => {
            const owner = (await t('SELECT id FROM opportunity_files WHERE opportunity_id=$1 AND sp_item_id=$2 LIMIT 1', [id, orig.id]))[0];
            for (const r of await t('SELECT id, submission_id, storage_key FROM opportunity_files WHERE opportunity_id=$1 AND sp_item_id=$2', [id, k.id])) {
              if (!owner) { await t('UPDATE opportunity_files SET sp_item_id=$2, sp_url=$3, name=$4 WHERE id=$1', [r.id, orig.id, orig.webUrl ?? null, orig.name]); continue; }
              // the original is already another row's file: this row was only the copy, so it is no longer listed (a submitted one keeps its record)
              await t('UPDATE opportunity_files SET sp_item_id=NULL, sp_url=NULL, sp_removed_at=now() WHERE id=$1', [r.id]);
            }
            if (k.webUrl) await t('UPDATE documents SET sp_url=$2 WHERE sp_url=$1', [k.webUrl, orig.webUrl ?? null]);
          });
        } catch { /* open somewhere: tried again next time */ }
      }
    }
  }
  if (out.length) pdfSeen.delete(id);
  return out;
}

const SHORT = /^[A-Z0-9_$&#!@%'()-]{1,8}[~-]\d{1,3}\.[A-Z0-9]{1,4}$/;   // BYOTHE~1.PDF, BYOTHE-1.PDF: Windows' short form of a long name
async function repairShortNames(id, lead, dir, extras) {
  const out = [], { UPLOAD_DIR } = await import('./documents.js');
  for (const [folderId, who] of [[dir.id, lead], ...extras.map((x) => [x.sp_item_id, { ...lead, gc_name: x.gc_name, sp_path: x.sp_path }])]) {
    let kids = []; try { kids = await SP.listPath(folderId, SUBFOLDER.Proposal); } catch { continue; }
    const names = new Set(kids.map((k) => k.name.toLowerCase()));
    for (const k of kids.filter((x) => !x.folder && SHORT.test(x.name)).slice(0, 10)) {
      const tmp = path.join(UPLOAD_DIR, `.short-${crypto.randomBytes(6).toString('hex')}`);
      try {
        await fs.promises.mkdir(UPLOAD_DIR, { recursive: true }); await SP.downloadToFile(k.id, tmp, 60 * 1024 * 1024);
        const head = Buffer.alloc(4096); const fh = await fs.promises.open(tmp, 'r'); const { bytesRead } = await fh.read(head, 0, 4096, 0); await fh.close();
        const top = head.subarray(0, bytesRead), ext = top.subarray(0, 4).toString('latin1') === '%PDF' ? '.pdf' : top[0] === 0x50 && top[1] === 0x4b ? (top.includes(Buffer.from('xl/')) ? '.xlsx' : '.docx') : null; if (!ext) continue;
        const day = k.modified ? todayEastern(new Date(k.modified)) : todayEastern(), stem = proposalStem(who, day); let name = stem + ext;
        for (let n = 2; names.has(name.toLowerCase()); n++) name = `${stem} (${n})${ext}`;
        const r = await SP.renameFile(k.id, name); names.add(String(r.name || name).toLowerCase()); out.push(`${k.name} is now ${r.name || name}`);
      } finally { await fs.promises.rm(tmp, { force: true }).catch(() => {}); }
    }
  }
  if (out.length) pdfSeen.delete(id);
  return out;
}

// The proposals of a lead, wherever they are: written or uploaded in the app, or saved by hand into 02. Proposal in the library (a Word file
// edited there, a PDF saved from it). The same file in both places is one entry and opens from the library. Newest first; `latestPdf`
// and `latestWord` are what the lead and the project show.
export async function proposalView(oppId) {
  const [o] = await q('SELECT gc_name, invitations FROM opportunities WHERE id=$1', [oppId]); if (!o) throw new HttpError(404, 'Opportunity not found.');
  const app = await q(`SELECT id, name, created_at, sp_url, sp_item_id, submission_id, meta, (storage_key IS NOT NULL) AS local FROM opportunity_files WHERE opportunity_id=$1 AND kind='Proposal' AND sp_removed_at IS NULL`, [oppId]);
  let lib = { enabled: enabled(), linked: false, proposals: [] }; try { lib = await folderFiles(oppId); } catch (e) { lib = { enabled: enabled(), linked: false, proposals: [], error: oneLine(e) }; }
  const others = await otherGcs(oppId, o), iso = (d) => (d ? new Date(d).toISOString() : null), wordOrPdf = (n) => /\.(pdf|docx?)$/i.test(n) && !n.startsWith('~$');
  // one GC's proposals: what the app holds for it and what is in its folder, the same file counted once (it opens from the library)
  const merge = (mine, found) => {
    const own = new Map(mine.filter((f) => f.sp_item_id).map((f) => [f.sp_item_id, f])), paired = new Set(), entries = [];
    for (const s of found) {
      const f = own.get(s.id) ?? mine.find((x) => !x.sp_item_id && !paired.has(x.id) && x.sp_url && x.sp_url === s.webUrl);
      if (f) paired.add(f.id);
      entries.push({ name: s.name, at: iso(s.modified) ?? (f ? iso(f.created_at) : null), href: s.webUrl || f?.sp_url, where: f ? 'App and SharePoint' : 'SharePoint', fileId: f?.id ?? null, itemId: f && f.sp_item_id !== s.id ? null : s.id ?? null, used: !!f?.submission_id });
    }
    for (const f of mine) if (!paired.has(f.id)) entries.push({ name: f.name, at: iso(f.created_at), href: f.local ? `/api/opportunity-files/${f.id}` : f.sp_url, where: 'App', fileId: f.id, itemId: f.sp_item_id ?? null, used: !!f.submission_id });
    const all = entries.filter((x) => x.href).sort((x, y) => String(y.at || '').localeCompare(String(x.at || '')));
    const latestPdf = all.find((x) => /\.pdf$/i.test(x.name)) ?? null, latestWord = all.find((x) => /\.docx?$/i.test(x.name)) ?? null;
    return { latestPdf, latestWord, total: all.length, earlier: all.filter((x) => x !== latestPdf && x !== latestWord) };
  };
  const gcs = [];
  for (const x of others) {
    let found = [], error = null; if (enabled() && x.folder) { try { found = (await SP.listPath(x.folder.sp_item_id, SUBFOLDER.Proposal)).filter((k) => !k.folder && wordOrPdf(k.name)); } catch (e) { error = oneLine(e); } }
    const url = x.folder?.folder_url ?? null;
    gcs.push({ gc: x.gc, ...merge(app.filter((f) => ownerOf(others, f.meta?.gc) === x), found), folderUrl: url, proposalFolderUrl: url ? url.replace(/\/$/, '') + '/' + encodeURIComponent(SUBFOLDER.Proposal) : null, error });
  }
  return { enabled: !!lib.enabled, linked: !!lib.linked, error: lib.error ?? null, folderUrl: lib.folderUrl ?? null, proposalFolderUrl: lib.proposalFolderUrl ?? null, plansFolderUrl: lib.plansFolderUrl ?? null,
    gc: o.gc_name, ...merge(app.filter((f) => !ownerOf(others, f.meta?.gc)), lib.proposals || []), gcs, plans: lib.allPlans ?? [] };
}

// Deletes one proposal file from the lead's library folders (02. Proposal of the main GC or of another GC of a bundle), by the library's
// id or, failing that, by name. Only a file that really is in one of those folders can be deleted this way. Returns its name, or null.
export async function removeLibraryProposal(oppId, { itemId = null, name = null, rowId = null }) {
  pdfSeen.delete(oppId);
  if (!enabled()) return null;
  const [o] = await q('SELECT sp_item_id FROM opportunities WHERE id=$1', [oppId]); if (!o) throw new HttpError(404, 'Opportunity not found.');
  const want = name ? (cleanFileName(name) || name).toLowerCase() : null;
  for (const folderId of [o.sp_item_id, ...(await extraFolders(oppId)).map((x) => x.sp_item_id)].filter(Boolean)) {
    const kids = (await SP.listPath(folderId, SUBFOLDER.Proposal)).filter((k) => !k.folder), hit = (itemId && kids.find((k) => k.id === itemId)) || (!itemId && want && kids.find((k) => k.name.toLowerCase() === want));
    if (hit) { const [{ n }] = await q('SELECT count(*)::int AS n FROM opportunity_files WHERE opportunity_id=$1 AND sp_item_id=$2 AND sp_removed_at IS NULL AND id IS DISTINCT FROM $3::uuid', [oppId, hit.id, rowId]); if (n > 0) return { name: hit.name, shared: true };   // another record's file: left in the folder
      await SP.deleteItem(hit.id); return { name: hit.name }; }
  }
  return null;
}

// The latest proposal PDF of a lead, for the Submittal Tracker: one for the lead's GC (the newer of the app's own and what is in the
// library's 02. Proposal), and, for a job pitched to several GCs that keeps a folder under each, one per GC from that GC's own folder
// (their prices can differ, so their PDFs can too). One request to SharePoint per folder; the answer is kept for a minute.
const pdfSeen = new Map();
export const forgetLatestPdfs = (oppId) => (oppId ? pdfSeen.delete(oppId) : pdfSeen.clear());
export async function latestProposalPdfs(oppId) {
  const hit = pdfSeen.get(oppId); if (hit && Date.now() - hit.at < 60000) return hit.value;
  const [o] = await q('SELECT id, gc_name, sp_item_id, invitations FROM opportunities WHERE id=$1', [oppId]); if (!o) throw new HttpError(404, 'Opportunity not found.');
  const rows = await q(`SELECT id, name, created_at, sp_url, meta, (storage_key IS NOT NULL) AS local FROM opportunity_files WHERE opportunity_id=$1 AND kind='Proposal' AND sp_removed_at IS NULL AND name ~* '\\.pdf$' ORDER BY created_at DESC`, [oppId]);
  const others = await otherGcs(oppId, o), iso = (d) => (d ? new Date(d).toISOString() : null);
  const appFor = (x) => { const a = rows.find((f) => ownerOf(others, f.meta?.gc) === x && (f.local || f.sp_url)); return a ? { name: a.name, at: iso(a.created_at), href: a.local ? `/api/opportunity-files/${a.id}` : a.sp_url, where: 'App' } : null; };
  let error = null;
  const inFolder = async (itemId) => { if (!enabled() || !itemId) return null; try { const p = (await SP.listPath(itemId, SUBFOLDER.Proposal)).filter((k) => !k.folder && /\.pdf$/i.test(k.name) && !k.name.startsWith('~$')).sort((x, y) => String(y.modified || '').localeCompare(String(x.modified || '')))[0]; return p ? { name: p.name, at: iso(p.modified), href: p.webUrl, where: 'SharePoint' } : null; } catch (e) { error = oneLine(e); return null; } };
  // the same file opens from the library; otherwise the newer one
  const pick = (app, lib) => (!app ? lib : !lib ? app : (cleanFileName(app.name) || app.name).toLowerCase() === lib.name.toLowerCase() || String(lib.at) >= String(app.at) ? lib : app);
  const main = pick(appFor(null), await inFolder(o.sp_item_id)), pdfs = main ? [{ gc: o.gc_name, ...main }] : [];
  for (const x of others) { const p = pick(appFor(x), x.folder ? await inFolder(x.folder.sp_item_id) : null); if (p) pdfs.push({ gc: x.gc, ...p }); }
  const value = { pdfs, perGc: others.length > 0, error };
  if (!error) pdfSeen.set(oppId, { at: Date.now(), value });
  return value;
}

// What is in the job's folder right now: the BID SET plan PDFs in 01. DL (for the Open Plans link) and the PDFs in 02. Proposal.
// A lead whose folder exists in SharePoint but was never linked is linked here (nothing is created for a lead that has no P number yet).
export async function folderFiles(oppId) {
  if (!enabled()) return { enabled: false, plans: [], allPlans: [], proposals: [] };
  let [o] = await q('SELECT id, sp_item_id, proposal_id, status FROM opportunities WHERE id=$1', [oppId]); if (!o) throw new HttpError(404, 'Opportunity not found.');
  if (!o.sp_item_id && (o.proposal_id || ['Reviewing', 'Accepted', 'Started', 'Submitted'].includes(o.status))) { await tryEnsureOpportunityFolder(oppId); [o] = await q('SELECT id, sp_item_id FROM opportunities WHERE id=$1', [oppId]); }
  if (!o?.sp_item_id) return { enabled: true, linked: false, plans: [], allPlans: [], proposals: [] };
  try {
    const kids = await SP.listFolder(o.sp_item_id), sub = (n) => kids.find((k) => k.folder && k.name === n);
    // an empty listing can mean the folder on record is gone (deleted or moved by hand): say so instead of showing nothing
    if (!kids.length && !(await SP.getItem(o.sp_item_id))) return { enabled: true, linked: false, plans: [], allPlans: [], proposals: [], error: 'The SharePoint folder for this lead is no longer in the library (deleted or moved). Press Sync With SharePoint to make it again.' };
    const pdf = (n) => /\.pdf$/i.test(n);
    // proposals: every PDF and Word file in 02. Proposal, newest first (a file saved there by hand counts the same as one made in the app)
    const [plans, allPlans, found] = await Promise.all([sub('01. DL') ? SP.findFiles(sub('01. DL').id, (n) => pdf(n) && isBidSet(n), 3) : [], sub('01. DL') ? SP.findFiles(sub('01. DL').id, (n) => /\.(pdf|zip)$/i.test(n), 3) : [], sub('02. Proposal') ? SP.findFiles(sub('02. Proposal').id, (n) => /\.(pdf|docx?)$/i.test(n) && !n.startsWith('~$'), 2) : []]);
    const proposals = found.sort((a, b) => String(b.modified || '').localeCompare(String(a.modified || '')));
    const [main] = await q('SELECT folder_url FROM opportunities WHERE id=$1', [oppId]);
    return { enabled: true, linked: true, plans, allPlans, proposals, folderUrl: main?.folder_url ?? null, plansFolderUrl: sub('01. DL')?.webUrl ?? null, proposalFolderUrl: sub('02. Proposal')?.webUrl ?? null };
  } catch (e) { return { enabled: true, linked: true, plans: [], allPlans: [], proposals: [], error: oneLine(e) }; }
}
