import { usStates } from './states.js';
const $ = (selector, parent = document) => parent.querySelector(selector);
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const icon = name => `<svg class="icon" aria-hidden="true"><use href="#${name}"/></svg>`;
const areaDialog = $('#area-dialog');
const infoDialog = $('#info-dialog');
const waterDialog = $('#water-dialog');
const averagesDialog = $('#averages-dialog');
const board = $('#area-dashboard');
const waterNames = { drinking: 'Drinking water', rivers: 'Rivers', lakes: 'Lakes', beaches: 'Beaches' };
let activeReport;
let activeWaterType = null;
let pendingWaterType = null;
let view = 'current';
let days = 30;
let requestVersion = 0;
let toastTimer;
let averageCategory = null;
let averageDays = 30;
const articleSummaries = new Map();

function date(value, time = false) {
  if (!value) return 'No date listed';
  const parsed = new Date(value.length === 10 ? `${value}T12:00:00Z` : value);
  if (!Number.isFinite(parsed.getTime())) return 'No date listed';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', ...(time ? { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' } : {}), timeZone: time ? 'America/New_York' : 'UTC' }).format(parsed);
}
const number = value => typeof value === 'number' && Number.isFinite(value) ? new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value) : '—';
const period = stats => stats ? `${date(stats.start)} – ${date(new Date(new Date(stats.end).getTime() - 86400000).toISOString())}` : 'No report dates yet';
const link = source => `<a href="${escapeHTML(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(source.name)} ↗</a>`;

function getSaved() {
  try { const value = JSON.parse(localStorage.getItem('safeservice-areas') || '[]'); return Array.isArray(value) ? value.filter(item => item && typeof item.area === 'string' && ['move', 'home'].includes(item.mode)).slice(0, 30) : []; } catch { return []; }
}
function refreshCount() { const count = getSaved().length; $('#saved-count').textContent = count; $('#saved-count').hidden = !count; }
function toast(message) { clearTimeout(toastTimer); $('#toast').textContent = message; $('#toast').classList.add('show'); toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 3500); }
function openInfo(html) { $('#info-content').innerHTML = html; if (!infoDialog.open) infoDialog.showModal(); }
function home() { requestVersion++; document.body.dataset.view = 'home'; board.hidden = true; $('#how-it-works').hidden = true; window.scrollTo({ top: 0, behavior: 'instant' }); }

