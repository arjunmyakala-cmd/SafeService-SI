import test from 'node:test';
import assert from 'node:assert/strict';
import { crimePattern, summarizeSeries, buildFacts, validateSelection, validLocation, safeURL } from '../public/service/domain.mjs';
const end = '2026-12-01T00:00:00Z';
const crime = (seven, thirty) => ({ averages: { 7: { total: seven, samples: 7, end, start: '2026-11-24T00:00:00Z' }, 30: { total: thirty, samples: 30, end, start: '2026-11-01T00:00:00Z' } } });
test('crime comparison uses disjoint 7- and 23-day windows', () => {
  const result = crimePattern(crime(70, 300));
  assert.equal(result.previousTotal, 230); assert.equal(result.change, 0); assert.equal(result.unusual, false);
});
test('crime comparison flags a substantial supported change without predicting danger', () => {
  const result = crimePattern(crime(140, 370));
  assert.equal(result.change, 100); assert.equal(result.unusual, true); assert.match(result.text, /not a prediction/);
});
test('missing, mismatched, and invalid crime counts never imply no crime', () => {
  assert.equal(crimePattern({}).available, false);
  const mismatch = crime(20, 50); mismatch.averages[7].end = '2026-12-02'; assert.equal(crimePattern(mismatch).available, false);
  assert.equal(crimePattern(crime(40, 20)).available, false);
  assert.equal(crimePattern(crime(null, 50)).available, false);
});
test('zero baseline avoids misleading infinite percentage and tiny counts do not trigger review', () => {
  assert.equal(crimePattern(crime(20, 20)).change, null);
  assert.equal(crimePattern(crime(2, 12)).unusual, false);
});
test('historical air values exclude future forecasts and preserve partial coverage', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const data = { hourly: { time: [now / 1000 - 3600, now / 1000, now / 1000 + 3600, now / 1000 + 7200], us_aqi: [10, 30, 100, null], pm2_5: [1, 3, 20, null] } };
  const result = summarizeSeries(data, now); assert.equal(result.history[0].value, 20); assert.equal(result.history[0].samples, 2); assert.equal(result.forecast.length, 1); assert.equal(result.forecast[0].aqi, 100);
});
test('air missing values do not become zero and negative values are rejected', () => {
  const result = summarizeSeries({ hourly: { time: [1, 2], us_aqi: [null, -1] }, current: { time: 1, us_aqi: null, pm2_5: -2 } });
  assert.equal(result.history.length, 0); assert.equal(result.current.aqi, null); assert.equal(result.current.pm25, null);
});
test('future current air values are not displayed as current conditions', () => {
  const now = Date.now(); assert.equal(summarizeSeries({ current: { time: now / 1000 + 86400, us_aqi: 50 } }, now).current, null);
});
test('brief always represents all six categories with explicit data gaps', () => {
  const facts = buildFacts({}); assert.equal(facts.length, 6); assert.equal(new Set(facts.map(f => f.category)).size, 6); assert.match(facts.find(f => f.category === 'Water').text, /does not establish water safety/);
});
test('AI selection rejects fabricated IDs, incomplete categories, and prose', () => {
  const facts = buildFacts({});
  assert.equal(validateSelection({ factIds: ['F99'] }, facts), null);
  assert.equal(validateSelection({ factIds: ['F1'] }, facts), null);
  assert.equal(validateSelection({ text: 'The neighborhood is safe.' }, facts), null);
  assert.deepEqual(validateSelection({ factIds: facts.map(f => f.id).reverse() }, facts), [...facts].reverse());
});
test('URL and coordinate validation rejects script links and malformed locations', () => {
  assert.equal(safeURL('javascript:alert(1)'), ''); assert.equal(safeURL('https://user:pass@example.com'), '');
  const place = { name: 'Philadelphia', latitude: 39.95, longitude: -75.16, state: 'Pennsylvania', country: 'US' };
  assert.equal(validLocation(place, ['Pennsylvania']), true); assert.equal(validLocation({ ...place, latitude: '39.95' }, ['Pennsylvania']), false); assert.equal(validLocation({ ...place, country: 'CA' }, ['Pennsylvania']), false);
});
