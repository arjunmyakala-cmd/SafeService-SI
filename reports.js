import { plainText } from './philadelphia-water.js';
const field = (xml, name) => plainText((xml.match(new RegExp('<'+name+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+name+'>','i'))?.[1] || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1'));
const cache = new Map();
export function parseNews(xml) {
  const items = [];
  for (const match of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const item = match[1]; const title = field(item,'title');
    let url = field(item,'link');
    try { const parsed = new URL(url); if(parsed.hostname.endsWith('bing.com')) url=parsed.searchParams.get('url') || url; if(!['https:','http:'].includes(new URL(url).protocol)) continue; } catch { continue; }
    const published = Date.parse(field(item,'pubDate'));
    if(!title || items.some(entry=>entry.url===url || entry.title===title)) continue;
    const publisherUrl=plainText(item.match(/<source\s+url=["']([^"']+)["']/i)?.[1]||'');
    items.push({title,url,publisher:field(item,'News:Source') || field(item,'source') || 'Publisher not listed',publisherUrl,publishedAt:Number.isFinite(published)?new Date(published).toISOString():null,kind:'News report — not independently verified'});
  }
  return items.sort((a,b)=>(Date.parse(b.publishedAt)||0)-(Date.parse(a.publishedAt)||0)).slice(0,8);
}
export async function findPublicReports(location, category, waterType) {
  const place = location.scope==='state' ? location.state : location.name.split(',')[0];
  const topic = category==='crime'?'(crime OR police)':waterType==='drinking'?'("drinking water" OR "boil water" OR "tap water")':waterType==='beaches'?'(beach AND (pollution OR advisory OR bacteria))':waterType==='lakes'?'(lake AND (pollution OR bacteria))':waterType==='rivers'?'(river AND (pollution OR contamination))':'("water pollution" OR "drinking water" OR "water advisory")';
  const query = '"'+place+'" "'+location.state+'" '+topic;
  const searchUrl='https://www.bing.com/news/search?'+new URLSearchParams({q:query});
  const webUrl='https://www.bing.com/search?'+new URLSearchParams({q:query});
  if(cache.has(query) && Date.now()-cache.get(query).at<300000) return cache.get(query).result;
  let items=[];let reached=false;
  const broadQuery=place+' '+(category==='crime'?'crime':waterType==='drinking'?'drinking water':waterType==='beaches'?'beach water':waterType==='lakes'?'lake water':waterType==='rivers'?'river pollution':'water pollution');
  for(const url of [searchUrl+'&format=rss','https://www.bing.com/news/search?'+new URLSearchParams({q:broadQuery,format:'rss'}),'https://news.google.com/rss/search?'+new URLSearchParams({q:query,hl:'en-US',gl:'US',ceid:'US:en'})]) {
    try { const response=await fetch(url,{signal:AbortSignal.timeout(8000)});if(!response.ok)continue;const xml=await response.text();if(xml.length>2500000)continue;items=parseNews(xml);reached=true;if(items.length)break; } catch {}
  }
  const result={items,searchUrl,webUrl,query,checkedAt:new Date().toISOString(),reached};
  if(cache.size>200)cache.clear();cache.set(query,{at:Date.now(),result});return result;
}
