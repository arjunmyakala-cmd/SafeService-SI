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
const labelMarkup = [];
const callouts = [];
const smallStates = new Set(['Vermont', 'New Hampshire', 'Massachusetts', 'Rhode Island', 'Connecticut', 'New Jersey', 'Delaware', 'Maryland', 'District of Columbia']);
const shapes = states.map(geometry => {
  const name = geometry.properties.name;
  const polygons = geometry.type === 'Polygon' ? [geometry.arcs] : geometry.arcs;
  const rings = polygons.flatMap(polygon => polygon.map(ringPoints));
  for (const ring of rings) for (const [x, y] of ring) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const d = rings.map(points => points.map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('') + 'Z').join('');
  {
    const area = points => Math.abs(points.reduce((sum, point, i) => { const next = points[(i + 1) % points.length]; return sum + point[0] * next[1] - next[0] * point[1]; }, 0));
    const largest = [...rings].sort((a, b) => area(b) - area(a))[0];
    const xs = largest.map(p => p[0]), ys = largest.map(p => p[1]);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2;
    if (smallStates.has(name)) callouts.push({ name, x, y });
    else labelMarkup.push(`<text class="us-state-label" data-state="${escape(name)}" data-state-label="${escape(name)}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" aria-hidden="true">${stateCenters[name].abbreviation}</text>`);
  }
  const points = rings.flat();
  const bounds = [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])), Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))].map(n => Number(n.toFixed(2)));
  return `<path class="us-state" data-state="${escape(name)}" data-bounds="${bounds.join(',')}" role="button" tabindex="0" aria-label="Search in ${escape(name)}" aria-pressed="false" d="${d}"><title>${escape(name)}</title></path>`;
}).join('\n');
callouts.sort((a, b) => a.y - b.y).forEach((item, i) => {
  const y = 140 + i * 28;
  labelMarkup.push(`<path class="us-label-leader" d="M${item.x.toFixed(1)},${item.y.toFixed(1)}L995,${y}H1008" aria-hidden="true"/><text class="us-state-label us-state-callout" data-state="${escape(item.name)}" data-state-label="${escape(item.name)}" x="1028" y="${y}" aria-hidden="true">${stateCenters[item.name].abbreviation}</text>`);
});
maxX = Math.max(maxX, 1053);
const file = new URL('../public/index.html', import.meta.url);
let html = await readFile(file, 'utf8');
html = html.replace(/(<svg id="us-state-map"[^>]*>)[\s\S]*?(<\/svg>)/, (_, open, close) => open.replace(/viewBox="[^"]+"/, `viewBox="${(minX - 12).toFixed(1)} ${(minY - 12).toFixed(1)} ${(maxX - minX + 24).toFixed(1)} ${(maxY - minY + 24).toFixed(1)}"`) + '\n' + shapes + '\n' + labelMarkup.join('\n') + close);
html = html.replace(/(<select id="us-state-picker">)[\s\S]*?(<\/select>)/, `$1<option value="">All states</option>${[...usStates].sort().map(name => `<option value="${escape(name)}">${escape(name)}</option>`).join('')}$2`);
await writeFile(file, html);
console.log(`Embedded ${states.length} state shapes, including Alaska, Hawaii, and D.C.`);
