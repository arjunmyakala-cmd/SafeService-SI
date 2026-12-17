import { citiesByState, citySource } from './cities-data.js';
import { project } from './map-projection.js';
import { cityEvidence, majorIssues } from './explorer-model.js';
import { createMap } from './map.js';

const NS = 'http://www.w3.org/2000/svg';
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const date = value => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) : 'Date not listed';
const safeLink = (url, name) => { try { const u = new URL(url); return ['https:', 'http:'].includes(u.protocol) ? `<a href="${escape(u.href)}" target="_blank" rel="noopener noreferrer">${escape(name)}</a>` : escape(name); } catch { return escape(name); } };
const svgNode = (name, attributes = {}, text) => {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
};

export function createExplorer({ root, nationalMap, onCity, onDashboard, onSearch, requestAir }) {
  const $ = selector => root.querySelector(selector);
  const map = nationalMap.cloneNode(true);
  map.id = 'geo-state-map';
  map.setAttribute('aria-label', 'United States and city map. Select a state, then a city. Use zoom controls or arrow keys to move.');
  map.removeAttribute('aria-labelledby'); map.removeAttribute('aria-describedby'); map.setAttribute('tabindex', '0');
  for (const shape of map.querySelectorAll('.us-state')) shape.setAttribute('aria-label', `Zoom to ${shape.dataset.state}`);
  $('#geo-map-canvas').append(map);
  const terrain = document.createElement('div'); terrain.className = 'geo-terrain'; terrain.hidden = true;
  $('#geo-map-canvas').append(terrain);
  const geographic = createMap(terrain, { onCity: id => chooseCity(id), region: true });
  let geographicAllowed = false, geographicState = '';
  const geographyButton = document.createElement('button'); geographyButton.type = 'button'; geographyButton.className = 'button secondary'; geographyButton.id = 'geo-geography'; geographyButton.textContent = 'Load geographic detail';
  $('#geo-map-canvas').before(geographyButton);
  const geographyKey = document.createElement('div'); geographyKey.className = 'geo-geography-key';
  geographyKey.innerHTML = '<strong>Geographic key</strong><div class="geo-key-items"><span><i class="land-water"></i>Rivers / lakes</span><span><i class="land-green"></i>Woods / parks</span><span><i class="land-road"></i>Roads</span><span><i class="land-built"></i>Built-up areas</span><span><i class="geo-major"></i>Significant issue at city point</span></div><p>Zoom for more features and labels. Mapped detail varies by area. <a href="https://www.openstreetmap.org/key" target="_blank" rel="noopener noreferrer">Full map key</a></p><p>Loading detail sends the viewed map area and your IP address to OpenStreetMap.</p>';
  $('#geo-map-key').after(geographyKey);
  const alertsPanel = document.createElement('section'); alertsPanel.className = 'geo-alerts'; alertsPanel.setAttribute('aria-live', 'polite'); geographyKey.after(alertsPanel);
  geographyButton.addEventListener('click', () => {
    if (!selectedState) { $('#geo-data-status').textContent = 'Choose a state first.'; return; }
    geographicAllowed = !geographicAllowed;
    if (geographicAllowed) geographic.enable();
    render();
  });
  const initialView = map.getAttribute('viewBox').split(/\s+/).map(Number);
  let view = [...initialView], selectedState = '', activeCity = null, layer = 'cities', limit = 30, dragging = null, moved = false;
  const reports = new Map(), airCache = new Map(), airRequests = new Map(), airErrors = new Map();
  const allCityIds = new Map(Object.entries(citiesByState).flatMap(([state, cities]) => cities.map(city => [city.id, { ...city, state }])));
  const statePicker = $('#geo-state-picker');
  for (const option of document.querySelector('#us-state-picker').options) if (option.value) {
    const clone = option.cloneNode(true); statePicker.append(clone);
  }
  const locationFor = city => ({ id: city.id, city: city.name, name: `${city.name}, ${city.state}, United States`, state: city.state, country: 'US', latitude: city.latitude, longitude: city.longitude });
  function matchingCity(location) {
    const rows = citiesByState[location.state] || [];
    return rows.find(c => c.id === location.id) || rows.find(c => Math.abs(c.latitude - location.latitude) + Math.abs(c.longitude - location.longitude) < .025) || null;
  }
  function getCities() {
    const query = $('#geo-city-search').value.trim().toLocaleLowerCase();
    return (citiesByState[selectedState] || []).filter(city => !query || city.name.toLocaleLowerCase().includes(query)).map(city => ({ ...city, state: selectedState }));
  }
  function fit(bounds) {
    const aspect = Math.max(1, map.clientWidth) / Math.max(1, map.clientHeight);
    const cx = (bounds[0] + bounds[2]) / 2, cy = (bounds[1] + bounds[3]) / 2;
    let width = Math.max(1, bounds[2] - bounds[0]) * 1.3, height = Math.max(1, bounds[3] - bounds[1]) * 1.3;
    if (width / height < aspect) width = height * aspect; else height = width / aspect;
    view = [cx - width / 2, cy - height / 2, width, height];
  }
  function selectState(name) {
    if (name && !Object.hasOwn(citiesByState, name)) return;
    $('#geo-map-canvas .geo-place-info')?.remove();
    selectedState = name; activeCity = null; limit = 30;
    statePicker.value = name; $('#geo-city-search').value = '';
    $('#geo-state-name').textContent = name || 'United States';
    root.classList.toggle('state-zoomed', Boolean(name));
    for (const shape of map.querySelectorAll('.us-state')) {
      const selected = shape.dataset.state === name;
      shape.classList.toggle('is-selected', selected); shape.setAttribute('aria-pressed', String(selected));
    }
    const shape = [...map.querySelectorAll('.us-state')].find(p => p.dataset.state === name);
    if (shape) fit(shape.dataset.bounds.split(',').map(Number)); else view = [...initialView];
    $('#geo-city-summary').innerHTML = '<h2>Choose a city</h2><p>Select a city marker or a city name to see its community summary.</p>';
    render(); if (name) loadAir(name);
  }
  function setLayer(next) {
    if (!['cities', 'air', 'water', 'safety', 'school', 'hospital'].includes(next)) return;
    $('#geo-map-canvas .geo-place-info')?.remove();
    layer = next;
    for (const button of root.querySelectorAll('[data-map-layer]')) button.setAttribute('aria-pressed', String(button.dataset.mapLayer === layer));
    render(); if (layer === 'air' && selectedState) loadAir(selectedState);
  }
  async function loadAir(state) {
    if (airCache.has(state) && Date.now() - Date.parse(airCache.get(state).fetchedAt) < 900000) return;
    if (airRequests.has(state)) return;
    airErrors.delete(state);
    const task = requestAir(state).then(data => { airCache.set(state, data); }).catch(error => { airErrors.set(state, error.message); }).finally(() => { airRequests.delete(state); if (selectedState === state) render(); });
    airRequests.set(state, task); render(); await task;
  }
  function cityCurrent(id) { return airCache.get(selectedState)?.items.find(item => item.cityId === id)?.current || reports.get(id)?.air?.current; }
  function renderKey() {
    const keys = layer === 'air' ? [['geo-aqi-good', '0–50 Good'], ['geo-aqi-moderate', '51–100 Moderate'], ['geo-aqi-sensitive', '101–150 Unhealthy for sensitive groups'], ['geo-aqi-unhealthy', '151–200 Unhealthy'], ['geo-aqi-very', '201–300 Very unhealthy'], ['geo-aqi-hazardous', '301+ Hazardous'], ['geo-unknown', 'No current estimate']]
      : layer === 'water' ? [['geo-report', 'Water information'], ['geo-warning', 'Utility warning listed'], ['geo-unknown', 'Unknown / not loaded']]
      : layer === 'safety' ? [['geo-report', 'Official dataset loaded'], ['geo-unknown', 'Unavailable / not loaded']]
      : layer === 'school' ? [['geo-school', 'School directory listing'], ['geo-unknown', 'City']]
      : layer === 'hospital' ? [['geo-hospital', 'Hospital / medical center listing'], ['geo-unknown', 'City']]
      : [['geo-city-base', 'City / populated place'], ['geo-selected-dot', 'Selected city']];
    $('#geo-map-key').innerHTML = `<strong>Map key${layer === 'air' ? ' · U.S. AQI' : ''}</strong><div class="geo-key-items">${keys.map(([className, label]) => `<span><i class="${className}"></i>${escape(label)}</span>`).join('')}</div>`;
    let message = selectedState ? 'Click a city to load its community summary.' : 'Select a state to zoom in and see cities.';
    if (layer === 'air') {
      const data = airCache.get(selectedState);
      message = !selectedState ? 'Select a state for regional air estimates.' : airRequests.has(selectedState) ? 'Loading air estimates…' : airErrors.get(selectedState) || (data ? `${data.items.length} city-point estimates · Checked ${date(data.fetchedAt)}. Regional models, not street observations or state averages.` : 'Air estimates are not loaded.');
    } else if (layer === 'water') message = 'Open a city for utility reports and notices. Colors do not rate tap-water safety; gray means unknown.';
    else if (layer === 'safety') message = 'Open a city for official police data. Availability is not a safety score; gray does not mean no crime.';
    else if (layer === 'school' || layer === 'hospital') message = 'Open a city to load nearby directory locations. Records may be outdated or incomplete.';
    $('#geo-data-status').textContent = message;
    if (layer === 'air' && airCache.get(selectedState)?.source) {
      const source = airCache.get(selectedState).source;
      $('#geo-data-status').insertAdjacentHTML('beforeend', ` ${safeLink(source.url, source.name)}`);
    }
  }
  function renderMarkers() {
    map.querySelector('[data-geo-markers]')?.remove();
    const group = svgNode('g', { 'data-geo-markers': 'true' });
    const unit = view[2] / Math.max(300, map.clientWidth);
    const cities = getCities();
    const labelIds = new Set(cities.slice(0, 12).map(city => city.id));
    if (activeCity) labelIds.add(activeCity.id);
    const extra = activeCity && !cities.some(c => c.id === activeCity.id) && activeCity.state === selectedState ? [activeCity] : [];
    for (const city of [...cities, ...extra]) {
      if (!Number.isFinite(city.x) || !Number.isFinite(city.y)) continue;
      if (city.x < view[0] || city.x > view[0] + view[2] || city.y < view[1] || city.y > view[1] + view[3]) continue;
      const evidence = cityEvidence(layer, reports.get(city.id), cityCurrent(city.id));
      const selected = activeCity?.id === city.id;
      const issues = majorIssues(reports.get(city.id), cityCurrent(city.id));
      const marker = svgNode('g', { class: `geo-city-marker ${evidence.className}${selected ? ' is-current-city' : ''}`, 'data-city-id': city.id, role: 'button', tabindex: '0', 'aria-label': `${city.name}: ${evidence.label}${evidence.value !== undefined && evidence.value !== null ? `, AQI ${evidence.value}` : ''}. Open community summary.` });
      marker.append(svgNode('circle', { cx: city.x, cy: city.y, r: 12 * unit, class: 'geo-hit-target' }));
      if (selected) marker.append(svgNode('circle', { cx: city.x, cy: city.y, r: 9 * unit, class: 'geo-selection-ring' }));
      marker.append(svgNode('circle', { cx: city.x, cy: city.y, r: (selected ? 5.5 : 4.5) * unit, class: 'geo-city-dot' }));
      if (issues.length) { marker.classList.add('geo-major'); marker.setAttribute('aria-label', `${city.name}: ${issues.map(i => i.text).join('; ')}. Open summary.`); }
      marker.append(svgNode('title', {}, `${city.name} · ${evidence.label}${evidence.value !== undefined && evidence.value !== null ? ` · AQI ${evidence.value}` : ''}`));
      if (labelIds.has(city.id)) {
        const right = city.x > view[0] + view[2] * .75;
        marker.append(svgNode('text', { x: city.x + (right ? -9 : 9) * unit, y: city.y - 8 * unit, 'font-size': 14 * unit, 'text-anchor': right ? 'end' : 'start', class: 'geo-city-label', 'aria-hidden': 'true' }, city.name));
      }
      group.append(marker);
    }
    if (activeCity && ['school', 'hospital'].includes(layer)) {
      for (const place of reports.get(activeCity.id)?.places?.items || []) {
        if (place.type !== layer) continue;
        const xy = project(place.longitude, place.latitude); if (!xy) continue;
        const marker = svgNode('g', { class: `geo-facility-marker geo-${layer}`, 'data-place-id': place.id, role: 'button', tabindex: '0', 'aria-label': `${place.name}. Open directory information.` });
        marker.append(svgNode('circle', { cx: xy[0], cy: xy[1], r: 8 * unit, class: 'geo-city-dot' }));
        marker.append(svgNode('text', { x: xy[0], y: xy[1] + 4 * unit, 'font-size': 11 * unit, 'text-anchor': 'middle', class: 'geo-facility-letter' }, layer === 'school' ? 'S' : 'H'));
        group.append(marker);
      }
    }
    map.append(group);
  }
  function renderCities() {
    const cities = getCities(), visible = cities.slice(0, limit);
    $('#geo-cities-title').textContent = selectedState ? `Cities · ${cities.length}` : 'Cities';
    $('#geo-city-search').disabled = !selectedState;
    $('#geo-city-list').innerHTML = !selectedState ? '<p class="data-note">Choose a state on the map.</p>' : !cities.length ? '<p class="data-note">No matching city in this directory. Try the main search.</p>' : visible.map(city => {
      const evidence = cityEvidence(layer, reports.get(city.id), cityCurrent(city.id));
      return `<button type="button" data-city-id="${escape(city.id)}" class="geo-city-choice${activeCity?.id === city.id ? ' active' : ''}"><span>${escape(city.name)}</span>${layer === 'air' ? `<small>${evidence.value !== undefined && evidence.value !== null ? `AQI ${evidence.value}` : 'No estimate'}</small>` : ''}</button>`;
    }).join('');
    $('#geo-more-cities').hidden = cities.length <= limit;
  }
  function render() {
    if (root.hidden) return;
    map.setAttribute('viewBox', view.join(' '));
    for (const label of map.querySelectorAll('.us-state-label, .us-label-leader')) label.toggleAttribute('hidden', Boolean(selectedState));
    renderMarkers(); renderCities(); renderKey();
    const showGeography = geographicAllowed && Boolean(selectedState);
    terrain.hidden = !showGeography; map.style.display = showGeography ? 'none' : '';
    $('#geo-zoom-in').hidden = $('#geo-zoom-out').hidden = showGeography;
    geographyButton.textContent = showGeography ? 'Show state outline' : 'Load geographic detail';
    geographyButton.disabled = !selectedState;
    const cities = (citiesByState[selectedState] || []);
    const issues = cities.flatMap(city => majorIssues(reports.get(city.id), cityCurrent(city.id)).map(issue => ({ city, ...issue })));
    alertsPanel.innerHTML = `<h3>Area issues</h3>${issues.length ? issues.map(issue => `<article class="geo-issue"><button type="button" class="text-button" data-city-id="${escape(issue.city.id)}">${escape(issue.city.name)}</button><p>${escape(issue.text)}</p><p>${escape(issue.scope)}</p><p>${safeLink(issue.url, 'Original source')} · ${date(issue.date)}</p></article>`).join('') : '<p>No significant issues identified in loaded air estimates or utility notices. Coverage is incomplete; this is not an all-clear.</p>'}<p class="meta">Red marks city points, not affected boundaries. Weather, wildfire, flood and other emergency alerts are not connected.</p>`;
    if (showGeography) {
      const points = cities.map(city => ({ ...city, type: 'city', evidenceClass: cityEvidence(layer, reports.get(city.id), cityCurrent(city.id)).className, alert: majorIssues(reports.get(city.id), cityCurrent(city.id)).length > 0, url: 'https://www.geonames.org/' }));
      const facilities = activeCity && ['school', 'hospital'].includes(layer) ? (reports.get(activeCity.id)?.places?.items || []).filter(p => p.type === layer) : [];
      geographic.setRegion(cities, [...points, ...facilities], geographicState !== selectedState); geographicState = selectedState;
    }
  }
  function renderSummary() {
    if (!activeCity) return;
    const bundle = reports.get(activeCity.id);
    const brief = bundle?.brief;
    $('#geo-city-summary').innerHTML = `<div class="geo-summary-heading"><div><h2>${escape(activeCity.name)}</h2><p class="meta">${escape(activeCity.state)}${brief ? ` · Prepared ${date(brief.generatedAt)}` : ''}</p></div><button type="button" class="button secondary" id="geo-open-dashboard">Full dashboard</button></div>${brief ? `<div class="brief-facts">${brief.facts.map(fact => `<section class="brief-fact"><h3>${escape(fact.category)}</h3><div class="brief-entry"><p>${escape(fact.text)}</p><div class="sources">${fact.sources.map(source => safeLink(source.url, source.name)).join(' ')}</div><p class="brief-source-date">Source date: ${date(fact.updatedAt)}</p></div></section>`).join('')}</div><p class="brief-note">${escape(brief.note)}</p>` : bundle?.failed ? '<p class="notice">Some sources could not load. Try the full dashboard to refresh or check original sources.</p>' : '<div class="loading" role="status">Loading safety, air, water, schools, healthcare, and news…</div>'}`;
  }
  function chooseCity(id) {
    const city = allCityIds.get(id);
    if (!city) return;
    activeCity = city; $('#geo-map-canvas .geo-place-info')?.remove();
    render(); renderSummary();
    $('#geo-city-summary').tabIndex = -1; $('#geo-city-summary').focus({ preventScroll: true });
    $('#geo-city-summary').scrollIntoView({ behavior: 'smooth', block: 'start' });
    onCity(locationFor(city));
  }
  function showPlace(id) {
    const place = reports.get(activeCity?.id)?.places?.items.find(p => p.id === id); if (!place) return;
    $('#geo-map-canvas .geo-place-info')?.remove();
    const info = document.createElement('div'); info.className = 'geo-place-info';
    info.innerHTML = `<strong>${escape(place.name)}</strong><p>${escape(place.address || 'Address not listed')}</p><p>${place.recordLoadedAt ? `Record loaded ${date(place.recordLoadedAt)}` : place.period ? `School year ${escape(place.period)}` : 'Record date not listed'}</p>${safeLink(place.url, 'Directory source')}`;
    $('#geo-map-canvas').append(info);
  }
  function zoom(factor) {
    const width = Math.max(2, Math.min(initialView[2] * 1.5, view[2] * factor));
    const height = view[3] * width / view[2];
    view = [view[0] + (view[2] - width) / 2, view[1] + (view[3] - height) / 2, width, height]; render();
  }
  root.addEventListener('click', event => {
    const city = event.target.closest('[data-city-id]'); if (city) return chooseCity(city.dataset.cityId);
    const place = event.target.closest('[data-place-id]'); if (place) return showPlace(place.dataset.placeId);
    const button = event.target.closest('[data-map-layer]'); if (button) setLayer(button.dataset.mapLayer);
    if (event.target.closest('#geo-open-dashboard') && activeCity) onDashboard();
  });
  map.addEventListener('click', event => {
    if (moved) { moved = false; event.stopPropagation(); return; }
    if (event.target.closest('[data-city-id], [data-place-id]')) return;
    const state = event.target.closest('[data-state]'); if (state) selectState(state.dataset.state);
  });
  map.addEventListener('keydown', event => {
    if (['Enter', ' '].includes(event.key)) {
      const city = event.target.closest('[data-city-id]'), place = event.target.closest('[data-place-id]'), state = event.target.closest('[data-state]');
      if (city || place || state) { event.preventDefault(); if (city) chooseCity(city.dataset.cityId); else if (place) showPlace(place.dataset.placeId); else selectState(state.dataset.state); }
    } else if (event.target === map && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '-'].includes(event.key)) {
      event.preventDefault(); if (event.key === '+') zoom(.7); else if (event.key === '-') zoom(1 / .7);
      else { view[0] += event.key === 'ArrowLeft' ? -view[2] * .15 : event.key === 'ArrowRight' ? view[2] * .15 : 0; view[1] += event.key === 'ArrowUp' ? -view[3] * .15 : event.key === 'ArrowDown' ? view[3] * .15 : 0; render(); }
    }
  });
  map.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.target.closest('[data-city-id], [data-place-id]')) return;
    dragging = { x: event.clientX, y: event.clientY, view: [...view] }; moved = false;
  });
  map.addEventListener('pointermove', event => {
    if (!dragging) return;
    const dx = event.clientX - dragging.x, dy = event.clientY - dragging.y;
    if (Math.abs(dx) + Math.abs(dy) < 5 && !moved) return;
    moved = true; map.setPointerCapture(event.pointerId);
    view = [dragging.view[0] - dx * view[2] / Math.max(1, map.clientWidth), dragging.view[1] - dy * view[3] / Math.max(1, map.clientHeight), view[2], view[3]]; render();
  });
  map.addEventListener('pointerup', () => dragging = null);
  map.addEventListener('pointercancel', () => { dragging = null; moved = false; });
  statePicker.addEventListener('change', event => selectState(event.target.value));
  $('#geo-reset').addEventListener('click', () => selectState(''));
  $('#geo-zoom-in').addEventListener('click', () => zoom(.7)); $('#geo-zoom-out').addEventListener('click', () => zoom(1 / .7));
  $('#geo-city-search').addEventListener('input', () => { limit = 30; render(); });
  $('#geo-more-cities').addEventListener('click', () => { limit += 30; renderCities(); });
  $('#geo-manual-search').addEventListener('click', () => onSearch(selectedState, $('#geo-city-search').value));
  const observer = new ResizeObserver(() => render()); observer.observe(map);
  return {
    selectState,
    open(preferredState) { if (!selectedState && preferredState) selectState(preferredState); else render(); },
    update(bundle) {
      if (!bundle.location) return;
      const city = matchingCity(bundle.location); if (!city) return;
      if (reports.size > 30 && !reports.has(city.id)) reports.delete(reports.keys().next().value);
      reports.set(city.id, { ...bundle });
      if (activeCity?.id === city.id) renderSummary(); render();
    },
    loading(location) {
      const city = matchingCity(location); if (!city) return;
      if (selectedState !== location.state) selectState(location.state);
      activeCity = { ...city, state: location.state }; render(); renderSummary();
    },
    clear() { reports.clear(); airCache.clear(); airErrors.clear(); geographicAllowed = false; geographicState = ''; geographic.disable(); setLayer('cities'); selectState(''); },
    source: citySource
  };
}
