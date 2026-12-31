// Carpentry, as the Carpentry tab of the estimating sheet prices it: base (rubber or wood, material and labor; no rubber base when the
// project gets VCT flooring), FRP panels (the sheet's panel formula for the panel size, plus the waste panels; brand-name FRP at live
// prices with its own labor rate), and install-only items the client furnishes (restroom accessories and partitions, corner guards, fire
// extinguishers, sales-floor mirrors, single and double doors with frames, lockers, kitchenette, complete casework units, solid surface per
// LF, plastic laminate, the install-only rates such as wainscot, chair rail and specialty trim, truck unload, small installs on existing
// doors, and fixture-plan, equipment-set and perimeter-fixture days at the daily rate), the equipment rental and the Carpentry lift.
// Not our scope (CA-09/10), so never priced: speakers and subwoofers, light troughs, drapes and tracks, glass partitions, sign install,
// Bauco hatches, torsion boxes, and cleaning or refurbishing existing items.
import { below, right, inRow, grab, num } from '../sheet.js';
import { line, n0, fmt, per, known } from '../common.js';

const S = 'Carpentry';
const days = (label) => right(S, /^fixture-plan install durations/i, label);
const onC = (f) => (wb) => { const s = wb.sheet(S); return s ? f(s) : null; };
// The FRP price row: the first "$N/panel ... trim" cell after the FRP title. Older sheets: "material | $70/Panel (incl. trim + adhesive) |
// Panels = ROUNDUP(total sq ft / N) + N waste panels"; v3.1: "$N/panel standard (incl. trim + adhesive); brand-name listed → ..." |
// "$N/Panel ..." | "Panels = ROUNDUP(total sq ft / panel SF) + N waste panels (4x8 = N SF; 4x9 = N SF)".
const frpRow = (s) => { const f = s.find(/^frp$/i); return f && s.find(/\$\s?[\d.]+\s*\/\s*panel\b.*trim/i, { from: f.r + 1 }); };
const frpText = (s) => s.rowText(frpRow(s));
// the text of the cell below a label, and of the cell to the right of a label in the install-only list
const belowText = (s, re) => s.below(s.findAfter([re]))?.text;
const installOnly = (re) => right(S, /^install-only/i, re);
const used = (...keys) => (x) => keys.some((k) => n0(x[k]) > 0);
const FRP_SIZES = ['4x8', '4x9'];
const live = 'Live price entered by the estimator';
export const FIXTURE_ITEMS = [
  { key: 'mgrOffice', label: 'Manager office shelving and desk', find: /^mgr office/i },
  { key: 'boh', label: 'BOH shelving', find: /^boh shelving/i },
  { key: 'pipp', label: 'PIPP system or rolling racks', find: /^pipp/i },
  { key: 'cashwrap', label: 'Cashwrap or backwrap', find: /^cashwrap/i },
];
// The install-only (client-furnished) rates: labor only, no material.
const INSTALL_ONLY = [
  { key: 'wainscotSf', rate: 'wainscot', unit: 'SF', label: 'Linoleum / Marmoleum wainscot install', words: /wainscot|marmoleum|linoleum/i, find: /^linoleum/i, rateLabel: 'Linoleum / Marmoleum wainscot install per SF' },
  { key: 'chairRailLf', rate: 'chairRail', unit: 'LF', label: 'Chair rail install', words: /chair rail/i, find: /^chair rail/i, rateLabel: 'Chair rail install per LF' },
  { key: 'artPanels', rate: 'artPanel', unit: 'EA', label: 'Art panels install', words: /art panel/i, find: /^art panels?/i, rateLabel: 'Art panel install each' },
  { key: 'ssChannel', rate: 'ssChannel', unit: 'EA', label: 'Stainless (SS) channel / corner guards install', words: /ss channel|stainless.*(channel|corner)/i, find: /^ss channel/i, rateLabel: 'SS channel / corner guard install each' },
  { key: 'splashGuards', rate: 'splash', unit: 'EA', label: 'Splash guards install', words: /splash guard/i, find: /^splash guards?/i, rateLabel: 'Splash guard install each' },
];
export default {
  key: 'carpentry', title: 'CARPENTRY', matches: /carpent|millwork|finish carp/i, sheet: S, overhead: true,
  // The tab's labor price by time, for pricing crew hours on an extra work ticket: the fixture-plan daily rate, with the label's own
  // words, which give the crew's size ("Fixture plan Daily Rate (4-man crew)"). The hours in that day are used only when the sheet writes them.
  crewDay: (wb) => { const s = wb.sheet(S), at = s?.findAfter([/^fi?xture plan da[iy]ly rate/i]), cell = s?.below(at); return cell ? { rate: num(cell.text), label: at.text, text: `${at.text} ${cell.text}` } : null; },
  inputs: [
    // the base words leave out wood base and any painted base or trim ("Base paint", "Painted base", "Base painting" are Paint's), and
    // the door words leave out painted and stained doors (but not stainless steel doors) and door hardware, so those takeoff lines are
    // guessed to the right box
    { key: 'rubberBaseLf', type: 'number', unit: 'LF', label: 'Rubber (vinyl) base', takeoff: true, words: /^(?!.*(paint|wood)).*(rubber|vinyl|\brb\b|base)/i },
    { key: 'woodBaseLf', type: 'number', unit: 'LF', label: 'Wood base', takeoff: true, words: /wood ?base/i, help: 'Exposed areas only: no base behind perimeter fixtures.' },
    { key: 'vct', type: 'check', label: 'Project gets VCT flooring (rubber base by flooring)', help: 'Then the rubber (vinyl) base is not priced in Carpentry.' },
    { key: 'frpSf', type: 'number', unit: 'SF', label: 'FRP', takeoff: true, words: /frp/i },
    { key: 'frpSize', type: 'select', label: 'FRP panel size', options: FRP_SIZES, default: '4x8' },
    { key: 'frpBrand', type: 'text', label: 'Brand-name FRP listed on the plans', help: 'Blank: standard FRP at the sheet price (trim and adhesive included).' },
    { key: 'frpPanelRate', type: 'number', unit: '$/panel', label: 'Brand-name FRP panel, live price' },
    { key: 'frpTrimRate', type: 'number', unit: '$', label: 'Brand-name FRP trim and adhesive, live price (total)' },
    { key: 'restrooms', type: 'number', unit: 'EA', label: 'Restrooms: accessories install (grab bars, dispensers, baby changer, restroom mirrors)', help: 'Grab bars and restroom accessories are ours when we hold the demo, and are in this price (CA-01).' },
    { key: 'partitionRR', type: 'number', unit: 'EA', label: 'Restrooms with toilet partitions to install' },
    { key: 'cornerGuards', type: 'number', unit: 'EA', label: 'Corner guards', takeoff: true, words: /^(?!.*(stainless|\bss\b)).*corner guard/i, help: 'Not tagged on the plans: count from the plan corners; the count goes on the proposal.' },
    { key: 'fireExt', type: 'number', unit: 'EA', label: 'Fire extinguishers', takeoff: true, words: /extinguish|\bfe\b|fec/i, help: 'Not shown on the plans: one 2-A per 3,000 SF, 75 ft max travel (NFPA 10).' },
    { key: 'mirrors', type: 'number', unit: 'EA', label: 'Sales-floor mirrors (restroom mirrors are in the restroom price)', takeoff: true, words: /mirror/i },
    // double doors before single doors: a takeoff line is guessed to the first box whose words match
    { key: 'doubleDoors', type: 'number', unit: 'EA', label: 'Double doors (pair) with frame', takeoff: true, words: /^(?!.*(\b(paint\w*|stain(ed|ing)?)\b|hardware))(?=.*(double door|pair of doors|\bpr\b))/i },
    { key: 'doors', type: 'number', unit: 'EA', label: 'Single doors with frame', takeoff: true, words: /^(?!.*(\b(paint\w*|stain(ed|ing)?)\b|hardware))(?=.*door)/i },
    { key: 'lockerBanks', type: 'number', unit: 'banks', label: 'Locker banks' },
    { key: 'kitchenette', type: 'check', label: 'Kitchenette cabinets and countertops' },
    { key: 'casework', type: 'check', label: 'Complete millwork/casework units (set only)' },
    { key: 'otherCabinetry', type: 'check', label: 'Other cabinetry on the plans', help: 'Not priced: flagged for the user.' },
    { key: 'solidSurfaceLf', type: 'number', unit: 'LF', label: 'Solid surface install', takeoff: true, words: /solid surface|quartz|corian/i },
    { key: 'plamSf', type: 'number', unit: 'SF', label: 'Plastic laminate install', takeoff: true, words: /laminate|p-?lam/i },
    ...INSTALL_ONLY.map((i) => ({ key: i.key, type: 'number', unit: i.unit, label: `${i.label} (client-furnished)`, takeoff: true, words: i.words })),
    { key: 'specialtyTrimLf', type: 'number', unit: 'LF', label: 'Specialty trim install (e.g. USG Compasso), material by others', takeoff: true, words: /compasso|specialty trim/i },
    { key: 'millworkPanelSf', type: 'number', unit: 'SF', label: 'Millwork wall / ceiling panel install (owner-furnished)', takeoff: true, words: /millwork panel|wall panel|ceiling panel/i },
    { key: 'smallInstalls', type: 'number', unit: 'EA', label: 'Small installs and hardware on existing doors', takeoff: true, words: /hardware/i, help: 'Panic hardware and hardware callouts on existing doors go here, install only (CA-03). Enter 1 for a per-job price until CA-15 is answered.' },
    { key: 'truck', type: 'check', label: 'Truck unload (equipment listed and furniture on the fixture plan)' },
    ...FIXTURE_ITEMS.map((f) => ({ key: f.key, type: 'check', label: `Fixture plan: ${f.label}` })),
    { key: 'perimeterBays', type: 'number', unit: 'EA', label: 'Perimeter fixture bays' },
    { key: 'fixtureDays', type: 'number', unit: 'days', label: 'Other fixture-plan install days', help: 'Sales floor fixtures: estimate the days by the count; the estimator confirms. Do not include the perimeter bays entered above. Sign install is not our scope (CA-09); CA-06 asks whether to take Signs off the install list.' },
    { key: 'equipSetDays', type: 'number', unit: 'days', label: 'Equipment set (crew-days)' },
    { key: 'equipRentalDays', type: 'number', unit: 'days', label: 'Equipment rental days, if any' },
    { key: 'lift', type: 'check', label: 'Lift (Carpentry works high)', help: 'When several trades work high, the one shared lift is priced in the trade OVERALL RULES names (Framing).' },
    { key: 'stripCurtains', type: 'check', label: 'Strip door curtains or barrier chain on the plans', help: 'Not priced: ask the user (CA-11).' },
  ],
  // the rates the v3.0 and v3.1 sheets added are reported missing only when their box is used (an older sheet does not have them)
  rates: [
    { key: 'rubberMat', label: 'Rubber base material per LF', read: right(S, /^rubber base$/i, /^material$/i) },
    { key: 'rubberLab', label: 'Rubber base labor per LF', read: right(S, /^rubber base$/i, /^labor$/i) },
    { key: 'woodMat', label: 'Wood base material per LF', read: right(S, /^wood base$/i, /^material$/i) },
    { key: 'woodLab', label: 'Wood base labor per LF', read: right(S, /^wood base$/i, /^labor$/i) },
    { key: 'frpMat', label: 'FRP material per panel (standard, incl. trim + adhesive)', read: onC((s) => num(frpRow(s)?.text)) },
    { key: 'frpLab', label: 'FRP labor per panel (standard)', read: right(S, /^frp$/i, /^labor$/i) },
    { key: 'frpLabBrand', label: 'FRP labor per panel (brand-name FRP)', read: onC((s) => grab(s.right(s.findAfter([/^frp$/i, /^labor$/i]))?.text, /brand-name[^$]*\$\s?([\d,.]+)/i)), when: (x) => !!(n0(x.frpSf) && String(x.frpBrand || '').trim()) },
    // the SF of one panel by its size: "4x8 = N SF" (older sheets: "ROUNDUP(total sq ft / N)", 4x8 panels)
    { key: 'frpSf8', label: 'FRP SF per 4x8 panel', read: onC((s) => grab(frpText(s), /4\s*x\s*8\s*=\s*(\d+(?:\.\d+)?)\s*SF/i) ?? grab(frpText(s), /\/\s*(\d+)\s*\)/)) },
    { key: 'frpSf9', label: 'FRP SF per 4x9 panel', read: onC((s) => grab(frpText(s), /4\s*x\s*9\s*=\s*(\d+(?:\.\d+)?)\s*SF/i)), when: (x) => !!n0(x.frpSf) && x.frpSize === '4x9' },
    { key: 'frpWaste', label: 'FRP waste panels', read: onC((s) => grab(frpText(s), /\+\s*(\d+)\s*waste/i)) },
    { key: 'rr', label: 'Restroom accessories install per restroom', read: below(S, /^restroom accessories \(always/i) },
    { key: 'partitions', label: 'Toilet partitions install per restroom', read: inRow(S, /^toilet partitions install/i, /\$\s?([\d,]+)/) },
    { key: 'cornerGuard', label: 'Corner guard each', read: right(S, /^corner guards$/i, /^labor$/i) },
    { key: 'fireExt', label: 'Fire extinguisher each', read: right(S, /^fire ext$/i, /^labor$/i) },
    { key: 'mirror', label: 'Sales-floor mirror install each', read: below(S, /^mirrors$/i) },
    // "$N/single door + frame · $N/double door + frame" (older sheets: one price per door)
    { key: 'door', label: 'Single door + frame install', read: below(S, /^frames and doors/i) },
    { key: 'door2', label: 'Double door + frame install', read: onC((s) => grab(belowText(s, /^frames and doors/i), /\$\s?([\d,]+)\s*\/\s*double/i)), when: used('doubleDoors') },
    { key: 'locker', label: 'Lockers per bank', read: below(S, /^lockers install$/i) },
    { key: 'kitchenette', label: 'Kitchenette install', read: below(S, /^kitchen+et+e? install price$/i) },
    { key: 'casework', label: 'Complete millwork/casework units, set only', read: onC((s) => grab(belowText(s, /^kitchen+et+e? install price$/i), /crew-days?\s*=\s*\$\s?([\d,]+)/i)), when: (x) => !!x.casework },
    // the crew-days in that cell ("N crew-days = $N"), only to describe the line: never reported missing, and never part of the price
    { key: 'caseworkDays', label: 'Complete millwork/casework units, crew-days', read: onC((s) => grab(belowText(s, /^kitchen+et+e? install price$/i), /(\d+(?:\.\d+)?)\s*crew-days?\s*=/i)), when: () => false },
    // per LF only: a cell that prices solid surface per SF (older sheets) is never priced against LF
    { key: 'solid', label: 'Solid surface install per LF', read: onC((s) => { const t = belowText(s, /^solid surface install$/i); return /\/\s*ln\.?\s*ft|\/\s*lf\b/i.test(t || '') ? num(t) : null; }), when: used('solidSurfaceLf') },
    { key: 'plam', label: 'Plastic laminate install per SF', read: below(S, /^plastic laminate install$/i) },
    ...INSTALL_ONLY.map((i) => ({ key: i.rate, label: i.rateLabel, read: installOnly(i.find), when: used(i.key) })),
    { key: 'specTrim', label: 'Specialty trim install per LF', read: inRow(S, /^specialty trim/i, /\$\s?([\d.]+)\s*\/\s*LF/i), when: used('specialtyTrimLf') },
    { key: 'millworkPanel', label: 'Millwork wall / ceiling panel install per SF', read: inRow(S, /^millwork wall/i, /\$\s?([\d.]+)\s*\/\s*SF/i), when: used('millworkPanelSf') },
    { key: 'smallInstall', label: 'Small installs and hardware on existing doors', read: inRow(S, /^small installs/i, /\$\s?([\d,]+)/), when: used('smallInstalls') },
    { key: 'truck', label: 'Truck unload', read: below(S, /^truck unload$/i) },
    // "Fixture plan Daily Rate (4-man crew)" (older sheets: "Fxture plan Dayly Rate")
    { key: 'day', label: 'Fixture plan daily rate (4-man crew)', read: below(S, /^fi?xture plan da[iy]ly rate/i) },
    ...FIXTURE_ITEMS.map((f) => ({ key: `d_${f.key}`, label: `Fixture-plan days: ${f.label}`, read: days(f.find) })),
    { key: 'baysPerDay', label: 'Perimeter fixture bays per crew-day', read: inRow(S, /^perimeter fixtures/i, /(\d+)\s*bays per crew-day/i), when: used('perimeterBays') },
    { key: 'equipRental', label: 'Equipment rental per day', read: inRow(S, /^equipment set/i, /rental[^$]*\$\s?([\d,]+)\s*\/\s*day/i), when: used('equipRentalDays') },
    { key: 'lift', label: 'Carpentry lift (when it works high alone)', read: inRow(S, /^lift \(carpentry/i, /\$\s?([\d,]+)/), when: (x) => !!x.lift },
  ],
  price(x, r, { flag, src, job = {} }) {
    const out = [], L = (g, d, q, u, rate, source = src) => { if (q) out.push(line(g, d, q, u, rate, source)); };
    // with VCT flooring the rubber base is by flooring
    if (x.vct && n0(x.rubberBaseLf)) flag('VCT flooring: rubber/vinyl base is by flooring, not priced in Carpentry.');
    else { L('Material', 'Rubber base and glue', n0(x.rubberBaseLf), 'LF', r.rubberMat); L('Labor', 'Install rubber base', n0(x.rubberBaseLf), 'LF', r.rubberLab); }
    L('Material', 'Wood base', n0(x.woodBaseLf), 'LF', r.woodMat); L('Labor', 'Install wood base', n0(x.woodBaseLf), 'LF', r.woodLab);
    // FRP panels by the sheet's formula: SF ÷ the SF of one panel of the chosen size, rounded up, + the waste panels; a number missing
    // leaves FRP unpriced. Brand-name FRP: the panel and the trim and adhesive at live prices, and the brand-name labor rate.
    const frp = n0(x.frpSf);
    if (frp) {
      const size = x.frpSize === '4x9' ? '4x9' : '4x8', panelSf = size === '4x9' ? r.frpSf9 : r.frpSf8, n = per(frp, panelSf), panels = n === null || r.frpWaste === null ? null : n + r.frpWaste;
      const how = `${fmt(frp)} SF ÷ ${known(panelSf)} SF per ${size} panel, rounded up, + ${known(r.frpWaste)} waste panels`, brand = String(x.frpBrand || '').trim().slice(0, 80);
      if (brand) {
        const p = n0(x.frpPanelRate) || null, t = n0(x.frpTrimRate) || null;
        if (!p || !t) flag(`Brand-name FRP (${brand}): enter the live price of the ${!p && !t ? 'panel and of the trim and adhesive' : !p ? 'panel' : 'trim and adhesive'}.`);
        out.push(line('Material', `FRP panels, ${brand} (live price): ${how}`, panels, 'panel', p, live));
        out.push(line('Material', `FRP trim and adhesive, ${brand} (live price)`, 1, 'EA', t, live));
        out.push(line('Labor', 'Install brand-name FRP', panels, 'panel', r.frpLabBrand, src));
      } else {
        out.push(line('Material', `FRP panels: ${how} (trim and adhesive included)`, panels, 'panel', r.frpMat, src));
        out.push(line('Labor', 'Install FRP', panels, 'panel', r.frpLab, src));
      }
      if (r.frpWaste) flag('FRP waste panels per the current sheet; MF-26 still open on the v3.0 CHANGES tab asks whether the v3.0 buffer removal also removes them.');
    }
    L('Labor', 'Restroom accessories install (client-provided)', n0(x.restrooms), 'RR', r.rr);
    L('Labor', 'Toilet partitions install', n0(x.partitionRR), 'RR', r.partitions);
    L('Labor', 'Corner guards install', n0(x.cornerGuards), 'EA', r.cornerGuard);
    L('Labor', 'Fire extinguishers install', n0(x.fireExt), 'EA', r.fireExt);
    L('Labor', 'Sales-floor mirrors install', n0(x.mirrors), 'EA', r.mirror);
    L('Labor', 'Single door and frame install', n0(x.doors), 'EA', r.door);
    L('Labor', 'Double door and frame install', n0(x.doubleDoors), 'EA', r.door2);
    L('Labor', 'Lockers install', n0(x.lockerBanks), 'bank', r.locker);
    if (x.kitchenette) L('Labor', 'Kitchenette cabinets and countertops install', 1, 'EA', r.kitchenette);
    const cwDays = r.caseworkDays ? ` (${fmt(r.caseworkDays)} crew-day${r.caseworkDays === 1 ? '' : 's'})` : '';
    if (x.casework) { L('Labor', `Complete millwork/casework units, set only${cwDays}`, 1, 'EA', r.casework); flag(`Casework set priced once per job${cwDays}; CA-08 still open on the v3.0 CHANGES tab asks whether it is per job or per ~8 units.`); }
    if (x.otherCabinetry) flag('Other cabinetry on the plans: not priced; ask the user (Carpentry: "Any other cabinetry → FLAG user").');
    L('Labor', 'Solid surface install', n0(x.solidSurfaceLf), 'LF', r.solid);
    L('Labor', 'Plastic laminate install', n0(x.plamSf), 'SF', r.plam);
    for (const i of INSTALL_ONLY) L('Labor', `${i.label} (client-furnished, install only)`, n0(x[i.key]), i.unit, r[i.rate]);
    L('Labor', 'Specialty trim install only (material by others)', n0(x.specialtyTrimLf), 'LF', r.specTrim);
    L('Labor', 'Millwork wall / ceiling panel install (owner-furnished)', n0(x.millworkPanelSf), 'SF', r.millworkPanel);
    if (n0(x.smallInstalls)) { L('Labor', 'Small installs / hardware on existing doors', n0(x.smallInstalls), 'EA', r.smallInstall); flag('Small installs/hardware priced per count entered; CA-15 still open on the v3.0 CHANGES tab asks whether the price is per door, per item or per job.'); }
    if (x.truck) L('Labor', 'Truck unload', 1, 'EA', r.truck);
    for (const f of FIXTURE_ITEMS) if (x[f.key]) L('Labor', `Fixture plan: ${f.label} (${r[`d_${f.key}`] === null ? '?' : fmt(r[`d_${f.key}`])} day${r[`d_${f.key}`] === 1 ? '' : 's'})`, r[`d_${f.key}`] ?? 1, 'day', r[`d_${f.key}`] === null ? null : r.day);
    const bays = n0(x.perimeterBays);
    if (bays) { out.push(line('Labor', `Perimeter fixtures: ${fmt(bays)} bays ÷ ${known(r.baysPerDay)} per crew-day, rounded up`, per(bays, r.baysPerDay), 'day', r.day, src)); flag(`Perimeter fixture days are an estimate (~${known(r.baysPerDay)} bays per crew-day): confirm them.`); }
    if (n0(x.fixtureDays)) { L('Labor', 'Fixture plan: sales floor fixtures (days to confirm)', n0(x.fixtureDays), 'day', r.day); flag('Fixture-plan days for the sales floor are an estimate: confirm them.'); }
    L('Labor', 'Equipment set (crew-days at the fixture-plan daily rate)', n0(x.equipSetDays), 'day', r.day);
    // the rental and the lift are not crew labor, so they never get the night differential
    L('Equipment', 'Equipment rental', n0(x.equipRentalDays), 'day', r.equipRental);
    if (x.lift) out.push({ ...line('Extras', 'Lift (Carpentry works high)', 1, 'EA', r.lift, src), lift: true });
    if (x.stripCurtains) flag('Strip door curtains / barrier chain: ask the user (CA-11); not priced.');
    if (job.far && out.length) flag('Hotel nights entered by hand: the Carpentry percentage under "Hotel days per trade" on OVERALL RULES is not applied (OR-08 still open on the v3.0 CHANGES tab asks what it means).');
    return out;
  },
};
