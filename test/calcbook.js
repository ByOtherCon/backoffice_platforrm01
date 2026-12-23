// A made-up estimating sheet workbook for the Price Calculator tests: the same tabs and labels as byOther's sheet, with invented
// numbers (never the real prices). sheets: { name: rows }, each row an array of cells (text or numbers).
import JSZip from 'jszip';
const col = (i) => { let s = ''; for (i += 1; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export async function book(sheets) {
  const z = new JSZip(), names = Object.keys(sheets);
  z.file('xl/workbook.xml', `<workbook><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}"/>`).join('')}</sheets></workbook>`);
  names.forEach((n, i) => z.file(`xl/worksheets/sheet${i + 1}.xml`, `<worksheet><sheetData>${sheets[n].map((row, r) => `<row r="${r + 1}">${row.map((v, c) => (v === '' || v == null ? '' : typeof v === 'number'
    ? `<c r="${col(c)}${r + 1}"><v>${v}</v></c>` : `<c r="${col(c)}${r + 1}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`)).join('')}</row>`).join('')}</sheetData></worksheet>`));
  return z.generateAsync({ type: 'nodebuffer' });
}
export const SHEETS = () => ({
  'OVERALL RULES': [['RULES THAT APPLY TO ENTIRE PROJECT'], ['7% Overhead & Insurance applies to every trade EXCEPT Demolition (priced at cost).'],
    ['Mall/night differential (+25%) and travel (hotel ~$100/day × 3 rooms if >60 mi from Davenport, FL 33897) — evaluated PER TRADE.']],
  Demolition: [['Labor Rate'], ['$1,000/Day'], ['ACT Ceiling Removal'], ['1000 sq ft/ Day'], ['Drywall Ceiling Removal'], ['400 sq ft/ Day'], ['Floor Removal', 'Floor Removal Equipment'], ['$2.00/sq ft (own line)', '$150/day'],
    ['Wall Removal'], ['$1.50/Sq ft.', 'Walls with 1 or 2 Sides'], ['Lifts'], ['$400/ Working Week', 'Rounded Up'], ['RR Fixture Removal'], ['$100/Fixture'], ['Task', 'Basis', 'Rate'], ['Signs', 'Get Count', '$10/sign'],
    ['Roll-up door / mall gate', 'Per opening', '$300 roll-up · $1,200/day entry gate'], ['Carpet + base removal', '2,500 SF/day', '$1,000/day']],
  'Concrete Cutting': [['Trenching Cost'], ['$100/ ln ft', 'ALL-INCLUSIVE: trench cutting, rebar, dowels, epoxy, prep and pourback']],
  'Metal Framing': [['PRICING MODEL'], ['Metal Studs'], ['', 'STUD SIZE (Price per ln ft.)'], ['Gauge', '7/8" Hat Ch.', '1-5/8"', '2-1/2"', '3-5/8"', '6"', '8"', '10"'], ['18', 1, 1.1, 1.2, 2, 2.5, 3, 3.5], ['20', 0.5, 0.6, 0.8, 1.5, 2, 2.4, 2.8],
    ['Metal Track'], ['', 'TRACK SIZE (Price per ln ft.)'], ['Gauge', '7/8" (hat – no track)', '1-5/8"', '2-1/2"', '3-5/8"', '6"', '8"', '10"'], ['18', 'N/A', 0.3, 1, 1.2, 2, 3, 4], ['20', 'N/A', 0.25, 0.9, 0.7, 1, 3, 4],
    ['Slip Track'], ['', 'SLIP TRACK SIZE (Price per ln ft.)'], ['Gauge', '3-5/8"', '6"'], ['18', 2, 3], ['20', 1, 2], ['Flat Stock'], ['Gauge', '6" x 10\''], ['20', 1.25], ['Bridging/CRC'], ['Gauge', '1-1/2"'], ['16', 0.7],
    ['Screws', 'each box'], ['Framing – 1 box per 200 LF of framing', 120], ['Plywood Material Per Sheet', '4x8', 'Price to Hang per sheet', '', 'FRT Plywood (+5%) per sheet'], ['1/2"', 60, 30], ['5/8"', 70, 30], ['3/4"', 80, 30],
    ['Labor'], ['Framing Stud Size', '$/LF – wall ≤14\' tall', '$/LF – wall >14\' tall or to deck'], ['1-5/8" thru 3-5/8" (incl. furring)', 40, 50], ['6" thru 10" / shaftwall', 42, 52],
    ['Lifts'], ["By wall height + framing total: walls >12' AND framing total <$20,000 = $1,000 · walls >12' AND framing total ≥$20,000 = $2,000 · walls ≤12' = no lift"],
    ['Material Procurement Add On'], [0.1], ['Box Headers'], ['$60/Box Header'], ['GWB Ceiling'], ['$8/sq ft — FRAMING ONLY.'], ['Insulation'], ['$2.00/sq ft', 'Material and Labor Inclusive'], ['R-5 1" Rigid Insulation'], ['$1.50/sq ft'],
    ['Shaftwall — CH Stud / J-Runner ($/LF)', 'CH Stud', 'J-Runner'], ['20ga', 1.5, 1.4], ['18ga', 3, 2.5],
    ['RULES:'], ['15. Patch and repair allowance will be a set fee - $1,200'], ['24. always include a buffer of 10% extra material on all framing and drywall material'], ['25. any 1hr fire rated wall noted on plans, add $800 for firestopping, mostly on demising walls.']],
  Drywall: [['Drywall', '', '', 'Coverage (sq. ft.)', '', '', '$/Sq ft.'], ['', '4x8', '4x10', '4x12', '4x8', '4x10', '4x12'], ['1/4"', 15, 17, 20, 32, 40, 48], ['1/2"', 18, 20, 22, 32, 40, 48], ['5/8"', 20, 22, 24, 32, 40, 48],
    ['Joint Compound', '', 'Coverage (sq. ft.)'], ['3.5 Gal', 12, 250], ['Joint Tape', '', 'Coverage'], ['250 ft roll', 4, '250 LF', '32 LF of tape per 4x12 sheet → rolls'], ['Corner Beads', 'LS'], ['1 box/500ln ft of Framing', 200],
    ['Screws', 'each box'], ['Drywall – 1 box per 200 LF', 120], ['Labor'], ['Drywall'], ['Hang', '.70/sq ft'], ['Labor'], ['Finish'], ['Level 4', '.75/sq ft'], ['Level 5', '.85/sq ft'], ['Ceiling', '0.95/sq ft'],
    ['Material Procurement Add On'], ['10%'], ['CEMENT BOARD', 'Coverage (sq. ft.)'], ['', '4x8'], ['1/2"', 30, 32], ['5/8"', 40, 32], ['Cement Board Price to hang', '$1/sq ft'], ['LINER PANEL (1" shaftliner)'], ['Hang', '$1.25/sq ft'],
    ['IMPACT-RESISTANT GWB 5/8"', '4x8', '4x10', '4x12'], ['5/8"', 50, 55, 60], ['Hang', '$0.85/sq ft'], ['Finish', '$0.80/sq ft'], ['SPECIALTY BOARDS (MR, Type X)'], ['Standard listed price (rows 5–7) + 15%']],
  Paint: [['Rules:'], ['Based on Coverage determine how many gallons of paint based on 4 coats (1 primer, 2 finish, 1 touch-up)'], ['Add Extra 10% for material waste, if you need 10 gal, account for 11 gallons'],
    ['Paint', 'Coverage'], ['$40/gal', '250 sq ft'], ['$60/gal', '250 sq ft', 'Benjamin Moore'], ['$55/gal', '250 sq ft', 'Sherwin-Williams'], ['Labor'], ['Walls', '0.90/sq ft'], ['Ceiling', '0.95/sq ft'], ['Doors', '$250/door'], ['Exterior', '$1.25/sq ft'],
    ['Open Deck Paint Labor'], ['$.80/sq ft — LABOR ONLY'], ['Add Ons to every Project'], ['5%', 'Return Trip for touch ups and Prep — 5% of TOTAL paint price'], ['$400', 'Tape/Paper Misc.'], ['Wall Paper'], ['$5.00/sq ft'],
    ['Lift Formula / Equipment'], ["Painting above 15'", 'Add 1 month lift = $1,100'], ["Exterior building >15' → add $2,500 boom lift"]],
  Carpentry: [['Rubber Base'], ['Material', '$1.00/ln ft', '(base and glue)'], ['Labor', '$.20/ln ft'], ['Wood base'], ['material', '$4.00/ ln ft'], ['Labor', '$2.50/ ln ft'], ['Corner Guards'], ['Labor', '$15/Corner guard'],
    ['Fire Ext'], ['Labor', '$25/ Extinguisher'], ['Restroom Accessories (Always only-install, client -provided)'], ['$1200/ Restroom (single or multi-user)'], ['Toilet Partitions install: $1,300/ Restroom'],
    ['FRP', '', 'formula to get # of panels needed'], ['material', '$70/Panel (incl. trim + adhesive)', 'Panels = ROUNDUP(total sq ft / 32) + 2 waste panels (every takeoff)'], ['Labor', '$40/panel'],
    ['Kitchennet Install Price'], ['$1,200, Cabinets and Countertops'], ['Lockers Install'], ['$150/bank'], ['Frames and Doors '], ['$300/Door (leaf)'], ['Truck Unload'], ['$800'], ['Fxture plan Dayly Rate'], ['$1,800'],
    ['Mirrors'], ['$60/mirror install'], ['Solid Surface Install'], ['$45/sq ft'], ['Plastic Laminate Install'], ['$2.50/sq ft'],
    ['Fixture-plan install durations (× $1,800/day)', 'Days'], ['Mgr office shelving/desk', 0.5], ['BOH shelving', 0.5], ['PIPP or rolling racks', 1.5], ['Safe', 'Included'], ['Cashwrap / backwrap', 1.5]],
  ACT: [['Grid', 'LIVE pricing / sq ft'], ['Labor (install grid + tile)', '3.00/sq ft'], ['Tiles', '$3.00/sq ft standard (Cortega); all others LIVE'], [''], ['Specialty grid', 'Live $/SF + 10% waste'], ['Seismic', '(sq ft / 4) × $40'], ['Lift', '$500'], ['Clips + hanger wire', '5% of material']],
  Plumbing: [['Pricing'], ['Lav / sink install', '$250 each'], ['Permit', '$1,200']],
});
