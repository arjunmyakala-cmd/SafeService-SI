<!-- Current summary behavior: AI synthesis only; no excerpt fallback. -->
# SafeService SI

Nationwide drinking-water lookup now runs for any searched city or state. `city-water.js` searches for local water pages, follows water links on matching government websites, and looks for yearly reports and notice pages. It also queries EPA ECHO for possible local public water systems, with a clear fallback when EPA is throttled or unavailable. Discovered companies are candidates, not proof of the user’s supplier; the UI asks users to check their water bill. Government links and other public links are labeled separately. Discovery never guesses a current all-clear warning status or invents daily water readings. Philadelphia keeps its specific notice-page adapter. Other cities get report and warning searches, discovered pages, provider candidates where available, and the existing article summaries. Results are cached for 15 minutes. This is a nationwide lookup workflow, not a guarantee that every city publishes accessible reports.

Crime summaries use the same article reader, source citations, unread-page tracking, and AI-only summary behavior as water summaries. The two categories have separate server and browser caches. Crime prompts preserve dates and locations, distinguish allegations/arrests/charges/convictions, and never infer crime counts from the number of articles. Both sections summarize automatically after an area loads.

Water report summaries: after search, the app automatically requests a short summary for the server-stored report. It opens every discovered water article (up to eight), extracts page paragraphs, and sends readable text to Gemini with source IDs. Summaries cite only readable pages; failed, blocked, oversized, and unreadable pages are listed separately. When AI is unavailable, the app shows an unavailable message and source links. It never replaces an AI summary with article excerpts. Article requests use public DNS/IP checks, pinned DNS results, redirect checks, size/time limits, and no paywall bypass. Only server-stored links are accepted by the summary endpoint.

Nationwide update: search all 50 U.S. states and Washington, D.C., by state, city, or ZIP code. State-only search points come from the U.S. Census Bureau’s 2025 Gazetteer (https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/2025_Gaz_state_national.zip). For state searches, news is statewide but point-based air estimates and nearby water monitors are explicitly labeled as near the state center, not statewide averages.

Water and crime sections also search Bing News RSS, with Google News RSS as fallback, for local public reports. Results show headline, publisher, date, article link, and an unverified-news label. Results may concern nearby places or older events; they are not official measurements or confirmed police counts. Links allow broader news and web searches even when no feed results load. No claim of complete coverage is made. News never supplies numeric averages. Queries are cached for five minutes. Official connectors described below retain their existing geographic limits; the former Northeast-only search restriction no longer applies.

Water pollution, air pollution, and reported crime in the U.S. Northeast. Two entry points support checking a possible move or your current area. Node.js 22+, no npm dependencies or build step.

Desktop and laptop computers only. Phones, tablets (including iPad desktop mode), TVs, and consoles see a desktop-only notice instead of the app. Unsupported devices do not initialize the app or request data. API routes also reject identifiable mobile and tablet browsers. Device detection is a compatibility restriction, not authentication: a client can spoof browser headers. Computer eligibility does not depend on viewport width; smaller computer windows keep the desktop layout and can scroll horizontally. Windows touchscreen computers remain supported.

## Run

```powershell
npm.cmd start
```

Open http://localhost:3000. Internet access is required for location searches and provider data. `npm.cmd run dev` watches the server. `npm.cmd run check` checks syntax. `npm.cmd test` verifies averaging, missing data, and stale reports.

## Scope and data

The Northeast means CT, ME, MA, NH, RI, VT, NJ, NY, and PA. Confirm a geocoded location before requesting data. Coverage varies by category; the UI identifies unavailable sources rather than generating values.

