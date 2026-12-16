import { createHash } from 'node:crypto';

export const DAY = 86400000;
export const finite = value => typeof value === 'number' && Number.isFinite(value);
export function safeURL(value) {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : ''; } catch { return ''; }
}
export function cleanText(value, max = 220) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '';
}
export function validLocation(location, states) {
  return Boolean(location && cleanText(location.name) && location.country === 'US' && states.includes(location.state) && finite(location.latitude) && finite(location.longitude) && location.latitude >= 18 && location.latitude <= 72 && location.longitude >= -180 && location.longitude <= -60);
}
export const areaKey = location => `${location.latitude.toFixed(3)},${location.longitude.toFixed(3)}`;
export const sessionHash = value => createHash('sha256').update(value).digest('hex');
export function crimePattern(crime) {
  const recent = crime?.averages?.[7], month = crime?.averages?.[30];
  if (!finite(recent?.total) || !finite(month?.total) || recent.samples !== 7 || month.samples !== 30 || recent.end !== month.end || month.total < recent.total) return { available: false, text: 'Comparable reporting periods are unavailable. No trend can be inferred.' };
  const previousTotal = month.total - recent.total;
  const baseline = previousTotal / 23;
  const change = baseline > 0 ? Math.round(((recent.total / 7) / baseline - 1) * 100) : null;
  const unusual = change !== null && Math.abs(change) >= 50 && recent.total >= 10 && previousTotal >= 10;
  return { available: true, recentTotal: recent.total, previousTotal, change, unusual, start: month.start, recentStart: recent.start, end: recent.end,
    text: change === null ? 'The preceding 23-day period has no reports; a percentage comparison would be misleading.' : `Reports per day were ${Math.abs(change)}% ${change >= 0 ? 'higher' : 'lower'} in the last 7 reporting days than in the preceding 23. ${unusual ? 'This meets the prototype’s review threshold.' : 'The prototype’s review threshold was not met.'} This comparison is descriptive, not a prediction.`,
    method: 'Same source and 2 km area; disjoint 7-day and 23-day windows. Review threshold: at least 50% change and at least 10 reports in each window. Reporting delays can change the result.' };
}
export function summarizeSeries(data, now = Date.now()) {
  const times = data.hourly?.time || [];
  const rows = times.map((time, i) => ({ time: new Date(time * 1000).toISOString(), aqi: data.hourly.us_aqi?.[i], pm25: data.hourly.pm2_5?.[i] }))
    .filter(row => finite(row.aqi) && row.aqi >= 0);
  const past = rows.filter(row => Date.parse(row.time) <= now);
  const forecast = rows.filter(row => Date.parse(row.time) > now).slice(0, 48);
  const days = new Map();
  for (const row of past) { const day = row.time.slice(0, 10); const list = days.get(day) || []; list.push(row.aqi); days.set(day, list); }
  return { history: [...days].map(([day, values]) => ({ day, value: Math.round(values.reduce((a, b) => a + b, 0) / values.length), samples: values.length })), forecast, current: data.current && finite(data.current.time) && data.current.time * 1000 <= now + 900000 ? { time: new Date(data.current.time * 1000).toISOString(), aqi: finite(data.current.us_aqi) && data.current.us_aqi >= 0 ? data.current.us_aqi : null, pm25: finite(data.current.pm2_5) && data.current.pm2_5 >= 0 ? data.current.pm2_5 : null } : null };
}
export function buildFacts(bundle) {
  const { report, air, places, news } = bundle;
  const facts = [];
  function add(category, text, sources = [], updatedAt = null) { facts.push({ id: `F${facts.length + 1}`, category, text, sources: sources.filter(s => safeURL(s.url)).map(s => ({ name: cleanText(s.name), url: safeURL(s.url) })), updatedAt }); }
  const crime = report?.categories?.find(c => c.id === 'crime');
  add('Safety', crime?.available ? `${crime.current?.stale ? 'Historical' : 'Latest available'} police reporting date: ${crime.latestDate}. ${crimePattern(crime).text} Counts are reports, not a population-adjusted crime rate.` : (crime?.reason || 'Official crime data has not loaded.'), crime?.sources, crime?.latestDate);
  const current = air?.current;
  add('Air', finite(current?.aqi) ? `Regional model estimate: U.S. AQI ${current.aqi}${finite(current.pm25) ? `; PM2.5 ${current.pm25} µg/m³` : ''}. This is not a measurement of your street. ${Date.now() - Date.parse(current.time) > 10800000 ? 'This estimate is older than three hours.' : ''}` : 'A current air-quality estimate is unavailable.', [{ name: 'Open-Meteo / CAMS', url: 'https://open-meteo.com/en/docs/air-quality-api' }], current?.time);
  const water = report?.categories?.find(c => c.id === 'water');
  const notice = water?.drinking?.notice;
  add('Water', notice?.summary ? `${notice.summary} This describes the utility’s published notice, not an individual tap test. Confirm your supplier and check the original page.` : 'No current, supplier-confirmed drinking-water advisory has been established by this app. Check your water bill and the original utility reports. Missing information does not establish water safety.', water?.sources || [{ name: 'EPA consumer confidence reports', url: 'https://www.epa.gov/ccr' }], notice?.updatedAt || notice?.checkedAt);
  for (const [category, type] of [['Schools', 'school'], ['Healthcare', 'hospital']]) {
    const items = (places?.items || []).filter(p => p.type === type);
    add(category, items.length ? `${items.length} ${type === 'school' ? 'public school' : 'hospital / medical center'} listings found (up to ${type === 'school' ? 80 : 8}). Examples: ${items.slice(0, 2).map(p => p.name).join('; ')}. Directory records may be older or incomplete; ratings are unavailable. Confirm current services and eligibility directly.` : `Nearby ${type === 'school' ? 'school' : 'hospital'} listings are unavailable. This does not mean there are none.`, [places?.sourcesByType?.[type] || { name: 'OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright' }], null);
  }
  const items = (news?.items || []).slice(0, 3);
  if (items.length) for (const item of items) add('News', `Headline only; not independently verified: ${item.title}. Read the publisher’s article for context.`, [{ name: item.publisher, url: item.url }], item.publishedAt);
  else add('News', 'Local news is unavailable. No claim about the absence of important events can be made.');
  return facts;
}

// The model selects from server-produced facts. Generated prose never enters the report.
export function validateSelection(result, facts) {
  if (!Array.isArray(result?.factIds) || result.factIds.length > facts.length || !result.factIds.length) return null;
  const ids = [...new Set(result.factIds)];
  if (ids.some(id => !facts.some(f => f.id === id))) return null;
  const selected = ids.map(id => facts.find(f => f.id === id));
  if (new Set(facts.map(f => f.category)).size !== new Set(selected.map(f => f.category)).size) return null;
  return selected;
}
