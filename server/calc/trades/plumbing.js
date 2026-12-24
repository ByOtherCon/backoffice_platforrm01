// Plumbing, as the Plumbing tab of the estimating sheet prices it: every fixture at a live price by spec, its rough-in priced 1:1
// with the fixture (the connection only), each fixture to set, TMVs, sanitary, vent and water piping at the tab's price per LF and size,
// P-traps, and the permit on every proposal.
import { right, inRow } from '../sheet.js';
import { line, n0, allIn } from '../common.js';

const S = 'Plumbing';
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const PIPES = ['4" DWV', '2" DWV', '1" DWV', '1" CPVC', '3/4" CPVC', '1/2" CPVC'];
// "4" DWV $3.10/LF · 2" DWV $2.00/LF": the price written after the size (a 2" is not read out of 1/2")
const pipe = (p) => inRow(S, / DWV$/.test(p) ? /^sanitary piping$/i : /^water piping$/i, new RegExp(`(?:^|[^\\d/])${esc(p)}\\s*\\$\\s?([\\d.]+)`, 'i'));
export default {
  key: 'plumbing', title: 'PLUMBING', matches: /plumb/i, sheet: S, overhead: true, hasAllIn: true,
  inputs: [
    { key: 'fixtures', type: 'rows', label: 'Fixtures and water heaters (live price by spec, no alternates)', takeoff: 'count', words: /toilet|\bwc\b|lav|sink|urinal|heater|ewh|fixture|drinking|mop/i, columns: [
      { key: 'tag', type: 'text', label: 'Fixture' }, { key: 'count', type: 'number', label: 'Count' }, { key: 'price', type: 'number', unit: '$', label: 'Live price each' } ] },
    { key: 'tmvs', type: 'number', unit: 'EA', label: 'Thermostatic mixing valves (one per sink)' },
    { key: 'piping', type: 'rows', label: 'Sanitary, vent and water piping', takeoff: 'lf', words: /sanitary|waste|vent|pvc|dwv|cpvc|water|pipe/i, columns: [
      { key: 'tag', type: 'text', label: 'Run' }, { key: 'pipe', type: 'select', label: 'Pipe', options: [...PIPES, 'Other'], default: PIPES[0] }, { key: 'lf', type: 'number', unit: 'LF', label: 'Length' }, { key: 'rate', type: 'number', unit: '$/LF', label: 'Live price (Other only)' } ] },
    { key: 'traps', type: 'number', unit: 'EA', label: 'P-traps' },
    { key: 'returnTrips', type: 'number', unit: 'EA', label: 'Return trips for inspection' },
    { key: 'permit', type: 'check', label: 'Permit', default: true, help: 'On every plumbing proposal.' },
  ],
  rates: [
    { key: 'lav', label: 'Fixture set each', read: right(S, /^lav \/ sink install$/i) },
    { key: 'tmv', label: 'TMV per sink', read: inRow(S, /^lav \/ sink install$/i, /TMV\s*\$\s?([\d,]+)/i) },
    ...PIPES.map((p) => ({ key: `p_${p}`, label: `${p} pipe per LF`, read: pipe(p) })),
    { key: 'trap', label: 'P-trap each', read: inRow(S, /^sanitary piping$/i, /P-traps?\s*\$\s?([\d.]+)/i) },
    { key: 'returnTrip', label: 'Return trip / inspection', read: right(S, /^return trip/i) },
    { key: 'permit', label: 'Plumbing permit', read: right(S, /^permit$/i) },
  ],
  price(x, r, { flag, src }) {
    const out = [], live = 'Live price entered by the estimator';
    let set = 0;
    (x.fixtures || []).forEach((f, i) => { const n = n0(f.count); if (!n) return; const name = String(f.tag || `Fixture ${i + 1}`).slice(0, 60), p = n0(f.price) || null;
      if (!p) flag(`${name}: needs a live price by spec.`);
      out.push(line('Material', `${name} (live price by spec)`, n, 'EA', p, live));
      out.push(allIn(line('Labor', `${name}: rough-in, priced 1:1 with the fixture`, n, 'EA', p, 'Live price entered by the estimator (rough-in 1:1 with the fixture, per the sheet)')));
      set += n; });
    if (set) out.push(line('Labor', 'Set fixtures', set, 'EA', r.lav, src));
    if (n0(x.tmvs)) out.push(line('Labor', 'Thermostatic mixing valves', n0(x.tmvs), 'EA', r.tmv, src));
    (x.piping || []).forEach((p, i) => { const lf = n0(p.lf); if (!lf) return; const other = p.pipe === 'Other', name = String(p.tag || `Piping ${i + 1}`).slice(0, 60);
      if (other && !n0(p.rate)) flag(`${name}: needs a live price per LF and the material.`);
      out.push(line('Material', `${name}: ${other ? 'other pipe (live price)' : p.pipe}`, lf, 'LF', other ? n0(p.rate) || null : r[`p_${p.pipe}`], other ? live : src)); });
    if (n0(x.traps)) out.push(line('Material', 'P-traps', n0(x.traps), 'EA', r.trap, src));
    if (n0(x.returnTrips)) out.push(line('Extras', 'Return trip / inspection', n0(x.returnTrips), 'EA', r.returnTrip, src));
    if (x.permit !== false && out.length) out.push(line('Extras', 'Permit', 1, 'EA', r.permit, src));
    return out;
  },
};
