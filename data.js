import { getPhiladelphiaDrinkingWater } from './philadelphia-water.js';
import { getCityDrinkingWater } from './city-water.js';
import { usStates, stateCenters } from './public/states.js';
import { findPublicReports } from './reports.js';
export { usStates };
// Data comes from providers, never from model-generated numbers.
const DAY = 86400000;
const finite = value => typeof value === 'number' && Number.isFinite(value);
const source = { name: 'Open-Meteo / CAMS', url: 'https://open-meteo.com/en/docs/air-quality-api' };
export const northeastStates = ['Connecticut', 'Maine', 'Massachusetts', 'New Hampshire', 'Rhode Island', 'Vermont', 'New Jersey', 'New York', 'Pennsylvania'];

async function fetchJSON(url, headers = {}) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(16000) });
  if (!response.ok) throw new Error(`Provider returned ${response.status}`);
  return response.json();
}

export async function findLocations(query, state = '') {
  const stateMatch = Object.values(stateCenters).find(item=>item.state.toLowerCase()===query.trim().toLowerCase() || item.abbreviation.toLowerCase()===query.trim().toLowerCase());
  if(stateMatch && (!state || stateMatch.state===state)) return [stateMatch];
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.search = new URLSearchParams({ name: state && query !== state && !query.includes(',') ? `${query}, ${state}` : query, count: '100', countryCode: 'US', language: 'en', format: 'json' });
  const data = await fetchJSON(url);
  return (data.results || []).filter(item => item.country_code === 'US' && usStates.includes(item.admin1) && (!state || item.admin1 === state) && finite(item.latitude) && finite(item.longitude)).slice(0, 12).map(item => ({
    name: [item.name, item.admin1, item.country].filter(Boolean).join(', '),
    latitude: item.latitude, longitude: item.longitude, country: item.country_code,
    state: item.admin1, timezone: item.timezone || 'America/New_York'
  }));
}

export function unavailableCategory(id, reason) {
  const names = { air: 'Air pollution', water: 'Water pollution', crime: 'Crime' };
  return { id, title: names[id], available: false, reason, current: null, averages: {} };
}

// Average concentrations, not unlike pollutants or unrelated measurements.
// Exclude today and all future forecast hours. Missing values stay missing.
export function summarizeAir(data, now = Date.now()) {
  const midnight = new Date(now).setUTCHours(0, 0, 0, 0);
  const hours = data.hourly || {};
  const rows = (hours.time || []).map((time, index) => ({
    time: typeof time === 'number' ? time * 1000 : NaN,
    pm25: hours.pm2_5?.[index], pm10: hours.pm10?.[index], aqi: hours.us_aqi?.[index]
  })).filter(row => Number.isFinite(row.time));
  const averageMetric = (entries, key) => {
    const values = entries.map(row => row[key]).filter(value => finite(value) && value >= 0);
    return { value: values.length ? Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(1)) : null, samples: values.length };
  };
  const averages = {};
  for (const days of [7, 30, 90]) {
    const start = midnight - days * DAY;
    const entries = rows.filter(row => row.time >= start && row.time < midnight);
    averages[days] = { start: new Date(start).toISOString(), end: new Date(midnight).toISOString(), expectedSamples: days * 24,
      pm25: averageMetric(entries, 'pm25'), pm10: averageMetric(entries, 'pm10'), aqi: averageMetric(entries, 'aqi') };
  }
  const current = data.current;
  const currentTime = finite(current?.time) ? current.time * 1000 : NaN;
  const validCurrent = Number.isFinite(currentTime) && currentTime <= now + 900000;
  return {
    id: 'air', title: 'Air pollution', source, available: validCurrent || rows.some(row => finite(row.pm25)),
    reason: 'We don’t have a recent air report for this area.',
    description: 'These air levels are estimated for the wider area, not your exact street.',
    current: validCurrent ? { time: new Date(currentTime).toISOString(), stale: now - currentTime > 10800000,
      aqi: finite(current.us_aqi) && current.us_aqi >= 0 ? current.us_aqi : null,
      pm25: finite(current.pm2_5) && current.pm2_5 >= 0 ? current.pm2_5 : null,
      pm10: finite(current.pm10) && current.pm10 >= 0 ? current.pm10 : null } : null,
    averages
  };
}

const dateOnly = value => new Date(value).toISOString().slice(0, 10);
const usgsSource = { name: 'U.S. Geological Survey', url: 'https://waterdata.usgs.gov/' };
const waterTypes = ['drinking', 'rivers', 'lakes', 'beaches'];

