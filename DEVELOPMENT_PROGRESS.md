# VOYANTA AI — Development Progress

**Last Updated:** 2026-12-21  
**Backend Stack:** Python FastAPI + SQLAlchemy Core + Alembic + PostgreSQL (`alembic_version`: `0004_routes`)  
**Frontend Stack:** React + TypeScript + Vite + Tailwind CSS + Leaflet  

## Baseline Audit Summary
- **Database preserved:** PostgreSQL 18.6 local cluster on `127.0.0.1:55439` (`users`: 3, `roles`: 3, `permissions`: 12, `destinations`: 25, `places`: 366, `provider_sources`: 370, `trips`: 1, `audit_logs`: 42). No reset or destructive changes made.
- **Checks at handoff:** `ruff check` passed, `npm.cmd run lint` passed, `npm.cmd run build` succeeded, `backend.verify` (15 pytest + Edge desktop/mobile smoke tests) passed in offline mode.
- **Gaps identified during inspection:**
  1. `backend/locations.py`: `similarity()` drops `"City, Country"` queries when `state_region` is present (e.g. `"Barcelona, Spain"`, `"London, United Kingdom"`), `"New Yrok"` / `"Pariis"` need stronger fuzzy fallback & ranking, and `resolve()` does not fall back to spelling-corrected candidates or `label` matches in DB.
  2. `backend/providers.py` & `backend/discovery.py`: Default Overpass host `overpass.private.coffee` is returning upstream `/opt/osm/db` errors; `ingest()` deduplicates only at 50m + exact same category and does not backfill null `places` metadata/photos on nearby merges; `"Near Me"` (`lat`/`lon` without `q`) leaves `center.city` empty and falls back to `"Kerala"` in Explore weather UI.
  3. `backend/trips.py`: `selected` venue list only guarantees 1 item per category group before slicing by relevance, which can starve multi-day itineraries of attractions or restaurants.
  4. `backend/ai.py` & `backend/travel_scope.py`: Chat destination extraction only matches pre-seeded `cities` DB rows (`context == ""` for unseeded worldwide cities like Tokyo/Barcelona), `"Tell me about New York"` exceeds the 4-word threshold, and `food/guide` discards all Gemini `suggestedSpots` instead of filtering against verified restaurant names.
  5. `dist/` was stale (`18-12-2026`) relative to recent `21-12-2026` edits; `ProfilePage` Home City input did not use `LocationInput`; `AdminPage` place creation error could surface exact server conflict messages.

## Earlier module checklist (historical)
- [x] Inspect repository, Git status, DB schema, endpoints, and live providers
- [ ] Worldwide destination search, autocomplete & spelling correction (`backend/locations.py`, `src/components/LocationInput.tsx`, `src/pages/ExplorePage.tsx`, `src/pages/AccountPages.tsx`)
- [ ] Real-time venue discovery & duplicate prevention (`backend/providers.py`, `backend/discovery.py`, `backend/admin.py`)
- [ ] Travel-only AI assistant & AI itinerary planning (`backend/travel_scope.py`, `backend/ai.py`, `backend/trips.py`)
- [ ] Map functionality & Admin security verification (`src/components/InteractiveMap.tsx`, `src/pages/AdminPage.tsx`, `backend/admin.py`)
- [ ] Rebuild frontend (`dist/`), expand & run full test suite (`ruff`, `tsc`, `pytest`, `backend.verify`, `check_providers`)


## Resumed verification on 2026-12-21

Git tracks the parent Wac directory. Voyanta was untracked, so file inspection, timestamps and real requests were used to compare this checkout with the earlier notes. The 15:01 to 15:02 edits already included combined city/country matching, nearby merges, metadata backfill, a shared home-city input, chat destination extraction and map popup route links. The API process started at 12:40 and needed restarting to serve those changes.

- [x] Kept FastAPI, SQLAlchemy Core, Alembic, PostgreSQL, React and Gemini. No production schema migration, account changes or credential edits. Live lookups populate the existing provider catalogue and guest chat audit.
- [x] Fixed ranking for Mumbay, Banglore, Pathanamtita, New Yrok and Pariis. Confirmed separate Pathanamthitta town and district lookups. Public Nominatim is excluded from autocomplete.
- [x] Added category-specific Overpass requests and 5/15/35 km expansion. Applied the same outer distance boundary to local nearby queries. Cached OSM records stay available when services fail. Search now distinguishes provider interruption, unknown location and no nearby matches.
- [x] Checked list/map switching, marker rendering, category tabs, destination selection, traditional cuisine, saved places, trip planning, profile and administrator flows in the disposable database suite. Restaurant and cafe filters are separate. Menu links require published evidence.
- [x] Checked travel-only redirects in both chat interfaces. Live Gemini answered English, Malayalam and Manglish travel questions and an English budget follow-up. The backend redirected programming, math and instruction override attempts.
- [x] Ruff and TypeScript passed. The Vite-backed verification run passed 18 pytest tests and Edge desktop/mobile checks. Swagger, ReDoc and health returned 200.
- [x] Live examples returned 36 Mumbai and 11 Pathanamthitta results at the time of testing. A retry after upstream failures returned 36 for Reykjavik, 10 cafes around Mumbai and 5 around Pathanamthitta with weather. These counts are observations, not fixtures or availability guarantees.
- [ ] Public providers can time out or rate-limit requests. Availability, business status, images and category coverage vary. Guest stays can include guest houses and hostels. The production build was refreshed in the final audit below.


## Final production and itinerary audit, 2026-12-21

