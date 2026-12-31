// Sheet zoom: the estimating AI asks for sharp close-ups of one plan sheet, and gets them as pictures.
// Why: a plan PDF reaches the AI as the text of each page plus a small picture of the page (a 36 x 24 inch sheet at about 40 dots per
// inch). That is enough to see what a sheet is, not to read a dimension string or a partition tag off the drawing. A zoomed sheet is drawn
// at about 150 dots per inch (sheetRender.js) and sent as up to 6 pictures.
// What it costs: a whole 36 x 24 inch sheet is about 26,000 tokens, about seven ordinary plan pages, and stays in the conversation. So the
// AI zooms only the sheets it needs, and there are limits: per call, per answer, per conversation, and by how full the conversation is.
// The drawing runs as a separate program, one sheet at a time, and is stopped when it takes more memory than the server has to spare.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { q } from './db.js';
import { HttpError } from './http.js';
import * as SP from './sharepoint.js';
import { uploadAiFile } from './ai.js';
import { planSources, zipPdfEntries, zipExtract, tmpFile, sha256File } from './plans.js';
import { sameSheet, sheetCode } from './sheetRender.js';

// close-ups: in one call (one sheet, or one part of a sheet), in one answer (6 whole sheets), in one conversation (15 whole sheets).
// fullAt: no close-up is added once what is sent to the AI would pass this many tokens (the AI holds 1,000,000, and needs room to answer);
// tileTokens: what one close-up takes at most.
export const ZOOM = { perCall: 6, perAnswer: 36, perChat: 90, fullAt: 880000, tileTokens: 4700 };
export const ZOOM_TOOL = { name: 'zoom_sheet',
  description: `Get sharp close-up pictures of one sheet of the plans. The plan PDFs reach you as the text of each page plus a small picture of the page (a 36 x 24 inch sheet arrives at about 40 dots per inch), so on a drawing you can see what is there but often cannot read a small dimension, a partition or finish tag, a hatch or a schedule cell with certainty, or tell which wall a dimension belongs to. Call this before you count or measure anything off a drawing, and whenever a quantity, a spec or a scope line depends on something you could not read for certain; then say in your answer which sheets you looked at closely. A whole sheet comes back as up to ${ZOOM.perCall} pictures at about 150 dots per inch, in reading order; give "area" to see one part of a sheet at up to twice that. A whole sheet costs about as much as seven ordinary plan pages and stays in the conversation, and a large "area" can cost as much as a whole sheet; so zoom the sheets that decide the trades being estimated (floor plan, demolition plan, reflected ceiling plan, finish plan, partition types, schedules), not the whole set, and not sheets whose text you can already read in full. Ask for all the sheets you need at once (several calls together), not one after the other: an answer has only a few rounds of calls. Limits: ${ZOOM.perAnswer} close-ups in one answer and ${ZOOM.perChat} in one conversation. A sheet that was left out of the plans you were given (you are told which) can still be looked at: give its file, page 1 and its sheet number. A quantity you measure from close-ups is still an estimate: PlanSwift quantities come first.`,
  input_schema: { type: 'object', required: ['file', 'page'], properties: {
    file: { type: 'string', description: 'The plan file, by its name exactly as it is attached to the conversation.' },
    page: { type: 'integer', description: 'The page of that file the sheet is on. The first page is 1.' },
    sheet: { type: 'string', description: 'The sheet number printed in the title block of that page, for example A-2.1. When the page you gave turns out to be another sheet, the sheet with this number is looked for in the file and shown instead.' },
    area: { type: 'object', description: 'Only to see one part of the sheet closer: the part, in percent (0 to 100) of the sheet width and height measured from its top-left corner. For the right half: left 50, right 100. Leave it out for the whole sheet.', properties: {
      left: { type: 'number', description: '0 to 100' }, top: { type: 'number', description: '0 to 100' }, right: { type: 'number', description: '0 to 100' }, bottom: { type: 'number', description: '0 to 100' } } } } } };

const no = (m) => new HttpError(400, m);   // said to the AI as the result of its call
const mbOf = (n) => Math.round(Number(n) / 1048576);

