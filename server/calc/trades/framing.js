// Framing & Drywall, as the Metal Framing and Drywall tabs of the estimating sheet price it. One trade on the proposal, priced in two
// parts. Each wall type: studs by count and the stud length bought (the next size up), track in 10' pieces (slip track on top when the
// wall goes to deck), labor per LF by height, and the board on each side. Then the GWB ceiling, soffits (priced as partitions),
// blocking, headers, insulation, shaftwall, screws, the bridging allowance, the lift by wall height and framing total, the extra 10%
// material and the procurement add-on on framing and on drywall, firestopping and patch and repair.
import { below, belowPct, right, right2, inRow, inRowPct, num, pct, grab } from '../sheet.js';
import { line, pctLine, sum, n0, fmt, per, known } from '../common.js';

const F = 'Metal Framing', D = 'Drywall';
const STUD_LENGTHS = [8, 10, 12, 14, 16, 18, 20, 24, 25, 30];
export const SIZES = ['7/8" Hat Ch.', '1-5/8"', '2-1/2"', '3-5/8"', '6"', '8"', '10"'];
export const BOARDS = ['5/8"', '1/2"', '1/4"', 'Impact 5/8"', 'Specialty 5/8"', 'Specialty 1/2"', 'Cement board 1/2"', 'Cement board 5/8"', 'None'];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const studLength = (h, above) => STUD_LENGTHS.find((L) => (above ? L > h : L >= h)) ?? null;
// a grid's value by gauge and size: { '18': { '3-5/8"': 2.56 } }, matching the size label loosely ('3-5/8"' and '3-5/8" ')
const pick = (grid, gauge, size) => { const g = grid?.[String(gauge)]; if (!g) return null; const k = Object.keys(g).find((c) => c.replace(/\s/g, '').toLowerCase().startsWith(size.replace(/\s/g, '').toLowerCase().replace(/"$/, ''))); return k ? g[k] : null; };
const grid = (sheet, label, header) => (wb) => { const s = wb.sheet(sheet); if (!s) return null; const at = s.find(label); return at ? s.table(at.r, header) : null; };
// the board rows of the Drywall tab: { '5/8"': { '4x12': { price, sf } } }
const boards = (wb) => {
  const s = wb.sheet(D); if (!s) return null; const h = s.find(/^4x8$/i); if (!h) return null;
  const sizes = s.rows[h.r].slice(h.c, h.c + 3), out = {};
  for (const t of ['1/4"', '1/2"', '5/8"']) { const at = s.find(new RegExp(`^${esc(t)}$`), { from: h.r + 1, col: 0 }); if (!at) continue; out[t] = {}; sizes.forEach((sz, i) => { out[t][sz] = { price: num(s.cell(at.r, h.c + i)), sf: num(s.cell(at.r, h.c + 3 + i)) }; }); }
  const imp = s.find(/^impact-resistant/i);
  if (imp) { const at = s.find(/^5\/8"$/, { from: imp.r + 1, col: 0 }); if (at) { out.impact = {}; sizes.forEach((sz, i) => { out.impact[sz] = { price: num(s.cell(at.r, h.c + i)), sf: out['5/8"']?.[sz]?.sf ?? null }; }); } }
  const cb = s.find(/^cement board$/i);
  if (cb) for (const t of ['1/2"', '5/8"']) { const at = s.find(new RegExp(`^${esc(t)}$`), { from: cb.r + 1, col: 0 }); if (at) out[`cement ${t}`] = { '4x8': { price: num(s.right({ ...at })?.text), sf: num(s.right(s.right({ ...at }))?.text) } }; }
  return out;
};
const plywood = (wb) => { const s = wb.sheet(F); if (!s) return null; const h = s.find(/^plywood material per sheet/i); if (!h) return null; const out = {}; for (const t of ['1/2"', '5/8"', '3/4"']) { const at = s.find(new RegExp(`^${esc(t)}$`), { from: h.r + 1, col: 0 }); if (at && at.r <= h.r + 4) out[t] = { mat: num(s.cell(at.r, 1)), hang: num(s.cell(at.r, 2)) }; } return out; };
const liftRule = (wb) => { const s = wb.sheet(F); if (!s) return null; const t = s.rowText(s.find(/^by wall height/i)); return t ? { height: grab(t, />\s*(\d+(?:\.\d+)?)\s*['’]/), limit: grab(t, /<\s*\$\s?([\d,]+)/), low: grab(t, /<\s*\$\s?[\d,]+\s*=\s*\$\s?([\d,]+)/), high: grab(t, /≥\s*\$\s?[\d,]+\s*=\s*\$\s?([\d,]+)/) } : null; };
const isObj = (o) => (o && typeof o === 'object' && Object.keys(o).length ? 1 : null);

export default {
  key: 'framing', title: 'FRAMING & DRYWALL', matches: /fram|drywall|gyp/i, sheet: `${F} and ${D}`, overhead: true,
  inputs: [
    { key: 'walls', type: 'rows', label: 'Wall types (from the partition schedule)', takeoff: 'lf', words: /wall|partition|type|furr/i, columns: [
      { key: 'tag', type: 'text', label: 'Tag' }, { key: 'lf', type: 'number', unit: 'LF', label: 'Length' }, { key: 'height', type: 'number', unit: 'ft', label: 'Height' },
      { key: 'top', type: 'select', label: 'Goes to', options: ['Deck', 'Ceiling', 'Free-standing'], default: 'Deck' },
      { key: 'gauge', type: 'select', label: 'Gauge', options: ['20', '18'], default: '20' }, { key: 'size', type: 'select', label: 'Stud', options: SIZES, default: '3-5/8"' },
      { key: 'oc', type: 'select', label: 'Spacing', options: ['16', '24'], default: '16' }, { key: 'openings', type: 'number', label: 'Openings' }, { key: 'corners', type: 'number', label: 'Corners & ends' },
      { key: 'sides', type: 'select', label: 'Board sides', options: ['2', '1', '0'], default: '2' }, { key: 'board', type: 'select', label: 'Board', options: BOARDS, default: '5/8"' },
      { key: 'finish', type: 'select', label: 'Finish', options: ['Level 4', 'Level 5', 'None'], default: 'Level 4' } ] },
    { key: 'ceilingSf', type: 'number', unit: 'SF', label: 'New GWB ceiling', takeoff: true, words: /gwb ceil|gyp.*ceil|drywall ceil|hard ?lid/i, help: 'Framing at the sheet rate, plus the board, hang and ceiling finish.' },
    { key: 'soffits', type: 'rows', label: 'Soffits (priced as partitions: height = rise + run)', takeoff: 'lf', words: /soffit|bulkhead/i, columns: [
      { key: 'tag', type: 'text', label: 'Tag' }, { key: 'lf', type: 'number', unit: 'LF', label: 'Length' }, { key: 'rise', type: 'number', unit: 'ft', label: 'Rise' }, { key: 'run', type: 'number', unit: 'ft', label: 'Run' } ] },
    { key: 'boxHeaders', type: 'number', unit: 'EA', label: 'Box headers (when the plans call for them, or double doors)', takeoff: true, words: /header/i },
    { key: 'flatStockLf', type: 'number', unit: 'LF', label: 'Flat stock blocking', takeoff: true, words: /flat ?stock/i },
    { key: 'singleRR', type: 'number', unit: 'EA', label: 'Single-user restrooms (2 sheets of blocking each)' },
    { key: 'multiRR', type: 'number', unit: 'EA', label: 'Multi-user restrooms (4 sheets of blocking each)' },
    { key: 'plySheets', type: 'number', unit: 'sheets', label: 'Other blocking sheets', takeoff: true, words: /plywood|blocking/i },
    { key: 'plyThickness', type: 'select', label: 'Blocking plywood', options: ['5/8"', '1/2"', '3/4"'], default: '5/8"' },
    { key: 'insulationSf', type: 'number', unit: 'SF', label: 'Batt insulation (wall area)', takeoff: true, words: /insul|batt|sound/i },
    { key: 'rigidSf', type: 'number', unit: 'SF', label: 'R-5 1" rigid insulation', takeoff: true, words: /rigid/i },
    { key: 'shaftStudLf', type: 'number', unit: 'LF', label: 'Shaftwall CH stud', takeoff: true, words: /\bch\b|shaft/i },
    { key: 'shaftRunnerLf', type: 'number', unit: 'LF', label: 'Shaftwall J-runner', takeoff: true, words: /j-?runner/i },
    { key: 'shaftGauge', type: 'select', label: 'Shaftwall gauge', options: ['20', '18'], default: '20' },
    { key: 'linerSf', type: 'number', unit: 'SF', label: 'Liner panel (1" shaftliner)', takeoff: true, words: /liner|shaftliner/i },
    { key: 'linerRate', type: 'number', unit: '$/SF', label: 'Liner panel material, live price', help: 'The sheet says to get a live price.' },
    { key: 'level1Sf', type: 'number', unit: 'SF', label: 'Level 1 finish above ACT (tape and mud only)', help: 'The sheet has no rate yet: it is flagged.' },
    { key: 'firestopWalls', type: 'number', unit: 'EA', label: '1-hour rated walls listed on the plans (firestopping)' },
    { key: 'bridging', type: 'check', label: 'Bridging allowance', default: true, help: 'The sheet always includes it as an allowance; untick to leave it out.' },
    { key: 'patch', type: 'check', label: 'Patch and repair allowance' },
  ],
  rates: [
    { key: 'studs', label: 'Metal stud prices (Metal Studs grid)', read: (wb) => isObj(grid(F, /^metal studs$/i)(wb)) && grid(F, /^metal studs$/i)(wb) },
    { key: 'track', label: 'Metal track prices (Metal Track grid)', read: (wb) => isObj(grid(F, /^metal track$/i)(wb)) && grid(F, /^metal track$/i)(wb) },
    { key: 'slip', label: 'Slip track prices (Slip Track grid)', read: (wb) => isObj(grid(F, /^slip track$/i)(wb)) && grid(F, /^slip track$/i)(wb) },
    { key: 'flat', label: 'Flat stock per LF', read: (wb) => { const g = grid(F, /^flat stock$/i)(wb); return (g && Object.values(g['20'] || {})[0]) ?? null; } },
    { key: 'screws', label: 'Framing screws per box', read: right(F, /1 box per \d+ lf of framing/i) },
    { key: 'screwLf', label: 'Framing LF per box of screws', read: (wb) => grab(wb.sheet(F)?.find(/1 box per \d+ lf of framing/i)?.text, /per\s*(\d+)\s*lf/i) },
    { key: 'ply', label: 'Plywood per sheet and to hang', read: (wb) => isObj(plywood(wb)) && plywood(wb) },
    { key: 'frt', label: 'Fire-rated plywood add (%)', read: (wb) => pct(grab(wb.sheet(F)?.rowText(wb.sheet(F)?.find(/^plywood material per sheet/i)), /\+\s*(\d+(?:\.\d+)?)\s*%/)) },
    { key: 'laborLow', label: 'Framing labor per LF, walls 14 ft or under', read: right(F, /^1-5\/8" thru 3-5\/8"/i) },
    { key: 'laborHigh', label: 'Framing labor per LF, walls over 14 ft or to deck', read: right2(F, /^1-5\/8" thru 3-5\/8"/i) },
    { key: 'laborLowWide', label: 'Framing labor per LF, 6" to 10", 14 ft or under', read: right(F, /^6" thru 10"/i) },
    { key: 'laborHighWide', label: 'Framing labor per LF, 6" to 10", over 14 ft', read: right2(F, /^6" thru 10"/i) },
    { key: 'laborHeight', label: 'Framing labor height break (ft)', read: (wb) => grab(wb.sheet(F)?.rowText(wb.sheet(F)?.find(/^framing stud size$/i)), /≤\s*(\d+)/) },
    { key: 'lift', label: 'Framing lift rule (height, framing total, prices)', read: (wb) => { const l = liftRule(wb); return l && Object.values(l).every((v) => v !== null) ? l : null; } },
    { key: 'procure', label: 'Material procurement add-on, framing (%)', read: belowPct(F, /^material procurement add on$/i) },
    { key: 'boxHeader', label: 'Box header each', read: below(F, /^box headers$/i) },
    { key: 'ceiling', label: 'GWB ceiling framing per SF', read: below(F, /^gwb ceiling$/i) },
    { key: 'insulation', label: 'Insulation per SF', read: below(F, /^insulation$/i) },
    { key: 'rigid', label: 'R-5 rigid insulation per SF', read: below(F, /^r-5\b.*rigid/i) },
    { key: 'shaft', label: 'Shaftwall CH stud and J-runner prices', read: (wb) => isObj(grid(F, /^shaftwall/i, /^shaftwall/i)(wb)) && grid(F, /^shaftwall/i, /^shaftwall/i)(wb) },
    { key: 'patch', label: 'Patch and repair allowance', read: inRow(F, /patch and repair allowance/i, /\$\s?([\d,]+)/) },
    { key: 'firestop', label: 'Firestopping per 1-hour wall', read: inRow(F, /fire rated wall.*firestopping/i, /add\s*\$\s?([\d,]+)\s*for firestopping/i) },
    { key: 'buffer', label: 'Extra material (%)', read: inRowPct(F, /buffer of \d+(?:\.\d+)?%/i, /(\d+(?:\.\d+)?)\s*%/) },
    { key: 'boards', label: 'Drywall board prices (Drywall grid)', read: (wb) => isObj(boards(wb)) && boards(wb) },
    { key: 'mud', label: 'Joint compound per bucket', read: right(D, /^3\.5 gal$/i) },
    { key: 'mudSf', label: 'Joint compound SF per bucket', read: right2(D, /^3\.5 gal$/i) },
    { key: 'tape', label: 'Joint tape per roll', read: right(D, /^\d+ ft roll$/i) },
    { key: 'tapeLf', label: 'Joint tape LF per roll', read: (wb) => num(wb.sheet(D)?.find(/^\d+ ft roll$/i)?.text) },
    { key: 'tapePerSheet', label: 'Joint tape LF per sheet', read: inRow(D, /^\d+ ft roll$/i, /(\d+)\s*LF of tape per/i) },
    { key: 'beads', label: 'Corner beads per box', read: right(D, /^1 box\s*\/\s*\d+\s*ln ft/i) },
    { key: 'beadLf', label: 'Framing LF per box of corner beads', read: (wb) => grab(wb.sheet(D)?.find(/^1 box\s*\/\s*\d+\s*ln ft/i)?.text, /\/\s*(\d+)/) },
    { key: 'dwScrews', label: 'Drywall screws per box', read: right(D, /^drywall\s*\W\s*1 box per/i) },
    { key: 'dwScrewLf', label: 'Drywall LF per box of screws', read: (wb) => grab(wb.sheet(D)?.find(/^drywall\s*\W\s*1 box per/i)?.text, /per\s*(\d+)\s*lf/i) },
    { key: 'hang', label: 'Drywall hang per SF', read: right(D, /^labor$/i, /^drywall$/i, /^hang$/i) },
    { key: 'l4', label: 'Finish Level 4 per SF', read: right(D, /^level 4$/i) },
    { key: 'l5', label: 'Finish Level 5 per SF', read: right(D, /^level 5$/i) },
    { key: 'ceilingFinish', label: 'Ceiling finish per SF', read: right(D, /^ceiling$/i) },
    { key: 'procureDw', label: 'Material procurement add-on, drywall (%)', read: belowPct(D, /^material procurement add on$/i) },
    { key: 'cementHang', label: 'Cement board hang per SF', read: right(D, /^cement board price to hang$/i) },
    { key: 'linerHang', label: 'Liner panel hang per SF', read: right(D, /^liner panel/i, /^hang$/i) },
    { key: 'impactHang', label: 'Impact board hang per SF', read: right(D, /^impact-resistant/i, /^hang$/i) },
    { key: 'impactFinish', label: 'Impact board finish per SF', read: right(D, /^impact-resistant/i, /^finish$/i) },
    { key: 'specialty', label: 'Specialty board add (%)', read: (wb) => { const s = wb.sheet(D); return s ? pct(grab(s.below(s.find(/^specialty boards/i))?.text, /\+\s*(\d+(?:\.\d+)?)\s*%/)) : null; } },
  ],
  price(x, r, { flag, where }) {
    const fs = `${where}: ${F}`, ds = `${where}: ${D}`;
    const fm = [], fl = [], dm = [], dl = [], extra = [];   // framing material, framing labor, drywall material, drywall labor, extras
    let framingLf = 0, boardLf = 0, tall = false; const board = {}; const addBoard = (kind, sf) => { if (sf > 0) board[kind] = (board[kind] || 0) + sf; };
    const stud358 = pick(r.studs, 20, '3-5/8"');
    const wall = (w, label, { soffit = false } = {}) => {
      const lf = n0(w.lf), h = soffit ? n0(w.rise) + n0(w.run) : n0(w.height); if (!lf) return;
      if (!h) { flag(`${label}: ${soffit ? 'rise and run' : 'height'} not entered, so it is not priced.`); return; }
      const top = soffit ? 'Free-standing' : w.top || 'Deck', gauge = soffit ? '20' : w.gauge || '20', size = soffit ? '3-5/8"' : w.size || '3-5/8"', oc = soffit ? 16 : Number(w.oc) || 16;
      // the lift goes by wall height (a soffit's rise + run is the board's width, not a height); no lift rule on the sheet: the lift line is left unpriced
      framingLf += lf; if (!soffit && (!r.lift || h > r.lift.height)) tall = true;
      const len = studLength(h, top === 'Ceiling'); if (!len) { flag(`${label}: ${fmt(h)} ft is taller than the longest stud (30 ft).`); return; }
      const studs = Math.ceil(r2x(lf * 12 / oc)) + 1 + 2 * n0(w.openings) + n0(w.corners);
      fm.push(line('Material', `${label}: studs ${gauge}ga ${size}, ${studs} × ${len}' (${fmt(lf)} LF at ${oc}" OC + 1${n0(w.openings) ? `, + 2 × ${fmt(n0(w.openings))} openings` : ''}${n0(w.corners) ? `, + ${fmt(n0(w.corners))} corners/ends` : ''})`, studs * len, 'LF', pick(r.studs, gauge, size), fs));
      const pieces = (n) => Math.ceil(r2x(n / 10)) * 10, hat = /^7\/8"/.test(size);   // hat channel takes no track (the sheet's track grid says so)
      if (hat) { /* no track */ } else if (top === 'Deck') {
        fm.push(line('Material', `${label}: bottom track ${gauge}ga ${size}, ${pieces(lf) / 10} × 10'`, pieces(lf), 'LF', pick(r.track, gauge, size), fs));
        const slip = pick(r.slip, gauge, size); if (slip === null) flag(`${label}: the sheet has no slip track price for ${gauge}ga ${size}.`);
        fm.push(line('Material', `${label}: slip track at the deck ${gauge}ga ${size}, ${pieces(lf) / 10} × 10'`, pieces(lf), 'LF', slip, fs));
      } else fm.push(line('Material', `${label}: top and bottom track ${gauge}ga ${size}, ${pieces(2 * lf) / 10} × 10'`, pieces(2 * lf), 'LF', pick(r.track, gauge, size), fs));
      if (x.bridging !== false && !soffit) fm.push(line('Material', `${label}: bridging allowance (${fmt(h)} ft ÷ 4 × ${fmt(lf)} LF at the 20ga 3-5/8" stud price)`, (h / 4) * lf, 'LF', stud358, fs));
      if (top === 'Free-standing') fm.push(line('Material', `${label}: bracing (${fmt(lf)} LF ÷ 4 × 5 ft at the 20ga 3-5/8" stud price)`, (lf / 4) * 5, 'LF', stud358, fs));
      const wide = /^(6|8|10)"/.test(size), highLabor = soffit || top === 'Deck' || (r.laborHeight === null ? null : h > r.laborHeight);   // null: the height break is not on the sheet
      fl.push(line('Labor', `${label}: framing ${fmt(lf)} LF, ${soffit ? 'soffit' : `${fmt(h)} ft${top === 'Deck' ? ' to deck' : ''}`}`, lf, 'LF', highLabor === null ? null : highLabor ? (wide ? r.laborHighWide : r.laborHigh) : (wide ? r.laborLowWide : r.laborLow), fs));
      const sides = soffit ? 1 : Number(w.sides ?? 2), kind = soffit ? '5/8"' : w.board || '5/8"';
      if (sides > 0 && kind !== 'None') { const sf = lf * h * sides; boardLf += lf; addBoard(kind, sf); addBoard(`finish:${soffit ? 'Level 4' : w.finish || 'Level 4'}:${kind}`, sf); }
    };
    (x.walls || []).forEach((w, i) => wall(w, w.tag ? `Wall ${String(w.tag).slice(0, 40)}` : `Wall type ${i + 1}`));
    (x.soffits || []).forEach((w, i) => wall(w, w.tag ? `Soffit ${String(w.tag).slice(0, 40)}` : `Soffit ${i + 1}`, { soffit: true }));
    const ceilingSf = n0(x.ceilingSf);
    if (ceilingSf) { fl.push(line('Labor', 'GWB ceiling framing (framing only)', ceilingSf, 'SF', r.ceiling, fs)); addBoard('5/8"', ceilingSf); addBoard('finish:Ceiling:5/8"', ceilingSf); }
    if (framingLf) fm.push(line('Material', `Framing screws: ${fmt(framingLf)} LF ÷ ${known(r.screwLf)} LF per box, rounded up`, per(framingLf, r.screwLf), 'box', r.screws, fs));
    if (n0(x.boxHeaders)) fm.push(line('Material', 'Box headers', n0(x.boxHeaders), 'EA', r.boxHeader, fs));
    if (n0(x.flatStockLf)) fm.push(line('Material', 'Flat stock blocking', n0(x.flatStockLf), 'LF', r.flat, fs));
    const sheets = 2 * n0(x.singleRR) + 4 * n0(x.multiRR) + n0(x.plySheets);
    if (sheets) {
      const t = x.plyThickness || '5/8"', p = r.ply?.[t];
      const what = [n0(x.singleRR) && `${fmt(n0(x.singleRR))} single-user RR × 2`, n0(x.multiRR) && `${fmt(n0(x.multiRR))} multi-user RR × 4`, n0(x.plySheets) && `${fmt(n0(x.plySheets))} other`].filter(Boolean).join(', ');
      fm.push(line('Material', `Fire-rated plywood blocking ${t} 4x8 (${what}), sheet price + ${r.frt === null ? '?' : fmt(r.frt * 100)}% fire-rated`, sheets, 'sheet', p?.mat == null || r.frt === null ? null : Math.round(p.mat * (1 + r.frt) * 100) / 100, fs));
      fl.push(line('Labor', `Hang plywood blocking ${t}`, sheets, 'sheet', p?.hang ?? null, fs));
    }
    if (n0(x.insulationSf)) fl.push(line('Labor', 'Insulation, material and labor', n0(x.insulationSf), 'SF', r.insulation, fs));
    if (n0(x.rigidSf)) fl.push(line('Labor', 'R-5 1" rigid insulation, material and labor', n0(x.rigidSf), 'SF', r.rigid, fs));
    const sg = `${x.shaftGauge || '20'}ga`;
    if (n0(x.shaftStudLf)) fm.push(line('Material', `Shaftwall CH stud ${sg}`, n0(x.shaftStudLf), 'LF', r.shaft?.[sg]?.['CH Stud'] ?? null, fs));
    if (n0(x.shaftRunnerLf)) fm.push(line('Material', `Shaftwall J-runner ${sg}`, n0(x.shaftRunnerLf), 'LF', r.shaft?.[sg]?.['J-Runner'] ?? null, fs));
    // the board, by kind: sheets of 4x12 (cement board 4x8), finishing materials, hang and finish
    let finishedSf = 0, sheetsAll = 0, tapeUnknown = false;
    for (const [kind, sf] of Object.entries(board).filter(([k]) => !k.startsWith('finish:'))) {
      const cement = kind.startsWith('Cement'), impact = kind.startsWith('Impact'), special = kind.startsWith('Specialty');
      const t = (kind.match(/\d\/\d"/) || ['5/8"'])[0], row = cement ? r.boards?.[`cement ${t}`]?.['4x8'] : impact ? r.boards?.impact?.['4x12'] : r.boards?.[t]?.['4x12'];
      const cover = row?.sf || null, n = per(sf, cover); if (!cement) { finishedSf += sf; sheetsAll += n ?? 0; if (n === null) tapeUnknown = true; }   // cement board is not taped or finished
      const price = row?.price == null ? null : special ? (r.specialty === null ? null : Math.round(row.price * (1 + r.specialty) * 100) / 100) : row.price;
      dm.push(line('Material', `${kind} board ${cement ? '4x8' : '4x12'}: ${fmt(sf)} SF ÷ ${known(cover)} SF per sheet, rounded up${special ? `, standard price + ${r.specialty === null ? '?' : fmt(r.specialty * 100)}%` : ''}`, n, 'sheet', price, ds));
      dl.push(line('Labor', `Hang ${kind} board`, sf, 'SF', cement ? r.cementHang : impact ? r.impactHang : r.hang, ds));
    }
    for (const [k, sf] of Object.entries(board).filter(([k]) => k.startsWith('finish:'))) {
      const [, level, kind] = k.split(':'); if (level === 'None' || kind.startsWith('Cement')) continue;
      const rate = level === 'Ceiling' ? r.ceilingFinish : kind.startsWith('Impact') ? r.impactFinish : level === 'Level 5' ? r.l5 : r.l4;
      dl.push(line('Labor', `Finish ${level === 'Ceiling' ? 'ceiling' : level}${kind.startsWith('Impact') ? ' (impact board)' : ''}`, sf, 'SF', rate, ds));
    }
    if (finishedSf) {
      dm.push(line('Material', `Joint compound: ${fmt(finishedSf)} SF ÷ ${known(r.mudSf)} SF per bucket, rounded up`, per(finishedSf, r.mudSf), 'bucket', r.mud, ds));
      dm.push(line('Material', `Joint tape: ${tapeUnknown ? '?' : fmt(sheetsAll)} sheets × ${known(r.tapePerSheet)} LF ÷ ${known(r.tapeLf)} LF per roll, rounded up`, tapeUnknown || !r.tapePerSheet ? null : per(sheetsAll * r.tapePerSheet, r.tapeLf), 'roll', r.tape, ds));
    }
    if (boardLf) {
      dm.push(line('Material', `Corner beads: ${fmt(boardLf)} LF ÷ ${known(r.beadLf)} LF per box, rounded up`, per(boardLf, r.beadLf), 'box', r.beads, ds));
      dm.push(line('Material', `Drywall screws: ${fmt(boardLf)} LF ÷ ${known(r.dwScrewLf)} LF per box, rounded up`, per(boardLf, r.dwScrewLf), 'box', r.dwScrews, ds));
    }
    if (n0(x.linerSf)) { dl.push(line('Labor', 'Hang liner panel (1" shaftliner)', n0(x.linerSf), 'SF', r.linerHang, ds)); if (!n0(x.linerRate)) flag('Liner panel material needs a live price.'); dm.push(line('Material', 'Liner panel material (live price)', n0(x.linerSf), 'SF', n0(x.linerRate) || null, 'Live price entered by the estimator')); }
    if (n0(x.level1Sf)) { flag('Level 1 finish above ACT: the estimating sheet has no rate for it yet.'); dl.push(line('Labor', 'Level 1 finish above ACT (tape and mud only): no rate on the sheet', n0(x.level1Sf), 'SF', null, ds)); }
    // the lift goes by wall height and the framing total; then the extra material and procurement add-ons, each on its own line
    const framingTotal = sum([...fm, ...fl]);
    if (tall) { const l = r.lift; extra.push(line('Extras', l ? `Lift: walls over ${fmt(l.height)} ft, framing ${framingTotal < l.limit ? 'under' : 'at or over'} $${fmt(l.limit, 0)}` : 'Lift (the sheet rule was not found)', 1, 'EA', l ? (framingTotal < l.limit ? l.low : l.high) : null, fs)); }
    const fMat = sum(fm), dMat = sum(dm);
    // procurement is on the material and the extra material, so it is not priced when the extra material's % is not on the sheet
    const onBoth = (m) => (r.buffer === null ? m : m * (1 + r.buffer)), procureRate = (p) => (r.buffer === null ? null : p);
    if (fMat) { extra.push(pctLine('Extras', 'Extra framing material', fMat, r.buffer, fs)); extra.push(pctLine('Extras', 'Material procurement, framing (on material and extra material)', onBoth(fMat), procureRate(r.procure), fs)); }
    if (dMat) { extra.push(pctLine('Extras', 'Extra drywall material', dMat, r.buffer, ds)); extra.push(pctLine('Extras', 'Material procurement, drywall (on material and extra material)', onBoth(dMat), procureRate(r.procureDw), ds)); }
    if (n0(x.firestopWalls)) extra.push(line('Extras', 'Firestopping, 1-hour rated walls listed on the plans', n0(x.firestopWalls), 'EA', r.firestop, fs));
    if (x.patch) extra.push(line('Extras', 'Patch and repair allowance', 1, 'EA', r.patch, fs));
    return [...fm, ...dm, ...fl, ...dl, ...extra];
  },
};
const r2x = (n) => Math.round(n * 100) / 100;
