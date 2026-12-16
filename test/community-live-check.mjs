// Explicit live smoke check. Uses public Philadelphia facts and optionally AI.
import { writeFile, mkdir } from 'node:fs/promises';
const base = process.env.SAFESERVICE_URL || 'http://localhost:3000';
const home = await fetch(base); const cookie = home.headers.get('set-cookie')?.split(';')[0];
const request = async (route, body) => {
  const response = await fetch(base + route, { method: body ? 'POST' : 'GET', headers: { Cookie: cookie || '', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(85000) });
  return { status: response.status, data: await response.json() };
};
const search = await request('/api/locations?q=Philadelphia%2C%20Pennsylvania');
const location = search.data.locations?.find(p => p.state === 'Pennsylvania');
if (!location) throw new Error('Live location search did not return Philadelphia: ' + search.status);
console.log('Live search:', search.status, location.city || location.name);
const results = await Promise.all(['community', 'air', 'places', 'news'].map(async kind => {
  const result = await request('/api/' + kind, { location });
  console.log('Live', kind, result.status, kind === 'community' ? result.data.categories?.map(c => ({ id: c.id, available: c.available, reason: c.available ? undefined : c.reason })) : kind === 'air' ? { current: result.data.current, days: result.data.history?.length, forecastHours: result.data.forecast?.length } : { count: result.data.items?.length, error: result.data.error });
  return [kind, result];
}));
const reportId = results.map(([, r]) => r.data.reportId).find(Boolean);
let brief;
if (reportId) {
  brief = await request('/api/brief', { reportId, ai: process.argv.includes('--ai'), consent: process.argv.includes('--ai') });
  console.log('Live brief:', brief.status, { ai: brief.data.ai, categories: brief.data.facts?.map(f => f.category), note: brief.data.note });
}
await mkdir(new URL('./.artifacts/', import.meta.url), { recursive: true });
await writeFile(new URL('./.artifacts/live-check.json', import.meta.url), JSON.stringify({ search: { status: search.status }, results: Object.fromEntries(results), brief }, null, 2));