export function waterSources(type, state) {
  if (type === 'drinking') return [{ name: 'EPA drinking water quality reports (find your utility)', url: 'https://www.epa.gov/ccr' }];
  if (type === 'beaches') return [state === 'New York' ? { name: 'NY Department of Health beach advisories', url: 'https://beachadvisory.health.ny.gov/' } : { name: 'EPA beach monitoring and state advisory resources', url: 'https://www.epa.gov/beaches' }];
  return [usgsSource, { name: 'Water Quality Portal — USGS / EPA / state agencies', url: 'https://www.waterqualitydata.us/' }];
}

const distanceKm = (a, coordinates) => {
  const radians = Math.PI / 180;
  const deltaLat = (coordinates[1] - a.latitude) * radians;
  const deltaLon = (coordinates[0] - a.longitude) * radians;
  const h = Math.sin(deltaLat / 2) ** 2 + Math.cos(a.latitude * radians) * Math.cos(coordinates[1] * radians) * Math.sin(deltaLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
};

async function getWater(location, type) {
  if (type === 'drinking' && location) return getCityDrinkingWater(location);
  const empty = unavailableCategory('water', !type ? 'Choose the kind of water you want to check.' : type === 'drinking' ? 'We don’t have your drinking water report here yet. Use the EPA link below to find your water company’s report.' : type === 'beaches' ? 'We don’t have a recent beach report here. Open the official beach website below to check for warnings.' : 'We don’t have a recent water test for this area. No nearby test station was found.');
  empty.type = type || null;
  empty.sources = waterSources(type, location?.state);
  if (!location || !['rivers', 'lakes'].includes(type)) return empty;
  const headers = process.env.USGS_API_KEY ? { 'X-Api-Key': process.env.USGS_API_KEY } : {};
  const base = 'https://api.waterdata.usgs.gov/ogcapi/v1/collections/';
  const latDelta = 30 / 111;
  const lonDelta = 30 / (111 * Math.cos(location.latitude * Math.PI / 180));
  const bbox = [location.longitude - lonDelta, location.latitude - latDelta, location.longitude + lonDelta, location.latitude + latDelta].join(',');
  try {
    const query = new URLSearchParams({ bbox, parameter_code: '63680', limit: '1000', f: 'json' });
    const latest = await fetchJSON(`${base}latest-continuous/items?${query}`, headers);
    const candidates = (latest.features || []).filter(feature => feature.geometry?.coordinates && feature.properties?.value !== null && finite(Number(feature.properties.value)) && Number(feature.properties.value) >= 0 && new Date(feature.properties.time).getTime() <= Date.now() && distanceKm(location, feature.geometry.coordinates) <= 30).sort((a, b) => distanceKm(location, a.geometry.coordinates) - distanceKm(location, b.geometry.coordinates));
    let chosen;
    let station;
    for (const candidate of candidates.slice(0, 8)) {
      const meta = await fetchJSON(`${base}monitoring-locations/items/${encodeURIComponent(candidate.properties.monitoring_location_id)}?f=json`, headers);
      if (type === 'rivers' ? String(meta.properties?.site_type_code).startsWith('ST') : meta.properties?.site_type_code === 'LK') { chosen = candidate; station = meta; break; }
    }
    if (!chosen) return empty;
    const p = chosen.properties;
    const end = new Date().setUTCHours(0, 0, 0, 0);
    const begin = end - 90 * DAY;
    const q = new URLSearchParams({ monitoring_location_id: p.monitoring_location_id, parameter_code: '63680', statistic_id: '00003', datetime: `${dateOnly(begin)}/${dateOnly(end)}`, limit: '1000', f: 'json' });
    let daily;
    try { daily = await fetchJSON(`${base}daily/items?${q}`, headers); } catch { daily = { features: [] }; }
    // Keep a single daily series and unit. Never pool different stations or sensors.
    const series = new Map();
    for (const feature of daily.features || []) {
      const entry = feature.properties;
      if (entry?.value === null || !finite(Number(entry?.value)) || Number(entry.value) < 0 || entry.unit_of_measure !== p.unit_of_measure || entry.statistic_id !== '00003') continue;
      const list = series.get(entry.time_series_id) || [];
      list.push(entry); series.set(entry.time_series_id, list);
    }
    let entries = [...series.values()].sort((a, b) => b.length - a.length)[0] || [];
    let averageMethod = 'Mean of published daily means';
    if (!entries.length && p.time_series_id) {
      // Some stations publish sensor samples but no daily-mean product.
      // Derive daily sample means for the exact same station/series/unit.
      const continuousQuery = new URLSearchParams({ time_series_id: p.time_series_id, datetime: `${dateOnly(begin)}/${dateOnly(end)}`, limit: '10000', f: 'json' });
      const perDay = new Map();
      let next = `${base}continuous/items?${continuousQuery}`;
      try {
        for (let page = 0; page < 3 && next; page++) {
          const samples = await fetchJSON(next, headers);
          for (const feature of samples.features || []) {
            const entry = feature.properties;
            if (entry?.time_series_id !== p.time_series_id || entry.unit_of_measure !== p.unit_of_measure || entry.value === null || !finite(Number(entry.value)) || Number(entry.value) < 0) continue;
            const day = entry.time.slice(0, 10);
            const values = perDay.get(day) || new Map();
            values.set(entry.time, Number(entry.value)); perDay.set(day, values);
          }
          const candidate = samples.links?.find(item => item.rel === 'next')?.href;
          // Only follow pagination on the same trusted USGS endpoint.
          next = candidate && candidate.startsWith(`${base}continuous/items?`) ? candidate : null;
        }
        entries = [...perDay].map(([day, samples]) => ({ time: `${day}T00:00:00Z`, value: [...samples.values()].reduce((a, b) => a + b, 0) / samples.size }));
        averageMethod = 'Mean of daily sample means from available sensor readings; gaps are not imputed';
      } catch { /* Keep unavailable history if the sensor archive cannot be read. */ }
    }
    const averages = {};
    for (const days of [7, 30, 90]) {
      const start = end - days * DAY;
      const perDay = new Map(entries.filter(entry => new Date(entry.time).getTime() >= start && new Date(entry.time).getTime() < end).map(entry => [entry.time.slice(0, 10), Number(entry.value)]));
      const values = [...perDay.values()];
      averages[days] = { value: values.length ? Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(2)) : null, method: averageMethod, samples: values.length, expectedSamples: days, start: new Date(start).toISOString(), end: new Date(end).toISOString() };
    }
    return { id: 'water', title: 'Water pollution', type, available: true, source: usgsSource, sources: empty.sources, metric: 'Water cloudiness', unit: p.unit_of_measure === '_FNU' ? 'FNU' : p.unit_of_measure, station: station.properties.monitoring_location_name, stationId: p.monitoring_location_id, distance: Number(distanceKm(location, chosen.geometry.coordinates).toFixed(1)), description: 'This test shows how cloudy the water is. It does not test for every germ or chemical, so it cannot tell you whether the water is safe to drink or swim in.', current: { value: Number(p.value), time: p.time, stale: Date.now() - new Date(p.time).getTime() > DAY, approval: p.approval_status }, averages };
  } catch { empty.reason = 'We couldn’t get the latest water test. Try again, or check the official reports below.'; return empty; }
}

