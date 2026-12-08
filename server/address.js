// Address checking for the opportunity form. The street/city/state/ZIP are checked for shape, then matched against the
// U.S. Census geocoder (free, no key). A match returns the standardized address and a signed token; saving a record
// with an address needs that token, so a green check cannot be faked by editing the request.
import crypto from 'node:crypto';
import { bad, HttpError } from './http.js';
import { cleanAddr, checkAddr, addrLine, splitAddress, addrEmpty, sameAddr } from '../src/lib/workflow.ts';

let afetch = (...a) => fetch(...a);
export const setAddressFetch = (f) => { afetch = f; };   // tests stand in for the Census service
const fallbackKey = crypto.randomBytes(32).toString('hex');
const key = () => process.env.SECRET_KEY || fallbackKey;
const canon = (a) => { const c = cleanAddr(a); return [c.street.toLowerCase(), c.city.toLowerCase(), c.state, c.zip.slice(0, 5)].join('|'); };
const sign = (a, method) => crypto.createHmac('sha256', key()).update(canon(a) + '|' + method).digest('base64url');
export const tokenFor = (a, method) => `${method}.${sign(a, method)}`;
export function tokenValid(a, token) {
  const [method, sig] = String(token || '').split('.'); if (!['census', 'format'].includes(method) || !sig) return false;
  const want = Buffer.from(sign(a, method)), got = Buffer.from(sig); return want.length === got.length && crypto.timingSafeEqual(want, got);
}

