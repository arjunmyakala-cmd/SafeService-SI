import test from 'node:test';
import assert from 'node:assert/strict';
import {extractWaterLinks,waterPageKind} from '../city-water.js';
test('City discovery follows the document base and rejects fake navigation links',()=>{
 const html='<base href="https://www.example.gov/"><a href="#main">Skip to water</a><a href="javascript:alert(1)">Water report</a><a href="utilities/water-quality-report">Annual water quality report</a><a href="/water-notices">Water advisories</a>';
 const links=extractWaterLinks(html,'https://www.example.gov/some/nested/page');
 assert.equal(links.length,2);assert.equal(links[0].url,'https://www.example.gov/utilities/water-quality-report');assert.equal(links[0].sourceLabel,'Government website');
 assert.equal(waterPageKind('Water advisories','https://example.gov/water-notices'),'Water notices — check dates');
});
