// Rebuild the embedded map from us-atlas 3.0.1 (U.S. Census geometry).
// Download states-albers-10m.json into test/.artifacts/us-states-albers.json first.
// https://cdn.jsdelivr.net/npm/us-atlas@3.0.1/states-albers-10m.json
import { readFile, writeFile } from 'node:fs/promises';
import { usStates, stateCenters } from '../public/states.js';

const topology = JSON.parse(await readFile(new URL('./.artifacts/us-states-albers.json', import.meta.url), 'utf8'));
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const decoded = topology.arcs.map(arc => {
  let x = 0, y = 0;
  return arc.map(point => {
    if (!topology.transform) return point;
    x += point[0]; y += point[1];
    return [x * topology.transform.scale[0] + topology.transform.translate[0], y * topology.transform.scale[1] + topology.transform.translate[1]];
  });
});
const ringPoints = ids => ids.flatMap((id, index) => {
  const points = id < 0 ? [...decoded[~id]].reverse() : decoded[id];
  return index ? points.slice(1) : points;
});
const states = topology.objects.states.geometries.filter(g => usStates.includes(g.properties.name));
if (states.length !== 51) throw new Error('The map must include all 50 states and Washington, D.C.');
let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
const labels = new Set(['California', 'Texas', 'Florida', 'New York', 'Washington', 'Colorado', 'Illinois', 'Georgia', 'Alaska', 'Hawaii']);
const labelMarkup = [];
const shapes = states.map(geometry => {
  const name = geometry.properties.name;
  const polygons = geometry.type === 'Polygon' ? [geometry.arcs] : geometry.arcs;
  const rings = polygons.flatMap(polygon => polygon.map(ringPoints));
  for (const ring of rings) for (const [x, y] of ring) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const d = rings.map(points => points.map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('') + 'Z').join('');
  if (labels.has(name)) {
    const largest = [...rings].sort((a, b) => b.length - a.length)[0];
    const xs = largest.map(p => p[0]), ys = largest.map(p => p[1]);
    labelMarkup.push(`<text class="us-state-label" data-state-label="${escape(name)}" x="${((Math.min(...xs) + Math.max(...xs)) / 2).toFixed(1)}" y="${((Math.min(...ys) + Math.max(...ys)) / 2).toFixed(1)}" aria-hidden="true">${stateCenters[name].abbreviation}</text>`);
  }
  return `<path class="us-state" data-state="${escape(name)}" role="button" tabindex="0" aria-label="Search in ${escape(name)}" aria-pressed="false" d="${d}"><title>${escape(name)}</title></path>`;
}).join('\n');
const file = new URL('../public/index.html', import.meta.url);
let html = await readFile(file, 'utf8');
html = html.replace(/(<svg id="us-state-map"[^>]*>)[\s\S]*?(<\/svg>)/, (_, open, close) => open.replace(/viewBox="[^"]+"/, `viewBox="${(minX - 12).toFixed(1)} ${(minY - 12).toFixed(1)} ${(maxX - minX + 24).toFixed(1)} ${(maxY - minY + 24).toFixed(1)}"`) + '\n' + shapes + '\n' + labelMarkup.join('\n') + close);
html = html.replace(/(<select id="us-state-picker">)[\s\S]*?(<\/select>)/, `$1<option value="">All states</option>${[...usStates].sort().map(name => `<option value="${escape(name)}">${escape(name)}</option>`).join('')}$2`);
await writeFile(file, html);
console.log(`Embedded ${states.length} state shapes, including Alaska, Hawaii, and D.C.`);
