// Sheet zoom, the drawing part: one sheet of a plan PDF drawn as sharp close-up pictures for the estimating AI.
// A plan PDF reaches the AI as the text of each page plus a small picture of the page (a 36 x 24 inch sheet comes through at about 40 dots
// per inch), so small dimensions, tags and schedule cells cannot be read off the picture. Here a sheet is drawn at about 150 dots per inch
// and cut into pictures the AI takes at full size.
// This file runs on its own, as a separate program started by planZoom.js: drawing holds the whole PDF in memory, and a sheet too heavy for
// the server must stop that program, never the platform. It reads one job (JSON) and prints one result (JSON). It opens no database.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// ---------------------------------------------------------------- which sheet a page is
const SHEET_RE = /^\s*((?:FP|FA|FS|LS|AD|ID|SD|CS|EL|PL|[GTCLADISMPEQK])[-. ]?\d{1,3}(?:[.-]\d{1,3})?[A-Z]?)\b/i;
export const sheetCode = (s) => { const m = SHEET_RE.exec(String(s || '')); return m ? m[1].toUpperCase() : null; };
// The sheet number printed largest on a page, which is the one in the title block (a "SEE A-5.01" note is smaller). null when the page
// says nothing readable (a scanned sheet, or CAD text drawn as lines). `items` are the text items of the page.
export function codeFromText(items) {
  let best = null;
  for (const it of items || []) { const t = String(it.str || '').trim(); if (t.length > 12) continue; const code = sheetCode(t);
    if (code && code.length >= t.replace(/\s/g, '').length - 1) { const h = Math.abs(it.transform?.[3] || it.height || 0); if (!best || h > best.h) best = { code, h }; } }
  return best?.code ?? null;
}
// "A2.1", "A-2.1" and "a 2.1" are the same sheet; "A-2.1" and "A-21" are not (the point or dash inside the number counts).
const CODE_PARTS = /^([A-Z]+)[-. ]?(\d+)(?:[.-](\d+))?([A-Z]?)$/;
const sheetKey = (x) => { const m = CODE_PARTS.exec(sheetCode(x) || ''); return m ? `${m[1]} ${m[2]}.${m[3] ?? ''}${m[4]}` : ''; };
export const sameSheet = (a, b) => !!sheetKey(a) && sheetKey(a) === sheetKey(b);

// ---------------------------------------------------------------- how a sheet is cut into close-ups
// A close-up is at most 1900 pixels a side: the AI takes a picture of that size whole (larger ones are shrunk before it reads them).
// A whole sheet is drawn at 150 dots per inch (3/32 inch text is about 14 pixels tall), a part of a sheet at up to 300. When that would
// take more close-ups than allowed, the sheet is drawn a little smaller until it fits; under 72 dots per inch it is not worth drawing.
// Neighbours overlap by 64 pixels, so a note on a cut line is whole in one of them.
export const TILE_PX = 1900, OVERLAP_PX = 64, PPI_SHEET = 150, PPI_AREA = 300, PPI_MIN = 72;
const cuts = (px) => (px <= TILE_PX ? 1 : Math.ceil((px - OVERLAP_PX) / (TILE_PX - OVERLAP_PX)));
const spread = (px, n) => { const size = n === 1 ? px : Math.ceil((px + (n - 1) * OVERLAP_PX) / n); return Array.from({ length: n }, (_, i) => ({ at: n === 1 ? 0 : Math.round(i * (px - size) / (n - 1)), size })); };
// widthIn, heightIn: the size on paper of what is drawn. Returns { ppi, w, h, cols, rows, tiles: [{ row, col, x, y, w, h }] } in pixels,
// or null when it cannot be drawn usefully in maxTiles close-ups.
export function tilePlan(widthIn, heightIn, { area = false, maxTiles = 6 } = {}) {
  if (!(widthIn > 0) || !(heightIn > 0) || maxTiles < 1) return null;
  for (let ppi = area ? PPI_AREA : PPI_SHEET; ; ppi = Math.max(PPI_MIN, ppi * 0.97)) {
    const w = Math.max(1, Math.round(widthIn * ppi)), h = Math.max(1, Math.round(heightIn * ppi)), cols = cuts(w), rows = cuts(h);
    if (cols * rows <= maxTiles) { const xs = spread(w, cols), ys = spread(h, rows);
      return { ppi, w, h, cols, rows, tiles: ys.flatMap((y, row) => xs.map((x, col) => ({ row, col, x: x.at, y: y.at, w: x.size, h: y.size }))) }; }
    if (ppi <= PPI_MIN) return null;
  }
}
// A part of a sheet, as the AI asks for it: percent of the width and height from the top-left corner. Returns fractions, or null for the
// whole sheet. A part under a twentieth of the sheet either way is widened to that.
export function areaOf(a) {
  if (a == null) return null;
  const n = (v, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(100, Math.max(0, Number(v))) : d);
  let l = n(a.left, 0), t = n(a.top, 0), r = n(a.right, 100), b = n(a.bottom, 100);
  if (r < l) [l, r] = [r, l]; if (b < t) [t, b] = [b, t];
  const widen = (lo, hi) => { if (hi - lo >= 5) return [lo, hi]; const mid = (lo + hi) / 2, from = Math.min(95, Math.max(0, mid - 2.5)); return [from, from + 5]; };
  [l, r] = widen(l, r); [t, b] = widen(t, b);
  return l <= 0 && t <= 0 && r >= 100 && b >= 100 ? null : { left: l / 100, top: t / 100, right: r / 100, bottom: b / 100 };
}