export function summarizeCrime(rows, coverage, now = Date.now()) {
  const latestDay = coverage.latest?.slice(0, 10);
  const firstDay = coverage.first?.slice(0, 10);
  if (!latestDay || !firstDay || !Number.isFinite(Date.parse(latestDay))) throw new Error('Missing crime coverage dates');
  const end = Date.parse(`${latestDay}T00:00:00Z`);
  if (end > new Date(now).setUTCHours(0, 0, 0, 0)) throw new Error('Future crime coverage date');
  const stale = now - end > 2 * DAY;
  if (rows.some(row => typeof row.day !== 'string' || row.count == null || !Number.isFinite(Number(row.count)) || Number(row.count) < 0)) throw new Error('Invalid crime count');
  const counts = new Map(rows.map(row => [row.day.slice(0, 10), Number(row.count)]));
  const averages = {};
  for (const days of [7, 30, 90]) {
    const start = end - days * DAY;
    // No zero-filling before the dataset begins. These are reports per day, not a population rate.
    const covered = dateOnly(start) >= firstDay;
    const total = covered ? [...counts].filter(([day]) => day >= dateOnly(start) && day < latestDay).reduce((sum, [, count]) => sum + count, 0) : null;
    averages[days] = { value: covered ? Number((total / days).toFixed(1)) : null, total, samples: covered ? days : 0, expectedSamples: days, start: new Date(start).toISOString(), end: new Date(end).toISOString() };
  }
  return { latestDate: latestDay, stale, current: { value: stale ? null : (counts.get(latestDay) || 0), time: latestDay, stale }, averages };
}

