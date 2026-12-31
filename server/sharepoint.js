// SharePoint / OneDrive for Business through Microsoft Graph (app-only sign-in). It keeps the shared project folders:
//   <root>/<year>/<GC name>/<P#_Project_City>/{01. DL, 02. Proposal, 03. Change Orders, 04. Documents, 05. Material & Equipment Specs, 06. Billing}
// This is the layout the team already uses. Everything here is best-effort for the caller: a SharePoint problem is reported, never allowed to lose a local save.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { HttpError } from './http.js';
import { cleanName, cleanFileName, FOLDERS } from '../src/lib/estimating.ts';

let gfetch = (u, init = {}) => fetch(u, { signal: AbortSignal.timeout(180000), ...init });   // big uploads go in pieces; a piece that stalls for three minutes gives up
export const setGraphFetch = (f) => { gfetch = f; };   // tests stand in for Microsoft

export const settings = () => ({
  tenant: process.env.MS_TENANT_ID, clientId: process.env.MS_CLIENT_ID, secret: process.env.MS_CLIENT_SECRET,
  siteUrl: (process.env.MS_SITE_URL || '').replace(/\/$/, ''), library: process.env.MS_LIBRARY || 'Documents', root: (process.env.MS_ROOT_FOLDER ?? 'ByOther').split('/').filter(Boolean),
});
export const configured = () => { const s = settings(); return !!(s.tenant && s.clientId && s.secret && s.siteUrl); };
const need = () => { if (!configured()) throw new HttpError(503, 'SharePoint is not connected yet. Add the Microsoft settings (MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, MS_SITE_URL) on the server.'); return settings(); };

