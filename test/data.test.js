import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeAir, summarizeCrime, getAreaData, waterSources } from '../data.js';

const now = Date.parse('2026-12-04T15:00:00Z');
test('Air averages exclude missing, negative, current-day, and future samples', () => {
  const data = summarizeAir({ current: { time: now / 1000, pm2_5: 0, pm10: null, us_aqi: 0 }, hourly: {
    time: ['2026-12-03T10:00Z', '2026-12-03T11:00Z', '2026-12-03T12:00Z', '2026-12-03T13:00Z', '2026-12-03T14:00Z', '2026-12-04T10:00Z', '2026-12-05T10:00Z'].map(time => Date.parse(time) / 1000),
    pm2_5: [0, 10, 20, null, -1, 900, 1000], pm10: [null, null, null, null, null, 40, 40], us_aqi: [20, 40, 60, null, null, 400, 500]
  } }, now);
  assert.equal(data.current.pm25, 0);
  assert.equal(data.current.pm10, null);
  assert.equal(data.averages[7].pm25.value, 10);
  assert.equal(data.averages[7].pm25.samples, 3);
  assert.equal(data.averages[7].pm10.value, null);
  assert.equal(data.averages[7].expectedSamples, 168);
  assert.equal(data.averages[7].aqi.value, 40);
});
test('Old air timestamps are marked stale and future current readings are rejected', () => {
  assert.equal(summarizeAir({ current: { time: now / 1000 - 20000, pm2_5: 10 } }, now).current.stale, true);
  assert.equal(summarizeAir({ current: { time: now / 1000 + 100000, pm2_5: 10 } }, now).current, null);
});
test('Crime average uses completed reporting days and keeps current day separate', () => {
  const data = summarizeCrime([{ day: '2026-12-04', count: '5' }, { day: '2026-12-03', count: '14' }, { day: '2026-12-02', count: '7' }], { first: '2026-01-01', latest: '2026-12-04' }, now);
  assert.equal(data.current.value, 5);
  assert.equal(data.averages[7].value, 3);
  assert.equal(data.averages[7].total, 21);
  assert.equal(data.averages[7].end, '2026-12-04T00:00:00.000Z');
});
test('Quarterly police data is never presented as a current zero count', () => {
  const data = summarizeCrime([{ day: '2026-09-29', count: '14' }], { first: '2026-01-01', latest: '2026-09-30' }, now);
  assert.equal(data.stale, true);
  assert.equal(data.current.value, null);
  assert.equal(data.averages[7].value, 2);
  assert.equal(data.averages[7].end, '2026-09-30T00:00:00.000Z');
});
test('Insufficient crime history remains unavailable; invalid counts and future dates fail', () => {
  const data = summarizeCrime([], { first: '2026-12-01', latest: '2026-12-04' }, now);
  assert.equal(data.averages[30].value, null);
  assert.throws(() => summarizeCrime([{ day: '2026-12-01', count: null }], { first: '2026-01-01', latest: '2026-12-04' }, now));
  assert.throws(() => summarizeCrime([], { first: '2026-01-01', latest: '2026-12-05' }, now));
});
test('Unknown location and unconnected water types do not generate readings', async () => {
  const report = await getAreaData(null, 'drinking');
  assert.deepEqual(report.categories.map(category => category.id), ['water', 'air', 'crime']);
  assert.ok(report.categories.every(category => category.current === null));
  assert.equal(waterSources('drinking')[0].url, 'https://www.epa.gov/ccr');
  assert.equal(waterSources('beaches', 'New York')[0].url, 'https://beachadvisory.health.ny.gov/');
});