async function getCrime(location) {
  const empty = unavailableCategory('crime', 'We don’t have official police counts for this area yet. Check the local reports and news below. Official number feeds currently cover New York City and Philadelphia.');
  empty.sources = [{ name: 'FBI Crime Data Explorer — historical reporting', url: 'https://cde.ucr.cjis.gov/' }];
  if (!location) return empty;
  const nyc = location.state === 'New York' && /^(New York City|New York|Manhattan|Brooklyn|Queens|Bronx|The Bronx|Staten Island),/i.test(location.name);
  const philly = location.state === 'Pennsylvania' && /^Philadelphia,/i.test(location.name);
  if (location.scope === 'state' || (!nyc && !philly)) return empty;
  const lat = location.latitude.toFixed(6);
  const lon = location.longitude.toFixed(6);
  try {
    let coverage, rows, provider;
    if (nyc) {
      const base = 'https://data.cityofnewyork.us/resource/5uac-w243.json';
      const bounds = await fetchJSON(`${base}?${new URLSearchParams({ '$select': 'min(rpt_dt) as first,max(rpt_dt) as latest' })}`);
      coverage = bounds[0];
      if (!coverage?.latest) throw new Error('No coverage');
      const start = dateOnly(Date.parse(coverage.latest.slice(0, 10)) - 90 * DAY);
      rows = await fetchJSON(`${base}?${new URLSearchParams({ '$select': 'date_trunc_ymd(rpt_dt) as day,count(*) as count', '$where': `within_circle(lat_lon,${lat},${lon},2000) AND rpt_dt >= '${start}T00:00:00'`, '$group': 'day', '$order': 'day', '$limit': '200' })}`);
      provider = { name: 'NYPD / NYC Open Data', url: 'https://data.cityofnewyork.us/Public-Safety/NYPD-Complaint-Data-Current-Year-To-Date-/5uac-w243' };
    } else {
      const base = 'https://phl.carto.com/api/v2/sql';
      const bounds = await fetchJSON(`${base}?${new URLSearchParams({ q: 'SELECT min(dispatch_date_time) as first,max(dispatch_date_time) as latest FROM incidents_part1_part2' })}`);
      coverage = bounds.rows?.[0];
      if (!coverage?.latest) throw new Error('No coverage');
      const start = dateOnly(Date.parse(coverage.latest) - 90 * DAY);
      const query = `SELECT date_trunc('day',dispatch_date_time) as day,count(*) as count FROM incidents_part1_part2 WHERE dispatch_date_time >= '${start}' AND ST_DWithin(the_geom::geography,ST_SetSRID(ST_MakePoint(${lon},${lat}),4326)::geography,2000) GROUP BY day ORDER BY day`;
      const result = await fetchJSON(`${base}?${new URLSearchParams({ q: query })}`);
      rows = result.rows;
      provider = { name: 'Philadelphia Police / City Open Data', url: 'https://data.phila.gov/visualizations/crime-incidents' };
    }
    const stats = summarizeCrime(rows, coverage);
    return { id: 'crime', title: 'Crime', available: true, source: provider, sources: [provider], metric: 'Police reports', description: `Reports from ${nyc ? 'New York City police' : 'Philadelphia police'} within about 1.2 miles (2 km) of your selected spot. ${nyc ? 'New York City shares these reports every three months.' : 'Reports are grouped by the date listed by police.'} Reports may arrive late or change. They do not show crimes happening live.`, ...stats };
  } catch { empty.reason = 'We couldn’t get the latest police reports. Try again in a little while.'; return empty; }
}

export async function getAreaData(location, waterType = null) {
  if (waterType && !waterTypes.includes(waterType)) throw new Error('Invalid water type');
  const waterTask = getWater(location, waterType);
  const crimeTask = getCrime(location);
  const publicTasks = location ? Promise.all([findPublicReports(location,'water',waterType),findPublicReports(location,'crime')]) : Promise.resolve([null,null]);
  let air = unavailableCategory('air', location ? 'We couldn’t get the latest air report. Please try again.' : 'Choose an area to check its air.');
  if (location) {
    try {
      const url = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
      url.search = new URLSearchParams({ latitude: String(location.latitude), longitude: String(location.longitude), current: 'us_aqi,pm2_5,pm10', hourly: 'us_aqi,pm2_5,pm10', past_days: '90', forecast_days: '1', timezone: 'GMT', timeformat: 'unixtime' });
      air = summarizeAir(await fetchJSON(url));
    } catch { /* Keep a missing-data state instead of inventing a reading. */ }
  }
  const [waterReports,crimeReports] = await publicTasks;
  const water = await waterTask; const crime = await crimeTask;
  if(waterReports) water.reports = waterReports;
  if(crimeReports) crime.reports = crimeReports;
  return {
    fetchedAt: new Date().toISOString(), location,
    categories: [water, air, crime]
  };
}