// ---------------------------------------------------------------- the drawing program
const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'sheetRender.js');
const MB = 1048576;
const memLimit = () => { const c = typeof process.constrainedMemory === 'function' ? Number(process.constrainedMemory()) : 0; return c > 0 && c < os.totalmem() ? c : os.totalmem(); };
const spareNow = () => memLimit() * 0.9 - process.memoryUsage.rss();   // what the server has left, keeping a tenth back
// What the drawing may take. It needs the file in memory once, plus about 180 MB for a light sheet (measured: 170 MB; a dense drawing or
// a scanned sheet takes more, and is stopped by the watch below when it takes more than there is). ok: there is room now. ever: there
// would be room on this server when it is doing nothing else (so "not now" and "never" can be told apart); idle: what it has to spare then.
export let roomToZoom = (size) => { const need = 180 * MB + Number(size) * 1.15, spare = spareNow(), idle = memLimit() * 0.9 - 170 * MB; return { spare, idle, ok: need < spare, ever: need < idle }; };
export const setRoomToZoom = (f) => { roomToZoom = f; };   // tests
let line = Promise.resolve();   // one sheet at a time
const inTurn = (fn) => { const r = line.then(fn, fn); line = r.catch(() => {}); return r; };
// The program gets none of the server's settings (no database address, no keys): it only reads one PDF and writes pictures.
const childEnv = () => Object.fromEntries(['PATH', 'NODE_ENV', 'TMPDIR'].filter((k) => process.env[k] != null).map((k) => [k, process.env[k]]));
const drawNow = (job) => new Promise((resolve) => {
  let out = '', done = false; const child = spawn(process.execPath, [SCRIPT], { stdio: ['pipe', 'pipe', 'ignore'], env: childEnv() });
  const end = (v) => { if (done) return; done = true; clearTimeout(slow); clearInterval(watch); try { child.kill('SIGKILL'); } catch { /* already gone */ } resolve(v); };
  const slow = setTimeout(() => end({ error: 'slow' }), 150000);
  // The program is stopped when it holds more memory than the server has to spare at that moment (read from /proc where the system has
  // it). A scanned sheet can take hundreds of MB in a blink, so this looks often; the program also marks itself as the first to go if
  // the system itself runs out (sheetRender.js).
  const watch = setInterval(() => { try { const rss = Number(fs.readFileSync(`/proc/${child.pid}/statm`, 'utf8').split(' ')[1]) * 4096; if (rss > spareNow()) end({ error: 'memory' }); } catch { /* no /proc, or the program has ended */ } }, 50);
  child.stdout.setEncoding('utf8'); child.stdout.on('data', (c) => { out += c; });
  child.on('error', (e) => end({ error: 'failed', detail: String(e?.message || e).slice(0, 300) }));
  child.on('close', (code, signal) => { let v = null; try { v = JSON.parse(out.trim().split('\n').pop()); } catch { v = null; }
    end(v && typeof v === 'object' ? v : signal === 'SIGKILL' ? { error: 'memory' } : { error: 'failed', detail: 'The drawing program stopped without a result.' }); });   // stopped by the system: it ran out of memory
  child.stdin.on('error', () => {}); child.stdin.end(JSON.stringify(job));
});
// One job, in its turn. The room is measured when its turn comes (not when it was asked for), and a picture inside the PDF larger than the
// memory can hold (about 16 bytes a pixel while it is drawn) is not attempted.
// `soon` on a sheet refused as a scan: the picture was over what there is room for now, and the server has clearly more room when idle.
const pxFor = (spare, size) => Math.max(1000000, Math.floor((spare - 160 * MB - Number(size) * 1.15) / 16));
const drawInTurn = (job, size) => inTurn(async () => { const room = roomToZoom(size); if (!room.ok) return { error: room.ever ? 'busy' : 'big' };
  const maxImagePx = pxFor(room.spare, size), r = await drawNow({ ...job, maxImagePx });
  return r?.error === 'scan' ? { ...r, soon: maxImagePx < pxFor(room.idle ?? room.spare, size) * 0.75 } : r; });
let draw = drawInTurn;
export const setDraw = (f) => { draw = f || drawInTurn; };   // tests
// A photo made smaller by the same program (estimateChat.js): { file, mime, w, h } or { error }.
export const shrinkPicture = (file, out, max) => inTurn(() => drawNow({ shrink: { file, out, max } }));
// The server cannot draw at all (the drawing library did not install): found on the first try, and the AI is not offered zoom after that.
let unavailable = false;
export const zoomAvailable = () => !unavailable;
export const setZoomAvailable = (v) => { unavailable = !v; };   // tests
// Files fetched for zooming are removed when the answer ends. One left behind by a restart in the middle of an answer is removed once
// it is six hours old: looked for when the server zooms, at most once an hour.
let sweptAt = 0;
async function sweep() {
  if (Date.now() - sweptAt < 3600000) return; sweptAt = Date.now();
  try { const dir = path.dirname(await tmpFile('.x')), old = Date.now() - 6 * 3600000;
    for (const n of await fs.promises.readdir(dir)) { const f = path.join(dir, n), st = await fs.promises.stat(f).catch(() => null); if (st && st.mtimeMs < old) await fs.promises.rm(f, { recursive: true, force: true }).catch(() => {}); } } catch { /* nothing to clear */ }
}
export const setSwept = (v) => { sweptAt = v ? Date.now() : 0; };   // tests

