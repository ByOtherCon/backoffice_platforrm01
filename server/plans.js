// The plan PDFs a lead already has, wherever they are: uploaded to the app, inside an uploaded zip, or sitting in the lead's SharePoint
// plans folder (01. DL). They are found once, sent to the AI service once (each file is remembered by its fingerprint), and used by the
// estimating conversation. Nothing here changes or deletes a plan file.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import os from 'node:os';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { q } from './db.js';
import { HttpError } from './http.js';
import { UPLOAD_DIR } from './documents.js';
import * as SP from './sharepoint.js';
import * as folders from './folders.js';
import { isBidSet } from './folders.js';
import { uploadAiFile } from './ai.js';
import { PDFDocument, PDFName, PDFDict, PDFArray } from 'pdf-lib';
import { sheetCode, codeFromText } from './sheetRender.js';

// What to do about a PDF the AI service could not read: a very large plan set has to be split; anything else re-saved.
export const BIG_PDF = 30 * 1024 * 1024;
export const fixFor = (name, size) => (Number(size) > BIG_PDF ? `the AI service could not read it in one piece (${Math.round(Number(size) / 1048576)} MB). Split it into smaller PDFs, for example the architectural sheets and the MEP sheets separately or about 50 sheets each, and upload those.` : 'the AI service could not read this PDF. Open it, save it again as a PDF (Print to PDF), and upload the new copy.');
const MAX_PDF = 480 * 1024 * 1024;
// A plan set the AI service cannot take in one piece is sent as parts: a PDF over 30 MB or over 100 pages is cut into parts of up to 40
// pages, and a part still over 30 MB is cut again (down to single pages). The AI reads up to 600 pages in one conversation turn.
export let roomToSplit = (size) => { const c = typeof process.constrainedMemory === 'function' ? Number(process.constrainedMemory()) : 0, limit = c > 0 && c < os.totalmem() ? c : os.totalmem(); return process.memoryUsage().rss + size * 3.2 < limit * 0.85; };
export const setRoomToSplit = (f) => { roomToSplit = f; };   // tests
// ---------------------------------------------------------------- which sheet each page is
// From the set's bookmarks when it has them (Bluebeam and Revit sets usually do), otherwise from the text on the page: the sheet number
// printed largest on it, which is the one in the title block (a "SEE A-5.01" note is smaller). null when a page says nothing readable
// (a scanned sheet, or CAD text drawn as lines).
export { sheetCode };   // the rule for reading a sheet number is in sheetRender.js, used there too (sheet zoom)
export const discipline = (code) => (code ? code.match(/^[A-Z]+/)[0].replace(/^(AD|ID)$/, 'A').replace(/^SD$/, 'S').replace(/^(CS|T)$/, 'G').replace(/^(D|I|LS)$/, 'A') : null);
const isME = (code) => ['M', 'E', 'P', 'PL'].includes(discipline(code));   // the sheets the rules below may take out: what such a page says is read
// What a page whose sheet number says M, E, P or PL has written on it, for the mechanical and electrical rule and the Plumbing rule below: { text (everything, with
// its bookmarks), title (its bookmarks and the lettering larger than the notes: drawing titles, room names, the title block; on a page
// with little text, or where no lettering stands out, everything) }, in capitals. null
// when the number is not to be trusted or the page cannot be judged, and the page is then sent:
//   - the number was read off the page, and the page carries lettering at least as large that looks like a sheet number the rule does
//     not know (AE-101, MP-101, A-1001): that is the sheet's own number, and what was read is a tag or a detail bubble;
//   - the page has a bookmark that looks like such a number;
//   - the page holds more text than is read here.
const TOKEN = /^[A-Z]{1,4}[-. ]?\d{1,4}(?:[.-]\d{1,3}){0,2}[A-Z]?$/i, knownCode = (t) => { const c = sheetCode(t); return !!c && c.length >= t.replace(/\s/g, '').length - 1; };
function meText(items, code, fromText, bookmarks) {
  // the height of the letters, also for lettering turned on the sheet
  const its = (items || []).map((it) => ({ t: String(it.str || '').trim(), h: (it.transform ? Math.hypot(it.transform[2] || 0, it.transform[3] || 0) : 0) || Math.abs(it.height || 0) })).filter((x) => x.t);
  const bookmark = (bookmarks || []).join(' ');
  if (fromText) {
    if ((bookmarks || []).some((b) => { const first = String(b).trim().split(/\s+/)[0] || ''; return TOKEN.test(first) && !knownCode(first) && !/^(page|pg|sheet|sht)\d+$/i.test(first); })) return null;
    const hc = Math.max(0, ...its.filter((x) => x.t.length <= 12 && sheetCode(x.t) === code).map((x) => x.h));
    if (its.some((x) => x.h >= hc && x.t.length <= 14 && TOKEN.test(x.t) && !knownCode(x.t))) return null;
  }
  const text = its.map((x) => x.t).join(' '); if (text.length > 400000) return null;
  // the notes are the small lettering (the lower quarter of the heights); a title is one lettering size up or more (1/8 inch over 3/32)
  const hs = its.map((x) => x.h).sort((a, b) => a - b), small = hs[hs.length >> 2] || 0, up = (x) => `${bookmark} ${x}`.replace(/\s+/g, ' ').toUpperCase();
  const big = its.filter((x) => x.h >= small * 1.2 && !(x.t.length <= 12 && sheetCode(x.t)));
  return { text: up(text), title: up(its.length < 40 || !big.length ? text : big.map((x) => x.t).join(' ')) };
}
// texts (optional array): filled with meText for each page whose sheet number says M, E, P or PL.
export async function sheetMap(filePath, texts = null) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await fs.promises.readFile(filePath)), isEvalSupported: false, disableFontFace: true, verbosity: 0 }).promise;
  try {
    const out = new Array(doc.numPages).fill(null), titles = {};   // titles: every bookmark that points at the page (a discipline heading and the sheet's own)
    try { const walk = async (items) => { for (const it of items || []) { let dest = it.dest; if (typeof dest === 'string') dest = await doc.getDestination(dest);
        if (Array.isArray(dest) && dest[0]) { const i = await doc.getPageIndex(dest[0]).catch(() => -1), code = sheetCode(it.title); if (i >= 0) (titles[i] ||= []).push(String(it.title || '')); if (i >= 0 && code && !out[i]) out[i] = code; } await walk(it.items); } };
      await walk(await doc.getOutline()); } catch { /* no usable bookmarks */ }
    for (let i = 0; i < out.length; i++) if (!out[i] || (texts && isME(out[i]))) {
      const page = await doc.getPage(i + 1), tc = await page.getTextContent(), fromText = !out[i];
      if (fromText) out[i] = codeFromText(tc.items);
      if (texts && isME(out[i])) texts[i] = meText(tc.items, out[i], fromText, titles[i]);
      page.cleanup();
    }
    return out;
  } finally { await doc.destroy(); }
}
// The owner's rule for a set that has to be split: keep page 1 through the last architectural or structural sheet; what follows (MEP,
// fire protection, specs) is not needed for byOther's estimate and is not sent. Returns the last page index to keep, or null when the
// sheets could not be told apart (then everything is sent).
export function keepThrough(codes) { let last = -1; codes.forEach((c, i) => { if (['A', 'S'].includes(discipline(c))) last = i; }); return last >= 0 ? last : null; }
// The owner's rule for Plumbing in a set that has to be split: when Plumbing is one of the trades on the lead (Trades To Estimate, or a
// priced trade of the proposal), the Plumbing sheets after the last sheet kept (sheet numbers P-... or PL-...) are sent too, as files of their
// own; otherwise they are left out with the rest. Returns those pages as runs of pages next to each other: [[first, last], ...] (0-based),
// none longer than a part.
export function plumbingRuns(codes, upTo) {
  const runs = []; (codes || []).forEach((c, i) => { if (i <= upTo || !['P', 'PL'].includes(discipline(c))) return; const r = runs.at(-1); if (r && i === r[1] + 1 && r[1] - r[0] + 1 < PART_PAGES) r[1] = i; else runs.push([i, i]); });
  return runs;
}
export const isPlumbing = (tradeName) => /plumb/i.test(String(tradeName || ''));
// The owner's rule for a set that is not split: the mechanical (M) and electrical (E) sheets are not sent. byOther does not price those
// trades, and they are a large share of the pages the AI would otherwise read and be charged for in every answer. Returns the page
// indexes to leave out. A sheet number alone is not enough (E-1 can be exterior elevations or an existing plan, M-1 millwork, and a tag
// "E1" on a drawing can be read for a sheet number), so a page is left out only when all of this holds:
//   - its own sheet number says M or E (M-101, E-2.1; two-letter sets such as MP-, MEP-, ED- are not read as M or E and stay);
//   - it comes after the last architectural or structural sheet of the file (where the engineers' sheets are bound);
//   - the page itself says it is a mechanical or an electrical sheet (ME_SAYS), and says nowhere, in the usual words, that it is
//     something byOther prices or needs (ME_KEEP: elevations, millwork, a demolition plan, plumbing, an existing-conditions plan, a
//     kitchen equipment plan), and no title on it has a word of that kind (KEEP_TITLE: demolition, removal, existing, elevation,
//     plumbing, millwork, equipment plan);
//   - most pages of the file have a sheet number that could be read (otherwise the few that were read are not trusted).
// When in doubt the page is sent: a page sent for nothing costs a little, a page missing costs an estimate.
// The AI is told which sheets were left out and can still zoom into one (planZoom.js).
const ME_SAYS = { M: /\b(MECHANICAL|HVAC|DUCTWORK|VENTILATION|AIR (HANDLING|DISTRIBUTION|CONDITIONING))\b/, E: /\b(ELECTRICAL|LIGHTING|POWER (PLAN|RISER)|PANEL ?BOARDS?|PANEL SCHEDULES?|ONE[- ]LINE|SINGLE[- ]LINE)\b/ };
const ME_KEEP = /\b((EXTERIOR|INTERIOR|BUILDING) ELEVATIONS?|MILLWORK|CASEWORK|EXISTING CONDITIONS|DEMOLITION (FLOOR |CEILING )?(PLANS?|NOTES)|PLUMBING (FLOOR )?(PLANS?|RISERS?|FIXTURES?|SCHEDULES?|DETAILS|NOTES)|SANITARY|DOMESTIC WATER|(FOOD ?SERVICE|KITCHEN) EQUIPMENT (FLOOR )?(PLANS?|LAYOUTS?))\b/;
const KEEP_TITLE = /\b(DEMO(LITION)?|REMOVALS?|EXISTING|ELEVATIONS?|PLUMBING|MILLWORK|CASEWORK|SANITARY|WASTE|DOMESTIC|EQUIPMENT (FLOOR )?(PLANS?|LAYOUTS?))\b/;
// texts[i]: what page i says, { text, title } (sheetMap) or one string for both.
function ruleSheets(codes, texts, SAYS, KEEP, TITLE, inTitle = false) {   // inTitle: the page's title lettering must say it, not a note somewhere on the page
  const sure = (x, t) => { const text = typeof t === 'string' ? t : t?.text || '', title = typeof t === 'string' ? t : t?.title || ''; return SAYS[x].test(inTitle ? title : text) && !KEEP.test(text) && !TITLE.test(title); };
  const disc = (codes || []).map(discipline), read = disc.filter(Boolean).length;
  if (!disc.length || read * 10 < disc.length * 6) return [];
  let lastCore = -1; disc.forEach((x, i) => { if (x === 'A' || x === 'S') lastCore = i; });
  return disc.map((x, i) => i).filter((i) => Object.hasOwn(SAYS, disc[i] ?? '') && i > lastCore && sure(disc[i], texts[i]));
}
export const meSheets = (codes, texts = []) => ruleSheets(codes, texts, ME_SAYS, ME_KEEP, KEEP_TITLE);
// The owner's rule for Plumbing in a set that is not split: the Plumbing sheets (sheet numbers P-... or PL-...) are read by the AI only
// while Plumbing is one of the trades on the lead, so that it does not read, and the company does not pay for, sheets of a trade that is
// not being priced. They are taken out of the file the same careful way as the mechanical and electrical sheets (own sheet number,
// after the last architectural or structural sheet, the page's own title says plumbing (a note about plumbing on a partition or
// paving sheet numbered P does not count), and nothing on it says demolition, existing conditions, elevations, millwork or a kitchen
// equipment plan; in doubt the page stays), and kept as a file of their own, which is
// attached only while Plumbing is one of the lead's trades (preparePlans). Returns the page indexes.
const PL_WORDS = /\b(PLUMBING|SANITARY (PIPING|RISERS?|PLANS?|WASTE|SEWER|DRAIN(AGE)?)|DOMESTIC (WATER|COLD|HOT)|WASTE (AND|&) VENT|STORM (DRAIN(AGE)?|WATER|PIPING)|GAS PIPING)\b/, PL_SAYS = { P: PL_WORDS, PL: PL_WORDS };
const PL_KEEP = /\b((EXTERIOR|INTERIOR|BUILDING) ELEVATIONS?|MILLWORK|CASEWORK|EXISTING CONDITIONS|DEMOLITION (FLOOR |CEILING )?(PLANS?|NOTES)|(FOOD ?SERVICE|KITCHEN) EQUIPMENT (FLOOR )?(PLANS?|LAYOUTS?))\b/;
const PL_KEEP_TITLE = /\b(DEMO(LITION)?|REMOVALS?|EXISTING|ELEVATIONS?|MILLWORK|CASEWORK|EQUIPMENT (FLOOR )?(PLANS?|LAYOUTS?)|PARTITIONS?|WALL TYPES?|FINISH(ES)?|PAVING|PAVEMENT|GRADING|SITE PLAN|PHOTOMETRICS?)\b/;
export const plSheets = (codes, texts = []) => ruleSheets(codes, texts, PL_SAYS, PL_KEEP, PL_KEEP_TITLE, true);
// Layers switched off in the file (a CAD or Bluebeam export with a hidden alternate or demolition layer) come back on when pages are
// copied into a new PDF, so such a file is not rebuilt. The same for layers shown or hidden by a rule in the file (/AS).
function hiddenLayers(src) {
  try { const d = src.catalog.lookupMaybe(PDFName.of('OCProperties'), PDFDict)?.lookupMaybe(PDFName.of('D'), PDFDict); if (!d) return false;
    return (d.lookupMaybe(PDFName.of('OFF'), PDFArray)?.size() ?? 0) > 0 || (d.lookupMaybe(PDFName.of('AS'), PDFArray)?.size() ?? 0) > 0 || d.lookupMaybe(PDFName.of('BaseState'), PDFName) === PDFName.of('OFF'); } catch { return true; }
}
const namesOf = (codes, max = 30) => { const a = codes.slice(0, max), more = codes.length - a.length; return (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + (more ? ', ' : ' and ') + a.at(-1)) + (more ? ` and ${more} more` : ''); };
export const SPLIT_PAGES = 100, PART_PAGES = 40, MAX_TURN_PAGES = 580;          // the AI service takes files up to 500 MB
const isPdfName = (n) => /\.pdf$/i.test(n) && !/(^|\/)(__MACOSX\/|\._)/.test(n) && !path.basename(n).startsWith('.');
const tmpDir = async () => { const d = path.join(UPLOAD_DIR, '.plans-tmp'); await fs.promises.mkdir(d, { recursive: true }); return d; };
export const tmpFile = async (ext) => path.join(await tmpDir(), crypto.randomBytes(10).toString('hex') + ext);
const rm = (p) => fs.promises.rm(p, { force: true }).catch(() => {});
export async function sha256File(p) { const h = crypto.createHash('sha256'); await pipeline(fs.createReadStream(p), h); return h.digest('hex'); }
async function startsWithPdf(p) { const fd = await fs.promises.open(p, 'r'); try { const b = Buffer.alloc(5); await fd.read(b, 0, 5, 0); return b.toString() === '%PDF-'; } finally { await fd.close(); } }

