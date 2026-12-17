// Test-only provider responses. Production never imports this file.
const original = globalThis.fetch;
const date = new Date(); const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
const times = Array.from({ length: 240 }, (_, i) => (midnight - 7 * 86400000 + i * 3600000) / 1000);
globalThis.fetch = async (input, options) => {
  const url = new URL(String(input));
  if (['localhost', '127.0.0.1'].includes(url.hostname)) return original(input, options);
  const json = data => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
  if (url.hostname === 'generativelanguage.googleapis.com') return json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ factIds: ['F2', 'F3', 'F1', 'F4', 'F5', 'F6'] }) }] } }] });
  if (url.hostname === 'nominatim.openstreetmap.org') return json([{ lat: '39.9526', lon: '-75.1652', display_name: 'Philadelphia, Pennsylvania, United States', address: { city: 'Philadelphia', state: 'Pennsylvania' } }, { lat: '40.7128', lon: '-74.006', display_name: 'New York, New York, United States', address: { city: 'New York', state: 'New York' } }]);
  if (url.hostname === 'air-quality-api.open-meteo.com') {
    const sample = { current: { time: Math.floor(Date.now() / 1000), us_aqi: 37, pm2_5: 6.1 }, hourly: { time: times, us_aqi: times.map((_, i) => 25 + i % 30), pm2_5: times.map(() => 6.1), pm10: times.map(() => 10) } };
    const points = url.searchParams.get('latitude')?.split(',') || [];
    return json(points.length > 1 ? points.map(() => sample) : sample);
  }
  if (url.hostname === 'services1.arcgis.com') return json({ features: [
    { attributes: { NCESSCH: '101', SCH_NAME: 'TEST ONLY: Example Elementary', LSTREET1: 'Test public street', LCITY: 'Philadelphia', LSTATE: 'PA', SURVYEAR: '2024-2025', SCHOOL_LEVEL: 'Elementary', GSLO: 'KG', GSHI: '05' }, geometry: { x: -75.16, y: 39.954 } },
    { attributes: { NCESSCH: '103', SCH_NAME: 'TEST ONLY: Example Middle', LCITY: 'Philadelphia', SURVYEAR: '2024-2025', SCHOOL_LEVEL: 'Middle', GSLO: '06', GSHI: '08' }, geometry: { x: -75.17, y: 39.955 } },
    { attributes: { NCESSCH: '104', SCH_NAME: 'TEST ONLY: Example High', LCITY: 'Philadelphia', SURVYEAR: '2024-2025', SCHOOL_LEVEL: 'High', GSLO: '09', GSHI: '12' }, geometry: { x: -75.18, y: 39.956 } },
    { attributes: { NCESSCH: '105', SCH_NAME: 'TEST ONLY: Combined School', LCITY: 'Philadelphia', SURVYEAR: '2024-2025', SCHOOL_LEVEL: 'Other', GSLO: 'KG', GSHI: '12' }, geometry: { x: -75.19, y: 39.957 } },
    { attributes: { NCESSCH: '106', SCH_NAME: 'TEST ONLY: Level Missing', LCITY: 'Philadelphia', SURVYEAR: '2024-2025' }, geometry: { x: -75.2, y: 39.958 } }
  ] });
  if (url.hostname === 'carto.nationalmap.gov') return json({ features: [{ attributes: { objectid: 102, name: 'TEST ONLY: Example Hospital', address: 'Test public street', city: 'Philadelphia', state: 'PA', loaddate: Date.parse('2023-01-23') }, geometry: { x: -75.17, y: 39.95 } }] });
  if (url.hostname === 'water.phila.gov') return json(url.pathname.includes('/pages') ? [{ content: { rendered: '<h1>No advisory in effect</h1>' }, modified_gmt: new Date().toISOString().replace(/Z$/, '') }] : [{ slug: `${date.getUTCFullYear() - 1}-drinking-water-quality-report`, link: 'https://water.phila.gov/drops/test-report/', title: { rendered: 'TEST ONLY: Water report' }, date_gmt: new Date().toISOString().replace(/Z$/, '') }]);
  if (url.hostname === 'phl.carto.com') return json({ rows: url.searchParams.get('q').includes('min(') ? [{ first: '2020-01-01', latest: new Date(midnight - 86400000).toISOString() }] : Array.from({ length: 90 }, (_, i) => ({ day: new Date(midnight - (i + 1) * 86400000).toISOString(), count: '10' })) });
  if (['news.google.com', 'www.bing.com'].includes(url.hostname)) return new Response(`<rss><channel><item><title>TEST ONLY: Community library opens new reading room</title><link>https://example.com/news</link><pubDate>${new Date().toUTCString()}</pubDate><source>Test fixture publisher</source></item></channel></rss>`);
  throw new Error('No fixture for ' + url.hostname);
};
