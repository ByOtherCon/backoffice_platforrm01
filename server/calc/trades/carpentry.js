// Carpentry, as the Carpentry tab of the estimating sheet prices it: base (rubber or wood, material and labor), FRP panels (the
// sheet's panel formula plus two waste panels), and install-only items the client furnishes (restroom accessories and partitions,
// corner guards, fire extinguishers, mirrors, doors, lockers, kitchenette, solid surface, plastic laminate, truck unload, and fixture-plan
// days at the daily rate).
import { below, right, inRow, grab } from '../sheet.js';
import { line, n0, fmt, per, known, extraInputs, extraRates, extraLines } from '../common.js';

const S = 'Carpentry';
const days = (label) => right(S, /^fixture-plan install durations/i, label);
const EXTRAS = [
  { key: 'linoleumSf', unit: 'SF', label: 'Linoleum / Marmoleum wainscot install', find: /^linoleum/i, words: /linoleum|marmoleum/i },
  { key: 'chairRailLf', unit: 'LF', label: 'Chair rail install', find: /^chair rail/i, words: /chair rail/i },
  { key: 'artPanels', unit: 'EA', label: 'Art panels install', find: /^art panels/i, words: /art panel/i },
  { key: 'splashGuards', unit: 'EA', label: 'Splash guards install', find: /^splash guards/i, words: /splash/i },
  { key: 'millworkSf', unit: 'SF', label: 'Millwork wall or ceiling panels install (owner-furnished)', find: /^millwork wall/i, words: /millwork.*panel/i },
  { key: 'smallInstalls', unit: 'EA', label: 'Small installs and hardware on existing doors', find: /^small installs/i },
];
const panelSf = (size) => (wb) => { const s = wb.sheet(S); return s ? grab(s.rowText(s.below(s.find(/^frp$/i))), new RegExp(`${size}\\s*=\\s*(\\d+)\\s*SF`, 'i')) : null; };
export const FIXTURE_ITEMS = [
  { key: 'mgrOffice', label: 'Manager office shelving and desk', find: /^mgr office/i },
  { key: 'boh', label: 'BOH shelving', find: /^boh shelving/i },
  { key: 'pipp', label: 'PIPP system or rolling racks', find: /^pipp/i },
  { key: 'cashwrap', label: 'Cashwrap or backwrap', find: /^cashwrap/i },
];
export default {
  key: 'carpentry', title: 'CARPENTRY', matches: /carpent|millwork|finish carp/i, sheet: S, overhead: true,
  inputs: [
    { key: 'rubberBaseLf', type: 'number', unit: 'LF', label: 'Rubber (vinyl) base', takeoff: true, words: /rubber|vinyl|\brb\b|base/i },
    { key: 'woodBaseLf', type: 'number', unit: 'LF', label: 'Wood base', takeoff: true, words: /wood base/i },
    { key: 'frpSf', type: 'number', unit: 'SF', label: 'FRP', takeoff: true, words: /frp/i },
    { key: 'frpSize', type: 'select', label: 'FRP panel', options: ['4x8', '4x9'], default: '4x8' },
    { key: 'frpBrandRate', type: 'number', unit: '$/panel', label: 'Brand-name FRP, live price per panel', help: 'Only when the plans name a brand. Trim and adhesive are then live prices too.' },
    { key: 'restrooms', type: 'number', unit: 'EA', label: 'Restrooms: accessories install (grab bars, dispensers, baby changer)' },
    { key: 'partitionRR', type: 'number', unit: 'EA', label: 'Restrooms with toilet partitions to install' },
    { key: 'cornerGuards', type: 'number', unit: 'EA', label: 'Corner guards', takeoff: true, words: /corner guard/i },
    { key: 'fireExt', type: 'number', unit: 'EA', label: 'Fire extinguishers', takeoff: true, words: /extinguish|\bfe\b|fec/i },
    { key: 'mirrors', type: 'number', unit: 'EA', label: 'Mirrors', takeoff: true, words: /mirror/i },
    { key: 'doors', type: 'number', unit: 'EA', label: 'Single doors and frames', takeoff: true, words: /door/i },
    { key: 'doubleDoors', type: 'number', unit: 'EA', label: 'Double doors and frames' },
    { key: 'lockerBanks', type: 'number', unit: 'banks', label: 'Locker banks' },
    { key: 'kitchenette', type: 'check', label: 'Kitchenette cabinets and countertops', help: 'Any other cabinetry is flagged.' },
    { key: 'solidSurfaceLf', type: 'number', unit: 'LF', label: 'Solid surface install', takeoff: true, words: /solid surface|quartz|corian/i },
    { key: 'plamSf', type: 'number', unit: 'SF', label: 'Plastic laminate install', takeoff: true, words: /laminate|p-?lam/i },
    ...extraInputs(EXTRAS),
    { key: 'lift', type: 'check', label: 'Lift', help: 'Only when Carpentry works high alone. Leave off when Framing carries the shared lift.' },
    { key: 'truck', type: 'check', label: 'Truck unload (equipment listed and furniture on the fixture plan)' },
    ...FIXTURE_ITEMS.map((f) => ({ key: f.key, type: 'check', label: `Fixture plan: ${f.label}` })),
    { key: 'fixtureDays', type: 'number', unit: 'days', label: 'Other fixture-plan install days', help: 'Sales floor fixtures: estimate the days by the count; the estimator confirms.' },
  ],
  rates: [
    { key: 'rubberMat', label: 'Rubber base material per LF', read: right(S, /^rubber base$/i, /^material$/i) },
    { key: 'rubberLab', label: 'Rubber base labor per LF', read: right(S, /^rubber base$/i, /^labor$/i) },
    { key: 'woodMat', label: 'Wood base material per LF', read: right(S, /^wood base$/i, /^material$/i) },
    { key: 'woodLab', label: 'Wood base labor per LF', read: right(S, /^wood base$/i, /^labor$/i) },
    { key: 'frpMat', label: 'FRP material per panel', read: below(S, /^frp$/i) },
    { key: 'frpLab', label: 'FRP labor per panel', read: right(S, /^frp$/i, /^labor$/i) },
    { key: 'frpSf', label: 'FRP SF per panel', read: panelSf('4x8') },
    { key: 'frpSf9', label: 'FRP SF per 4x9 panel', read: panelSf('4x9') },
    { key: 'frpBrandLab', label: 'Brand-name FRP labor per panel', read: (wb) => { const s = wb.sheet(S); return s ? grab(s.rowText(s.findAfter([/^frp$/i, /^labor$/i])), /brand-name FRP\D*\$\s?(\d+)/i) : null; } },
    ...extraRates(S, EXTRAS), { key: 'lift', label: 'Carpentry lift', read: inRow(S, /^lift \(carpentry only/i, /\$\s?([\d,]+)/) },
    { key: 'frpWaste', label: 'FRP waste panels', read: (wb) => { const s = wb.sheet(S); return s ? grab(s.rowText(s.below(s.find(/^frp$/i))), /\+\s*(\d+)\s*waste/i) : null; } },
    { key: 'rr', label: 'Restroom accessories install per restroom', read: below(S, /^restroom accessories \(always/i) },
    { key: 'partitions', label: 'Toilet partitions install per restroom', read: inRow(S, /^toilet partitions install/i, /\$\s?([\d,]+)/) },
    { key: 'cornerGuard', label: 'Corner guard each', read: right(S, /^corner guards$/i, /^labor$/i) },
    { key: 'fireExt', label: 'Fire extinguisher each', read: right(S, /^fire ext$/i, /^labor$/i) },
    { key: 'mirror', label: 'Mirror install each', read: below(S, /^mirrors$/i) },
    { key: 'door', label: 'Single door and frame', read: inRow(S, /single door \+ frame/i, /\$\s?([\d,]+)\s*\/\s*single door/i) },
    { key: 'doubleDoor', label: 'Double door and frame', read: inRow(S, /double door \+ frame/i, /\$\s?([\d,]+)\s*\/\s*double door/i) },
    { key: 'locker', label: 'Lockers per bank', read: below(S, /^lockers install$/i) },
    { key: 'kitchenette', label: 'Kitchenette install', read: below(S, /^kitchen+et+e? install price$/i) },
    { key: 'solid', label: 'Solid surface install per LF', read: below(S, /^solid surface install$/i) },
    { key: 'plam', label: 'Plastic laminate install per SF', read: below(S, /^plastic laminate install$/i) },
    { key: 'truck', label: 'Truck unload', read: below(S, /^truck unload$/i) },
    { key: 'day', label: 'Fixture plan daily rate', read: below(S, /^fi?xture plan da[iy]ly rate/i) },
    ...FIXTURE_ITEMS.map((f) => ({ key: `d_${f.key}`, label: `Fixture-plan days: ${f.label}`, read: days(f.find) })),
  ],
  price(x, r, { flag, src }) {
    const out = [], L = (g, d, q, u, rate) => { if (q) out.push(line(g, d, q, u, rate, src)); };
    L('Material', 'Rubber base and glue', n0(x.rubberBaseLf), 'LF', r.rubberMat); L('Labor', 'Install rubber base', n0(x.rubberBaseLf), 'LF', r.rubberLab);
    L('Material', 'Wood base', n0(x.woodBaseLf), 'LF', r.woodMat); L('Labor', 'Install wood base', n0(x.woodBaseLf), 'LF', r.woodLab);
    // FRP panels by the sheet's formula: SF ÷ SF per panel, rounded up, + the waste panels; either number missing leaves FRP unpriced
    if (n0(x.frpSf)) { const size = x.frpSize || '4x8', cover = size === '4x9' ? r.frpSf9 : r.frpSf, brand = n0(x.frpBrandRate) || null, n = per(n0(x.frpSf), cover), panels = n === null || r.frpWaste === null ? null : n + r.frpWaste;
      const P = (g, d, rate) => out.push(line(g, d, panels, 'panel', rate, src));
      P('Material', `FRP panels ${size}: ${fmt(n0(x.frpSf))} SF ÷ ${known(cover)} SF, rounded up, + ${known(r.frpWaste)} waste panels (${brand ? 'brand name, live price' : 'trim and adhesive included'})`, brand ?? r.frpMat); P('Labor', `Install FRP${brand ? ', brand name' : ''}`, brand ? r.frpBrandLab : r.frpLab);
      if (brand) flag('Brand-name FRP: add the trim and adhesive at live prices.'); }
    L('Labor', 'Restroom accessories install (client-provided)', n0(x.restrooms), 'RR', r.rr);
    L('Labor', 'Toilet partitions install', n0(x.partitionRR), 'RR', r.partitions);
    L('Labor', 'Corner guards install', n0(x.cornerGuards), 'EA', r.cornerGuard);
    L('Labor', 'Fire extinguishers install', n0(x.fireExt), 'EA', r.fireExt);
    L('Labor', 'Mirrors install', n0(x.mirrors), 'EA', r.mirror);
    L('Labor', 'Single doors and frames install', n0(x.doors), 'EA', r.door);
    L('Labor', 'Double doors and frames install', n0(x.doubleDoors), 'EA', r.doubleDoor);
    L('Labor', 'Lockers install', n0(x.lockerBanks), 'bank', r.locker);
    if (x.kitchenette) L('Labor', 'Kitchenette cabinets and countertops install', 1, 'EA', r.kitchenette);
    L('Labor', 'Solid surface install', n0(x.solidSurfaceLf), 'LF', r.solid);
    L('Labor', 'Plastic laminate install', n0(x.plamSf), 'SF', r.plam);
    out.push(...extraLines(EXTRAS, x, r, src));
    if (x.lift) L('Extras', 'Lift', 1, 'EA', r.lift);
    if (x.truck) L('Labor', 'Truck unload', 1, 'EA', r.truck);
    for (const f of FIXTURE_ITEMS) if (x[f.key]) L('Labor', `Fixture plan: ${f.label} (${r[`d_${f.key}`] === null ? '?' : fmt(r[`d_${f.key}`])} day${r[`d_${f.key}`] === 1 ? '' : 's'})`, r[`d_${f.key}`] ?? 1, 'day', r[`d_${f.key}`] === null ? null : r.day);
    if (n0(x.fixtureDays)) { L('Labor', 'Fixture plan: sales floor fixtures (days to confirm)', n0(x.fixtureDays), 'day', r.day); flag('Fixture-plan days for the sales floor are an estimate: confirm them.'); }
    return out;
  },
};
