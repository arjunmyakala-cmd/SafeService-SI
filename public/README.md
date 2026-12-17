# SafeService SI — family community research prototype

Responsive local application for researching a U.S. community before a move. This version replaces the former desktop-only entry point. It uses real provider data where available; production never loads the test fixtures.

## Run

Requires **Node.js 22.13+** and internet access. No npm dependencies or build step.

From the project root (`SafeService SI`):

```powershell
npm.cmd start
```

Open **http://localhost:3000** on the same computer. Alternatively, double-click `public/run-app.cmd`. To use another port: `$env:PORT='3002'; npm.cmd start`. Stop an existing instance before launching a second server on the same port.

The server binds to `0.0.0.0` on `PORT` (default `3000`). Open localhost for local development; localhost is not a shareable phone link. Allowed public addresses come from `RENDER_EXTERNAL_URL` and optional `APP_ORIGIN`.

`npm.cmd run dev` watches server files. Refresh the browser after frontend changes. Node 22 prints an experimental warning for its built-in SQLite module; that warning does not indicate a failed startup.

## Render deployment

- Use the repository's project root (the directory containing `package.json`), not `public`, as the service root. The provider adapters also need the JavaScript files in the project root.
- Start command: `npm start`. Use Node.js 22.13 or newer for the built-in SQLite API.
- Render supplies `PORT` and `RENDER_EXTERNAL_URL`. The listener logs its actual bind address and port, for example `http://0.0.0.0:10000`; browse the public Render URL rather than that bind address.
- Health-check path: `/healthz`. It checks the local SQLite connection without allocating a session or consuming API rate limits.
- For a custom domain, set `APP_ORIGIN=https://your-domain.example`. Render's own public URL remains supported. HTTPS hosts receive Secure session cookies; local HTTP development still works.
- Store API credentials in Render's environment settings, not in frontend files.
- SQLite requires a persistent disk to retain reports across deploys/restarts. Mount a disk (for example `/var/data`) and set `SAFESERVICE_DATA_DIR=/var/data/safeservice`. Without persistent storage, local database changes are ephemeral. See [Render persistent disks](https://render.com/docs/disks).

Existing limits to consider for public traffic: rate limits currently use the connection's socket IP, so visitors behind a reverse proxy can share a quota. Brief bundles, provider caches, and limits are in process memory and are not shared across multiple instances. Those behaviors are unchanged by the port-binding fix.

## Stack and architecture

The existing Node provider adapters are reused rather than migrated into a new framework. A small, buildless UI keeps the prototype straightforward for a team to inspect and extend.

```mermaid
flowchart LR
  UI[Responsive HTML/CSS/JS] --> API[Node HTTP API]
  UI -->|Explicit map consent| Tiles[OpenStreetMap tiles]
  API --> Cache[Bounded in-memory provider caches]
  Cache --> Geo[Nominatim / Open-Meteo geocoding]
  Cache --> Env[Open-Meteo CAMS / EPA / utilities / USGS]
  Cache --> Crime[NYC / Philadelphia official crime feeds]
  Cache --> Places[NCES public schools / USGS hospitals]
  Cache --> News[Publisher RSS headlines]
  API --> DB[SQLite review queue]
  API --> Facts[Source-linked evidence facts]
  Facts -->|Per-request user consent| AI[Gemini selects fact IDs]
  AI --> Validate[Validate IDs and category coverage]
  Validate --> UI
```

- `public/index.html`, `community.css`: semantic interface, responsive navigation, dialogs, accessible forms, and chart tables.
- `public/main.js`: search, independent source loading, race cancellation, saved communities, reports, comparisons, briefs, and privacy controls.
- `public/map.js`: visible OpenStreetMap tiles, place markers, keyboard-accessible zoom/pan controls, and source links. Tile requests require opt-in. No geolocation API is used.
- `public/service/server.mjs`: same-origin API, server-only secrets, body limits, session cookies, rate limits, strict static-file allowlist, CSP and other headers.
- `public/service/providers.mjs`: external data access and expiring bounded caches; federal directories load independently.
- `public/service/domain.mjs`: crime comparisons, air time-series separation, evidence facts, and AI-output validation.
- `public/service/store.mjs`: parameterized SQLite queries and report retention.
- Root `data.js`, `reports.js`, `city-water.js`, `philadelphia-water.js`: retained source adapters. The original root `server.js` is available with `npm.cmd run legacy-start`; its desktop policy belongs to that legacy server only.

SQLite lives in `test/.runtime/community.sqlite`, outside the static allowlist. This uses an allowed workspace directory for the local prototype. Move it to a protected persistent application-data directory for deployment with `SAFESERVICE_DATA_DIR`. Runtime databases and browser artifacts are ignored by `test/.gitignore`.

## Working prototype scope

| Feature | Behavior and limits |
| --- | --- |
| Location search | Submit a U.S. city, ZIP, or address, then explicitly select a matching result. Nominatim requests are serialized, spaced by at least 1.1 seconds, and cached for 15 minutes. City search can fall back to Open-Meteo. |
| Safety | Official numeric adapters for NYC and Philadelphia, source dates, source-relative reporting windows, and related news. These are reports, not population-adjusted crime rates. Other areas show unavailable counts and original sources. |
| Crime pattern review | Compares daily report frequencies in disjoint 7-day and preceding 23-day periods from the same dataset and 2 km area. Flags a change of at least 50% only if each period contains at least 10 reports. This is a descriptive prototype heuristic, not validated statistical anomaly detection or a crime forecast. |
| Air | Regional CAMS model estimates, seven days of available hourly history grouped into UTC daily means, partial-day coverage tables, and a separate next-48-hour forecast. Missing or negative values never become zero. Future values cannot appear in the historical chart. |
| Water | Utility report/advisory discovery; Philadelphia-specific official notice adapter; optional river/lake turbidity and beach advisory links. Supplier candidates do not establish who serves a home. Every imported publication date and check time is labeled; unavailable dates remain unknown. No drinking-water safety guarantee. |
| Schools | NCES EDGE public-school characteristics within 5 km, with official level and grade range. Filter All, Elementary, Middle, High, Other, or Level not listed. Up to 80 nearby records; eight displayed initially, with Show more. Public schools only; listing does not establish enrollment eligibility. |
| Healthcare | USGS National Map hospital/medical-center locations within 10 km; up to eight returned. Record load dates may be years old and do not verify current operation. Confirm services, insurance, and availability directly. |
| Map and comparison | Consented OSM map tiles with provider-derived markers and individual source links. Compare selected places without ranking them. Distances are straight-line; ratings are explicitly unavailable. |
| News | RSS headline discovery and publisher links, dates, and older-result labels. Headlines are not independently verified reports and may concern nearby places. |
| Daily brief | Six topic categories with dated/source-linked facts. Automatically assembled after sources load; downloadable as plain text. Optional AI selects/order facts after consent. Refresh checks source availability; it does not imply daily publication. |
| Public concerns | Reports require explicit storage/publication consent and enter a private pending queue. Local moderator review publishes them with an unverified label. Flags immediately remove reviewed reports from public view until reviewed again. |
| Privacy | Saving is off by default. Local storage needs opt-in; maps need separate opt-in; AI needs per-request consent. Delete saved communities, preferences, and this session’s reports/flags from Settings. Device location is never requested. |

The UI refreshes data every 30 minutes only if enabled, while open and visible. There is no background scheduler, push notification, email delivery, user-account service, emergency service, or automated human moderation team.

## Map explorer

Click a state or its abbreviation on the title map to open and zoom to that state in the explorer. Enter and Space work on focused state shapes. This also replaces a previously explored state. The title-page dropdown remains available for filtering a manual city search.

**Back to home** is available in both the explorer and community dashboard. After choosing a state, **Load geographic detail** opts into OpenStreetMap tiles for roads, rivers, lakes, parks, built-up areas and place labels. Zoom reveals more mapped detail; use the geographic key and full OSM key link. This is a standard geographic map, not a complete inventory of every natural feature or an elevation/contour survey. Detail availability depends on map coverage and zoom. Map-area tile coordinates and the visitor's IP address go to OSM only after that explicit action. Privacy deletion resets the explorer's tile permission.

State selection also checks the existing bounded air feed. Red city markers and a dated issue list identify current modeled AQI of 151 or higher, or a recently checked published utility warning with its original source. Red denotes a point with evidence, not the full affected area. Missing/stale data produces no red warning and is not an all-clear. Water notices are loaded when a city is opened; weather, wildfire, flood and other emergency-alert feeds are not connected. Public submissions and crime predictions never produce these red markers.

The title page keeps its original U.S. map and state search filter. **Open map explorer** opens a separate section, also available in navigation. Both national maps display all 50 state abbreviations plus D.C., with callouts for small states. Select a state to zoom, then choose a real city marker or city-list button to load the complete six-topic community summary on the same page. The explorer supports zoom buttons, pointer dragging, keyboard navigation, a state dropdown, city filtering, and additional city-list results.

`explorer.js` handles the separate map; `explorer-model.js` describes evidence colors. `cities-data.js` contains 3,413 selected U.S. populated places from GeoNames cities15000, not every town. `map-projection.js` bundles the same Albers projection as the national outline. These files are served locally without map tiles, API keys, device location, or third-party browser requests. See `map-data-NOTICES.txt` for GeoNames CC BY 4.0 attribution and bundled projection-library licenses, and `us-map-LICENSE.txt` for the national outline.

- **Air pollution:** choosing this layer requests dated Open-Meteo/CAMS estimates for up to 12 city points in the selected state. A 15-minute server cache limits requests. The key shows U.S. AQI categories; missing, invalid, future, or older-than-three-hour estimates stay gray. Selecting other cities can load their own estimates. These are regional model estimates, not statewide averages or street-level measurements.
- **Water reports:** city markers show whether published water information or a recently checked utility warning is loaded. They do not represent measured pollution levels or certify tap-water safety. Open a city for the sources and dates. Gray means unknown or not loaded.
- **Safety:** markers indicate connected official-data availability, not neighborhood danger. Official numeric coverage remains limited to supported agencies.
- **Schools and hospitals:** open a city to load directory records and their actual coordinates. Select an S/H marker for its source and record date. Directory coverage, age, and school-level filters remain as documented above. Switching layers closes the previous facility popup.

Generated map assets are included in `public`; deployment needs no npm build or additional runtime dependencies. Upload the changed frontend files, new map modules, notices, and `service` files together, then redeploy Render from the project root. To rebuild the assets, save us-atlas `states-albers-10m.json` as `test/.artifacts/us-states-albers.json` and GeoNames `cities15000.zip` as `test/.artifacts/cities15000.zip`, install `d3-geo@3.1.1` and `esbuild@0.25.0` in `test/.artifacts/map-build`, then run `node test/build-us-map.mjs` and `node test/build-explorer-data.mjs` from the project root. Downloads and build dependencies are development-only and are not served.

## Services, keys, permissions, and cost

| Integration | Setup / access |
| --- | --- |
| [Nominatim](https://operations.osmfoundation.org/policies/nominatim/) | Public, limited-capacity endpoint; explicit submitted queries only, identification, attribution, cache, and global throttling. Use a commercial/self-hosted geocoder for scale. `GEOCODER_URL` can select another compatible trusted server. Do not use this for bulk geocoding. |
| [Open-Meteo air](https://open-meteo.com/en/docs/air-quality-api) | No key for public noncommercial use within provider limits. Commercial and production usage may need a paid plan. Attributes modeled regional data to Open-Meteo/CAMS. |
| [NCES EDGE](https://catalog.data.gov/dataset/public-school-locations-current) | Public federal school directory, served through ArcGIS. Dataset is public domain. Source school year is shown. No ratings supplied. |
| [USGS National Map](https://carto.nationalmap.gov/arcgis/rest/services/structures/MapServer) | Public hospital/medical-center point directory. Records can be old. No clinical quality or operating-status feed is implied. |
| EPA / utilities / police | Public endpoints, variable coverage and availability. Optional `USGS_API_KEY` can raise water-data access limits; get it from [USGS](https://api.waterdata.usgs.gov/signup). |
| OSM tiles | Requested directly by the browser after consent; share IP/viewed area with OSM. Visible tiles only, attribution included. Review [tile usage policy](https://operations.osmfoundation.org/policies/tiles/) before scaling. |
| Optional Overpass | The initial public instance refused requests during verification; it is not silently retried. Federal directories are the default. A permitted, compatible provider can be configured with server-only `OVERPASS_URL` as a fallback if both federal directories fail. Respect its own terms and limits. |
| [Gemini](https://aistudio.google.com/api-keys) | Create a key in your own project; choose a model enabled for that project. Store `GEMINI_API_KEY` and `GEMINI_MODEL` in the project-root `.env` or server environment, never in browser code. Review [pricing/data-use terms](https://aistudio.google.com/docs/pricing), quotas, and budget controls. The free API tier may use inputs to improve Google products. |
| [Google Places](https://developers.google.com/maps/documentation/places/web-service/usage-and-billing) | **Not connected.** Requires permitted credentials/billing, correct field masks, attribution, and storage/display-policy compliance. No Google ratings or reviews are fabricated. A future integration must comply with Google’s map/display requirements; do not mix restricted Google content into the OSM layer. |

Example **project-root** `.env` entries (replace placeholders privately):

```dotenv
GEMINI_API_KEY=YOUR_PRIVATE_KEY
GEMINI_MODEL=MODEL_ENABLED_FOR_YOUR_PROJECT
# Optional:
# USGS_API_KEY=YOUR_PRIVATE_KEY
# SAFESERVICE_DATA_DIR=C:/protected-application-data/safeservice
```

Do not put `.env` inside `public`, commit it, paste keys into chat, or add a key to a URL. Restart the server after changing credentials. The API’s `aiConfigured` flag means values are present, not that the provider has accepted them. During live verification on December 10, 2026, Gemini rejected the existing key with `API_KEY_INVALID`; the prototype correctly used its source-based fallback. No credential was changed or printed.

## Simple navigation and larger text

The opening page includes an interactive U.S. map with all 50 states and D.C. Alaska and Hawaii appear as insets. Selecting a state on the map or dropdown narrows the next manually submitted city/ZIP search; it never treats a state as a city report or starts an automatic lookup. Clear the state chip to search nationwide again. The map is embedded SVG, so it needs no API key and sends no map-tile requests. Geometry comes from [us-atlas 3.0.1 / U.S. Census](https://github.com/topojson/us-atlas); its license is preserved in `public/us-map-LICENSE.txt`. `test/build-us-map.mjs` rebuilds the embedded paths from the documented source JSON.

After selecting a place, Overview shows the complete community summary on one scrollable page. All six topics, full fact text, source links, and source dates stay expanded. Related news facts are grouped in the same topic card. Desktop uses two columns and phones use one; text is never truncated. Body text uses a 22 px base. Detailed tools and the school filters remain available below the summary and in navigation. Addresses and extra directory notes stay under Details.

School filters and grade ranges come from NCES `School_Characteristics_Current/FeatureServer/1` fields `SCHOOL_LEVEL`, `GSLO`, and `GSHI`. A school name is never used to guess its level. Missing levels stay separate from Other. The map follows the selected school filter and the currently displayed results.

## AI behavior and uncertainty

The server constructs short facts from provider responses and source links. Gemini is allowed to return only known fact IDs in priority order and must cover all six topics. The server rejects unknown IDs and missing categories, then displays the original fact text. Model-generated statistics, URLs, predictions, accusations, or prose never enter the displayed brief. Public submissions, cookie IDs, and locally saved communities are excluded from the prompt. User/provider text is treated as data, not instructions.

This is deliberately an extractive first prototype. It does not perform independent full-article fact verification, establish consensus between publishers, predict neighborhood danger, or certify a utility/facility. Human-readable uncertainty remains in the brief. Source-based fallback is explicitly labeled whenever AI is unconfigured, rejected, unavailable, or invalid.

## Review community submissions

From the project root, an authorized local operator can inspect pending reports:

```powershell
node public/service/moderate.mjs list
node public/service/moderate.mjs approve REPORT_ID
node public/service/moderate.mjs reject REPORT_ID
```

Read and verify the report before approving it. Approval means reviewed for publication, **not officially verified**. Reject removes it; a public flag hides it for another review. No browser visitor can approve reports. New reports are visible only to the submitting session until approved. Do not ask people to include names, personal allegations, phone numbers, exact home addresses, or private evidence. This queue is a prototype tool, not a staffed moderation service.

Reports expire after 30 days. Purging runs on report operations and moderator inspection; expired records are excluded from results before display. Set a scheduled maintenance job for hard time-based disk retention in production. Logical deletion can leave data in SQLite pages, WAL files, or backups; use encrypted disks, checkpoint/backup policy, and documented erasure before handling real private information.

The HTTP-only, SameSite=Strict cookie is a random local session capability, not an authenticated account. Only that session may delete its reports. Clearing the cookie loses self-service access until retention expiry or local moderator removal. No tracking analytics is installed.

## API surface

| Method / path | Purpose |
| --- | --- |
| `GET /api/status` | Version, credential-presence flag, update/moderation limits. |
| `GET /api/locations?q=...` | Submitted U.S. location search. |
| `POST /api/map-air` | `{state}` → up to 12 dated city-point air estimates, source attribution, and explicit coverage limits. |
| `POST /api/community` | `{location,waterType}` → source report, crime comparison, owner-bound report ID. |
| `POST /api/air`, `/api/places`, `/api/news` | `{location}` → independent source group and same owner-bound report ID. |
| `POST /api/brief` | `{reportId,ai:false}`; AI additionally requires `ai:true,consent:true`. IDs expire after 30 minutes and are session-bound. |
| `GET /api/reports?area=lat,lon` | Reviewed public reports and the current session’s own submissions. Area key uses three decimal places. |
| `POST /api/reports` | `{location,category,title,detail,consent:true}` → private pending report. |
| `DELETE /api/reports/:id` | Owner-only deletion. |
| `POST /api/reports/:id/flag` | `{reason}` → hide reviewed report until review. |
| `DELETE /api/privacy` | Delete this session’s reports/flags and in-memory brief bundles; frontend also clears local preferences and saved places. |

Body limits, per-IP limits, stricter search/AI/report limits, coordinate/type validation, parameterized queries, same-origin checks, escaped provider content, and a static allowlist protect the local prototype. Caches retain public-data queries temporarily and expire separately from user-data deletion. No private database, source-code directory, `.env`, or legacy asset is served by the new backend.

## Test and debug

```powershell
npm.cmd run check
npm.cmd test
npm.cmd run test:community
```

The community tests cover disjoint crime comparisons, missing/future air data, source-based briefs, valid/invalid AI output, consent, concurrent source bundles, mobile API access, private file protection, report ownership, review flags, privacy erasure, validation, and retention. Fixtures run in an isolated child server/database, have `TEST ONLY` labels, and never run in production.

Browser checks are in `test/community-browser-check.mjs`. They require a local Chromium/Edge debugging session on port 9223 and an isolated fixture server on 3011:

```powershell
$env:PORT='3011'
$env:SAFESERVICE_DATA_DIR="$PWD/test/.browser-reports"
node --import ./test/community-fixtures.mjs public/service/server.mjs
# In a second terminal, with the test browser running:
node test/community-browser-check.mjs
```

Checks exercise real UI controls, consent, comparisons, map controls, report creation/deletion, privacy reset, and 320/390/768/1440 px layouts. Screenshots go to ignored `test/.artifacts/`. A live-data check is available separately:

```powershell
node test/community-live-check.mjs
# Explicitly consent to one real AI test using public facts:
node test/community-live-check.mjs --ai
```

Keep the normal server on port 3000 for that check. Test-only fixture labels should never appear there. Live checks can consume provider quotas and optional AI credits. Test commands do not require production API keys.

## Stages completed and next steps

The first implementation covers the requested sequence: interface/navigation; location selection; official safety; air history/forecast; water sources; education/healthcare map and comparison; daily source/AI brief; privacy/security controls; automated and browser integration checks.

Before public launch, add authenticated accounts, HTTPS and deployment configuration, managed encrypted storage/backups, operational moderation, access/recovery controls, abuse protection, provider licensing review, monitoring, and accessibility review. Expand official crime coverage agency by agency. Add permitted education/healthcare quality measures with clear scope rather than inventing ratings. Background briefs and notifications require a real scheduler, permission/opt-out controls, and tested delivery. More advanced AI should be evaluated for factual accuracy and uncertainty before allowing generated prose or statistical anomaly claims.
