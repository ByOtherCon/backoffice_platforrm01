// Reading the Price Calculator's rates from the estimating sheet workbook (Estimating vX.X.xlsx in SharePoint), the only pricing
// authority. Each rate is found by the label written next to it, so a new version of the sheet with new prices is read as it is.
// Nothing is built in: a rate that cannot be found is reported as missing and its lines are left unpriced and flagged.
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
// The first number written in a cell: "$1,234/Day" → 1234, ".80/sq ft" → 0.8, "0.1" → 0.1, "10%" → 10. Null when there is none.
// Excel stores small numbers as "5.0000000000000003E-2", so an exponent is part of the number.
export const num = (text) => { const m = norm(text).replace(/(\d),(?=\d{3}\b)/g, '$1').match(/-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/); return m ? Number(m[0]) : null; };
// A percentage as a fraction. pct: a number written with a % sign ("1%" is 0.01, never 1). cellPct: a cell that says "10%" or holds
// 0.1 (a bare number is a fraction when it is 1 or less, as Excel stores a percent cell, and a percent when it is more).
export const pct = (x) => (x === null || x === undefined ? null : x / 100);
export const cellPct = (text) => { const n = num(text); if (n === null) return null; return /%/.test(String(text)) ? n / 100 : n > 1 ? n / 100 : n; };
// The number a pattern captures in a text ("$1,300" in "Add 1 month lift = $1,300"), or null.
export const grab = (text, re) => { const m = norm(text).match(re); return m ? num(m[1]) : null; };

export class Sheet {
  constructor(name, rows) { this.name = name; this.rows = rows.map((r) => Array.from(r, norm)); }
  // the first cell matching re at or after the given row (optionally only in one column); null when none
  find(re, { from = 0, col = null } = {}) {
    for (let r = Math.max(0, from); r < this.rows.length; r++) for (let c = 0; c < this.rows[r].length; c++) if ((col === null || c === col) && re.test(this.rows[r][c])) return { r, c, text: this.rows[r][c] };
    return null;
  }
  // a cell after a sequence of labels: findAfter([/^labor$/i, /^hang$/i]) is "Hang" in the Labor section
  findAfter(res) { let at = { r: -1 }; for (const re of res) { at = this.find(re, { from: at.r + 1 }); if (!at) return null; } return at; }
  // the next non-empty cell below a found cell (same column, within a few rows), to its right, or to its left
  below(at, within = 3) { if (!at) return null; for (let r = at.r + 1; r <= at.r + within && r < this.rows.length; r++) { const t = this.rows[r][at.c]; if (t) return { r, c: at.c, text: t }; } return null; }
  right(at) { if (!at) return null; const row = this.rows[at.r]; for (let c = at.c + 1; c < row.length; c++) if (row[c]) return { r: at.r, c, text: row[c] }; return null; }
  left(at) { if (!at) return null; const row = this.rows[at.r]; for (let c = at.c - 1; c >= 0; c--) if (row[c]) return { r: at.r, c, text: row[c] }; return null; }
  cell(r, c) { return this.rows[r]?.[c] ?? ''; }
  rowText(at) { return at ? this.rows[at.r].filter(Boolean).join(' ') : ''; }
  // a price grid: the first row at or after `from` whose first cell matches header gives the column labels; each row after it with a
  // first cell, up to a row without one, is { rowLabel: { columnLabel: number|null } }.
  table(from, header = /^gauge$/i) {
    if (from === null || from === undefined) return null;
    const h = this.find(header, { from, col: 0 }); if (!h) return null;
    const cols = this.rows[h.r], out = {};
    for (let r = h.r + 1; r < this.rows.length && this.rows[r][0]; r++) {
      // a label with nothing beside it (the next section's title) or a new grid's header ends the grid; a row of N/A is kept, with no prices
      if (!this.rows[r].slice(1).some(Boolean) || header.test(this.rows[r][0])) break;
      const o = {}; cols.forEach((label, c) => { if (c && label) o[label] = num(this.rows[r][c]); });
      out[this.rows[r][0]] = o;
    }
    return out;
  }
}
// The version in a file name: "v3.1" in "Estimating v3.1 - 12242026.xlsx", "Estimating_v3.1.xlsx" or "Estimating 3.1.xlsx" (a number with a
// dot when there is no v, so a date such as 12242026 is not taken for a version).
export const sheetVersion = (name) => { const s = String(name || '').replace(/\.[a-z0-9]+$/i, ''), m = s.match(/(?:^|[^a-z0-9])v\s?(\d+(?:\.\d+)*)/i) || s.match(/(?:^|[^\d.])(\d+(?:\.\d+)+)(?![\d.])/); return m ? 'v' + m[1] : null; };
// newest version first: by the version in the name, then by when the file was changed; files with no version last
const versionParts = (v) => (v ? v.slice(1).split('.').map(Number) : null);
export const newestFirst = (a, b) => { const x = versionParts(sheetVersion(a.name)), y = versionParts(sheetVersion(b.name));
  if (x && !y) return -1; if (y && !x) return 1;
  if (x && y) for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (y[i] ?? 0) - (x[i] ?? 0); if (d) return d; }
  return String(b.modified || '').localeCompare(String(a.modified || '')) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }); };
