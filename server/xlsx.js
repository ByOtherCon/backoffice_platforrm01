// Reading Excel files without a library: the cells of every sheet, in place (row by row, each cell in its own column), and the same as text.
// Used for the estimating sheet in SharePoint (the AI reads it as text; the Price Calculator reads its rates from the cells) and for
// PlanSwift takeoffs.
import JSZip from 'jszip';
import path from 'node:path';
import { HttpError } from './http.js';

export const unx = (x) => String(x).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
export const tOf = (x) => unx([...x.matchAll(/<(?:w:)?t(?:\s[^>]*)?>([^<]*)<\/(?:w:)?t>/g)].map((m) => m[1]).join(''));
// One file out of a zip (an Excel or Word file is a zip) as text, counted while it is unpacked. A file can be small as sent and unpack
// into far more than the server's memory; the size written in the zip cannot be trusted, so the bytes that really come out are counted
// and the read stops at the limit. room: { left } shared by every part read from one file.
export const MAX_UNPACKED = 40 * 1024 * 1024;
const TOO_MUCH = 'That file has more in it than can be read in one go. Save a copy with only the sheets or pages that are needed.';
export function zipText(zip, name, room = { left: MAX_UNPACKED }) {
  const f = zip.file(name); if (!f) return Promise.resolve(undefined);
  return new Promise((resolve, reject) => {
    const parts = [], s = f.nodeStream('nodebuffer');
    s.on('data', (c) => { room.left -= c.length; if (room.left < 0) { s.destroy(); reject(new HttpError(400, TOO_MUCH)); } else parts.push(c); });
    s.on('error', () => reject(new HttpError(400, 'That file could not be read.'))); s.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
  });
}
const colIndex = (ref) => { if (!ref) return null; let n = 0; for (const ch of ref) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
// Every sheet: { name, rows }, each row an array of cell texts by column (missing cells are ''). A number is its stored value.
export async function xlsxGrid(bytes) {
  let zip; try { zip = await JSZip.loadAsync(bytes); } catch { throw new HttpError(400, 'That Excel file could not be read.'); }
  // shared strings, an empty one written <si/> included (it keeps its place in the list)
  const room = { left: MAX_UNPACKED };
  const ss = await zipText(zip, 'xl/sharedStrings.xml', room), strings = ss ? [...ss.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => tOf(m[1] || '')) : [];
  // each tab's own worksheet file, through the workbook's links (a chart sheet has no worksheet and is skipped); files by number when there are no links
  const wbx = (await zipText(zip, 'xl/workbook.xml', room)) || '', rels = (await zipText(zip, 'xl/_rels/workbook.xml.rels', room)) || '';
  const target = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [(m[0].match(/\bId="([^"]+)"/) || [])[1], (m[0].match(/\bTarget="([^"]+)"/) || [])[1]]).filter(([id, t]) => id && t));
  const files = (t) => { const f = t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, ''); return path.posix.normalize(f); };
  const tabs = [...wbx.matchAll(/<sheet\b[^>]*>/g)].map((m) => ({ name: unx((m[0].match(/\bname="([^"]*)"/) || [])[1] || ''), rid: (m[0].match(/\br:id="([^"]+)"/) || [])[1] }));
  let sheets;
  if (tabs.length && tabs.every((t) => t.rid && target.has(t.rid))) sheets = tabs.map((t) => ({ name: t.name, file: files(target.get(t.rid)) })).filter((t) => /^xl\/worksheets\//.test(t.file) && zip.file(t.file));
  else sheets = Object.keys(zip.files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => Number(a.match(/(\d+)\.xml$/)[1]) - Number(b.match(/(\d+)\.xml$/)[1])).map((file, k) => ({ name: tabs[k]?.name, file }));
  const out = [];
  for (const { name, file: n } of sheets) {
    const x = await zipText(zip, n, room), rows = [];
    for (const r of x.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const at = c[1], inner = c[2] || '', col = colIndex((at.match(/\br="([A-Z]+)/) || [])[1]), type = (at.match(/\bt="([^"]+)"/) || [])[1], v = (inner.match(/<v>([^<]*)<\/v>/) || [])[1];
        const val = type === 's' ? strings[Number(v)] ?? '' : type === 'inlineStr' ? tOf(inner) : v != null ? unx(v) : '';
        if (col !== null) cells[col] = val; else cells.push(val);
      }
      const line = Array.from(cells, (v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim()); if (line.some(Boolean)) rows.push(line);
    }
    out.push({ name: name || path.basename(n, '.xml'), rows });
  }
  return out;
}
// A spreadsheet (a PlanSwift export, the estimating sheet) as text: each sheet, each row with its cells separated by tabs.
export const gridText = (grid) => grid.filter((s) => s.rows.length).map((s) => `Sheet: ${s.name}\n${s.rows.map((r) => r.join('\t').replace(/\t+$/, '')).join('\n')}`).join('\n\n');
export async function xlsxText(bytes) { return gridText(await xlsxGrid(bytes)); }
