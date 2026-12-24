// A byOther proposal or change order, made from the company's official Word template.
//  - The Word file IS the template: its logo, header, footer, styles and tables are kept exactly, and only the blanks are filled in.
//  - The PDF is drawn to look the same, because the server has no Word to print with.
// Nothing is estimated or reworded here: the content comes in ready, and a missing price prints as "$_____".
// Prices are whole dollars, always rounded up; cents are never printed.
//
// Two kinds of template are understood:
//  - The byOther templates (proposal and change order, December 2026): every blank is a placeholder in square brackets, such as
//    [Project Name], [GC Name], [PXXXXX], [CO-XX], [Month D, YYYY], [Street Address], [City, FL ZIP], and the trades table has a row
//    with [TRADE], its bullet lines and $[Amount]. That row is copied once per trade. A change order template also has the contract
//    sums (original contract, previously approved change orders, this change order, revised contract). The PDF is the filled Word file
//    laid out page by page (styles, tables, header, footer, logo and the template's own embedded fonts).
//  - The older proposal template (an owner may still have one loaded): a "GC Name: Project Name – Project Location" line, a "Scope:"
//    line and a table whose second row is the trade row. It is filled and drawn the way it always was.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import JSZip from 'jszip';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const defaultTemplate = () => fs.readFileSync(path.join(HERE, 'estimator', 'proposal-template.docx'));
export const defaultCoTemplate = () => fs.readFileSync(path.join(HERE, 'estimator', 'co-template.docx'));
const FONT = (f) => path.join(HERE, 'estimator', 'fonts', f);
// Whole dollars, rounded up (4,900.01 is $4,901). Cents are never printed.
export const wholeUp = (n) => Math.ceil(Math.round(Number(n) * 100) / 100);
export const priceText = (n) => (n === null || n === undefined || n === '' || !Number.isFinite(Number(n)) ? '$_____' : '$' + wholeUp(n).toLocaleString('en-US'));
// An amount that can be a credit: -$1,234 (rounded up in size, like every price)
const roundAway = (n) => (n < 0 ? -wholeUp(-n) : wholeUp(n));
export const signedPrice = (n) => (n === null || n === undefined || n === '' || !Number.isFinite(Number(n)) ? '$_____' : Number(n) < 0 ? '-' + priceText(-Number(n)) : priceText(n));
const str = (v, n = 4000) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);

