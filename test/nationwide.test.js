import test from 'node:test';
import assert from 'node:assert/strict';
import {usStates,stateCenters} from '../public/states.js';
import {findLocations} from '../data.js';
import {parseNews} from '../reports.js';
test('All 50 states and DC have correct state-only search matches',async()=>{
 assert.equal(new Set(usStates).size,51);
 for(const state of usStates){const [result]=await findLocations(state);assert.equal(result.state,state);assert.equal(result.scope,'state');assert.ok(Number.isFinite(result.latitude));assert.ok(Number.isFinite(result.longitude));assert.equal(result.country,'US');}
 assert.equal(stateCenters.Alaska.abbreviation,'AK');assert.equal(stateCenters.Hawaii.abbreviation,'HI');
});
test('Public reports preserve publisher and dates, unwrap article links, reject unsafe links',()=>{
 const xml='<rss><item><title><![CDATA[Local water report]]></title><link>https://www.bing.com/news/apiclick.aspx?url=https%3A%2F%2Fexample.com%2Fwater</link><pubDate>Fri, 04 Dec 2026 12:00:00 GMT</pubDate><News:Source>Local Paper</News:Source></item><item><title>Unsafe</title><link>javascript:alert(1)</link></item></rss>';
 const items=parseNews(xml);assert.equal(items.length,1);assert.equal(items[0].title,'Local water report');assert.equal(items[0].publisher,'Local Paper');assert.equal(items[0].url,'https://example.com/water');assert.match(items[0].kind,/not independently verified/);assert.equal(items[0].publishedAt,'2026-12-04T12:00:00.000Z');
});
