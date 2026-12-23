// Carpentry, as the Carpentry tab of the estimating sheet prices it: base (rubber or wood, material and labor), FRP panels (the
// sheet's panel formula plus two waste panels), and install-only items the client furnishes (restroom accessories and partitions,
// corner guards, fire extinguishers, mirrors, doors, lockers, kitchenette, solid surface, plastic laminate, truck unload, and fixture-plan
// days at the daily rate).
import { below, right, inRow, grab } from '../sheet.js';
import { line, n0, fmt, per, known } from '../common.js';

const S = 'Carpentry';
const days = (label) => right(S, /^fixture-plan install durations/i, label);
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
    { key: 'restrooms', type: 'number', unit: 'EA', label: 'Restrooms: accessories install (grab bars, dispensers, baby changer)' },
    { key: 'partitionRR', type: 'number', unit: 'EA', label: 'Restrooms with toilet partitions to install' },
    { key: 'cornerGuards', type: 'number', unit: 'EA', label: 'Corner guards', takeoff: true, words: /corner guard/i },
    { key: 'fireExt', type: 'number', unit: 'EA', label: 'Fire extinguishers', takeoff: true, words: /extinguish|\bfe\b|fec/i },
    { key: 'mirrors', type: 'number', unit: 'EA', label: 'Mirrors', takeoff: true, words: /mirror/i },
    { key: 'doors', type: 'number', unit: 'EA', label: 'Door leaves, frames and doors', takeoff: true, words: /door/i },
    { key: 'lockerBanks', type: 'number', unit: 'banks', label: 'Locker banks' },
    { key: 'kitchenette', type: 'check', label: 'Kitchenette cabinets and countertops', help: 'Any other cabinetry is flagged.' },
    { key: 'solidSurfaceSf', type: 'number', unit: 'SF', label: 'Solid surface install', takeoff: true, words: /solid surface|quartz|corian/i },
    { key: 'plamSf', type: 'number', unit: 'SF', label: 'Plastic laminate install', takeoff: true, words: /laminate|p-?lam/i },
    { key: 'truck', type: 'check', label: 'Truck unload (equipment listed and furniture on the fixture plan)' },
    ...FIXTURE_ITEMS.map((f) => ({ key: f.key, type: 'check', label: `Fixture plan: ${f.label}` })),
    { key: 'fixtureDays', type: 'number', unit: 'days', label: 'Other fixture-plan install days', help: 'Sales floor fixtures: estimate the days by the count; the estimator confirms.' },
  ],
  rates: [
    { key: 'rubberMat', label: 'Rubber base material per LF', read: right(S, /^rubber base$/i, /^material$/i) },
    { key: 'rubberLab', label: 'Rubber base labor per LF', read: right(S, /^rubber base$/i, /^labor$/i) },
    { key: 'woodMat', label: 'Wood base material per LF', read: right(S, /^wood base$/i, /^material$/i) },
    { key: 'woodLab', label: 'Wood base labor per LF', read: right(S, /^wood base$/i, /^labor$/i) },
    { key: 'frpMat', label: 'FRP material per panel', read: right(S, /^frp$/i, /^material$/i) },
    { key: 'frpLab', label: 'FRP labor per panel', read: right(S, /^frp$/i, /^labor$/i) },
    { key: 'frpSf', label: 'FRP SF per panel', read: (wb) => { const s = wb.sheet(S); return s ? grab(s.rowText(s.findAfter([/^frp$/i, /^material$/i])), /\/\s*(\d+)\s*\)/) : null; } },
    { key: 'frpWaste', label: 'FRP waste panels', read: (wb) => { const s = wb.sheet(S); return s ? grab(s.rowText(s.findAfter([/^frp$/i, /^material$/i])), /\+\s*(\d+)\s*waste/i) : null; } },
    { key: 'rr', label: 'Restroom accessories install per restroom', read: below(S, /^restroom accessories \(always/i) },
    { key: 'partitions', label: 'Toilet partitions install per restroom', read: inRow(S, /^toilet partitions install/i, /\$\s?([\d,]+)/) },
    { key: 'cornerGuard', label: 'Corner guard each', read: right(S, /^corner guards$/i, /^labor$/i) },
    { key: 'fireExt', label: 'Fire extinguisher each', read: right(S, /^fire ext$/i, /^labor$/i) },
    { key: 'mirror', label: 'Mirror install each', read: below(S, /^mirrors$/i) },
    { key: 'door', label: 'Frames and doors per leaf', read: below(S, /^frames and doors/i) },
    { key: 'locker', label: 'Lockers per bank', read: below(S, /^lockers install$/i) },
    { key: 'kitchenette', label: 'Kitchenette install', read: below(S, /^kitchen+et+e? install price$/i) },
    { key: 'solid', label: 'Solid surface install per SF', read: below(S, /^solid surface install$/i) },
    { key: 'plam', label: 'Plastic laminate install per SF', read: below(S, /^plastic laminate install$/i) },
    { key: 'truck', label: 'Truck unload', read: below(S, /^truck unload$/i) },
    { key: 'day', label: 'Fixture plan daily rate', read: below(S, /plan da[iy]ly rate$/i) },
    ...FIXTURE_ITEMS.map((f) => ({ key: `d_${f.key}`, label: `Fixture-plan days: ${f.label}`, read: days(f.find) })),
  ],
  price(x, r, { flag, src }) {
    const out = [], L = (g, d, q, u, rate) => { if (q) out.push(line(g, d, q, u, rate, src)); };
    L('Material', 'Rubber base and glue', n0(x.rubberBaseLf), 'LF', r.rubberMat); L('Labor', 'Install rubber base', n0(x.rubberBaseLf), 'LF', r.rubberLab);
    L('Material', 'Wood base', n0(x.woodBaseLf), 'LF', r.woodMat); L('Labor', 'Install wood base', n0(x.woodBaseLf), 'LF', r.woodLab);
    // FRP panels by the sheet's formula: SF ÷ SF per panel, rounded up, + the waste panels; either number missing leaves FRP unpriced
    if (n0(x.frpSf)) { const n = per(n0(x.frpSf), r.frpSf), panels = n === null || r.frpWaste === null ? null : n + r.frpWaste;
      const P = (g, d, rate) => out.push(line(g, d, panels, 'panel', rate, src));
      P('Material', `FRP panels: ${fmt(n0(x.frpSf))} SF ÷ ${known(r.frpSf)} SF, rounded up, + ${known(r.frpWaste)} waste panels (trim and adhesive included)`, r.frpMat); P('Labor', 'Install FRP', r.frpLab); }
    L('Labor', 'Restroom accessories install (client-provided)', n0(x.restrooms), 'RR', r.rr);
    L('Labor', 'Toilet partitions install', n0(x.partitionRR), 'RR', r.partitions);
    L('Labor', 'Corner guards install', n0(x.cornerGuards), 'EA', r.cornerGuard);
    L('Labor', 'Fire extinguishers install', n0(x.fireExt), 'EA', r.fireExt);
    L('Labor', 'Mirrors install', n0(x.mirrors), 'EA', r.mirror);
    L('Labor', 'Frames and doors install', n0(x.doors), 'leaf', r.door);
    L('Labor', 'Lockers install', n0(x.lockerBanks), 'bank', r.locker);
    if (x.kitchenette) L('Labor', 'Kitchenette cabinets and countertops install', 1, 'EA', r.kitchenette);
    L('Labor', 'Solid surface install', n0(x.solidSurfaceSf), 'SF', r.solid);
    L('Labor', 'Plastic laminate install', n0(x.plamSf), 'SF', r.plam);
    if (x.truck) L('Labor', 'Truck unload', 1, 'EA', r.truck);
    for (const f of FIXTURE_ITEMS) if (x[f.key]) L('Labor', `Fixture plan: ${f.label} (${r[`d_${f.key}`] === null ? '?' : fmt(r[`d_${f.key}`])} day${r[`d_${f.key}`] === 1 ? '' : 's'})`, r[`d_${f.key}`] ?? 1, 'day', r[`d_${f.key}`] === null ? null : r.day);
    if (n0(x.fixtureDays)) { L('Labor', 'Fixture plan: sales floor fixtures (days to confirm)', n0(x.fixtureDays), 'day', r.day); flag('Fixture-plan days for the sales floor are an estimate: confirm them.'); }
    return out;
  },
};
