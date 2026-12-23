// Reading the Price Calculator's rates from the estimating sheet workbook (Estimating vX.X.xlsx in SharePoint), the only pricing
// authority. Each rate is found by the label written next to it, so a new version of the sheet with new prices is read as it is.
// Nothing is built in: a rate that cannot be found is reported as missing and its lines are left unpriced and flagged.
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
// The first number written in a cell: "$1,500/Day" → 1500, ".80/sq ft" → 0.8, "0.1" → 0.1, "10%" → 10. Null when there is none.
export const num = (text) => { const m = norm(text).replace(/(\d),(?=\d{3}\b)/g, '$1').match(/-?(?:\d+\.?\d*|\.\d+)/); return m ? Number(m[0]) : null; };
// A percentage written either way ("10%" or 0.1) as a fraction.
export const frac = (x) => (x === null || x === undefined ? null : x > 1 ? x / 100 : x);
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
      const o = {}; cols.forEach((label, c) => { if (c && label) o[label] = num(this.rows[r][c]); });
      if (!Object.values(o).some((v) => v !== null)) break;   // a label with no prices: the next section
      out[this.rows[r][0]] = o;
    }
    return out;
  }
}
export class Workbook {
  // sheets: [{ name, rows }] as xlsxGrid gives them
  constructor(sheets = [], name = '', modified = null) { this.sheets = sheets.map((s) => new Sheet(s.name, s.rows)); this.name = name; this.modified = modified; }
  // a sheet by name, ignoring case and spaces ("Metal Framing", "metal framing ")
  sheet(name) { const n = norm(name).toLowerCase(); return this.sheets.find((s) => s.name.toLowerCase() === n) || this.sheets.find((s) => s.name.toLowerCase().startsWith(n)) || null; }
  // "v2.3" from the file name
  get version() { return (this.name.match(/\bv\s?\d+(?:\.\d+)*/i) || [])[0]?.replace(/\s/g, '') || null; }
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
export const right2 = (sheet, ...labels) => on(sheet, (s) => num(s.right(s.right(s.findAfter(labels)))?.text));
