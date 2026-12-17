// Build-time only: GeoNames cities15000 + the same Albers projection as us-atlas.
// Runtime files are committed; neither npm nor these downloads run in the browser.
import { readFile, writeFile } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { stateCenters, usStates } from '../public/states.js';
import { build } from './.artifacts/map-build/node_modules/esbuild/lib/main.js';

const buildRoot = fileURLToPath(new URL('./.artifacts/map-build/', import.meta.url));
await build({ stdin: { contents: "import{geoAlbersUsa}from'd3-geo';const projection=geoAlbersUsa().scale(1300).translate([487.5,305]);export function project(longitude,latitude){return projection([longitude,latitude]);}", resolveDir: buildRoot, sourcefile: 'projection-entry.js' }, bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', minify: true, legalComments: 'eof', outfile: fileURLToPath(new URL('../public/map-projection.js', import.meta.url)) });
const { project } = await import('../public/map-projection.js');
const zip = await readFile(new URL('./.artifacts/cities15000.zip', import.meta.url));
let end = zip.length - 22;
while (end >= Math.max(0, zip.length - 65558) && zip.readUInt32LE(end) !== 0x06054b50) end--;
if (end < 0) throw new Error('Invalid city-directory ZIP');
let offset = zip.readUInt32LE(end + 16), contents;
while (zip.readUInt32LE(offset) === 0x02014b50) {
  const length = zip.readUInt16LE(offset + 28), extra = zip.readUInt16LE(offset + 30), comment = zip.readUInt16LE(offset + 32);
  const name = zip.subarray(offset + 46, offset + 46 + length).toString('utf8');
  if (name === 'cities15000.txt') {
    const local = zip.readUInt32LE(offset + 42), size = zip.readUInt32LE(offset + 20), method = zip.readUInt16LE(offset + 10);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const bytes = zip.subarray(start, start + size);
    if (method !== 0 && method !== 8) throw new Error('Unsupported ZIP compression');
    contents = (method === 8 ? inflateRawSync(bytes, { maxOutputLength: 30000000 }) : bytes).toString('utf8'); break;
  }
  offset += 46 + length + extra + comment;
}
if (!contents) throw new Error('City directory is missing');
const stateByCode = new Map(Object.values(stateCenters).map(state => [state.abbreviation, state.state]));
const cities = Object.fromEntries(usStates.map(state => [state, []]));
for (const row of contents.split('\n')) {
  const f = row.split('\t'), state = stateByCode.get(f[10]);
  if (f[8] !== 'US' || f[6] !== 'P' || !state) continue;
  const latitude = Number(f[4]), longitude = Number(f[5]);
  const xy = project(longitude, latitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !xy) continue;
  cities[state].push({ id: f[0], name: f[1], latitude, longitude, x: Number(xy[0].toFixed(2)), y: Number(xy[1].toFixed(2)), population: Number(f[14]) || 0, sourceDate: f[18] });
}
for (const list of Object.values(cities)) {
  list.sort((a, b) => b.population - a.population);
  for (const city of list) delete city.population;
}
if (Object.values(cities).some(list => !list.length)) throw new Error('A state has no city records');
const source = { name: 'GeoNames', url: 'https://www.geonames.org/', license: 'https://creativecommons.org/licenses/by/4.0/', retrievedAt: new Date().toISOString(), scope: 'cities15000: selected populated places, generally over 15,000 residents or administrative capitals; not every town or neighborhood' };
await writeFile(new URL('../public/cities-data.js', import.meta.url), `// GeoNames city coordinates (CC BY 4.0). Filtered to US, projected for us-atlas.\nexport const citySource=${JSON.stringify(source)};\nexport const citiesByState=${JSON.stringify(cities)};\n`);
const notices = ['GeoNames city data: https://www.geonames.org/\nSource: https://download.geonames.org/export/dump/cities15000.zip\nCC BY 4.0: https://creativecommons.org/licenses/by/4.0/\nAdaptations: US subset, ordered for display, and projected map coordinates.\n'];
for (const pkg of ['d3-geo', 'd3-array', 'internmap']) notices.push(`${pkg}\n${await readFile(new URL(`./.artifacts/map-build/node_modules/${pkg}/LICENSE`, import.meta.url), 'utf8')}`);
await writeFile(new URL('../public/map-data-NOTICES.txt', import.meta.url), notices.join('\n\n'));
console.log(`Built city directory: ${Object.values(cities).reduce((sum, list) => sum + list.length, 0)} places across ${Object.keys(cities).length} states / D.C.`);
