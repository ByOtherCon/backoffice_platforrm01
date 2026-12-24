// Concrete Cutting, as the Concrete Cutting tab of the estimating sheet prices it, at cost (no Overhead & Insurance, as OVERALL RULES and
// the tab say): trenching per LF, all-inclusive (cutting, rebar, dowels, epoxy, prep, vapor barrier, termite re-treatment and pourback),
// with trench area turned into LF at the sheet's standard width; the v3.0 rates for core drilling, slab removal and re-pour, trench where
// impact tools are prohibited, slab recess and remobilization; and GPR / slab X-ray only when the plans call for it (an alternate otherwise).
// The all-in rates are labor and material in one, so the night differential cannot be taken on their labor share until the sheet gives it.
// Any other concrete work is flagged for the estimator.
import { below, right, inRow } from '../sheet.js';
import { line, n0, fmt, rateText } from '../common.js';

const S = 'Concrete Cutting';
const allIn = (...a) => ({ ...line('Labor', ...a), allIn: true });
// text from the tab (a rule the estimator must see, not a price), as { text }, or null when the tab does not say it
const said = (re) => (wb) => { const s = wb.sheet(S), m = (s ? s.rowText(s.find(re)) : '').match(re); return m ? { text: m[0].replace(/\s*—\s*/g, ' — ').trim() } : null; };
// the material list: "assuming that the trench is 4" deep ... if its more than 4 yards a truck will be needed" → { depth: 4, yards: 4 }
const truckRule = (wb) => { const s = wb.sheet(S), t = s ? s.rowText(s.find(/a truck will be needed/i)) : '';
  const d = t.match(/trench is\s*(\d+(?:\.\d+)?)\s*(?:"|″|”|in)/i), y = t.match(/more than\s*(\d+(?:\.\d+)?)\s*(?:cubic\s*)?yards?\b[^.]*truck/i);
  return d && y ? { depth: Number(d[1]), yards: Number(y[1]) } : null; };
const used = (...keys) => (x) => keys.some((k) => n0(x[k]));

export default {
  key: 'concrete', title: 'CONCRETE CUTTING', matches: /concrete|trench|saw ?cut/i, sheet: S, overhead: false,
  allInQuestion: 'CC-09 still open on the v3.0 CHANGES tab',   // what share of the all-in rate is labor
  inputs: [
    { key: 'trenchLf', type: 'number', unit: 'LF', label: 'Trenching', takeoff: true, words: /^(?!.*impact).*(?:trench|saw ?cut)/i },
    { key: 'trenchSf', type: 'number', unit: 'SF', label: 'Trenching by area', help: 'Turned into LF at the standard trench width on the sheet.', takeoff: true, words: /^(?!.*impact).*trench/i },
    { key: 'noImpactLf', type: 'number', unit: 'LF', label: 'Trench where impact tools are prohibited', help: 'Enter these LF here, not in Trenching.', takeoff: true, words: /no[- ]?impact|impact tools|impact.*prohibit|prohibit.*impact/i },
    { key: 'cores', type: 'number', unit: 'EA', label: 'Core drilling (cores)', takeoff: true, words: /\bcore/i },
    { key: 'slabLf', type: 'number', unit: 'LF', label: 'Slab removal & re-pour / structural concrete', takeoff: true, words: /slab (?:removal|re-?pour)|structural concrete/i },
    { key: 'slabSf', type: 'number', unit: 'SF', label: 'Slab removal & re-pour by area', help: 'Turned into LF at the standard trench width (not confirmed on the sheet: flagged).', takeoff: true, words: /slab (?:removal|re-?pour)|structural concrete/i },
    { key: 'recessLf', type: 'number', unit: 'LF', label: 'Slab recess (walk-off mat)', help: 'LF of the recess (the sheet\'s example uses the perimeter: 4\' × 6\' = 20 LF).', takeoff: true, words: /recess|walk-?off/i },
    { key: 'remobs', type: 'number', unit: 'EA', label: 'Remobilizations', help: 'Each time the crew comes back.' },
    { key: 'gprScans', type: 'number', unit: 'EA', label: 'GPR / slab X-ray scans', help: 'An alternate only, unless the plans call for it.', takeoff: true, words: /\bgpr\b|(?:slab|concrete)\s*x-?ray|x-?ray\s*scan/i },
    { key: 'gprOnPlans', type: 'check', label: 'GPR / slab X-ray called out on the plans', help: 'Ticked: priced. Not ticked: given as an alternate, not included.' },
    { key: 'other', type: 'text', label: 'Other concrete work not on the sheet (e.g. trench deeper than 4")', help: 'Not priced: flagged.' },
  ],
  // the v3.0 rates are reported missing only when their box is used (an older sheet does not have them)
  rates: [
    { key: 'trench', label: 'Trenching per LF (all-inclusive)', read: below(S, /^trenching cost$/i) },
    { key: 'sfPerLf', label: 'Trench SF per LF (standard width)', read: inRow(S, /standard width/i, /LF\s*=\s*SF\s*(?:÷|\/)\s*(\d+(?:\.\d+)?)/i), when: used('trenchSf', 'slabSf') },
    { key: 'core', label: 'Core drilling per core', read: right(S, /^core drilling\b/i), when: used('cores') },
    { key: 'slab', label: 'Slab removal & re-pour / structural concrete per LF', read: right(S, /^slab removal/i), when: used('slabLf', 'slabSf') },
    { key: 'noImpact', label: 'Trench where impact tools are prohibited per LF', read: right(S, /^trench where impact tools/i), when: used('noImpactLf') },
    { key: 'remob', label: 'Remobilization each', read: right(S, /^remobili[sz]ation\b/i), when: used('remobs') },
    { key: 'recess', label: 'Slab recess (walk-off mat) per LF', read: right(S, /^slab recess/i), when: used('recessLf') },
    { key: 'gpr', label: 'GPR / slab X-ray per scan (alternate)', read: right(S, /^gpr\b/i), when: used('gprScans') },
    { key: 'excludes', label: 'Trenching exclusions', read: said(/excavation[^.]*not included[^.]*/i), when: () => false },
    { key: 'truck', label: 'Pourback truck rule (material list)', read: truckRule, when: () => false },
  ],
  price(x, r, { flag, src }) {
    const out = [], toLf = (sf) => (r.sfPerLf ? sf / r.sfPerLf : null), byArea = (sf) => `${fmt(sf)} SF ÷ ${r.sfPerLf ? fmt(r.sfPerLf) : '?'} = ${r.sfPerLf ? fmt(sf / r.sfPerLf) : '?'} LF`;
    const lf = n0(x.trenchLf), sf = n0(x.trenchSf), noImpact = n0(x.noImpactLf);
    const what = 'all-inclusive (cutting, rebar, dowels, epoxy, prep, 6-mil vapor barrier, termite re-treatment and pourback)';
    if (lf) out.push(allIn(`Trenching, ${what}`, lf, 'LF', r.trench, src));
    if (sf) out.push(allIn(`Trenching by area (${byArea(sf)}), ${what}`, toLf(sf), 'LF', r.trench, src));
    if (sf && !r.sfPerLf) flag('Trenching by area: the standard trench width (LF = SF ÷ width) was not found on the sheet, so it is not priced.');
    if (noImpact) out.push(allIn('Trench where impact tools are prohibited (all-inclusive)', noImpact, 'LF', r.noImpact, src));
    if ((lf || sf || noImpact) && r.excludes) flag(`Exclusion for the proposal: ${r.excludes.text}.`);
    // the material list asks for a truck over so many yards of pourback (trench width × depth); the sheet has no truck rate
    const trenchLf = lf + noImpact + (toLf(sf) || 0), cy = r.truck && r.sfPerLf ? (trenchLf * r.sfPerLf * (r.truck.depth / 12)) / 27 : 0;
    if (r.truck && cy > r.truck.yards) flag(`About ${fmt(cy, 1)} CY of pourback (${fmt(trenchLf)} LF × ${fmt(r.sfPerLf)} ft × ${fmt(r.truck.depth)}" deep): more than ${fmt(r.truck.yards)} yards, so a truck is needed (Concrete Cutting material list). There is no truck rate on the sheet.`);
    if (n0(x.cores)) out.push(allIn('Core drilling', n0(x.cores), 'EA', r.core, src));
    const slabLf = n0(x.slabLf), slabSf = n0(x.slabSf);
    if (slabLf) out.push(allIn('Slab removal & re-pour / structural concrete', slabLf, 'LF', r.slab, src));
    if (slabSf) { out.push(allIn(`Slab removal & re-pour / structural concrete by area (${byArea(slabSf)})`, toLf(slabSf), 'LF', r.slab, src));
      flag(`Slab area turned into LF at the trench width (SF ÷ ${r.sfPerLf ? fmt(r.sfPerLf) : '?'}); confirm (CC-06 still open on the v3.0 CHANGES tab).`); }
    if (n0(x.recessLf)) { out.push(allIn('Slab recess (walk-off mat)', n0(x.recessLf), 'LF', r.recess, src)); flag('Slab recess: what the LF is measured on (the recess perimeter?) is not confirmed (CC-10 still open on the v3.0 CHANGES tab).'); }
    if (n0(x.remobs)) out.push(line('Extras', 'Remobilization', n0(x.remobs), 'EA', r.remob, src));
    const scans = n0(x.gprScans);
    if (scans && x.gprOnPlans) out.push(line('Extras', 'GPR / slab X-ray (called out on the plans)', scans, 'EA', r.gpr, src));
    else if (scans) flag(`Alternate, not included: GPR / slab X-ray, ${fmt(scans)} scan${scans === 1 ? '' : 's'} × ${r.gpr === null ? 'a rate not found on the sheet' : `${rateText(r.gpr)} = ${rateText(scans * r.gpr)}`} (only when the plans call for it).`);
    if (String(x.other || '').trim()) flag(`Other concrete work is not priced by the sheet: ${String(x.other).slice(0, 160)}`);
    return out;
  },
};