export class Workbook {
  // sheets: [{ name, rows }] as xlsxGrid gives them
  constructor(sheets = [], name = '', modified = null) { this.sheets = sheets.map((s) => new Sheet(s.name, s.rows)); this.name = name; this.modified = modified; }
  // a sheet by name, ignoring case and spaces ("Metal Framing", "metal framing ")
  sheet(name) { const n = norm(name).toLowerCase(); return this.sheets.find((s) => s.name.toLowerCase() === n) || this.sheets.find((s) => s.name.toLowerCase().startsWith(n)) || null; }
  // "v2.3" from the file name
  get version() { return sheetVersion(this.name); }
}

// Reads a list of rates: [{ key, label, read(wb) → number|object|null }] (an object for a price grid). Returns { v: { key: number|null }, missing: [{ key, label }] }.
export function readRates(wb, specs) {
  const v = {}, missing = [];
  for (const s of specs) {
    let x = null; try { x = wb ? s.read(wb) : null; } catch { x = null; }
    if (x === null || x === undefined || (typeof x === 'number' ? !Number.isFinite(x) : typeof x !== 'object')) { v[s.key] = null; missing.push({ key: s.key, label: s.label }); } else v[s.key] = x;
  }
  return { v, missing };
}
// Shorthands for rate specs, each (wb) → number|null:
// the number below a label (labels in order: a section, then the row), to its right, to its left, or captured from its row's text
const on = (sheet, f) => (wb) => { const s = wb.sheet(sheet); return s ? f(s) : null; };
export const below = (sheet, ...labels) => on(sheet, (s) => num(s.below(s.findAfter(labels))?.text));
export const right = (sheet, ...labels) => on(sheet, (s) => num(s.right(s.findAfter(labels))?.text));
export const left = (sheet, ...labels) => on(sheet, (s) => num(s.left(s.findAfter(labels))?.text));
export const inRow = (sheet, label, pattern) => on(sheet, (s) => grab(s.rowText(s.find(label)), pattern));
// the next cell to the right of the cell to the right of a label (the second value on a row: "Level 4 | .80 | …")
// the same, read as a percentage (a cell that says "10%", or 0.1)
export const belowPct = (sheet, ...labels) => on(sheet, (s) => cellPct(s.below(s.findAfter(labels))?.text));
export const rightPct = (sheet, ...labels) => on(sheet, (s) => cellPct(s.right(s.findAfter(labels))?.text));
export const leftPct = (sheet, ...labels) => on(sheet, (s) => cellPct(s.left(s.findAfter(labels))?.text));
// a number written with a % sign, captured from a row's text, as a fraction
export const inRowPct = (sheet, label, pattern) => (wb) => pct(inRow(sheet, label, pattern)(wb));
export const right2 = (sheet, ...labels) => on(sheet, (s) => num(s.right(s.right(s.findAfter(labels)))?.text));
// prices by size written in one row, e.g. '4" DWV $3.10/LF · 2" DWV $2.00/LF' with kind "DWV" → { '4"': 3.1, '2"': 2 }; sizes may be
// fractions or mixed ('3/4"', '1-1/2"', '1 1/2"'), and the inch mark may be ", ″, ” or "in". Null when the row or no size price is found.
// SIZE is a whole number, a fraction, or a whole number and a fraction joined by a hyphen or a space; never the tail of a longer number.
export const SIZE = String.raw`(?<![\d./$])\d+(?:\s*-\s*\d+\s*\/\s*\d+|\s+\d+\s*\/\s*\d+|\s*\/\s*\d+)?`;
// a size as a key: '1 1/2"', '1-1/2 in' and '1-1/2' are all '1-1/2"'; '3/4' is '3/4"'
export const sizeKey = (s) => { const t = String(s ?? '').trim().replace(/(\d)\s*-?\s+(?=\d+\s*\/)/, '$1-').replace(/\s+/g, ''), m = t.match(/^(\d+(?:-\d+\/\d+|\/\d+)?)(?:"|″|”|in\.?|inch(?:es)?)?$/i); return m ? `${m[1]}"` : null; };
export const sizesInRow = (sheet, label, kind) => on(sheet, (s) => {
  const re = new RegExp(`(${SIZE})\\s*(?:"|″|”|-?inch(?:es)?|in\\.?)\\s*${kind}\\s*\\$\\s?(\\d[\\d,]*(?:\\.\\d+)?)`, 'gi'), o = {};
  for (const m of s.rowText(s.find(label)).matchAll(re)) { const k = sizeKey(m[1]); if (k) o[k] = num(m[2]); }
  return Object.keys(o).length ? o : null;
});
