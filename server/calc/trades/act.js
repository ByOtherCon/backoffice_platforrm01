// ACT, as the ACT tab of the estimating sheet prices it: the grid at a live price per SF (specialty grid + 10% waste), the tile
// (standard at the sheet price, any other at a live price), install labor per SF, clips and hanger wire as a percent of the material,
// seismic bracing and the lift.
import { right, rightPct, inRow, pct, grab } from '../sheet.js';
import { line, pctLine, sum, n0, fmt, per, known } from '../common.js';

const S = 'ACT';
export default {
  key: 'act', title: 'ACT', matches: /\bact\b|acoustic|ceiling/i, sheet: S, overhead: true,
  inputs: [
    { key: 'sf', type: 'number', unit: 'SF', label: 'ACT to install', takeoff: true, words: /\bact\b|acoustic|ceiling tile|lay-?in|2x2|2x4/i },
    { key: 'gridRate', type: 'number', unit: '$/SF', label: 'Grid, live price per SF', help: 'Always a live price (15/16" Armstrong Prelude XL or USG if not specified).' },
    { key: 'specialtyGrid', type: 'check', label: 'Specialty grid (adds the waste)' },
    { key: 'tileRate', type: 'number', unit: '$/SF', label: 'Tile, live price per SF', help: 'Blank: the standard tile price on the sheet.' },
    { key: 'tileName', type: 'text', label: 'Tile and grid on the plans', help: 'Blank: none listed; the standard tile is priced and the proposal says so.' },
    { key: 'seismic', type: 'check', label: 'Seismic bracing' },
    { key: 'lift', type: 'check', label: 'Lift' },
  ],
  rates: [
    { key: 'labor', label: 'ACT install labor per SF (grid and tile)', read: right(S, /^labor \(install/i) },
    { key: 'tile', label: 'Standard tile per SF', read: right(S, /^tiles$/i) },
    { key: 'clips', label: 'Clips and hanger wire (% of material)', read: rightPct(S, /^clips/i) },
    { key: 'specialtyWaste', label: 'Specialty grid waste (%)', read: (wb) => pct(grab(wb.sheet(S)?.rowText(wb.sheet(S)?.find(/^specialty grid$/i)), /\+\s*(\d+(?:\.\d+)?)\s*%/)) },
    { key: 'seismic', label: 'Seismic price', read: inRow(S, /^seismic$/i, /\$\s?([\d,.]+)/) },
    { key: 'seismicSf', label: 'Seismic SF divisor', read: inRow(S, /^seismic$/i, /\/\s*(\d+)\s*\)/) },
    { key: 'lift', label: 'ACT lift', read: right(S, /^lift$/i) },
  ],
  price(x, r, { flag, src }) {
    const sf = n0(x.sf), out = []; if (!sf) return out;
    let grid = n0(x.gridRate) || null; if (!grid) flag('ACT grid needs a live price per SF.');
    if (grid && x.specialtyGrid) grid = r.specialtyWaste === null ? null : Math.round(grid * (1 + r.specialtyWaste) * 10000) / 10000;
    out.push(line('Material', `Grid${x.specialtyGrid ? `, specialty (live price + ${r.specialtyWaste === null ? '?' : fmt(r.specialtyWaste * 100)}% waste)` : ' (live price)'}`, sf, 'SF', grid, 'Live price entered by the estimator'));
    const tile = n0(x.tileRate) || null;
    if (!String(x.tileName || '').trim()) flag('No tile or grid named on the plans: the standard tile is priced; say so on the proposal.');
    out.push(line('Material', tile ? `Tile${x.tileName ? `: ${String(x.tileName).slice(0, 80)}` : ''} (live price)` : 'Tile, standard (sheet price)', sf, 'SF', tile ?? r.tile, tile ? 'Live price entered by the estimator' : src));
    out.push(line('Labor', 'Install grid and tile', sf, 'SF', r.labor, src));
    out.push(pctLine('Material', 'Clips and hanger wire (on the material)', sum(out.filter((l) => l.group === 'Material')), r.clips, src));
    if (x.seismic) out.push(line('Extras', `Seismic: ${fmt(sf)} SF ÷ ${known(r.seismicSf)}, rounded up`, per(sf, r.seismicSf), 'EA', r.seismic, src));
    if (x.lift) out.push(line('Extras', 'Lift', 1, 'EA', r.lift, src));
    return out;
  },
};