// Tidies what the conversation hands over into the one shape both writers use. Throws a plain sentence when something needed is missing.
// A scope line: { text, level } where level 1 to 3 is the bullet level and 0 a plain line with no bullet, or { text, heading: true } for a
// sub-heading inside the trade (bold and underlined, like the trade name). A plain string is a first-level bullet.
const bulletless = (x) => str(x, 1500).replace(/^[•▪■□○o\-*]\s+/, '');
function scopeLines(t) {
  const out = (Array.isArray(t?.notes) ? t.notes : []).map((x) => ({ text: str(x, 1500), level: 0 })).filter((x) => x.text).slice(0, 20);
  for (const x of (Array.isArray(t?.items) ? t.items : []).slice(0, 300)) {
    if (typeof x === 'string') { const v = bulletless(x); if (v) out.push({ text: v, level: 1 }); continue; }
    const v = bulletless(x?.text); if (!v) continue;
    if (x?.heading) out.push({ text: v.toUpperCase(), heading: true });
    else { const lv = Number(x?.level ?? 1); out.push({ text: v, level: Number.isFinite(lv) ? Math.min(3, Math.max(0, Math.round(lv))) : 1 }); }
  }
  return out;
}
const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
// How a trade's price was worked out (shown to the estimator, kept with the proposal, never printed on it).
const methodOf = (m) => (m && typeof m === 'object' ? { basis: str(m.basis, 1500), lines: (Array.isArray(m.lines) ? m.lines : []).slice(0, 60).map((l) => ({ description: str(l?.description, 300), quantity: num(l?.quantity), unit: str(l?.unit, 20), rate: num(l?.rate), amount: num(l?.amount), source: str(l?.source, 200) })).filter((l) => l.description) } : null);
// The site split into its two lines: "1200 13th St, St Cloud, FL 34769" is "1200 13th St" and "St Cloud, FL 34769".
export function splitSite(loc) {
  const parts = str(loc, 300).split(',').map((x) => x.trim()).filter(Boolean);
  if (!parts.length) return { street: '', cityLine: '' };
  if (parts.length >= 3 && /^[A-Z]{2}\b/.test(parts.at(-1))) return { street: parts.slice(0, -2).join(', '), cityLine: parts.slice(-2).join(', ') };
  if (parts.length >= 2 && (/\d/.test(parts[0]) || parts.length >= 3)) return { street: parts[0], cityLine: parts.slice(1).join(', ') };
  return { street: '', cityLine: parts.join(', ') };
}
const cityState = (cityLine) => str(cityLine).replace(/\s+\d{5}(?:-\d{4})?$/, '');
// Title Case for the trades line: "FRAMING & DRYWALL" is "Framing & Drywall"
const SMALL = new Set(['and', 'or', 'of', 'the', 'a', 'an', 'to', 'for', 'in', 'on', 'at', 'by', 'with', 'nor']);
// trade words that stay in capitals ("ACT CEILINGS" is "ACT Ceilings")
const ACRONYMS = new Set(['act', 'hvac', 'frp', 'gwb', 'mep', 'ada', 'cmu', 'eifs', 'vct', 'lvt', 'mdf', 'rr', 'av', 'it', 'gc', 'ofci', 'ofoi', 'ff&e', 'pvc', 'cpvc', 'pex', 'led', 'ul', 'rtu', 'ahu', 'vav', 'ssm', 'acm', 'ipe', 'mdo', 'osb', 'frt']);
export const titleCase = (s) => String(s).toLowerCase().replace(/[a-z][a-z'&]*/g, (w, i) => (ACRONYMS.has(w) ? w.toUpperCase() : i > 0 && SMALL.has(w) ? w : w[0].toUpperCase() + w.slice(1)));
const contractIn = (c) => (c && typeof c === 'object' ? { original: num(c.original), previous: num(c.previous), thisCo: num(c.thisCo) } : null);
export function proposalSpec(input, defaults = {}) {
  const trades = (Array.isArray(input?.trades) ? input.trades : []).slice(0, 20).map((t) => {
    const lines = scopeLines(t), total = num(t?.total);
    return { title: str(t?.name, 80).toUpperCase(), name: str(t?.name, 80), lines, items: lines.filter((l) => !l.heading && l.level).map((l) => l.text), total: total !== null && total >= 0 ? wholeUp(total) : null, method: methodOf(t?.methodology) };
  }).filter((t) => t.title && t.lines.length);
  if (!trades.length) throw new Error('The proposal needs at least one trade with scope items.');
  const flagged = (Array.isArray(input?.flagged) ? input.flagged : []).map((f) => ({ item: str(f?.item, 400), note: str(f?.reference ?? f?.note, 800) })).filter((f) => f.item).slice(0, 80);
  // items the estimating sheet does not cover: priced another way and listed for the sheet to be updated
  const needsUpdate = (Array.isArray(input?.needsUpdate) ? input.needsUpdate : []).map((n) => ({ trade: str(n?.trade, 80), item: str(n?.item, 400), note: str(n?.note, 800) })).filter((n) => n.item).slice(0, 80);
  const rv = input?.revision && typeof input.revision === 'object' && input.revision.isRevision ? { changes: (Array.isArray(input.revision.changes) ? input.revision.changes : []).map((c) => str(c, 600)).filter(Boolean).slice(0, 80) } : null;
  const project = str(input?.projectName, 200) || str(defaults.projectName, 200), gc = str(input?.createdFor, 200) || str(defaults.createdFor, 200);
  if (!project) throw new Error('The proposal needs the project name.');
  // the site: the street and city lines the lead or project has, unless the proposal names another site (then it is split at its commas)
  const ownLoc = str(defaults.projectAddress, 300), givenLoc = str(input?.projectAddress, 300), location = givenLoc || ownLoc;
  const site = (!givenLoc || givenLoc === ownLoc) && (str(defaults.street) || str(defaults.cityLine)) ? { street: str(defaults.street, 200), cityLine: str(defaults.cityLine, 200) } : splitSite(location);
  const title = (s) => s.charAt(0) + s.slice(1).toLowerCase();
  return { date: str(input?.date, 40) || defaults.date || new Date().toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric' }),
    createdFor: gc, projectName: project, location, street: site.street, cityLine: site.cityLine, proposalId: str(defaults.proposalId, 40), permitSet: str(input?.permitSet, 300),
    coNumber: str(defaults.coNumber, 40), originalProposal: str(defaults.originalProposal, 40), contract: contractIn(defaults.contract), title: str(defaults.title, 200),
    scope: trades.map((t) => title(t.title)).join('/'), trades, flagged, needsUpdate, revision: rv, revisionNo: Number.isInteger(defaults.revisionNo) ? defaults.revisionNo : null, grandTotal: !!input?.showGrandTotal };
}
const sumOf = (spec) => (spec.trades.every((t) => t.total !== null) ? spec.trades.reduce((n, t) => n + t.total, 0) : null);
// the Scope line: the trades, and the revision number when this is a revision
const scopeText = (spec) => spec.scope + (spec.revisionNo ? ` – Revision ${spec.revisionNo}` : '');
const forLine = (spec) => `${spec.createdFor ? spec.createdFor + ': ' : ''}${spec.projectName}${spec.location ? ' – ' + spec.location : ''}`;

// ------------------------------------------------------------------ reading a Word file
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unesc = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const PARA = /<w:p\b[^>]*>[\s\S]*?<\/w:p>/g, RUN = /<w:r\b[^>]*>[\s\S]*?<\/w:r>/g, ROW = /<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g, CELL = /<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g;
const textOf = (xml) => unesc([...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(''));
const rPrOf = (run) => (run?.match(/<w:rPr>[\s\S]*?<\/w:rPr>/) || [''])[0];
const mkRun = (rPr, text) => `<w:r>${rPr}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
const firstTextRun = (p) => (p.match(RUN) || []).find((r) => /<w:t[\s>]/.test(r));
// The same paragraph (its style, spacing and bullet) with new words in it, in the look of its first run.
const withText = (p, text, rPr = null) => { const open = p.match(/^<w:p\b[^>]*>/)[0], pPr = (p.match(/<w:pPr>[\s\S]*?<\/w:pPr>/) || [''])[0]; return `${open}${pPr}${text === '' ? '' : mkRun(rPr ?? rPrOf(firstTextRun(p)), text)}</w:p>`; };
// the date at the top is the date of this proposal, and stays that date when the file is opened later
const fixDateField = (h, date) => h.replace(/<w:r\b[^>]*>(?:(?!<\/w:r>)[\s\S])*?<w:fldChar w:fldCharType="begin"[\s\S]*?\bDATE\b[\s\S]*?<w:fldChar w:fldCharType="end"\s*\/>\s*<\/w:r>/, () => mkRun('', date));
const partsNamed = (zip, re) => Object.keys(zip.files).filter((n) => re.test(n)).sort();
// the byOther templates: a table row with the [TRADE] placeholder
const isPlaceholderXml = (xml) => /<w:t(?:\s[^>]*)?>\s*\[TRADE\]\s*<\/w:t>/.test(normalizeRuns(xml));
async function openDocx(bytes, what = 'proposal template') {
  let zip; try { zip = await JSZip.loadAsync(bytes); } catch { throw new Error(`The ${what} is not a Word (.docx) file.`); }
  const f = zip.file('word/document.xml'); if (!f) throw new Error(`The ${what} is not a Word (.docx) file.`);
  const xml = await f.async('string'); return { zip, xml, kind: isPlaceholderXml(xml) ? 'placeholders' : 'legacy' };
}
// Which kind of template a file is: 'placeholders' (the byOther templates) or 'legacy' (the older proposal template).
export async function templateKind(bytes) { return (await openDocx(bytes)).kind; }

// ------------------------------------------------------------------ the older proposal template
const MISSING = (what) => new Error(`The proposal template is missing ${what}. Use the official template: a "GC Name: Project Name – Project Location" line, a "Scope:" line, and a table whose second row has the trade name, bullet lines and a "$" in the Total column.`);
// Finds the parts of the template that get filled in. Throws a plain sentence when one is not there.
function legacyParts(xml) {
  const t0 = xml.indexOf('<w:tbl>'), t1 = xml.indexOf('</w:tbl>'); if (t0 < 0 || t1 < 0) throw MISSING('its Description/Scope table');
  const head = xml.slice(0, t0), table = xml.slice(t0, t1 + 8), paras = head.match(PARA) || [];
  const forP = paras.find((p) => /gc name/i.test(textOf(p)) || /project name/i.test(textOf(p))); if (!forP) throw MISSING('the "GC Name: Project Name – Project Location" line');
  const scopeP = paras.find((p) => /^\s*scope\b/i.test(textOf(p))); if (!scopeP) throw MISSING('the "Scope:" line');
  const rows = table.match(ROW) || []; if (rows.length < 2) throw MISSING('the trade row in its table');
  const proto = rows[1], cells = proto.match(CELL) || []; if (cells.length < 2) throw MISSING('the Total column in its table');
  const c1 = cells[0].match(PARA) || [], c2 = cells[cells.length - 1].match(PARA) || [];
  const titleP = c1.find((p) => textOf(p).trim()), bulletP = c1.find((p) => /<w:numPr>/.test(p)), noteP = [...c1].reverse().find((p) => /not included|not explicitly/i.test(textOf(p))) ?? null;
  const blankP = c1.find((p) => !textOf(p).trim() && !/<w:numPr>/.test(p)) ?? null, priceP = c2.find((p) => textOf(p).includes('$'));
  if (!titleP || !bulletP) throw MISSING('the trade name and bullet lines in its table'); if (!priceP) throw MISSING('the "$" in the Total column');
  return { head, table, forP, scopeP, rows, proto, cells, titleP, bulletP, noteP, blankP, priceP, c2 };
}
// The bullet levels of the template's bullet list (its numbering): the indent of each level, and the mark it draws (square, circle, dot).
async function bulletLevels(zip, bulletP) {
  const id = (bulletP.match(/<w:numId w:val="(\d+)"/) || [])[1], numbering = await zip.file('word/numbering.xml')?.async('string');
  const fallback = [1, 2, 3].map((k) => ({ ind: null, left: 720 * k, hanging: 360, mark: 'square' }));
  if (!id || !numbering) return fallback;
  const abs = (numbering.match(new RegExp(`<w:num w:numId="${id}"[^>]*>[\\s\\S]*?<w:abstractNumId w:val="(\\d+)"`)) || [])[1]; if (abs === undefined) return fallback;
  const def = (numbering.match(new RegExp(`<w:abstractNum\\b[^>]*w:abstractNumId="${abs}"[^>]*>[\\s\\S]*?</w:abstractNum>`)) || [])[0]; if (!def) return fallback;
  return [0, 1, 2].map((k) => { const l = (def.match(new RegExp(`<w:lvl w:ilvl="${k}"[^>]*>[\\s\\S]*?</w:lvl>`)) || [])[0]; if (!l) return fallback[k];
    const ind = (l.match(/<w:ind\b[^>]*\/>/) || [])[0] || null, left = Number((ind?.match(/w:left="(\d+)"/) || [])[1] ?? 720 * (k + 1)), hanging = Number((ind?.match(/w:hanging="(\d+)"/) || [])[1] ?? 360);
    const t = (l.match(/<w:lvlText w:val="([^"]*)"/) || [])[1] ?? '', font = (l.match(/w:ascii="([^"]*)"/) || [])[1] ?? '';
    const mark = /^o$/i.test(t) ? 'circle' : /symbol/i.test(font) || t === '\uf0b7' || t === '•' ? 'dot' : 'square';
    return { ind, left, hanging, mark }; });
}
async function legacyDocx(spec, zip, xml) {
  const p = legacyParts(xml);
  // who it is for: "GC: Project – Site", in the look the template gives that line
  const forNew = withText(p.forP, forLine(spec));
  // Scope: [P#] Trade/Trade. The label stays as it is; the number and the trades take the look of the template's own placeholders.
  const runs = p.scopeP.match(RUN) || [], firstBracket = runs.findIndex((r) => textOf(r).includes('['));
  let cut = firstBracket >= 0 ? firstBracket : runs.findIndex((r) => !/^(scope|:|\s*)$/i.test(textOf(r))); if (cut < 0) cut = runs.length;
  const label = runs.slice(0, cut);
  const numRun = runs.slice(Math.max(firstBracket, 0)).find((r) => /[A-Za-z0-9]/.test(textOf(r)) && !textOf(r).includes('[')) ?? runs[firstBracket] ?? runs.at(-1), tradeRun = [...runs].reverse().find((r) => textOf(r).trim());
  const open = p.scopeP.match(/^<w:p\b[^>]*>/)[0], pPr = (p.scopeP.match(/<w:pPr>[\s\S]*?<\/w:pPr>/) || [''])[0];
  const scopeNew = `${open}${pPr}${label.join('')}${label.length && !/\s$/.test(textOf(label.at(-1))) ? mkRun(rPrOf(label.at(-1)), ' ') : ''}${spec.proposalId ? mkRun(rPrOf(numRun), `[${spec.proposalId}] `) : ''}${mkRun(rPrOf(tradeRun), scopeText(spec))}</w:p>`;
  // one table row per trade, copied from the template's own trade row
  const cellOpen = (c) => c.match(/^<w:tc\b[^>]*>/)[0] + ((c.match(/<w:tcPr>[\s\S]*?<\/w:tcPr>/) || [''])[0]), rowOpen = p.proto.match(/^<w:tr\b[^>]*>/)[0] + ((p.proto.match(/<w:trPr>[\s\S]*?<\/w:trPr>/) || [''])[0]);
  const plainP = (p.blankP ?? p.bulletP).replace(/<w:numPr>[\s\S]*?<\/w:numPr>/, '').replace(/<w:ind\b[^>]*\/>/, '<w:ind w:left="0" w:right="0"/>'), bulletRPr = rPrOf(firstTextRun(p.bulletP)), mid = p.cells.slice(1, -1).join('');
  // the bullet paragraph at levels 1 to 3: the same paragraph with the level and that level's indent from the template's own list
  const levels = await bulletLevels(zip, p.bulletP), blank = p.blankP ?? withText(plainP, '');
  const atLevel = (lv) => { let x = p.bulletP.replace(/<w:ilvl w:val="\d+"\s*\/>/, `<w:ilvl w:val="${lv - 1}"/>`); const ind = levels[lv - 1]?.ind; if (ind) x = x.replace(/(<w:pPr>[\s\S]*?)<w:ind\b[^>]*\/>/, (m0, a) => a + ind); return x; };
  const BULLET = [null, atLevel(1), atLevel(2), atLevel(3)];
  const lineXml = (l, k) => (l.heading ? `${k ? blank : ''}${withText(p.titleP, l.text)}` : l.level ? withText(BULLET[l.level], l.text) : withText(plainP, l.text, bulletRPr));
  const rowFor = (title, lines, price, withNote) => `${rowOpen}${cellOpen(p.cells[0])}${withText(p.titleP, title)}${lines.map(lineXml).join('')}${withNote && p.blankP ? p.blankP : ''}${withNote && p.noteP ? p.noteP : ''}</w:tc>${mid}${cellOpen(p.cells.at(-1))}${p.c2.map((q) => (q === p.priceP ? withText(q, price) : q)).join('')}</w:tc></w:tr>`;
  const body = spec.trades.map((t) => rowFor(t.title, t.lines, priceText(t.total), true)).join('') + (spec.grandTotal ? rowFor('TOTAL', [], priceText(sumOf(spec)), false) : '');
  const table = p.table.replace(p.proto, () => body);
  xml = xml.replace(p.table, () => table).replace(p.forP, () => forNew).replace(p.scopeP, () => scopeNew);
  zip.file('word/document.xml', xml, { createFolders: false });
  for (const name of partsNamed(zip, /^word\/header\d*\.xml$/)) { const h = await zip.file(name).async('string'), fixed = fixDateField(h, spec.date); if (fixed !== h) zip.file(name, fixed, { createFolders: false }); }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
// The logo, the company block, the disclaimer and the footer are read out of the template, so a new template changes the PDF too.
async function legacyLook(zip, xml) {
  const p = legacyParts(xml), paras = p.head.match(PARA) || [];
  let logo = null; const d = p.head.match(/<w:drawing>[\s\S]*?<\/w:drawing>/);
  if (d) { const rid = (d[0].match(/r:embed="([^"]+)"/) || [])[1], ext = d[0].match(/<wp:extent cx="(\d+)" cy="(\d+)"/), rels = await zip.file('word/_rels/document.xml.rels')?.async('string');
    const target = rid && rels ? (rels.match(new RegExp(`Id="${rid}"[^>]*Target="([^"]+)"`)) || rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${rid}"`)) || [])[1] : null, img = target ? zip.file('word/' + target.replace(/^\/?(word\/)?/, '')) : null;
    if (img && /\.(png|jpe?g)$/i.test(target)) logo = { bytes: await img.async('nodebuffer'), w: ext ? Number(ext[1]) / 12700 : 178, h: ext ? Number(ext[2]) / 12700 : 95 }; }
  // the company block: every line of text between the logo and "Created For"
  const stop = paras.findIndex((q) => /created for/i.test(textOf(q))), company = [];
  for (const q of paras.slice(0, stop < 0 ? paras.indexOf(p.forP) : stop)) { const link = q.match(/<w:hyperlink\b[\s\S]*?<\/w:hyperlink>/), plain = textOf(q.replace(/<w:hyperlink\b[\s\S]*?<\/w:hyperlink>/g, '')).trim();
    if (plain) company.push({ text: plain, bold: /<w:b\s*\/>|<w:b w:val="1"/.test(rPrOf(firstTextRun(q))) }); if (link && textOf(link[0]).trim()) company.push({ text: textOf(link[0]).trim(), link: true }); }
  let footer = ''; for (const name of partsNamed(zip, /^word\/footer\d*\.xml$/)) { const t = textOf(await zip.file(name).async('string')).trim(); if (t) { footer = t; break; } }
  const headRow = p.rows[0].match(CELL) || [];
  return { logo, company, footer, levels: await bulletLevels(zip, p.bulletP), disclaimer: p.noteP ? textOf(p.noteP).trim() : '', th: [textOf(headRow[0] || '').trim() || 'Description/Scope', textOf(headRow.at(-1) || '').trim() || 'Total'], fill: (p.rows[0].match(/w:fill="([0-9A-Fa-f]{6})"/) || [])[1] || '44546A' };
}
const watermark = (doc, font, w = 612, h = 792) => { doc.save(); doc.rotate(-35, { origin: [w / 2, h / 2] }); doc.font(font).fontSize(120).fillColor('#000').fillOpacity(0.07).text('PREVIEW', 0, h / 2 - 66, { width: w, align: 'center', lineBreak: false }); doc.restore(); doc.fillOpacity(1); };
async function legacyPdf(spec, zip, xml, preview) {
  const look = await legacyLook(zip, xml);
  return new Promise((resolve, reject) => {
    const M = 72, W = 612 - 2 * M, TW = 485.75, DESC = 382.25, TOT = TW - DESC, PADX = 5.4, BOTTOM = 792 - M, GRAY = '#5A5A5A', LINE = '#BFBFBF';
    const doc = new PDFDocument({ size: 'LETTER', margins: { top: M, bottom: 0, left: M, right: M }, info: { Title: `${spec.projectName} Proposal`, Author: 'byOther Construction, LLC' } });
    const chunks = []; doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    doc.registerFont('r', FONT('Carlito-Regular.ttf')); doc.registerFont('b', FONT('Carlito-Bold.ttf')); doc.registerFont('i', FONT('Carlito-Italic.ttf'));
    let y = M;
    // every page: the date at the top right and the company name at the bottom, as in the template's header and footer
    const frame = () => { if (preview) watermark(doc, 'b');
      doc.font('r').fontSize(11).fillColor('#000').text(spec.date, M, 36, { width: W, align: 'right', lineBreak: false }); if (look.footer) doc.font('r').fontSize(12).fillColor('#000').text(look.footer, M, 792 - 36 - 28, { lineBreak: false }); };
    const newPage = () => { doc.addPage(); frame(); y = M; };
    const hOf = (t, w, font, size) => { doc.font(font).fontSize(size); return doc.heightOfString(t, { width: w, lineGap: 0 }); };
    // Small capitals the way Word draws them: capitals at full size, everything else as smaller capitals, on one baseline. Wraps by word.
    const smallCaps = (parts, x0, maxW) => {
      const pieces = []; for (const pt of parts) for (const word of String(pt.text).split(/(\s+)/)) { if (!word) continue; const segs = []; let cur = null;
        for (const ch of word) { const small = ch !== ch.toUpperCase(), size = small ? pt.size * 0.8 : pt.size; if (!cur || cur.size !== size) { cur = { text: '', size }; segs.push(cur); } cur.text += ch.toUpperCase(); }
        let w = 0; for (const s of segs) { doc.font(pt.font).fontSize(s.size); s.w = doc.widthOfString(s.text); w += s.w; } pieces.push({ segs, w, space: /^\s+$/.test(word), pt }); }
      const big = Math.max(...parts.map((q) => q.size)), lineH = big * 1.22; let x = x0;
      for (const pc of pieces) { if (!pc.space && x + pc.w > x0 + maxW && x > x0) { x = x0; y += lineH; } if (pc.space && x === x0) continue;
        const startX = x; for (const s of pc.segs) { doc.font(pc.pt.font).fontSize(s.size).fillColor(pc.pt.color || GRAY).text(s.text, x, y + (big - s.size) * 0.75, { lineBreak: false }); x += s.w; }
        if (pc.pt.underline) doc.lineWidth(0.6).strokeColor(pc.pt.color || GRAY).moveTo(startX, y + big * 0.98).lineTo(x, y + big * 0.98).stroke(); }
      y += lineH; };
    frame();
    if (look.logo) { try { doc.image(look.logo.bytes, M, y, { width: look.logo.w, height: look.logo.h }); y += look.logo.h + 2; } catch { /* a logo that cannot be drawn is left out */ } }
    for (const c of look.company) { if (c.link) { doc.font('r').fontSize(12).fillColor('#0563C1').text(c.text, M, y, { lineBreak: false, underline: true }); y += 15; } else { doc.font(c.bold ? 'b' : 'r').fontSize(14).fillColor(GRAY).text(c.text, M, y, { width: W }); y += hOf(c.text, W, c.bold ? 'b' : 'r', 14) + 0.5; } }
    y += 17; smallCaps([{ text: 'Created For', font: 'r', size: 14, underline: true }, { text: ':', font: 'r', size: 14 }], M, W);
    smallCaps([{ text: forLine(spec), font: 'b', size: 14 }], M, W); y += 17;
    smallCaps([{ text: 'Scope', font: 'r', size: 14, underline: true }, { text: ': ', font: 'r', size: 14 }, ...(spec.proposalId ? [{ text: `[${spec.proposalId}] `, font: 'r', size: 12 }] : []), { text: scopeText(spec), font: 'b', size: 14 }], M, W);
    // the table
    const box = (x, top, w, hgt, fill) => { if (fill) doc.rect(x, top, w, hgt).fill('#' + fill); doc.lineWidth(0.5).strokeColor(LINE).rect(x, top, w, hgt).stroke(); };
    if (y + 21.1 + 60 > BOTTOM) newPage();
    box(M, y, DESC, 21.1, look.fill); box(M + DESC, y, TOT, 21.1, look.fill);
    doc.font('r').fontSize(14).fillColor('#D0CECE').text(look.th[0], M, y + 2.5, { width: DESC, align: 'center', lineBreak: false }).text(look.th[1], M + DESC, y + 2.5, { width: TOT, align: 'center', lineBreak: false }); y += 21.1;
    const lv = look.levels, LINE_H = (size) => size * 1.22;
    const mark = (kind, x, yy, size) => { const c = yy + size * 0.58; if (kind === 'circle') doc.lineWidth(0.6).strokeColor('#000').circle(x + 2, c, 2).stroke(); else if (kind === 'dot') doc.circle(x + 2, c, 1.8).fill('#000'); else doc.rect(x + 0.4, c - 1.6, 3.2, 3.2).fill('#000'); };
    const row = (title, lines, price, note) => {
      if (y + 50 > BOTTOM) newPage();
      let top = y, first = true;
      const close = () => { const hgt = Math.max(y - top, 56.65); box(M, top, DESC, hgt); box(M + DESC, top, TOT, hgt); if (first) { doc.font('b').fontSize(12).fillColor('#000').text(price, M + DESC, top + 15.5, { width: TOT, align: 'center', lineBreak: false }); first = false; } y = top + hgt; };
      const put = (s, font, size, indent, bullet, opts = {}) => { const w = DESC - 2 * PADX - indent, hh = hOf(s, w, font, size);
        if (y + hh > BOTTOM) { close(); newPage(); top = y; }
        if (bullet) mark(bullet.mark, M + PADX + indent - bullet.hanging / 20, y, size);
        doc.font(font).fontSize(size).fillColor('#000').text(s, M + PADX + indent, y, { width: w, lineGap: 0, underline: !!opts.underline }); y += hh; };
      put(title, 'b', 12, 0, null, { underline: true });
      lines.forEach((l, k) => { if (l.heading) { if (k) y += LINE_H(12); if (y + 3 * LINE_H(12) > BOTTOM) { close(); newPage(); top = y; } put(l.text, 'b', 12, 0, null, { underline: true }); } else if (!l.level) put(l.text, 'r', 12, 0, null); else { const b = lv[l.level - 1]; put(l.text, 'r', 12, b.left / 20, b); } });
      if (note && look.disclaimer) { y += 13.5; put(look.disclaimer, 'i', 11, 0, null); }
      close();
    };
    for (const t of spec.trades) row(t.title, t.lines, priceText(t.total), true);
    if (spec.grandTotal) row('TOTAL', [], priceText(sumOf(spec)), false);
    doc.end();
  });
}

// ------------------------------------------------------------------ the byOther templates: filling the placeholders
const P_RE = /<w:p(?:\s[^>]*)?(?<!\/)>[\s\S]*?<\/w:p>/g, T_RE = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g, TR_RE = /<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g;
const TOKEN = /^\$?\[[^[\]]{1,60}\]$/, TRADES_LINE = /^\[Trade\](?:\s*\/\s*\[Trade\])*$/i, REMOVE = '\u0000', MARK = '<!--byother-trades-->';
const SEP_START = /^\s*[,·•|–-]\s*/, SEP_END = /\s*[,·•|–-]\s*$/;
// The content controls of the template are taken off in the filled file (their words stay): it is a finished document, and Word would
// otherwise put the template's sample values back from the file's data store.
const unwrapSdt = (xml) => { let prev; do { prev = xml; xml = xml.replace(/<w:sdt>(?:(?!<w:sdt>|<\/w:sdt>)[\s\S])*?<w:sdtContent>((?:(?!<w:sdt>|<\/w:sdt>)[\s\S])*?)<\/w:sdtContent>\s*<\/w:sdt>/g, (m, inner) => inner); } while (xml !== prev); return xml; };
// a table cell needs at least one paragraph
const fixCells = (xml) => xml.replace(/(<w:tc\b[^>]*>(?:<w:tcPr>[\s\S]*?<\/w:tcPr>)?)\s*<\/w:tc>/g, '$1<w:p/></w:tc>');
const tradeNames = (spec) => spec.trades.map((t) => (/[a-z]/.test(t.name) ? t.name : titleCase(t.title)));
// The contract sums of a change order. This change order is the trades' total unless given; the revised contract is the three together.
export function contractSums(spec) {
  const c = spec.contract || {}, r = (v) => (v === null || v === undefined ? null : roundAway(Number(v)));
  const raw = { original: c.original, previous: c.previous, thisCo: c.thisCo ?? sumOf(spec) }, known = (v) => v !== null && v !== undefined && Number.isFinite(Number(v));
  // the revised contract is the true total rounded (so it matches the books even when the parts have cents)
  const revised = known(raw.original) && known(raw.previous) && known(raw.thisCo) ? roundAway(Math.round((Number(raw.original) + Number(raw.previous) + Number(raw.thisCo)) * 100) / 100) : null;
  return { original: r(raw.original), previous: r(raw.previous), thisCo: r(raw.thisCo), revised };
}
// What each placeholder becomes. An empty value: a line that is only that placeholder shows "—" (or is left out, for the second address
// line); inside a line the placeholder is taken out with the comma or dot that joined it.
function placeholderValues(spec) {
  const rev = spec.revisionNo ? ` – Revision ${spec.revisionNo}` : '', street = str(spec.street), cityLine = str(spec.cityLine);
  return { '[PXXXXX]': spec.coNumber ? spec.originalProposal || '' : spec.originalProposal || spec.proposalId || '', '[Month D, YYYY]': spec.date || '', '[Project Name]': spec.projectName, '[GC Name]': spec.createdFor || '',
    '[Project Location]': cityState(cityLine) || spec.location || '', '[Street Address]': street || (cityLine ? REMOVE : ''), '[City, FL ZIP]': cityLine || REMOVE,
    '[CO-XX]': spec.coNumber ? spec.coNumber + rev : '', '[TRADE]': '', '$[Amount]': signedPrice(contractSums(spec).thisCo), '[Amount]': signedPrice(contractSums(spec).thisCo).replace('$', '') };
}
const valueOf = (vals, key, spec) => (Object.prototype.hasOwnProperty.call(vals, key) ? vals[key] : TRADES_LINE.test(key) ? [spec.title, tradeNames(spec).join(' / ')].filter(Boolean).join(' – ') + (spec.revisionNo ? ` – Revision ${spec.revisionNo}` : '') : undefined);
// Word can split a placeholder over several runs ("[Project " and "Name]", "$" and "[Amount]", "[Trade]" " / " "[Trade]"). The text of
// each placeholder is gathered into the first run it starts in, so it is filled as one.
const SPAN = /\[Trade\](?:\s*\/\s*\[Trade\])+|\$?\[[^[\]]{1,60}\]/gi;
function mergeTokens(p) {
  const texts = [...p.matchAll(T_RE)].map((m) => unesc(m[1])); if (texts.length < 2) return p;
  const whole = texts.join(''), starts = []; let at = 0; for (const t of texts) { starts.push(at); at += t.length; }
  const runOf = (i) => { let k = 0; while (k + 1 < starts.length && starts[k + 1] <= i) k++; return k; };
  let changed = false;
  for (const m of whole.matchAll(SPAN)) {
    const a = runOf(m.index), b = runOf(m.index + m[0].length - 1); if (a === b) continue;
    changed = true; const pre = whole.slice(starts[a], m.index), post = whole.slice(m.index + m[0].length, starts[b] + texts[b].length);
    texts[a] = pre + m[0]; for (let k = a + 1; k < b; k++) texts[k] = ''; texts[b] = post;
  }
  return changed ? setTexts(p, texts) : p;
}
const normalizeRuns = (xml) => xml.replace(P_RE, (p) => mergeTokens(p));
const setTexts = (p, list) => { let k = 0; return p.replace(T_RE, () => `<w:t xml:space="preserve">${esc(list[k++] ?? '')}</w:t>`); };
function fillParagraph(p, vals, spec) {
  const texts = [...p.matchAll(T_RE)].map((m) => unesc(m[1])); if (!texts.length) return p;
  const whole = texts.join('').trim(); let touched = false; const emptied = [];
  const out = texts.map((s, k) => {
    const key = s.trim(), v = valueOf(vals, key, spec);
    if (v !== undefined) { touched = true; if (v === '' || v === REMOVE) emptied.push(k); return v === REMOVE ? '' : s.replace(key, () => v); }
    if (TOKEN.test(key)) { touched = true; emptied.push(k); return ''; }
    let t = s; if (/\[Trade\]/i.test(t)) { touched = true; t = t.replace(/\[Trade\](?:\s*\/\s*\[Trade\])*/gi, () => valueOf(vals, '[Trade]', spec)); }
    for (const [tok, val] of Object.entries(vals)) if (t.includes(tok)) { touched = true; t = t.split(tok).join(val === REMOVE ? '' : val); }
    return t;
  });
  if (!touched) return p;
  if (!out.join('').trim()) { const v = valueOf(vals, whole, spec); return v === '' && whole.startsWith('[') && !whole.startsWith('[TRADE') ? setTexts(p, ['—']) : ''; }
  for (const e of emptied) {
    let j = e + 1; while (j < out.length && !out[j]) j++;
    if (j < out.length && SEP_START.test(out[j])) { out[j] = out[j].replace(SEP_START, ''); continue; }
    j = e - 1; while (j >= 0 && !out[j]) j--; if (j >= 0) out[j] = out[j].replace(SEP_END, '');
  }
  return setTexts(p, out);
}
const fillPart = (xml, vals, spec) => fixCells(normalizeRuns(unwrapSdt(xml)).replace(P_RE, (p) => fillParagraph(p, vals, spec)));

// Paragraph properties are written in the order Word expects.
const PPR_ORDER = ['pStyle', 'keepNext', 'keepLines', 'pageBreakBefore', 'framePr', 'widowControl', 'numPr', 'suppressLineNumbers', 'pBdr', 'shd', 'tabs', 'suppressAutoHyphens', 'kinsoku', 'wordWrap', 'overflowPunct', 'topLinePunct', 'autoSpaceDE', 'autoSpaceDN', 'bidi', 'adjustRightInd', 'snapToGrid', 'spacing', 'ind', 'contextualSpacing', 'mirrorIndents', 'suppressOverlap', 'jc', 'textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl', 'divId', 'cnfStyle', 'rPr', 'sectPr', 'pPrChange'];
function childrenOf(x) {
  const out = []; let i = 0;
  while (i < x.length) { const m = /^\s*<w:([A-Za-z]+)\b[^>]*?(\/?)>/.exec(x.slice(i)); if (!m) break;
    if (m[2]) { out.push({ name: m[1], xml: m[0].trim() }); i += m[0].length; continue; }
    const close = `</w:${m[1]}>`, end = x.indexOf(close, i); if (end < 0) break; out.push({ name: m[1], xml: x.slice(i, end + close.length).trim() }); i = end + close.length; }
  return out;
}
const RPR_ORDER = ['rStyle', 'rFonts', 'b', 'bCs', 'i', 'iCs', 'caps', 'smallCaps', 'strike', 'dstrike', 'outline', 'shadow', 'emboss', 'imprint', 'noProof', 'snapToGrid', 'vanish', 'webHidden', 'color', 'spacing', 'w', 'kern', 'position', 'sz', 'szCs', 'highlight', 'u', 'effect', 'bdr', 'shd', 'fitText', 'vertAlign', 'rtl', 'cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath'];
// Sets properties of a paragraph (pPr) or a run (rPr): each value is the new element, null to take it out, or a function of the old one.
function setProps(x, tag, order, set) {
  const open = x.match(tag === 'pPr' ? /^<w:p(?:\s[^>]*)?>/ : /^<w:r(?:\s[^>]*)?>/)[0], m = x.match(new RegExp(`<w:${tag}>([\\s\\S]*?)</w:${tag}>`)), kids = childrenOf(m ? m[1] : '');
  for (const [name, v] of Object.entries(set)) { const i = kids.findIndex((c) => c.name === name); const was = i >= 0 ? kids.splice(i, 1)[0].xml : null; const now = typeof v === 'function' ? v(was) : v; if (now) kids.push({ name, xml: now }); }
  const idx = (n) => { const i = order.indexOf(n); return i < 0 ? 99 : i; }; kids.sort((a, b) => idx(a.name) - idx(b.name));
  const props = `<w:${tag}>${kids.map((c) => c.xml).join('')}</w:${tag}>`; return m ? x.replace(m[0], () => props) : x.replace(open, () => open + props);
}
const setPPr = (p, set) => setProps(p, 'pPr', PPR_ORDER, set);
const styleXml = (styles, id) => (styles.match(new RegExp(`<w:style\\b[^>]*w:styleId="${String(id).replace(/[^\w-]/g, '')}"[^>]*>[\\s\\S]*?</w:style>`)) || [''])[0];
// The bullet list of the template's scope lines: its number (from the paragraph, or its style as in the byOther templates) and the indent and
// mark of levels 1 to 3. Levels the template does not define are added after its first level (15 pt further in each, "–" and "·").
async function bulletList(zip, bulletP) {
  const styles = (await zip.file('word/styles.xml')?.async('string')) || '', numbering = (await zip.file('word/numbering.xml')?.async('string')) || '';
  let numId = (bulletP.match(/<w:numId w:val="(\d+)"/) || [])[1], sid = (bulletP.match(/<w:pStyle w:val="([^"]+)"/) || [])[1];
  for (let k = 0; !numId && sid && k < 12; k++) { const st = styleXml(styles, sid); numId = (st.match(/<w:numId w:val="(\d+)"/) || [])[1]; sid = (st.match(/<w:basedOn w:val="([^"]+)"/) || [])[1]; }
  const fallback = { numId: null, levels: [0, 1, 2].map((k) => ({ left: 300 * (k + 1), hanging: 220 })), numbering: null };
  if (!numId || numId === '0' || !numbering) return fallback;
  const abs = (numbering.match(new RegExp(`<w:num w:numId="${numId}"[^>]*>[\\s\\S]*?<w:abstractNumId w:val="(\\d+)"`)) || [])[1]; if (abs === undefined) return fallback;
  const def = (numbering.match(new RegExp(`<w:abstractNum\\b[^>]*w:abstractNumId="${abs}"[^>]*>[\\s\\S]*?</w:abstractNum>`)) || [])[0]; if (!def) return fallback;
  const lvl = (k) => (def.match(new RegExp(`<w:lvl w:ilvl="${k}"[^>]*>[\\s\\S]*?</w:lvl>`)) || [])[0];
  const indOf = (l, k) => { const ind = (l?.match(/<w:ind\b[^>]*\/>/) || [])[0]; return { left: Number((ind?.match(/w:(?:left|start)="(-?\d+)"/) || [])[1] ?? 300 * (k + 1)), hanging: Number((ind?.match(/w:hanging="(\d+)"/) || [])[1] ?? 220) }; };
  const l0 = indOf(lvl(0), 0), levels = [0, 1, 2].map((k) => (lvl(k) ? indOf(lvl(k), k) : { left: l0.left + 300 * k, hanging: l0.hanging }));
  let added = '';
  for (const k of [1, 2]) if (!lvl(k)) { const rPr = (lvl(0)?.match(/<w:rPr>[\s\S]*?<\/w:rPr>/) || [''])[0];
    added += `<w:lvl w:ilvl="${k}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${k === 1 ? '–' : '·'}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${levels[k].left}" w:hanging="${levels[k].hanging}"/></w:pPr>${rPr}</w:lvl>`; }
  return { numId, levels, numbering: added ? numbering.replace(def, () => def.replace(/(<w:lvl\b[\s\S]*<\/w:lvl>)/, (m) => m + added)) : null };
}
// One row per trade, copied from the template's [TRADE] row: the trade name, its scope lines as the template's bullets (levels 2 and 3
// further in), plain lines without a bullet, sub-headings in the trade's look, and the price in the Total column.
function tradeRowsXml(proto, spec, list, vals) {
  const rowOpen = proto.match(/^<w:tr\b[^>]*>/)[0], trPr = (proto.match(/<w:trPr>[\s\S]*?<\/w:trPr>/) || [''])[0], cells = proto.match(CELL) || [];
  const head = (c) => c.match(/^<w:tc\b[^>]*>/)[0] + ((c.match(/<w:tcPr>[\s\S]*?<\/w:tcPr>/) || [''])[0]);
  const c0 = cells[0].match(P_RE) || [], last = cells.at(-1), cl = last.match(P_RE) || [];
  const tradeP = c0.find((p) => textOf(p).includes('[TRADE]')), bulletP = c0.find((p) => p !== tradeP && textOf(p).trim()) ?? tradeP;
  const amountP = cl.find((p) => /\[Amount\]/.test(textOf(p))) ?? cl.find((p) => textOf(p).includes('$')) ?? cl[0];
  const numPr = (lv, id) => `<w:numPr><w:ilvl w:val="${lv}"/><w:numId w:val="${id}"/></w:numPr>`;
  const bulletAt = (lv) => (lv === 1 ? (/<w:numPr>/.test(bulletP) ? setPPr(bulletP, { numPr: (was) => was.replace(/<w:ilvl w:val="\d+"\s*\/>/, '<w:ilvl w:val="0"/>') }) : bulletP)
    : setPPr(bulletP, { numPr: list.numId ? numPr(lv - 1, list.numId) : null, ind: `<w:ind w:left="${list.levels[lv - 1].left}" w:hanging="${list.numId ? list.levels[lv - 1].hanging : 0}"/>` }));
  const BULLET = [setPPr(bulletP, { numPr: numPr(0, 0), ind: '<w:ind w:left="0" w:hanging="0"/>' }), bulletAt(1), bulletAt(2), bulletAt(3)];
  const subHead = setPPr(tradeP, { spacing: (was) => (was ? (/w:before=/.test(was) ? was.replace(/w:before="\d+"/, 'w:before="160"') : was.replace('<w:spacing', '<w:spacing w:before="160"')) : '<w:spacing w:before="160"/>') });
  const lineXml = (l, k) => (l.heading ? withText(k ? subHead : tradeP, l.text) : withText(BULLET[l.level], l.text, rPrOf(firstTextRun(bulletP))));
  const mid = cells.slice(1, -1).map((c) => fillPart(c, vals, spec)).join('');
  const rowFor = (title, lines, price) => `${rowOpen}${trPr}${head(cells[0])}${withText(tradeP, title)}${lines.map(lineXml).join('')}</w:tc>${mid}${fillPart(last.replace(amountP, () => withText(amountP, price)), vals, spec)}</w:tr>`;
  return spec.trades.map((t) => rowFor(t.title, t.lines, priceText(t.total))).join('') + (spec.grandTotal ? rowFor('TOTAL', [], priceText(sumOf(spec))) : '');
}
// The change order's sums: the row labelled original contract, previously approved change orders, this change order and revised contract.
function fillSums(xml, spec) {
  const s = contractSums(spec);
  return xml.replace(TR_RE, (row) => {
    const cells = row.match(CELL) || []; if (cells.length < 2 || !/\[Amount\]/.test(textOf(cells.at(-1)))) return row;
    const label = textOf(cells[0]).trim().toLowerCase();
    const v = /original contract/.test(label) ? s.original : /previous|approved change/.test(label) ? s.previous : /revised|new contract|adjusted contract/.test(label) ? s.revised : /this change order|change order (total|amount)/.test(label) ? s.thisCo : undefined;
    return v === undefined ? row : row.replace(/(<w:t(?:\s[^>]*)?>)\s*\$?\[Amount\]\s*(<\/w:t>)/, (m, a, b) => a + esc(signedPrice(v)) + b);
  });
}
async function fillPlaceholders(spec, zip, xml, key) {
  const vals = placeholderValues(spec);
  xml = normalizeRuns(unwrapSdt(xml));
  const rows = [...xml.matchAll(TR_RE)].filter((m) => /\[TRADE\]/.test(textOf(m[0]))); if (!rows.length) throw new Error(NEEDS);
  const proto = rows[0][0];
  for (const m of [...rows].reverse()) xml = xml.slice(0, m.index) + (m === rows[0] ? MARK : '') + xml.slice(m.index + m[0].length);
  xml = fillPart(fillSums(xml, spec), vals, spec);
  const c0 = (proto.match(CELL) || [''])[0].match(P_RE) || [], bulletP = c0.find((p) => !textOf(p).includes('[TRADE]') && textOf(p).trim()) ?? c0[0] ?? '<w:p></w:p>';
  const list = await bulletList(zip, bulletP);
  zip.file('word/document.xml', xml.replace(MARK, () => tradeRowsXml(proto, spec, list, vals)), { createFolders: false });
  if (list.numbering && spec.trades.some((t) => t.lines.some((l) => l.level >= 2))) zip.file('word/numbering.xml', list.numbering, { createFolders: false });
  await fitRows(zip, key);
  for (const name of partsNamed(zip, /^word\/(header|footer)\d*\.xml$/)) { const h = await zip.file(name).async('string'), fixed = fixDateField(fillPart(h, vals, spec), spec.date); if (fixed !== h) zip.file(name, fixed, { createFolders: false }); }
  // the file's data store (behind the content controls) carries the same values, so nothing in the file still reads "[Project Name]"
  for (const name of partsNamed(zip, /^customXml\/item\d+\.xml$/)) {
    const x = await zip.file(name).async('string'), y = x.replace(/>([^<>]+)</g, (m, t) => { const v = valueOf(vals, unesc(t).trim(), spec); return v === undefined ? m : `>${esc(v === REMOVE ? '' : v)}<`; });
    if (y !== x) zip.file(name, y, { createFolders: false });
  }
  return zip;
}
const NEEDS = 'That file is not a proposal or change order template. Start from the byOther template: it needs a table row with [TRADE], the bullet lines under it and $[Amount] in its Total column.';
// What a byOther template has, for the owner loading one. Throws a plain sentence when the trade row is not usable.
async function checkPlaceholders(zip, xml) {
  xml = normalizeRuns(unwrapSdt(xml));
  const row = [...xml.matchAll(TR_RE)].map((m) => m[0]).find((r) => /\[TRADE\]/.test(textOf(r))); if (!row) throw new Error(NEEDS);
  const cells = row.match(CELL) || []; if (cells.length < 2 || !/\[Amount\]/.test(textOf(cells.at(-1)))) throw new Error('The template’s [TRADE] row needs $[Amount] in its Total column (the last column of that row).');
  const c0 = cells[0].match(P_RE) || [], bulletP = c0.find((p) => !textOf(p).includes('[TRADE]') && textOf(p).trim());
  if (!bulletP || !(await bulletList(zip, bulletP)).numId) throw new Error('The template’s [TRADE] row needs at least one bullet line under [TRADE] (a line in a bulleted style, such as Scope Item).');
  const all = [xml, ...(await Promise.all(partsNamed(zip, /^word\/(header|footer)\d*\.xml$/).map(async (n) => normalizeRuns(await zip.file(n).async('string')))))].join('');
  const placeholders = [...new Set([...all.matchAll(T_RE)].map((m) => unesc(m[1]).trim()).filter((t) => TOKEN.test(t) || TRADES_LINE.test(t)))];
  const sums = [...xml.matchAll(TR_RE)].map((m) => m[0].match(CELL) || []).filter((c) => c.length >= 2 && /\[Amount\]/.test(textOf(c.at(-1))) && !/\[TRADE\]/.test(textOf(c[0]))).map((c) => textOf(c[0]).trim()).filter(Boolean);
  const note = (xml.match(P_RE) || []).find((p) => /not (explicitly )?(listed|included)/i.test(textOf(p)));
  return { kind: 'byOther', document: sums.length ? 'change order' : 'proposal', placeholders, bulletLines: c0.filter((p) => p !== c0.find((q) => textOf(q).includes('[TRADE]')) && textOf(p).trim()).length, sums, disclaimer: note ? textOf(note).trim() : null };
}

// ------------------------------------------------------------------ the byOther templates: the PDF, laid out like Word lays out the filled file
// A small layout of what the templates use: paragraph and character styles, bullets, tab stops, line breaks, the PAGE field, pictures,
// tables (column grid, cell margins, borders, shading, row heights, header rows repeated on a new page, rows kept whole when they fit),
// page breaks, keep-with-next, and the header and footer of the first page and the others. Fonts are the template's own (embedded).
const twip = (v) => Number(v || 0) / 20, emu = (v) => Number(v || 0) / 12700;
const attr = (x, name) => { const m = x?.match(new RegExp(`\\bw:${name}="([^"]*)"`)); return m ? m[1] : undefined; };
const el = (x, tag) => (x?.match(new RegExp(`<w:${tag}\\b(?:[^>]*?/>|[^>]*>[\\s\\S]*?</w:${tag}>)`)) || [])[0];
const onOff = (x, tag) => { const m = x?.match(new RegExp(`<w:${tag}(?:\\s[^>]*)?/>`)); if (!m) return undefined; const v = attr(m[0], 'val'); return !(v === '0' || v === 'false' || v === 'off'); };
const col = (v) => (!v || v === 'auto' ? '#000000' : '#' + v);
function parseP(x, b) {
  const o = { ...b }; if (!x) return o;
  const sp = el(x, 'spacing'); if (sp) { if (attr(sp, 'before') !== undefined) o.before = twip(attr(sp, 'before')); if (attr(sp, 'after') !== undefined) o.after = twip(attr(sp, 'after'));
    const line = attr(sp, 'line'), rule = attr(sp, 'lineRule') || 'auto'; if (line !== undefined) o.line = rule === 'auto' ? { factor: Number(line) / 240 } : rule === 'exact' ? { exact: twip(line) } : { atLeast: twip(line) }; }
  const ind = el(x, 'ind'); if (ind) { for (const [k, names] of [['left', ['left', 'start']], ['right', ['right', 'end']], ['hanging', ['hanging']], ['firstLine', ['firstLine']]]) for (const n of names) if (attr(ind, n) !== undefined) o[k] = twip(attr(ind, n));
    if (attr(ind, 'hanging') !== undefined) o.firstLine = 0; else if (attr(ind, 'firstLine') !== undefined) o.hanging = 0; }
  const jc = el(x, 'jc'); if (jc) o.jc = attr(jc, 'val');
  for (const t of ['keepNext', 'pageBreakBefore']) { const v = onOff(x, t); if (v !== undefined) o[t] = v; }
  const np = el(x, 'numPr'); if (np) { const il = attr(el(np, 'ilvl'), 'val'), id = attr(el(np, 'numId'), 'val'); o.num = { ilvl: il !== undefined ? Number(il) : (o.num?.ilvl ?? 0), numId: id !== undefined ? id : o.num?.numId }; }
  const bdr = el(x, 'pBdr'); if (bdr) { o.border = {}; for (const side of ['top', 'bottom']) { const s = el(bdr, side); if (s && !/^(nil|none)$/.test(attr(s, 'val') || '')) o.border[side] = { w: Number(attr(s, 'sz') || 4) / 8, space: Number(attr(s, 'space') || 0), color: col(attr(s, 'color')) }; } }
  const tabs = el(x, 'tabs'); if (tabs) o.tabs = [...tabs.matchAll(/<w:tab\b[^>]*\/>/g)].map((t) => ({ val: attr(t[0], 'val'), pos: twip(attr(t[0], 'pos')) })).filter((t) => t.val !== 'clear').sort((a, b) => a.pos - b.pos);
  return o;
}
function parseR(x, b) {
  const o = { ...b }; if (!x) return o;
  const f = el(x, 'rFonts'); if (f) { const a = attr(f, 'ascii') ?? attr(f, 'hAnsi'); if (a) o.font = a; }
  for (const [t, k] of [['b', 'bold'], ['i', 'italic'], ['caps', 'caps']]) { const v = onOff(x, t); if (v !== undefined) o[k] = v; }
  const u = el(x, 'u'); if (u) o.underline = attr(u, 'val') !== 'none';
  const c = el(x, 'color'); if (c && attr(c, 'val')) o.color = col(attr(c, 'val'));
  const sz = el(x, 'sz'); if (sz) o.size = Number(attr(sz, 'val')) / 2;
  const cs = el(x, 'spacing'); if (cs) o.cs = twip(attr(cs, 'val'));
  return o;
}
function styleBook(xml) {
  const dd = xml.match(/<w:docDefaults>[\s\S]*?<\/w:docDefaults>/)?.[0] || '', styles = new Map(), memo = new Map();
  const base = { p: parseP(el(el(dd, 'pPrDefault'), 'pPr'), { before: 0, after: 0, line: { factor: 1 }, left: 0, right: 0, hanging: 0, firstLine: 0, jc: 'left' }), r: parseR(el(el(dd, 'rPrDefault'), 'rPr'), { font: 'Calibri', size: 10, color: '#000000', cs: 0 }) };
  for (const m of xml.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)) { const pPr = el(m[2], 'pPr') || ''; styles.set(attr(m[1], 'styleId'), { type: attr(m[1], 'type'), def: attr(m[1], 'default') === '1', basedOn: attr(el(m[2], 'basedOn'), 'val'), pPr: pPr.replace(/<w:rPr>[\s\S]*?<\/w:rPr>/, ''), rPr: el(m[2].replace(pPr, ''), 'rPr') }); }
  const defId = [...styles].find(([, s]) => s.type === 'paragraph' && s.def)?.[0];
  const resolve = (id, depth = 0) => { if (memo.has(id)) return memo.get(id); const s = styles.get(id); if (!s || depth > 12) return base;
    const b = s.basedOn ? resolve(s.basedOn, depth + 1) : base, out = { p: parseP(s.pPr, b.p), r: parseR(s.rPr, b.r) }; memo.set(id, out); return out; };
  return { para: (id) => resolve(styles.has(id) ? id : defId), base };
}
function numberingBook(xml) {
  const abs = new Map(), nums = new Map();
  for (const m of (xml || '').matchAll(/<w:abstractNum\b[^>]*w:abstractNumId="(\d+)"[^>]*>([\s\S]*?)<\/w:abstractNum>/g)) { const lv = new Map();
    for (const l of m[2].matchAll(/<w:lvl w:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvl>/g)) { const ind = el(el(l[2], 'pPr'), 'ind');
      lv.set(Number(l[1]), { fmt: attr(el(l[2], 'numFmt'), 'val') || 'bullet', text: attr(el(l[2], 'lvlText'), 'val') ?? '', start: Number(attr(el(l[2], 'start'), 'val') ?? 1), left: ind ? twip(attr(ind, 'left') ?? attr(ind, 'start')) : null, hanging: ind ? twip(attr(ind, 'hanging')) : null, rPr: el(l[2], 'rPr') }); }
    abs.set(m[1], lv); }
  for (const m of (xml || '').matchAll(/<w:num w:numId="(\d+)"[^>]*>([\s\S]*?)<\/w:num>/g)) nums.set(m[1], attr(el(m[2], 'abstractNumId'), 'val'));
  const counters = new Map();
  return { level: (num) => (num?.numId && num.numId !== '0' ? abs.get(nums.get(num.numId))?.get(num.ilvl ?? 0) ?? null : null),
    label(num, lvl) { if (lvl.fmt === 'bullet') return lvl.text.replace(/[\uf0b7\uf0a7]/g, '•') || '•'; const c = counters.get(num.numId) || []; c[num.ilvl] = (c[num.ilvl] ?? lvl.start - 1) + 1; c.length = num.ilvl + 1; counters.set(num.numId, c);
      return lvl.text.replace(/%(\d)/g, (m, d) => String(c[Number(d) - 1] ?? 1)); } };
}
// Block-level parts in order: paragraphs and tables (a table inside a table is kept whole).
function blocksOf(xml) {
  const out = [], START = /<w:tbl>|<w:p(?:\s[^>]*)?\/>|<w:p(?:\s[^>]*)?>/g; let i = 0;
  for (;;) { START.lastIndex = i; const m = START.exec(xml); if (!m) break;
    if (m[0] === '<w:tbl>') { const TT = /<w:tbl>|<\/w:tbl>/g; TT.lastIndex = m.index; let depth = 0, n, j = xml.length; while ((n = TT.exec(xml))) { depth += n[0] === '<w:tbl>' ? 1 : -1; if (!depth) { j = TT.lastIndex; break; } } out.push({ type: 'tbl', xml: xml.slice(m.index, j) }); i = j; }
    else if (m[0].endsWith('/>')) { out.push({ type: 'p', xml: m[0] }); i = START.lastIndex; }
    else { const e = xml.indexOf('</w:p>', START.lastIndex); if (e < 0) break; out.push({ type: 'p', xml: xml.slice(m.index, e + 6) }); i = e + 6; } }
  return out;
}
// The template's embedded fonts (word/fonts/*.odttf), unscrambled as Word scrambles them: the first 32 bytes are XORed with the font key.
const FONT_CACHE = new Map();
async function embeddedFonts(zip, key) {
  if (FONT_CACHE.has(key)) return FONT_CACHE.get(key);
  const out = {};
  try {
    const ft = await zip.file('word/fontTable.xml')?.async('string'), rels = await zip.file('word/_rels/fontTable.xml.rels')?.async('string');
    for (const m of (ft && rels ? ft.matchAll(/<w:font w:name="([^"]+)"[^>]*>([\s\S]*?)<\/w:font>/g) : [])) for (const e of m[2].matchAll(/<w:embed(Regular|Bold|Italic|BoldItalic)\b([^>]*)\/>/g)) {
      try {
        const rid = (e[2].match(/r:id="([^"]+)"/) || [])[1], fk = (e[2].match(/w:fontKey="\{?([0-9A-Fa-f-]{36})\}?"/) || [])[1];
        const target = rid && (rels.match(new RegExp(`Id="${rid}"[^>]*Target="([^"]+)"`)) || rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${rid}"`)) || [])[1]; if (!target || !fk) continue;
        const f = zip.file('word/' + target.replace(/^\/?(word\/)?/, '')); if (!f) continue;
        const b = Buffer.from(await f.async('nodebuffer')), k = Buffer.from(fk.replace(/-/g, ''), 'hex').reverse(); for (let i = 0; i < 32 && i < b.length; i++) b[i] ^= k[i % 16];
        const tag = b.subarray(0, 4).toString('latin1'); if (!(b.readUInt32BE(0) === 0x00010000 || tag === 'OTTO' || tag === 'true')) continue;
        new PDFDocument({ autoFirstPage: false }).font(b);   // a font pdfkit cannot read is not used
        (out[m[1]] ||= {})[e[1]] = b;
      } catch { /* that font is not used; the Carlito fonts stand in */ }
    }
  } catch { /* no usable fonts */ }
  FONT_CACHE.set(key, out); if (FONT_CACHE.size > 8) FONT_CACHE.delete(FONT_CACHE.keys().next().value);
  return out;
}
const relsOf = async (zip, part) => { const x = await zip.file(part.replace(/([^/]+)$/, '_rels/$1.rels'))?.async('string'), m = new Map(); for (const r of (x || '').matchAll(/<Relationship\b[^>]*>/g)) m.set((r[0].match(/Id="([^"]+)"/) || [])[1], (r[0].match(/Target="([^"]+)"/) || [])[1]); return m; };
async function mediaOf(zip, part) {
  const rels = await relsOf(zip, part), out = new Map(), dir = part.replace(/[^/]+$/, '');
  for (const [id, t] of rels) if (t && /\.(png|jpe?g)$/i.test(t)) { const f = zip.file(t.startsWith('/') ? t.slice(1) : path.posix.normalize(dir + t)); if (f) out.set(id, await f.async('nodebuffer')); }
  return { rels, media: out };
}
// What the layout needs from the filled file: styles, numbering, fonts, the page set-up, the header and footer parts and the body.
async function readLayout(zip, key) {
  const xml = await zip.file('word/document.xml').async('string'), styles = styleBook((await zip.file('word/styles.xml')?.async('string')) || ''), numbering = numberingBook(await zip.file('word/numbering.xml')?.async('string'));
  const fonts = await embeddedFonts(zip, key), docMedia = await mediaOf(zip, 'word/document.xml');
  const sect = (xml.match(/<w:sectPr\b[^>]*>(?:(?!<w:sectPr)[\s\S])*?<\/w:sectPr>\s*<\/w:body>/) || [''])[0];
  const pg = el(sect, 'pgSz'), mar = el(sect, 'pgMar'), W = pg ? twip(attr(pg, 'w')) : 612, H = pg ? twip(attr(pg, 'h')) : 792;
  const M = { top: twip(attr(mar, 'top') ?? 1440), bottom: twip(attr(mar, 'bottom') ?? 1440), left: twip(attr(mar, 'left') ?? 1440), right: twip(attr(mar, 'right') ?? 1440), header: twip(attr(mar, 'header') ?? 720), footer: twip(attr(mar, 'footer') ?? 720) };
  const titlePg = onOff(sect, 'titlePg') === true;
  const partFor = async (kind, type) => { const ref = [...sect.matchAll(new RegExp(`<w:${kind}Reference\\b[^>]*/>`, 'g'))].map((m) => m[0]).find((r) => attr(r, 'type') === type); const id = ref && (ref.match(/r:id="([^"]+)"/) || [])[1], target = id && docMedia.rels.get(id);
    if (!target) return null; const name = 'word/' + target.replace(/^\/?(word\/)?/, ''), x = await zip.file(name)?.async('string'); if (!x) return null; return { blocks: blocksOf(x), ...(await mediaOf(zip, name)) }; };
  const parts = { header: await partFor('header', 'default'), footer: await partFor('footer', 'default'), firstHeader: titlePg ? await partFor('header', 'first') : null, firstFooter: titlePg ? await partFor('footer', 'first') : null };
  const body = blocksOf((xml.match(/<w:body>([\s\S]*)<\/w:body>/) || ['', ''])[1]);   // the section's own settings are not a paragraph or table
  return { xml, styles, numbering, fonts, docMedia, W, H, M, titlePg, parts, body };
}
// The layout tools on a PDF document (pdfkit measures the words): paragraphs and tables laid out in a width, and drawn.
function layoutKit(doc, { styles, numbering, fonts }) {
  // the fonts: the template's own, else Carlito (a Calibri-compatible font) in the same weight
  for (const [fam, st] of Object.entries(fonts)) for (const [s, b] of Object.entries(st)) doc.registerFont(`${fam}/${s}`, b);
  for (const s of ['Regular', 'Bold', 'Italic']) doc.registerFont(`Carlito/${s}`, FONT(`Carlito-${s}.ttf`));
  const mainFamily = styles.base.r.font, metrics = new Map();
  const fontOf = (rp) => { const fam = fonts[rp.font] ? rp.font : fonts[mainFamily] ? mainFamily : null, want = rp.bold && rp.italic ? 'BoldItalic' : rp.bold ? 'Bold' : rp.italic ? 'Italic' : 'Regular';
    if (fam) { const st = fonts[fam]; return `${fam}/${st[want] ? want : want === 'BoldItalic' && st.Bold ? 'Bold' : 'Regular' in st ? 'Regular' : Object.keys(st)[0]}`; }
    return `Carlito/${want === 'BoldItalic' ? 'Bold' : want}`; };
  const met = (name) => { if (!metrics.has(name)) { doc.font(name); const f = doc._font; metrics.set(name, { asc: f.ascender / 1000, desc: -f.descender / 1000, gap: Math.max(0, f.lineGap / 1000) }); } return metrics.get(name); };
  const widthOf = (t, font, size, cs) => { doc.font(font).fontSize(size); return doc.widthOfString(t) + (cs || 0) * t.length; };

  // ---- a paragraph, laid out in a width: lines of pieces, each line with its height and where its baseline is
  const parsePara = (px, media) => {
    const pPr = el(px, 'pPr') || '', st = styles.para(attr(el(pPr, 'pStyle'), 'val')), direct = pPr.replace(/<w:rPr>[\s\S]*?<\/w:rPr>/, '');
    const p = parseP(direct, st.p), mark = parseR(el(pPr, 'rPr'), st.r);
    let inner = px.replace(pPr, '').replace(/<w:fldSimple\b[^>]*w:instr="\s*PAGE\b[^"]*"[^>]*>([\s\S]*?)<\/w:fldSimple>/g, (m, r) => `<w:r>${rPrOf(r)}<w:t>\u0001</w:t></w:r>`).replace(/<w:fldSimple\b[^>]*>([\s\S]*?)<\/w:fldSimple>/g, '$1');
    inner = inner.replace(/<w:r\b(?:(?!<\/w:r>)[\s\S])*?<w:fldChar w:fldCharType="begin"[\s\S]*?<w:fldChar w:fldCharType="end"\s*\/>\s*<\/w:r>/g, (m) => (/<w:instrText[^>]*>\s*PAGE\b/.test(m) ? `<w:r>${rPrOf(m)}<w:t>\u0001</w:t></w:r>` : m.replace(/<w:r\b(?:(?!<\/w:r>)[\s\S])*?(?:<w:fldChar|<w:instrText)[\s\S]*?<\/w:r>/g, '')));
    const runs = [];
    for (const r of inner.matchAll(/<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g)) { const rp = parseR(el(r[1], 'rPr'), st.r), content = r[1].replace(/<w:rPr>[\s\S]*?<\/w:rPr>/, '');
      for (const t of content.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>|<w:cr\s*\/>|<w:noBreakHyphen\s*\/>|<w:drawing>[\s\S]*?<\/w:drawing>/g)) {
        if (t[1] !== undefined) runs.push({ k: 'text', text: rp.caps ? unesc(t[1]).toUpperCase() : unesc(t[1]), rp });
        else if (t[0].startsWith('<w:tab')) runs.push({ k: 'tab', rp }); else if (t[0].startsWith('<w:br') || t[0].startsWith('<w:cr')) runs.push({ k: 'br', rp });
        else if (t[0].startsWith('<w:noBreakHyphen')) runs.push({ k: 'text', text: '-', rp });
        else { const ext = t[0].match(/<wp:extent cx="(\d+)" cy="(\d+)"/), id = (t[0].match(/r:embed="([^"]+)"/) || [])[1], img = id && media.get(id); if (img && ext) runs.push({ k: 'img', bytes: img, w: emu(ext[1]), h: emu(ext[2]), rp }); } } }
    let lvl = numbering.level(p.num); const listed = !!lvl && !!p.num;
    if (listed && !el(direct, 'ind') && lvl.left !== null) { p.left = lvl.left; p.hanging = lvl.hanging ?? 0; p.firstLine = 0; }
    if (!listed) lvl = null;
    return { p, mark, runs, lvl, num: p.num, keepNext: !!p.keepNext, empty: !runs.some((r) => r.k !== 'text' || r.text.trim()) };
  };
  const layoutPara = (para, width, page, scale = 1) => {
    const { p, mark } = para, lines = [], sz = (rp) => (rp.size || 10) * scale;
    const lineOf = () => ({ items: [], x: 0 });
    const startX = p.left + (p.firstLine || 0) - (p.hanging || 0), endX = width - (p.right || 0);
    let cur = lineOf(); cur.x = startX; cur.first = true;
    if (para.lvl) { const label = numbering.label(para.num, para.lvl), rp = parseR(para.lvl.rPr, { ...(para.runs.find((r) => r.k === 'text')?.rp || mark) }), f = fontOf(rp), w = widthOf(label, f, sz(rp), 0);
      cur.items.push({ k: 'text', x: startX, text: label, rp, font: f, size: sz(rp), w }); cur.x = (p.hanging || 0) > 0 ? Math.max(p.left, startX + w) : startX + w + 4; }
    const push = () => { lines.push(cur); cur = lineOf(); cur.x = p.left; };
    let group = null;   // text after a right or center tab, aligned at the tab stop when the group ends
    const endGroup = () => { if (!group) return; const ws = cur.items.slice(group.from), end = ws.length ? Math.max(...ws.map((i) => i.x + i.w)) : group.start, w = end - group.start;
      const shift = (group.val === 'center' ? group.pos - w / 2 : group.pos - w) - group.start; if (shift > 0) { for (const i of ws) i.x += shift; cur.x += shift; } group = null; };
    for (const r of para.runs) {
      if (r.k === 'br') { endGroup(); push(); continue; }
      if (r.k === 'tab') { endGroup(); const stop = (p.tabs || []).find((t) => t.pos > cur.x + 0.5) || { val: 'left', pos: (Math.floor(cur.x / 36) + 1) * 36 };
        if (stop.val === 'right' || stop.val === 'center' || stop.val === 'end') group = { from: cur.items.length, start: cur.x, pos: stop.pos, val: stop.val === 'center' ? 'center' : 'right' }; else cur.x = stop.pos; continue; }
      if (r.k === 'img') { const w = r.w * scale, h = r.h * scale; if (cur.items.length && cur.x + w > endX) push(); cur.items.push({ k: 'img', x: cur.x, w, h, bytes: r.bytes, rp: r.rp }); cur.x += w; continue; }
      const f = fontOf(r.rp), size = sz(r.rp), cs = r.rp.cs || 0;
      for (const word of r.text.split(/(\s+)/)) { if (!word) continue;
        const shown = word.replace(/\u0001/g, String(page)), w = widthOf(shown, f, size, cs), space = /^\s+$/.test(word);
        if (!space && !group && cur.x + w > endX + 0.01 && cur.items.some((i) => i.k !== 'text' || i.text.trim()) && !(para.lvl && cur.first && cur.items.length === 1)) push();
        if (space && !cur.items.length && !cur.first) continue;
        if (!space && w > endX - p.left && !group) { let piece = ''; for (const ch of shown) { const pw = widthOf(piece + ch, f, size, cs); if (cur.x + pw > endX && piece) { cur.items.push({ k: 'text', x: cur.x, text: piece, rp: r.rp, font: f, size, cs, w: widthOf(piece, f, size, cs) }); push(); piece = ''; } piece += ch; }
          if (piece) { const pw = widthOf(piece, f, size, cs); cur.items.push({ k: 'text', x: cur.x, text: piece, rp: r.rp, font: f, size, cs, w: pw }); cur.x += pw; } continue; }
        cur.items.push({ k: 'text', x: cur.x, text: shown, rp: r.rp, font: f, size, cs, w }); cur.x += w; }
    }
    endGroup(); lines.push(cur);
    // each line's height: Word's line spacing on the font's own height (taller pictures make the line taller)
    const rule = p.line || { factor: 1 }, out = [];
    for (const ln of lines) {
      while (ln.items.length && ln.items.at(-1).k === 'text' && !ln.items.at(-1).text.trim() && ln.items.length > 1) ln.items.pop();
      let asc = 0, desc = 0, nat = 0, img = 0; const texts = ln.items.filter((i) => i.k === 'text'); const ms = texts.length ? texts : [{ font: fontOf(mark), size: sz(mark) }];
      for (const i of ms) { const m = met(i.font); asc = Math.max(asc, m.asc * i.size); desc = Math.max(desc, m.desc * i.size); nat = Math.max(nat, (m.asc + m.desc + m.gap) * i.size); }
      for (const i of ln.items) if (i.k === 'img') img = Math.max(img, i.h);
      let h, base;
      if (rule.exact) { h = rule.exact * scale; base = h - desc; }
      else if (rule.atLeast) { h = Math.max(rule.atLeast * scale, img > asc ? img + desc : nat); base = img > asc ? img : asc + Math.max(0, h - nat); }
      else { const f = rule.factor || 1; if (img > asc) { h = img + desc * f; base = img; } else { h = nat * f; base = f < 1 ? asc * f : asc; } }
      // where the line starts: aligned as the paragraph is (the bullet stays where it is)
      const usedEnd = ln.items.length ? Math.max(...ln.items.map((i) => i.x + i.w)) : 0, room = endX - usedEnd;
      const dx = p.jc === 'right' || p.jc === 'end' ? room : p.jc === 'center' ? room / 2 : 0;
      out.push({ h, draw: (x0, top) => {
        for (const i of ln.items) { const x = x0 + i.x + dx;
          if (i.k === 'img') { try { doc.image(i.bytes, x, top + base - i.h, { width: i.w, height: i.h }); } catch { /* a picture that cannot be drawn is left out */ } continue; }
          if (!i.text.trim()) continue;
          doc.font(i.font).fontSize(i.size).fillColor(i.rp.color || '#000000').text(i.text, x, top + base, { lineBreak: false, baseline: 'alphabetic', characterSpacing: i.cs || 0 });
          if (i.rp.underline) doc.lineWidth(Math.max(0.5, i.size / 18)).strokeColor(i.rp.color || '#000000').moveTo(x, top + base + i.size * 0.12).lineTo(x + i.w, top + base + i.size * 0.12).stroke(); } } });
    }
    // a border above or below the paragraph (the footer's rule), with its space
    const bt = p.border?.top, bb = p.border?.bottom, bars = (b, at) => (x0, top) => doc.lineWidth(b.w).strokeColor(b.color).moveTo(x0 + p.left, top + at).lineTo(x0 + width - (p.right || 0), top + at).stroke();
    if (bt) out.unshift({ h: bt.w + bt.space, draw: bars(bt, bt.w / 2) });
    if (bb) out.push({ h: bb.w + bb.space, draw: (x0, top) => bars(bb, bb.space + bb.w / 2)(x0, top) });
    return { kind: 'p', before: (p.before || 0) * scale, after: (p.after || 0) * scale, lines: out, keepNext: para.keepNext, pageBreakBefore: !!p.pageBreakBefore, empty: para.empty };
  };

  // ---- a table, laid out in the page width: rows of cells, each cell a list of lines and spaces
  const sideMar = (x, def) => { const o = { ...def }; if (!x) return o; for (const [k, names] of [['l', ['left', 'start']], ['r', ['right', 'end']], ['t', ['top']], ['b', ['bottom']]]) for (const n of names) { const s = el(x, n); if (s) o[k] = twip(attr(s, 'w')); } return o; };
  const borderOf = (x, side) => { const s = el(x, side); return s && !/^(nil|none)$/.test(attr(s, 'val') || '') ? { w: Number(attr(s, 'sz') || 4) / 8, color: col(attr(s, 'color')) } : null; };
  const layoutTable = (tx, width, page, media) => {
    const tblPr = el(tx, 'tblPr') || '', grid = [...(el(tx, 'tblGrid') || '').matchAll(/<w:gridCol\b[^>]*\/>/g)].map((g) => twip(attr(g[0], 'w')));
    const cm = sideMar(el(tblPr, 'tblCellMar'), { l: 5.4, r: 5.4, t: 0, b: 0 }), x0 = twip(attr(el(tblPr, 'tblInd'), 'w')), tb = el(tblPr, 'tblBorders');
    const rows = [];
    for (const rm of tx.replace(/^<w:tbl>/, '').matchAll(TR_RE)) {
      const trPr = el(rm[0], 'trPr') || '', hh = el(trPr, 'trHeight'), cells = []; let gi = 0;
      for (const cx of rm[0].match(CELL) || []) {
        const tcPr = el(cx, 'tcPr') || '', span = Number(attr(el(tcPr, 'gridSpan'), 'val') || 1), x = x0 + grid.slice(0, gi).reduce((a, b) => a + b, 0);
        const w = grid.length >= gi + span ? grid.slice(gi, gi + span).reduce((a, b) => a + b, 0) : twip(attr(el(tcPr, 'tcW'), 'w')); gi += span;
        const mar = sideMar(el(tcPr, 'tcMar'), cm), bds = el(tcPr, 'tcBorders'), top = borderOf(bds, 'top') || (rows.length ? borderOf(tb, 'insideH') : borderOf(tb, 'top')), bottom = borderOf(bds, 'bottom');
        const fill = attr(el(tcPr, 'shd'), 'fill'), paras = blocksOf(cx.replace(/^<w:tc\b[^>]*>/, '').replace(/<w:tcPr>[\s\S]*?<\/w:tcPr>/, '')).map((b) => (b.type === 'p' ? parsePara(b.xml, media) : null)).filter(Boolean);
        cells.push({ x, w, mar, top, bottom, fill: fill && fill !== 'auto' ? '#' + fill : null, paras });
      }
      const keep = cells.every((c) => c.paras.every((q) => q.empty || q.keepNext)) && cells.some((c) => c.paras.some((q) => !q.empty));
      rows.push({ cells, header: onOff(trPr, 'tblHeader') === true, cantSplit: onOff(trPr, 'cantSplit') === true, keep, hRule: hh ? attr(hh, 'hRule') || 'atLeast' : null, hVal: hh ? twip(attr(hh, 'val')) : 0 });
    }
    // a cell's items: its lines and the spaces between paragraphs; the last line of a keep-with-next paragraph (a sub-heading) is marked
    const measure = (row, scale = 1) => { row.scale = scale; for (const c of row.cells) { c.items = []; for (const q of c.paras) { const m = layoutPara(q, c.w - c.mar.l - c.mar.r, page, scale); if (m.before) c.items.push({ h: m.before }); if (q.keepNext && m.lines.length) m.lines.at(-1).keep = true; c.items.push(...m.lines); if (m.after) c.items.push({ h: m.after }); }
      c.content = c.items.reduce((a, i) => a + i.h, 0); }
      const need = Math.max(0, ...row.cells.map((c) => (c.top?.w || 0) + c.mar.t + c.content + c.mar.b + (c.bottom?.w || 0)));
      row.h = row.hRule === 'exact' ? row.hVal : Math.max(need, row.hVal || 0); return need; };
    for (const row of rows) { let need = measure(row);
      // a row of fixed height whose words do not fit (a very long project name): the words are made smaller until they do
      if (row.hRule === 'exact' && need > row.hVal + 0.5) for (let s = 0.95; s > 0.4 && need > row.hVal - 6; s -= 0.05) need = measure(row, s); }
    return { kind: 'tbl', rows, width };
  };
  // draws a row, or the part of it from the given line of each cell, in the given height
  const drawRow = (row, x0, top, h, from = null, upto = null) => {
    for (const c of row.cells) { if (c.fill) doc.rect(x0 + c.x, top, c.w, h).fill(c.fill); }
    for (const [k, c] of row.cells.entries()) { let y = top + (c.top?.w || 0) + c.mar.t; const a = from ? from[k] : 0, b = upto ? upto[k] : c.items.length;
      for (let i = a; i < b; i++) { const it = c.items[i]; if (it.draw) it.draw(x0 + c.x + c.mar.l, y); y += it.h; }
      if (c.top) doc.lineWidth(c.top.w).strokeColor(c.top.color).moveTo(x0 + c.x, top + c.top.w / 2).lineTo(x0 + c.x + c.w, top + c.top.w / 2).stroke();
      if (c.bottom) doc.lineWidth(c.bottom.w).strokeColor(c.bottom.color).moveTo(x0 + c.x, top + h - c.bottom.w / 2).lineTo(x0 + c.x + c.w, top + h - c.bottom.w / 2).stroke(); }
  };
  const layoutBlocks = (blocks, width, page, media) => blocks.map((b) => (b.type === 'tbl' ? layoutTable(b.xml, width, page, media) : layoutPara(parsePara(b.xml, media), width, page)));
  const heightOf = (b) => (b.kind === 'tbl' ? b.rows.reduce((a, r) => a + r.h, 0) : b.before + b.lines.reduce((a, l) => a + l.h, 0) + b.after);
  // the header and footer of a page, drawn where Word puts them; they say where the page's text starts and ends
  const drawBlocksAt = (laid, x0, y) => { for (const b of laid) { if (b.kind === 'tbl') { for (const r of b.rows) { drawRow(r, x0, y, r.h); y += r.h; } } else { y += b.before; for (const l of b.lines) { l.draw(x0, y); y += l.h; } y += b.after; } } return y; };
  return { fontOf, parsePara, layoutPara, layoutTable, drawRow, layoutBlocks, heightOf, drawBlocksAt };
}
// Rows measured the way the PDF measures them, so the Word file breaks the same way:
//  - a row of fixed height cuts off in Word what does not fit in it (the cover's project name and trades): when the words are too long
//    for it, they are made smaller;
//  - a trade kept on one page that is longer than a page cannot be kept whole (Word would break it anyway, and some readers cut it off):
//    it is let to run on to the next page.
async function fitRows(zip, key) {
  const xml = await zip.file('word/document.xml').async('string');
  const L = await readLayout(zip, key), kit = layoutKit(new PDFDocument({ autoFirstPage: false }), L), textW = L.W - L.M.left - L.M.right;
  const tall = (part) => (part ? kit.layoutBlocks(part.blocks, textW, 2, part.media).reduce((a, b) => a + kit.heightOf(b), 0) : 0);
  const room = Math.min(L.H - L.M.bottom, L.H - L.M.footer - tall(L.parts.footer)) - Math.max(L.M.top, L.M.header + tall(L.parts.header));
  let out = xml;
  for (const b of L.body) {
    if (b.type !== 'tbl' || !/w:hRule="exact"|<w:cantSplit/.test(b.xml)) continue;
    const t = kit.layoutTable(b.xml, textW, 1, L.docMedia.media), rows = [...b.xml.matchAll(TR_RE)].map((m) => m[0]); let tx = b.xml;
    const headH = t.rows.filter((r) => r.header).reduce((a, r) => a + r.h, 0);
    t.rows.forEach((r, i) => { if (!rows[i]) return; let row = rows[i];
      if (r.scale < 1) row = row.replace(P_RE, (p) => { const st = L.styles.para(attr(el(el(p, 'pPr'), 'pStyle'), 'val'));
        return p.replace(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g, (run) => { const half = Math.max(12, Math.round((parseR(el(run, 'rPr'), st.r).size || 10) * r.scale * 2)); return setProps(run, 'rPr', RPR_ORDER, { sz: `<w:sz w:val="${half}"/>`, szCs: `<w:szCs w:val="${half}"/>` }); }); });
      if (r.cantSplit && r.h > room - headH) row = row.replace(/<w:cantSplit(?:\s+w:val="[^"]*")?\s*\/>/, '');
      if (row !== rows[i]) tx = tx.replace(rows[i], () => row); });
    if (tx !== b.xml) out = out.replace(b.xml, () => tx);
  }
  if (out !== xml) zip.file('word/document.xml', out, { createFolders: false });
}
async function placeholderPdf(spec, zip, preview, key) {
  const L = await readLayout(zip, key), { styles, docMedia, W, H, M, titlePg, parts, body } = L;
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ autoFirstPage: false, info: { Title: `${spec.projectName} ${spec.coNumber ? 'Change Order' : 'Proposal'}`, Author: 'byOther Construction, LLC' } });
    const chunks = []; doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    try {
      const { fontOf, layoutBlocks, drawRow, heightOf, drawBlocksAt } = layoutKit(doc, L);
      const textW = W - M.left - M.right;
      let page = 0, y = 0, top = 0, bottom = 0;
      const newPage = () => {
        doc.addPage({ size: [W, H], margins: { top: 0, bottom: 0, left: 0, right: 0 } }); page++;
        if (preview) watermark(doc, fontOf({ ...styles.base.r, bold: true }), W, H);
        const hp = page === 1 && titlePg ? parts.firstHeader : parts.header, fp = page === 1 && titlePg ? parts.firstFooter : parts.footer;
        const hb = hp ? drawBlocksAt(layoutBlocks(hp.blocks, textW, page, hp.media), M.left, M.header) : M.header;
        let ft = H - M.bottom; if (fp) { const laid = layoutBlocks(fp.blocks, textW, page, fp.media), fh = laid.reduce((a, b) => a + heightOf(b), 0); ft = H - M.footer - fh; drawBlocksAt(laid, M.left, ft); }
        top = Math.max(M.top, hb); bottom = Math.min(H - M.bottom, ft); y = top;
      };
      const atTop = () => Math.abs(y - top) < 0.01;
      newPage();
      const laid = layoutBlocks(body, textW, 1, docMedia.media);
      // keep with next: a paragraph (or a table whose rows all keep with the next) goes to a new page with what follows when they do not fit
      const keepsNext = (b) => (b.kind === 'tbl' ? b.rows.length && b.rows.every((r) => r.keep) : b.keepNext);
      const firstPart = (b) => { if (b.kind !== 'tbl') return b.before + (b.lines[0]?.h || 0); let h = 0; for (const r of b.rows) { h += r.h; if (!r.keep && !r.header) break; } return h; };
      const groupHeight = (i) => { let h = 0, j = i; for (; j < laid.length && keepsNext(laid[j]); j++) h += heightOf(laid[j]); if (j < laid.length) h += firstPart(laid[j]); return h; };
      const placeTable = (t) => {
        const heads = []; for (const r of t.rows) { if (!r.header) break; heads.push(r); } const headH = heads.reduce((a, r) => a + r.h, 0);
        const drawHeads = () => { for (const r of heads) { drawRow(r, M.left, y, r.h); y += r.h; } };
        const firstBody = t.rows[heads.length];
        if (heads.length && firstBody && y + headH + Math.min(firstBody.h, 60) > bottom && !atTop()) newPage();
        drawHeads();
        for (const r of t.rows.slice(heads.length)) {
          if (y + r.h <= bottom + 0.01) { drawRow(r, M.left, y, r.h); y += r.h; continue; }
          const room = bottom - top - headH;
          if ((r.cantSplit || r.hRule === 'exact' || r.h <= 80) && r.h <= room) { newPage(); drawHeads(); drawRow(r, M.left, y, r.h); y += r.h; continue; }
          // a row longer than the room left: it continues on the next page, the header row repeated above it
          const from = r.cells.map(() => 0);
          for (let guard = 0; from.some((f, k) => f < r.cells[k].items.length) && guard < 500; guard++) {
            const upto = [], avail = bottom - y; let used = 0;
            for (const [k, c] of r.cells.entries()) { let hgt = 0, i = from[k]; const fixed = (c.top?.w || 0) + c.mar.t + c.mar.b + (c.bottom?.w || 0); while (i < c.items.length && fixed + hgt + c.items[i].h <= avail) { hgt += c.items[i].h; i++; }
              // a piece does not end on a sub-heading, or on the space before one
              if (i < c.items.length) while (i > from[k] + 1 && (c.items[i - 1].keep || !c.items[i - 1].draw)) { i--; hgt -= c.items[i].h; }
              upto.push(i); if (i > from[k]) used = Math.max(used, fixed + hgt); }
            const fresh = atTop() || y - top <= headH + 0.01, lines0 = r.cells[0].items.filter((it) => it.draw).length;
            // the first piece at the foot of a page has the trade name and at least two lines, or the row starts on the next page
            if (!fresh && from.every((f) => f === 0) && r.cells[0].items.slice(0, upto[0]).filter((it) => it.draw).length < Math.min(3, lines0)) { newPage(); drawHeads(); continue; }
            if (!upto.some((u, k) => u > from[k])) { if (fresh) { upto[0] = Math.min(r.cells[0].items.length, from[0] + 1); used = avail; } else { newPage(); drawHeads(); continue; } }
            const done = upto.every((u, k) => u >= r.cells[k].items.length), hgt = done ? Math.max(used, r.hRule ? Math.min(r.hVal, used) : used) : used;
            drawRow(r, M.left, y, hgt, from, upto); y += hgt; upto.forEach((u, k) => { from[k] = u; });
            if (!done) { newPage(); drawHeads(); }
          }
        }
      };
      for (let i = 0; i < laid.length; i++) {
        const b = laid[i];
        if (b.pageBreakBefore && !atTop()) newPage();
        if (keepsNext(b) && !atTop()) { const need = groupHeight(i); if (y + need > bottom + 0.01 && need <= bottom - top) newPage(); }
        if (b.kind === 'tbl') { placeTable(b); continue; }
        if (!atTop()) y += b.before;
        for (const l of b.lines) { if (y + l.h > bottom + 0.01 && !atTop()) newPage(); l.draw(M.left, y); y += l.h; }
        y += b.after;
      }
      doc.end();
    } catch (e) { reject(e); }
  });
}

