import test from 'node:test';
import assert from 'node:assert/strict';
import { titleCase, day, when } from '../public/ui.js';

test('app rule: the first letter of every word is a capital in titles, buttons and labels', () => {
  assert.equal(titleCase('Receipts & supplier invoices'), 'Receipts & Supplier Invoices');
  assert.equal(titleCase('+ Add to-do'), '+ Add To-Do'); assert.equal(titleCase('Review and import'), 'Review And Import'); assert.equal(titleCase('← All projects'), '← All Projects');
  assert.equal(titleCase('Ignore all not matched (1)'), 'Ignore All Not Matched (1)'); assert.equal(titleCase('Retainage held (optional)'), 'Retainage Held (Optional)'); assert.equal(titleCase('save changes'), 'Save Changes');
});
test('the company name stays "by Other", and codes, emails and sentences are left alone', () => {
  assert.equal(titleCase('by Other Desk Platform'), 'by Other Desk Platform'); assert.equal(titleCase('Sign in to by Other Desk Platform'), 'Sign In To by Other Desk Platform');
  assert.equal(titleCase('user@byother.net'), 'user@byother.net'); assert.equal(titleCase('C11031 invoice'), 'C11031 Invoice');
  const sentence = 'This is a long sentence that explains what happens when you press the button.'; assert.equal(titleCase(sentence), sentence);
  assert.equal(titleCase('Already Capitalized Words'), 'Already Capitalized Words'); assert.equal(titleCase('QuickBooks and SharePoint'), 'QuickBooks And SharePoint'); assert.equal(titleCase(''), '');
});

test('a timestamp is shown as the viewer\'s own day; a DATE value is shown as that day wherever the viewer is', () => {
  const tz = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    assert.equal(when('2026-12-05T01:30:00Z'), 'Dec 4, 2026');   // saved at 8:30 pm Eastern on Dec 4
    assert.equal(when('2026-12-04T15:00:00Z'), 'Dec 4, 2026'); assert.equal(day('2026-12-04'), 'Dec 4, 2026');
    process.env.TZ = 'UTC'; assert.equal(day('2026-12-04'), 'Dec 4, 2026');
    assert.equal(when(null), '—'); assert.equal(day(''), '—');
  } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
});
