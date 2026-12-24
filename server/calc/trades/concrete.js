// Concrete Cutting, as the Concrete Cutting tab of the estimating sheet prices it: at cost (no Overhead & Insurance), trenching per LF,
// all-inclusive (cutting, rebar, dowels, epoxy, prep, vapor barrier, termite re-treatment and pourback; excavation and backfill are by
// the trade), and the tab's listed rates for cores, slab work and remobilization. Anything else is flagged for the estimator.
import { below } from '../sheet.js';
import { line, n0, extraInputs, extraRates, extraLines, allIn } from '../common.js';

const S = 'Concrete Cutting';
const EXTRAS = [
  { key: 'cores', unit: 'EA', label: 'Core drilling', find: /^core drilling/i, words: /\bcore/i },
  { key: 'slabLf', unit: 'LF', label: 'Slab removal and re-pour, structural concrete', find: /^slab removal/i, words: /slab removal|re-?pour/i },
  { key: 'noImpactLf', unit: 'LF', label: 'Trenching where impact tools are prohibited', find: /^trench where impact/i },
  { key: 'recessLf', unit: 'LF', label: 'Slab recess (walk-off mat)', find: /^slab recess/i, words: /recess|walk-?off/i },
  { key: 'remobs', unit: 'EA', label: 'Remobilizations', find: /^remobilization/i },
  { key: 'gpr', unit: 'EA', label: 'GPR / slab X-ray scans', find: /^gpr/i, help: 'An alternate: only when the plans call for it.' },
];
export default {
  key: 'concrete', title: 'CONCRETE CUTTING', matches: /concrete|trench|saw ?cut/i, sheet: S, overhead: false, hasAllIn: true,
  inputs: [
    ...extraInputs(EXTRAS),
    { key: 'trenchLf', type: 'number', unit: 'LF', label: 'Trenching', takeoff: true, words: /trench|saw ?cut|slab/i, help: 'Standard width is 18 inches: SF ÷ 1.5.' },
    { key: 'other', type: 'text', label: 'Other concrete work', help: 'Not priced by the sheet: flagged.' },
  ],
  rates: [{ key: 'trench', label: 'Trenching per LF (all-inclusive)', read: below(S, /^trenching cost$/i) }, ...extraRates(S, EXTRAS)],
  price(x, r, { flag, src }) {
    const out = [];
    if (n0(x.trenchLf)) out.push(allIn(line('Labor', 'Trenching, all-inclusive (cutting, rebar, dowels, epoxy, prep and pourback)', n0(x.trenchLf), 'LF', r.trench, src)));
    out.push(...extraLines(EXTRAS, x, r, src).map(allIn));
    if (String(x.other || '').trim()) flag(`Other concrete work is not priced by the sheet: ${String(x.other).slice(0, 160)}`);
    return out;
  },
};