// ---------------------------------------------------------------- drawing
const MAX_PNG = 4 * 1024 * 1024;   // a scanned sheet makes a very large PNG: past this the close-up is saved as a JPEG instead
const SEARCH_MS = 8000;            // how long a sheet is looked for by its number before the page asked for is drawn as it is
const pct = (v) => Math.round(v * 1000) / 10;
// job: { file, page (1 = first), sheet (the sheet number expected, optional), area ({ left, top, right, bottom } in percent, optional),
//        maxTiles, outDir, probe (true: only count the pages), known ({ page: sheet number or null }, what earlier jobs on this file read), maxImagePx (a picture inside the
//        PDF with more pixels than this is too much for the server's memory: that picture is left out) }
// result: { page, pages, sheet, asked, askedSheet, moved, searched ('all' | 'part' | null), widthIn, heightIn, ppi, cols, rows, area,
//           tiles: [{ row, col, left, top, right, bottom (percent of the whole sheet), file, mime, blank }], codes ({ page: sheet number }),
//           leftOut (a picture too large was left out), textMissing (some text could not be drawn) },
//         or { error: 'canvas' | 'locked' | 'unreadable' | 'page' | 'fit' | 'which' (the sheet named is on several pages: hits) | 'scan', … }
export async function renderSheet(job) {
  let createCanvas, GlobalFonts, pdfjs;
  try { ({ createCanvas, GlobalFonts } = await import('@napi-rs/canvas')); pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs'); }
  catch (e) { return { error: 'canvas', detail: String(e?.message || e).slice(0, 300) }; }
  const lib = path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
  // the file is read straight into the memory the reader uses (no second copy)
  const { size } = await fs.promises.stat(job.file), data = new Uint8Array(size), fd = await fs.promises.open(job.file, 'r');
  try { for (let at = 0; at < size;) { const { bytesRead } = await fd.read(data, at, size - at, at); if (!bytesRead) break; at += bytesRead; } } finally { await fd.close(); }
  // The reader says what it leaves out as a line on the console: that is listened to (a picture too large for the memory), and nothing
  // it prints reaches the result this program writes.
  const said = [], log = console.log, warn = console.warn; console.log = console.warn = (...a) => { said.push(a.join(' ')); };
  const maxImagePx = Number(job.maxImagePx) > 0 ? Math.floor(Number(job.maxImagePx)) : -1;
  let doc;
  try {
    try { doc = await pdfjs.getDocument({ data, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 1, maxImageSize: maxImagePx, standardFontDataUrl: lib + '/standard_fonts/', cMapUrl: lib + '/cmaps/', cMapPacked: true }).promise; }
    catch (e) { return { error: e?.name === 'PasswordException' ? 'locked' : 'unreadable', detail: String(e?.message || e).slice(0, 300) }; }
    const pages = doc.numPages, asked = Number(job.page);
    if (job.probe) return { pages };   // only: how many pages the file has
    if (!Number.isInteger(asked) || asked < 1 || asked > pages) return { error: 'page', pages };
    const known = new Map(Object.entries(job.known || {}).map(([k, v]) => [Number(k), v || null])), fresh = {};
    const codeOf = async (n) => { if (known.has(n)) return known.get(n); let c = null; try { const p = await doc.getPage(n); try { c = codeFromText((await p.getTextContent()).items); } finally { p.cleanup(); } } catch { c = null; } known.set(n, c); fresh[n] = c; return c; };
    let n = asked, sheet = await codeOf(n), moved = false, searched = null; const askedSheet = sheet;
    // The AI counted to the wrong page: the sheet it named is looked for by its number, nearest pages first, for a few seconds at most.
    // Found on one page, that page is drawn. Found on several, none is drawn and the AI is told which pages.
    if (job.sheet && sheetCode(job.sheet) && !sameSheet(job.sheet, sheet)) {
      const hits = [], until = Date.now() + (Number(job.searchMs) > 0 ? Number(job.searchMs) : SEARCH_MS); searched = 'all';
      for (let d = 1; asked - d >= 1 || asked + d <= pages; d++) {
        if (hits.length >= 4 || Date.now() > until) { searched = 'part'; break; }   // not every page was read: there may be more
        for (const i of [asked - d, asked + d]) if (i >= 1 && i <= pages && sameSheet(job.sheet, await codeOf(i))) hits.push(i);
      }
      if (hits.length > 1) return { error: 'which', pages, asked, askedSheet, hits: hits.sort((a, b) => a - b), searched, codes: fresh };
      if (hits.length === 1) { n = hits[0]; sheet = await codeOf(n); moved = true; }
    }
    const page = await doc.getPage(n), base = page.getViewport({ scale: 1 });   // in 1/72 inch, as the page is seen (turned pages, and pages in larger units, included)
    const area = areaOf(job.area), a = area || { left: 0, top: 0, right: 1, bottom: 1 };
    const rx = base.width * a.left, ry = base.height * a.top, rw = base.width * (a.right - a.left), rh = base.height * (a.bottom - a.top);
    const widthIn = base.width / 72, heightIn = base.height / 72;
    const plan = tilePlan(rw / 72, rh / 72, { area: !!area, maxTiles: Math.max(1, Number(job.maxTiles) || 6) });
    if (!plan) return { error: 'fit', page: n, pages, sheet, widthIn, heightIn, codes: fresh };
    // Text in a font the file does not carry (many PDF printers leave out Century Gothic, Calibri, Tahoma and the like): the reader has no
    // letter shapes for it and would draw nothing. Such a font is drawn with the plain sans-serif that comes with the reader instead, each
    // letter where the file puts it, so a dimension or a tag is there to read.
    const objs = page.commonObjs, resolveObj = objs?.resolve?.bind(objs);
    if (resolveObj && GlobalFonts) objs.resolve = (id, font) => {
      try { if (font && font.missingFile && font.loadedName && font.disableFontFace) { for (const v of ['Regular', 'Bold', 'Italic', 'BoldItalic']) GlobalFonts.registerFromPath(path.join(lib, 'standard_fonts', `LiberationSans-${v}.ttf`), font.loadedName); font.disableFontFace = false; } } catch { /* drawn without that text, and said so below */ }
      return resolveObj(id, font); };
    // One small canvas is used for every close-up, one after the other: that holds the least memory, and memory is what a server is short of.
    const s = plan.w / rw, tiles = [], t0 = plan.tiles[0], canvas = createCanvas(t0.w, t0.h), ctx = canvas.getContext('2d');   // every close-up of one sheet is the same size
    for (const t of plan.tiles) {
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, t.w, t.h);
      await page.render({ canvasContext: ctx, viewport: page.getViewport({ scale: s, offsetX: -(rx * s + t.x), offsetY: -(ry * s + t.y) }) }).promise;
      // blank paper is not worth a picture: a close-up with next to nothing drawn on it is left out (read a band at a time)
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      let ink = 0; for (let y = 0; y < t.h && ink < 40; y += 128) { const px = ctx.getImageData(0, y, t.w, Math.min(128, t.h - y)).data; for (let i = 0; i < px.length && ink < 40; i += 4) if (px[i] < 236 || px[i + 1] < 236 || px[i + 2] < 236) ink++; }
      const where = { row: t.row, col: t.col, left: pct((rx + t.x / s) / base.width), top: pct((ry + t.y / s) / base.height), right: pct((rx + (t.x + t.w) / s) / base.width), bottom: pct((ry + (t.y + t.h) / s) / base.height) };
      if (ink < 40) { tiles.push({ ...where, blank: true }); continue; }
      let bytes = canvas.toBuffer('image/png'), mime = 'image/png'; if (bytes.length > MAX_PNG) { bytes = canvas.toBuffer('image/jpeg', 85); mime = 'image/jpeg'; }
      const file = path.join(job.outDir, `r${t.row + 1}c${t.col + 1}.${mime === 'image/png' ? 'png' : 'jpg'}`); await fs.promises.writeFile(file, bytes, { mode: 0o600 });
      tiles.push({ ...where, file, mime, w: t.w, h: t.h });
    }
    page.cleanup();
    // What the reader said it left out, anywhere on the page. A picture too large for this server's memory: when little else is drawn
    // on the whole sheet it is a scan, and what is left is not the sheet (a part of a sheet says nothing about the whole, so it is
    // shown as it is). Text it had no letter shapes for.
    const leftOut = said.some((x) => /exceeded maximum allowed size/i.test(x)), textMissing = said.some((x) => /getPathGenerator - ignoring character/i.test(x));
    if (leftOut && !area && tiles.filter((t) => !t.blank).length * 2 <= tiles.length) return { error: 'scan', page: n, pages, sheet, widthIn, heightIn, limit: maxImagePx, codes: fresh };
    return { leftOut, textMissing, page: n, pages, sheet, asked, askedSheet, moved, searched, widthIn, heightIn, ppi: Math.round(plan.ppi), cols: plan.cols, rows: plan.rows, area: area ? { left: pct(a.left), top: pct(a.top), right: pct(a.right), bottom: pct(a.bottom) } : null, tiles, codes: fresh };
  } finally { console.log = log; console.warn = warn; await doc?.destroy().catch(() => {}); }
}

