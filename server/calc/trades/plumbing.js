// Plumbing, as the Plumbing tab of the estimating sheet prices it: every fixture at a live price by spec, its rough-in priced 1:1 with
// the fixture, the fixture set on every fixture, a TMV on every lav or sink, sanitary/vent (DWV) and water (CPVC) piping at the sheet's
// rates per LF by size (a live price for a size the sheet does not have), P-traps, return trips / inspections, and the permit on every
// proposal. The piping rates are priced as material: the sheet gives no labor to run pipe yet (flagged).
import { right, inRow, sizesInRow, sizeKey, SIZE } from '../sheet.js';
import { line, n0 } from '../common.js';

const S = 'Plumbing';
const DWV = 'DWV (sanitary/vent)', CPVC = 'CPVC (water)', SHORT = { [DWV]: 'DWV', [CPVC]: 'CPVC' };
const SIZES = ['', '1/2"', '3/4"', '1"', '1-1/4"', '1-1/2"', '2"', '3"', '4"', '6"'];
// The material of a piping row: as chosen, or else from its name (a takeoff line such as '4" PVC sanitary'). CPVC, DWV and PVC (the DWV
// pipe) name the material. Copper and PEX are not on the sheet, and PVC for water is not DWV, so those get no material (the row is flagged
// and stays unpriced unless a live price is entered). Words that only say what the pipe is for (water, sanitary, waste, vent) give the
// material the sheet uses for it, marked guessed so it is flagged to confirm.
const kindOf = (p) => {
  if (p.kind) return { kind: p.kind };
  const t = String(p.tag || '');
  if (/\bcpvc\b/i.test(t)) return { kind: CPVC };
  if (/copper|\bpex\b/i.test(t)) return { kind: '', notOnSheet: true };
  if (/\bdwv\b/i.test(t)) return { kind: DWV };
  if (/\bpvc\b/i.test(t)) return /water/i.test(t) ? { kind: '' } : { kind: DWV };
  if (/water/i.test(t)) return { kind: CPVC, guessed: true };
  if (/sanitary|waste|vent/i.test(t)) return { kind: DWV, guessed: true };
  return { kind: '' };
};
// the size: as chosen, or else from its name ('1 1/2" CPVC' is 1-1/2", never 1/2")
const SIZE_IN_NAME = new RegExp(`(${SIZE})\\s*(?:"|″|”|in\\b|inch)`, 'i');
const sizeOf = (p) => sizeKey(p.size) || sizeKey(String(p.tag || '').match(SIZE_IN_NAME)?.[1]);
// Piping entered before piping by size (the old Sanitary and Water piping boxes, still on saved leads): turned into piping rows with no
// size, so they are flagged and priced only at the live price that was entered with them, as they were before.
const LEGACY = [['sanitaryLf', 'sanitaryRate', 'Sanitary piping (entered before piping by size)', DWV], ['waterLf', 'waterRate', 'Water piping (entered before piping by size)', '']];
export const upgrade = (x = {}) => {
  const old = LEGACY.filter(([lf]) => n0(x[lf])); if (!old.length) return x;
  const o = { ...x, piping: [...old.map(([lf, rate, tag, kind]) => ({ tag, kind, size: '', lf: n0(x[lf]), price: n0(x[rate]) || null })), ...(Array.isArray(x.piping) ? x.piping : [])] };
  for (const [lf, rate] of LEGACY) { o[lf] = null; o[rate] = null; }
  return o;
};
const names = (list) => [...new Set(list)].join(', ');
export default {
  key: 'plumbing', title: 'PLUMBING', matches: /plumb/i, sheet: S, overhead: true,
  inputs: [
    { key: 'fixtures', type: 'rows', label: 'Fixtures and water heaters (live price by spec, no alternates)', takeoff: 'count', words: /toilet|\bwc\b|lav|sink|urinal|heater|ewh|fixture|drinking|mop/i, columns: [
      { key: 'tag', type: 'text', label: 'Fixture' }, { key: 'count', type: 'number', label: 'Count' }, { key: 'price', type: 'number', unit: '$', label: 'Live price each' }, { key: 'lav', type: 'check', label: 'Lav or sink (TMV)' } ] },
    { key: 'piping', type: 'rows', label: 'Piping (the LF of all sanitary, vent and water piping, with the material and size)', takeoff: 'lf', words: /sanitary|waste|vent|dwv|pvc|water|copper|pex|piping/i, columns: [
      { key: 'tag', type: 'text', label: 'Piping' }, { key: 'kind', type: 'select', label: 'Material', options: ['', DWV, CPVC], default: '' }, { key: 'size', type: 'select', label: 'Size', options: SIZES, default: '' },
      { key: 'lf', type: 'number', label: 'LF' }, { key: 'price', type: 'number', unit: '$/LF', label: 'Live price per LF, only for a size the sheet has no rate for' } ] },
    { key: 'pTraps', type: 'number', unit: 'EA', label: 'P-traps', takeoff: true, words: /p-?trap/i },
    { key: 'returnTrips', type: 'number', unit: 'EA', label: 'Return trips / inspections' },
    { key: 'permit', type: 'check', label: 'Permit', default: true, help: 'On every plumbing proposal.' },
    // the old piping boxes, kept so piping saved on existing leads is not lost: never shown, turned into piping rows (upgrade)
    { key: 'sanitaryLf', type: 'number', unit: 'LF', label: 'Sanitary piping (old box)', legacy: true }, { key: 'sanitaryRate', type: 'number', unit: '$/LF', label: 'Sanitary piping, live price per LF (old box)', legacy: true },
    { key: 'waterLf', type: 'number', unit: 'LF', label: 'Water piping (old box)', legacy: true }, { key: 'waterRate', type: 'number', unit: '$/LF', label: 'Water piping, live price per LF (old box)', legacy: true },
  ],
  upgrade,
  // the v3.0 rates are reported missing only when their box is used (an older sheet does not have them)
  rates: [
    { key: 'set', label: 'Fixture set each (all fixtures)', read: right(S, /^lav \/ sink install$/i) },
    { key: 'tmv', label: 'TMV per sink', read: inRow(S, /^lav \/ sink install$|^fixture set/i, /TMV\s*\$\s?(\d[\d,]*(?:\.\d+)?)/i), when: (x) => (x.fixtures || []).some((f) => f.lav && n0(f.count)) },
    { key: 'dwv', label: 'DWV (sanitary/vent) piping per LF by size', read: sizesInRow(S, /^sanitary piping$/i, 'DWV'), when: (x) => (upgrade(x).piping || []).some((p) => n0(p.lf) && kindOf(p).kind === DWV) },
    { key: 'cpvc', label: 'CPVC (water) piping per LF by size', read: sizesInRow(S, /^water piping$/i, 'CPVC'), when: (x) => (upgrade(x).piping || []).some((p) => n0(p.lf) && kindOf(p).kind === CPVC) },
    { key: 'ptrap', label: 'P-trap each', read: inRow(S, /^sanitary piping$/i, /p-?traps?\s*\$\s?(\d[\d,]*(?:\.\d+)?)/i), when: (x) => n0(x.pTraps) },
    { key: 'returnTrip', label: 'Return trip / inspection each', read: right(S, /^return trip/i), when: (x) => n0(x.returnTrips) },
    { key: 'permit', label: 'Plumbing permit', read: right(S, /^permit$/i) },
  ],
  price(x0, r, { flag, src }) {
    const x = upgrade(x0), out = [], live = 'Live price entered by the estimator';
    let sets = 0, lavs = 0; const heaters = [], pumps = [];
    (x.fixtures || []).forEach((f, i) => { const n = n0(f.count); if (!n) return; const name = String(f.tag || `Fixture ${i + 1}`).slice(0, 60), p = n0(f.price) || null;
      if (!p) flag(`${name}: needs a live price by spec.`);
      out.push(line('Material', `${name} (live price by spec)`, n, 'EA', p, live));
      out.push(line('Labor', `${name}: rough-in, priced 1:1 with the fixture`, n, 'EA', p, 'Live price entered by the estimator (rough-in 1:1 with the fixture, per the sheet)'));
      sets += n; if (f.lav) lavs += n;
      if (/heater|\bewh\b/i.test(name)) heaters.push(name);
      if (/pump|recirc/i.test(name)) pumps.push(name); });
    // the fixture set is on every fixture ("all fixtures"); the TMV on every lav or sink
    if (sets) out.push(line('Labor', 'Set fixtures (all fixtures)', sets, 'EA', r.set, src));
    if (heaters.length) flag(`Fixture set applied to the water heater (${names(heaters)}): the sheet says all fixtures but lists water heaters on their own. Confirm.`);
    if (pumps.length) flag(`Pumps are not on the sheet (PL-06 still open on the v3.0 CHANGES tab): ${names(pumps)} priced as a fixture at the live price. Confirm.`);
    if (lavs) out.push(line('Material', 'TMV (thermostatic mixing valve), per sink', lavs, 'EA', r.tmv, src));
    // piping at the sheet's rate for its material and size; a live price only for a size the sheet does not have
    let piped = 0;
    (x.piping || []).forEach((p, i) => { const lf = n0(p.lf); if (!lf) return; piped += lf;
      const { kind, guessed, notOnSheet } = kindOf(p), size = sizeOf(p), tag = String(p.tag || '').trim().slice(0, 60), own = n0(p.price) || null, what = tag ? ` (${tag})` : '', name = tag || `row ${i + 1}`;
      if (!kind || !size) {
        if (notOnSheet) flag(`Piping ${name}: copper and PEX are not on the sheet (it has DWV and CPVC rates only). Choose the material and size, or enter a live price per LF.`);
        else flag(`Piping ${name}: choose the material (DWV or CPVC) and the size.`);
        out.push(line('Material', `Piping${what}: material or size not given`, lf, 'LF', own, live)); return;
      }
      if (guessed) flag(`Piping ${name}: the material was taken from the name (${SHORT[kind]}); confirm it.`);
      const sheetRate = (kind === DWV ? r.dwv : r.cpvc)?.[size] ?? null, short = SHORT[kind] || kind;
      if (sheetRate === null && !own) flag(`${size} ${short} piping: no rate on the sheet for this size; enter a live price per LF.`);
      out.push(line('Material', `${size} ${short} piping${what}${sheetRate === null ? ', live price' : ''}`, lf, 'LF', sheetRate ?? own, sheetRate === null ? live : src)); });
    if (piped) flag('Piping is priced at the sheet rates as material only; the labor to run pipe is not on the sheet (PL-05 still open on the v3.0 CHANGES tab).');
    else if (sets) flag('No piping entered: the Plumbing tab says the LF of all piping and the material (DWV / CPVC) must be provided.');
    if (n0(x.pTraps)) out.push(line('Material', 'P-traps', n0(x.pTraps), 'EA', r.ptrap, src));
    if (n0(x.returnTrips)) out.push(line('Extras', 'Return trip / inspection', n0(x.returnTrips), 'EA', r.returnTrip, src));
    if (x.permit !== false && out.length) out.push(line('Extras', 'Permit', 1, 'EA', r.permit, src));
    return out;
  },
};