let tok = { value: null, exp: 0 }, drive = null;
export const resetCache = () => { tok = { value: null, exp: 0 }; drive = null; };
async function token() {
  if (tok.value && tok.exp > Date.now() + 60000) return tok.value;
  const s = need();
  const r = await gfetch(`https://login.microsoftonline.com/${encodeURIComponent(s.tenant)}/oauth2/v2.0/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: s.clientId, client_secret: s.secret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }) });
  const j = await r.json().catch(() => ({}));
  if (/AADSTS7000215/.test(j.error_description || '')) throw new HttpError(502, 'Microsoft rejected the client secret. MS_CLIENT_SECRET must be the secret VALUE (the long text Azure shows once, when the secret is created), not the Secret ID. In Azure, open the app registration, then Certificates & secrets, create a new secret, copy its Value right away, and paste it into MS_CLIENT_SECRET on Render.');
  if (!r.ok || !j.access_token) throw new HttpError(502, `Microsoft did not accept the app sign-in${j.error_description ? ': ' + String(j.error_description).split('\r')[0].slice(0, 160) : ''}. Check the tenant, client ID and secret.`);
  tok = { value: j.access_token, exp: Date.now() + (j.expires_in || 3000) * 1000 }; return tok.value;
}
async function graph(method, path, { body, raw, headers = {}, absolute } = {}) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await gfetch(absolute ? path : 'https://graph.microsoft.com/v1.0' + path, { method, headers: { authorization: 'Bearer ' + (await token()), ...(body && !raw ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? (raw ? body : JSON.stringify(body)) : undefined });
    if ((r.status === 429 || r.status === 503) && attempt < 2) { await new Promise((ok) => setTimeout(ok, Math.min(3000, Number(r.headers?.get?.('retry-after') || 1) * 1000))); continue; }
    if (r.status === 401 && attempt === 0) { tok = { value: null, exp: 0 }; continue; }
    if (r.status === 404) return null;
    if (!r.ok) { const j = await r.json().catch(() => ({})); const e = new HttpError(502, `SharePoint answered with an error (${r.status}${j?.error?.code ? ' ' + j.error.code : ''}).`); e.graph = r.status; e.code = j?.error?.code; throw e; }
    return r.status === 204 ? {} : r.json().catch(() => ({}));
  }
}
// MS_SITE_URL is often pasted with extra parts (a library, "Forms/AllItems.aspx", a query). Only the site itself matters:
// https://<tenant>.sharepoint.com/sites/<name> (or /teams/<name>, or the bare host for the root site).
export function siteParts(raw) {
  let u; try { u = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw); } catch { return null; }
  const seg = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  // a share link looks like /:u:/r/sites/<name>/SitePages/..., so the site is found wherever "sites" or "teams" appears
  const at = seg.findIndex((x, i) => ['sites', 'teams'].includes(x.toLowerCase()) && seg[i + 1]);
  const site = at >= 0 ? '/' + seg.slice(at, at + 2).map(encodeURIComponent).join('/') : '';
  return { host: u.hostname, path: site, personal: /-my\.sharepoint\.com$/i.test(u.hostname) };
}
async function visibleSites() {
  try { const r = await graph('GET', '/sites?search=*&$top=25&$select=webUrl,displayName'); return (r?.value || []).map((x) => x.webUrl).filter((x) => x && !/-my\.sharepoint\.com/i.test(x)).slice(0, 8); } catch { return []; }
}
async function driveId() {
  if (drive) return drive; const s = need(); const parts = siteParts(s.siteUrl);
  if (!parts) throw new HttpError(502, 'MS_SITE_URL is not a web address. It should look like https://<yourtenant>.sharepoint.com/sites/<SiteName>.');
  if (parts.personal) throw new HttpError(502, 'MS_SITE_URL points at a personal OneDrive (-my.sharepoint.com). Use the shared team site instead: https://<yourtenant>.sharepoint.com/sites/<SiteName>.');
  const site = await graph('GET', parts.path ? `/sites/${parts.host}:${parts.path}` : `/sites/${parts.host}`);
  if (!site?.id) {
    const seen = await visibleSites();
    throw new HttpError(502, `SharePoint has no site at ${parts.host}${parts.path || '/'}. Set MS_SITE_URL to the site's address, like https://${parts.host}/sites/<SiteName>.${seen.length ? ' Sites this app can see: ' + seen.join(' , ') + '.' : ' The app could not list any sites; check that Sites.ReadWrite.All has admin consent.'}`);
  }
  const drives = (await graph('GET', `/sites/${site.id}/drives`))?.value || []; const d = drives.find((x) => x.name.toLowerCase() === s.library.toLowerCase());
  if (!d) throw new HttpError(502, `The site has no document library named "${s.library}". Libraries here: ${drives.map((x) => x.name).join(', ') || 'none'}. Set MS_LIBRARY to one of them.`);
  drive = d.id; return drive;
}
async function children(parentId) {
  const d = await driveId(); const out = []; let next = `/drives/${d}/${parentId === 'root' ? 'root' : 'items/' + parentId}/children?$top=200&$select=id,name,folder,file,webUrl,size,lastModifiedDateTime`;
  for (let i = 0; i < 20 && next; i++) { const r = await graph('GET', next, { absolute: next.startsWith('http') }); if (!r) break; out.push(...(r.value || [])); next = r['@odata.nextLink'] || null; }
  return out;
}
const key = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Finds a folder by name under a parent (ignoring case and punctuation) or creates it. `alsoMatch` lets a caller accept an older folder name (for example the same job before it had a P number).
export async function ensureFolder(parentId, name, { alsoMatch = (n) => false } = {}) {
  const d = await driveId(), clean = cleanName(name); if (!clean) throw new HttpError(400, 'A folder name is empty.');
  const kids = (await children(parentId)).filter((c) => c.folder);
  const hit = kids.find((c) => key(c.name) === key(clean)) || kids.find((c) => alsoMatch(c.name));
  if (hit) return { id: hit.id, name: hit.name, webUrl: hit.webUrl, existed: true };
  try {
    const r = await graph('POST', `/drives/${d}/${parentId === 'root' ? 'root' : 'items/' + parentId}/children`, { body: { name: clean, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' } });
    return { id: r.id, name: r.name, webUrl: r.webUrl, existed: false };
  } catch (e) {
    if (e.code === 'nameAlreadyExists' || e.graph === 409) { const again = (await children(parentId)).find((c) => key(c.name) === key(clean)); if (again) return { id: again.id, name: again.name, webUrl: again.webUrl, existed: true }; }
    throw e;
  }
}
// Walks root -> year -> GC -> project folder, creating what is missing, then the standard sub-folders.
export async function ensureProjectFolder({ year, gc, folderName, alsoMatch }) {
  const s = need(); let parent = 'root', path = [];
  for (const seg of [...s.root, String(year), gc]) { const f = await ensureFolder(parent, seg); parent = f.id; path.push(f.name); }
  const proj = await ensureFolder(parent, folderName, { alsoMatch }); path.push(proj.name);
  const subs = {}; for (const name of FOLDERS) { const f = await ensureFolder(proj.id, name); subs[name] = f.id; }
  return { id: proj.id, name: proj.name, webUrl: proj.webUrl, path, subs, existed: proj.existed };
}
// Walks (and creates what is missing of) a folder path below the library root. Returns the last folder.
export async function ensurePath(segments) {
  let parent = 'root', last = null; const path = [];
  for (const seg of segments) { last = await ensureFolder(parent, seg); parent = last.id; path.push(last.name); }
  return { ...last, path };
}
export async function renameItem(itemId, name) {
  const d = await driveId(); const r = await graph('PATCH', `/drives/${d}/items/${itemId}`, { body: { name: cleanName(name) } });
  if (!r) throw new HttpError(404, 'That SharePoint folder no longer exists.'); return { id: r.id, name: r.name, webUrl: r.webUrl };
}
// Copies a file or a whole folder into another folder of the library. SharePoint does the copy itself, in the background.
export async function copyItem(itemId, destFolderId) {
  const d = await driveId(); const r = await graph('POST', `/drives/${d}/items/${encodeURIComponent(itemId)}/copy`, { body: { parentReference: { driveId: d, id: destFolderId } } });
  if (!r) throw new HttpError(404, 'That SharePoint item no longer exists.'); return true;
}
// Deletes a file from the library (it goes to the SharePoint recycle bin). Already gone counts as done.
export async function deleteItem(itemId) { const d = await driveId(); await graph('DELETE', `/drives/${d}/items/${encodeURIComponent(itemId)}`); return true; }
// Gives a file its name (keeping the ending). Used to repair copies that were saved without one.
export async function renameFile(itemId, filename) {
  const d = await driveId(); const r = await graph('PATCH', `/drives/${d}/items/${itemId}`, { body: { name: cleanFileName(filename) } });
  if (!r) throw new HttpError(404, 'That SharePoint file no longer exists.'); return { id: r.id, name: r.name, webUrl: r.webUrl };
}
// A file of this name already in the folder (SharePoint names are not case sensitive), or null.
export async function fileNamed(folderId, filename) {
  const d = await driveId(), name = cleanFileName(filename) || 'file';
  const r = await graph('GET', `/drives/${d}/items/${encodeURIComponent(folderId)}:/${encodeURIComponent(name)}?$select=id,name,webUrl,size,folder`);
  return r && r.id && !r.folder ? { id: r.id, name: r.name, webUrl: r.webUrl, size: r.size ?? null } : null;
}
// Where a file goes in a folder. SharePoint is never left to save "name 1.pdf": the same file (same name and size) already there is used
// as it is ({ existed: true }); a different file of that name gets its own name, "name (2).pdf", picked here. `skip` lists item ids that
// are already another record's file and so are never "the same file".
const withNumber = (name, n) => { const dot = name.lastIndexOf('.'); return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`; };
export async function placeFor(folderId, filename, size, { skip = [], bytes = null, filePath = null } = {}) {
  const name = cleanFileName(filename) || 'file';
  // "the same file" means the same bytes: same size, then the SHA-256 of the file here against the one in the library (read through once)
  let mine = null; const local = async () => (mine ??= bytes ? crypto.createHash('sha256').update(bytes).digest('hex') : filePath ? await fileSha(filePath) : null);
  const same = async (there) => { if (Number(there.size) !== Number(size) || skip.includes(there.id)) return false;
    const a = await local(); if (!a) return false; return (await contentSha(there.id)) === a; };
  for (let n = 1; n <= 50; n++) {
    const want = n === 1 ? name : withNumber(name, n), there = await fileNamed(folderId, want);
    if (!there) return { name: want };
    if (await same(there)) return { existing: { ...there, existed: true } };
  }
  throw new HttpError(409, `There are already 50 files named like ${name} in that folder.`);
}
export const fileSha = (p) => new Promise((ok) => { const h = crypto.createHash('sha256'); fs.createReadStream(p).on('data', (c) => h.update(c)).on('error', () => ok(null)).on('end', () => ok(h.digest('hex'))); });
// The SHA-256 of a file in the library, read through without keeping it in memory. null: the file is not there (404). A download that
// cannot be finished (throttled, timed out, cut off) throws Unreadable, so a caller never takes "could not read" for "different".
export class Unreadable extends HttpError { constructor() { super(502, 'SharePoint did not hand over the file to compare it. Try again shortly.'); } }
export async function contentSha(itemId) {
  const d = await driveId();
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await gfetch(`https://graph.microsoft.com/v1.0/drives/${d}/items/${encodeURIComponent(itemId)}/content`, { headers: { authorization: 'Bearer ' + (await token()) }, redirect: 'follow' }).catch(() => null);
    if (r?.status === 401 && attempt === 0) { tok = { value: null, exp: 0 }; continue; }
    if (r?.status === 404) return null;
    if (!r || r.status === 429 || r.status >= 500) { if (attempt < 3) { await new Promise((ok) => setTimeout(ok, Math.min(5000, Number(r?.headers?.get?.('retry-after') || 1) * 1000))); continue; } throw new Unreadable(); }
    if (!r.ok) throw new HttpError(502, `SharePoint refuses to hand over a file of the same name (${r.status}), so it cannot be compared. Rename or remove that file in the folder.`);
    const h = crypto.createHash('sha256');
    try { if (r.body && typeof r.body.getReader === 'function') { const rd = r.body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done) break; h.update(value); } } else h.update(Buffer.from(await r.arrayBuffer())); } catch { throw new Unreadable(); }
    return h.digest('hex');
  }
  throw new Unreadable();
}
// Uploads a file into a folder (by the rule above). Files over 4 MB go up in pieces. The name it was saved under is returned.
export async function uploadFile(folderId, filename, bytes, mime = 'application/octet-stream', opts = {}) {
  const d = await driveId();
  for (let attempt = 0; attempt < 3; attempt++) {
    const spot = await placeFor(folderId, filename, bytes.length, { ...opts, bytes }); if (spot.existing) return spot.existing;
    try { return await putBytes(d, folderId, spot.name, bytes, mime); } catch (e) { if (e.graph !== 409) throw e; }   // taken a moment ago: look again
  }
  throw new HttpError(409, `${filename} could not be saved: its name kept being taken.`);
}
async function putBytes(d, folderId, name, bytes, mime) {
  const base = `/drives/${d}/items/${folderId}:/${encodeURIComponent(name)}:`;
  if (bytes.length <= 4 * 1024 * 1024) { const r = await graph('PUT', base + '/content?@microsoft.graph.conflictBehavior=fail', { body: bytes, raw: true, headers: { 'content-type': mime } }); return { id: r.id, name: r.name, webUrl: r.webUrl }; }
  const sess = await graph('POST', base + '/createUploadSession', { body: { item: { '@microsoft.graph.conflictBehavior': 'fail' } } }); const chunk = 10 * 327680; let last = null;
  for (let at = 0; at < bytes.length; at += chunk) {
    const part = bytes.subarray(at, Math.min(bytes.length, at + chunk));
    const r = await gfetch(sess.uploadUrl, { method: 'PUT', headers: { 'content-length': String(part.length), 'content-range': `bytes ${at}-${at + part.length - 1}/${bytes.length}` }, body: part });
    if (!r.ok && r.status !== 202) { const e = new HttpError(502, `SharePoint stopped the upload (${r.status}).`); e.graph = r.status; throw e; } if (r.status !== 202) last = await r.json().catch(() => null);
  }
  return { id: last?.id, name: last?.name ?? name, webUrl: last?.webUrl };
}
// Same as uploadFile, but reads the file from disk in pieces, so a large plan set never has to sit in memory.
export async function uploadFromPath(folderId, filename, filePath, size, mime = 'application/octet-stream', opts = {}) {
  if (size <= 4 * 1024 * 1024) return uploadFile(folderId, filename, await fs.promises.readFile(filePath), mime, opts);
  const d = await driveId();
  for (let attempt = 0; attempt < 3; attempt++) {
    const spot = await placeFor(folderId, filename, size, { ...opts, filePath }); if (spot.existing) return spot.existing;
    try { return await putPath(d, folderId, spot.name, filePath, size); } catch (e) { if (e.graph !== 409) throw e; }
  }
  throw new HttpError(409, `${filename} could not be saved: its name kept being taken.`);
}
async function putPath(d, folderId, name, filePath, size) {
  const base = `/drives/${d}/items/${folderId}:/${encodeURIComponent(name)}:`;
  const sess = await graph('POST', base + '/createUploadSession', { body: { item: { '@microsoft.graph.conflictBehavior': 'fail' } } }), chunk = 10 * 327680, fh = await fs.promises.open(filePath, 'r'); let last = null;
  try {
    for (let at = 0; at < size; at += chunk) {
      const len = Math.min(chunk, size - at), buf = Buffer.alloc(len); await fh.read(buf, 0, len, at);
      const r = await gfetch(sess.uploadUrl, { method: 'PUT', headers: { 'content-length': String(len), 'content-range': `bytes ${at}-${at + len - 1}/${size}` }, body: buf });
      if (!r.ok && r.status !== 202) { const e = new HttpError(502, `SharePoint stopped the upload (${r.status}).`); e.graph = r.status; throw e; } if (r.status !== 202) last = await r.json().catch(() => null);
    }
  } finally { await fh.close(); }
  return { id: last?.id, name: last?.name ?? name, webUrl: last?.webUrl };
}
// Names of the sub-folders at a path below the library root (empty if the path does not exist yet).
export async function listFolderNames(segments) {
  let parent = 'root';
  for (const seg of segments) { const hit = (await children(parent)).find((c) => c.folder && key(c.name) === key(seg)); if (!hit) return []; parent = hit.id; }
  return (await children(parent)).filter((c) => c.folder).map((c) => c.name);
}
// Files (not folders) whose name passes `match`, looking down at most `depth` levels of sub-folders.
export async function findFiles(folderId, match, depth = 3) {
  const out = []; const walk = async (id, d) => { for (const c of await children(id)) { if (c.folder) { if (d > 0) await walk(c.id, d - 1); } else if (match(c.name)) out.push({ id: c.id, name: c.name, webUrl: c.webUrl, modified: c.lastModifiedDateTime ?? null, size: c.size ?? null, hash: fileHash(c) }); } };
  await walk(folderId, depth); return out;
}
export async function listFolder(itemId) { return (await children(itemId)).map((c) => ({ id: c.id, name: c.name, folder: !!c.folder, webUrl: c.webUrl, modified: c.lastModifiedDateTime ?? null, size: c.size ?? null })); }
// SharePoint's content fingerprint of a file: the same bytes give the same one
const fileHash = (c) => c.file?.hashes?.quickXorHash ?? c.file?.hashes?.sha256Hash ?? c.file?.hashes?.sha1Hash ?? null;
// What is in a folder reached by name below a known folder ("02. Proposal" inside a job folder), in one request. Empty when it is not there.
export async function listPath(itemId, rel) {
  const d = await driveId(); const out = []; let next = `/drives/${d}/items/${encodeURIComponent(itemId)}:/${String(rel).split('/').map(encodeURIComponent).join('/')}:/children?$top=200&$select=id,name,folder,file,webUrl,size,lastModifiedDateTime`;
  for (let i = 0; i < 10 && next; i++) { const r = await graph('GET', next, { absolute: next.startsWith('http') }); if (!r) break; out.push(...(r.value || [])); next = r['@odata.nextLink'] || null; }
  // hash: SharePoint's content fingerprint of a file (the same bytes give the same one)
  return out.map((c) => ({ id: c.id, name: c.name, folder: !!c.folder, webUrl: c.webUrl, modified: c.lastModifiedDateTime ?? null, size: c.size ?? null, hash: c.file?.hashes?.quickXorHash ?? c.file?.hashes?.sha256Hash ?? c.file?.hashes?.sha1Hash ?? null }));
}
// The item a SharePoint web address points to, or null (Graph's /shares lookup).
export async function itemFromUrl(url) {
  const r = await graph('GET', `/shares/u!${Buffer.from(String(url)).toString('base64url')}/driveItem?$select=id,name,webUrl,folder,parentReference`).catch(() => null);
  return r && r.id ? { id: r.id, name: r.name, webUrl: r.webUrl, folder: !!r.folder } : null;
}
// One item as it is now, or null when it is no longer in the library (deleted, or moved somewhere this app cannot see).
export async function getItem(itemId) {
  const d = await driveId(), r = await graph('GET', `/drives/${d}/items/${encodeURIComponent(itemId)}?$select=id,name,webUrl,folder,file,size,parentReference`);
  return r && r.id ? { id: r.id, name: r.name, webUrl: r.webUrl, folder: !!r.folder, path: pathFrom(r) } : null;
}
// Where an item is now, below the library root ("ByOther/2026/GC/C123_Job"), from its parent's path ("/drives/<id>/root:/ByOther/2026/GC").
// null when SharePoint does not say (the path then stays as it was saved).
function pathFrom(r) {
  const raw = r?.parentReference?.path; if (typeof raw !== 'string') return null;
  const at = raw.indexOf('root:'); if (at < 0) return null;
  let parent = raw.slice(at + 5); try { parent = decodeURIComponent(parent); } catch { /* left as SharePoint sent it */ }
  return [...parent.split('/').filter(Boolean), r.name].join('/');
}
// The company's own folder (MS_ROOT_FOLDER, "ByOther") is the one place in the library this app works in: the file picker starts there,
// and a file or folder named by the page must be inside it. The library can hold other departments' folders that a person cannot open in
// SharePoint themselves; the app's own access must not be a way around that. With MS_ROOT_FOLDER empty the whole library is the root.
export async function rootFolder() {
  const root = settings().root; if (!root.length) return null; let parent = 'root', hit = null;
  for (const seg of root) { hit = (await children(parent)).find((c) => c.folder && key(c.name) === key(seg)); if (!hit) throw new HttpError(404, `The ${root.join('/')} folder was not found in SharePoint.`); parent = hit.id; }
  return { id: hit.id, name: hit.name };
}
export async function mustBeInRoot(itemId) {
  const root = settings().root; if (!root.length) return;
  const it = await getItem(itemId), segs = String(it?.path || '').split('/');   // compared name by name with key(), the way rootFolder() finds it ("By Other" is "ByOther")
  if (!it || segs.length < root.length || !root.every((s, i) => key(segs[i]) === key(s))) throw new HttpError(404, 'That SharePoint file was not found.');
}
export async function downloadPicked(itemId) { await mustBeInRoot(itemId); return downloadFile(itemId); }
// One file's bytes from the library (for reading a proposal, contract or change order that already lives in SharePoint). Capped at 25 MB.
export async function downloadFile(itemId) {
  const d = await driveId(); const item = await graph('GET', `/drives/${d}/items/${encodeURIComponent(itemId)}?$select=id,name,size,file,folder`);
  if (!item) throw new HttpError(404, 'That SharePoint file was not found.'); if (item.folder || !item.file) throw new HttpError(400, 'Choose a file, not a folder.');
  if (item.size > 25 * 1024 * 1024) throw new HttpError(413, 'That file is over 25 MB. Upload a smaller copy.');
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await gfetch(`https://graph.microsoft.com/v1.0/drives/${d}/items/${encodeURIComponent(itemId)}/content`, { headers: { authorization: 'Bearer ' + (await token()) }, redirect: 'follow' });
    if (r.status === 401 && attempt === 0) { tok = { value: null, exp: 0 }; continue; }
    if (!r.ok) throw new HttpError(502, `SharePoint would not hand over that file (${r.status}).`);
    return { name: item.name, bytes: Buffer.from(await r.arrayBuffer()) };
  }
}
// A large file (a plan set) straight to disk, without holding it in memory. Returns its name and size.
export async function downloadToFile(itemId, destPath, maxBytes = 700 * 1024 * 1024) {
  const d = await driveId(); const item = await graph('GET', `/drives/${d}/items/${encodeURIComponent(itemId)}?$select=id,name,size,file,folder`);
  if (!item) throw new HttpError(404, 'That SharePoint file was not found.'); if (item.folder || !item.file) throw new HttpError(400, 'Choose a file, not a folder.');
  if (item.size > maxBytes) throw new HttpError(413, `${item.name} is too large to read from SharePoint (${Math.round(item.size / 1048576)} MB).`);
  const fsm = await import('node:fs'), { pipeline } = await import('node:stream/promises'), { Readable } = await import('node:stream');
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await gfetch(`https://graph.microsoft.com/v1.0/drives/${d}/items/${encodeURIComponent(itemId)}/content`, { headers: { authorization: 'Bearer ' + (await token()) }, redirect: 'follow' });
    if (r.status === 401 && attempt === 0) { tok = { value: null, exp: 0 }; continue; }
    if (!r.ok) throw new HttpError(502, `SharePoint would not hand over that file (${r.status}).`);
    if (r.body && typeof r.body.getReader === 'function') await pipeline(Readable.fromWeb(r.body), fsm.createWriteStream(destPath, { mode: 0o600 }));
    else await fsm.promises.writeFile(destPath, Buffer.from(await r.arrayBuffer()), { mode: 0o600 });
    return { name: item.name, size: item.size };
  }
}
export async function status() {
  const s = settings(); if (!configured()) return { configured: false, connected: false, needs: ['MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET', 'MS_SITE_URL'].filter((k) => !process.env[k]) };
  try { resetCache(); const d = await driveId(); const root = await graph('GET', `/drives/${d}/root?$select=webUrl,name`); return { configured: true, connected: true, siteUrl: s.siteUrl, library: s.library, root: s.root.join('/'), webUrl: root?.webUrl ?? null }; }
  catch (e) { return { configured: true, connected: false, siteUrl: s.siteUrl, library: s.library, error: e instanceof HttpError ? e.message : 'Could not reach SharePoint.' }; }
}
