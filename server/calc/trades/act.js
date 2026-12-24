// ACT, as the ACT tab of the estimating sheet prices it: the grid at a live price per SF (specialty grid + the sheet's waste), the tile
// (standard at the sheet price, any other at a live price), install labor per SF, clips and hanger wire as a percent of the material,
// the salvaged tile / grid patch allowance, seismic bracing (a complete package per SF of ceiling, only when the plans or the AHJ call
// for it), tile replacement only on an existing grid (by full cartons, no clips or wire) and the lift.
import { right, rightPct, inRow, inRowPct, pct, grab } from '../sheet.js';
import { line, pctLine, sum, n0, fmt, per, known } from '../common.js';

const S = 'ACT';
const live = 'Live price entered by the estimator';
// How seismic is priced: "$N/sq ft (complete seismic suspension/bracing package)" is per SF of ceiling ({ perSf: true }); older
// sheets wrote "(sq ft / N) × $N", a price per so many SF ({ sfPer: N }). Null when the row or its basis is not on the sheet.
const seismicBasis = (wb) => { const s = wb.sheet(S), t = s?.rowText(s.find(/^seismic$/i)); if (!t) return null;
  if (/\$\s?[\d.]+\s*\/\s*(sq\.?\s*ft|sf)\b/i.test(t)) return { perSf: true };
  const d = grab(t, /\/\s*(\d+)\s*\)/); return d ? { sfPer: d } : null; };
