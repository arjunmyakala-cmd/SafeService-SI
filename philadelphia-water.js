const ORIGIN = 'https://water.phila.gov';
const source = { name: 'Philadelphia Water Department', url: `${ORIGIN}/notice/` };

export function plainText(html = '') {
  return html.replace(/<!--[\s\S]*?-->/g, '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<[^>]*>/g, ' ')
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, code) => { const value = code[0].toLowerCase() === 'x' ? parseInt(code.slice(1), 16) : Number(code); return value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : ''; })
    .replace(/&(?:nbsp|amp|lt|gt|quot|apos);/g, value => ({ '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" })[value]).replace(/\s+/g, ' ').trim();
}

// Read only the current notice heading. Older posts listed further down the
// page must never turn a lifted warning into a new warning (or vice versa).
export function parsePhiladelphiaNotice(page, checkedAt = new Date().toISOString()) {
  const html = page?.content?.rendered;
  if (typeof html !== 'string') return null;
  const heading = plainText(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '');
  if (!heading) return null;
  const normal = /^no advisory in effect[.!]?$/i.test(heading);
  const warning = !normal && /\b(advisory|warning|do not drink|boil water)\b/i.test(heading) && !/\b(lifted|ended|no longer|not in effect)\b/i.test(heading);
  return {
    status: normal ? 'none-listed' : warning ? 'warning' : 'check-notice',
    title: normal ? 'No active water warning listed' : warning ? 'Check the water warning' : 'Check the latest water update',
    summary: normal ? 'Philadelphia Water Department currently lists no active water warning on its notice page.' : 'Philadelphia Water Department has a water update. Open it to check whether your address is affected.',
    originalHeading: heading.slice(0, 260),
    updatedAt: page.modified_gmt ? `${page.modified_gmt.replace(/Z$/, '')}Z` : null,
    checkedAt, source
  };
}

async function getJSON(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error('Water department unavailable');
  return response.json();
}

export async function getPhiladelphiaDrinkingWater() {
  const [noticeResult, reportResult] = await Promise.allSettled([
    getJSON(`${ORIGIN}/wp-json/wp/v2/pages?slug=notice&_fields=content,modified_gmt`),
    getJSON(`${ORIGIN}/wp-json/wp/v2/posts?search=Drinking%20Water%20Quality%20Report&per_page=30&_fields=slug,link,title,date_gmt&orderby=date&order=desc`)
  ]);
  const notice = noticeResult.status === 'fulfilled' ? parsePhiladelphiaNotice(noticeResult.value?.[0]) : null;
  const reports = reportResult.status === 'fulfilled' && Array.isArray(reportResult.value) ? reportResult.value : [];
  const annual = reports.filter(report => /^\d{4}-drinking-water-quality-report$/.test(report.slug) && /^https:\/\/water\.phila\.gov\/drops\//.test(report.link) && Number(report.slug.slice(0, 4)) <= new Date().getUTCFullYear()).sort((a, b) => Number(b.slug.slice(0, 4)) - Number(a.slug.slice(0, 4)))[0];
  const annualReport = annual ? { year: Number(annual.slug.slice(0, 4)), title: plainText(annual.title?.rendered), url: annual.link, publishedAt: annual.date_gmt ? `${annual.date_gmt.replace(/Z$/, '')}Z` : null } : null;
  return {
    id: 'water', title: 'Water pollution', type: 'drinking', available: Boolean(notice || annualReport), current: null, averages: {},
    reason: 'We couldn’t get Philadelphia’s latest water update. Try again, or open the water department’s website below.',
    description: 'This is for homes served by Philadelphia Water Department. The yearly report covers the city’s water supply, not a test of the water from your own tap.',
    drinking: { notice, annualReport },
    sources: [source, { name: 'Philadelphia yearly water reports', url: annualReport?.url || `${ORIGIN}/quality/` }]
  };
}
