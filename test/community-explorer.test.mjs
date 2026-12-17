import test from 'node:test';
import assert from 'node:assert/strict';
import { airBand, cityEvidence, majorIssues } from '../public/explorer-model.js';
import { citiesByState } from '../public/cities-data.js';
import { project } from '../public/map-projection.js';

test('air legend handles AQI boundaries and rejects stale, future, missing and negative estimates', () => {
  const now = Date.now(), time = new Date(now).toISOString();
  for (const [aqi, className] of [[0, 'geo-aqi-good'], [50, 'geo-aqi-good'], [51, 'geo-aqi-moderate'], [100, 'geo-aqi-moderate'], [101, 'geo-aqi-sensitive'], [150, 'geo-aqi-sensitive'], [151, 'geo-aqi-unhealthy'], [201, 'geo-aqi-very'], [301, 'geo-aqi-hazardous']]) assert.equal(airBand({ aqi, time }, now).className, className);
  for (const sample of [null, { aqi: null, time }, { aqi: -1, time }, { aqi: 10, time: new Date(now - 4 * 3600000).toISOString() }, { aqi: 10, time: new Date(now + 3600000).toISOString() }]) assert.equal(airBand(sample, now).className, 'geo-unknown');
});
test('water layers show dated warnings and source availability without declaring water safe', () => {
  const checkedAt = new Date().toISOString();
  const warning = { report: { categories: [{ id: 'water', available: true, drinking: { notice: { status: 'warning', checkedAt } } }] } };
  assert.equal(cityEvidence('water', warning).className, 'geo-warning');
  warning.report.categories[0].drinking.notice.status = 'none-listed';
  const info = cityEvidence('water', warning); assert.equal(info.className, 'geo-report'); assert.match(info.label, /not a tap-water safety rating/);
  assert.equal(cityEvidence('water', null).className, 'geo-unknown');
  assert.equal(cityEvidence('safety', null).className, 'geo-unknown');
});
test('offline city directory covers all states and cities share the map projection', () => {
  assert.equal(Object.keys(citiesByState).length, 51);
  assert.ok(Object.values(citiesByState).every(cities => cities.length));
  const philadelphia = citiesByState.Pennsylvania.find(c => c.name === 'Philadelphia');
  assert.ok(philadelphia && Math.abs(philadelphia.latitude - 39.95) < .1);
  const xy = project(philadelphia.longitude, philadelphia.latitude);
  assert.ok(Math.abs(xy[0] - philadelphia.x) < .01 && Math.abs(xy[1] - philadelphia.y) < .01);
  assert.ok(citiesByState.Alaska.every(c => Number.isFinite(c.x) && Number.isFinite(c.y)));
  assert.ok(citiesByState.Hawaii.every(c => Number.isFinite(c.x) && Number.isFinite(c.y)));
});

test('red issues require current evidence and include the actual source', () => {
  const now = Date.now(), time = new Date(now).toISOString();
  assert.equal(majorIssues(null, {aqi:151,time},now).length,1);
  assert.equal(majorIssues(null, {aqi:150,time},now).length,0);
  assert.equal(majorIssues(null, {aqi:300,time:new Date(now-4*3600000).toISOString()},now).length,0);
  assert.equal(majorIssues(null,null,now).length,0);
  const bundle={report:{categories:[{id:'water',drinking:{notice:{status:'warning',checkedAt:time,source:{url:'https://water.phila.gov/notice/'}}}}]}};
  assert.equal(majorIssues(bundle,null,now)[0].url,'https://water.phila.gov/notice/');
  bundle.report.categories[0].drinking.notice.checkedAt=new Date(now-2*86400000).toISOString();
  assert.equal(majorIssues(bundle,null,now).length,0);
});