| Category | Source and current coverage | Averages |
| --- | --- | --- |
| Air pollution | [Open-Meteo](https://open-meteo.com/en/docs/air-quality-api), using [Copernicus CAMS](https://atmosphere.copernicus.eu/) regional model estimates. PM2.5, PM10, and U.S. AQI. Not street-level sensor observations. | Available hourly model estimates over the last 7, 30, or 90 completed UTC days. Missing and future values excluded. Counts of available samples shown. |
| Rivers / lakes | [USGS Water Data](https://api.waterdata.usgs.gov/docs/ogcapi/). Nearest matching stream/lake turbidity station within 30 km where available. Station, distance, unit, and measurement time shown. | Mean of available published daily means for a single station/series/unit; when no daily product exists, daily sample means from the same continuous sensor series are used. Bounded archive pagination, sample coverage and method shown. No imputation. |
| Drinking water | Philadelphia uses [Philadelphia Water Department’s current notice page](https://water.phila.gov/notice/) and discovers its latest [yearly report](https://water.phila.gov/quality/) through its official WordPress API. Shows the notice’s update date and the time it was checked. Other places link to the [EPA report finder](https://www.epa.gov/ccr). | No 7-, 30-, or 90-day tap-water averages are invented from yearly reports. The app explains this and links directly to the yearly results. |
| Beaches | [NY Department of Health](https://beachadvisory.health.ny.gov/) for New York; [EPA beach resources](https://www.epa.gov/beaches) elsewhere. | Numeric readings and averages are not imported yet. The app links to official advisory resources. |
| Crime | [NYPD quarterly complaint data](https://data.cityofnewyork.us/Public-Safety/NYPD-Complaint-Data-Current-Year-To-Date-/5uac-w243) and [Philadelphia Police / City Open Data](https://data.phila.gov/visualizations/crime-incidents). Reports within 2 km of the selected point, limited to that agency’s jurisdiction. Other Northeast cities are not connected yet. | Published reports per day for 7, 30, or 90 completed reporting days before the source’s latest report date. Windows are source-relative and explicitly dated; insufficient history stays unavailable. Not a population-adjusted rate. |

Click Water pollution to choose **Drinking water, Rivers, Lakes, or Beaches**. Latest available is the default; Overall averages is optional. Each category preserves its own dates and units. No combined safety or pollution score is calculated.

Every water, air, and crime section includes **See area averages**, whether or not it has a recent report. This opens that category’s own 7-, 30-, or 90-day view while keeping the latest-report screen unchanged. The view names the area or testing station, reporting dates, source, and available sample count. Older crime averages can be viewed even when no current count is available. If no average exists, the option still works and explains what is missing, with official report links (including Philadelphia’s yearly drinking-water report). It never substitutes another location’s figures or invents zero values.

The interface uses short, everyday wording such as “Latest reports,” “Water cloudiness,” and “No recent report.” Missing reports are never described as an all-clear result. Philadelphia’s “no active water warning listed” status is used only when the first heading on its live official notice page explicitly says no advisory is in effect; old notices further down the page are ignored. If the lookup fails, the status stays unknown. For homes served by that department only, not a test of the user’s own tap.

Turbidity is a cloudiness indicator, not a complete contamination test or a declaration of drinking/swimming suitability. Police reports may lag or be revised and do not establish crimes happening live. Older source dates are marked; missing data never implies clean water or no crime.

## Optional AI explanations

Copy `.env.example` to `.env`, set `GEMINI_API_KEY`, and restart. The default `gemini-4-hydrogen` was listed on [Google’s free API tier](https://aistudio.google.com/docs/pricing#gemini-4-hydrogen) when checked December 4, 2026. Free limits, eligibility, and availability can change. `GEMINI_MODEL` overrides the model; a paid model or billing configuration can incur charges.

Gemini does not supply measurements or incident counts. Only after the user clicks Explain does the server send a server-stored provider report to Gemini. If AI is unavailable, deterministic source notes appear. Free-tier prompts may be used by Google to improve products. API keys remain server-side.

An optional free `USGS_API_KEY` from https://api.waterdata.usgs.gov/signup raises USGS rate limits. Open-Meteo’s public endpoint is intended for noncommercial use; review its terms before commercial deployment.

Saved areas stay in browser local storage. This server binds to localhost and is intended as a local preview; add authentication and deployment-appropriate controls before publicly exposing it. Fonts load from Google Fonts with local fallbacks. Illustrations are inline SVG.
