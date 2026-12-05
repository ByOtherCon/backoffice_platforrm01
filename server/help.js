// Admin, Help: the how-to pages for each tab (docs/help) and the monthly release notes (docs/releases), kept in the repository with the
// code and updated with every change. Read from disk once per server start.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
// the order the tab pages are listed in (any other page follows, by name)
const ORDER = ['overview', 'dashboard', 'estimating', 'projects', 'messages', 'reports', 'quickbooks', 'compliance', 'timepay', 'timeclock', 'admin'];
const read = (dir) => { try { return fs.readdirSync(path.join(ROOT, dir)).filter((f) => /^[\w-]+\.md$/.test(f)).map((f) => ({ id: f.slice(0, -3), md: fs.readFileSync(path.join(ROOT, dir, f), 'utf8') })); } catch { return []; } };
const titleOf = (md, id) => (md.match(/^# (.+)$/m)?.[1] ?? id).trim();
let cache = null;
export function helpDocs() {
  if (cache) return cache;
  const rank = (id) => { const i = ORDER.indexOf(id); return i < 0 ? ORDER.length : i; };
  const pages = read('help').sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id)).map((p) => ({ id: p.id, title: titleOf(p.md, p.id), md: p.md }));
  const releases = read('releases').sort((a, b) => b.id.localeCompare(a.id)).map((p) => ({ id: p.id, title: titleOf(p.md, p.id), md: p.md }));
  return (cache = { pages, releases });
}
