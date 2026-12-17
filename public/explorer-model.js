// Shared presentation rules: colors describe evidence, never neighborhood safety.
export function airBand(current, now = Date.now()) {
  const time = Date.parse(current?.time);
  if (typeof current?.aqi !== 'number' || !Number.isFinite(current.aqi) || current.aqi < 0 || !Number.isFinite(time) || time > now + 900000 || now - time > 10800000) return { className: 'geo-unknown', label: 'No current estimate', value: null };
  const value = Math.round(current.aqi);
  const bands = [[50, 'geo-aqi-good', 'Good'], [100, 'geo-aqi-moderate', 'Moderate'], [150, 'geo-aqi-sensitive', 'Unhealthy for sensitive groups'], [200, 'geo-aqi-unhealthy', 'Unhealthy'], [300, 'geo-aqi-very', 'Very unhealthy'], [Infinity, 'geo-aqi-hazardous', 'Hazardous']];
  const [, className, label] = bands.find(([limit]) => value <= limit);
  return { className, label, value };
}
export function cityEvidence(layer, bundle, current, now = Date.now()) {
  if (layer === 'air') return airBand(bundle?.air?.current || current, now);
  if (layer === 'cities') return { className: 'geo-city-base', label: 'City / populated place' };
  if (layer === 'water') {
    const water = bundle?.report?.categories?.find(c => c.id === 'water');
    const notice = water?.drinking?.notice;
    const checked = Date.parse(notice?.checkedAt);
    if (Number.isFinite(checked) && checked <= now && now - checked < 86400000 && notice.status === 'warning') return { className: 'geo-warning', label: 'Utility warning listed; check source' };
    if (water?.available) return { className: 'geo-report', label: 'Water information available; not a tap-water safety rating' };
    return { className: 'geo-unknown', label: 'Water status unknown / not loaded' };
  }
  if (layer === 'safety') {
    const crime = bundle?.report?.categories?.find(c => c.id === 'crime');
    return crime?.available ? { className: 'geo-report', label: `Official police dataset; reporting date ${crime.latestDate || 'unknown'}` } : { className: 'geo-unknown', label: 'Official counts unavailable / not loaded' };
  }
  return { className: 'geo-unknown', label: 'Choose a city to load its directory' };
}

// Only dated evidence can create a red marker; missing data is never all-clear.
export function majorIssues(bundle, current, now = Date.now()) {
  const issues = [];
  const sample = bundle?.air?.current || current;
  const air = airBand(sample, now);
  if (air.value >= 151) issues.push({ text: `Air model estimate: AQI ${air.value} (${air.label})`, date: sample.time, url: 'https://open-meteo.com/en/docs/air-quality-api', scope: 'Regional model estimate at this city point; not a measured affected boundary.' });
  const water = bundle?.report?.categories?.find(c => c.id === 'water');
  if (cityEvidence('water', bundle, null, now).className === 'geo-warning') {
    const notice = water.drinking.notice;
    issues.push({ text: 'Utility water warning listed', date: notice.checkedAt, url: notice.url || 'https://www.epa.gov/ground-water-and-drinking-water', scope: 'Check the utility notice for the affected service area.' });
  }
  return issues;
}
