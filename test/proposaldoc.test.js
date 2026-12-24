// The proposal and change order documents (server/proposalDoc.js), made from the byOther templates and from the older proposal template.
// Pure: no database. Run with: node --test test/proposaldoc.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import JSZip from 'jszip';
import { proposalSpec, proposalDocx, proposalPdf, checkTemplate, defaultTemplate, defaultCoTemplate, contractSums, splitSite, priceText } from '../server/proposalDoc.js';

const LEGACY = fs.readFileSync(new URL('./fixtures/legacy-proposal-template.docx', import.meta.url));
const TRADES = [
  { name: 'Demolition', total: 12500, items: [{ text: 'Remove existing ACT ceiling', level: 1 }, { text: 'Includes 30-yard dumpster', level: 2 }] },
  { name: 'FRAMING & DRYWALL', total: 48250.01, items: [{ text: 'Type 1 partition, 3-5/8" studs at 16" o.c.', level: 1 }, { text: 'Height 14 ft AFF', level: 2 }, { text: 'Prep for new', level: 3 },
    { text: 'Exclusions / Notes', heading: true }, { text: 'Night work', level: 1 }, { text: 'Level 5 finish at the sales floor', level: 0 }] },
  { name: 'Paint', total: null, items: ['Paint new walls, two coats'] },
];
const proposal = (extra = {}, input = {}) => proposalSpec({ projectName: 'Wingstop - St Cloud', createdFor: 'CW Hayes Construction', trades: TRADES, date: 'December 24, 2026', ...input },
  { projectAddress: '1200 13th St, St Cloud, FL 34769', proposalId: 'P26011', ...extra });
const changeOrder = (extra = {}) => proposalSpec({ trades: TRADES.slice(0, 2), date: 'December 24, 2026' }, { createdFor: 'Acme Builders', projectName: 'Lake Nona Clinic', projectAddress: '1 Main St, Orlando, FL 32801',
  street: '1 Main St', cityLine: 'Orlando, FL 32801', proposalId: 'P1028 / CO-03', coNumber: 'CO-03', originalProposal: 'P1028', title: 'Added walls at suite 200', contract: { original: 105000, previous: 500, thisCo: 60751 }, ...extra });

