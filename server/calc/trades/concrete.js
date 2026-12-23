// Concrete Cutting, as the Concrete Cutting tab of the estimating sheet prices it: trenching per LF, all-inclusive (cutting, rebar,
// dowels, epoxy, prep and pourback). Any other concrete work is flagged for the estimator.
import { below } from '../sheet.js';
import { line, n0 } from '../common.js';

const S = 'Concrete Cutting';
export default {
  key: 'concrete', title: 'CONCRETE CUTTING', matches: /concrete|trench|saw ?cut/i, sheet: S, overhead: true,
  inputs: [
    { key: 'trenchLf', type: 'number', unit: 'LF', label: 'Trenching', takeoff: true, words: /trench|saw ?cut|slab/i },
    { key: 'other', type: 'text', label: 'Other concrete work (slab sawcut or removal, core drilling, trench deeper than 4")', help: 'Not priced by the sheet: flagged.' },
  ],
  rates: [{ key: 'trench', label: 'Trenching per LF (all-inclusive)', read: below(S, /^trenching cost$/i) }],
  price(x, r, { flag, src }) {
    const out = [];
    if (n0(x.trenchLf)) out.push(line('Labor', 'Trenching, all-inclusive (cutting, rebar, dowels, epoxy, prep and pourback)', n0(x.trenchLf), 'LF', r.trench, src));
    if (String(x.other || '').trim()) flag(`Other concrete work is not priced by the sheet: ${String(x.other).slice(0, 160)}`);
    return out;
  },
};
