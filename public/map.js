const NS = 'http://www.w3.org/2000/svg';
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pixel = (lat, lon, zoom) => { const size = 256 * 2 ** zoom, sin = Math.sin(Math.max(-85, Math.min(85, lat)) * Math.PI / 180); return { x: (lon + 180) / 360 * size, y: (.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size }; };
const coordinates = (x, y, zoom) => { const size = 256 * 2 ** zoom; return { latitude: 180 / Math.PI * Math.atan(Math.sinh(Math.PI * (1 - 2 * y / size))), longitude: x / size * 360 - 180 }; };
export function createMap(container, options = {}) {
  let location, center, items = [], zoom = 12, selected = null, enabled = false;
  function render() {
    if (!enabled || !center || container.closest('[hidden]')) return;
    const width = Math.max(250, container.clientWidth), height = Math.max(285, container.clientHeight);
    const origin = pixel(center.latitude, center.longitude, zoom), left = origin.x - width / 2, top = origin.y - height / 2;
    container.replaceChildren();
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', `0 0 ${width} ${height}`); svg.classList.add('map-svg'); svg.setAttribute('role', 'group'); svg.setAttribute('aria-label', 'Community map. Use the labeled buttons to move, zoom, or select a place.');
    for (let x = Math.floor(left / 256); x <= Math.floor((left + width) / 256); x++) for (let y = Math.floor(top / 256); y <= Math.floor((top + height) / 256); y++) {
      if (y < 0 || y >= 2 ** zoom) continue;
      const tile = document.createElementNS(NS, 'image');
      tile.setAttribute('href', `https://tile.openstreetmap.org/${zoom}/${((x % 2 ** zoom) + 2 ** zoom) % 2 ** zoom}/${y}.png`);
      for (const [name, value] of Object.entries({ x: x * 256 - left, y: y * 256 - top, width: 256, height: 256 })) tile.setAttribute(name, value);
      tile.addEventListener('error', () => { if (!container.querySelector('.map-tiles-warning')) { const warning = document.createElement('span'); warning.className = 'map-tiles-warning'; warning.textContent = 'Map tiles unavailable. Directory links still work.'; container.append(warning); } }); svg.append(tile);
    }
    const point = pixel(location.latitude, location.longitude, zoom);
    const home = document.createElementNS(NS, 'circle'); for (const [name, value] of Object.entries({ cx: point.x - left, cy: point.y - top, r: 8, fill: '#486e99', stroke: 'white', 'stroke-width': 3 })) home.setAttribute(name, value);
    const title = document.createElementNS(NS, 'title'); title.textContent = 'Selected search location'; home.append(title); svg.append(home);
    for (const place of items) {
      const p = pixel(place.latitude, place.longitude, zoom), x = p.x - left, y = p.y - top;
      if (x < -10 || x > width + 10 || y < -10 || y > height + 10) continue;
      const marker = document.createElementNS(NS, 'g'); marker.classList.add('map-marker'); marker.setAttribute('role', 'button'); marker.setAttribute('tabindex', '0'); marker.setAttribute('aria-label', `${place.type}: ${place.name}`);
      const circle = document.createElementNS(NS, 'circle');
      if (options.region) { circle.classList.add('geo-city-dot'); if (place.evidenceClass) marker.classList.add(place.evidenceClass); if (place.alert) marker.classList.add('geo-major'); }
      for (const [name, value] of Object.entries({ cx: x, cy: y, r: selected?.id === place.id ? 10 : 7, fill: place.alert ? '#c92828' : place.type === 'city' ? '#547e67' : place.type === 'school' ? '#377e61' : '#c97d56', stroke: 'white', 'stroke-width': 2 })) circle.setAttribute(name, value);
      const choose = () => { if (place.type === 'city' && options.onCity) options.onCity(place.id); else { selected = place; render(); } };
      const markerTitle = document.createElementNS(NS, 'title'); markerTitle.textContent = place.name; marker.append(circle, markerTitle); marker.addEventListener('click', choose); marker.addEventListener('keydown', e => { if (['Enter', ' '].includes(e.key)) { e.preventDefault(); choose(); } }); svg.append(marker);
    }
    container.append(svg);
    const controls = document.createElement('div'); controls.className = 'map-controls';
    for (const [label, text, action] of [['Zoom in', '+', () => zoom = Math.min(options.region ? 18 : 16, zoom + 1)], ['Zoom out', '−', () => zoom = Math.max(options.region ? 3 : 8, zoom - 1)], ['Move north', 'N', () => center = coordinates(origin.x, origin.y - height / 3, zoom)], ['Move west', 'W', () => center = coordinates(origin.x - width / 3, origin.y, zoom)], ['Move east', 'E', () => center = coordinates(origin.x + width / 3, origin.y, zoom)], ['Move south', 'S', () => center = coordinates(origin.x, origin.y + height / 3, zoom)], ['Recenter map', '◎', () => { center = { ...location }; selected = null; zoom = options.region ? 7 : 12; }]]) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = text; button.setAttribute('aria-label', label); button.title = label; button.addEventListener('click', () => { action(); render(); controls.remove(); }); controls.append(button);
    }
    container.append(controls);
    const attribution = document.createElement('div'); attribution.className = 'map-attribution'; attribution.innerHTML = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>'; container.append(attribution);
    if (selected) { const details = document.createElement('div'); details.className = 'map-details'; const url = new URL(selected.url); details.innerHTML = `<strong>${escape(selected.name)}</strong><br>${escape(selected.type)} · ${selected.distance} km<br>${['http:', 'https:'].includes(url.protocol) ? `<a href="${escape(url.href)}" target="_blank" rel="noopener noreferrer">Open source details</a>` : ''}`; container.append(details); }
  }
  let resizeTimer;
  const observer = new ResizeObserver(() => { clearTimeout(resizeTimer); resizeTimer = setTimeout(render, 150); }); observer.observe(container);
  return {
    setRegion(cities, places, reset = false) {
      if (!cities.length) return;
      items = places;
      if (reset || !center) {
        const points = cities.map(c => pixel(c.latitude, c.longitude, 0));
        const xs = points.map(p => p.x), ys = points.map(p => p.y);
        const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
        center = coordinates((left + right) / 2, (top + bottom) / 2, 0); location = { ...center }; selected = null;
        zoom = Math.max(3, Math.min(11, Math.floor(Math.log2(Math.min(Math.max(250, container.clientWidth) / Math.max(1, (right-left)*1.35), Math.max(285,container.clientHeight) / Math.max(1, (bottom-top)*1.35))))));
      }
      render();
    },
    setData(next, places) { const changed = !location || next.latitude !== location.latitude || next.longitude !== location.longitude; location = next; items = places || []; if (selected && !items.some(item => item.id === selected.id)) selected = null; if (changed) { center = { ...next }; zoom = 12; selected = null; } render(); },
    enable() { enabled = true; render(); },
    disable() { enabled = false; container.innerHTML = '<div class="map-consent"><h3>Map paused</h3><p>Load tiles to view nearby locations on a map.</p><button id="load-map" class="button secondary">Load map</button></div>'; },
    select(id) { const place = items.find(p => p.id === id); if (place) { selected = place; center = { ...place }; render(); } }
  };
}