const parts = async (bytes) => { const z = await JSZip.loadAsync(bytes), out = {}; for (const n of Object.keys(z.files).filter((n) => /^word\/(document|header\d*|footer\d*|numbering)\.xml$|^customXml\/item\d+\.xml$/.test(n))) out[n] = await z.file(n).async('string'); return out; };
const words = (xml) => [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('').replace(/&amp;/g, '&');
const paras = (xml) => (xml.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g) || []).map((p) => ({ xml: p, text: words(p), style: (p.match(/<w:pStyle w:val="([^"]+)"/) || [])[1] ?? null, ilvl: (p.match(/<w:ilvl w:val="(\d+)"/) || [])[1] ?? null }));
const rows = (xml) => xml.match(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g) || [];
const pdfText = (bytes) => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bo-pdoc-')), 'x.pdf'); fs.writeFileSync(f, bytes); try { return execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }); } catch { return null; } };
const pages = (bytes) => (bytes.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;

test('the site is split into its street and city lines', () => {
  assert.deepEqual(splitSite('1200 13th St, St Cloud, FL 34769'), { street: '1200 13th St', cityLine: 'St Cloud, FL 34769' });
  assert.deepEqual(splitSite('1200 13th St, Suite 4, St Cloud, FL 34769'), { street: '1200 13th St, Suite 4', cityLine: 'St Cloud, FL 34769' });
  assert.deepEqual(splitSite('Hernando, FL'), { street: '', cityLine: 'Hernando, FL' });
  assert.deepEqual(splitSite(''), { street: '', cityLine: '' });
  const s = proposal(); assert.deepEqual([s.street, s.cityLine, s.coNumber, s.contract], ['1200 13th St', 'St Cloud, FL 34769', '', null]);
});

test('the proposal template: every blank is filled, one row per trade, bullets at three levels, whole-dollar prices', async () => {
  const p = await parts(await proposalDocx(proposal()));
  for (const [n, xml] of Object.entries(p)) if (n !== 'word/numbering.xml') assert.doesNotMatch(words(xml), /\[[^\]]*\]/, `${n} still has a placeholder`);
  const doc = p['word/document.xml'], all = words(doc);
  assert.match(all, /Proposal P26011/); assert.match(all, /December 24, 2026/); assert.match(all, /Wingstop - St Cloud/); assert.match(all, /CW Hayes Construction/);
  assert.match(all, /1200 13th St/); assert.match(all, /St Cloud, FL 34769/);
  assert.ok(paras(doc).some((x) => x.style === 'Subtitle' && x.text === 'Demolition / Framing & Drywall / Paint'), 'the trades line on the cover, in Title Case');
  // the trade rows: the three prototype rows are gone, one row per trade instead, the price in whole dollars
  const trade = rows(doc).filter((r) => /<w:pStyle w:val="Trade"\/>/.test(r));
  assert.equal(trade.length, 3); assert.deepEqual(trade.map((r) => paras(r).find((x) => x.style === 'Trade').text), ['DEMOLITION', 'FRAMING & DRYWALL', 'PAINT']);
  assert.deepEqual(trade.map((r) => paras(r).find((x) => x.style === 'Amount').text), ['$12,500', '$48,251', '$_____']);
  const fr = paras(trade[1]);
  assert.deepEqual(fr.filter((x) => x.style === 'ScopeItem').map((x) => [x.text, x.ilvl]), [['Type 1 partition, 3-5/8" studs at 16" o.c.', null], ['Height 14 ft AFF', '1'], ['Prep for new', '2'], ['Night work', null], ['Level 5 finish at the sales floor', '0']]);
  assert.match(fr.find((x) => x.text === 'Level 5 finish at the sales floor').xml, /<w:numId w:val="0"\/>/, 'a plain line has no bullet');
  assert.match(fr.find((x) => x.text === 'Height 14 ft AFF').xml, /<w:numPr><w:ilvl w:val="1"\/><w:numId w:val="90"\/><\/w:numPr>/);
  assert.ok(fr.some((x) => x.style === 'Trade' && x.text === 'EXCLUSIONS / NOTES'), 'a sub-heading in the trade look');
  assert.match(p['word/numbering.xml'], /<w:lvl w:ilvl="1">[\s\S]*?<w:lvlText w:val="–"\/>/, 'the second bullet level is added to the list');
  assert.match(all, /Any item not explicitly listed is not included/, 'the note under the table stays');
  assert.doesNotMatch(doc, /<w:sdt>/, 'the content controls are taken off');
  // the header and footer of pages 2 on
  assert.match(words(p['word/header2.xml']), /Wingstop - St Cloud, St Cloud, FL/); assert.match(words(p['word/header2.xml']), /CW Hayes Construction/);
  assert.match(words(p['word/footer2.xml']), /P26011 · Page /);
  assert.match(p['customXml/item7.xml'], /<ProjectName>Wingstop - St Cloud<\/ProjectName>/);
});

test('a revision, a grand total and missing values', async () => {
  let doc = (await parts(await proposalDocx(proposal({ revisionNo: 2 }, { showGrandTotal: true, trades: TRADES.slice(0, 2) }))))['word/document.xml'];
  assert.ok(paras(doc).some((x) => x.style === 'Subtitle' && x.text === 'Demolition / Framing & Drywall – Revision 2'));
  const total = rows(doc).find((r) => /TOTAL</.test(r)); assert.ok(total); assert.equal(paras(total).find((x) => x.style === 'Amount').text, '$60,751');
  // no GC, no street, no P number: nothing in brackets is left, a labelled value shows a dash
  const s = proposalSpec({ projectName: 'Plain Job', trades: TRADES.slice(0, 1) }, { projectAddress: 'Hernando, FL' });
  const p = await parts(await proposalDocx(s)); doc = p['word/document.xml'];
  for (const [n, xml] of Object.entries(p)) if (n !== 'word/numbering.xml') assert.doesNotMatch(words(xml), /\[[^\]]*\]/, n);
  const ps = paras(doc), gc = ps.findIndex((x) => x.text === 'General contractor'); assert.equal(ps[gc + 1].text, '—');
  assert.ok(ps.some((x) => x.text === 'Hernando, FL')); assert.ok(ps.some((x) => x.text.trim() === 'Proposal'), 'no number: the word Proposal alone');
  assert.equal(words(p['word/header2.xml']).trim().startsWith('Plain Job, Hernando, FL'), true);
});

test('the change order template: number, site, original proposal, trades and the contract sums', async () => {
  const p = await parts(await proposalDocx(changeOrder(), defaultCoTemplate()));
  for (const [n, xml] of Object.entries(p)) if (n !== 'word/numbering.xml') assert.doesNotMatch(words(xml), /\[[^\]]*\]/, `${n} still has a placeholder`);
  const doc = p['word/document.xml'], ps = paras(doc);
  assert.match(words(p['word/header1.xml']), /Change order/); assert.match(words(p['word/header1.xml']), /CO-03 · December 24, 2026/);
  const at = (label) => ps[ps.findIndex((x) => x.text === label) + 1].text;
  assert.equal(at('General contractor'), 'Acme Builders'); assert.equal(at('Project'), 'Lake Nona Clinic'); assert.equal(at('Original proposal'), 'P1028');
  assert.ok(ps.some((x) => x.text === '1 Main St')); assert.ok(ps.some((x) => x.text === 'Orlando, FL 32801'));
  assert.equal(rows(doc).filter((r) => /<w:pStyle w:val="Trade"\/>/.test(r)).length, 2);
  const sum = (label) => { const r = rows(doc).find((x) => words(x).startsWith(label)); return paras(r).at(-1).text; };
  assert.equal(sum('Original contract amount'), '$105,000'); assert.equal(sum('Previously approved change orders'), '$500'); assert.equal(sum('This change order'), '$60,751'); assert.equal(sum('Revised contract amount'), '$166,251');
  assert.match(words(doc), /Signatures below approve this change order/); assert.ok(ps.some((x) => x.text === 'Acme Builders' && x.style === 'CoverLabel'));
  // a revision, a credit and an unknown contract amount
  const r = await parts(await proposalDocx(changeOrder({ revisionNo: 1, contract: { original: null, previous: -1500.25, thisCo: null } }), defaultCoTemplate()));
  assert.match(words(r['word/header1.xml']), /CO-03 – Revision 1 · /);
  const d2 = r['word/document.xml'], s2 = (label) => paras(rows(d2).find((x) => words(x).startsWith(label))).at(-1).text;
  assert.deepEqual(['Original contract amount', 'Previously approved change orders', 'This change order', 'Revised contract amount'].map(s2), ['$_____', '-$1,501', '$60,751', '$_____']);
  assert.deepEqual(contractSums(changeOrder({ contract: { original: 1000, previous: -200 } })), { original: 1000, previous: -200, thisCo: 60751, revised: 61551 });
});

test('checkTemplate takes both byOther templates and the older one, and refuses a file that is neither', async () => {
  const a = await checkTemplate(defaultTemplate()), b = await checkTemplate(defaultCoTemplate()), c = await checkTemplate(LEGACY);
  assert.deepEqual([a.kind, a.document, b.kind, b.document, c.kind], ['byOther', 'proposal', 'byOther', 'change order', 'legacy']);
  assert.ok(a.placeholders.includes('[Project Name]') && a.placeholders.includes('$[Amount]')); assert.ok(a.bulletLines >= 1); assert.match(a.disclaimer, /not explicitly listed/);
  assert.deepEqual(b.sums, ['Original contract amount', 'Previously approved change orders', 'This change order', 'Revised contract amount']);
  assert.match(c.forLine, /GC Name/);
  const blank = new JSZip(); blank.file('[Content_Types].xml', '<Types/>'); blank.file('word/document.xml', '<w:document xmlns:w="x"><w:body><w:p><w:r><w:t>Hello</w:t></w:r></w:p></w:body></w:document>');
  await assert.rejects(checkTemplate(await blank.generateAsync({ type: 'nodebuffer' })), /not a proposal or change order template.*\[TRADE\].*\$\[Amount\]/);
  await assert.rejects(checkTemplate(Buffer.from('not a zip')), /not a Word \(\.docx\) file/);
  // a [TRADE] row without its price
  const z = await JSZip.loadAsync(defaultTemplate()), x = await z.file('word/document.xml').async('string'); z.file('word/document.xml', x.replaceAll('$[Amount]', ''));
  await assert.rejects(checkTemplate(await z.generateAsync({ type: 'nodebuffer' })), /needs \$\[Amount\] in its Total column/);
});

test('the older proposal template still fills as before', async () => {
  const p = await parts(await proposalDocx(proposal({ revisionNo: 1 }), LEGACY)), doc = p['word/document.xml'], all = words(doc);
  assert.match(all, /CW Hayes Construction: Wingstop - St Cloud – 1200 13th St, St Cloud, FL 34769/);
  assert.match(all, /\[P26011\] Demolition\/Framing & drywall\/Paint – Revision 1/);
  assert.match(all, /\$12,500/); assert.match(all, /\$48,251/); assert.match(all, /\$_____/);
  const pdf = await proposalPdf(proposal(), LEGACY); assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
});

test('the PDFs: valid, every page marked PREVIEW when asked, and the words of the document on them', async () => {
  const pp = await proposalPdf(proposal(), defaultTemplate()), cp = await proposalPdf(changeOrder(), defaultCoTemplate());
  assert.equal(pp.subarray(0, 4).toString(), '%PDF'); assert.equal(cp.subarray(0, 4).toString(), '%PDF');
  assert.equal(pages(pp), 2, 'the cover and one page of scope');
  const t = pdfText(pp);
  if (t !== null) {
    for (const w of ['Proposal P26011', 'Wingstop - St Cloud', 'Demolition / Framing & Drywall / Paint', 'General contractor', 'Scope of work', 'Description / Scope', 'DEMOLITION', '$48,251', '$_____', 'Height 14 ft AFF', 'P26011 · Page 2', 'not explicitly listed']) assert.ok(t.includes(w), `the proposal PDF says ${w}`);
    const c = pdfText(cp);
    for (const w of ['Change order', 'CO-03 · December 24, 2026', 'Original proposal', 'P1028', 'Orlando, FL 32801', 'Original contract amount', '$105,000', 'Revised contract amount', '$166,251', 'Printed name, title and date']) assert.ok(c.includes(w), `the change order PDF says ${w}`);
  }
  // the PREVIEW mark is drawn faintly (7% ink) on every page: each page's resources carry that faint ink, and a final copy has none
  const preview = await proposalPdf(proposal(), defaultTemplate(), { preview: true }), faint = (b) => (b.toString('latin1').match(/\/ExtGState <</g) || []).length;
  assert.match(preview.toString('latin1'), /\/ca 0\.07/); assert.equal(faint(preview), pages(preview)); assert.equal(faint(pp), 0);
  assert.equal(faint(await proposalPdf(changeOrder(), defaultCoTemplate(), { preview: true })), pages(cp));
  // a long one: six trades of fifteen lines, a long project name and GC; every line is on a page, the table header on each page of scope
  const long = Array.from({ length: 6 }, (_, k) => ({ name: `Trade number ${k + 1}`, total: 1000 * (k + 1), items: Array.from({ length: 15 }, (_, i) => ({ text: `Line ${k + 1}.${i + 1}: furnish and install per plans, including every accessory and fastener needed for a complete installation`, level: (i % 3) + 1 })) }));
  const big = proposalSpec({ projectName: 'Lake Nona Medical Arts Pavilion Phase II Tenant Improvement Suites 200 Through 240 and Common Corridor', createdFor: 'Acme Builders & General Contracting of Central Florida, Incorporated', trades: long, showGrandTotal: true }, { projectAddress: '1 Main St, Orlando, FL 32801', proposalId: 'P1' });
  const bp = await proposalPdf(big, defaultTemplate()), bt = pdfText(bp), n = pages(bp); assert.ok(n >= 5, `${n} pages`);
  if (bt !== null) { for (let k = 1; k <= 6; k++) for (let i = 1; i <= 15; i++) assert.ok(bt.includes(`Line ${k}.${i}:`), `line ${k}.${i}`); assert.equal((bt.match(/Description \/ Scope/g) || []).length, n - 1); assert.ok(bt.includes('$21,000')); }
  const bd = (await parts(await proposalDocx(big, defaultTemplate())))['word/document.xml'];
  assert.equal(rows(bd).filter((r) => /<w:pStyle w:val="Trade"\/>/.test(r) && /<w:cantSplit\/>/.test(r)).length, 1, 'a trade longer than a page may run on to the next one (the total row stays whole)');
});

test('prices are whole dollars rounded up', () => { assert.equal(priceText(4900.01), '$4,901'); assert.equal(priceText(null), '$_____'); });