async function api(url, options) {
  try {
    const response = await fetch(url, { ...options, signal: AbortSignal.timeout(65000) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
    return data;
  } catch (error) {
    if (error.name === 'TypeError' || error.name === 'TimeoutError' || error.name === 'SyntaxError') throw new Error('We couldn’t load the report. Check your internet connection and try again.');
    throw error;
  }
}
const post = (url, data) => api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

function openArea(mode = 'home', saved = null) {
  if (infoDialog.open) infoDialog.close();
  $('#area-content').innerHTML = `<div class="eyebrow">${icon(mode === 'move' ? 'compass' : 'home')} ALL 50 STATES</div><h2>${mode === 'move' ? 'Check before you move.' : 'What’s happening around you?'}</h2><p>Check the water, air, and police reports. Enter an area, then choose the right place from the list.</p>
    <form id="area-form"><label for="state-filter">State</label><select id="state-filter" class="state-select"><option value="">All states</option>${usStates.map(state=>`<option value="${state}">${state}</option>`).join('')}</select><label for="area-input">City, neighborhood, or ZIP code (optional if you choose a state)</label><div class="search-field">${icon('pin')}<input id="area-input" name="area" placeholder="e.g. Los Angeles, CA" minlength="2" maxlength="160" autocomplete="off" autofocus value="${escapeHTML(saved?.area || '')}"></div>
    <div class="suggestions">Try <button type="button" data-place="Staten Island, NY">Staten Island</button><button type="button" data-place="Philadelphia, PA">Philadelphia</button><button type="button" data-place="Boston, MA">Boston</button></div>
    <p class="region-note">For places across all 50 U.S. states.<br>Some places have more recent reports than others.</p><div id="location-results" aria-live="polite"></div>
    <button type="submit" class="cta ${mode === 'move' ? 'cta-orange' : 'cta-dark'}" id="search-submit">Find my area ${icon('search')}</button><p class="error-message" id="form-error" role="alert" hidden></p></form>`;
  if (!areaDialog.open) areaDialog.showModal();
  const input = $('#area-input');
  const results = $('#location-results');
  let searchVersion = 0;
  input.addEventListener('input', () => { searchVersion++; results.innerHTML = ''; $('#form-error').hidden = true; $('#search-submit').disabled = false; });
  document.querySelectorAll('[data-place]').forEach(button => button.addEventListener('click', () => { input.value = button.dataset.place; input.dispatchEvent(new Event('input')); input.focus(); }));
  $('#area-form').addEventListener('submit', async event => {
    event.preventDefault();
    const state = $('#state-filter').value;
    const query = input.value.trim() || state;
    if (query.length < 2) { $('#form-error').textContent='Choose a state or enter a city or ZIP code.'; $('#form-error').hidden=false; return; }
    const thisSearch = ++searchVersion;
    const submit = $('#search-submit');
    const error = $('#form-error');
    submit.disabled = true; error.hidden = true; results.innerHTML = '';
    submit.innerHTML = 'Finding your area… <span class="loading-icon"></span>';
    try {
      const { locations } = await api(`/api/locations?q=${encodeURIComponent(query)}&state=${encodeURIComponent(state)}`);
      if (thisSearch !== searchVersion || !input.isConnected) return;
      if (!locations.length) throw new Error('We couldn’t find that place in the United States. Try a city and state, or a ZIP code.');
      results.innerHTML = `<span class="field-label">Which place do you mean?</span>${locations.map((location, index) => `<button type="button" class="location-option" data-location="${index}">${icon('pin')}<span>${escapeHTML(location.name)}</span>${icon('arrow')}</button>`).join('')}`;
      results.querySelectorAll('[data-location]').forEach(button => button.addEventListener('click', async () => {
        const location = locations[Number(button.dataset.location)];
        results.querySelectorAll('button').forEach(item => item.disabled = true);
        button.innerHTML = `${icon('pin')}<span>Looking for the latest reports…</span><span class="loading-icon dark-spinner"></span>`;
        try { await loadReport(location, mode, saved?.waterType || pendingWaterType, true); }
        catch (failure) { if (!input.isConnected) return; error.textContent = failure.message; error.hidden = false; results.querySelectorAll('button').forEach(item => item.disabled = false); button.innerHTML = `${icon('pin')}<span>${escapeHTML(location.name)}</span>${icon('arrow')}`; }
      }));
      results.querySelector('button').focus();
    } catch (failure) { if (thisSearch === searchVersion && input.isConnected) { error.textContent = failure.message; error.hidden = false; } }
    finally { if (thisSearch === searchVersion && submit.isConnected) { submit.disabled = false; submit.innerHTML = `Search again ${icon('search')}`; } }
  });
}

async function loadReport(location, mode, waterType = null, reset = false) {
  const version = ++requestVersion;
  const data = await post('/api/area', { location, mode, waterType });
  if (version !== requestVersion || (reset && !areaDialog.open)) return;
  activeReport = data; activeWaterType = waterType; pendingWaterType = null;
  if (reset) { view = 'current'; days = 30; }
  areaDialog.close();
  document.body.dataset.view = 'dashboard';
  board.hidden = false;
  renderBoard();
  if (reset) { board.focus(); window.scrollTo({ top: 0, behavior: 'instant' }); }
}

function openWater(afterSelection = null) {
  $('#water-content').innerHTML = `<div class="eyebrow">${icon('water')} WATER POLLUTION</div><h2>Which water do you want to check?</h2><p>Choose one below. Drinking water and outdoor water have different reports.</p><div class="water-options">${Object.entries(waterNames).map(([key, label]) => `<button class="water-option" data-water="${key}" type="button">${icon('water')}<span><strong>${label}</strong><small>${({ drinking: 'Water from your tap', rivers: 'Water in nearby rivers', lakes: 'Water in nearby lakes', beaches: 'Water where people swim' })[key]}</small></span>${icon('arrow')}</button>`).join('')}</div><p class="form-note">We show who made each report and when.</p>`;
  waterDialog.showModal();
  $('#water-content').querySelectorAll('[data-water]').forEach(button => button.addEventListener('click', async () => {
    const type = button.dataset.water;
    waterDialog.close();
    if (!activeReport || document.body.dataset.view !== 'dashboard') { pendingWaterType = type; openArea('home'); return; }
    await reloadReport(type);
    if (typeof afterSelection === 'function' && activeWaterType === type) afterSelection();
  }));
}

function averageAction(category) {
  return `<button class="section-average-button" data-average="${category.id}">See area averages ${icon('arrow')}</button>${publicReports(category)}`;
}

function articleSummaryPanel(category) {
  if(!['water','crime'].includes(category.id)||!category.reports.items.length)return '';
  const name=category.id==='crime'?'Crime':'Water';
  return '<section class="water-summary" aria-live="polite"><h4>'+name+' reports, in a few words</h4><div id="'+category.id+'-short-summary"><p>Opening the linked articles and reading what they say...</p></div></section>';
}

function publicReports(category) {
  const reports = category.reports;
  if(!reports) return '';
  return `<section class="public-reports">${articleSummaryPanel(category)}<h4>Local reports and news</h4><p class="news-label">From news and public websites. These reports are not checked against official records and may cover nearby places.</p>${reports.items.slice(0,5).map(item=>`<article class="news-item"><a href="${escapeHTML(item.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(item.title)}</a><p>${escapeHTML(item.publisher)} · ${date(item.publishedAt)}</p><span>News report · not independently verified</span></article>`).join('') || `<p>${reports.reached ? 'We didn’t find matching news reports in this search.' : 'We couldn’t load news results right now.'} You can search more websites below.</p>`}<a class="news-search" href="${escapeHTML(reports.searchUrl)}" target="_blank" rel="noopener noreferrer">Search more news ↗</a><a class="news-search" href="${escapeHTML(reports.webUrl)}" target="_blank" rel="noopener noreferrer">Search all public websites ↗</a><p class="news-label">News stories are not pollution test results or confirmed police counts.</p></section>`;
}

async function loadArticleSummary(report, category) {
  const cacheKey=report.reportId+':'+category;
  const target=$('#'+category+'-short-summary');if(!target)return;
  if(!articleSummaries.has(cacheKey)){
    if(articleSummaries.size>25)articleSummaries.clear();
    const task=post('/api/'+category+'-summary',{reportId:report.reportId});
    articleSummaries.set(cacheKey,task);
  }
  try{
    const data=await articleSummaries.get(cacheKey);
    if(!target.isConnected||activeReport.reportId!==report.reportId)return;
    target.innerHTML=`<p>${escapeHTML(data.summary)}</p><p class="news-label">${data.ai?(category==='crime'?'Combined from the pages we could read. News reports are not confirmed crime counts.':'Combined from the pages we could read. Claims come from those reports, not a new water test.'):'AI summary unavailable. We never replace it with copied article excerpts.'}</p><details><summary>Sources checked (${data.sources.length} read, ${data.failed.length} not read)</summary>${[...data.sources,...data.failed].sort((a,b)=>a.id-b.id).map(item=>`<p><a href="${escapeHTML(item.url)}" target="_blank" rel="noopener noreferrer">[${item.id}] ${escapeHTML(item.publisher)} — ${escapeHTML(item.title)}</a><br>${escapeHTML(item.status)} · ${date(item.publishedAt)}</p>`).join('')}</details>`;
  }catch{if(target.isConnected)target.textContent='We couldn’t read the articles right now. Choose Check again to try a new search.';articleSummaries.delete(cacheKey);}
}

function openCategoryAverages(id, periodDays = days) {
  averageCategory = id;
  averageDays = periodDays;
  renderCategoryAverages();
  if (!averagesDialog.open) averagesDialog.showModal();
}

function renderCategoryAverages() {
  const category = activeReport.categories.find(item => item.id === averageCategory);
  if (!category) return;
  const stats = category.averages?.[averageDays];
  const air = category.id === 'air';
  const water = category.id === 'water';
  const choosingWater = water && !activeWaterType;
  const value = air ? stats?.pm25?.value : stats?.value;
  const hasValue = typeof value === 'number' && Number.isFinite(value);
  const sources = category.sources || (category.source ? [category.source] : []);
  let scope = 'Your selected area.';
  let label = '';
  let unit = '';
  let count = '';
  if (air) {
    scope = activeReport.location.scope==='state' ? 'Air estimates near the state’s center. This is not an average for the whole state.' : 'Air estimates for the area around your selected place.';
    label = 'Average tiny particles in the air (PM2.5)'; unit = 'µg/m³';
    if (stats) count = `${stats.pm25.samples} of ${stats.expectedSamples} hourly air estimates were available.`;
  } else if (water) {
    scope = category.station ? `Water tests at ${category.station}, about ${number(category.distance / 1.609344)} miles from your selected place. This is one testing station, not every water source in the area.` : activeWaterType ? `${waterNames[activeWaterType]} in your selected area.` : 'Choose which kind of water you want to check.';
    label = 'Average water cloudiness'; unit = category.unit || '';
    if (stats) count = `${stats.samples} of ${stats.expectedSamples} days had water test results.`;
  } else {
    scope = 'Police reports within about 1.2 miles (2 km) of your selected place. Only reports from the police department shown below are counted.';
    label = 'Average police reports per day'; unit = 'reports a day';
    if (stats?.total != null) count = `${number(stats.total)} police reports over ${averageDays} days.`;
  }
  let missing = `We don’t have a ${averageDays}-day average for this area yet. You can try a different time period or check the official reports below.`;
  if (choosingWater) missing = 'Choose drinking water, rivers, lakes, or beaches first. Then we can show any averages we have.';
  else if (water && activeWaterType === 'drinking') missing = `We don’t have daily drinking-water tests to work out a ${averageDays}-day average. You can check the yearly water report below.`;
  else if (water && activeWaterType === 'beaches') missing = 'We don’t have beach test averages here yet. You can check the official beach reports below.';
  const annual = category.drinking?.annualReport;
  $('#averages-content').innerHTML = `<div class="eyebrow">${icon(water ? 'water' : air ? 'air' : 'shield')} AREA AVERAGES</div><h2>${escapeHTML(category.title)} averages</h2><p class="average-place">${escapeHTML(activeReport.location.name)}</p><p class="average-scope">${escapeHTML(scope)}</p><span class="field-label" id="average-period-label">How far back?</span><div class="average-periods" role="group" aria-labelledby="average-period-label">${[7, 30, 90].map(periodDays => `<button data-average-days="${periodDays}" aria-pressed="${periodDays === averageDays}">${periodDays} days</button>`).join('')}</div><section class="average-result" aria-live="polite">${hasValue ? `<div class="metric-value">${number(value)} <span>${escapeHTML(unit)}</span></div><div class="metric-label">${label}</div><p class="average-dates">${escapeHTML(period(stats))}</p><p class="average-count">${escapeHTML(count)}</p>${air && stats?.aqi ? `<p class="average-count">Average air quality score (AQI): ${number(stats.aqi.value)}</p>` : ''}` : `<h3>We don’t have an average yet.</h3><p>${escapeHTML(missing)}</p>${stats?.start && stats?.end ? `<p class="average-dates">Dates checked: ${escapeHTML(period(stats))}</p>` : ''}`}</section>${choosingWater ? `<button class="cta cta-dark" id="average-choose-water">Choose water ${icon('arrow')}</button>` : ''}${annual ? `<div class="yearly-report"><strong>${annual.year} yearly water report</strong><p>This report covers Philadelphia Water Department’s water supply for ${annual.year}.</p><a href="${escapeHTML(annual.url)}" target="_blank" rel="noopener noreferrer">Read the yearly report ↗</a></div>` : ''}<p class="average-note">An average describes reports over time. It does not tell you what is happening right now. Check the dates and area above.</p><div class="metric-sources">${sources.map(link).join('')}</div>`;
  $('#averages-content').querySelectorAll('[data-average-days]').forEach(button => button.addEventListener('click', () => {
    averageDays = Number(button.dataset.averageDays);
    renderCategoryAverages();
    $(`[data-average-days="${averageDays}"]`).focus();
  }));
  $('#average-choose-water')?.addEventListener('click', () => {
    const chosenDays = averageDays;
    averagesDialog.close();
    openWater(() => openCategoryAverages('water', chosenDays));
  });
}

function waterCardHeading() {
  return `<div class="metric-card-heading">${icon('water')}<h3><button class="water-title-button" id="water-title">Water pollution</button></h3><button class="change-water" id="change-water">${activeWaterType ? 'Change' : 'Choose water'} ↗</button></div>`;
}

function drinkingWaterCard(category) {
  if(category.drinking.discovery)return cityDrinkingWaterCard(category);
  const { notice, annualReport } = category.drinking;
  const average = view === 'averages';
  const heading = average ? `No ${days}-day average yet` : notice?.title || 'No recent water update';
  const summary = average ? 'We don’t have daily tap-water test results to work out this average. You can read the water department’s yearly report below.' : notice?.summary || 'We couldn’t check the latest water warning. Please open the water department’s notice page.';
  return `<article class="metric-card water-metric drinking-water-card">${waterCardHeading()}<span class="data-badge ${notice?.status === 'warning' ? 'warning-badge' : ''}">Water department report</span><div class="water-type-label">Drinking water · Philadelphia</div><h4 class="report-headline">${escapeHTML(heading)}</h4><p class="report-summary">${escapeHTML(summary)}</p>${averageAction(category)}${!average && notice ? `<div class="metric-time">Checked ${date(notice.checkedAt, true)}<br>Notice page updated ${date(notice.updatedAt)}</div>` : ''}<a class="report-action" href="https://water.phila.gov/notice/" target="_blank" rel="noopener noreferrer">Check water warnings ${icon('arrow')}</a>${annualReport ? `<div class="yearly-report"><strong>${annualReport.year} yearly water report</strong><p>Test results from ${annualReport.year}. Published ${date(annualReport.publishedAt)}.</p><a href="${escapeHTML(annualReport.url)}" target="_blank" rel="noopener noreferrer">Read the yearly report ↗</a></div>` : '<p class="missing-reason">We couldn’t find the yearly report. You can check the water department’s website below.</p>'}<p class="metric-detail">For homes served by Philadelphia Water Department. This is not a test of your own tap water.</p><div class="metric-sources">${category.sources.map(link).join('')}</div><button class="water-detail-button" id="water-details">Check a different kind of water ${icon('arrow')}</button></article>`;
}

function cityDrinkingWaterCard(category){
 const info=category.drinking.discovery;
 return `<article class="metric-card water-metric drinking-water-card">${waterCardHeading()}<span class="data-badge">City water report search</span><div class="water-type-label">Drinking water · ${escapeHTML(info.city)}</div><h4 class="report-headline">Find your local water reports</h4><p class="report-summary">We looked for water websites and reports for ${escapeHTML(info.city)}, ${escapeHTML(info.state)}. Check your water bill to confirm the company that serves your home.</p>${averageAction(category)}${info.providers.length?`<section class="yearly-report"><strong>Water companies listed by the EPA</strong>${info.providers.map(item=>`<p>${escapeHTML(item.name)} · ${escapeHTML(item.id)}</p>`).join('')}</section>`:''}<section class="city-water-links"><h4>Water websites we found</h4>${info.links.map(item=>`<article class="news-item"><span>${escapeHTML(item.kind)}</span><br><a href="${escapeHTML(item.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(item.title)}</a><p>${escapeHTML(item.sourceLabel)}</p></article>`).join('')||'<p>We haven’t found a clear water report link yet. Try the searches below.</p>'}</section><a class="report-action" href="${escapeHTML(info.searchUrl)}" target="_blank" rel="noopener noreferrer">Find yearly water reports ${icon('arrow')}</a><a class="report-action" href="${escapeHTML(info.warningsUrl)}" target="_blank" rel="noopener noreferrer">Look for water warnings ${icon('arrow')}</a><p class="metric-detail">Finding a website does not confirm which company supplies your home or whether a warning is active. Check the report’s date and affected area.</p><div class="metric-time">Search checked ${date(info.checkedAt,true)}</div><div class="metric-sources">${category.sources.slice(0,1).map(link).join('')}</div><button class="water-detail-button" id="water-details">Check a different kind of water ${icon('arrow')}</button></article>`;
}

function metricCard(category) {
  if (category.id === 'water' && category.drinking) return drinkingWaterCard(category);
  const average = view === 'averages';
  const stats = category.averages?.[days];
  const current = category.current;
  let value = null, unit = '', label = '', secondary = '', timing = '', detail = '';
  if (category.id === 'air') {
    value = average ? stats?.pm25?.value : current?.pm25;
    unit = 'µg/m³'; label = average ? 'Average tiny particles in the air (PM2.5)' : 'Tiny particles in the air (PM2.5)';
    secondary = `Air quality score (AQI): ${number(average ? stats?.aqi?.value : current?.aqi)}`;
    timing = average ? period(stats) : `Air estimate for ${date(current?.time, true)}`;
    detail = `${average && stats ? `Based on ${stats.pm25.samples} of ${stats.expectedSamples} hourly air estimates. Today is not included.` : category.description} AQI is an air pollution score. Higher numbers mean more air pollution.`;
  } else if (category.id === 'water') {
    value = average ? stats?.value : current?.value;
    unit = category.unit || ''; label = average ? 'Average water cloudiness' : category.metric || 'Choose a water type';
    secondary = category.station ? `${category.station} · about ${number(category.distance / 1.609344)} miles away` : '';
    timing = average ? period(stats) : current ? `Test taken ${date(current.time, true)}` : 'No test date listed';
    detail = average && stats ? `${stats.samples} of ${stats.expectedSamples} days had test results. ${category.description || ''}` : category.description;
  } else {
    value = average ? stats?.value : current?.value;
    unit = average ? 'reports a day' : 'reports'; label = average ? 'Average police reports per day' : 'Reports on the latest day we have';
    secondary = average && stats?.total != null ? `${number(stats.total)} reports over ${days} days · within about 1.2 miles` : 'Reports from the local police · within about 1.2 miles';
    timing = average ? period(stats) : category.latestDate ? `Latest police report: ${date(category.latestDate)}` : 'No report date listed';
    detail = category.description;
  }
  const hasValue = typeof value === 'number' && Number.isFinite(value);
  const chooseWater = category.id === 'water' && !activeWaterType;
  const status = chooseWater ? 'Choose water first' : !category.available ? category.reports?.items.length ? 'Local news found' : 'No official numbers yet' : category.current?.stale ? 'Older report' : category.id === 'air' ? 'Estimated air levels' : category.id === 'crime' ? 'Police reports' : 'Water test result';
  const emptyReason = chooseWater ? 'Choose drinking water, rivers, lakes, or beaches below.' : category.id === 'crime' && category.stale && !average ? 'Our latest police reports are older. Choose Averages to look at past reports.' : category.available && !hasValue ? `We don’t have ${average ? `an average for these ${days} days` : 'a recent report'} for this area.` : category.reason;
  const sources = category.sources || (category.source ? [category.source] : []);
  return `<article class="metric-card ${category.id}-metric">${category.id === 'water' ? waterCardHeading() : `<div class="metric-card-heading">${icon(category.id === 'crime' ? 'shield' : category.id)}<h3>${category.title}</h3></div>`}<span class="data-badge">${status}</span>${category.id === 'water' ? `<div class="water-type-label">${activeWaterType ? escapeHTML(waterNames[activeWaterType]) : 'Drinking · Rivers · Lakes · Beaches'}</div>` : ''}${hasValue ? `<div class="metric-value">${number(value)} <span>${escapeHTML(unit)}</span></div><div class="metric-label">${label}</div>` : `<h4 class="report-headline">${chooseWater ? 'Which water?' : category.reports?.items.length ? 'Local reports found' : 'No recent report'}</h4><p class="missing-reason">${escapeHTML(emptyReason)}</p>`}${averageAction(category)}${secondary && category.available ? `<p class="metric-secondary">${escapeHTML(secondary)}</p>` : ''}<div class="metric-time">${escapeHTML(timing)}</div>${detail && category.available ? `<p class="metric-detail">${escapeHTML(detail)}</p>` : ''}<div class="metric-sources">${sources.map(link).join('')}</div>${category.id === 'water' ? `<button class="water-detail-button" id="water-details">${activeWaterType ? 'Change water type' : 'Choose water type'} ${icon('arrow')}</button>` : ''}</article>`;
}

function renderBoard() {
  const report = activeReport;
  board.innerHTML = `<div class="board-back-row"><button class="text-button" id="back-home">← All areas</button><span>ALL 50 STATES · ${report.mode === 'move' ? 'BEFORE YOU MOVE' : 'AROUND HOME'}</span></div><div class="board-heading"><div><div class="eyebrow">${icon('pin')} YOUR AREA, IN FOCUS</div><h1>${escapeHTML(report.location.name)}</h1><p>Water pollution, air pollution, and reported crime — with the source behind each result.</p></div><button class="outline-button" id="save-area">${icon('bookmark')} Save area</button></div>
    <div class="board-toolbar"><div class="view-toggle" role="group" aria-label="Reports or averages"><button id="current-view" aria-pressed="${view === 'current'}">Latest reports</button><button id="averages-view" aria-pressed="${view === 'averages'}">Averages</button></div><div class="period-picker" ${view === 'averages' ? '' : 'hidden'}><label for="average-days">Show the average for</label><select id="average-days"><option value="7" ${days === 7 ? 'selected' : ''}>7 days</option><option value="30" ${days === 30 ? 'selected' : ''}>30 days</option><option value="90" ${days === 90 ? 'selected' : ''}>90 days</option></select></div><button class="text-button refresh-button" id="refresh-area">Check again ↻</button></div>
    <p class="coverage-note">${report.location.scope==='state'?'State search: news covers the state. Air estimates and nearby water tests are near the state’s center, not a statewide average. Search a city for local results. ':''}${view === 'averages' ? 'An average shows the usual level over time. Check the dates under each result. Some reports may be missing.' : 'These are the newest reports we could find. Some may be older, so check the dates below.'}</p>
    <div class="metric-grid">${report.categories.map(metricCard).join('')}</div><div class="board-status" id="board-status" role="status">Last checked ${date(report.fetchedAt, true)}. Each report has its own date.</div>
    <section class="evidence-panel"><div><span class="eyebrow">HELP UNDERSTANDING YOUR RESULTS</span><h2>What do these results mean?</h2><p>We use reports from trusted groups. You can ask AI to explain them in simple words.</p></div><button class="outline-button" id="explain-button">${icon('spark')} Explain in simple words</button><div id="explanation" aria-live="polite"></div></section><button class="text-button sources-button" id="coverage-button">Where do these reports come from? ↗</button>`;
  $('#back-home').addEventListener('click', home);
  $('#save-area').addEventListener('click', saveArea);
  $('#current-view').addEventListener('click', () => { view = 'current'; renderBoard(); $('#current-view').focus(); });
  $('#averages-view').addEventListener('click', () => { view = 'averages'; renderBoard(); $('#averages-view').focus(); });
  $('#average-days').addEventListener('change', event => { days = Number(event.target.value); renderBoard(); $('#average-days').focus(); });
  $('#change-water').addEventListener('click', openWater);
  $('#water-title').addEventListener('click', openWater);
  $('#water-details').addEventListener('click', openWater);
  board.querySelectorAll('[data-average]').forEach(button => button.addEventListener('click', () => openCategoryAverages(button.dataset.average)));
  loadArticleSummary(report,'water');
  loadArticleSummary(report,'crime');
  $('#refresh-area').addEventListener('click', () => reloadReport(activeWaterType));
  $('#coverage-button').addEventListener('click', showSources);
  $('#explain-button').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true; button.textContent = 'Preparing an explanation…';
    const reportId = report.reportId;
    try {
      const data = await post('/api/explain', { reportId });
      if (activeReport.reportId !== reportId || !button.isConnected) return;
      $('#explanation').innerHTML = `<p class="explanation-label">${data.ai ? 'AI helped write this explanation. You can check the original reports above.' : 'AI isn’t available right now. Here is a short explanation from the reports.'}</p>${data.sections.map(section => `<div><h3>${escapeHTML(section.title)}</h3><p>${escapeHTML(section.body)}</p></div>`).join('')}`;
    } catch (failure) { if (button.isConnected) $('#explanation').textContent = failure.message; }
    finally { if (button.isConnected) { button.disabled = false; button.innerHTML = `${icon('spark')} Explain in simple words`; } }
  });
}

