import test from 'node:test';
import assert from 'node:assert/strict';
import { getPhiladelphiaDrinkingWater, parsePhiladelphiaNotice, plainText } from '../philadelphia-water.js';

test('Only the current notice heading determines the water warning status', () => {
  const notice = parsePhiladelphiaNotice({ modified_gmt: '2026-11-28T16:21:51', content: { rendered: '<h1>No advisory in effect</h1><p>Operating normally.</p><h5>Old boil water advisory</h5>' } }, '2026-12-04T20:00:00Z');
  assert.equal(notice.status, 'none-listed');
  assert.equal(notice.updatedAt, '2026-11-28T16:21:51Z');
  assert.equal(notice.checkedAt, '2026-12-04T20:00:00Z');
  assert.match(notice.summary, /notice page/);
});
test('An active warning is not hidden by an old no-advisory heading', () => {
  const notice = parsePhiladelphiaNotice({ content: { rendered: '<h1>Boil water advisory for West Philadelphia</h1><h1>No advisory in effect</h1>' } });
  assert.equal(notice.status, 'warning');
  assert.match(notice.summary, /your address/);
});
test('Unknown, missing, and lifted notices never imply no warning', () => {
  assert.equal(parsePhiladelphiaNotice({}), null);
  assert.equal(parsePhiladelphiaNotice({ content: { rendered: '<p>Nothing we can parse</p>' } }), null);
  assert.equal(parsePhiladelphiaNotice({ content: { rendered: '<h1>Water warning lifted</h1>' } }).status, 'check-notice');
  assert.equal(plainText('No&nbsp;advisory <b>in effect</b>'), 'No advisory in effect');
});
test('Philadelphia drinking water uses its own notice and yearly report, not the generic directory', async () => {
  const savedFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async url => {
    calls.push(String(url));
    assert.equal(new URL(url).hostname, 'water.phila.gov');
    return Response.json(String(url).includes('/pages?') ? [{ content: { rendered: '<h1>No advisory in effect</h1>' } }] : [
      { slug: '2025-drinking-water-quality-report-wholesale-customer-excerpt', link: 'https://water.phila.gov/drops/wholesale/', title: { rendered: 'Wholesale report' } },
      { slug: '2025-drinking-water-quality-report', link: 'https://water.phila.gov/drops/2025-drinking-water-quality-report/', title: { rendered: '2025 Drinking Water Quality Report' }, date_gmt: '2026-06-16T15:53:11' },
      { slug: '2024-drinking-water-quality-report', link: 'https://water.phila.gov/drops/2024-drinking-water-quality-report/', title: { rendered: '2024 Report' } }
    ]);
  };
  try {
    const water = await getPhiladelphiaDrinkingWater();
    assert.equal(water.available, true);
    assert.equal(water.drinking.annualReport.year, 2025);
    assert.equal(water.drinking.notice.status, 'none-listed');
    assert.equal(water.current, null);
    assert.deepEqual(water.averages, {});
    assert.ok(water.sources.every(source => new URL(source.url).hostname === 'water.phila.gov'));
    assert.equal(calls.length, 2);
  } finally { globalThis.fetch = savedFetch; }
});
test('A failed official lookup stays unknown rather than becoming an all-clear message', async () => {
  const savedFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new TypeError('Offline'); };
  try {
    const water = await getPhiladelphiaDrinkingWater();
    assert.equal(water.available, false);
    assert.equal(water.drinking.notice, null);
    assert.equal(water.drinking.annualReport, null);
    assert.match(water.reason, /couldn’t get/);
  } finally { globalThis.fetch = savedFetch; }
});
