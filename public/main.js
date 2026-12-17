import { createMap } from './map.js';
import { filterSchools } from './schools.js';
import { createExplorer } from './explorer.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const finite = value => typeof value === 'number' && Number.isFinite(value);
const validURL = value => { try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : ''; } catch { return ''; } };
const link = (url, text) => validURL(url) ? `<a href="${esc(validURL(url))}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : esc(text);
const stamp = value => value && Number.isFinite(Date.parse(value)) ? new Date(value.length === 10 ? `${value}T00:00:00Z` : value).toLocaleString(undefined, value.length === 10 ? { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' } : { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) : 'Date unavailable';
const old = (value, days = 2) => !value || !Number.isFinite(Date.parse(value)) || Date.now() - Date.parse(value) > days * 86400000;
const sources = list => `<div class="sources">${(list || []).filter(s => s?.url).slice(0, 5).map(s => link(s.url, s.name || s.title || 'Original source')).join('')}</div>`;
const empty = (title, message) => `<div class="empty-state"><strong>${esc(title)}</strong>${message ? `<details><summary>Details</summary><p>${esc(message)}</p></details>` : ''}</div>`;
const loading = text => `<div class="loading" role="status">${esc(text)}</div>`;
const storage = {
  read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { toast('Browser storage is unavailable. Preferences apply for this visit.'); return false; } },
  remove(key) { try { localStorage.removeItem(key); } catch {} }
};
const rawPrefs = storage.read('ss-preferences-v2', {});
const state = { location: null, searchState: '', view: 'overview', schoolLimit: 8, results: [], generation: 0, controller: null, pending: false, reportId: null, report: null, air: null, places: null, news: null, brief: null, status: {}, compare: new Set(), mapAllowed: rawPrefs.map === true, prefs: { save: rawPrefs.save === true, auto: rawPrefs.auto === true, map: rawPrefs.map === true }, saved: [], flagId: null };
const saved = storage.read('ss-communities-v2', []);
if (state.prefs.save && Array.isArray(saved)) state.saved = saved.filter(p => p && typeof p.name === 'string' && finite(p.latitude) && finite(p.longitude) && p.country === 'US').slice(0, 20);
const map = createMap($('#community-map'));
const explorer = createExplorer({
  root: $('#explore-section'), nationalMap: $('#us-state-map'),
  onCity: place => { const task = loadCommunity(place, { view: 'explore' }); $('#geo-city-summary').scrollIntoView({ behavior: 'smooth', block: 'start' }); return task; },
  onDashboard: () => { location.hash = 'overview'; navigate('overview'); },
  onSearch: (selectedState, query) => { navigate('home'); location.hash = 'home'; selectSearchState(selectedState, false); $('#location-input').value = query; $('#location-input').focus(); },
  requestAir: selectedState => api('/api/map-air', { method: 'POST', data: { state: selectedState } })
});
function syncExplorer(failed = false) { explorer.update({ location: state.location, report: state.report, air: state.air, places: state.places, news: state.news, brief: state.brief, failed }); }
let toastTimer, timer;
function toast(text) { $('#toast').textContent = text; $('#toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').hidden = true, 4500); }
async function api(path, { method = 'GET', data, signal } = {}) {
  const response = await fetch(path, { method, credentials: 'same-origin', headers: data ? { 'Content-Type': 'application/json' } : {}, body: data ? JSON.stringify(data) : undefined, signal: signal || AbortSignal.timeout(90000) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || result.message || 'The request could not be completed.');
  return result;
}
function openSettings() { $('#save-consent').checked = state.prefs.save; $('#auto-refresh').checked = state.prefs.auto; $('#map-consent').checked = state.mapAllowed; $('#settings-dialog').showModal(); }
function navigate(view) {
  if (view === 'explore') {
    state.view = view; document.body.classList.add('has-location');
    $('.landing-layout').hidden = true; $('#dashboard').hidden = true; $('#explore-section').hidden = false;
    $$('.nav-item[data-view]').forEach(a => { a.classList.toggle('active', a.dataset.view === 'explore'); a.toggleAttribute('aria-current', a.dataset.view === 'explore'); });
    explorer.open(state.searchState || state.location?.state || '');
    window.scrollTo({ top: 0 }); return;
  }
  $('#explore-section').hidden = true; $('.landing-layout').hidden = false;
  if (view === 'home') { state.controller?.abort(); state.generation++; state.location = null; state.pending = false; $('#dashboard').hidden = true; $('#welcome').hidden = false; $('#home-features').hidden = false; document.body.classList.remove('has-location'); $('#breadcrumb-location').textContent = 'Find your community'; $('#location-input').value = ''; $('#search-results').replaceChildren(); window.scrollTo({ top: 0 }); return; }
  $$('.nav-item[data-view]').forEach(a => { a.classList.toggle('active', a.dataset.view === view); a.toggleAttribute('aria-current', a.dataset.view === view); });
  if (!state.location) { navigate('home'); $('#location-input').focus(); return; }
  $('#dashboard').hidden = false;
  const validViews = ['overview', 'safety', 'air', 'water', 'schools', 'healthcare', 'news', 'brief', 'community'];
  state.view = validViews.includes(view) ? view : 'overview';
  $('#topic-picker').hidden = state.view !== 'overview';
  $$('[data-section]').forEach(section => section.hidden = section.dataset.section !== state.view && !(state.view === 'overview' && section.dataset.section === 'brief'));
  $('#map-section').hidden = !['schools', 'healthcare'].includes(state.view);
  $('#back-overview').hidden = state.view === 'overview';
  updatePlacesMap();
  if (state.view === 'overview') { $('#dashboard').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  const section = document.getElementById(view);
  if (section?.dataset.section) { $('#dashboard').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
}
window.addEventListener('hashchange', () => navigate(location.hash.slice(1) || 'overview'));
$$('[data-view]').forEach(a => a.addEventListener('click', event => { if (!state.location && a.dataset.view !== 'explore') { event.preventDefault(); navigate('home'); toast('Choose a community to explore this section.'); $('#location-input').focus(); } else if (location.hash === a.hash) navigate(a.dataset.view); }));
$('#open-map-explorer').addEventListener('click', () => { location.hash = 'explore'; navigate('explore'); });
document.addEventListener('click', event => {
  const close = event.target.closest('[data-close]'); if (close) close.closest('dialog').close();
  const jump = event.target.closest('[data-jump]'); if (jump) { location.hash = jump.dataset.jump; navigate(jump.dataset.jump); }
  if (event.target.closest('#load-map')) { state.mapAllowed = true; map.enable(); toast('Map enabled for this visit. Change this in Settings & privacy.'); }
});
for (const dialog of $$('dialog')) dialog.addEventListener('click', event => { if (event.target === dialog) { const rect = dialog.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close(); } });
$('#settings-open').addEventListener('click', openSettings); $('#search-privacy').addEventListener('click', openSettings);
for (const id of ['help-open', 'sources-open']) $('#' + id).addEventListener('click', () => $('#info-dialog').showModal());
$('#settings-form').addEventListener('submit', event => {
  event.preventDefault(); state.prefs = { save: $('#save-consent').checked, auto: $('#auto-refresh').checked, map: $('#map-consent').checked }; state.mapAllowed = state.prefs.map;
  storage.write('ss-preferences-v2', state.prefs);
  if (!state.prefs.save) { state.saved = []; storage.remove('ss-communities-v2'); }
  if (state.mapAllowed) map.enable(); else map.disable();
  setupTimer(); $('#settings-dialog').close(); updateSaveButton(); toast('Your preferences are saved.');
});
function setupTimer() { clearInterval(timer); if (state.prefs.auto) timer = setInterval(() => { if (state.location && !state.pending && document.visibilityState === 'visible') loadCommunity(state.location); }, 30 * 60000); }
setupTimer();
let searchGeneration = 0;
const searchStates = new Set([...$('#us-state-picker').options].map(option => option.value));
function selectSearchState(name, focus = true) {
  if (!searchStates.has(name)) return;
  state.searchState = name;
  searchGeneration++;
  $('#search-submit').disabled = false;
  $('#search-results').replaceChildren();
  $('#us-state-picker').value = name;
  $('#state-filter').hidden = !name;
  $('#state-filter-label').textContent = name;
  $('#location-input').placeholder = name ? `City or ZIP code in ${name}` : 'Enter a city, ZIP code, or address';
  $('#us-map-caption').textContent = name ? `Search for a city in ${name}, or click a state to open its map.` : 'Click a state to open its map.';
  $$('#us-state-map .us-state').forEach(shape => {
    const selected = shape.dataset.state === name;
    shape.classList.toggle('is-selected', selected);
    shape.setAttribute('aria-pressed', String(selected));
  });
  $$('#us-state-map .us-state-label').forEach(label => label.classList.toggle('is-selected', label.dataset.stateLabel === name));
  if (focus) $('#location-input').focus({ preventScroll: true });
}
$('#us-state-picker').addEventListener('change', event => selectSearchState(event.target.value, false));
$('#clear-state-filter').addEventListener('click', () => selectSearchState(''));
function openTitleState(name) {
  if (!name || !searchStates.has(name)) return;
  selectSearchState(name, false);
  location.hash = 'explore'; navigate('explore');
  explorer.selectState(name);
  $('#geo-state-picker').focus({ preventScroll: true });
}
$('#us-state-map').addEventListener('click', event => {
  const shape = event.target.closest('[data-state]');
  if (shape) openTitleState(shape.dataset.state);
});
$('#us-state-map').addEventListener('keydown', event => {
  const shape = event.target.closest('[data-state]');
  if (shape && ['Enter', ' '].includes(event.key)) {
    event.preventDefault(); openTitleState(shape.dataset.state);
  }
});
for (const eventName of ['pointerover', 'focusin']) $('#us-state-map').addEventListener(eventName, event => {
  const shape = event.target.closest('[data-state]');
  if (shape) $('#us-map-caption').textContent = shape.dataset.state;
});
for (const eventName of ['pointerleave', 'focusout']) $('#us-state-map').addEventListener(eventName, () => {
  $('#us-map-caption').textContent = state.searchState ? `Search for a city in ${state.searchState}, or click a state to open its map.` : 'Click a state to open its map.';
});
$('#search-form').addEventListener('submit', async event => {
  event.preventDefault(); const query = $('#location-input').value.trim(); if (query.length < 2) return;
  const searchQuery = state.searchState && !query.toLowerCase().includes(state.searchState.toLowerCase()) ? `${query}, ${state.searchState}` : query;
  const generation = ++searchGeneration; $('#search-submit').disabled = true; $('#search-results').innerHTML = loading('Finding matching U.S. places…');
  try {
    const result = await api('/api/locations?q=' + encodeURIComponent(searchQuery)); if (generation !== searchGeneration) return;
    state.results = (result.locations || []).filter(place => !state.searchState || place.state === state.searchState);
    $('#search-results').innerHTML = state.results.length ? `<p class="meta">Choose a place · © OpenStreetMap / GeoNames</p>${state.results.map((p, i) => `<button type="button" class="search-result" data-result="${i}"><svg class="icon"><use href="#pin"/></svg><span><strong>${esc(p.city || p.name.split(',')[0])}, ${esc(p.state)}</strong><small>${esc(p.name)}</small></span></button>`).join('')}` : empty('No matching place found', 'Try a city and state or a ZIP code. U.S. locations only.');
    $('#search-results [data-result]')?.focus();
  } catch (error) { $('#search-results').innerHTML = `<p class="error" role="alert">${esc(error.message)}</p>`; }
  finally { if (generation === searchGeneration) $('#search-submit').disabled = false; }
});
$('#search-results').addEventListener('click', event => { const button = event.target.closest('[data-result]'); if (button) { const selected = state.results[Number(button.dataset.result)]; if (selected) { $('#search-results').replaceChildren(); $('#location-input').value = `${selected.city || selected.name.split(',')[0]}, ${selected.state}`; loadCommunity(selected); } } });
function updateSaveButton() { const found = state.location && state.saved.some(p => p.latitude === state.location.latitude && p.longitude === state.location.longitude); $('#save-area').innerHTML = `<svg class="icon"><use href="#${found ? 'check' : 'bookmark'}"/></svg>${found ? 'Saved' : 'Save'}`; }
$('#save-area').addEventListener('click', () => {
  if (!state.location) return; if (!state.prefs.save) { openSettings(); toast('Enable saving in privacy settings, then choose Save community.'); return; }
  const index = state.saved.findIndex(p => p.latitude === state.location.latitude && p.longitude === state.location.longitude);
  if (index >= 0) { state.saved.splice(index, 1); toast('Community removed from saved places.'); }
  else { if (state.saved.length >= 20) return toast('You can save up to 20 communities. Remove one first.'); state.saved.push(state.location); toast('Community saved on this device.'); }
  storage.write('ss-communities-v2', state.saved); updateSaveButton();
});
function renderSaved() { $('#saved-content').innerHTML = state.saved.length ? state.saved.map((p, i) => `<div class="saved-entry"><button class="saved-select" data-open-saved="${i}">${esc(p.city || p.name.split(',')[0])}, ${esc(p.state)}</button><button class="text-button" data-remove-saved="${i}" aria-label="Remove ${esc(p.city || p.name)}">Remove</button></div>`).join('') : empty('No communities saved yet', 'Enable saving in Settings & privacy, then use Save community on a dashboard.'); }
$('#saved-open').addEventListener('click', () => { renderSaved(); $('#saved-dialog').showModal(); });
$('#saved-content').addEventListener('click', event => { const remove = event.target.closest('[data-remove-saved]'), open = event.target.closest('[data-open-saved]'); if (remove) { state.saved.splice(Number(remove.dataset.removeSaved), 1); storage.write('ss-communities-v2', state.saved); renderSaved(); updateSaveButton(); } else if (open) { const p = state.saved[Number(open.dataset.openSaved)]; $('#saved-dialog').close(); $('#location-input').value = p.city || p.name; loadCommunity(p); } });
$('#delete-data').addEventListener('click', async () => {
  $('#delete-data').disabled = true; state.controller?.abort(); state.generation++; searchGeneration++;
  try {
    await api('/api/privacy', { method: 'DELETE' });
    for (const key of ['ss-preferences-v2', 'ss-communities-v2', 'safeservice-areas']) storage.remove(key);
    state.saved = []; state.prefs = { save: false, auto: false, map: false }; state.mapAllowed = false; state.brief = null; state.reportId = null; state.results = []; state.compare.clear();
    setupTimer(); map.disable(); explorer.clear(); selectSearchState('', false); navigate('home'); location.hash = 'home'; $('#search-submit').disabled = false;
    $('#report-form').reset(); $('#flag-form').reset(); $('#reports-content').replaceChildren(); $('#brief-content').replaceChildren();
    $('#save-consent').checked = $('#auto-refresh').checked = $('#map-consent').checked = false; $('#delete-status').textContent = 'Your app data was deleted. Search again to start a new session.'; toast('Your app data was deleted.');
  } catch (error) { $('#delete-status').textContent = error.message; }
  finally { $('#delete-data').disabled = false; }
});
async function loadCommunity(place, options = {}) {
  if (state.searchState && place.state !== state.searchState) selectSearchState('', false);
  state.controller?.abort(); state.controller = new AbortController(); const signal = state.controller.signal, generation = ++state.generation;
  state.location = place; state.reportId = null; state.pending = true; state.report = state.air = state.places = state.news = state.brief = null; state.compare.clear(); state.schoolLimit = 8; $('#school-level').value = 'all';
  $('#welcome').hidden = $('#home-features').hidden = true; $('#dashboard').hidden = false; document.body.classList.add('has-location');
  $('#community-name').textContent = place.city || place.name.split(',')[0]; $('#community-subtitle').textContent = `${place.state}, United States`;
  $('#breadcrumb-location').textContent = place.city || place.name.split(',')[0]; $('#search-results').replaceChildren(); $('#refresh').disabled = true; $('#water-type').disabled = true; $('#generate-brief').disabled = $('#ai-brief').disabled = true; $('#download-brief').disabled = true;
  $('#refresh-status').textContent = 'Loading…'; $('#brief-content').innerHTML = loading('Loading summary…'); $('#brief-updated').textContent = '';
  for (const name of ['safety', 'water', 'air', 'schools', 'healthcare', 'news']) $('#' + name + '-content').innerHTML = loading('Checking source availability…');
  map.setData(place, []); if (state.mapAllowed) map.enable(); updateSaveButton(); location.hash = options.view || 'overview'; navigate(options.view || 'overview');
  if (options.view === 'explore') explorer.loading(place);
  const tasks = [
    ['community', data => { state.report = data; renderSafety(); renderWater(); }],
    ['air', data => { state.air = data; renderAir(); }],
    ['places', data => { state.places = data; renderPlaces(); updatePlacesMap(); }],
    ['news', data => { state.news = data; renderNews(); }]
  ].map(async ([kind, render]) => {
    try { const data = await api('/api/' + kind, { method: 'POST', data: { location: place, waterType: $('#water-type').value }, signal }); if (generation !== state.generation) return; state.reportId = data.reportId; render(data); syncExplorer(); return true; }
    catch (error) { if (generation !== state.generation || error.name === 'AbortError') return; const message = empty('Source unavailable', error.message + ' No data has been substituted.'); if (kind === 'community') { $('#safety-content').innerHTML = message; $('#water-content').innerHTML = message; } else if (kind === 'places') { $('#schools-content').innerHTML = message; $('#healthcare-content').innerHTML = message; } else $('#' + kind + '-content').innerHTML = message; return false; }
  });
  loadReports(generation);
  const results = await Promise.all(tasks); if (generation !== state.generation) return;
  state.pending = false; $('#refresh').disabled = false; $('#water-type').disabled = false; $('#generate-brief').disabled = $('#ai-brief').disabled = !state.reportId;
  const count = results.filter(Boolean).length; $('#refresh-status').textContent = `${count === 4 ? '' : 'Some data unavailable · '}Updated ${stamp(new Date().toISOString())}`;
  if (state.reportId) await makeBrief(false, generation); else { $('#brief-content').innerHTML = empty('Brief unavailable', 'No source group responded. Refresh to try again.'); syncExplorer(true); }
}
$('#refresh').addEventListener('click', () => state.location && loadCommunity(state.location));
function renderSafety() {
  const crime = state.report?.categories?.find(c => c.id === 'crime'), pattern = state.report?.pattern;
  let html;
  if (!crime?.available) html = empty('Official counts are unavailable', crime?.reason || 'No connected police data is available for this area.');
  else {
    html = `<div class="stat-row"><div class="stat-number">${finite(crime.current?.value) ? crime.current.value : '—'}<small>police reports on latest reporting day</small></div><span class="badge ${crime.current?.stale ? 'warning' : 'neutral'}">${crime.current?.stale ? 'Historical data' : 'Latest available'}</span></div><p class="stat-caption">${stamp(crime.latestDate)}</p><details><summary>Trend details${pattern?.unusual ? ' · Change flagged' : ''}</summary><p>${esc(pattern?.text || 'No comparable trend is available.')}</p><p>${esc(crime.description)}</p></details>`;
    html += `<details class="chart-table"><summary>Reporting periods &amp; comparison method</summary><p class="data-note">${esc(pattern?.method || 'No comparable periods.')}</p><table><caption class="sr-only">Source-relative reporting periods</caption><thead><tr><th>Period</th><th>Reports</th><th>Dates (end excluded)</th></tr></thead><tbody>${[7, 30, 90].map(days => { const a = crime.averages?.[days]; return `<tr><td>${days} days</td><td>${finite(a?.total) ? a.total : 'Unavailable'}</td><td>${stamp(a?.start)} – ${stamp(a?.end)}</td></tr>`; }).join('')}</tbody></table></details>`;
  }
  html += `<details><summary>About these reports</summary><p>Counts are reported incidents, not a population-adjusted crime rate. Missing data never means no crime. Public submissions and headlines are excluded from these counts.</p></details>${sources(crime?.sources)}`;
  const news = crime?.reports?.items || [];
  if (news.length) html += `<details><summary>Related news · not official counts</summary>${news.slice(0, 3).map(item => `<div class="list-item">${link(item.url, item.title)}<p>${esc(item.publisher)} · ${stamp(item.publishedAt)} · Headline not independently verified</p></div>`).join('')}</details>`;
  $('#safety-content').innerHTML = html;
}
function renderWater() {
  const water = state.report?.categories?.find(c => c.id === 'water'); if (!water) return;
  let html = '';
  if (water.type === 'drinking') {
    const notice = water.drinking?.notice, annual = water.drinking?.annualReport, discovery = water.drinking?.discovery;
    if (notice) html += `<div class="notice ${notice.status === 'none-listed' ? 'green' : ''}"><strong>${esc(notice.title)}</strong><p>Utility notice; not an individual tap test.</p><p class="meta">Updated ${stamp(notice.updatedAt)}${old(notice.updatedAt, 30) ? ' · Older notice' : ''}</p><details><summary>Details</summary><p>${esc(notice.summary)}</p><p>Checked ${stamp(notice.checkedAt)}</p></details>${sources([notice.source])}</div>`;
    else html += `<div class="notice"><strong>Tap-water status unknown</strong><p>Check your supplier’s current advisories.</p></div>`;
    if (annual) html += `<div class="list-item"><h3>${link(annual.url, annual.title || `${annual.year} water quality report`)}</h3><p>Reporting year: ${esc(annual.year)} · Published: ${stamp(annual.publishedAt)} · ${Number(annual.year) < new Date().getFullYear() - 1 ? 'Older annual report' : 'Annual report; not a current tap test'}</p></div>`;
    if (discovery) {
      if (discovery.providers?.length) html += `<p class="data-note"><strong>Possible suppliers—confirm on your water bill:</strong> ${discovery.providers.slice(0, 4).map(p => esc(p.name)).join('; ')}. Provider discovery does not confirm who serves your address.</p>`;
      const links = discovery.links || [];
      html += links.slice(0, 4).map(item => `<div class="list-item"><h3>${link(item.url, item.title)}</h3><p>${esc(item.sourceLabel)} · ${esc(item.kind)} · Publication date not imported; open the source.</p></div>`).join('');
      html += `<p class="meta">Discovery checked: ${stamp(discovery.checkedAt)}</p>${sources([{ name: 'Search utility reports', url: discovery.searchUrl }, { name: 'Search current advisories', url: discovery.warningsUrl }])}`;
    }
  } else if (finite(water.current?.value)) {
    html += `<div class="stat-row"><div class="stat-number">${water.current.value}<small>${esc(water.unit)} · water cloudiness</small></div><span class="badge ${water.current.stale ? 'warning' : 'neutral'}">${water.current.stale ? 'Older measurement' : 'Latest available'}</span></div><p class="data-note">${esc(water.station)} · ${esc(water.distance)} km from the selected point<br>Measured: ${stamp(water.current.time)}<br>${esc(water.description)}</p><details><summary>Available historical cloudiness averages</summary><table><thead><tr><th>Period</th><th>Mean (${esc(water.unit)})</th><th>Days represented</th></tr></thead><tbody>${[7, 30, 90].map(days => { const a = water.averages?.[days]; return `<tr><td>${days} days</td><td>${finite(a?.value) ? a.value : 'Unavailable'}</td><td>${a?.samples ?? 0} / ${days}</td></tr>`; }).join('')}</tbody></table><p class="data-note">${esc(water.averages?.[7]?.method || '')}. Gaps are not filled.</p></details>`;
  } else html += empty('No measurement available', water.reason || 'Check official advisories using the source links.');
  html += `<details><summary>About this water data</summary><p>${esc(water.description || 'Check current official notices directly.')} Water quality reports and river measurements cannot guarantee the condition of an individual tap.</p></details>${sources(water.sources)}`;
  $('#water-content').innerHTML = html;
}
$('#water-type').addEventListener('change', async () => {
  if (!state.location) return; const generation = state.generation; $('#water-type').disabled = true; $('#water-content').innerHTML = loading('Checking this water source…');
  try { const data = await api('/api/community', { method: 'POST', data: { location: state.location, waterType: $('#water-type').value }, signal: state.controller?.signal }); if (generation !== state.generation) return; state.report = data; state.reportId = data.reportId; renderWater(); renderSafety(); }
  catch (error) { if (generation === state.generation) $('#water-content').innerHTML = empty('Water source unavailable', error.message); }
  finally { if (generation === state.generation) $('#water-type').disabled = false; }
});
function renderAir() {
  const data = state.air, c = data?.current, history = data?.history || [];
  let html = finite(c?.aqi) ? `<div class="stat-row"><div class="stat-number">${Math.round(c.aqi)}<small>U.S. air quality index · model estimate</small></div><div class="stat-context">${finite(c.pm25) ? `PM2.5 <strong>${c.pm25} µg/m³</strong><br>` : ''}${stamp(c.time)}${old(c.time, .125) ? '<br><span class="badge warning">Older than 3 hours</span>' : ''}</div></div>` : empty('Current estimate unavailable', 'Historical estimates may still be available below.');
  html += `<details><summary>About this estimate</summary><p>Regional estimates from Copernicus CAMS via Open-Meteo. Actual conditions can differ near your home.</p></details>`;
  if (history.length) {
    const max = Math.max(50, ...history.map(d => d.value)), minTime = Date.parse(history[0].day), maxTime = Math.max(minTime + 86400000, Date.parse(history.at(-1).day));
    const points = history.map(d => `${15 + (Date.parse(d.day) - minTime) / (maxTime - minTime) * 470},${115 - d.value / max * 95}`).join(' ');
    html += `<div class="trend"><p class="meta">Daily mean AQI · historical model values · UTC</p><svg viewBox="0 0 500 140" role="img" aria-label="Available daily mean air quality estimates. Exact values are in the table below."><path d="M15 20H485M15 65H485M15 115H485" stroke="#e5ede3" stroke-dasharray="4 4" fill="none"/><polyline points="${points}" fill="none" stroke="#6e9471" stroke-width="2.5" stroke-linejoin="round"/>${history.map(d => `<circle cx="${15 + (Date.parse(d.day) - minTime) / (maxTime - minTime) * 470}" cy="${115 - d.value / max * 95}" r="3" fill="#567d59"><title>${esc(d.day)}: ${d.value}, ${d.samples} hourly values</title></circle>`).join('')}<text x="15" y="136" font-size="11" fill="#809078">${esc(history[0].day)}</text><text x="485" y="136" text-anchor="end" font-size="11" fill="#809078">${esc(history.at(-1).day)}</text></svg></div><details class="chart-table"><summary>Read chart values and coverage</summary><table><thead><tr><th>Date (UTC)</th><th>Mean AQI</th><th>Hourly values</th></tr></thead><tbody>${history.map(d => `<tr><td>${esc(d.day)}</td><td>${d.value}</td><td>${d.samples}/24${d.samples < 24 ? ' · Partial day' : ''}</td></tr>`).join('')}</tbody></table><p class="data-note">Available values only. Missing hours are not estimated or filled. Today may be partial.</p></details>`;
  }
  const forecast = (data?.forecast || []).filter((_, i) => i % 12 === 0).slice(0, 4);
  if (forecast.length) html += `<details><summary>Next 48 hours · forecast, not guaranteed</summary><div class="forecast-row">${forecast.map(row => `<div class="forecast-item">${esc(stamp(row.time))}<strong>${Math.round(row.aqi)}</strong>Estimated AQI</div>`).join('')}</div><p class="data-note">These future model estimates may change. They are separate from the historical chart.</p></details>`;
  html += sources([data.source]); $('#air-content').innerHTML = html;
}
function renderPlaces() {
  for (const [type, container, count] of [['school', '#schools-content', '#school-count'], ['hospital', '#healthcare-content', '#hospital-count']]) {
    const matches = type === 'school' ? filterSchools(state.places?.items || [], $('#school-level').value) : (state.places?.items || []).filter(p => p.type === type);
    const items = matches.slice(0, type === 'school' ? state.schoolLimit : 8);
    $(count).textContent = `${matches.length} found`;
    const description = type === 'school' ? 'Public schools within 5 km. Check enrollment rules with the school.' : 'Hospitals and medical centers within 10 km. Check current services and insurance directly.';
    const source = state.places.sourcesByType?.[type] || { name: 'OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright' };
    $(container).innerHTML = `<div class="places-scroll">${items.length ? items.map(p => `<article class="list-item"><div class="place-row"><h3>${esc(p.name)}</h3><span class="distance">${p.distance} km</span></div>${type === 'school' ? `<p class="school-grades">${esc(p.schoolLevelLabel || 'Level not listed')} · ${esc(p.grades || 'Grades not listed')}</p>` : ''}<div class="place-links">${link(p.url, type === 'school' ? 'School details' : 'Hospital details')}<button class="text-button" data-map-place="${esc(p.id)}">Show on map</button></div><details class="place-extra"><summary>Details</summary><p>${esc(p.address || 'Street address not listed')}</p><p>${p.period ? `School year: ${esc(p.period)}` : p.recordLoadedAt ? `Record loaded: ${stamp(p.recordLoadedAt)}${old(p.recordLoadedAt, 365) ? ' · Older record; confirm current operation' : ''}` : 'Record date not listed'}</p><p>Ratings are not available.</p><label class="compare-choice"><input type="checkbox" data-compare="${esc(p.id)}" ${state.compare.has(p.id) ? 'checked' : ''}> Compare this place</label></details></article>`).join('') : empty(state.places.availability?.[type] === false ? 'School list unavailable' : type === 'school' && $('#school-level').value !== 'all' ? 'No matching schools found' : 'No places found', type === 'school' ? 'Try another school type or a nearby location. Some schools may be missing from this list.' : 'The list may be incomplete. Check with local providers.')}</div>${type === 'school' && matches.length > items.length ? '<button class="button secondary" id="more-schools">Show more schools</button>' : ''}<div id="compare-${type}"></div><details class="directory-note"><summary>About this list</summary><p>${description}</p>${sources([source])}<p class="meta">Checked ${stamp(state.places.fetchedAt)}. Records may be older or incomplete. Distances are straight-line, not travel time. ${type === 'school' ? 'School types use NCES classifications. Other includes combined or other levels; missing levels are listed separately. Public schools only.' : 'Confirm current operation before visiting.'}</p></details>`;
  }
  renderComparison();
}
function updatePlacesMap() {
  if (!state.location) return;
  const items = state.view === 'schools' ? filterSchools(state.places?.items || [], $('#school-level').value).slice(0, state.schoolLimit) : state.view === 'healthcare' ? (state.places?.items || []).filter(p => p.type === 'hospital') : [];
  $('#map-section h2').textContent = state.view === 'schools' ? 'Schools on the map' : 'Hospitals on the map';
  $$('.map-legend span').forEach((item, index) => item.hidden = state.view === 'schools' ? index !== 0 : index !== 1);
  map.setData(state.location, items);
}
$('#school-level').addEventListener('change', () => { state.schoolLimit = 8; if (state.places) { renderPlaces(); updatePlacesMap(); } });
document.addEventListener('click', event => { if (event.target.closest('#more-schools')) { state.schoolLimit += 8; renderPlaces(); updatePlacesMap(); } });
function renderComparison() {
  for (const type of ['school', 'hospital']) {
    const items = (state.places?.items || []).filter(p => p.type === type && state.compare.has(p.id));
    const target = $('#compare-' + type); if (!target) continue;
    target.innerHTML = items.length ? `<details open><summary>Compare selected options</summary><table><thead><tr><th>Place</th><th>Distance</th><th>Rating</th></tr></thead><tbody>${items.map(p => `<tr><td>${link(p.url, p.name)}</td><td>${p.distance} km</td><td>Unavailable</td></tr>`).join('')}</tbody></table><p class="data-note">Compare programs, services, eligibility, and accessibility directly. We do not rank these options.</p></details>` : '';
  }
}
document.addEventListener('change', event => { if (event.target.matches('[data-compare]')) { const id = event.target.dataset.compare; if (event.target.checked) { if (state.compare.size >= 6) { event.target.checked = false; return toast('Compare up to 6 places at a time.'); } state.compare.add(id); } else state.compare.delete(id); renderComparison(); } });
document.addEventListener('click', event => { const button = event.target.closest('[data-map-place]'); if (button) { if (!state.mapAllowed) { toast('Choose Load map to allow OpenStreetMap tiles for this visit.'); $('#map-section').scrollIntoView({ behavior: 'smooth' }); $('#load-map')?.focus(); return; } map.select(button.dataset.mapPlace); $('#map-section').scrollIntoView({ behavior: 'smooth' }); } });
function renderNews() { const items = state.news?.items || []; $('#news-content').innerHTML = items.length ? `<div class="news-grid">${items.map(item => `<article class="news-item"><span class="badge ${old(item.publishedAt, 7) ? 'warning' : 'neutral'}">${old(item.publishedAt, 7) ? 'Check date' : 'Publisher headline'}</span><h3>${link(item.url, item.title)}</h3><p>${esc(item.publisher)} · ${stamp(item.publishedAt)}<br>Not independently verified · May include nearby places</p></article>`).join('')}</div><p class="provider-status">Feed checked ${stamp(state.news.fetchedAt)}. Search results are not comprehensive.</p>` : empty('No headlines returned', 'The feed may be unavailable or have no matching results. This does not mean there are no important local updates.'); }
async function makeBrief(ai = false, generation = state.generation) {
  if (!state.reportId) return; $('#generate-brief').disabled = $('#ai-brief').disabled = true;
  $('#brief-content').innerHTML = loading(ai ? 'Asking AI to prioritize the source facts…' : 'Preparing your source-based brief…');
  try {
    const result = await api('/api/brief', { method: 'POST', data: { reportId: state.reportId, ai, consent: ai } }); if (generation !== state.generation) return;
    state.brief = result; $('#brief-mode').textContent = result.ai ? 'AI-prioritized' : 'Source-based'; syncExplorer();
    const topics = new Map();
    const icons = { Safety: 'shield', Air: 'air', Water: 'water', Schools: 'school', Healthcare: 'hospital', News: 'news' };
    for (const fact of result.facts) {
      if (!topics.has(fact.category)) topics.set(fact.category, []);
      topics.get(fact.category).push(fact);
    }
    $('#brief-content').innerHTML = `<div class="brief-facts">${[...topics].map(([category, facts]) => `<section class="brief-fact" data-category="${esc(category)}"><h3><span class="brief-topic-icon"><svg class="icon" aria-hidden="true"><use href="#${icons[category] || 'news'}"/></svg></span>${esc(category === 'Healthcare' ? 'Hospitals' : category)}</h3><div class="brief-entries">${facts.map(fact => `<article class="brief-entry"><p>${esc(fact.text)}</p>${sources(fact.sources)}<p class="brief-source-date">Source date: ${stamp(fact.updatedAt)}${fact.updatedAt && old(fact.updatedAt, 7) ? ' · Check age' : ''}</p></article>`).join('')}</div></section>`).join('')}</div><p class="brief-note">${esc(result.note)}</p>`;
    $('#brief-updated').textContent = `Prepared ${stamp(result.generatedAt)}`; $('#download-brief').disabled = false;
  } catch (error) { if (generation === state.generation) { $('#brief-content').innerHTML = empty('Brief unavailable', error.message); syncExplorer(true); } }
  finally { if (generation === state.generation) $('#generate-brief').disabled = $('#ai-brief').disabled = false; }
}
$('#generate-brief').addEventListener('click', () => makeBrief(false));
$('#ai-brief').addEventListener('click', async () => { $('#ai-dialog').showModal(); $('#ai-allow').disabled = true; $('#ai-availability').textContent = 'Checking AI configuration…'; try { const status = await api('/api/status'); $('#ai-availability').textContent = status.aiConfigured ? 'Server credentials are configured. Provider availability and quota will be checked when requested.' : 'AI is not configured. Your team must set GEMINI_API_KEY and GEMINI_MODEL on the server. The source-based brief is available now.'; $('#ai-allow').disabled = !status.aiConfigured; } catch { $('#ai-availability').textContent = 'Could not check AI availability. Please try again.'; } });
$('#ai-allow').addEventListener('click', () => { $('#ai-dialog').close(); makeBrief(true); });
$('#download-brief').addEventListener('click', () => { if (!state.brief) return; const text = `SafeService SI · ${state.location.city || state.location.name}\nPrepared ${stamp(state.brief.generatedAt)}\n${state.brief.note}\n\n` + state.brief.facts.map(f => `${f.category}\n${f.text}\nSource date: ${stamp(f.updatedAt)}\n${f.sources.map(s => `${s.name}: ${s.url}`).join('\n')}`).join('\n\n'); const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' })); const a = document.createElement('a'); a.href = url; a.download = 'SafeService-SI-community-brief.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); });
const keyFor = p => `${p.latitude.toFixed(3)},${p.longitude.toFixed(3)}`;
async function loadReports(generation = state.generation) {
  if (!state.location) return; $('#reports-content').innerHTML = loading('Loading reviewed reports and your submissions…');
  try { const result = await api('/api/reports?area=' + encodeURIComponent(keyFor(state.location))); if (generation !== state.generation) return; $('#reports-content').innerHTML = result.reports.length ? `<div class="reports-list">${result.reports.map(r => `<article class="report-entry"><span class="badge ${r.status === 'approved' ? 'neutral' : 'warning'}">${r.status === 'approved' ? 'Reviewed · unverified' : r.status === 'flagged' ? 'Flagged · awaiting review' : 'Pending review · visible only to you'}</span><h3>${esc(r.title)}</h3><p>${esc(r.detail)}</p><p class="meta">${esc(r.category)} · ${stamp(r.created)}</p><div class="report-actions">${r.mine ? `<button class="text-button" data-delete-report="${esc(r.id)}">Delete my report</button>` : ''}${r.status === 'approved' ? `<button class="text-button" data-flag-report="${esc(r.id)}">Flag for review</button>` : ''}</div></article>`).join('')}</div>` : empty('No reviewed concerns to show', 'Only moderator-reviewed submissions and your own pending reports appear here. An empty feed does not establish that an area has no concerns.'); }
  catch (error) { if (generation === state.generation) $('#reports-content').innerHTML = empty('Reports unavailable', error.message); }
}
$('#report-open').addEventListener('click', () => { if (state.location) { $('#report-form').reset(); $('#report-error').textContent = ''; $('#report-dialog').showModal(); } });
$('#report-form').addEventListener('submit', async event => { event.preventDefault(); $('#report-submit').disabled = true; try { await api('/api/reports', { method: 'POST', data: { location: state.location, category: $('#report-category').value, title: $('#concern-title').value, detail: $('#concern-detail').value, consent: $('#report-consent').checked } }); $('#report-dialog').close(); toast('Report saved as pending. It is visible only to you until reviewed.'); await loadReports(); } catch (error) { $('#report-error').textContent = error.message; } finally { $('#report-submit').disabled = false; } });
$('#reports-content').addEventListener('click', async event => { const remove = event.target.closest('[data-delete-report]'), flag = event.target.closest('[data-flag-report]'); if (remove) { remove.disabled = true; try { await api('/api/reports/' + remove.dataset.deleteReport, { method: 'DELETE' }); await loadReports(); toast('Your report was deleted.'); } catch (error) { toast(error.message); remove.disabled = false; } } else if (flag) { state.flagId = flag.dataset.flagReport; $('#flag-form').reset(); $('#flag-error').textContent = ''; $('#flag-dialog').showModal(); } });
$('#flag-form').addEventListener('submit', async event => { event.preventDefault(); const button = $('#flag-form button'); button.disabled = true; try { await api('/api/reports/' + state.flagId + '/flag', { method: 'POST', data: { reason: $('#flag-reason').value } }); $('#flag-dialog').close(); await loadReports(); toast('Report removed from public view pending review.'); } catch (error) { $('#flag-error').textContent = error.message; } finally { button.disabled = false; } });
api('/api/status').then(status => { if (status.version !== 2) toast('Start the updated app with public/run-app.cmd. An older server is running.'); }).catch(() => toast('The API is unavailable. Start the app with public/run-app.cmd.'));
if (location.hash === '#explore') navigate('explore');