// ------------------------------------------------------------------ what the rest of the platform calls
const hashOf = (bytes) => crypto.createHash('sha1').update(bytes).digest('hex');   // the template's fonts are read once per template
// Checks a file is a usable template (for when the owner loads a new one). Returns what it found.
export async function checkTemplate(bytes) {
  let t; try { t = await openDocx(bytes); } catch { throw new Error('That is not a Word (.docx) file.'); }
  if (t.kind === 'placeholders') return checkPlaceholders(t.zip, t.xml);
  let p; try { p = legacyParts(t.xml); } catch { throw new Error(NEEDS); }
  return { kind: 'legacy', document: 'proposal', forLine: textOf(p.forP).trim(), scopeLine: textOf(p.scopeP).trim(), disclaimer: p.noteP ? textOf(p.noteP).trim() : null };
}
// The Word file: the template, filled in.
export async function proposalDocx(spec, templateBytes = defaultTemplate()) {
  const t = await openDocx(templateBytes);
  if (t.kind === 'legacy') return legacyDocx(spec, t.zip, t.xml);
  return (await fillPlaceholders(spec, t.zip, t.xml, hashOf(templateBytes))).generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
// The PDF, drawn to match the Word file. { preview: true } marks every page PREVIEW (the copy shown before the final files are made).
export async function proposalPdf(spec, templateBytes = defaultTemplate(), { preview = false } = {}) {
  const t = await openDocx(templateBytes);
  if (t.kind === 'legacy') return legacyPdf(spec, t.zip, t.xml, preview);
  const key = hashOf(templateBytes);
  return placeholderPdf(spec, await fillPlaceholders(spec, t.zip, t.xml, key), preview, key);
}