// ---------------------------------------------------------------- a photo made smaller
// How many pixels a PNG or JPEG is, read from its first bytes (nothing is decoded). null when it cannot be told.
export function pictureSize(bytes) {
  const b = bytes; if (!b || b.length < 24) return null;
  if (b[0] === 0x89 && b[1] === 0x50) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length;) { if (b[i] !== 0xff) return null; const m = b[i + 1]; if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; } i += 2 + b.readUInt16BE(i + 2); }
  return null;
}
// job: { shrink: { file, out, max } }: the picture drawn again with its longer side at `max` pixels, as a JPEG. The drawing library turns
// a phone photo upright as it opens it (the way the phone says it was held), so the smaller picture is upright too.
// result: { file, mime, w, h } or { error }
export async function shrinkPicture({ file, out, max = 2576 }) {
  let canvas; try { canvas = await import('@napi-rs/canvas'); } catch (e) { return { error: 'canvas', detail: String(e?.message || e).slice(0, 300) }; }
  const img = await canvas.loadImage(await fs.promises.readFile(file)), k = Math.min(1, max / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
  const c = canvas.createCanvas(w, h), ctx = c.getContext('2d'); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
  await fs.promises.writeFile(out, c.toBuffer('image/jpeg', 88), { mode: 0o600 });
  return { file: out, mime: 'image/jpeg', w, h };
}

// Started as a program: one job on standard input, one result on standard output.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // if the server runs out of memory while this draws, this program is the one the system stops, not the platform
  try { fs.writeFileSync('/proc/self/oom_score_adj', '1000'); } catch { /* not Linux, or not allowed */ }
  let text = ''; process.stdin.setEncoding('utf8'); for await (const c of process.stdin) text += c;
  let out; try { const job = JSON.parse(text); out = job.shrink ? await shrinkPicture(job.shrink) : await renderSheet(job); } catch (e) { out = { error: 'failed', detail: String(e?.message || e).slice(0, 300) }; }
  process.stdout.write('\n' + JSON.stringify(out) + '\n', () => process.exit(0));
}
