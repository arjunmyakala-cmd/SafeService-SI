import { findLocations, getAreaData } from '../../data.js';
import { parseNews } from '../../reports.js';
import { usStates } from '../states.js';
import { schoolDetails } from '../schools.js';
import { citiesByState } from '../cities-data.js';
import { areaKey, cleanText, safeURL, summarizeSeries, finite } from './domain.mjs';

const cache = new Map();
const cacheCleanup = setInterval(() => {
  for (const [key, value] of cache) if (Date.now() >= value.expiresAt) cache.delete(key);
}, 60000);
cacheCleanup.unref();
export function cached(key, ttl, task) {
  const found = cache.get(key);
  if (found && Date.now() - found.at < ttl) return found.promise.then(structuredClone);
  if (cache.size >= 150) cache.delete(cache.keys().next().value);
  const promise = Promise.resolve().then(task).catch(error => { cache.delete(key); throw error; });
  cache.set(key, { at: Date.now(), expiresAt: Date.now() + ttl, promise });
  return promise.then(structuredClone);
}
export async function jsonFetch(url, options = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(18000) });
  if (!response.ok) throw new Error(`Provider unavailable (${response.status})`);
  const text = await response.text();
  if (text.length > 5000000) throw new Error('Provider response too large');
  return JSON.parse(text);
}
let searchQueue = Promise.resolve();
let lastSearch = 0;
export async function locations(query) {
  return cached(`geo:${query.toLowerCase()}`, 900000, () => {
    const task = searchQueue.then(async () => {
      await new Promise(resolve => setTimeout(resolve, Math.max(0, 1100 - (Date.now() - lastSearch))));
      lastSearch = Date.now();
      try {
        const base = process.env.GEOCODER_URL || 'https://nominatim.openstreetmap.org/search';
        const url = new URL(base);
        url.search = new URLSearchParams({ q: query, countrycodes: 'us', format: 'jsonv2', addressdetails: '1', limit: '6' });
        const rows = await jsonFetch(url, { headers: { 'User-Agent': 'SafeServiceSI/2.0 (local community research prototype)', 'Accept-Language': 'en' } });
        if (!Array.isArray(rows)) throw new Error('Invalid geocoder response');
        return rows.filter(row => usStates.includes(row.address?.state) && finite(Number(row.lat)) && finite(Number(row.lon))).map(row => ({ name: cleanText(row.display_name), city: cleanText(row.address.city || row.address.town || row.address.village || row.address.county || row.address.state), state: row.address.state, country: 'US', latitude: Number(row.lat), longitude: Number(row.lon), source: 'OpenStreetMap / Nominatim' }));
      } catch {
        if (/\d{5}|\d+\s+\w+/.test(query)) throw new Error('Address lookup is unavailable. Try a city and state.');
        return findLocations(query);
      }
    });
    searchQueue = task.catch(() => {});
    return task;
  });
}
export const community = (location, type) => cached(`core:${areaKey(location)}:${type}`, 900000, () => getAreaData(location, type));
export const air = location => cached(`air:${areaKey(location)}`, 900000, async () => {
  const query = new URLSearchParams({ latitude: location.latitude, longitude: location.longitude, current: 'us_aqi,pm2_5', hourly: 'us_aqi,pm2_5', past_days: '7', forecast_days: '3', timezone: 'GMT', timeformat: 'unixtime' });
  const data = await jsonFetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${query}`);
  return { ...summarizeSeries(data), fetchedAt: new Date().toISOString(), source: { name: 'Open-Meteo / CAMS', url: 'https://open-meteo.com/en/docs/air-quality-api' } };
});
// A bounded multi-coordinate request, not a state-wide average or a heatmap.
export const mapAir = state => cached(`map-air:${state}`, 900000, async () => {
  const cities = (citiesByState[state] || []).slice(0, 12);
  if (!cities.length) throw new Error('No mapped cities for this state');
  const query = new URLSearchParams({ latitude: cities.map(c => c.latitude).join(','), longitude: cities.map(c => c.longitude).join(','), current: 'us_aqi,pm2_5', forecast_days: '1', timezone: 'GMT', timeformat: 'unixtime' });
  const data = await jsonFetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${query}`);
  const rows = Array.isArray(data) ? data : [data];
  if (rows.length !== cities.length) throw new Error('Incomplete map estimates');
  return { state, fetchedAt: new Date().toISOString(), source: { name: 'Open-Meteo / CAMS', url: 'https://open-meteo.com/en/docs/air-quality-api' }, items: cities.map((city, i) => ({ cityId: city.id, current: summarizeSeries(rows[i]).current })), note: 'Regional model estimates at up to 12 city points. Gray means no current estimate. These are not street observations or state-wide averages.' };
});
function distance(location, lat, lon) {
  const rad = Math.PI / 180, dLat = (lat - location.latitude) * rad, dLon = (lon - location.longitude) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(location.latitude * rad) * Math.cos(lat * rad) * Math.sin(dLon / 2) ** 2;
  return Math.round(6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}
export const osmPlaces = location => cached(`osm-places:${areaKey(location)}`, 3600000, async () => {
  const query = `[out:json][timeout:12];(nwr[amenity=school](around:5000,${location.latitude},${location.longitude});nwr[amenity=hospital](around:10000,${location.latitude},${location.longitude}););out center tags 300;`;
  if (!process.env.OVERPASS_URL) throw new Error('No optional map directory configured');
  const result = await jsonFetch(process.env.OVERPASS_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'SafeServiceSI/2.0 (local community research prototype)' }, body: new URLSearchParams({ data: query }) });
  if (!Array.isArray(result.elements) || result.remark) throw new Error('Nearby directory is temporarily unavailable');
  const seen = new Set();
  const items = result.elements.map(row => {
    const lat = row.lat ?? row.center?.lat, lon = row.lon ?? row.center?.lon;
    return { id: `${row.type}/${row.id}`, name: cleanText(row.tags?.name), type: row.tags?.amenity === 'school' ? 'school' : 'hospital', latitude: lat, longitude: lon, distance: finite(lat) && finite(lon) ? distance(location, lat, lon) : null, website: safeURL(row.tags?.website || row.tags?.['contact:website']), address: cleanText([row.tags?.['addr:housenumber'], row.tags?.['addr:street'], row.tags?.['addr:city']].filter(Boolean).join(' ')), url: `https://www.openstreetmap.org/${row.type}/${row.id}`, rating: null };
  }).filter(item => item.name && item.distance !== null).sort((a, b) => a.distance - b.distance).filter(item => {
    const key = `${item.type}:${item.name.toLowerCase()}`;
    if (seen.has(key)) return false; seen.add(key); return true;
  });
  return { items: ['school', 'hospital'].flatMap(type => items.filter(p => p.type === type).slice(0, 8)), fetchedAt: new Date().toISOString(), source: 'OpenStreetMap contributors', limitation: 'Community-maintained directory, not an official school or hospital register. Search radii: schools 5 km, hospitals 10 km. Up to 300 map objects; results may be incomplete. Distances are straight-line, not travel distances. Ratings are not connected.' };
});
const directorySources = {
  school: { name: 'NCES EDGE · school levels and grades', url: 'https://services1.arcgis.com/Ua5sjt3LWTPigjyD/arcgis/rest/services/School_Characteristics_Current/FeatureServer/1' },
  hospital: { name: 'USGS National Map · hospitals / medical centers', url: 'https://carto.nationalmap.gov/arcgis/rest/services/structures/MapServer/49' }
};
async function federalDirectory(location, type) {
  const source = directorySources[type];
  const fields = type === 'school' ? 'NCESSCH,SCH_NAME,LSTREET1,LCITY,LSTATE,LZIP,SURVYEAR,SCHOOL_LEVEL,GSLO,GSHI' : '*';
  const query = new URLSearchParams({ f: 'json', where: '1=1', geometry: `${location.longitude},${location.latitude}`, geometryType: 'esriGeometryPoint', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', distance: type === 'school' ? '5000' : '10000', units: 'esriSRUnit_Meter', outFields: fields, outSR: '4326', returnGeometry: 'true', resultRecordCount: '300' });
  const result = await jsonFetch(`${source.url}/query?${query}`);
  if (result.error || !Array.isArray(result.features)) throw new Error('Federal directory unavailable');
  return result.features.map(feature => {
    const a = Object.fromEntries(Object.entries(feature.attributes || {}).map(([key, value]) => [key.toLowerCase(), value]));
    const lat = feature.geometry?.y, lon = feature.geometry?.x;
    const id = type === 'school' ? cleanText(a.ncessch, 30) : String(a.objectid);
    return { id: `${type === 'school' ? 'nces' : 'usgs'}/${id}`, type, name: cleanText(a.sch_name || a.name), latitude: lat, longitude: lon,
      distance: finite(lat) && finite(lon) ? distance(location, lat, lon) : null, website: '',
      address: cleanText([a.lstreet1 || a.street || a.address, a.lcity || a.city, a.lstate || a.state, a.lzip || a.zip || a.zipcode].filter(Boolean).join(', ')),
      url: type === 'school' ? `https://nces.ed.gov/ccd/schoolsearch/school_detail.asp?ID=${encodeURIComponent(id)}` : `${source.url}/query?${new URLSearchParams({ f: 'pjson', objectIds: id, outFields: '*', outSR: '4326' })}`,
      source, period: cleanText(a.survyear || a.schoolyear || ''), recordLoadedAt: finite(a.loaddate) ? new Date(a.loaddate).toISOString() : null, rating: null,
      ...(type === 'school' ? schoolDetails(a) : {}) };
  }).filter(p => p.name && p.distance !== null && p.distance <= (type === 'school' ? 5 : 10)).sort((a, b) => a.distance - b.distance).slice(0, type === 'school' ? 80 : 8);
}
export const places = location => cached(`federal-places:${areaKey(location)}`, 3600000, async () => {
  const types = ['school', 'hospital'];
  const results = await Promise.allSettled(types.map(type => federalDirectory(location, type)));
  if (results.every(r => r.status === 'rejected')) {
    if (process.env.OVERPASS_URL) return osmPlaces(location);
    throw new Error('Nearby directories unavailable');
  }
  return { items: results.flatMap(r => r.status === 'fulfilled' ? r.value : []), fetchedAt: new Date().toISOString(), sourcesByType: directorySources,
    availability: Object.fromEntries(types.map((type, i) => [type, results[i].status === 'fulfilled'])),
    limitation: 'Public schools: NCES EDGE levels and grades, within 5 km; up to 80 results. Hospitals / medical centers: USGS National Map, within 10 km; up to 8 results. Up to 300 records queried per category. Directories may be outdated or incomplete. Record load dates are not operating-status checks. Distances are straight-line. Ratings are not connected.' };
});
export const news = location => cached(`news:${areaKey(location)}`, 900000, async () => {
  const query = `"${location.city || location.name.split(',')[0]}" "${location.state}" (community OR schools OR hospital OR environment) when:7d`;
  const response = await fetch(`https://news.google.com/rss/search?${new URLSearchParams({ q: query, hl: 'en-US', gl: 'US', ceid: 'US:en' })}`, { signal: AbortSignal.timeout(14000) });
  if (!response.ok) throw new Error('News feed unavailable');
  const xml = await response.text();
  if (xml.length > 2500000) throw new Error('News response too large');
  return { items: parseNews(xml).slice(0, 6), fetchedAt: new Date().toISOString() };
});
