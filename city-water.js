import {parseNews} from './reports.js';
import {plainText,getPhiladelphiaDrinkingWater} from './philadelphia-water.js';
import {readPublicPage} from './water-summary.js';
import {stateCenters} from './public/states.js';

const cache=new Map();
const words=value=>value.toLowerCase().replace(/[^a-z0-9]/g,'');
const safeLink=url=>{try{return ['https:','http:'].includes(new URL(url).protocol);}catch{return false;}};
export function waterPageKind(title,url){
 const text=title+' '+url;
 if(/water.{0,30}(quality|confidence).{0,30}report|consumer.{0,15}confidence|\bccr\b/i.test(text))return 'Yearly water report';
 if(/advisori|advisory|boil.water|water.{0,20}(alert|notice|warning)/i.test(text))return 'Water notices — check dates';
 return 'Water website — check your supplier';
}
export function extractWaterLinks(html,base){
 const baseTag=html.match(/<base\b[^>]*href=["']([^"']+)["']/i)?.[1];
 if(baseTag){try{base=new URL(baseTag,base).href;}catch{}}
 const host=new URL(base).hostname;
 const links=[];
 for(const match of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)){
  const raw=plainText(match[1]);if(!raw||raw.startsWith('#'))continue;
  let url;try{url=new URL(raw,base).href;}catch{continue;}
  const title=plainText(match[2]);
  if(!safeLink(url)||!title||/skip to|sign in|log in/i.test(title)||!/(water|drinking|consumer.confidence)/i.test(title+' '+url))continue;
  const domain=new URL(url).hostname;
  links.push({title,url,kind:waterPageKind(title,url),sourceLabel:domain.endsWith('.gov')?'Government website':domain===host?'City website link — confirm supplier':'Public website — confirm supplier'});
 }
 const score=item=>item.kind==='Yearly water report'?0:item.kind.startsWith('Water notices')?1:/quality|drinking/i.test(item.title)?2:3;
 return [...new Map(links.map(item=>[item.url,item])).values()].sort((a,b)=>score(a)-score(b)).slice(0,25);
}
async function search(query){
 const response=await fetch('https://www.bing.com/search?'+new URLSearchParams({q:query,format:'rss'}),{signal:AbortSignal.timeout(7000)});
 if(!response.ok)return [];
 const text=await response.text();return text.length<1500000?parseNews(text):[];
}
async function providers(location){
 const state=stateCenters[location.state]?.abbreviation;
 try{
  const response=await fetch('https://echodata.epa.gov/echo/sdw_rest_services.get_systems?'+new URLSearchParams({output:'JSON',p_st:state,p_ct:location.name.split(',')[0],p_act:'Y'}),{signal:AbortSignal.timeout(7000)});
  if(!response.ok)return {status:response.status===429?'busy':'unavailable',items:[]};
  let data=(await response.json()).Results;
  if(data?.QueryID&&!Array.isArray(data.Systems)){
   const result=await fetch('https://echodata.epa.gov/echo/sdw_rest_services.get_qid?'+new URLSearchParams({output:'JSON',qid:data.QueryID,pageno:'1'}),{signal:AbortSignal.timeout(7000)});
   if(result.ok)data=(await result.json()).Results;
  }
  const rows=data?.Systems||data?.WaterSystems||[];
  const items=Array.isArray(rows)?rows.map(row=>({name:row.PWSName||row.SystemName||row.FacName,id:row.PWSId||row.PWSID||row.PwsId})).filter(row=>typeof row.name==='string'&&typeof row.id==='string').slice(0,12):[];
  return {status:items.length?'found':'no-match',items};
 }catch{return {status:'unavailable',items:[]};}
}
export async function getCityDrinkingWater(location){
 if(location.scope!=='state'&&location.state==='Pennsylvania'&&/^Philadelphia,/i.test(location.name))return getPhiladelphiaDrinkingWater();
 const key=location.name+'|'+location.state;
 if(cache.has(key)&&Date.now()-cache.get(key).at<900000)return structuredClone(await cache.get(key).promise);
 const promise=discover(location);if(cache.size>150)cache.clear();cache.set(key,{at:Date.now(),promise});
 return structuredClone(await promise);
}
async function discover(location){
 const city=location.scope==='state'?location.state:location.name.split(',')[0];
 const query=city+' '+location.state+' drinking water quality report';
 const providerTask=providers(location);
 const results=await Promise.allSettled([search(query),search('"water quality report" '+city+' '+location.state),search(city+' '+location.state+' water department')]);
 const found=results.flatMap(result=>result.status==='fulfilled'?result.value:[]);
 const cityWord=words(city);const firstWord=words(city.split(' ')[0]);
 const local=item=>words(item.title+' '+new URL(item.url).hostname).includes(cityWord)||words(item.title+' '+item.url).includes(firstWord);
 let links=found.filter(item=>safeLink(item.url)&&local(item)&&/water|drinking|consumer.confidence/i.test(item.title+' '+item.url)).map(item=>({title:item.title,url:item.url,kind:waterPageKind(item.title,item.url),sourceLabel:new URL(item.url).hostname.endsWith('.gov')?'Government website':'Public website — confirm supplier'}));
 const home=found.find(item=>safeLink(item.url)&&new URL(item.url).hostname.endsWith('.gov')&&local(item));
 if(home){
  try{const page=await readPublicPage(home.url);links.push(...extractWaterLinks(page.html,page.url));}catch{}
  if(!links.length)links.push({title:city+' city website',url:home.url,kind:'City website — look for water services',sourceLabel:'Government website'});
 }
 if(!links.some(item=>item.kind==='Yearly water report')){
  const follow=links.filter(item=>new URL(item.url).hostname.endsWith('.gov')&&/water|drinking/i.test(item.url)).slice(0,2);
  const pages=await Promise.allSettled(follow.map(item=>readPublicPage(item.url)));
  for(const result of pages)if(result.status==='fulfilled')links.push(...extractWaterLinks(result.value.html,result.value.url));
 }
 links=[...new Map(links.map(item=>[item.url,item])).values()].sort((a,b)=>(a.kind==='Yearly water report'?-1:0)-(b.kind==='Yearly water report'?-1:0)).slice(0,10);
 const companyList=await providerTask;
 return {id:'water',title:'Water pollution',type:'drinking',available:links.length>0||companyList.items.length>0,current:null,averages:{},reason:'We haven’t found a water report for this place yet. Try the report searches below.',description:'These websites may help you find your city’s water reports. Check your water bill to confirm which company supplies your home.',drinking:{notice:null,annualReport:null,discovery:{city,state:location.state,links,providers:companyList.items,providerStatus:companyList.status,checkedAt:new Date().toISOString(),searchUrl:'https://www.bing.com/search?'+new URLSearchParams({q:query}),warningsUrl:'https://www.bing.com/search?'+new URLSearchParams({q:city+' '+location.state+' drinking water advisories'})}},sources:[{name:'EPA: find your water company’s report',url:'https://www.epa.gov/ccr'},...links.slice(0,3).map(item=>({name:item.title,url:item.url}))]};
}