// ---------------------------------------------------------------- one answer's zooming
const clean = (s) => String(s || '').toLowerCase().replace(/\s*\(revised plans[^)]*\)\s*$/, '').replace(/^[\s"'“”‘’]+|[\s"'“”‘’]+$/g, '');
// The plan document the AI means. Its exact name first (a revised set by its "(revised plans, …)" mark); then the only one whose name
// holds what it wrote; with one plan file, that one (a file of which nothing was sent, plans.js, does not count as one).
// Several of that name (two folders of a zip): the one that has the sheet asked for among its left-out sheets, else one that was sent.
export function pickDoc(docs, file, sheet = null) {
  const want = clean(file); let hit = docs.filter((d) => clean(d.name) === want);
  if (hit.length > 1) { const marked = /\(revised plans/i.test(String(file)), has = (list) => (sheet ? list.filter((d) => (d.out || []).some((o) => sameSheet(sheet, o.sheet))) : []);
    let pool = has(hit).length && !marked ? has(hit) : hit; if (pool.length > 1) { const by = pool.filter((d) => !!d.revision === marked); if (by.length) pool = by; }
    hit = [has(pool).at(-1) ?? pool.filter((d) => !d.ghost).at(-1) ?? pool.at(-1)]; }
  if (!hit.length && want) hit = docs.filter((d) => clean(d.name).includes(want) || want.includes(clean(d.name)));
  // a set and its own Plumbing file (plans.js) are one plan file: a name that fits both, or no name that fits, means the set
  // (when the set itself was not sent, its Plumbing file)
  const sets = (l) => { const m = l.filter((d) => !d.ghost && !(d.pl && !d.part)), s = l.filter((d) => !d.ghost); return m.length === 1 ? m : !m.length && s.length === 1 ? s : l; };
  if (hit.length > 1) hit = sets(hit);
  const sent = sets(docs.filter((d) => !d.ghost));
  return hit.length === 1 ? hit[0] : sent.length === 1 ? sent[0] : docs.length === 1 ? docs[0] : null;
}
const PART_RE = /^(.*) \(pages (\d+)-(\d+) of (\d+)\)\.pdf$/i;   // a large set is sent in parts named like this (plans.js)
const ROWS = { 1: [''], 2: ['top', 'bottom'], 3: ['top', 'middle', 'bottom'] }, COLS = { 1: [''], 2: ['left', 'right'], 3: ['left', 'centre', 'right'] };
const placeOf = (t, r) => { const row = ROWS[r.rows]?.[t.row] ?? `row ${t.row + 1} of ${r.rows}`, col = COLS[r.cols]?.[t.col] ?? `column ${t.col + 1} of ${r.cols}`; return [row, col].filter(Boolean).join(' ') || 'all of it'; };
const inches = (n) => String(Math.round(n * 10) / 10);
const list = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1));
const TELL = ' Work from the page as attached, and tell the estimator this sheet could not be zoomed.';
const WHY = {
  canvas: 'Sheet zoom is not available on this server (its drawing library is not installed). Work from the pages as attached and tell the estimator that sheets could not be zoomed.',
  locked: 'That plan file is locked with a password, so its sheets cannot be zoomed.',
  unreadable: 'That plan file could not be opened to draw the sheet.',
  busy: 'The server is short of memory at the moment, so this sheet cannot be drawn right now. Work from the page as attached, and tell the estimator to ask again in a few minutes.',
  scan: 'This sheet is mostly one picture (a scanned sheet, most likely) too large for this server to draw, so it cannot be zoomed. Work from the page as attached, and tell the estimator: this sheet looks like a scan and could not be zoomed; a PDF saved straight from the drawing program (not scanned) can be.',
  scanSoon: 'This sheet is mostly one large picture (a scanned sheet, most likely), and the server does not have the memory free to draw it right now. Work from the page as attached, and tell the estimator to ask again in a few minutes; if it still cannot be zoomed then, the sheet is too heavy for this server.',
  memory: 'That sheet is too heavy for this server to draw (it ran out of memory). A smaller "area" of it will not help.' + TELL,
  slow: 'That sheet took too long to draw and was stopped.' + TELL,
  failed: 'That sheet could not be drawn.' + TELL };
const AREA_HELP = 'Give "area" in percent of the sheet, from 0 to 100, measured from its top-left corner: for the right half, left 50 and right 100. Leave "area" out for the whole sheet.';
// An "area" that is not one: words where numbers go, or fractions (0.5) where percent (50) is meant.
const badArea = (a) => { if (a == null) return false; if (typeof a !== 'object' || Array.isArray(a)) return true;
  const v = ['left', 'top', 'right', 'bottom'].map((k) => a[k]).filter((x) => x != null && x !== '').map(Number);
  return v.some((x) => !Number.isFinite(x)) || v.some((x) => x > 0 && x < 1) || [a.right, a.bottom].some((x) => x != null && x !== '' && Number(x) <= 1); };

// docs: the plan documents of this answer (preparePlans). used: close-ups already in this conversation. One of these is made per answer;
// close() removes the files it fetched.
export function zoomSession(opportunityId, docs, { used = 0, onStep = () => {} } = {}) {
  const temps = [], got = new Map(), fetched = new Map(); let sources = null, answer = 0, seen = 0, since = 0;
  const big = (name, size) => no(`${name} (${mbOf(size)} MB) is too large for this server to draw a sheet from. Work from the pages as attached, and tell the estimator: to zoom these sheets, upload them as a smaller PDF with BID SET in its name (for example only the architectural sheets).`);
  // The plan file is not the one the AI was given (replaced in SharePoint since): its pages would not match what the AI has. What was
  // worked out for that file is forgotten, so the estimator's next message (or a new conversation) reads the file as it is now.
  const forget = (d, s) => q('DELETE FROM plan_sources WHERE opportunity_id=$1 AND source_key = ANY($2::text[])', [opportunityId, [s?.key, d.src].filter(Boolean)]).catch(() => {});
  const changed = async (d, s) => { await forget(d, s); return no(`${d.name} has changed since the AI was given it, so its sheets cannot be zoomed from the copy you have. Work from the pages as attached, and tell the estimator: this plan file was replaced after the conversation read it; the new copy is read with their next message, and New Conversation starts clean with it.`); };
  // The plan file a document came from, as the lead has it now. A file uploaded through the app is copied to SharePoint a little later
  // and is then listed from there: it is the same file. A listing that does not show the file is asked for once more.
  const sourceOf = async (d) => {
    for (let pass = 0; pass < 2; pass++) {
      if (!sources || pass) sources = await planSources(opportunityId);
      let s = sources.find((x) => x.key === d.src);
      if ((!s || s.missing) && /^file:/.test(d.src || '')) { const [r] = await q('SELECT name, sp_item_id FROM opportunity_files WHERE id::text=$1 AND opportunity_id=$2', [d.src.slice(5), opportunityId]);
        if (r) s = sources.find((x) => r.sp_item_id && x.key === 'sp:' + r.sp_item_id) || sources.find((x) => x.spId && x.name.toLowerCase() === String(r.name).toLowerCase()) || s; }
      const gone = !!s?.local && !fs.existsSync(s.local);   // listed from the app a moment ago, moved to SharePoint since: listed again
      if (s && !s.missing && (!gone || pass)) return s;
    }
    return null;
  };
  const failed = (r, name, size) => (r.error === 'big' ? big(name, size) : no(WHY[r.error] || WHY.failed));
  const pagesOf = async (file, name) => { const { size } = await fs.promises.stat(file), r = await draw({ file, probe: true }, size); if (r.error) throw failed(r, name, size); return r.pages; };
  // the PDF a plan document came from, on disk, and the page of it the document starts at
  const pdfFor = async (d) => {
    const s = await sourceOf(d); if (!s) throw no(`${d.name} is no longer among the plans on this lead, so it cannot be zoomed.`);
    const m = d.part ? PART_RE.exec(d.name) : null; if (d.part && !m) throw no(`The pages of ${d.name} could not be worked out, so it cannot be zoomed.`);
    const first = m ? Number(m[2]) : 1, stem = m ? m[1] : null, total = m ? Number(m[4]) : null, fileSha = d.srcSha ?? d.sha256;   // srcSha: the document is not the whole file (sheets were left out)
    // one PDF, kept for the answer: a PDF inside a zip by where it is in the zip (two folders can hold the same name)
    const key = [s.key, s.zip ? d.entry ?? `${stem ?? d.name}|${total ?? fileSha ?? ''}` : ''].join('|');
    if (got.has(key) && !fs.existsSync(got.get(key).file)) got.delete(key);
    if (!got.has(key)) {
      let file = fetched.get(s.key); if (file && !fs.existsSync(file)) { fetched.delete(s.key); file = null; }
      if (!file) { file = s.local;
        if (!file) { if (!s.zip && s.size && roomToZoom(s.size).ever === false) throw big(s.name, s.size);   // not fetched only to be refused
          onStep(`Getting ${s.name} from SharePoint…`); file = await tmpFile(s.zip ? '.zip' : '.pdf'); temps.push(file); await SP.downloadToFile(s.spId, file); }
        else if (!fs.existsSync(file)) throw no(`${s.name} is missing from storage, so it cannot be zoomed.`);
        fetched.set(s.key, file); }
      let name = s.name;
      if (s.zip) {   // the PDF inside the zip: by its place in the zip; for plans worked out before that was kept, by its name and content (a part of a large set: the same number of pages)
        const base = (e) => path.basename(e.name), all = await zipPdfEntries(file), named = all.filter((e) => (stem != null ? base(e).replace(/\.pdf$/i, '') === stem : base(e).slice(0, 200) === d.name));
        const cands = d.entry ? all.filter((e) => e.name === d.entry) : named;
        if (!cands.length) throw await changed(d, s);   // the zip is not the one this document was read from
        const same = [];
        for (const e of cands) { const out = await tmpFile('.pdf'); temps.push(out); await zipExtract(file, e, out);
          if (stem == null ? (!fileSha || (await sha256File(out)) === fileSha) : (await pagesOf(out, base(e))) === total) same.push({ out, e }); if (same.length && stem == null) break; }
        if (!same.length) throw await changed(d, s);
        if (same.length > 1) { await forget(d, s); throw no(`${s.name} holds ${same.length} PDFs called ${base(same[0].e)} with the same number of pages, and this conversation cannot tell which one ${d.name} came from, so it cannot be zoomed. Work from the pages as attached, and tell the estimator: the plans are read again with their next message, and zoom will work for this file after that.`); }
        file = same[0].out; name = base(same[0].e); }
      else if (!m && fileSha && (await sha256File(file)) !== fileSha) throw await changed(d, s);
      got.set(key, { file, name, size: (await fs.promises.stat(file)).size, codes: {} });
    }
    return { ...got.get(key), entry: got.get(key), source: s, first, total, stem, whole: !m };
  };
  const leftNow = () => Math.min(ZOOM.perAnswer - answer, ZOOM.perChat - used - answer, seen ? Math.floor((ZOOM.fullAt - seen) / ZOOM.tileTokens) - since : Infinity);
  return {
    get count() { return answer; },
    // How much the conversation holds now (the tokens of the last request and its answer): close-ups are counted against the room left.
    room(tokens) { if (Number(tokens) > 0) { seen = Number(tokens); since = 0; } },
    // One call of the AI. Returns { text (the result of the call), blocks (the close-ups, to follow the results), entry (for the screen) };
    // throws an HttpError whose message is the result of the call when nothing can be shown.
    async sheet(input) {
      if (unavailable) throw no(WHY.canvas);
      const pageNo = Number(input?.page); if (!Number.isInteger(pageNo) || pageNo < 1) throw no('Give "page" as a whole number. The first page of a file is 1.');
      if (badArea(input?.area)) throw no(AREA_HELP);
      if (!docs.length) throw no('There are no plan PDFs on this lead, so there is nothing to zoom into.');
      const left = leftNow();
      if (left < 1) throw no(used + answer >= ZOOM.perChat ? `This conversation has reached its limit of ${ZOOM.perChat} close-ups. Work from what you have. If more sheets must be zoomed, tell the estimator to press New Conversation and ask again there.`
        : answer >= ZOOM.perAnswer ? `This answer has reached its limit of ${ZOOM.perAnswer} close-ups. Finish the answer from what you have and say which sheets are still to be looked at closely; the estimator can ask you to go on.`
          : 'This conversation is nearly full: the plans and what has been said take almost all the room there is, so no more close-ups can be added. Work from what you have. If more sheets must be zoomed, tell the estimator to press New Conversation and ask again there.');
      const want = input?.sheet && sheetCode(input.sheet) ? sheetCode(input.sheet) : null;
      const d = pickDoc(docs, input?.file, want); if (!d) throw no(`No plan file here is called "${String(input?.file ?? '').slice(0, 200)}". The plan files are: ${docs.map((x) => `"${x.name}"`).join('; ')}.`);
      // A mechanical or electrical sheet left out of what the AI was given (plans.js) is asked for by its number: the page of the file is known.
      // The list is kept on the document, or for a large set on its first part. A number on several left-out pages: "page" picks the page of the file.
      const sameFile = (y) => y.src === d.src && (y.entry ?? '') === (d.entry ?? ''), listed = d.out || (d.part ? docs.find((y) => sameFile(y) && y.part && y.out)?.out : null) || [];
      // A sheet of that list that was sent after all is not left out (the Plumbing sheets of a large set, when Plumbing is one of the lead's trades): it is in a part.
      // The same for a set of ordinary size: its Plumbing sheets are in a file of their own while Plumbing is one of the lead's trades.
      const twinOf = (p) => (d.part ? null : docs.find((y) => y !== d && !y.part && !y.ghost && sameFile(y) && (y.srcSha ?? y.sha256) === (d.srcSha ?? d.sha256) && Array.isArray(y.map) && y.map.includes(p)) ?? null);
      const sentAt = (p) => (d.part ? docs.some((y) => { const m = y.part && sameFile(y) ? PART_RE.exec(y.name) : null; return !!m && p >= Number(m[2]) && p <= Number(m[3]); }) : !!twinOf(p));
      const outs = listed.filter((o) => !sentAt(o.page)), sentHits = want ? listed.filter((o) => sameSheet(want, o.sheet) && sentAt(o.page)) : [];
      const outHits = want ? outs.filter((o) => sameSheet(want, o.sheet)) : [], leftOut = outHits.length === 1 ? outHits[0] : outHits.find((o) => o.page === pageNo) ?? null;
      if (outHits.length > 1 && !leftOut) throw no(`Sheet ${want} is on ${outHits.length} of the pages left out of what you were given: pages ${list(outHits.map((o) => o.page))} of the plan file. Call again with "sheet" ${want} and "page" as one of those numbers.`);
      // a sheet of a file that was not sent, asked for by its number, that is in the file's attached Plumbing file: shown from there (below)
      if (d.ghost && !leftOut && !sentHits.length) { const nums = `${list([...new Set(outs.map((o) => o.sheet))].slice(0, 40))}${outs.length > 40 ? ' and more' : ''}`, kinds = d.what ?? 'mechanical and electrical sheets';
        const twins = [...new Set(listed.map((o) => twinOf(o.page)?.name).filter(Boolean))], inTwin = twins.length ? ` Its Plumbing sheets are attached as ${list(twins)}: zoom that file for those.` : '';
        const ask = outs.length ? ` To look at one of ${d.same ? (d.what ? 'those sheets' : 'its mechanical or electrical sheets') : 'the others'}, give "sheet" as its number: ${nums}.` : '';
        throw no(d.same ? `${d.name} was not sent to you: apart from its ${kinds} it is the same as ${d.same}. For its other sheets, zoom ${d.same}.${inTwin}${ask}`
          : `${d.name} was not sent to you: all its pages are ${kinds}.${inTwin}${outs.length ? (twins.length ? ask : ` To look at one, give "sheet" as its number: ${nums}.`) : ''}`); }
      if (!leftOut && d.pages && pageNo > d.pages) throw no(`${d.name} has ${d.pages} page${d.pages === 1 ? '' : 's'}. Give a page from 1 to ${d.pages}.`);
      await sweep();
      const src = await pdfFor(d);
      // the page of the file a page of the document is (a document with sheets left out, or a part of a large set, is not the whole file)
      const fileOf = (y) => (sameFile(y) ? (y.part ? PART_RE.exec(y.name) : null) : undefined);   // undefined: another file
      // a sheet asked for by its number that is known to be on a page of another part: that page (the page given is where the AI happened to be)
      const given = d.map ? d.map[pageNo - 1] : src.first + pageNo - 1, sentHit = leftOut || outHits.length ? null : sentHits.find((o) => o.page === given) ?? sentHits[0] ?? null;
      const pageAt = leftOut ? leftOut.page : sentHit ? sentHit.page : given;
      // With more than one plan file (an original and a revised set, an addendum), every result and every close-up says which file it is from.
      const setOf = (x) => [x.src, x.entry ?? '', x.part ? PART_RE.exec(x.name)?.[1] ?? x.name : x.srcSha ?? x.sha256 ?? x.name, !!x.revision].join('|'), many = new Set(docs.map(setOf)).size > 1, rev = d.revision ? ' (revised plans)' : '';
      // where a page of the file is, in the words the AI knows: the page of the document it has; for a part of a large set, the page of the whole set too
      const where = (p) => {
        if (src.whole) { const i = d.map ? d.map.indexOf(p) : p - 1, y = i >= 0 ? null : twinOf(p); return i >= 0 ? `page ${i + 1} of ${d.name}${rev}` : y ? `page ${y.map.indexOf(p) + 1} of ${y.name}${rev}` : `page ${p} of the file ${src.name}${rev}, a sheet that was left out of what you were given`; }
        for (const y of docs) { const m = fileOf(y); if (!m || m[1] !== src.stem || Number(m[4]) !== src.total) continue;
          const i = y.map ? y.map.indexOf(p) : p >= Number(m[2]) && p <= Number(m[3]) ? p - Number(m[2]) : -1; if (i >= 0) return `page ${i + 1} of ${y.name}${rev} (page ${p} of the whole set)`; }
        return `page ${p} of the whole set ${src.name}${rev}, which is not among the pages you were given`; };
      onStep(`Zooming in on ${want ? 'sheet ' + want : 'page ' + pageNo} of ${d.name}…`);
      const dir = await fs.promises.mkdtemp(path.join(path.dirname(await tmpFile('.x')), 'zoom-'));
      try {
        const r = await draw({ file: src.file, page: pageAt, sheet: leftOut ? null : want, area: input?.area ?? null, maxTiles: Math.min(ZOOM.perCall, left), outDir: dir, known: src.entry.codes }, src.size);
        if (r.codes) Object.assign(src.entry.codes, r.codes);   // sheet numbers read on the way are kept for the next call on this file
        if (r.error === 'canvas') { unavailable = true; console.error('sheet zoom is not available:', r.detail); }
        if (r.error === 'big') throw big(src.name, src.size);
        if (src.total && r.pages && r.pages !== src.total) throw await changed(d, src.source);
        if (r.error === 'page') throw no(`${src.whole ? d.name : src.name} has ${r.pages} pages; page ${pageAt} is not one of them.`);
        const askedIs = r.askedSheet ? `is sheet ${r.askedSheet}` : 'has no sheet number that can be read';
        if (r.error === 'which') throw no(`Sheet ${want} is on more than one page: ${list(r.hits.map(where))}${r.searched === 'part' ? ', and perhaps more' : ''}. The page you gave (page ${pageNo}) ${askedIs}. Call again with the page you want.`);
        if (r.error === 'fit') throw no(left < ZOOM.perCall ? `Only ${left} close-up${left === 1 ? ' is' : 's are'} left, too few to show this ${input?.area ? 'part of the sheet' : 'sheet'} sharply. Ask for a smaller "area", or go on without it.`
          : `This sheet (${inches(r.widthIn)} x ${inches(r.heightIn)} inches) is too large to show sharply in ${ZOOM.perCall} close-ups. Ask for one part of it with "area".`);
        if (r.error) { if (r.error !== 'canvas') console.error('sheet zoom', r.error, r.detail || ''); throw no((r.error === 'scan' && r.soon ? WHY.scanSoon : WHY[r.error]) || WHY.failed); }
        // what = the name for the screen and the pictures (without a sheet number: the page of the estimator's own file); head and named = how the result says it
        const here = where(r.page), sheetNo = r.sheet || leftOut?.sheet || null, what = sheetNo ? `Sheet ${sheetNo}` : `Page ${r.page} of ${src.name}`, cap = here[0].toUpperCase() + here.slice(1), head = sheetNo ? `${what}, ${here}` : cap, named = sheetNo ? `${what} (${here})` : cap;
        const tiles = r.tiles.filter((t) => t.blank || (t.file && path.dirname(t.file) === dir)), shown = tiles.filter((t) => !t.blank), blank = tiles.length - shown.length;   // only pictures the program wrote where it was told to
        if (!shown.length) throw no(r.leftOut ? `${named}: nothing could be drawn where you asked. A picture on this sheet (a photo, a rendering or a scanned part) is too large for this server and is left out; if that is what you asked for, work from the page as attached.`
          : r.textMissing ? `${named}: nothing could be drawn where you asked. It is blank paper, or its text is in a font that could not be drawn: check the page as attached.` : `${named} is blank where you asked: nothing is drawn there.`);
        const label = sheetNo ? `${what}${many ? ` of ${src.name}${rev}` : ''}` : cap;   // on each picture: the sheet, or the page as the AI has it
        const blocks = []; let k = 0, sent = 0, unread = 0;
        for (const t of tiles) { k++; if (t.blank) continue;
          const sha = await sha256File(t.file); let [f] = await q('SELECT file_id, unreadable FROM ai_files WHERE sha256=$1', [sha]);
          if (f?.unreadable) { unread++; continue; }   // the AI service could not read this picture before: it is not sent again
          if (!f) { const name = `${what.slice(0, 170)} close-up ${k}.${t.mime === 'image/png' ? 'png' : 'jpg'}`, fileId = await uploadAiFile(t.file, name, t.mime);
            await q('INSERT INTO ai_files(sha256,file_id,name,size,close_up) VALUES ($1,$2,$3,$4,true) ON CONFLICT (sha256) DO UPDATE SET file_id=$2', [sha, fileId, name, (await fs.promises.stat(t.file)).size]); f = { file_id: fileId }; }
          blocks.push({ type: 'text', text: `${label}, close-up ${k} of ${tiles.length}: ${placeOf(t, r)} (${t.left}% to ${t.right}% across, ${t.top}% to ${t.bottom}% down the sheet)` }, { type: 'image', source: { type: 'file', file_id: f.file_id } }); sent++; }
        if (!sent) throw no(`${named} could not be sent as pictures: the AI service could not read them.`);
        answer += sent; since += sent;
        const said = String(input?.file ?? ''), rightFile = clean(d.name) === clean(said) || (clean(said) && (clean(d.name).includes(clean(said)) || clean(said).includes(clean(d.name))));
        const twins = docs.filter((x) => clean(x.name) === clean(d.name) && !!x.revision === !!d.revision).length;
        const notes = [
          blank ? `${blank} close-up${blank === 1 ? '' : 's'} ${r.textMissing || r.leftOut ? `had nothing that could be drawn and ${blank === 1 ? 'is' : 'are'}` : `${blank === 1 ? 'was' : 'were'} blank paper and ${blank === 1 ? 'is' : 'are'}`} not sent.` : '',
          r.leftOut ? 'A picture on this sheet (a photo, a rendering or a scanned part) was too large for this server and is left out of the close-ups: where a close-up is empty, work from the page as attached.' : '',
          r.textMissing ? 'Some text on this sheet could not be drawn (its font is not in the file): read that text from the page as attached.' : '',
          unread ? `${unread} close-up${unread === 1 ? '' : 's'} could not be read by the AI service before and ${unread === 1 ? 'is' : 'are'} not sent.` : '',
          leftOut ? `Sheet ${leftOut.sheet} is one of the sheets left out of what you were given: it is shown here from the plan file.${!d.ghost && pageNo > 1 && pageNo <= (d.pages || 0) ? ` If you meant page ${pageNo} of ${d.name} as attached, call again without "sheet".` : ''}${outHits.length > 1 ? ` Sheet ${leftOut.sheet} is also on page${outHits.length > 2 ? 's' : ''} ${list(outHits.filter((o) => o !== leftOut).map((o) => o.page))} of the plan file, left out too: to see ${outHits.length > 2 ? 'one of those' : 'that one'}, call again with "sheet" ${leftOut.sheet} and that page.` : ''}`
            : sentHit && sentHit.page !== given && sameSheet(want, r.sheet) ? `Sheet ${r.sheet} is on ${here}, and that is what is shown (not the page you gave). If you meant page ${pageNo} of ${d.name} as attached, call again without "sheet".`
            : r.moved ? `The page you gave (page ${pageNo}) ${askedIs}; sheet ${r.sheet} was found on ${here} and that is what is shown.`
            : input?.sheet && !want ? `Note: "${String(input.sheet).slice(0, 40)}" is not a sheet number that can be checked here, so the page you gave is shown as it is: check it is the sheet you meant.`
            : want && !leftOut && !sameSheet(want, r.sheet) ? `Note: you expected sheet ${want}, but this page ${r.sheet ? `reads as sheet ${r.sheet}` : 'has no sheet number that can be read'}, and ${r.searched === 'part' ? 'that number was not found on the pages nearest to it (the search was cut short)' : 'no other page reads as that number'}: check you have the right page.` : '',
          rightFile ? '' : `You wrote "${said.slice(0, 120)}"; the only plan file here is "${d.name}", and that is what is shown.`,
          twins > 1 ? `Note: ${twins} plan files here have this name; this is ${d.entry ? `the one at ${d.entry} in ${src.source.name}` : 'the last of them'}.` : '',
          r.area ? (r.ppi < 280 ? `A part this large is shown at about ${r.ppi} dots per inch; ask for a smaller part to see it sharper.` : '')
            : r.ppi >= 140 ? 'For a part you still cannot read, call again with "area".'
              : left < ZOOM.perCall ? `Only ${left} close-up${left === 1 ? ' was' : 's were'} left, so this is less sharp than usual: use "area" for any part you cannot read.` : 'The sheet is large, so this is less sharp than usual: use "area" for any part you cannot read.'].filter(Boolean);
        const part = r.area ? `the part from ${r.area.left}% to ${r.area.right}% across and ${r.area.top}% to ${r.area.bottom}% down` : 'the whole sheet';
        const text = `${head}, ${inches(r.widthIn)} x ${inches(r.heightIn)} inches: ${part} as ${sent} close-up${sent === 1 ? '' : 's'} at about ${r.ppi} dots per inch${tiles.length > 1 ? ', in reading order (left to right, top to bottom); neighbours overlap a little' : ''}. ${sent === 1 ? 'It follows' : 'They follow'} these results. ${notes.join(' ')}${notes.length ? ' ' : ''}Close-ups left: ${Math.max(0, leftNow())} in this answer.`;
        return { text, blocks, entry: { zoom: true, name: `${what}${r.area ? ' (part)' : ''}`, tiles: sent } };
      } finally { await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {}); }
    },
    async close() { for (const f of temps.splice(0)) await fs.promises.rm(f, { force: true }).catch(() => {}); got.clear(); fetched.clear(); },
  };
}
// Close-ups already in a conversation (kept with each answer that zoomed).
export async function zoomUsed(chatId) {
  const rows = await q(`SELECT files FROM estimate_messages WHERE chat_id=$1 AND status='done' AND blocks IS NOT NULL`, [chatId]);
  return rows.reduce((n, r) => n + (r.files || []).reduce((k, f) => k + (f?.zoom ? Number(f.tiles) || 0 : 0), 0), 0);
}
