import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
const project = fileURLToPath(new URL('../', import.meta.url));
let child, directory, base, cookie;
const location = { name: 'Philadelphia, Pennsylvania, United States', city: 'Philadelphia', latitude: 39.9526, longitude: -75.1652, state: 'Pennsylvania', country: 'US' };
before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'safeservice-test-'));
  const listener = net.createServer(); await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve)); const port = listener.address().port; await new Promise(resolve => listener.close(resolve)); base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['--import', './test/community-fixtures.mjs', './public/service/server.mjs'], { cwd: project, env: { ...process.env, PORT: String(port), SAFESERVICE_DATA_DIR: directory, GEMINI_API_KEY: 'test-only-not-a-key', GEMINI_MODEL: 'test-only' }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => { const timeout = setTimeout(() => reject(new Error('Server did not start')), 15000); child.stdout.on('data', data => { if (String(data).includes('is ready')) { clearTimeout(timeout); resolve(); } }); child.once('exit', code => { clearTimeout(timeout); reject(new Error(`Server exited: ${code}`)); }); });
  const response = await fetch(base + '/'); cookie = response.headers.get('set-cookie').split(';')[0];
});
after(async () => { if (child && child.exitCode === null) { const exited = new Promise(resolve => child.once('exit', resolve)); child.kill(); await exited; } if (directory) await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
const request = (route, data, extra = {}) => fetch(base + route, { method: data ? 'POST' : 'GET', headers: { Cookie: cookie, ...(data ? { 'Content-Type': 'application/json' } : {}), ...extra.headers }, body: data ? JSON.stringify(data) : undefined, ...Object.fromEntries(Object.entries(extra).filter(([key]) => key !== 'headers')) });
test('serves responsive app and denies private/runtime/legacy files', async () => {
  const response = await request('/'); assert.equal(response.status, 200); assert.match(await response.text(), /viewport/); assert.match(response.headers.get('content-security-policy'), /object-src 'none'/); assert.equal((await request('/.env')).status, 404); assert.equal((await request('/service/server.mjs')).status, 404); assert.equal((await request('/../test/.runtime/community.sqlite')).status, 404);
});
test('mobile API access works and cross-origin writes are rejected', async () => {
  const response = await request('/api/status', null, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' } }); assert.equal(response.status, 200); assert.equal((await response.json()).version, 2);
  assert.equal((await request('/api/air', { location }, { headers: { Origin: 'https://untrusted.example' } })).status, 403);
});
test('search, all four data groups, grounded brief and consent validation work together', async () => {
  assert.equal((await request('/api/locations?q=a')).status, 400); const matches = await (await request('/api/locations?q=Philadelphia')).json(); assert.equal(matches.locations[0].state, 'Pennsylvania');
  const values = await Promise.all(['community', 'air', 'places', 'news'].map(async kind => { const response = await request('/api/' + kind, { location }); assert.equal(response.status, 200); return response.json(); }));
  assert.equal(new Set(values.map(r => r.reportId)).size, 1, 'all concurrent sources use the same owner-bound bundle');
  assert.equal(values[1].current.aqi, 37); assert.equal(values[2].items.length, 6); assert.equal(values[0].categories.find(c => c.id === 'crime').available, true);
  assert.equal(values[2].items.find(p => p.id === 'nces/103').schoolLevel, 'middle');
  assert.equal(values[2].items.find(p => p.id === 'nces/104').grades, 'Grades 9–12');
  assert.equal(values[2].items.find(p => p.id === 'nces/106').schoolLevel, 'unknown');
  const reportId = values[0].reportId; const brief = await (await request('/api/brief', { reportId, ai: false })).json(); assert.equal(brief.ai, false); assert.equal(new Set(brief.facts.map(f => f.category)).size, 6); assert.equal((await request('/api/brief', { reportId, ai: true, consent: false })).status, 400);
  const ai = await (await request('/api/brief', { reportId, ai: true, consent: true })).json(); assert.equal(ai.ai, true); assert.equal(new Set(ai.facts.map(f => f.category)).size, 6); assert.ok(ai.facts.every(f => brief.facts.some(original => original.id === f.id && original.text === f.text)));
  assert.equal((await request('/api/brief', { reportId }, { headers: { Cookie: 'ss_session=' + 'b'.repeat(64) } })).status, 404);
});
test('invalid coordinates, malformed JSON and oversized bodies are rejected', async () => {
  assert.equal((await request('/api/places', { location: { ...location, latitude: '39.95' } })).status, 400);
  assert.equal((await fetch(base + '/api/air', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: '{broken' })).status, 400);
  assert.equal((await request('/api/air', { location, extra: 'a'.repeat(7500) })).status, 413);
});
test('reports remain pending, cannot be deleted by another session, and privacy deletion works', async () => {
  const response = await request('/api/reports', { location, category: 'roads', title: 'TEST ONLY: Streetlight concern', detail: 'This is a test report about a public streetlight near the library.', consent: true }); assert.equal(response.status, 201); const report = await response.json();
  const route = '/api/reports?area=' + encodeURIComponent('39.953,-75.165');
  assert.equal((await (await request(route)).json()).reports.length, 1);
  assert.equal((await (await request(route, null, { headers: { Cookie: 'ss_session=' + 'c'.repeat(64) } })).json()).reports.length, 0);
  assert.equal((await request('/api/reports/' + report.id, null, { method: 'DELETE', headers: { Cookie: 'ss_session=' + 'c'.repeat(64) } })).status, 404);
  assert.equal((await request('/api/privacy', null, { method: 'DELETE' })).status, 200);
  assert.equal((await (await request(route)).json()).reports.length, 0);
});