async function reloadReport(type) {
  const location = activeReport.location;
  const mode = activeReport.mode;
  $('#board-status').textContent = 'Looking for newer reports…';
  board.querySelectorAll('button,select').forEach(button => button.disabled = true);
  try { await loadReport(location, mode, type); }
  catch (failure) { if (document.body.dataset.view === 'dashboard') { $('#board-status').textContent = `${failure.message} You’re still seeing the earlier reports.`; board.querySelectorAll('button,select').forEach(button => button.disabled = false); } }
}

function saveArea() {
  const saved = getSaved();
  const entry = { area: activeReport.location.name, location: activeReport.location, mode: activeReport.mode, waterType: activeWaterType };
  const existing = saved.findIndex(item => item.area === entry.area && item.mode === entry.mode);
  if (existing >= 0) saved.splice(existing, 1);
  saved.unshift(entry);
  try { localStorage.setItem('safeservice-areas', JSON.stringify(saved.slice(0, 30))); refreshCount(); toast('Area saved on this device.'); } catch { toast('Your browser could not save this area.'); }
}

function showSaved() {
  const saved = getSaved();
  openInfo(`<div class="eyebrow">${icon('bookmark')} SAVED AREAS</div><h2>Keep your area close.</h2><p>Saved on this device. Reopen an area to check its latest available data.</p>${saved.length ? saved.map((entry, index) => `<div class="saved-entry">${icon('pin')}<button data-open="${index}"><strong>${escapeHTML(entry.area)}</strong><span>${entry.mode === 'move' ? 'Before you move' : 'Around home'} · Water, air & crime</span></button><button class="remove-saved" data-remove="${index}" aria-label="Remove ${escapeHTML(entry.area)}">Remove</button></div>`).join('') : `<div class="empty-state">${icon('pin')}<p>No saved areas yet. Check an area, then save it here.</p><button class="cta cta-orange" id="start-exploring">Check an area ${icon('arrow')}</button></div>`}`);
  $('#info-content').querySelectorAll('[data-open]').forEach(button => button.addEventListener('click', () => openArea(saved[Number(button.dataset.open)].mode, saved[Number(button.dataset.open)])));
  $('#info-content').querySelectorAll('[data-remove]').forEach(button => button.addEventListener('click', () => { saved.splice(Number(button.dataset.remove), 1); try { localStorage.setItem('safeservice-areas', JSON.stringify(saved)); refreshCount(); showSaved(); } catch { toast('Your browser could not update saved areas.'); } }));
  $('#start-exploring')?.addEventListener('click', () => openArea('home'));
}