export default {
  key: 'act', title: 'ACT', matches: /\bact\b|acoustic|ceiling/i, sheet: S, overhead: true,
  inputs: [
    { key: 'sf', type: 'number', unit: 'SF', label: 'ACT to install', takeoff: true, words: /\bact\b|acoustic|ceiling tile|lay-?in|2x2|2x4/i },
    { key: 'tileOnly', type: 'check', label: 'Tile replacement only (existing grid stays)', help: 'No grid, clips or wire: the tile by full cartons and the install labor.' },
    { key: 'tileCartonSf', type: 'number', unit: 'SF', label: 'SF per tile carton (supplier)', help: 'For tile replacement only: the tile is priced by full cartons, at least one.' },
    { key: 'gridRate', type: 'number', unit: '$/SF', label: 'Grid, live price per SF', help: 'Always a live price (15/16" Armstrong Prelude XL or USG if not specified).' },
    { key: 'smallJob', type: 'check', label: 'Small job (grid by the full carton)', help: 'Work out the live grid price per SF from full cartons.' },
    { key: 'specialtyGrid', type: 'check', label: 'Specialty grid (adds the waste)' },
    { key: 'tileRate', type: 'number', unit: '$/SF', label: 'Tile, live price per SF', help: 'Blank: the standard tile price on the sheet.' },
    { key: 'tileName', type: 'text', label: 'Tile and grid on the plans', help: 'Blank: none listed; the standard tile is priced and the proposal says so.' },
    { key: 'patch', type: 'check', label: 'Patching an existing ceiling with salvaged tile/grid (patch allowance)', help: 'A percent of the grid and tile, as the sheet says; not with tile replacement only.' },
    { key: 'seismic', type: 'check', label: 'Seismic bracing', help: 'Only when the plans or the AHJ call for it.' },
    { key: 'clouds', type: 'check', label: 'Specialty clouds on the plans (Soundscapes etc.)', help: 'Not priced: ask the user; left off the proposal unless directed.' },
    { key: 'lift', type: 'check', label: 'Lift (ACT works high)', help: 'When several trades work high, the one shared lift is priced in the trade OVERALL RULES names (Framing).' },
  ],
  rates: [
    { key: 'labor', label: 'ACT install labor per SF (grid and tile)', read: right(S, /^labor \(install/i) },
    { key: 'tile', label: 'Standard tile per SF', read: right(S, /^tiles$/i) },
    { key: 'clips', label: 'Clips and hanger wire (% of material)', read: rightPct(S, /^clips/i) },
    { key: 'specialtyWaste', label: 'Specialty grid waste (%)', read: (wb) => pct(grab(wb.sheet(S)?.rowText(wb.sheet(S)?.find(/^specialty grid$/i)), /\+\s*(\d+(?:\.\d+)?)\s*%/)) },
    { key: 'seismic', label: 'Seismic price', read: inRow(S, /^seismic$/i, /\$\s?([\d,.]+)/) },
    { key: 'seismicBasis', label: 'Seismic basis (per SF, or the SF per unit)', read: seismicBasis },
    // "Salvaged tile / grid patch allowance — N% — ask user if it should be more" (v3.0; older sheets do not have it)
    { key: 'patch', label: 'Salvaged tile / grid patch allowance (%)', read: inRowPct(S, /^salvaged tile/i, /(\d+(?:\.\d+)?)\s*%/), when: (x) => !!x.patch && !x.tileOnly && !!n0(x.sf) },
    { key: 'lift', label: 'ACT lift', read: right(S, /^lift$/i) },
  ],
  price(x, r, { flag, src, night = false }) {
    const sf = n0(x.sf), out = []; if (!sf) return out;
    const tile = n0(x.tileRate) || null;
    // on new work and on tile replacement alike, a blank tile name is said on the proposal (with no live tile price, the standard tile is priced)
    if (!String(x.tileName || '').trim()) flag(`No tile or grid named on the plans: ${tile ? 'the tile is at the live price entered' : 'the standard tile is priced'}; say so on the proposal.`);
    if (x.tileOnly) {
      // tile replacement only: full cartons, at least one, and the install labor; no grid, clips or wire
      const carton = n0(x.tileCartonSf) || null, cartons = carton ? Math.max(1, per(sf, carton)) : null;
      if (!carton) flag('Tile replacement is priced by full cartons: enter the SF per carton.');
      out.push(line('Material', `Tile replacement only${tile ? ' (live price)' : ', standard tile (sheet price)'}: ${fmt(sf)} SF by full cartons of ${carton ? fmt(carton) : '?'} SF${cartons ? ` (${fmt(cartons)} carton${cartons === 1 ? '' : 's'})` : ''}`, cartons === null ? null : cartons * carton, 'SF', tile ?? r.tile, tile ? live : src));
      out.push(line('Labor', 'Install replacement tile (existing grid)', sf, 'SF', r.labor, src));
      // the patch allowance is for patching a ceiling with salvaged tile and grid, so it is not taken on tile replacement only
      if (x.patch) flag('Patch allowance is not priced on tile replacement only (the existing grid stays): untick one of the two, or ask the user.');
    } else {
      let grid = n0(x.gridRate) || null; if (!grid) flag('ACT grid needs a live price per SF.');
      if (x.smallJob) flag('Small job: work out the live grid price from full cartons (ACT-01).');
      if (grid && x.specialtyGrid) {
        grid = r.specialtyWaste === null ? null : Math.round(grid * (1 + r.specialtyWaste) * 10000) / 10000;
        if (r.specialtyWaste) flag('Specialty grid waste per the current sheet; MF-26 still open on the v3.0 CHANGES tab asks whether the v3.0 buffer removal also removes it.');
      }
      out.push(line('Material', `Grid${x.specialtyGrid ? `, specialty (live price + ${r.specialtyWaste === null ? '?' : fmt(r.specialtyWaste * 100)}% waste)` : ' (live price)'}`, sf, 'SF', grid, live));
      out.push(line('Material', tile ? `Tile${x.tileName ? `: ${String(x.tileName).slice(0, 80)}` : ''} (live price)` : 'Tile, standard (sheet price)', sf, 'SF', tile ?? r.tile, tile ? live : src));
      out.push(line('Labor', 'Install grid and tile', sf, 'SF', r.labor, src));
      const material = sum(out.filter((l) => l.group === 'Material'));
      out.push(pctLine('Material', 'Clips and hanger wire (on the material)', material, r.clips, src));
      // the sheet does not say what the patch allowance is taken on: the grid and tile are the assumed base, so it is always flagged
      if (x.patch) { out.push(pctLine('Material', 'Salvaged tile / grid patch allowance (on the grid and tile)', material, r.patch, src)); flag(`Patch allowance at ${r.patch === null ? '?' : fmt(r.patch * 100)}% of the grid and tile: ask the user if it should be more (ACT-07).`); }
    }
    if (x.seismic) {
      const b = r.seismicBasis;
      out.push(b?.perSf ? line('Extras', 'Seismic suspension/bracing package (plans/AHJ call for it)', sf, 'SF', r.seismic, src)
        : line('Extras', `Seismic: ${fmt(sf)} SF ÷ ${known(b?.sfPer ?? null)}, rounded up`, per(sf, b?.sfPer ?? null), 'EA', r.seismic, src));
      // a complete package price: the sheet gives no labor portion, so the night differential (labor only) cannot be taken on it
      if (night) flag('Night differential is not applied to the seismic package: the sheet gives no labor portion of it.');
    }
    if (x.clouds) flag('Specialty clouds: ask the user; left off the proposal unless directed (ACT-05).');
    if (x.lift) out.push({ ...line('Extras', 'Lift', 1, 'EA', r.lift, src), lift: true });
    return out;
  },
};
