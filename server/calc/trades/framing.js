// Framing & Drywall, as the Metal Framing and Drywall tabs of the estimating sheet price it. One trade on the proposal, priced in two
// parts. Each wall type: studs by count and the stud length bought (the next size the sheet sells), track in 10' pieces (slip track on top
// when the wall goes to deck and the stud size has a slip track price; furring walls get standard track top and bottom), labor per LF by
// height, kickers to the deck on walls that stop short of it (the sheet's Kicker Calculator), and the board on each side: board and hang to
// 6" above the ceiling, finish to the ceiling only. Then the GWB ceiling (all-in when the sheet says so), soffits (priced as partitions),
// blocking, headers, insulation, shaftwall, screws, the bridging allowance (off unless the plans require it), the lift by wall height and
// month, firestopping, safing, patch and repair by job size, and the v3.0 lines (security mesh, CMU infill, light-track pockets and the
// rest). The extra 10% material and the procurement add-on were removed in v3.0, so they are not priced.
import { below, right, right2, inRow, num, pct, grab } from '../sheet.js';
import { line, n0, fmt, per, known } from '../common.js';

const F = 'Metal Framing', D = 'Drywall', OR = 'OVERALL RULES';
export const SIZES = ['7/8" Hat Ch.', '1-5/8"', '2-1/2"', '3-5/8"', '5-1/2"', '6"', '8"', '10"', '12"'];
export const GAUGES = ['20', '18', '25', '22', '16', '14', '12'];
export const BOARDS = ['5/8"', '1/2"', '1/4"', 'Impact 5/8"', 'Specialty 5/8"', 'Specialty 1/2"', 'Tile backer 5/8" (DensGlass/Dens-Shield)', 'Cement board 1/2"', 'Cement board 5/8"', 'None'];
export const BOARD_TO = ['Ceiling + 6"', 'Deck'];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const r2x = (n) => Math.round(n * 100) / 100;
// the next stud length the sheet sells (Rule 5): at or above the height, or above it for a wall that stops at a ceiling
const studLength = (h, above, lengths) => (lengths || []).find((L) => (above ? L > h : L >= h)) ?? null;
// a grid's row by gauge, matched as a number: the sheet may store the gauge as 20 or as 20.0 ('20', '20.0', '20ga')
const gk = (g, gauge) => (g ? Object.keys(g).find((k) => num(k) === Number(gauge)) : undefined);
// a size label matched loosely ('3-5/8"' and '3-5/8" ', '7/8" Hat Ch.')
const sizeIs = (col, size) => col.replace(/\s/g, '').toLowerCase().startsWith(size.replace(/\s/g, '').toLowerCase().replace(/"$/, ''));
// a grid's value by gauge and size: { '18.0': { '3-5/8"': 2.56 } }
const pick = (grid, gauge, size) => { const g = grid?.[gk(grid, gauge)]; if (!g) return null; const k = Object.keys(g).find((c) => sizeIs(c, size)); return k ? g[k] : null; };
const grid = (sheet, label, header) => (wb) => { const s = wb.sheet(sheet); if (!s) return null; const at = s.find(label); return at ? s.table(at.r, header) : null; };
const isObj = (o) => (o && typeof o === 'object' && Object.keys(o).length ? 1 : null);
const allOf = (o) => (Object.values(o).every((v) => v !== null && v !== undefined) ? o : null);
const rowOf = (sheet, label) => (wb) => { const s = wb.sheet(sheet); return s ? s.rowText(s.find(label)) : ''; };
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
// "MANDATORY for walls >12' ...: walls >12' = $1,000/month" → { height: 12, month: 1000 } (an example, not the sheet's price)
const liftRule = (wb) => { const s = wb.sheet(F); if (!s) return null; const t = s.rowText(s.find(/^mandatory for walls/i) || s.below(s.find(/^lifts$/i))); if (!t) return null;
  const height = grab(t, /walls?\s*>\s*(\d+(?:\.\d+)?)\s*['’]/i), month = grab(t, /=\s*\$\s?([\d,]+)\s*\/\s*mo(?:nth)?\b/i); return height !== null && month !== null ? { height, month } : null; };
// "Studs are sold 10', 12', ... 24'/25', 30' — round up" (v3.1), or "Studs are sold, in 10', 12', ... 24' or 25', 30', round up" (before)
const studLengths = (wb) => { const t = wb.sheet(F)?.find(/studs are sold/i)?.text, l = (t?.match(/studs are sold,?\s*(?:in\s*)?((?:\d+\s*['’]\s*(?:,|\/|or)?\s*)+)/i)?.[1].match(/\d+/g) || []).map(Number); return l.length ? l : null; };
// the Bracing Formula row and the Kicker Calculator: { labor: $ per kicker, angle: degrees off vertical, every: one kicker per so many ft,
// add: ft added to bend and attach, maxStud: the longest stud the calculator buys for a kicker }
const kickerRule = (wb) => { const t = rowOf(F, /^bracing formula$/i)(wb), m = rowOf(F, /^stud lf to buy$/i)(wb);
  return allOf({ labor: grab(t, /\$\s?(\d+(?:\.\d+)?)\s*per kicker/i), angle: grab(t, /cos\s*(\d+(?:\.\d+)?)\s*°/i), every: grab(t, /one every\s*(\d+(?:\.\d+)?)\s*['’]/i), add: grab(t, /°\s*\+\s*(\d+(?:\.\d+)?)\s*['’]/i), maxStud: grab(m, /over\s*(\d+)\s*['’]/i) }); };
// Rule 15: "≤4,000 SF $900 · 4,001–7,000 SF $1,200 · >7,000 SF $1,600" (an example) → [{ max, price }]; an older single fee is one tier
const patchTiers = (wb) => { const t = wb.sheet(F)?.find(/patch\s*(?:&|and)\s*repair/i)?.text; if (!t) return null;
  const tiers = [...t.matchAll(/(?:≤\s*([\d,]+)|[\d,]+\s*[–-]\s*([\d,]+)|>\s*([\d,]+))\s*SF\s*\$\s?([\d,]+)/gi)].map((m) => ({ max: m[1] ? num(m[1]) : m[2] ? num(m[2]) : Infinity, price: num(m[4]) }));
  if (tiers.length) return tiers; const flat = grab(t, /\$\s?([\d,]+)/); return flat === null ? null : [{ max: Infinity, price: flat }]; };
// "22/25ga → price at 20ga. 16/14/12ga → price at 18ga" → { 22: '20', 25: '20', 16: '18', 14: '18', 12: '18' }
const gaugeSubs = (wb) => { const o = {}; for (const m of rowOf(F, /^gauge substitutions/i)(wb).matchAll(/([\d/]+)\s*ga\s*(?:→|->)\s*price at\s*(\d+)\s*ga/gi)) for (const g of m[1].split('/')) o[g] = m[2]; return Object.keys(o).length ? o : null; };
// '5-1/2" studs/track (e.g. 550S162) → price at the 6" rate.' → { '5-1/2"': '6"' }
const sizeSubs = (wb) => { const m = (wb.sheet(F)?.find(/^\d+(?:-\d+\/\d+)?"\s*studs\b.*price at the/i)?.text || '').match(/^(\d+(?:-\d+\/\d+)?)"[^→]*(?:→|->)\s*price at the\s*(\d+(?:-\d+\/\d+)?)"/i); return m ? { [`${m[1]}"`]: `${m[2]}"` } : null; };
// Rule 7: "2 sheets single-user RR, 4 sheets multi-user RR" and "Millwork blocking: total SF ÷ 32 = sheets, + 2 sheets" (an example); the
// older wording starts "7. Fire rated plywood will be required for blocking" and says "2 sheets per restroom, for a single user restroom.
// For a Multiple user Restroom, use 4 Sheets per RR"
const RULE7 = /^\d+\.\s*(?:blocking|fire[\s-]?rated plywood)/i;
const rrSheets = (wb) => { const t = rowOf(F, RULE7)(wb);
  return allOf({ single: grab(t, /(\d+)\s*sheets?\s*single-user/i) ?? grab(t, /(\d+)\s*sheets?\s*per restroom,?\s*for a single[- ]user/i),
    multi: grab(t, /(\d+)\s*sheets?\s*multi-user/i) ?? grab(t, /multiple[- ]user restroom,?\s*use\s*(\d+)\s*sheets/i) }); };
const millwork = (wb) => { const m = rowOf(F, RULE7)(wb).match(/millwork blocking:?\s*total sf\s*(?:÷|\/)\s*(\d+)\s*=\s*sheets,?\s*\+\s*(\d+)/i); return m ? { div: Number(m[1]), add: Number(m[2]) } : null; };
const mesh = (wb) => { const t = rowOf(F, /^security mesh/i)(wb); return allOf({ install: grab(t, /install\s*\$\s?(\d+(?:\.\d+)?)/i), carton: grab(t, /clips\s*\$\s?([\d,]+(?:\.\d+)?)/i), perCarton: grab(t, /carton of\s*(\d+)/i) }); };
const mdf = (wb) => { const t = rowOf(F, /^mdf\b/i)(wb); return allOf({ mat: grab(t, /\$\s?(\d+(?:\.\d+)?)\s*\/\s*sheet/i), hang: grab(t, /\+\s*\$\s?(\d+(?:\.\d+)?)\s*\/\s*sheet hang/i) }); };
// the lead-lined board section of the Drywall tab: its 5/8" 4x8 sheet price, hang and finish
const lead = (wb) => { const s = wb.sheet(D), at = s?.find(/^lead-lined/i); if (!at) return null; const after = (re) => num(s.right(s.find(re, { from: at.r + 1 }))?.text);
  return allOf({ price: after(/^5\/8"\s*4x8$/i), hang: after(/^hang$/i), finish: after(/^finish$/i) }); };
// the GWB ceiling: { rate, allIn } (v3.1 prices it all-in: framing, board and Level 4 finish; before, framing only)
const ceilingRate = (wb) => { const s = wb.sheet(F), t = s?.below(s.find(/^gwb ceiling$/i))?.text, rate = num(t); return rate === null ? null : { rate, allIn: /all-?in/i.test(t) }; };

// Rule 26: "Framing labor $45/LF" (an example), or the older "we will use the $45/;n ft, as they are usually hanging + bracing"
const soffitLabor = (wb) => { const t = rowOf(F, /^\d+\.\s*soffits/i)(wb); return grab(t, /framing labor\s*\$\s?(\d+(?:\.\d+)?)\s*\/\s*lf/i) ?? grab(t, /\$\s?(\d+(?:\.\d+)?)\s*\/\s*;?\s*[l;]n\s*ft/i); };

const walls = (x) => (x.walls || []).filter((w) => n0(w.lf));
const kickerWalls = (x) => walls(x).filter((w) => (w.top || 'Deck') !== 'Deck' && !w.furring && !/^7\/8"/.test(w.size || ''));
// the lift rule is used when there are walls (it decides whether they need one) or Framing carries the shared lift
const liftUsed = (x) => walls(x).length > 0 || !!x.sharedLift;
const allIn = (...a) => ({ ...line('Labor', ...a), allIn: true });

export default {
  key: 'framing', title: 'FRAMING & DRYWALL', matches: /fram|drywall|gyp/i, sheet: `${F} and ${D}`, overhead: true,
  inputs: [
    { key: 'walls', type: 'rows', label: 'Wall types (from the partition schedule)', takeoff: 'lf', words: /wall|partition|type|furr/i, help: 'Wood-framed partitions are priced as metal, size for size. A partial-height wall is often 4 ft (OVERALL RULES defaults): enter its height. Anything tagged as a partition (knee walls too) and its blocking is ours; anything that is part of casework is not: note it on the proposal.', columns: [
      { key: 'tag', type: 'text', label: 'Tag' }, { key: 'lf', type: 'number', unit: 'LF', label: 'Length' }, { key: 'height', type: 'number', unit: 'ft', label: 'Height', help: 'Blank: priced at the unknown-height default on OVERALL RULES, and flagged. For a wall to the ceiling, the ceiling height.' },
      { key: 'top', type: 'select', label: 'Goes to', options: ['Deck', 'Ceiling', 'Free-standing'], default: 'Deck' },
      { key: 'furring', type: 'check', label: 'Furring wall', help: 'Standard track top and bottom, no slip track and no kickers. If byOther furs a wall, everything inside it (furring, rigid insulation, substrates) is byOther\'s.' },
      { key: 'ceiling', type: 'number', unit: 'ft', label: 'Ceiling height', help: 'For a wall to deck or free-standing: board and hang go to 6" above the ceiling, finish to the ceiling only.' },
      { key: 'boardTo', type: 'select', label: 'Board to', options: BOARD_TO, default: BOARD_TO[0] },
      { key: 'gauge', type: 'select', label: 'Gauge', options: GAUGES, default: '20', help: '22 and 25ga are priced at 20ga; 16, 14 and 12ga at 18ga and flagged as VE against the engineered spec.' },
      { key: 'size', type: 'select', label: 'Stud', options: SIZES, default: '3-5/8"', help: '5-1/2" is priced at the 6" rate. The sheet has no 12" rate: it is flagged.' },
      { key: 'oc', type: 'select', label: 'Spacing', options: ['16', '24'], default: '16' }, { key: 'openings', type: 'number', label: 'Openings' }, { key: 'corners', type: 'number', label: 'Corners & ends' },
      { key: 'sides', type: 'select', label: 'Board sides', options: ['2', '1', '0'], default: '2' }, { key: 'board', type: 'select', label: 'Board', options: BOARDS, default: '5/8"', help: 'Behind tile: standard board unless the plans call for cement board. Tile backer and cement board are hung only, not finished.' },
      { key: 'finish', type: 'select', label: 'Finish', options: ['Level 4', 'Level 5', 'None'], default: 'Level 4', help: 'Level 4 unless the finish notes call for Level 5. Walls that get wallcovering are Level 5.' } ] },
    { key: 'deckHeight', type: 'number', unit: 'ft', label: 'Deck height (for kickers on walls not going to deck)', help: 'Blank: the unknown-height default on OVERALL RULES is used, and flagged.' },
    { key: 'ceilingSf', type: 'number', unit: 'SF', label: 'New GWB ceiling', takeoff: true, words: /gwb ceil|gyp.*ceil|drywall ceil|hard ?lid/i, help: 'All-in at the sheet rate: framing, board and Level 4 finish (1-hour rated ceilings too).' },
    { key: 'ceilingBoardSf', type: 'number', unit: 'SF', label: 'GWB ceiling board and finish billed separately (no framing)', help: '5/8" board, hang and the ceiling finish rate.' },
    { key: 'soffits', type: 'rows', label: 'Soffits (priced as partitions: height = rise + run)', takeoff: 'lf', words: /soffit|bulkhead/i, columns: [
      { key: 'tag', type: 'text', label: 'Tag' }, { key: 'lf', type: 'number', unit: 'LF', label: 'Length' }, { key: 'rise', type: 'number', unit: 'ft', label: 'Rise' }, { key: 'run', type: 'number', unit: 'ft', label: 'Run', help: 'Blank: the default run on the sheet, flagged.' },
      { key: 'faces', type: 'select', label: 'Exposed faces', options: ['1', '2'], default: '1', help: 'Two faces exposed: the rise is boarded on both sides.' } ] },
    { key: 'hungLf', type: 'number', unit: 'LF', label: 'Hung structural framing (box beams, coves), labor only', takeoff: true, words: /box beam|\bcove|hung (?:structural|framing)/i, help: 'A bulkhead entered as a soffit is priced there. Enter the studs and track of hung framing as a wall row.' },
    { key: 'boxPosts', type: 'number', unit: 'EA', label: 'Box posts / box columns (labor)', takeoff: true, words: /box (?:post|column)/i, help: 'Enter the posts\' studs and track as a wall row.' },
    { key: 'boxHeaders', type: 'number', unit: 'EA', label: 'Box headers (when the plans call for them, or double doors)', takeoff: true, words: /header/i },
    { key: 'flatStockLf', type: 'number', unit: 'LF', label: 'Flat stock blocking', takeoff: true, words: /flat ?stock|strapping/i, help: 'Only when the plans call for it. Material only: the sheet has no flat stock labor rate.' },
    { key: 'flatGauge', type: 'select', label: 'Flat stock gauge', options: ['20', '18'], default: '20' },
    { key: 'singleRR', type: 'number', unit: 'EA', label: 'Single-user restrooms (blocking sheets each as on the sheet)' },
    { key: 'multiRR', type: 'number', unit: 'EA', label: 'Multi-user restrooms (blocking sheets each as on the sheet)' },
    { key: 'plySheets', type: 'number', unit: 'sheets', label: 'Other blocking sheets', takeoff: true, words: /plywood|blocking/i },
    { key: 'millworkBlockingSf', type: 'number', unit: 'SF', label: 'Millwork blocking', help: 'Sheets = SF ÷ the sheet size, plus the extra sheets Rule 7 adds.' },
    { key: 'plyThickness', type: 'select', label: 'Blocking plywood', options: ['5/8"', '1/2"', '3/4"'], default: '5/8"' },
    { key: 'dimensionalBlockingSf', type: 'number', unit: 'SF', label: 'Dimensional FRT blocking (1x6, 2x8 treated), as SF', help: 'Priced at the 3/4" FRT plywood rate.' },
    { key: 'buckSheets', type: 'number', unit: 'sheets', label: 'Plywood bucks at millwork openings (2 layers 3/4")' },
    { key: 'mdfSheets', type: 'number', unit: 'sheets', label: 'MDF panels (mirror backing, portals)' },
    { key: 'insulationSf', type: 'number', unit: 'SF', label: 'Batt insulation (wall area)', takeoff: true, words: /insul|batt|sound/i },
    { key: 'rigidSf', type: 'number', unit: 'SF', label: 'Rigid insulation (R-5 1", 1-1/2" XPS, continuous CI)', takeoff: true, words: /rigid|xps/i },
    { key: 'mlvSf', type: 'number', unit: 'SF', label: 'Mass-loaded vinyl, 1 lb', takeoff: true, words: /mass[- ]?loaded|\bmlv\b/i },
    { key: 'meshSf', type: 'number', unit: 'SF', label: 'Security mesh', takeoff: true, words: /security mesh/i },
    { key: 'meshRate', type: 'number', unit: '$/SF', label: 'Security mesh material, live price', help: 'The sheet says to get a live price.' },
    { key: 'meshClips', type: 'number', unit: 'EA', label: 'Security mesh clips', help: 'Priced by the carton.' },
    { key: 'resilientLf', type: 'number', unit: 'LF', label: 'Resilient channel', help: 'Material at the CRC rate. The sheet has no labor rate for it: flagged.' },
    { key: 'millworkCeilingSf', type: 'number', unit: 'SF', label: 'Millwork-ceiling framing (grid for owner panels)' },
    { key: 'cmuLf', type: 'number', unit: 'LF', label: 'CMU infill', takeoff: true, words: /\bcmu\b/i },
    { key: 'lightTrackLf', type: 'number', unit: 'LF', label: 'Light-track pockets', takeoff: true, words: /light[- ]?track/i },
    { key: 'speakerOpenings', type: 'number', unit: 'EA', label: 'Speaker / subwoofer openings' },
    { key: 'shaftStudLf', type: 'number', unit: 'LF', label: 'Shaftwall CH stud', takeoff: true, words: /\bch\b|shaft/i },
    { key: 'shaftRunnerLf', type: 'number', unit: 'LF', label: 'Shaftwall J-runner', takeoff: true, words: /j-?runner/i },
    { key: 'shaftGauge', type: 'select', label: 'Shaftwall gauge', options: ['20', '18'], default: '20' },
    { key: 'shaftLf', type: 'number', unit: 'LF', label: 'Shaftwall length (for the framing labor)' },
    { key: 'shaftHeight', type: 'number', unit: 'ft', label: 'Shaftwall height' },
    { key: 'linerSf', type: 'number', unit: 'SF', label: 'Liner panel (1" shaftliner)', takeoff: true, words: /liner|shaftliner/i },
    { key: 'linerRate', type: 'number', unit: '$/SF', label: 'Liner panel material, live price', help: 'The sheet says to get a live price.' },
    { key: 'leadSf', type: 'number', unit: 'SF', label: 'Lead-lined board (to 7 ft AFF; standard 5/8" above)', help: 'Take this SF out of the wall\'s standard board.' },
    { key: 'cornerBeadPieces', type: 'number', unit: 'EA', label: 'Corner bead by the piece (small quantities)', help: 'Replaces the boxes of corner bead.' },
    { key: 'firestopWalls', type: 'number', unit: 'EA', label: '1-hour rated walls listed on the plans (firestopping)' },
    { key: 'safingWalls', type: 'number', unit: 'EA', label: 'Safing at the top of non-rated walls (walls where it is shown)' },
    { key: 'bridging', type: 'check', label: 'Bridging allowance (only when the plans require it)', default: false, help: 'Off unless the plans require it: confirm with the estimator.' },
    { key: 'liftMonths', type: 'number', unit: 'months', label: 'Lift months', help: 'Blank: the months OVERALL RULES gives for the shared lift.' },
    { key: 'sharedLift', type: 'check', label: 'Other trades work high: Framing carries the one shared lift', help: 'Framing carries the one shared lift when several trades work high, even when its own walls are low.' },
    { key: 'patch', type: 'check', label: 'Patch and repair allowance' },
    { key: 'jobSf', type: 'number', unit: 'SF', label: 'Job (store) SF, for the patch and repair tier' },
    { key: 'groundUp', type: 'check', label: 'Ground-up job (no existing walls)' },
  ],
  // the rates of the v3.0 lines are reported missing only when their box is used (an older sheet does not have them)
  rates: [
    { key: 'studs', label: 'Metal stud prices (Metal Studs grid)', read: (wb) => isObj(grid(F, /^metal studs$/i)(wb)) && grid(F, /^metal studs$/i)(wb) },
    { key: 'track', label: 'Metal track prices (Metal Track grid)', read: (wb) => isObj(grid(F, /^metal track$/i)(wb)) && grid(F, /^metal track$/i)(wb) },
    { key: 'slip', label: 'Slip track prices (Slip Track grid)', read: (wb) => isObj(grid(F, /^slip track$/i)(wb)) && grid(F, /^slip track$/i)(wb) },
    { key: 'studLengths', label: 'Stud lengths sold (Rule 5)', read: studLengths },
    { key: 'gaugeSub', label: 'Gauge substitutions', read: gaugeSubs, when: (x) => walls(x).some((w) => !['18', '20'].includes(w.gauge || '20')) },
    { key: 'sizeSub', label: 'Stud sizes priced at another size (5-1/2")', read: sizeSubs, when: (x) => walls(x).some((w) => w.size === '5-1/2"') },
    { key: 'flat', label: 'Flat stock per LF, 20ga', read: (wb) => { const g = grid(F, /^flat stock$/i)(wb), k = gk(g, 20); return k ? Object.values(g[k])[0] ?? null : null; }, when: (x) => n0(x.flatStockLf) && x.flatGauge !== '18' },
    { key: 'flat18', label: 'Flat stock per LF, 18ga', read: (wb) => { const g = grid(F, /^flat stock$/i)(wb), k = gk(g, 18); return k ? Object.values(g[k])[0] ?? null : null; }, when: (x) => n0(x.flatStockLf) && x.flatGauge === '18' },
    { key: 'crc', label: 'Resilient channel (CRC) per LF', read: (wb) => { const g = grid(F, /^bridging\/crc$/i)(wb), k = gk(g, 16); return k ? Object.values(g[k])[0] ?? null : null; }, when: (x) => n0(x.resilientLf) },
    { key: 'bridgingDiv', label: 'Bridging allowance formula (wall height ÷ N)', read: inRow(F, /^bridging formula$/i, /wall height\s*\/\s*(\d+(?:\.\d+)?)/i), when: (x) => !!x.bridging },
    { key: 'screws', label: 'Framing screws per box', read: right(F, /1 box per \d+ lf of framing/i) },
    { key: 'screwLf', label: 'Framing LF per box of screws', read: (wb) => grab(wb.sheet(F)?.find(/1 box per \d+ lf of framing/i)?.text, /per\s*(\d+)\s*lf/i) },
    { key: 'ply', label: 'Plywood per sheet and to hang', read: (wb) => isObj(plywood(wb)) && plywood(wb) },
    { key: 'frt', label: 'Fire-rated plywood add (%)', read: (wb) => pct(grab(wb.sheet(F)?.rowText(wb.sheet(F)?.find(/^plywood material per sheet/i)), /\+\s*(\d+(?:\.\d+)?)\s*%/)) },
    { key: 'rrSheets', label: 'Restroom blocking sheets, single- and multi-user (Rule 7)', read: rrSheets, when: (x) => n0(x.singleRR) || n0(x.multiRR) },
    { key: 'millwork', label: 'Millwork blocking sheets (Rule 7: SF ÷ N, + extra sheets)', read: millwork, when: (x) => n0(x.millworkBlockingSf) || n0(x.dimensionalBlockingSf) },
    { key: 'laborLow', label: 'Framing labor per LF, walls 14 ft or under', read: right(F, /^1-5\/8" thru 3-5\/8"/i) },
    { key: 'laborHigh', label: 'Framing labor per LF, walls over 14 ft or to deck', read: right2(F, /^1-5\/8" thru 3-5\/8"/i) },
    { key: 'laborLowWide', label: 'Framing labor per LF, 6" to 10", 14 ft or under', read: right(F, /^6" thru 10"/i) },
    { key: 'laborHighWide', label: 'Framing labor per LF, 6" to 10", over 14 ft', read: right2(F, /^6" thru 10"/i) },
    { key: 'laborHeight', label: 'Framing labor height break (ft)', read: (wb) => grab(wb.sheet(F)?.rowText(wb.sheet(F)?.find(/^framing stud size$/i)), /≤\s*(\d+)/) },
    { key: 'kicker', label: 'Kickers (Bracing Formula and Kicker Calculator)', read: kickerRule, when: (x) => kickerWalls(x).length > 0 },
    { key: 'lift', label: 'Framing lift (walls over N ft, $ per month)', read: liftRule, when: liftUsed },
    { key: 'liftMonths', label: 'Shared lift months (OVERALL RULES)', read: inRow(OR, /^lifts:/i, /~\s*(\d+(?:\.\d+)?)\s*months?/i), when: (x) => liftUsed(x) && !n0(x.liftMonths) },
    { key: 'wallDefault', label: 'Unknown wall height default (OVERALL RULES)', read: inRow(OR, /^defaults:/i, /unknown wall height\s*=\s*(\d+(?:\.\d+)?)/i),
      when: (x) => walls(x).some((w) => !n0(w.height)) || (!n0(x.deckHeight) && (kickerWalls(x).length > 0 || walls(x).some((w) => w.top === 'Ceiling' && w.boardTo === 'Deck')))
        || (n0(x.shaftLf) && !n0(x.shaftHeight)) },
    { key: 'boxHeader', label: 'Box header each', read: below(F, /^box headers$/i) },
    { key: 'ceiling', label: 'GWB ceiling per SF (all-in, or framing only on older sheets)', read: ceilingRate },
    { key: 'insulation', label: 'Insulation per SF', read: below(F, /^insulation$/i) },
    { key: 'rigid', label: 'Rigid insulation per SF (R-5 1", 1-1/2" XPS, continuous CI)', read: below(F, /^(?:r-5\b.*rigid|rigid insulation)/i) },
    { key: 'shaft', label: 'Shaftwall CH stud and J-runner prices', read: (wb) => isObj(grid(F, /^shaftwall/i, /^shaftwall/i)(wb)) && grid(F, /^shaftwall/i, /^shaftwall/i)(wb) },
    { key: 'patch', label: 'Patch and repair allowance (by job SF)', read: patchTiers },
    { key: 'firestop', label: 'Firestopping per 1-hour wall', read: inRow(F, /fire[\s-]?rated wall.*firestopping/i, /add\s*\$\s?([\d,]+)\s*for firestopping/i) },
    { key: 'safing', label: 'Safing at the top of non-rated walls', read: inRow(F, /fire[\s-]?rated wall.*firestopping/i, /safing[^$]*\$\s?([\d,]+)/i), when: (x) => n0(x.safingWalls) },
    { key: 'soffitLabor', label: 'Soffit framing labor per LF (Rule 26)', read: soffitLabor, when: (x) => (x.soffits || []).some((w) => n0(w.lf)) },
    { key: 'soffitRun', label: 'Soffit default run in inches (Rule 26)', read: inRow(F, /^\d+\.\s*soffits/i, /default run\s*(\d+(?:\.\d+)?)\s*(?:"|″|”|in)/i), when: (x) => (x.soffits || []).some((w) => n0(w.lf) && !n0(w.run)) },
    { key: 'production', label: 'Framing production, LF per day', read: inRow(F, /^framing production/i, /(\d+(?:\.\d+)?)\s*LF per day/i), when: (x) => n0(x.hotelDays) },
    { key: 'mesh', label: 'Security mesh install per SF and clips per carton', read: mesh, when: (x) => n0(x.meshSf) || n0(x.meshClips) },
    { key: 'millworkCeiling', label: 'Millwork-ceiling framing per SF', read: right(F, /^millwork-ceiling framing/i), when: (x) => n0(x.millworkCeilingSf) },
    { key: 'cmu', label: 'CMU infill per LF', read: right(F, /^cmu infill/i), when: (x) => n0(x.cmuLf) },
    { key: 'mlv', label: 'Mass-loaded vinyl per SF installed', read: right(F, /^mass-loaded vinyl/i), when: (x) => n0(x.mlvSf) },
    { key: 'hung', label: 'Hung structural framing labor per LF', read: right(F, /^hung structural framing/i), when: (x) => n0(x.hungLf) },
    { key: 'boxPost', label: 'Box posts / box columns labor each', read: right(F, /^box posts/i), when: (x) => n0(x.boxPosts) },
    { key: 'lightTrack', label: 'Light-track pockets per LF', read: right(F, /^light-track pockets/i), when: (x) => n0(x.lightTrackLf) },
    { key: 'speaker', label: 'Speaker / subwoofer opening each', read: right(F, /^speaker/i), when: (x) => n0(x.speakerOpenings) },
    { key: 'buck', label: 'Plywood bucks hang per sheet', read: right(F, /^plywood bucks/i), when: (x) => n0(x.buckSheets) },
    { key: 'mdf', label: 'MDF panels per sheet and to hang', read: mdf, when: (x) => n0(x.mdfSheets) },
    { key: 'boards', label: 'Drywall board prices (Drywall grid)', read: (wb) => isObj(boards(wb)) && boards(wb) },
    { key: 'boardAbove', label: 'Board and hang above the ceiling (inches)', read: inRow(D, /^board and hang sf/i, /\+\s*(\d+(?:\.\d+)?)\s*(?:"|″|”|in)/i),
      when: (x) => walls(x).some((w) => w.sides !== '0' && w.board !== 'None' && w.boardTo !== 'Deck' && ((w.top || 'Deck') === 'Ceiling' || n0(w.ceiling))) },
    { key: 'mud', label: 'Joint compound per bucket', read: right(D, /^3\.5 gal$/i) },
    { key: 'mudSf', label: 'Joint compound SF per bucket', read: right2(D, /^3\.5 gal$/i) },
    { key: 'tape', label: 'Joint tape per roll', read: right(D, /^\d+ ft roll$/i) },
    { key: 'tapeLf', label: 'Joint tape LF per roll', read: (wb) => num(wb.sheet(D)?.find(/^\d+ ft roll$/i)?.text) },
    { key: 'tapePerSheet', label: 'Joint tape LF per sheet', read: inRow(D, /^\d+ ft roll$/i, /(\d+)\s*LF of tape per/i) },
    { key: 'beads', label: 'Corner beads per box', read: right(D, /^1 box\s*\/\s*\d+\s*ln ft/i) },
    { key: 'beadLf', label: 'Framing LF per box of corner beads', read: (wb) => grab(wb.sheet(D)?.find(/^1 box\s*\/\s*\d+\s*ln ft/i)?.text, /\/\s*(\d+)/) },
    { key: 'beadPiece', label: 'Corner bead per piece', read: right(D, /^corner bead\s*[—–-]\s*per piece/i), when: (x) => n0(x.cornerBeadPieces) },
    { key: 'dwScrews', label: 'Drywall screws per box', read: right(D, /^drywall\b.*1 box per \d+\s*lf/i) },
    { key: 'dwScrewLf', label: 'Framing LF per box of drywall screws', read: (wb) => grab(wb.sheet(D)?.find(/^drywall\b.*1 box per \d+\s*lf/i)?.text, /per\s*(\d+)\s*lf/i) },
    { key: 'hang', label: 'Drywall hang per SF', read: right(D, /^labor$/i, /^drywall$/i, /^hang$/i) },
    { key: 'l4', label: 'Finish Level 4 per SF', read: right(D, /^level 4$/i) },
    { key: 'l5', label: 'Finish Level 5 per SF', read: right(D, /^level 5$/i) },
    { key: 'ceilingFinish', label: 'Ceiling finish per SF (ceilings billed separately)', read: right(D, /^ceiling$/i) },
    { key: 'cementHang', label: 'Cement board hang per SF', read: right(D, /^cement board price to hang$/i) },
    { key: 'linerHang', label: 'Liner panel hang per SF', read: right(D, /^liner panel/i, /^hang$/i) },
    { key: 'impactHang', label: 'Impact board hang per SF', read: right(D, /^impact-resistant/i, /^hang$/i) },
    { key: 'impactFinish', label: 'Impact board finish per SF', read: right(D, /^impact-resistant/i, /^finish$/i) },
    { key: 'specialty', label: 'Specialty board add (%)', read: (wb) => { const s = wb.sheet(D); return s ? pct(grab(s.below(s.find(/^specialty boards/i))?.text, /\+\s*(\d+(?:\.\d+)?)\s*%/)) : null; } },
    { key: 'lead', label: 'Lead-lined board per sheet, hang and finish', read: lead, when: (x) => n0(x.leadSf) },
  ],
  price(x, r, { flag, where, job = {} }) {
    const fs = `${where}: ${F}`, ds = `${where}: ${D}`, seen = new Set(), once = (k, m) => { if (!seen.has(k)) { seen.add(k); flag(m); } };
    const fm = [], fl = [], dm = [], dl = [], extra = [];   // framing material, framing labor, drywall material, drywall labor, extras
    // board SF by kind ({ sf, unknown }: unknown when the sheet rule for its height is missing) and finish SF by level and kind
    let framingLf = 0, tall = false, kickDeck = 0; const board = {}, fin = {};
    const addBoard = (kind, sf) => { if (sf === 0) return; const b = board[kind] || (board[kind] = { sf: 0, unknown: false }); if (sf === null) b.unknown = true; else b.sf += sf; };
    const addFinish = (level, kind, sf) => { if (sf > 0) fin[`${level}|${kind}`] = (fin[`${level}|${kind}`] || 0) + sf; };
    const stud358 = pick(r.studs, 20, '3-5/8"'), above = r.boardAbove === null || r.boardAbove === undefined ? null : r.boardAbove / 12;
    const wall = (w, label, { soffit = false } = {}) => {
      const lf = n0(w.lf); if (!lf) return;
      let h, rise = 0, run = 0;
      if (soffit) {
        rise = n0(w.rise); run = n0(w.run);
        if (!rise) { flag(`${label}: rise not entered, so it is not priced.`); return; }
        if (!run && !r.soffitRun) { flag(`${label}: run not given, and the default run was not found on the sheet, so it is not priced.`); return; }
        if (!run) { run = r.soffitRun / 12; flag(`${label}: run not given: the ${fmt(r.soffitRun)}" default on the sheet is used.`); }
        h = rise + run;
      } else {
        h = n0(w.height);
        if (!h && r.wallDefault) { h = r.wallDefault; flag(`${label}: height not entered: priced at the ${fmt(h)} ft default on OVERALL RULES; confirm it.`); }
        if (!h) { flag(`${label}: height not entered, so it is not priced.`); return; }
      }
      const top = soffit ? 'Free-standing' : w.top || 'Deck', gauge = soffit ? '20' : w.gauge || '20', size = soffit ? '3-5/8"' : w.size || '3-5/8"', oc = soffit ? 16 : Number(w.oc) || 16;
      const hat = /^7\/8"/.test(size), furring = !soffit && (!!w.furring || hat);
      // the gauge and size the sheet prices it at: 22/25ga at 20ga, 16/14/12ga at 18ga, 5-1/2" at the 6" rate
      const pg = r.gaugeSub?.[gauge] ?? gauge, ps = r.sizeSub?.[size] ?? size, at = `${gauge}ga ${size}${pg !== gauge || ps !== size ? ` (priced at ${pg}ga ${ps})` : ''}`;
      if (pg !== gauge && pg === '18') flag(`${label}: ${gauge}ga priced at 18ga (gauge substitutions, MF-05): show it on the proposal as VE against the engineered spec.`);
      if (gauge === '16') once('16ga', '16ga studs and track are priced at 18ga as the gauge substitutions say (MF-05); the sheet also says to price 16ga with the 16ga CRC rate. The two rules disagree: confirm.');
      if (size === '12"') once('12in', '12" studs and track: the sheet has no rate (Rule 5). Ask the estimator for a price.');
      // the lift goes by wall height (a soffit's rise + run is the board's width, not a height); no lift rule on the sheet: the lift line is left unpriced
      framingLf += lf; if (!soffit && (!r.lift || h > r.lift.height)) tall = true;
      const len = studLength(h, top === 'Ceiling', r.studLengths);
      if (!len) { flag(r.studLengths ? `${label}: ${fmt(h)} ft is taller than the longest stud (${fmt(r.studLengths.at(-1))} ft).` : `${label}: the stud lengths sold were not found on the sheet, so the studs are not priced.`); }
      const studs = Math.ceil(r2x(lf * 12 / oc)) + 1 + 2 * n0(w.openings) + n0(w.corners);
      fm.push(line('Material', `${label}: studs ${at}, ${studs} × ${len ? `${len}'` : '?'} (${fmt(lf)} LF at ${oc}" OC + 1${n0(w.openings) ? `, + 2 × ${fmt(n0(w.openings))} openings` : ''}${n0(w.corners) ? `, + ${fmt(n0(w.corners))} corners/ends` : ''})`, len ? studs * len : null, 'LF', pick(r.studs, pg, ps), fs));
      // track: slip track on top to deck, only on the sizes the slip grid prices (Rule 5); furring walls and the rest get standard track top and bottom
      const pieces = (n) => Math.ceil(r2x(n / 10)) * 10, slipCol = !r.slip || Object.keys(r.slip[gk(r.slip, pg)] || {}).some((c) => sizeIs(c, ps));
      if (!hat && /^(1-5\/8|8|10)"/.test(ps)) once('mf34', 'Track price for 1-5/8" (read from ".098" on the sheet) and for 8" and 10" (18ga the same as 20ga; 20ga 8" track above the 8" stud) is unconfirmed (MF-34 still open on the v3.0 CHANGES tab).');
      if (hat) { /* hat channel takes no track (the sheet's track grid says so) */ } else if (top === 'Deck' && !furring && slipCol) {
        fm.push(line('Material', `${label}: bottom track ${at}, ${pieces(lf) / 10} × 10'`, pieces(lf), 'LF', pick(r.track, pg, ps), fs));
        const slip = pick(r.slip, pg, ps); if (slip === null) flag(`${label}: the sheet has no slip track price for ${pg}ga ${ps}.`);
        fm.push(line('Material', `${label}: slip track at the deck ${at}, ${pieces(lf) / 10} × 10'`, pieces(lf), 'LF', slip, fs));
      } else fm.push(line('Material', `${label}: top and bottom track ${at}, ${pieces(2 * lf) / 10} × 10'`, pieces(2 * lf), 'LF', pick(r.track, pg, ps), fs));
      if (x.bridging && !soffit) fm.push(line('Material', `${label}: bridging allowance (${fmt(h)} ft ÷ ${known(r.bridgingDiv)} × ${fmt(lf)} LF at the 20ga 3-5/8" stud price)`, r.bridgingDiv ? (h / r.bridgingDiv) * lf : null, 'LF', stud358, fs));
      // kickers to the deck on every wall that stops short of it (not furring, not soffits: their labor rate includes the bracing)
      if (!soffit && !furring && top !== 'Deck') {
        const entered = n0(x.deckHeight), deck = entered || r.wallDefault || 0, k = r.kicker;
        if (!deck) { once('nodeck', 'Deck height not entered, so the kickers are not priced.'); fm.push(line('Material', `${label}: kickers to the deck (deck height not entered)`, null, 'LF', stud358, fs)); }
        // a deck at or below the wall leaves nothing to brace to: no kickers, flagged so a wrong deck height or Goes To is caught
        else if (deck <= h) flag(entered ? `${label}: the ${fmt(deck)} ft deck height is not above the ${fmt(h)} ft wall, so no kickers are priced; check the deck height or the wall's Goes To.`
          : `${label}: deck height not entered, and the ${fmt(deck)} ft default on OVERALL RULES is not above the ${fmt(h)} ft wall, so no kickers are priced; enter the deck height.`);
        else {
          if (!entered) once('deck', `Deck height not entered: kickers priced to the ${fmt(deck)} ft default on OVERALL RULES; confirm it.`);
          const klen = k ? (deck - h) / Math.cos((k.angle * Math.PI) / 180) + k.add : null, count = k ? Math.ceil(r2x(lf / k.every)) : null;
          // full studs, least LF bought: two or more kickers from one stud when they fit; the shorter stud when two buy the same LF
          const best = k ? (r.studLengths || []).filter((L) => L <= k.maxStud).map((L) => ({ L, per: Math.floor(r2x(L / klen)) })).filter((o) => o.per > 0)
            .map((o) => ({ ...o, buy: Math.ceil(count / o.per) * o.L })).reduce((a, o) => (!a || o.buy < a.buy ? o : a), null) : null;
          if (k && r.studLengths && !best) flag(`${label}: kickers are ${fmt(klen, 1)} ft, over ${fmt(k.maxStud)} ft: a longer stud is needed.`);
          fm.push(line('Material', `${label}: kickers to the ${fmt(deck)} ft deck, ${k ? `${count} × ${fmt(klen, 1)} ft (one every ${fmt(k.every)} ft), ${best ? `${best.buy / best.L} × ${best.L}' studs` : '?'}` : '?'} at the 20ga 3-5/8" stud price`, best ? best.buy : null, 'LF', stud358, fs));
          fl.push(line('Labor', `${label}: kicker labor, ${k ? count : '?'} kickers`, count, 'EA', k?.labor ?? null, fs));
          kickDeck = Math.max(kickDeck, deck);
        }
      }
      const wide = /^(5-1\/2|6|8|10)"/.test(size), noLabor = size === '12"', highLabor = top === 'Deck' || (r.laborHeight === null ? null : h > r.laborHeight);   // null: the height break is not on the sheet
      const rate = soffit ? r.soffitLabor : noLabor || highLabor === null ? null : highLabor ? (wide ? r.laborHighWide : r.laborHigh) : (wide ? r.laborLowWide : r.laborLow);
      fl.push(line('Labor', `${label}: framing ${fmt(lf)} LF, ${soffit ? `soffit (rise ${fmt(rise)} + run ${fmt(run)} ft)` : `${fmt(h)} ft${top === 'Deck' ? ' to deck' : ''}`}`, lf, 'LF', rate, fs));
      // board and hang to 6" above the ceiling (to deck when the wall type calls for it), finish to the ceiling only
      const sides = soffit ? 1 : Number(w.sides ?? 2), kind = soffit ? '5/8"' : w.board || '5/8"', level = soffit ? 'Level 4' : w.finish || 'Level 4';
      if (sides <= 0 || kind === 'None') return;
      if (soffit) { const sf = lf * (rise * (Number(w.faces) || 1) + run); addBoard(kind, sf); addFinish(level, kind, sf); return; }
      let boardH, finishH;
      if (top === 'Ceiling') { const c = n0(w.ceiling) || h; finishH = c;
        if (w.boardTo === 'Deck') {
          // board to deck on a wall whose studs stop at the ceiling: priced to the deck height (the OVERALL RULES default when it is not
          // entered, as the kickers do), and flagged, since the two answers disagree
          const deck = n0(x.deckHeight) || r.wallDefault || null;
          flag(`${label}: Board To is Deck but Goes To is Ceiling (the studs stop at the ceiling); check the wall type.${n0(x.deckHeight) ? '' : deck ? ` Deck height not entered: the board is priced to the ${fmt(deck)} ft default on OVERALL RULES; confirm it.` : ' Deck height not entered, so the board is not priced.'}`);
          boardH = deck === null ? null : Math.max(deck, c);
        } else boardH = above === null ? null : c + above; }
      else { const c = n0(w.ceiling) || null; if (c === null) { boardH = finishH = h; if (top === 'Deck') flag(`${label}: no ceiling height entered: board and finish priced to the full wall height; enter the ceiling height if there is a ceiling.`); }
        else { finishH = Math.min(h, c); boardH = w.boardTo === 'Deck' ? h : above === null ? null : Math.min(h, c + above); } }
      if (boardH === null && above === null) once('above', 'The board height above the ceiling (Board and hang SF) was not found on the sheet, so that board is not priced.');
      addBoard(kind, boardH === null ? null : lf * boardH * sides); addFinish(level, kind, lf * finishH * sides);
    };
    (x.walls || []).forEach((w, i) => wall(w, w.tag ? `Wall ${String(w.tag).slice(0, 40)}` : `Wall type ${i + 1}`));
    (x.soffits || []).forEach((w, i) => wall(w, w.tag ? `Soffit ${String(w.tag).slice(0, 40)}` : `Soffit ${i + 1}`, { soffit: true }));
    const ceilingSf = n0(x.ceilingSf), ceilingBoardSf = n0(x.ceilingBoardSf);
    if (ceilingSf && r.ceiling?.allIn !== false) fl.push(allIn('GWB ceiling, all-in (metal framing, 4x12 board, Level 4 finish; material and labor)', ceilingSf, 'SF', r.ceiling?.rate ?? null, fs));
    else if (ceilingSf) { fl.push(line('Labor', 'GWB ceiling framing (framing only)', ceilingSf, 'SF', r.ceiling.rate, fs)); addBoard('5/8"', ceilingSf); addFinish('Ceiling', '5/8"', ceilingSf); }
    if (ceilingBoardSf) { addBoard('5/8"', ceilingBoardSf); addFinish('Ceiling', '5/8"', ceilingBoardSf); }
    if (framingLf) fm.push(line('Material', `Framing screws: ${fmt(framingLf)} LF ÷ ${known(r.screwLf)} LF per box, rounded up`, per(framingLf, r.screwLf), 'box', r.screws, fs));
    if (n0(x.boxHeaders)) fm.push(line('Material', 'Box headers', n0(x.boxHeaders), 'EA', r.boxHeader, fs));
    if (n0(x.flatStockLf)) fm.push(line('Material', `Flat stock blocking ${x.flatGauge === '18' ? '18' : '20'}ga`, n0(x.flatStockLf), 'LF', x.flatGauge === '18' ? r.flat18 : r.flat, fs));
    // fire-rated plywood blocking: restrooms (the sheets per restroom on the sheet), other sheets and millwork blocking (SF ÷ sheet size, + extra
    // sheets) at the chosen thickness; dimensional FRT lumber at the 3/4" FRT plywood rate
    const frtPrice = (p) => (p?.mat == null || r.frt === null ? null : Math.round(p.mat * (1 + r.frt) * 100) / 100);
    const rr = r.rrSheets, single = n0(x.singleRR), multi = n0(x.multiRR), mw = n0(x.millworkBlockingSf), mwSheets = mw ? (r.millwork ? per(mw, r.millwork.div) + r.millwork.add : null) : 0;
    const rrCount = single || multi ? (rr ? single * rr.single + multi * rr.multi : null) : 0, sheets = rrCount === null || mwSheets === null ? null : rrCount + mwSheets + n0(x.plySheets);
    if (single || multi || mw || n0(x.plySheets)) {
      const t = x.plyThickness || '5/8"', p = r.ply?.[t];
      const what = [single && `${fmt(single)} single-user RR × ${rr ? fmt(rr.single) : '?'}`, multi && `${fmt(multi)} multi-user RR × ${rr ? fmt(rr.multi) : '?'}`, mw && `millwork ${fmt(mw)} SF ÷ ${r.millwork ? `${fmt(r.millwork.div)} + ${fmt(r.millwork.add)}` : '?'}`, n0(x.plySheets) && `${fmt(n0(x.plySheets))} other`].filter(Boolean).join(', ');
      fm.push(line('Material', `Fire-rated plywood blocking ${t} 4x8 (${what}), sheet price + ${r.frt === null ? '?' : fmt(r.frt * 100)}% fire-rated`, sheets, 'sheet', frtPrice(p), fs));
      fl.push(line('Labor', `Hang plywood blocking ${t}`, sheets, 'sheet', p?.hang ?? null, fs));
    }
    const dim = n0(x.dimensionalBlockingSf);
    if (dim) {
      const p = r.ply?.['3/4"'], n = r.millwork ? per(dim, r.millwork.div) : null;
      fm.push(line('Material', `Dimensional FRT blocking (${fmt(dim)} SF ÷ ${r.millwork ? fmt(r.millwork.div) : '?'} SF per sheet) at the 3/4" FRT plywood rate`, n, 'sheet', frtPrice(p), fs));
      fl.push(line('Labor', 'Hang dimensional FRT blocking (3/4" plywood hang rate)', n, 'sheet', p?.hang ?? null, fs));
      flag('Dimensional and 2x8 blocking priced at the 3/4" FRT plywood rate: the thickness is unconfirmed (MF-01 still open on the v3.0 CHANGES tab).');
    }
    if (n0(x.buckSheets)) {
      fm.push(line('Material', 'Plywood bucks at millwork openings: 3/4" plywood (the sheet gives only the hang rate)', n0(x.buckSheets), 'sheet', r.ply?.['3/4"']?.mat ?? null, fs));
      fl.push(line('Labor', 'Plywood bucks at millwork openings (2 layers 3/4"), hang', n0(x.buckSheets), 'sheet', r.buck, fs));
      flag('Plywood bucks: the sheet gives only the hang rate; the 3/4" plywood price is used for the material. Confirm it.');
    }
    if (n0(x.mdfSheets)) { fm.push(line('Material', 'MDF panels (mirror backing, portals)', n0(x.mdfSheets), 'sheet', r.mdf?.mat ?? null, fs)); fl.push(line('Labor', 'Hang MDF panels', n0(x.mdfSheets), 'sheet', r.mdf?.hang ?? null, fs)); }
    // the all-in rates (material and labor in one): the night differential is not taken on them until the sheet gives their labor share
    if (n0(x.insulationSf)) fl.push(allIn('Insulation, material and labor', n0(x.insulationSf), 'SF', r.insulation, fs));
    if (n0(x.rigidSf)) fl.push(allIn('Rigid insulation (R-5 1", 1-1/2" XPS, continuous CI), material and labor', n0(x.rigidSf), 'SF', r.rigid, fs));
    if (n0(x.mlvSf)) fl.push(allIn('Mass-loaded vinyl, 1 lb, installed', n0(x.mlvSf), 'SF', r.mlv, fs));
    if (n0(x.millworkCeilingSf)) fl.push(allIn('Millwork-ceiling framing (grid for owner panels)', n0(x.millworkCeilingSf), 'SF', r.millworkCeiling, fs));
    if (n0(x.cmuLf)) { fl.push(allIn('CMU infill', n0(x.cmuLf), 'LF', r.cmu, fs)); flag('CMU infill priced per LF at any height: the height basis is unconfirmed (MF-14 still open on the v3.0 CHANGES tab).'); }
    if (n0(x.lightTrackLf)) fl.push(allIn('Light-track pockets, all-in', n0(x.lightTrackLf), 'LF', r.lightTrack, fs));
    if (n0(x.hungLf)) { fl.push(line('Labor', 'Hung structural framing (box beams, coves), labor', n0(x.hungLf), 'LF', r.hung, fs)); if ((x.soffits || []).some((w) => n0(w.lf))) flag('Hung structural framing and soffits are both entered: check that a bulkhead is not priced twice.'); }
    if (n0(x.boxPosts)) fl.push(line('Labor', 'Box posts / box columns, labor (material from the stud and track takeoff)', n0(x.boxPosts), 'EA', r.boxPost, fs));
    if (n0(x.meshSf)) {
      if (!n0(x.meshRate)) flag('Security mesh material needs a live price.');
      fm.push(line('Material', 'Security mesh material (live price)', n0(x.meshSf), 'SF', n0(x.meshRate) || null, 'Live price entered by the estimator'));
      fl.push(line('Labor', 'Security mesh install', n0(x.meshSf), 'SF', r.mesh?.install ?? null, fs));
    }
    if (n0(x.meshClips)) fm.push(line('Material', `Security mesh clips: ${fmt(n0(x.meshClips))} ÷ ${r.mesh ? fmt(r.mesh.perCarton) : '?'} per carton, rounded up`, r.mesh ? per(n0(x.meshClips), r.mesh.perCarton) : null, 'carton', r.mesh?.carton ?? null, fs));
    if (n0(x.resilientLf)) { fm.push(line('Material', 'Resilient channel (16ga CRC rate)', n0(x.resilientLf), 'LF', r.crc, fs)); flag('Resilient channel: the sheet has no labor rate for it; only the material is priced.'); }
    const sg = `${x.shaftGauge || '20'}ga`, shaft = r.shaft?.[gk(r.shaft, x.shaftGauge || '20')];
    if (n0(x.shaftStudLf)) fm.push(line('Material', `Shaftwall CH stud ${sg}`, n0(x.shaftStudLf), 'LF', shaft?.['CH Stud'] ?? null, fs));
    if (n0(x.shaftRunnerLf)) fm.push(line('Material', `Shaftwall J-runner ${sg}`, n0(x.shaftRunnerLf), 'LF', shaft?.['J-Runner'] ?? null, fs));
    if (n0(x.shaftLf)) {
      let sh = n0(x.shaftHeight); if (!sh && r.wallDefault) { sh = r.wallDefault; flag(`Shaftwall height not entered: priced at the ${fmt(sh)} ft default on OVERALL RULES; confirm it.`); }
      const hi = !sh || r.laborHeight === null ? null : sh > r.laborHeight;
      fl.push(line('Labor', `Shaftwall framing ${fmt(n0(x.shaftLf))} LF${sh ? `, ${fmt(sh)} ft` : ''}`, n0(x.shaftLf), 'LF', hi === null ? null : hi ? r.laborHighWide : r.laborLowWide, fs));
    }
    // the board, by kind: sheets of 4x12 (cement board 4x8), hang by board SF; finish, compound and tape by finish SF
    for (const [kind, b] of Object.entries(board)) {
      const cement = kind.startsWith('Cement'), impact = kind.startsWith('Impact'), special = /^(Specialty|Tile backer)/.test(kind);
      const t = (kind.match(/\d\/\d"/) || ['5/8"'])[0], row = cement ? r.boards?.[`cement ${t}`]?.['4x8'] : impact ? r.boards?.impact?.['4x12'] : r.boards?.[t]?.['4x12'];
      const cover = row?.sf || null, sf = b.unknown ? null : r2x(b.sf), n = sf === null ? null : per(sf, cover);
      const price = row?.price == null ? null : special ? (r.specialty === null ? null : Math.round(row.price * (1 + r.specialty) * 100) / 100) : row.price;
      dm.push(line('Material', `${kind} board ${cement ? '4x8' : '4x12'}: ${sf === null ? '?' : fmt(sf)} SF ÷ ${known(cover)} SF per sheet, rounded up${special ? `, standard price + ${r.specialty === null ? '?' : fmt(r.specialty * 100)}%` : ''}`, n, 'sheet', price, ds));
      dl.push(line('Labor', `Hang ${kind} board`, sf, 'SF', cement ? r.cementHang : impact ? r.impactHang : r.hang, ds));
    }
    let finishSf = 0;
    for (const [k, sf] of Object.entries(fin)) {
      const [level, kind] = k.split('|'); if (level === 'None' || /^(Cement|Tile backer)/.test(kind)) continue;   // cement board and tile backer are hung only
      finishSf += sf;
      const rate = level === 'Ceiling' ? r.ceilingFinish : kind.startsWith('Impact') ? r.impactFinish : level === 'Level 5' ? r.l5 : r.l4;
      dl.push(line('Labor', `Finish ${level === 'Ceiling' ? 'ceiling' : level}${kind.startsWith('Impact') ? ' (impact board)' : ''}`, sf, 'SF', rate, ds));
    }
    const leadSf = n0(x.leadSf);
    if (leadSf) {
      const cover = r.boards?.['5/8"']?.['4x8']?.sf || null;
      dm.push(line('Material', `Lead-lined board 5/8" 4x8: ${fmt(leadSf)} SF ÷ ${known(cover)} SF per sheet, rounded up`, per(leadSf, cover), 'sheet', r.lead?.price ?? null, ds));
      dl.push(line('Labor', 'Hang lead-lined board', leadSf, 'SF', r.lead?.hang ?? null, ds)); dl.push(line('Labor', 'Finish lead-lined board (Level 4)', leadSf, 'SF', r.lead?.finish ?? null, ds));
      finishSf += leadSf;
    }
    if (finishSf) {
      const cover = r.boards?.['5/8"']?.['4x12']?.sf || null, sheets = per(finishSf, cover);
      dm.push(line('Material', `Joint compound: ${fmt(finishSf)} finish SF ÷ ${known(r.mudSf)} SF per bucket, rounded up`, per(finishSf, r.mudSf), 'bucket', r.mud, ds));
      dm.push(line('Material', `Joint tape: ${known(sheets)} sheets (${fmt(finishSf)} finish SF ÷ ${known(cover)}) × ${known(r.tapePerSheet)} LF ÷ ${known(r.tapeLf)} LF per roll, rounded up`, sheets === null || !r.tapePerSheet ? null : per(sheets * r.tapePerSheet, r.tapeLf), 'roll', r.tape, ds));
    }
    // corner beads and drywall screws go by the LF of framing (Drywall tab), when there is board on it
    if (framingLf && (Object.keys(board).length || leadSf)) {
      if (n0(x.cornerBeadPieces)) dm.push(line('Material', 'Corner bead by the piece', n0(x.cornerBeadPieces), 'EA', r.beadPiece, ds));
      else dm.push(line('Material', `Corner beads: ${fmt(framingLf)} LF of framing ÷ ${known(r.beadLf)} LF per box, rounded up`, per(framingLf, r.beadLf), 'box', r.beads, ds));
      dm.push(line('Material', `Drywall screws: ${fmt(framingLf)} LF of framing ÷ ${known(r.dwScrewLf)} LF per box, rounded up`, per(framingLf, r.dwScrewLf), 'box', r.dwScrews, ds));
    }
    if (n0(x.linerSf)) { dl.push(line('Labor', 'Hang liner panel (1" shaftliner)', n0(x.linerSf), 'SF', r.linerHang, ds)); if (!n0(x.linerRate)) flag('Liner panel material needs a live price.'); dm.push(line('Material', 'Liner panel material (live price)', n0(x.linerSf), 'SF', n0(x.linerRate) || null, 'Live price entered by the estimator')); }
    // the lift: by wall height, per month (the months OVERALL RULES gives for the shared lift unless entered); in Extras, so no night
    // differential is taken on it. Framing carries the one shared lift when several trades work high.
    const months = n0(x.liftMonths) || r.liftMonths || null;
    if (tall || x.sharedLift) extra.push({ ...line('Extras', r.lift ? `Lift: ${tall ? `walls over ${fmt(r.lift.height)} ft` : 'the one shared lift for the trades working high'}, ${months === null ? '?' : fmt(months)} month${months === 1 ? '' : 's'}` : 'Lift (the sheet rule was not found)', months, 'month', r.lift?.month ?? null, fs), lift: true });
    else if (kickDeck && r.lift && kickDeck > r.lift.height) flag(`Kickers reach a ${fmt(kickDeck)} ft deck: a lift may be needed even though the walls are ${fmt(r.lift.height)} ft or under (the sheet ties the lift to bracing to deck). Check it.`);
    if (n0(x.firestopWalls)) extra.push(line('Extras', 'Firestopping, 1-hour rated walls listed on the plans', n0(x.firestopWalls), 'EA', r.firestop, fs));
    if (n0(x.safingWalls)) { extra.push(line('Extras', 'Safing at the top of non-rated walls (where shown)', n0(x.safingWalls), 'EA', r.safing, fs)); flag('Safing priced per wall where it is shown: the sheet does not say whether it is per wall or per job.'); }
    if (n0(x.speakerOpenings)) extra.push(line('Extras', 'Speaker / subwoofer openings', n0(x.speakerOpenings), 'EA', r.speaker, fs));
    if (x.patch) {
      const tiers = r.patch, sf = n0(x.jobSf); let tier = null;
      if (tiers && tiers.length > 1 && !sf) flag('Patch and repair: enter the job SF to pick the tier (Rule 15).'); else if (tiers) tier = tiers.find((t) => sf <= t.max) || null;
      extra.push(line('Extras', `Patch and repair allowance${sf ? ` (${fmt(sf)} SF job)` : ''}`, 1, 'EA', tier?.price ?? null, fs));
      if (x.groundUp) flag('Patch and repair tiers on a ground-up job are unconfirmed (MF-27/33 still open on the v3.0 CHANGES tab): the older rule had none on a ground-up job of the smallest size.');
    }
    // the hotel nights are the estimator's (OR-08 is open); framing's own crew-days are shown as a hint
    if (job.far && n0(x.hotelDays)) {
      const days = r.production && framingLf ? Math.ceil(r2x(framingLf / r.production)) : null;
      flag(`How hotel days are set for Framing (the percentage on OVERALL RULES) is unconfirmed (OR-08 still open on the v3.0 CHANGES tab).${days === null ? '' : ` The framing alone is about ${fmt(days)} crew-day${days === 1 ? '' : 's'} (${fmt(framingLf)} LF ÷ ${fmt(r.production)} LF per day)${r.hotelMinDays && days < r.hotelMinDays ? `, fewer than the ${fmt(r.hotelMinDays)} OVERALL RULES asks for` : ''}.`}`);
    }
    return [...fm, ...dm, ...fl, ...dl, ...extra];
  },
};