function showSources() {
  openInfo(`<div class="eyebrow">${icon('shield')} OUR REPORTS</div><h2>Where does the information come from?</h2><p>Search all 50 U.S. states, plus Washington, D.C. We also search local news and public websites for water and crime reports. These sources vary in reliability. Check each publisher and date. Official number feeds vary by place.</p><ul class="info-list"><li><strong>Air:</strong> ${link({ name: 'Open-Meteo', url: 'https://open-meteo.com/en/docs/air-quality-api' })} uses ${link({ name: 'Copernicus CAMS', url: 'https://atmosphere.copernicus.eu/' })} to estimate air pollution in the wider area. It is not a test of your exact street. Averages use hourly estimates from past days.</li><li><strong>Rivers and lakes:</strong> ${link({ name: 'USGS, a U.S. science agency', url: 'https://waterdata.usgs.gov/' })} tests water at nearby stations. We look within about 19 miles (30 km). Cloudiness is one test; it does not tell us about every germ or chemical.</li><li><strong>Philadelphia drinking water:</strong> ${link({ name: 'Philadelphia Water Department', url: 'https://water.phila.gov/notice/' })} provides its current water notice and a ${link({ name: 'yearly water report', url: 'https://water.phila.gov/quality/' })}. These apply to its water supply, not the water tested at your own tap. We don’t have 7-, 30-, or 90-day tap-water averages.</li><li><strong>Drinking water in other places:</strong> Use the ${link({ name: 'EPA water report finder', url: 'https://www.epa.gov/ccr' })} to find your water company. We don’t have those reports inside the app yet.</li><li><strong>Beaches:</strong> We link to ${link({ name: 'EPA beach information', url: 'https://www.epa.gov/beaches' })} and ${link({ name: 'New York beach warnings', url: 'https://beachadvisory.health.ny.gov/' })}. Open these websites for the latest reports. We don’t have beach test numbers inside the app yet.</li><li><strong>Crime:</strong> We use ${link({ name: 'New York City police reports', url: 'https://data.cityofnewyork.us/Public-Safety/NYPD-Complaint-Data-Current-Year-To-Date-/5uac-w243' })} and ${link({ name: 'Philadelphia police reports', url: 'https://data.phila.gov/visualizations/crime-incidents' })} within about 1.2 miles (2 km) of your chosen spot. Other cities are not added yet. Police reports can arrive late, so their averages may cover older dates.</li></ul><p>“No recent report” means we don’t have the information. It does not mean the water is clean or that no crime happened.</p><p>AI only explains these reports. It does not make up the test results or police counts. If you ask for an explanation, we send the report to Google’s Gemini AI. Saved places stay in this browser.</p>`);
}

document.querySelectorAll('[data-mode]').forEach(button => button.addEventListener('click', () => openArea(button.dataset.mode)));
document.querySelectorAll('[data-category]').forEach(button => button.addEventListener('click', () => button.dataset.category === 'water' ? openWater() : openArea('home')));
document.querySelectorAll('dialog').forEach(dialog => {
  $('.close-button', dialog).addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => { if (event.target === dialog) { const rect = dialog.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close(); } });
});
$('.brand').addEventListener('click', event => { event.preventDefault(); home(); });
$('.nav-link.active').addEventListener('click', event => { event.preventDefault(); home(); });
$('#saved-button').addEventListener('click', showSaved);
$('#about-button').addEventListener('click', showSources);
$('#ai-button').addEventListener('click', showSources);
$('#how-button').addEventListener('click', () => { const section = $('#how-it-works'); section.hidden = false; section.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' }); });
$('#year').textContent = new Date().getFullYear();
refreshCount();