// Street text the geocoder can match: unit / suite / space numbers are taken out (the person's own wording is what gets saved).
const UNIT = /,?\s*(?:\b(?:suite|ste|unit|apt|apartment|bldg|building|space|spc|room|rm)\b\.?\s*-?\s*(?:#\s*[\w-]+|(?=[\w-]*\d)[\w-]+|(?:ph|ll|upper|lower|rear|front|penthouse|bsmt|basement)\b|[A-Za-z](?![\w-]))|(?<!^\s*\d+(?:-?[A-Za-z])?\s+)\b(?:floor|fl)\b\.?(?:\s+|\s*#\s*)\d+(?:st|nd|rd|th|[A-Za-z])?\b)|,?\s*#\s*[\w-]+/gi;
const forGeocoder = (street) => street.replace(UNIT, '').replace(/\s+/g, ' ').trim();
const unitsOf = (street) => (String(street).match(UNIT) || []).map((u) => u.replace(/^,?\s*/, ''));
// ---- suggestions: what the person typed is looked up as one line (state, ZIP or city missing, a small misspelling) and the addresses
// found are offered with how sure the match is. Nothing is filled in until the person presses Use This Address.
const ABBR = { north: 'n', south: 's', east: 'e', west: 'w', northeast: 'ne', northwest: 'nw', southeast: 'se', southwest: 'sw', street: 'st', road: 'rd', avenue: 'ave', drive: 'dr', boulevard: 'blvd', highway: 'hwy', parkway: 'pkwy', lane: 'ln', court: 'ct', place: 'pl', circle: 'cir', terrace: 'ter', trail: 'trl', suite: 'ste', us: '', 'u.s.': '', state: '', sr: 'hwy', route: 'hwy', rte: 'hwy' };
const words = (s) => String(s || '').toLowerCase().replace(/[.,#]/g, ' ').split(/\s+/).filter(Boolean).map((w) => (w in ABBR ? ABBR[w] : w)).filter(Boolean);
const pairsOf = (s) => { const t = s.replace(/\s+/g, ' '); const out = []; for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2)); return out; };
export function likeness(x, y) {   // 0..1, Dice similarity of letter pairs
  const a = pairsOf(String(x || '')), b = pairsOf(String(y || '')); if (!a.length || !b.length) return String(x || '') === String(y || '') && a.length ? 1 : 0;
  const pool = [...b]; let hit = 0; for (const p of a) { const i = pool.indexOf(p); if (i >= 0) { hit++; pool.splice(i, 1); } } return (2 * hit) / (a.length + b.length);
}
// How closely a found address matches what was typed: the street number must be the same; the street name and city count for the rest.
export function matchConfidence(typed, found) {
  // the suite / unit is not part of the street; a house number is compared by its digits ("12-A" is 12)
  const t = words(forGeocoder(typed.street)), f = words(forGeocoder(found.street)), num = (w) => (w.find((x) => /^\d/.test(x)) || '').match(/^\d+/)?.[0] || '';
  const rest = (w) => { const n = num(w); let gone = false; return w.filter((x) => { if (!gone && n && /^\d/.test(x) && x.match(/^\d+/)[0] === n) { gone = true; return false; } return true; }).join(' '); };
  if (num(t) && num(t) !== num(f)) return Math.round(0.3 * likeness(t.join(' '), f.join(' ')) * 100) / 100;
  const street = likeness(rest(t), rest(f)), DIR = new Set(['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']);
  const dirs = (w) => new Set(w.filter((x) => DIR.has(x))), dt = dirs(t), df = dirs(f), clash = dt.size && df.size && [...dt].some((x) => !df.has(x));
  const city = typed.city ? likeness(typed.city.toLowerCase(), String(found.city || '').toLowerCase()) : 1;
  const zip = typed.zip && found.zip ? (typed.zip.slice(0, 5) === found.zip.slice(0, 5) ? 1 : 0.5) : 1;
  const score = Math.round((0.3 + 0.45 * street + 0.25 * city) * zip * 100) / 100;
  return clash ? Math.min(score, 0.84) : score;
}
const titleCase = (x) => String(x || '').toLowerCase().replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
export async function suggestAddresses(b, { florida = false } = {}) {
  const a = cleanAddr(b || {}); if (a.street.length < 3 || !/\d/.test(a.street) || !(a.city || a.zip)) return [];
  const line = [forGeocoder(a.street), a.city, a.state || (florida ? 'FL' : ''), a.zip].filter(Boolean).join(', ');
  try {
    const r = await afetch('https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?' + new URLSearchParams({ address: line, benchmark: 'Public_AR_Current', format: 'json' }), { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return [];
    const found = [];
    for (const m of ((await r.json())?.result?.addressMatches || []).slice(0, 4)) {
      const c = m.addressComponents || {}, matchedStreet = String(m.matchedAddress || '').split(',')[0];
      const x = cleanAddr({ street: titleCase(matchedStreet), city: titleCase(c.city), state: String(c.state || '').toUpperCase(), zip: String(c.zip || '') });
      if (!x.street || checkAddr(x, { florida }).length || found.some((y) => sameAddr(y.x, x))) continue;
      found.push({ x, confidence: matchConfidence(a, x) });
    }
    // two or more close matches (East and West Main St): only the very street typed stays sure; without it, each is only a possible one
    const typedWords = words(forGeocoder(a.street)).join(' '), exact = found.find((y) => words(y.x.street).join(' ') === typedWords);
    if (found.filter((y) => y.confidence >= 0.85).length > 1) for (const y of found) if (y !== exact) y.confidence = Math.min(y.confidence, 0.84);
    const units = unitsOf(a.street), house = (forGeocoder(a.street).match(/^\s*(\d+)(-?[A-Za-z])(?=\s)/) || []);
    return found.map(({ x, confidence }) => {
      // the person's own wording is kept only when it is the very same street; otherwise the street Census found, with the typed house
      // letter (12-A) and suite / floor carried onto it
      const same = words(forGeocoder(a.street)).join(' ') === words(x.street).join(' ');
      let street = x.street; if (house[2] && street.match(/^\d+/)?.[0] === house[1]) street = street.replace(/^\d+/, house[1] + house[2]);
      street = [street, ...units.filter((u) => !street.toLowerCase().includes(u.toLowerCase()))].join(' ');
      const use = cleanAddr({ ...x, street: same ? a.street : street });
      return { address: use, line: addrLine(use), confidence, token: tokenFor(use, 'census') };
    }).sort((x, y) => y.confidence - x.confidence);
  } catch { return []; }
}

export async function verifyAddress(b, { florida = false, label = 'Address' } = {}) {
  let a = cleanAddr(b || {});
  const sp = splitAddress(a.street); if (sp) a = cleanAddr({ street: sp.street, city: sp.city || a.city, state: sp.state || a.state, zip: sp.zip || a.zip });   // a whole address typed into the street box is split up
  if (!a.state) a.state = florida ? 'FL' : '';
  const errors = checkAddr(a, { florida, label }).filter((e) => !(!a.zip && /ZIP/.test(e)));                                  // a missing ZIP is looked up below
  if (errors.length) {
    // only the state (or the city) is missing: look the address up and offer what was found, for the person to confirm
    const suggestions = errors.every((e) => /state|city/.test(e)) ? await suggestAddresses(a, { florida }) : [];
    return { verified: false, errors, ...(suggestions.length ? { suggestions } : {}) };
  }
  try {
    const q = { street: forGeocoder(a.street), city: a.city, state: a.state, benchmark: 'Public_AR_Current', format: 'json' }; if (a.zip) q.zip = a.zip.slice(0, 5);
    const r = await afetch('https://geocoding.geo.census.gov/geocoder/locations/address?' + new URLSearchParams(q), { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('status ' + r.status);
    const j = await r.json(); const m = sureMatch(j?.result?.addressMatches, a.zip);
    if (!m) { const suggestions = await suggestAddresses(a, { florida }), some = (j?.result?.addressMatches || []).length > 0;
      return { verified: false, noMatch: true, errors: [`${label}: ${some ? 'that address matched more than one place, or one in another ZIP' : 'that address was not found'}${suggestions.length ? '. Did you mean one of these?' : '. Check the street number, city and ZIP, or use it as entered.'}`], address: a, line: addrLine(a), token: a.zip ? tokenFor(a, 'format') : null, ...(suggestions.length ? { suggestions } : {}) }; }
    const c = m.addressComponents || {}, title = (x) => String(x || '').toLowerCase().replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
    // keep the street as typed; take city, state and ZIP from the matched record
    const out = cleanAddr({ street: a.street, city: c.city ? title(c.city) : a.city, state: c.state || a.state, zip: c.zip || a.zip });
    const again = checkAddr(out, { florida, label }); if (again.length) return { verified: false, errors: again };
    return { verified: true, method: 'census', address: out, line: addrLine(out), token: tokenFor(out, 'census') };
  } catch {
    // The matching service cannot be reached. The address was checked field by field, so it is accepted on that basis (marked "format").
    if (!a.zip) return { verified: false, errors: [`${label}: enter the 5-digit ZIP code. The address service could not be reached to look it up.`] };
    return { verified: true, method: 'format', address: a, line: addrLine(a), token: tokenFor(a, 'format') };
  }
}
export function requireVerified(b, token, { florida = false, label = 'Address' } = {}) {
  const a = cleanAddr(b || {}); const errors = checkAddr(a, { florida, label }); if (errors.length) throw bad(errors[0]);
  if (!tokenValid(a, token)) throw new HttpError(400, `${label}: press Verify so it gets its green check before saving.`);
  return a;
}

// What a form sends for a stored address: { street, city, state, zip, token }. Returns the database columns for it.
// An unchanged address that was already checked is kept as it is; anything else needs the green check (the token).
// A trusted caller that already holds a checked address (an accepted opportunity) passes the option trusted: true (never read from the request).
// `old` is the stored row (address, city, state, zip, address_verified). An empty address clears the columns unless it is required.
export function addressColumns(a, { florida = false, label = 'Address', required = false, old = null, trusted = false } = {}) {
  if (!a || addrEmpty(a)) { if (required) throw bad(`${label} is required. Enter it and press Verify.`); return { address: null, city: null, state: null, zip: null, address_verified: false }; }
  const c = cleanAddr({ ...a, state: a.state || (florida ? 'FL' : '') });
  const cur = old ? { street: old.address, city: old.city, state: old.state, zip: old.zip } : null;
  if (trusted) { const errors = checkAddr(c, { florida, label }); if (errors.length) throw bad(errors[0]); }
  else if (!(old?.address_verified && cur && sameAddr(c, cur))) requireVerified(c, a.token, { florida, label });
  return { address: c.street, city: c.city, state: c.state, zip: c.zip, address_verified: true };
}
// Old callers send one line ("123 Main St, Orlando, FL 32801"). It is split when it can be, and kept unchecked.
export function legacyAddressColumns(line) {
  const s = String(line ?? '').trim(); if (!s) return { address: null, city: null, state: null, zip: null, address_verified: false };
  const sp = splitAddress(s); return sp ? { address: sp.street, city: sp.city, state: sp.state, zip: sp.zip || null, address_verified: false } : { address: s, city: null, state: null, zip: null, address_verified: false };
}

// The one match taken as the address. The Census service answers with the same street in another ZIP when it has none in the ZIP
// typed (200 W Robinson St, Orlando 32801 comes back only as 32835), and with every close street (E and W) when the direction is left
// out. So only a single match, in the ZIP typed when there is one, is used; anything else is offered for the person to pick.
function sureMatch(matches, zip) {
  const z = zip ? String(zip).slice(0, 5) : null, fit = (matches || []).filter((x) => !z || String(x?.addressComponents?.zip || '').slice(0, 5) === z);
  return fit.length === 1 ? fit[0] : null;
}
// The point on the map for an address (the Census geocoder's coordinates), or null. Used to fence a jobsite for the time clock.
export async function geocode(a) {
  const c = cleanAddr(a || {}); if (!c.street || !c.city || !c.state) return null;
  // the street, city, state and ZIP first; then the same address as one line, which forgives a ZIP or city the map files differently
  const q = { street: forGeocoder(c.street), city: c.city, state: c.state, benchmark: 'Public_AR_Current', format: 'json' }; if (c.zip) q.zip = c.zip.slice(0, 5);
  const line = { address: [forGeocoder(c.street), c.city, [c.state, c.zip ? c.zip.slice(0, 5) : ''].filter(Boolean).join(' ')].join(', '), benchmark: 'Public_AR_Current', format: 'json' };
  let reached = false;
  for (const [path, params] of [['address', q], ['onelineaddress', line]]) {
    try {
      const r = await afetch(`https://geocoding.geo.census.gov/geocoder/locations/${path}?` + new URLSearchParams(params), { signal: AbortSignal.timeout(8000) }); if (!r.ok) continue;
      reached = true;
      const m = sureMatch((await r.json())?.result?.addressMatches, c.zip)?.coordinates; const lat = Number(m?.y), lng = Number(m?.x);
      if (m && Number.isFinite(lat) && Number.isFinite(lng)) return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
    } catch { /* not reached: the next way is tried */ }
  }
  if (!reached) throw new HttpError(502, 'The map service could not be reached. Try again shortly, or enter the coordinates by hand.');
  return null;
}