// ---------------------------------------------------------------- reading a zip from disk without loading it into memory
// Returns the PDF entries of a zip: [{ name, size, method, compSize, offset }]. Handles the large-file (zip64) form.
export const zipPdfEntries = (zipPath) => zipEntries(zipPath, isPdfName);
// The entries of a zip whose name passes `want`.
export async function zipEntries(zipPath, want) {
  const fd = await fs.promises.open(zipPath, 'r');
  try {
    const { size } = await fd.stat(), tailLen = Math.min(size, 66000), tail = Buffer.alloc(tailLen); await fd.read(tail, 0, tailLen, size - tailLen);
    let e = -1; for (let i = tailLen - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new HttpError(400, 'That zip file could not be opened.');
    let count = tail.readUInt16LE(e + 10), cdSize = tail.readUInt32LE(e + 12), cdOff = tail.readUInt32LE(e + 16);
    if (count === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) {   // zip64: the real numbers are in a second record
      const loc = e - 20; if (loc < 0 || tail.readUInt32LE(loc) !== 0x07064b50) throw new HttpError(400, 'That zip file could not be opened.');
      const recOff = Number(tail.readBigUInt64LE(loc + 8)), rec = Buffer.alloc(56); await fd.read(rec, 0, 56, recOff);
      if (rec.readUInt32LE(0) !== 0x06064b50) throw new HttpError(400, 'That zip file could not be opened.');
      count = Number(rec.readBigUInt64LE(32)); cdSize = Number(rec.readBigUInt64LE(40)); cdOff = Number(rec.readBigUInt64LE(48));
    }
    if (cdSize > 64 * 1024 * 1024) throw new HttpError(400, 'That zip file has too many files in it.');
    const cd = Buffer.alloc(cdSize); await fd.read(cd, 0, cdSize, cdOff); const out = [];
    for (let p = 0, n = 0; n < count && p + 46 <= cd.length; n++) {
      if (cd.readUInt32LE(p) !== 0x02014b50) break;
      const method = cd.readUInt16LE(p + 10), nameLen = cd.readUInt16LE(p + 28), extraLen = cd.readUInt16LE(p + 30), commentLen = cd.readUInt16LE(p + 32);
      let compSize = cd.readUInt32LE(p + 20), usize = cd.readUInt32LE(p + 24), offset = cd.readUInt32LE(p + 42);
      const name = cd.subarray(p + 46, p + 46 + nameLen).toString('utf8');
      for (let x = p + 46 + nameLen, end = x + extraLen; x + 4 <= end;) {   // zip64 sizes live in an extra field, in this order
        const id = cd.readUInt16LE(x), len = cd.readUInt16LE(x + 2); let y = x + 4;
        if (id === 1) { if (usize === 0xffffffff) { usize = Number(cd.readBigUInt64LE(y)); y += 8; } if (compSize === 0xffffffff) { compSize = Number(cd.readBigUInt64LE(y)); y += 8; } if (offset === 0xffffffff) offset = Number(cd.readBigUInt64LE(y)); }
        x += 4 + len;
      }
      if (!name.endsWith('/') && want(name) && (method === 0 || method === 8)) out.push({ name, size: usize, method, compSize, offset });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  } finally { await fd.close(); }
}
// Writes one entry of a zip to `dest`.
export async function zipExtract(zipPath, entry, dest) {
  const fd = await fs.promises.open(zipPath, 'r');
  try {
    const lh = Buffer.alloc(30); await fd.read(lh, 0, 30, entry.offset); if (lh.readUInt32LE(0) !== 0x04034b50) throw new HttpError(400, 'That zip file could not be read.');
    const start = entry.offset + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
    const src = fs.createReadStream(zipPath, { start, end: start + entry.compSize - 1 });
    if (entry.compSize === 0) { await fs.promises.writeFile(dest, Buffer.alloc(0)); return; }
    // counted as it is unpacked: the size written in the zip can be wrong, and a file made to unpack without end would fill the disk
    let n = 0; const count = new Transform({ transform(c, _e, cb) { n += c.length; cb(n > MAX_PDF ? new HttpError(400, `${path.basename(entry.name)} in the zip is too large for the AI to read.`) : null, c); } });
    try { if (entry.method === 8) await pipeline(src, zlib.createInflateRaw(), count, fs.createWriteStream(dest, { mode: 0o600 })); else await pipeline(src, count, fs.createWriteStream(dest, { mode: 0o600 })); }
    catch (e) { await fs.promises.rm(dest, { force: true }); throw e; }
  } finally { await fd.close(); }
}

// ---------------------------------------------------------------- what plans a lead has
// Only plan files with BID SET in their name are the plans (the rule is in folders.js, used there too): the job folder's 01. DL also
// holds downloads, older sets and copies, and the AI reads only the set the price is for.
export { isBidSet };
export const NOT_BID_SET = 'Only plans with BID SET in the file name are used. Rename the file (for example "Plans BID SET.pdf") and upload it again.';
// The name without the marks of a copy ("Plans (2).pdf", "Plans 1.pdf", "Plans - Copy.pdf", "Plans (3) (2).pdf" are all "plans.pdf").
const copyBase = (name) => { let n = String(name).toLowerCase(), prev; do { prev = n; n = n.replace(/(?:\s*\(\d+\)|\s+\d{1,2}|\s*-\s*copy(?:\s*\(\d+\))?)(\.[a-z0-9]+)$/, '$1'); } while (n !== prev); return n; };
// Two plan files are the same file when SharePoint gives both the same content fingerprint, whatever their names (a download saved
// again under another name). When a fingerprint is not known: the same size (both known) and the same name apart from the marks of
// a copy. "Addendum 1 BID SET.pdf" and "Addendum 2 BID SET.pdf" are never the same by name.
const sameFile = (a, b) => { if (a.hash && b.hash) return a.hash === b.hash;
  const sa = Number(a.size) || 0, sb = Number(b.size) || 0; return sa > 0 && sa === sb && copyBase(a.name) === copyBase(b.name); };
// The plans files on the lead, without opening them: { plans: [{ key, name, size, where, zip }], skipped: [{ name, where }] }. `key` is
// stable for the same file. skipped: plan files left out because BID SET is not in their name (to say so on the screen); where is
// 'SharePoint' (rename it in 01. DL), 'app' (kept only in the app: upload it again with BID SET in the name) or 'missing'.
export async function planFiles(opportunityId) {
  const [o] = await q('SELECT id, sp_item_id FROM opportunities WHERE id=$1', [opportunityId]); if (!o) throw new HttpError(404, 'Opportunity not found.');
  const rows = await q(`SELECT id, name, size, storage_key, sp_url, sp_item_id, created_at, COALESCE((meta->>'revision')::boolean, false) AS revision FROM opportunity_files WHERE opportunity_id=$1 AND kind='Plans' AND sp_removed_at IS NULL ORDER BY created_at`, [opportunityId]);
  const out = [], skipped = [], usedIds = new Set();
  let spFiles = null; const sp = async () => { if (spFiles) return spFiles; spFiles = [];
    if (folders.enabled() && o.sp_item_id) { try { const dl = (await SP.listFolder(o.sp_item_id)).find((k) => k.folder && k.name === '01. DL'); if (dl) spFiles = await SP.findFiles(dl.id, (n) => /\.(pdf|zip)$/i.test(n), 3); } catch { spFiles = []; } }
    return spFiles; };
  const dup = (f) => out.some((x) => !x.missing && sameFile(x, f));   // a file recorded on the lead but not found never hides one that is there
  const skip = (name, where) => { if (!skipped.some((x) => x.name.toLowerCase() === String(name).toLowerCase())) skipped.push({ name, where }); };
  for (const r of rows) {
    const zip = /\.zip$/i.test(r.name); if (!zip && !/\.pdf$/i.test(r.name)) continue;
    const mark = { revision: !!r.revision, at: r.created_at };   // a revised set the estimator added to compare against the earlier plans
    if (r.storage_key) { const f = { key: 'file:' + r.id, name: r.name, size: Number(r.size) || 0, where: 'app', zip, local: path.join(UPLOAD_DIR, path.basename(r.storage_key)), ...mark };
      if (r.sp_item_id) usedIds.add(r.sp_item_id);   // its own copy in 01. DL is this file, not one dropped in by hand
      if (!isBidSet(r.name)) skip(r.name, 'app'); else if (!dup(f)) out.push(f); continue; }
    const all = await sp(), hit = all.find((f) => r.sp_item_id && f.id === r.sp_item_id) || all.find((f) => f.name.toLowerCase() === r.name.toLowerCase());
    if (hit) usedIds.add(hit.id);
    // the name it has in SharePoint now: renamed there by hand to add BID SET, it counts
    const name = hit?.name || r.name, f = hit ? { key: 'sp:' + hit.id, name, size: Number(r.size) || Number(hit.size) || 0, hash: hit.hash || null, where: 'SharePoint', zip, spId: hit.id, ...mark } : { key: 'file:' + r.id, name, size: Number(r.size) || 0, where: 'SharePoint', zip, missing: true, ...mark };
    if (!isBidSet(name)) skip(name, hit ? 'SharePoint' : 'missing'); else if (!dup(f)) out.push(f);
  }
  // plans dropped straight into the SharePoint folder (never uploaded through the app); a copy of one already listed is listed once
  for (const f of await sp()) {
    if (usedIds.has(f.id)) continue; usedIds.add(f.id);
    const x = { key: 'sp:' + f.id, name: f.name, size: Number(f.size) || 0, hash: f.hash || null, where: 'SharePoint', zip: /\.zip$/i.test(f.name), spId: f.id };
    if (!isBidSet(f.name)) skip(f.name, 'SharePoint'); else if (!dup(x)) out.push(x);
  }
  return { plans: out, skipped };
}
export async function planSources(opportunityId) { return (await planFiles(opportunityId)).plans; }

// Makes sure every plan PDF of the lead is at the AI service, and returns them: { docs: [{ sha256, name, size, fileId, src }], problems: [text] }.
// src is the key of the plan file (planFiles) a document came from: sheet zoom opens that file again.
// A document from inside a zip also carries entry, its path in the zip. A document that is not the whole file (sheets left out, or a
// part of a large set) carries map (the page of the file each of its pages is), total (the pages of the file), srcSha (the fingerprint
// of the file) and out (the mechanical and electrical sheets left out: [{ page, sheet }]).
// ghosts: plan files of which nothing was sent (every page a mechanical or electrical sheet, or apart from those sheets the same as
// another file): not attached, but sheet zoom can open their left-out sheets.
// held: Map of the fingerprints of the documents the conversation already has, each with the name it was given under. A conversation that was given a file whole (before the
// mechanical and electrical rule) keeps that file whole, so it is not attached a second time in another form and its page numbers stay true.
// A part of a large set that holds its Plumbing sheets carries pl; the other parts of a set that was looked at for them carry plSeen.
// Those parts are returned only while Plumbing is one of the lead's trades (or the conversation already has them).
// A file already sent (same fingerprint) is not sent again. `onStep` is told what is happening, for the screen.
export async function preparePlans(opportunityId, onStep = () => {}, held = null) {
  const sources = await planSources(opportunityId), docs = [], ghosts = [], problems = [], notes = []; let have = new Map();
  const wantPlumb = (await q(`SELECT t.name FROM trades t WHERE t.id IN (SELECT trade_id FROM opportunity_considered_trades WHERE opportunity_id=$1 UNION SELECT trade_id FROM opportunity_trades WHERE opportunity_id=$1)`, [opportunityId])).some((t) => isPlumbing(t.name));
  const known = new Map((await q('SELECT source_key, docs FROM plan_sources WHERE opportunity_id=$1', [opportunityId])).map((r) => [r.source_key, r.docs]));
  // a large set worked out before parts existed is worked out again (once), so it is sent as parts
  const stale = (list) => list.some((d) => (!d.ghost && !d.part && !d.pages && Number(d.size) > BIG_PDF) || (d.part && !d.rule));   // parts made before the keep-through-structural rule are made again
  // A file that was sent whole before the mechanical and electrical rule looked at it (or when the server had no room to rebuild it) is
  // looked at once more. If that cannot be done now, what is known is used.
  // Only a plain PDF: a zip is worked out as a whole, and its large sets would be cut into new parts and attached a second time.
  // The same for a file read before the Plumbing rule (no plr mark): sent whole, or without its mechanical and electrical sheets only.
  const again = (list, s) => !s.zip && list.length === 1 && list.some((d) => { const size = Number(d.srcSize ?? d.size), n = d.total ?? d.pages;
    return !d.ghost && !d.part && (d.srcSha ? !d.plr : !d.me || !d.plr) && (n == null || n <= SPLIT_PAGES) && size <= BIG_PDF && roomToSplit(size); });
  // Adds the documents of one plan file; false (and nothing added) when one of them is no longer at the AI service.
  const add = async (list, s) => { if (stale(list)) return false;
    const D = [], G = [], N = [], P = [], h = new Map(have), mark = { revision: !!s?.revision, at: s?.at ?? null, src: s?.key ?? null };
    for (let d of list) {
      if (d.pl && !wantPlumb && !held?.has(d.sha256)) continue;   // Plumbing sheets: only while Plumbing is one of the lead's trades
      // The conversation has this file whole, or in its form from before the Plumbing rule (was: without the mechanical and electrical
      // sheets only): its Plumbing sheets are in that, and it keeps that form. Not when the AI service could not read that file.
      const kept = async (sha) => (sha && held?.has(sha) ? (await q('SELECT file_id, size, unreadable FROM ai_files WHERE sha256=$1', [sha]))[0] ?? {} : null), usable = (w) => !!w && !w.unreadable;
      if (d.pl && !d.part && !held?.has(d.sha256) && (usable(await kept(d.srcSha)) || usable(await kept(d.was)))) continue;
      if (d.was && !d.pl && !d.part && !d.ghost && !held?.has(d.sha256) && !held?.has(d.srcSha)) { const w = await kept(d.was);
        if (w?.file_id && !w.unreadable) { const out = (d.out || []).filter((o) => !o.pl), gone = new Set(out.map((o) => o.page));
          d = { sha256: d.was, name: d.name, size: Number(w.size) || d.size, pages: d.total - out.length, map: Array.from({ length: d.total }, (_, i) => i + 1).filter((p) => !gone.has(p)), total: d.total, srcSha: d.srcSha, srcSize: d.srcSize, out, plr: 1, ...(d.entry ? { entry: d.entry } : {}) }; } }
      // a Plumbing file whose pages are already there in another document of the same file (the same file twice among the plans, one of them read before the Plumbing rule)
      if (d.pl && !d.part && !held?.has(d.sha256)) { const w = h.get('w:' + d.srcSha); if (w && (!Array.isArray(w.map) || (d.map || []).some((p) => w.map.includes(p)))) continue; }
      // the conversation has this file whole (and was not given its smaller form: the same bytes under another name are another file's): it stays whole there
      if (d.srcSha && !d.part && held?.has(d.srcSha) && !(d.sha256 && held.get(d.sha256) === d.name)) {
        const [w] = await q('SELECT file_id, unreadable FROM ai_files WHERE sha256=$1', [d.srcSha]);
        if (w && !w.unreadable) d = { sha256: d.srcSha, name: d.name, size: d.srcSize ?? d.size, pages: d.total, ...(d.entry ? { entry: d.entry } : {}) };
      }
      if (d.ghost) { if (h.has('g:' + d.srcSha) || h.has('w:' + d.srcSha)) continue; h.set('g:' + d.srcSha, d); if (d.note) N.push(d.note); G.push({ ...d, ...mark }); continue; }
      if (!d.part && !d.pl && h.has('w:' + (d.srcSha ?? d.sha256))) continue;   // this file is already there (the same file twice among the plans, whole or in its smaller form)
      const twin = h.get(d.sha256);
      if (twin) {   // the same bytes are already there: the same file twice, or two files that differ only in the sheets left out
        if (d.part || d.pl || !d.srcSha || d.srcSha === twin.srcSha || h.has('g:' + d.srcSha)) continue;
        const o = d.out || [], hasMe = o.some((x) => !x.pl), hasPl = o.some((x) => x.pl), what = hasMe && hasPl ? 'mechanical, electrical and Plumbing sheets' : hasPl ? 'Plumbing sheets' : null;
        const note = `${d.name}: apart from its ${what ?? 'mechanical and electrical sheets'} (${namesOf(o.map((x) => x.sheet))}) it is the same as ${twin.name}, so it was not sent a second time. To look at one of ${what ? 'those sheets' : 'its mechanical or electrical sheets'}, use zoom_sheet: give this file, page 1 and the sheet number.`;
        h.set('g:' + d.srcSha, d); N.push(note); G.push({ ...d, ghost: true, same: twin.name, pages: 0, map: [], note, ...(what ? { what } : {}), ...mark }); continue;
      }
      const [f] = await q('SELECT file_id, unreadable FROM ai_files WHERE sha256=$1', [d.sha256]); if (!f) return false;
      h.set(d.sha256, { srcSha: d.srcSha ?? d.sha256, name: d.name }); if (!d.pl || d.part) h.set('w:' + (d.srcSha ?? d.sha256), d);   // the Plumbing file of a set is not the set
      if (f.unreadable) { P.push(`${d.name} was left out: ${fixFor(d.name, d.size)}`); continue; }   // known bad: never sent again
      if (d.note) N.push(d.note); D.push({ ...d, fileId: f.file_id, ...mark });
    }
    have = h; docs.push(...D); ghosts.push(...G); notes.push(...N); problems.push(...P); return true; };
  const sendPdf = async (file, name, step = null) => {
    if (!(await startsWithPdf(file))) { problems.push(`${name} is not a readable PDF.`); return null; }
    const { size } = await fs.promises.stat(file); if (size > MAX_PDF) { problems.push(`${name} is too large for the AI to read (${Math.round(size / 1048576)} MB).`); return null; }
    const sha256 = await sha256File(file), [f] = await q('SELECT file_id FROM ai_files WHERE sha256=$1', [sha256]);
    if (!f) { onStep(step ?? `Sending ${name} to the AI…`); const fileId = await uploadAiFile(file, name); await q('INSERT INTO ai_files(sha256,file_id,name,size) VALUES ($1,$2,$3,$4) ON CONFLICT (sha256) DO UPDATE SET file_id=$2', [sha256, fileId, name.slice(0, 200), size]); }
    return { sha256, name: name.slice(0, 200), size };
  };
  // fixed: the same pages always make the same file, so a set worked out again is not sent (and attached) a second time
  const built = async (src, list, fixed) => { const doc = await PDFDocument.create(); for (const pg of await doc.copyPages(src, list)) doc.addPage(pg);
    if (fixed) { doc.setCreationDate(new Date(0)); doc.setModificationDate(new Date(0)); }
    return Buffer.from(await doc.save({ useObjectStreams: true })); };
  // The parts of a large set: part(from, to) sends pages from..to (0-based, inclusive) as "<name> (pages a-b of N).pdf", in halves
  // when it is still over 30 MB, and keeps what was sent in made.
  const partsOf = (src, name, pages, srcSha) => { const stem = name.replace(/\.pdf$/i, ''), made = [];
    const part = async (from, to, more = {}) => {
      const bytes = await built(src, Array.from({ length: to - from + 1 }, (_, i) => from + i));
      if (bytes.length > BIG_PDF && to > from) { const mid = from + Math.floor((to - from) / 2); await part(from, mid, more); await part(mid + 1, to, more); return; }
      const tmp = await tmpFile('.pdf'), label = `${stem} (pages ${from + 1}-${to + 1} of ${pages}).pdf`;
      try { await fs.promises.writeFile(tmp, bytes, { mode: 0o600 }); const d = await sendPdf(tmp, label); if (d) made.push({ ...d, pages: to - from + 1, part: true, rule: 1, total: pages, srcSha, ...more }); } finally { await rm(tmp); }
    };
    return { part, made }; };
  // The Plumbing sheets of a large set, after the last sheet kept: sent as parts of their own (pl), the first with what to tell the AI.
  const plumbingOf = async (mk, codes, upTo, name) => { const runs = plumbingRuns(codes, upTo); if (!runs.length) return [];
    onStep(`Adding the Plumbing sheets of ${name}…`);
    const from = mk.made.length; for (const [a, b] of runs) await mk.part(a, b, { pl: 1 });
    const got = mk.made.slice(from), sheets = runs.flatMap(([a, b]) => codes.slice(a, b + 1));
    if (got.length) got[0].note = `${name}: its Plumbing sheets (${namesOf(sheets)}) were sent as well, in ${got.length === 1 ? 'a file' : 'files'} of their own (${namesOf(got.map((d) => d.name))}), because Plumbing is one of the trades on this lead.`;
    return got; };
  // One plan PDF as the AI gets it. A set of ordinary size: without its mechanical and electrical sheets (meSheets), otherwise as it
  // is. A large set: in parts named "<name> (pages 1-40 of 120).pdf", through the last architectural or structural sheet.
  const sendPlan = async (file, name) => {
    if (!(await startsWithPdf(file))) { problems.push(`${name} is not a readable PDF.`); return []; }
    const { size } = await fs.promises.stat(file); let src = null, pages = null;
    // splitting holds the file in memory about three times over: on a server without that much room it is not tried (it would crash it)
    if (size > BIG_PDF && !roomToSplit(size)) { problems.push(`${name} (${Math.round(size / 1048576)} MB) is too large for this server to split for the AI. Split it into smaller PDFs, for example the architectural sheets and the MEP sheets separately or about 50 sheets each, and upload those.`); return []; }
    try { src = await PDFDocument.load(await fs.promises.readFile(file), { updateMetadata: false, throwOnInvalidObject: false }); pages = src.getPageCount(); }
    catch { src = null; pages = null; }   // a locked or unusual PDF is sent as it is; if the AI service cannot read it the estimator is told
    // me: 1 = the mechanical and electrical rule has looked at this file (and found nothing to leave out); plr: 1 = the Plumbing rule has too
    const whole = async (me) => { const d = await sendPdf(file, name); return d ? [{ ...d, pages, ...(me ? { me: 1, plr: 1 } : {}) }] : []; };
    if (!src) return whole(true);
    const large = size > BIG_PDF || pages > SPLIT_PAGES;
    if (!large && !roomToSplit(size)) return whole(false);   // no room now to take sheets out: sent as it is, and looked at again later
    onStep(large ? `${name} is large (${Math.round(size / 1048576)} MB, ${pages} pages): reading its sheet numbers…` : `Reading the sheet numbers of ${name}…`);
    const texts = []; let codes = null; try { codes = await sheetMap(file, large ? null : texts); if (codes.length !== pages) codes = null; } catch { codes = null; }
    const zoomHint = (which) => `look at it with zoom_sheet: give ${which}, page 1 and the sheet number`;
    if (!large) {
      const sure = codes && !hiddenLayers(src), me = sure ? meSheets(codes, texts) : [], pl = sure ? plSheets(codes, texts) : []; if (!me.length && !pl.length) return whole(true);
      const drop = new Set([...me, ...pl]), kept = codes.map((c, i) => i).filter((i) => !drop.has(i)), listOf = (list, more) => list.map((i) => ({ page: i + 1, sheet: codes[i], ...more }));
      // out: the sheets not in the file the AI gets, for sheet zoom (pl: a Plumbing sheet, which is in the Plumbing file when that is attached)
      const meOut = listOf(me), out = [...meOut, ...listOf(pl, { pl: 1 })].sort((a, b) => a.page - b.page), meNames = namesOf(meOut.map((o) => o.sheet)), plNames = namesOf(pl.map((i) => codes[i]));
      const extra = { total: pages, srcSha: await sha256File(file), srcSize: size, plr: 1 }, made = [], plName = `${name.replace(/\.pdf$/i, '').slice(0, 170)} (Plumbing sheets).pdf`;
      const PL_CUE = 'fixtures or piping to take out, a slab to saw-cut or trench for piping under it';
      const what = me.length && pl.length ? 'mechanical, electrical and Plumbing sheets' : pl.length ? 'Plumbing sheets' : 'mechanical and electrical sheets';
      const meSaid = me.length ? `the mechanical and electrical sheets were left out (${meNames}; ${me.length} of ${pages} pages), as byOther's rule says. If the estimate needs one of them (ductwork to take out, a slab to cut for a trench or a floor box), ${zoomHint('this file')}.` : null;
      const plSaid = pl.length ? `${me.length ? 'Its' : 'its'} Plumbing sheets (${plNames}; ${pl.length} of ${pages} pages) are kept in a file of their own, which is attached only while Plumbing is one of the trades on this lead, as byOther's rule says. If the estimate needs one of them while it is not (${PL_CUE}), ${zoomHint('this file')}.` : null;
      // nothing left to send: the file is kept as a name only, so a sheet of it can still be zoomed
      if (!kept.length) made.push({ ghost: true, name: name.slice(0, 200), size, pages: 0, map: [], ...extra, out, ...(pl.length ? { what } : {}),
        note: pl.length ? `${name}: all ${pages} of its pages are ${what} (${namesOf(out.map((o) => o.sheet))}), so the file itself was not sent, as byOther's rule says. Its Plumbing sheets${me.length ? ` (${plNames})` : ''} are attached, in a file of their own, only while Plumbing is one of the trades on this lead. If the estimate needs a sheet that is not attached (${me.length ? 'ductwork, ' : ''}${PL_CUE}), ${zoomHint('this file')}.`
          : `${name}: all ${pages} of its pages are mechanical and electrical sheets (${meNames}), so the file was not sent, as byOther's rule says. If the estimate needs one of them, ${zoomHint('this file')}.` });
      else {
        onStep(`Taking the ${what} out of ${name}…`);
        const tmp = await tmpFile('.pdf');
        // was: the file as it was sent before the Plumbing rule (without its mechanical and electrical sheets only), for a conversation that has that form
        if (me.length && pl.length) { const skip = new Set(me); extra.was = crypto.createHash('sha256').update(await built(src, codes.map((c, i) => i).filter((i) => !skip.has(i)), true)).digest('hex'); }
        try { await fs.promises.writeFile(tmp, await built(src, kept, true), { mode: 0o600 }); const d = await sendPdf(tmp, name); if (!d) return [];
          made.push({ ...d, pages: kept.length, map: kept.map((i) => i + 1), ...extra, out, note: `${name}: ${[meSaid, plSaid].filter(Boolean).join(' ')}` }); }
        finally { await rm(tmp); }
      }
      // The Plumbing sheets, as a file of their own (pl). It is made whether or not Plumbing is one of the lead's trades now, so the plan
      // file is worked out once: selecting Plumbing later only attaches what is already known.
      if (pl.length) { const tmp = await tmpFile('.pdf');
        try { await fs.promises.writeFile(tmp, await built(src, pl, true), { mode: 0o600 }); const d = await sendPdf(tmp, plName, wantPlumb ? null : `Keeping the Plumbing sheets of ${name} in a file of their own…`);
          if (d) made.push({ ...d, pages: pl.length, map: pl.map((i) => i + 1), ...extra, pl: 1, ...(meOut.length ? { out: meOut } : {}), note: `${name}: its Plumbing sheets (${plNames}) are attached in a file of their own (${plName}), because Plumbing is one of the trades on this lead.` }); }
        finally { await rm(tmp); } }
      return made;
    }
    const last = codes ? keepThrough(codes) : null, upTo = last === null ? pages - 1 : last;
    // the sheets after the last one kept, by number: one of them can still be zoomed (kept on the first part only; at most 600)
    const out = codes ? codes.map((c, i) => (i > upTo && c ? { page: i + 1, sheet: c } : null)).filter(Boolean).slice(0, 600) : [];
    const note = last === null ? `${name}: the sheet numbers could not be read, so all ${pages} pages were sent, in parts.`
      : upTo < pages - 1 ? `${name}: pages 1-${upTo + 1} were sent (cover through the architectural and structural sheets); pages ${upTo + 2}-${pages} (MEP, fire protection, specs and anything after) were left out, as byOther's rule for large sets says.${out.length ? ` If the estimate needs one of those sheets, ${zoomHint('any file of this set')}.` : ''}` : null;
    onStep(`Splitting ${name} into parts for the AI…`);
    const mk = partsOf(src, name, pages, await sha256File(file)), made = mk.made;
    for (let p = 0; p <= upTo; p += PART_PAGES) await mk.part(p, Math.min(p + PART_PAGES - 1, upTo));
    if (made.length) { if (note) made[0].note = note; if (out.length) made[0].out = out; }   // the note is said to the AI (and so to the estimator) when this set is first used
    // Plumbing is one of the lead's trades: its sheets among those left out are sent too. Otherwise they are added if it becomes one (withPlumbing).
    if (wantPlumb && made.length) { made.forEach((d) => { d.plSeen = 1; }); if (last !== null) await plumbingOf(mk, codes, upTo, name); }
    return made;
  };
  // A large set worked out while Plumbing was not one of the lead's trades, now that it is: its Plumbing sheets are added to what is
  // known (the parts already sent stay as they are, so nothing is attached a second time). Returns the new list for the plan file, or
  // null when nothing was added or settled. `file` is the plan file on disk (a PDF, or the zip a set is in).
  const withPlumbing = async (old, s, file) => {
    const list = old.map((d) => ({ ...d })), sets = new Map(); let changed = false;
    for (const d of list) if (d.part && !d.pl && !d.plSeen) { const k = d.entry ?? ''; if (!sets.has(k)) sets.set(k, []); sets.get(k).push(d); }
    const entries = s.zip ? await zipPdfEntries(file) : [];
    for (const [entry, parts] of sets) {
      // looked at: not looked at again. no: these parts cannot be added to (plNo); the set is cut afresh for a conversation that has none of them
      const seen = (no) => { parts.forEach((d) => { d.plSeen = 1; if (no) d.plNo = 1; }); changed = true; };
      const e = s.zip ? entries.find((x) => x.name === entry) : null; if (s.zip && !e) { seen(true); continue; }   // a zip read before the place of each PDF in it was kept
      // the name the parts were cut under (the file may have been renamed since), so the new parts are parts of the same set
      const cut = /^(.*) \(pages \d+-\d+ of \d+\)\.pdf$/i.exec(parts[0].name), name = cut ? `${cut[1]}.pdf` : s.zip ? path.basename(e.name) : s.name; let pdf = file, tmp = null;
      try {
        if (s.zip) { tmp = pdf = await tmpFile('.pdf'); await zipExtract(file, e, pdf); }
        const { size } = await fs.promises.stat(pdf);
        if (!roomToSplit(size)) { problems.push(`The Plumbing sheets of ${name} could not be added now: the server is short of memory. They are tried again with the next message.`); continue; }
        const sha = await sha256File(pdf); let src = null, codes = null;
        if (parts.every((d) => !d.srcSha || d.srcSha === sha)) {   // the file is the one the parts were cut from
          onStep(`Reading the sheet numbers of ${name}…`);
          try { src = await PDFDocument.load(await fs.promises.readFile(pdf), { updateMetadata: false, throwOnInvalidObject: false }); codes = await sheetMap(pdf); if (codes.length !== src.getPageCount()) codes = null; } catch { codes = null; }
        }
        const upTo = codes ? keepThrough(codes) : null, pages = codes ? codes.length : 0;
        // only when the parts are this file's page 1 through the last architectural or structural sheet, as they are cut now
        if (upTo === null || parts.reduce((n, d) => n + (Number(d.pages) || 0), 0) !== upTo + 1 || parts.some((d) => d.total && d.total !== pages)) { seen(true); continue; }
        seen();
        const got = (await plumbingOf(partsOf(src, name, pages, sha), codes, upTo, name)).map((d) => ({ ...d, ...(s.zip ? { entry } : {}) }));
        if (got.length) list.splice(list.indexOf(parts.at(-1)) + 1, 0, ...got);
      } finally { if (tmp) await rm(tmp); }
    }
    return changed ? list : null;
  };
  for (const s of sources) {
    const old = known.get(s.key), look = !!old && again(old, s) && !s.missing;
    // Plumbing has become one of the lead's trades since a large set of this file was cut into parts: its Plumbing sheets are added
    const morePl = !!old && !look && wantPlumb && !s.missing && !stale(old) && old.some((d) => d.part && !d.pl && !d.plSeen);
    // Parts the Plumbing sheets could not be added to (cut in an older form, or the file has changed): a conversation that has none of
    // them gets the set cut afresh, with its Plumbing sheets; one that has them keeps them and is told.
    const holds = (list) => list.some((d) => d.part && held?.has(d.sha256)), noPl = (list) => wantPlumb && list.some((d) => d.plNo);
    const NO_PL = `The Plumbing sheets of ${s.name} could not be added to the plans this conversation has. Press New Conversation: the plans are read again there, with the Plumbing sheets.`;
    const LATER = `The Plumbing sheets of ${s.name} could not be added now. They are tried again with the next message.`;
    let redo = !!old && !look && !s.missing && noPl(old) && !holds(old);
    if (old && !look && !morePl && !redo && await add(old, s)) { if (noPl(old)) problems.push(NO_PL); continue; }   // already worked out and still at the AI service
    // the second look (or the Plumbing sheets) could not be done: what is known is used
    const fallBack = async () => { if (!(look || morePl || redo) || !(await add(old, s))) return false; if (morePl) problems.push(LATER); else if (redo) problems.push(NO_PL); return true; };
    if (s.missing) { problems.push(`${s.name} is recorded on this lead but was not found in the SharePoint plans folder.`); continue; }
    let file = s.local, temp = null;
    try {
      // no room to open a large set now: what is known is used, and the Plumbing sheets are tried again with the next message
      if (morePl && !s.zip && Number(s.size) > 0 && !roomToSplit(Number(s.size)) && await add(old, s)) { problems.push(`The Plumbing sheets of ${s.name} could not be added now: the server is short of memory. They are tried again with the next message.`); continue; }
      if (!file) { onStep(`Getting ${s.name} from SharePoint…`); temp = file = await tmpFile(s.zip ? '.zip' : '.pdf'); await SP.downloadToFile(s.spId, file); }
      else if (!fs.existsSync(file)) { if (!(await fallBack())) problems.push(`${s.name} is missing from storage.`); continue; }
      if (morePl) { const list = await withPlumbing(old, s, file);
        if (list) await q(`UPDATE plan_sources SET docs=$3 WHERE opportunity_id=$1 AND source_key=$2`, [opportunityId, s.key, JSON.stringify(list)]);
        redo = !!list && noPl(list) && !holds(list);
        if (!redo && await add(list ?? old, s)) { if (list && noPl(list)) problems.push(NO_PL); continue; } }   // otherwise (or when a part is no longer at the AI service) the file is worked out afresh, below
      const found = [];
      if (s.zip) {
        const entries = await zipPdfEntries(file); if (!entries.length) problems.push(`${s.name} has no PDF plans inside it.`);
        for (const e of entries) { const out = await tmpFile('.pdf'); try { try { await zipExtract(file, e, out); } catch (x) { if (x instanceof HttpError) { problems.push(`${s.name}: ${x.message}`); continue; } throw x; }   // one PDF too large: said so, the rest of the zip is still read
          found.push(...(await sendPlan(out, path.basename(e.name))).map((d) => ({ ...d, entry: e.name }))); } finally { await rm(out); } }
      } else found.push(...(await sendPlan(file, s.name)));
      // the second look found a set that has to be cut into parts (its page count was not kept) or nothing: what is known stays, marked as looked at
      const keepOld = look && (!found.length || found.some((d) => d.part)) ? old.map((d) => ({ ...d, me: 1, plr: 1 })) : redo && !found.length ? old : null;   // cut afresh for the Plumbing sheets, and nothing came of it: what is known stays
      await q(`INSERT INTO plan_sources(opportunity_id,source_key,docs) VALUES ($1,$2,$3) ON CONFLICT (opportunity_id,source_key) DO UPDATE SET docs=$3`, [opportunityId, s.key, JSON.stringify(keepOld ?? found)]);
      if (!keepOld || !(await add(keepOld, s))) await add(found, s);
    } catch (e) { if (!(await fallBack())) problems.push(`${s.name}: ${e instanceof HttpError ? e.message : 'could not be read.'}`); }
    finally { if (temp) await rm(temp); }
  }
  // the AI reads up to 600 pages at a time: past that, the rest is left out and the estimator is told
  // Room goes first to what the conversation already has (that is never left out: it is in the conversation), then to the plans, and
  // last to the Plumbing sheets added to a large set.
  let total = 0; const fits = new Set(), over = [], turn = (d) => (held?.has(d.sha256) ? 0 : d.pl ? 2 : 1);
  // the Plumbing file of a set that is itself left out is left out with it
  const mainOver = (d) => d.pl && !d.part && over.some((y) => !y.pl && !y.part && y.src === d.src && (y.entry ?? '') === (d.entry ?? '') && (y.srcSha ?? y.sha256) === d.srcSha);
  for (const k of [0, 1, 2]) for (const d of docs) if (turn(d) === k) { const n = Number(d.pages) || 0; if (k && (total + n > MAX_TURN_PAGES || mainOver(d))) over.push(d); else { fits.add(d); total += n; } }
  const keep = docs.filter((d) => fits.has(d));
  if (over.length) problems.push(`The plans add up to more pages than the AI can read at once (about ${MAX_TURN_PAGES}). Left out: ${over.map((d) => d.name).join(', ')}. Take sheets the estimate does not need (specs, civil, structural) out of the plans on this lead, or upload only the sheets for the trades being estimated.`);
  return { docs: keep, ghosts, problems, notes, sources: sources.length };
}
// When the AI service says a plan file is gone (deleted or expired there), forget where the lead's files were so they are sent again.
export async function forgetPlans(opportunityId) {
  const rows = await q('DELETE FROM plan_sources WHERE opportunity_id=$1 RETURNING docs', [opportunityId]);
  const shas = rows.flatMap((r) => (r.docs || []).map((d) => d.sha256)).filter(Boolean); if (shas.length) await q('DELETE FROM ai_files WHERE sha256 = ANY($1::text[])', [shas]);
}
