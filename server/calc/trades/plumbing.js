// Plumbing, as the Plumbing tab of the estimating sheet prices it: every fixture at a live price by spec, its rough-in priced 1:1
// with the fixture, each lav or sink to install, sanitary and water piping at a live price per LF, and the permit on every proposal.
import { right } from '../sheet.js';
import { line, n0 } from '../common.js';

const S = 'Plumbing';
export default {
  key: 'plumbing', title: 'PLUMBING', matches: /plumb/i, sheet: S, overhead: true,
  inputs: [
    { key: 'fixtures', type: 'rows', label: 'Fixtures and water heaters (live price by spec, no alternates)', takeoff: 'count', words: /toilet|\bwc\b|lav|sink|urinal|heater|ewh|fixture|drinking|mop/i, columns: [
      { key: 'tag', type: 'text', label: 'Fixture' }, { key: 'count', type: 'number', label: 'Count' }, { key: 'price', type: 'number', unit: '$', label: 'Live price each' }, { key: 'lav', type: 'check', label: 'Lav or sink' } ] },
    { key: 'sanitaryLf', type: 'number', unit: 'LF', label: 'Sanitary piping', takeoff: true, words: /sanitary|waste|vent|pvc/i },
    { key: 'sanitaryRate', type: 'number', unit: '$/LF', label: 'Sanitary piping, live price per LF' },
    { key: 'waterLf', type: 'number', unit: 'LF', label: 'Water piping', takeoff: true, words: /water|copper|pex/i },
    { key: 'waterRate', type: 'number', unit: '$/LF', label: 'Water piping, live price per LF' },
    { key: 'permit', type: 'check', label: 'Permit', default: true, help: 'On every plumbing proposal.' },
  ],
  rates: [
    { key: 'lav', label: 'Lav or sink install each', read: right(S, /^lav \/ sink install$/i) },
    { key: 'permit', label: 'Plumbing permit', read: right(S, /^permit$/i) },
  ],
  price(x, r, { flag, src }) {
    const out = [], live = 'Live price entered by the estimator';
    let lavs = 0;
    (x.fixtures || []).forEach((f, i) => { const n = n0(f.count); if (!n) return; const name = String(f.tag || `Fixture ${i + 1}`).slice(0, 60), p = n0(f.price) || null;
      if (!p) flag(`${name}: needs a live price by spec.`);
      out.push(line('Material', `${name} (live price by spec)`, n, 'EA', p, live));
      out.push(line('Labor', `${name}: rough-in, priced 1:1 with the fixture`, n, 'EA', p, 'Live price entered by the estimator (rough-in 1:1 with the fixture, per the sheet)'));
      if (f.lav) lavs += n; });
    if (lavs) out.push(line('Labor', 'Install lavs and sinks', lavs, 'EA', r.lav, src));
    for (const [k, what] of [['sanitary', 'Sanitary piping'], ['water', 'Water piping']]) { const lf = n0(x[`${k}Lf`]); if (!lf) continue; const p = n0(x[`${k}Rate`]) || null; if (!p) flag(`${what}: needs a live price per LF and the material (PVC or copper).`); out.push(line('Material', `${what} (live price)`, lf, 'LF', p, live)); }
    if (x.permit !== false && out.length) out.push(line('Extras', 'Permit', 1, 'EA', r.permit, src));
    return out;
  },
};