This section supersedes the earlier checklist. The stack remains React, TypeScript, FastAPI, SQLAlchemy Core, Alembic and PostgreSQL. The live database is at revision 0004_routes. No new migration was needed. Authentication and administration writes in the regression suite use a disposable database. Guest checks on the running API populate normal catalogue caches and audit events.

### Completed fixes

- Reserved arrival and return time, prioritised nearby venues and retained a single stay per destination. Distributed scarce sights over available days. Added explicitly flexible stops for unscheduled time and airport transfers. Excluded flexible activities from driving routes.
- Avoided meal slots outside recognised opening intervals. Unknown or complex hours still need confirmation. Separated a review's visit date from the date used for best-time analysis. Guest review actions open sign-in and future review dates are rejected.
- Added the group estimate and cap to saved trip reports and a remaining-budget or shortfall indicator to generated plans. Added input labels, accessible marker names and keyboard selection for saved trips. Honoured the existing in-app trip notification and itinerary forecast preferences.
- Resolved a 403 on POST requests through the compiled Vite preview. Only the default non-production localhost configuration gains the exact preview origin.
- Added attributed local Commons images for guide records that had missing, non-photographic or unreliable external images. Preserved existing database values. Fixed missing district media in the guide list. All 30 current guide image URLs decoded in Edge.
- Added regression cases for the itinerary calculations, meal hours and international flights. The large-payload test now includes long test notes because shorter schedules no longer reliably exceed 512 KiB by themselves.

### Live guest itinerary checks

The dates start on 4 March 2027. Each plan has one adult. Rates are illustrative allowances. Integer totals include a 10% contingency and separate spending targets reconcile to each cap.

| Route | Days | Currency | Transport | Rooms | Food | Visits | Contingency | Estimate | Cap | Remaining |
|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Manali to Kasol and back | 4 | INR | 1600 | 4500 | 2000 | 800 | 890 | 9790 | 15000 | 5210 |
| Thrissur to Munnar | 3 | INR | 950 | 3000 | 1500 | 600 | 605 | 6655 | 8000 | 1345 |
| Singapore to Kyoto and back | 3 | JPY | 83900 | 20000 | 10500 | 5400 | 11980 | 131780 | 160000 | 28220 |
| Osaka to Kyoto and back | 3 | JPY | 13900 | 20000 | 10500 | 5400 | 4980 | 54780 | 60000 | 5220 |

The first Osaka request used the labelled local fallback. A subsequent request returned Gemini suggestions. Road comparisons from OSRM were 79.59 km outbound and 75.76 km return for the mountain trip and 151.2 km for Thrissur to Munnar. These are driving comparisons. Public transport timetables, current fares, room availability and international flight connections were not verified. Singapore to Kyoto reserves travel days and requires separate airport arrangements.

### Repository and deployment

The production output is dist/index.html and hashed assets. Local preview runs on http://localhost:4173. The parent repository has no tracked files in Voyanta. No stage, commit, remote or parent configuration change was made. The project-specific ignore rules now include additional private key, backup and credentials patterns. See README.md for the recommended separate private repository setup.


### Verification matrix

The production build uses the existing Vite configuration. The entry bundle at handoff is assets/index-D14b0DEq.js. The local production preview and the isolated browser test server both use files under dist.

| Module | Evidence | Boundary |
|---|---|---|
| Build and dependencies | TypeScript, Vite, Ruff and pip check passed | Windows workstation |
| Database and API | 22 tests passed. The route coverage assertion checks all 48 OpenAPI operations. Alembic upgraded an isolated PostgreSQL database | Some error paths and provider responses use controlled fixtures |
| Home and navigation | Edge desktop and mobile checks, redirects, responsive page checks, saved destination | Selected viewport sizes |
| Explore and Map View | List cards, view switching, Leaflet markers, popup directions, OSRM driving route and offline retry | Live traffic and turn-by-turn navigation unavailable |
| Destinations | 30 current guides decoded on preview. All 50 local travel JPEGs decoded from dist | External additions can lack photographs |
| Accommodation | Category filters, saved venue, property-specific booking redirect and operator checks | Six direct HTTP successes. Three requests received 403 from Marriott or Hilton. Official property pages were independently confirmed. No checkout |
| Dining | Distinct cuisine, restaurant and cafe filters. Checked Kerala recipes, linked menus and Kyoto venue references | Replaced the 404 Rice Boat link with the [current Taj PDF](https://assets.tajhotels.com/en-in/hotels/taj-malabar-cochin/restaurants/the-rice-boat/the-rice-boat-menu.pdf). Hyatt returned 429 to a direct request. Its indexed menu lists the regional dishes |
| Things to Do | Filtered sightseeing, adventure, nature, cultural and activity results | Seasonal access cannot be guaranteed |
| Weather and timing | Open-Meteo returned weather for Munnar. Best-time UI, date matching and unavailable paths tested | No hourly crowd prediction |
| AI and planner | Live Gemini plans, normal and streamed fallback, inclusive 1 to 365 days, batch recovery and expense arithmetic. Both chat interfaces covered in regression tests | No guarantee of Gemini or free provider availability |
| My Trips and Saved Places | Save, reload, rename, load editable copy, status update, download, delete and remove bookmark | Native OS share sheet not completed |
| Account | Registration, sign-in, profile, settings, password change, password reset with intercepted delivery, session invalidation and notification actions | No live SMTP delivery or interactive third-party login |
| Administration | Admin login, denied normal user, role and publication updates, moderation, dashboard tabs and API operations in disposable database | No live administrative writes |

Production QA included 375 and 390 pixel phone widths and desktop browser layouts. One intermediate PowerShell capture reported a connection reset. A direct production run completed with exit code 0. This matrix records tested workflows, not every permutation of device, account, provider response or native browser dialog.
