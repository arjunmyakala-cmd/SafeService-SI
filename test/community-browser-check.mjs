// Browser checks use a separate fixture server on 3011, never the live app.
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
const tabs = await (await fetch('http://127.0.0.1:9223/json/list')).json();
const tab = tabs.find(t => t.type === 'page');
if (!tab) throw new Error('No browser page available');
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
let id = 0; const pending = new Map(), errors = [], tiles = [], briefRequests = [], locationQueries = [];
ws.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (message.id) { const item = pending.get(message.id); pending.delete(message.id); if (item) message.error ? item.reject(new Error(message.error.message)) : item.resolve(message.result); }
  if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
  if (message.method === 'Network.requestWillBeSent' && message.params.request.url.includes('tile.openstreetmap.org')) tiles.push(message.params.request.url);
  if (message.method === 'Network.requestWillBeSent' && message.params.request.url.includes('/api/locations?')) locationQueries.push(new URL(message.params.request.url).searchParams.get('q'));
  if (message.method === 'Network.responseReceived' && message.params.response.url.endsWith('/api/brief')) briefRequests.push(message.params.requestId);
});
const send = (method, params = {}) => new Promise((resolve, reject) => { const requestId = ++id; pending.set(requestId, { resolve, reject }); ws.send(JSON.stringify({ id: requestId, method, params })); });
async function evaluate(expression) { const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text); return result.result.value; }
async function until(expression) { for (let i = 0; i < 200; i++) { if (await evaluate(expression)) return; await new Promise(resolve => setTimeout(resolve, 100)); } throw new Error('Timed out: ' + expression); }
const check = (condition, label) => { assert.ok(condition, label); console.log('PASS', label); };
await mkdir(new URL('./.artifacts/', import.meta.url), { recursive: true });
async function screenshot(name) { await evaluate('document.activeElement?.blur();scrollTo(0,0);true'); const result = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }); await writeFile(new URL(`./.artifacts/${name}.png`, import.meta.url), Buffer.from(result.data, 'base64')); }
try {
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1050, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'http://localhost:3011' });
  await until("document.querySelector('#location-input') && document.readyState==='complete'");
  await evaluate("localStorage.clear();location.reload();true"); await until("document.querySelector('#location-input') && document.readyState==='complete'");
  check(await evaluate("document.title.includes('SafeService SI') && !document.querySelector('#welcome').hidden"), 'Welcoming home screen is visible');
  check(await evaluate('document.documentElement.scrollWidth<=innerWidth'), 'Desktop home has no overflow');
  check(tiles.length === 0, 'No map tiles requested before consent');
  check(await evaluate("document.querySelectorAll('#us-state-map .us-state').length===51 && document.querySelectorAll('#us-state-map .us-state-label').length===51 && !!document.querySelector('[data-state=Alaska]') && !!document.querySelector('[data-state=Hawaii]') && document.querySelector('#us-state-picker').options.length===52"), 'Title map retains all 50 states and D.C. and displays every abbreviation');
  check(locationQueries.length===0, 'Offline national map does not trigger a location search');
  await screenshot('home-desktop');
  await evaluate("document.querySelector('#us-state-picker').value='California';document.querySelector('#us-state-picker').dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#location-input').focus();true");
  check(await evaluate("document.querySelector('#us-state-picker').value==='California' && document.querySelector('#location-input').placeholder.includes('California') && document.querySelector('#location-input')===document.activeElement && !document.querySelector('#state-filter').hidden"), 'Selecting a map state narrows the search and focuses the input');
  await evaluate("document.querySelector('#us-state-picker').value='New York';document.querySelector('#us-state-picker').dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#location-input').value='Albany';document.querySelector('#search-form').requestSubmit();true");
  await until("!!document.querySelector('[data-result]')");
  check(locationQueries.at(-1)==='Albany, New York', 'State selection adds the state to the submitted city search');
  check(await evaluate("document.querySelectorAll('[data-result]').length===1 && document.querySelector('[data-result]').textContent.includes('New York') && !document.querySelector('[data-result]').textContent.includes('Pennsylvania')"), 'State filter excludes results from other states');
  await evaluate("document.querySelector('#clear-state-filter').click();true");
  await evaluate("document.querySelector('#open-map-explorer').click();true");
  check(await evaluate("!document.querySelector('#explore-section').hidden && document.querySelector('.landing-layout').hidden && document.querySelectorAll('#geo-state-map .us-state-label').length===51"), 'Separate map explorer opens without replacing the title map');
  const nationalWidth = await evaluate("Number(document.querySelector('#geo-state-map').getAttribute('viewBox').split(' ')[2])");
  await evaluate("document.querySelector('#geo-state-map .us-state[data-state=Pennsylvania]').dispatchEvent(new MouseEvent('click',{bubbles:true}));true");
  check(await evaluate(`document.querySelector('#geo-state-picker').value==='Pennsylvania' && Number(document.querySelector('#geo-state-map').getAttribute('viewBox').split(' ')[2])<${nationalWidth} && document.querySelectorAll('#geo-city-list [data-city-id]').length>0`), 'Selecting a state zooms to its outline and displays real cities');
  await evaluate("document.querySelector('[data-map-layer=air]').click();true");
  await until("document.querySelector('#geo-data-status').textContent.includes('city-point estimates')");
  check(await evaluate("document.querySelector('#geo-map-key').textContent.includes('U.S. AQI') && document.querySelector('#geo-state-map .geo-aqi-good')!==null && document.querySelector('#geo-map-key').textContent.includes('No current estimate')"), 'Air layer uses API estimates and a key with explicit missing-data status');
  await evaluate("document.querySelector('#geo-city-search').value='Philadelphia';document.querySelector('#geo-city-search').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#geo-city-list [data-city-id]').click();true");
  await until("document.querySelectorAll('#geo-city-summary .brief-entry').length>=6 && !document.querySelector('#refresh').disabled");
  check(await evaluate("!document.querySelector('#explore-section').hidden && document.querySelector('#geo-city-summary h2').textContent==='Philadelphia' && document.querySelector('#geo-city-summary').textContent.includes('Source date')"), 'City click opens a full source-linked community summary inside the map section');
  await evaluate("document.querySelector('[data-map-layer=water]').click();true");
  check(await evaluate("document.querySelector('#geo-map-key').textContent.includes('Water information') && document.querySelector('#geo-data-status').textContent.includes('do not rate tap-water safety') && !!document.querySelector('#geo-state-map .geo-report')"), 'Water key distinguishes published information, warnings, and unknown status');
  await evaluate("document.querySelector('[data-map-layer=school]').click();true");
  check(await evaluate("document.querySelectorAll('#geo-state-map .geo-facility-marker.geo-school').length===5"), 'School layer displays the selected city’s directory locations');
  await evaluate("document.querySelector('#geo-state-map .geo-facility-marker').dispatchEvent(new MouseEvent('click',{bubbles:true}));true");
  check(await evaluate("document.querySelector('.geo-place-info').textContent.includes('Example Elementary') && !!document.querySelector('.geo-place-info a')"), 'Facility marker opens dated source information');
  await evaluate("document.querySelector('[data-map-layer=hospital]').click();true");
  check(await evaluate("document.querySelectorAll('#geo-state-map .geo-facility-marker.geo-hospital').length===1"), 'Hospital layer displays the selected city’s directory locations');
  await screenshot('explorer-desktop');
  for (const width of [320, 390, 768]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: true });
    check(await evaluate('document.documentElement.scrollWidth<=innerWidth'), `State explorer and city summary fit ${width}px screen`);
    if (width===390) await screenshot('explorer-mobile');
  }
  await evaluate("document.querySelector('#geo-open-dashboard').click();true");
  check(await evaluate("!document.querySelector('#dashboard').hidden && !document.querySelector('#brief').hidden && document.querySelector('#explore-section').hidden"), 'Full dashboard opens for the selected map city');
  await evaluate("document.querySelector('.brand').click();true"); await until("!document.querySelector('#welcome').hidden");
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1050, deviceScaleFactor: 1, mobile: false });
  check(await evaluate("document.querySelector('#us-state-picker').value==='' && document.querySelector('#state-filter').hidden && document.querySelectorAll('#us-state-map .us-state[aria-pressed=true]').length===0"), 'State selection can be cleared');
  await evaluate("document.querySelector('#us-state-picker').value='Hawaii';document.querySelector('#us-state-picker').dispatchEvent(new Event('change',{bubbles:true}));true");
  check(await evaluate("document.querySelector('[data-state=Hawaii]').getAttribute('aria-pressed')==='true' && document.querySelector('#state-filter-label').textContent==='Hawaii'"), 'State dropdown provides a phone-friendly alternative to small map shapes');
  await evaluate("document.querySelector('#clear-state-filter').click();true");
  await evaluate("document.querySelector('#location-input').value='Philadelphia';document.querySelector('#search-form').requestSubmit();true");
  await until("!!document.querySelector('[data-result]')");
  await evaluate("document.querySelector('[data-result]').click();true");
  await until("!document.querySelector('#refresh').disabled && document.querySelectorAll('#brief-content .brief-fact').length>=6");
  check(await evaluate("document.querySelector('#community-name').textContent==='Philadelphia'"), 'Search selection opens community dashboard');
  check(await evaluate("document.querySelector('#safety-content').textContent.includes('police reports') && document.querySelector('#air-content').textContent.includes('37')"), 'Official counts and air estimates render');
  check(await evaluate("document.querySelectorAll('#schools-content .list-item').length===5 && document.querySelectorAll('#healthcare-content .list-item').length===1"), 'Schools and hospitals show test provider listings');
  check(await evaluate("!document.querySelector('#brief').hidden && !document.querySelector('#topic-picker').hidden && [...document.querySelectorAll('[data-section]')].filter(s=>!s.hidden).every(s=>s.id==='brief')"), 'Overview shows the complete summary with detailed tools below');
  const briefResponse = JSON.parse((await send('Network.getResponseBody', { requestId: briefRequests.at(-1) })).body);
  const renderedFacts = await evaluate("[...document.querySelectorAll('#brief-content .brief-entry > p:first-child')].map(p=>p.textContent)");
  check(renderedFacts.length === briefResponse.facts.length && briefResponse.facts.every(f=>renderedFacts.includes(f.text)), 'Every summary fact is displayed in full with no truncation');
  check(await evaluate("document.querySelectorAll('#brief-content details').length===0 && document.querySelectorAll('#brief-content .brief-fact').length===6 && document.querySelectorAll('#brief-content .sources a').length>0"), 'All six topics and original sources are on one page without accordions');
  check(await evaluate("parseFloat(getComputedStyle(document.body).fontSize)>=18 && parseFloat(getComputedStyle(document.querySelector('#search-submit')).fontSize)>=18"), 'Body and primary button text are at least 18px');
  check(await evaluate("document.querySelector('#news-content').textContent.includes('TEST ONLY') && document.querySelector('#water-content').textContent.includes('No active water warning listed')"), 'Water notices and news use provider responses');
  check(tiles.length === 0, 'Loading provider data does not enable map tiles');
  check(await evaluate('document.documentElement.scrollWidth<=innerWidth'), 'Desktop dashboard has no overflow');
  await screenshot('dashboard-desktop');
  for (const width of [320, 390, 768]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: true });
    check(await evaluate('document.documentElement.scrollWidth<=innerWidth'), `Dashboard fits ${width}px screen`);
    check(await evaluate("!document.querySelector('#brief').hidden && [...document.querySelectorAll('#brief-content .brief-entry > p:first-child')].every(p=>p.scrollHeight<=p.clientHeight+1 && getComputedStyle(p).display!=='none')"), `Full summary stays readable without clipping at ${width}px`);
    if (width === 390) await screenshot('dashboard-mobile');
  }
  await evaluate("document.querySelector('#topic-picker [data-jump=schools]').click();true");
  check(await evaluate("!document.querySelector('#schools').hidden && document.querySelector('#safety').hidden && document.querySelector('#topic-picker').hidden"), 'Opening Schools shows one topic');
  for (const [level, name, grades] of [['middle','Example Middle','Grades 6–8'],['high','Example High','Grades 9–12'],['other','Combined School','Grades K–12'],['unknown','Level Missing','Grades not listed'],['elementary','Example Elementary','Grades K–5']]) {
    await evaluate(`document.querySelector('#school-level').value=${JSON.stringify(level)};document.querySelector('#school-level').dispatchEvent(new Event('change',{bubbles:true}));true`);
    check(await evaluate(`document.querySelectorAll('#schools-content .list-item').length===1 && document.querySelector('#schools-content').textContent.includes(${JSON.stringify(name)}) && document.querySelector('#schools-content').textContent.includes(${JSON.stringify(grades)})`), `School filter ${level} shows the right level and grades`);
  }
  for (const width of [320, 390, 768]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: true });
    check(await evaluate('document.documentElement.scrollWidth<=innerWidth'), `School picker fits ${width}px screen`);
    if (width === 390) await screenshot('schools-mobile');
  }
  await evaluate("document.querySelector('#back-overview').click();true");
  check(await evaluate("!document.querySelector('#topic-picker').hidden && !document.querySelector('#brief').hidden && [...document.querySelectorAll('[data-section]')].filter(s=>!s.hidden).every(s=>s.id==='brief')"), 'Back restores the full community summary');
  await evaluate("document.querySelector('#topic-picker [data-jump=schools]').click();true");
  await evaluate("document.querySelector('#school-level').value='all';document.querySelector('#school-level').dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#schools-content .place-extra').open=true;document.querySelector('[data-compare]').click();true"); check(await evaluate("document.querySelector('#compare-school table').rows.length===2"), 'Place comparison renders real selected values');
  await evaluate("document.querySelector('[data-map-place]').click();true"); check(tiles.length === 0, 'Show on map still requires explicit map consent');
  await evaluate("document.querySelector('#load-map').click();true"); await until("!!document.querySelector('.map-svg')");
  check(await evaluate("document.querySelectorAll('.map-marker').length>0 && document.querySelectorAll('.map-controls button').length===7"), 'Consented map shows place markers and working navigation controls');
  await evaluate("document.querySelector('#school-level').value='middle';document.querySelector('#school-level').dispatchEvent(new Event('change',{bubbles:true}));true");
  check(await evaluate("document.querySelectorAll('.map-marker').length===1 && document.querySelector('.map-marker').getAttribute('aria-label').includes('Example Middle')"), 'Map follows the selected school type');
  await evaluate("document.querySelector('[aria-label=\"Zoom in\"]').click();true");
  await evaluate("document.querySelector('#save-area').click();true"); check(await evaluate("document.querySelector('#settings-dialog').open"), 'Saving asks for storage preference first');
  await evaluate("document.querySelector('#save-consent').checked=true;document.querySelector('#settings-form').requestSubmit();document.querySelector('#save-area').click();true");
  check(await evaluate("JSON.parse(localStorage.getItem('ss-communities-v2')).length===1"), 'Consented community save persists');
  await evaluate("document.querySelector('#saved-open').click();true"); check(await evaluate("document.querySelectorAll('[data-open-saved]').length===1"), 'Saved community can be opened');
  await evaluate("document.querySelector('#saved-dialog [data-close]').click();document.querySelector('#report-open').click();document.querySelector('#concern-title').value='TEST ONLY: Public streetlight';document.querySelector('#concern-detail').value='A public streetlight beside the test library did not turn on yesterday evening.';document.querySelector('#report-consent').checked=true;document.querySelector('#report-form').requestSubmit();true");
  await until("!document.querySelector('#report-dialog').open && !!document.querySelector('[data-delete-report]')");
  check(await evaluate("document.querySelector('#reports-content').textContent.includes('Pending review · visible only to you')"), 'Community report is labeled pending and private');
  await evaluate("document.querySelector('[data-delete-report]').click();true"); await until("!document.querySelector('[data-delete-report]')"); check(await evaluate("document.querySelector('#reports-content').textContent.includes('No reviewed concerns')"), 'Owner can delete submitted concern');
  await evaluate("document.querySelector('#water-type').value='beaches';document.querySelector('#water-type').dispatchEvent(new Event('change',{bubbles:true}));true");
  await until("!document.querySelector('#water-type').disabled"); check(await evaluate("document.querySelector('#water-content').textContent.includes('No measurement available')"), 'Unconnected beach measurements stay unavailable');
  await evaluate("document.querySelector('#ai-brief').click();true"); await until("!document.querySelector('#ai-availability').textContent.includes('Checking')");
  check(await evaluate("document.querySelector('#ai-dialog').open && document.querySelector('#ai-dialog').textContent.includes('Submitted reports and saved communities are excluded')"), 'AI permission explains exactly what will be sent');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  check(await evaluate("!document.querySelector('#ai-dialog').open"), 'Escape closes dialog');
  await evaluate("document.querySelector('#settings-open').click();document.querySelector('#delete-data').click();true");
  await until("document.querySelector('#delete-status').textContent.includes('was deleted')");
  check(await evaluate("localStorage.getItem('ss-communities-v2')===null && localStorage.getItem('ss-preferences-v2')===null && document.querySelector('#dashboard').hidden"), 'Privacy deletion clears local data and resets dashboard');
  await evaluate("document.querySelector('#settings-dialog [data-close]').click();true");
  for (const width of [320, 390, 768]) { await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: true }); check(await evaluate('document.documentElement.scrollWidth<=innerWidth'), `Home fits ${width}px screen`); if (width === 390) await screenshot('home-mobile'); }
  await evaluate(`window.originalFetchForTest=window.fetch;window.fetch=async(...args)=>{const response=await window.originalFetchForTest(...args);if(String(args[0]).endsWith('/api/map-air')&&response.ok){const data=await response.json();data.items.forEach(i=>i.current={time:new Date().toISOString(),aqi:185,pm25:60});return new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}})}return response};document.querySelector('#open-map-explorer').click();true`);
  await evaluate("document.querySelector('#geo-state-picker').value='Pennsylvania';document.querySelector('#geo-state-picker').dispatchEvent(new Event('change',{bubbles:true}));true");
  await until("!!document.querySelector('#geo-state-map .geo-major')");
  check(await evaluate("document.querySelector('.geo-alerts').textContent.includes('AQI 185') && !!document.querySelector('.geo-alerts a[href*=open-meteo]') && document.querySelector('.geo-alerts').textContent.includes('not affected boundaries')"), 'Significant current model estimates get red markers, scope, source and date');
  await evaluate("document.querySelector('#geo-geography').click();true");
  await until("!!document.querySelector('.geo-terrain image')");
  check(await evaluate("!document.querySelector('.geo-terrain').hidden && document.querySelector('.geo-geography-key').textContent.includes('Rivers / lakes') && document.querySelectorAll('.geo-terrain .map-controls button').length===7"), 'Opted-in geographic map has real tile URLs, feature key and navigation controls');
  const tileBefore=await evaluate("document.querySelector('.geo-terrain image').getAttribute('href')");
  await evaluate("document.querySelector('.geo-terrain [aria-label=\"Zoom in\"]').click();true");
  check(await evaluate(`document.querySelector('.geo-terrain image').getAttribute('href')!==${JSON.stringify(tileBefore)}`), 'Geographic zoom loads a more detailed tile level');
  for(const width of [320,390,768]) { await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});check(await evaluate('document.documentElement.scrollWidth<=innerWidth'),`Geographic map and red-issue list fit ${width}px`); }
  await screenshot('geographic-mobile');
  await evaluate("document.querySelector('#geo-back-home').click();true");
  check(await evaluate("!document.querySelector('#welcome').hidden && document.querySelector('#explore-section').hidden"), 'Back to home restores the title screen');
  await evaluate("document.querySelector('#us-state-map [data-state=Hawaii]').dispatchEvent(new MouseEvent('click',{bubbles:true}));true");
  check(await evaluate("!document.querySelector('#explore-section').hidden && document.querySelector('#geo-state-picker').value==='Hawaii'"), 'Title map click opens the chosen state even after exploring another state');
  await evaluate("document.querySelector('#geo-back-home').click();document.querySelector('#us-state-map [data-state=Alaska]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));true");
  check(await evaluate("!document.querySelector('#explore-section').hidden && document.querySelector('#geo-state-picker').value==='Alaska'"), 'Title map keyboard activation opens and zooms to the chosen state');
  check(errors.length === 0, 'No uncaught browser errors: ' + errors.join('; '));
  console.log('Browser checks complete. Screenshots saved in test/.artifacts.');
} finally { ws.close(); }
