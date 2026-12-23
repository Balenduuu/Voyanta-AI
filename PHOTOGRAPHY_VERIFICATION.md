# VOYANTA AI photography and itinerary verification

22 December 2026 · Production Vite build · Microsoft Edge via Playwright

## Changes

- Replaced the missing-image Leaflet preview with responsive photographs. Local originals have 640px variants. The browser can cache static assets and provider metadata lookups use the existing TTL cache. Visible exact images that stall for 6.5 seconds switch to a labelled category photograph.
- The local collection matches verified records by external ID, provider, name, city, category and coordinates. Linked Wikidata lookups require a matching English label and coordinates within 250 metres. Commons metadata supplies author and licence. [New photo credits](collection.json) are also in Help.
- Added photo links, gallery dialogs and explicit map and directions controls. Saved places and saved itinerary activities resolve verified entities without changing existing saved records. Restaurant and local dish browsing remain separate.
- No migrations or new dependencies. The parent Git repository reports this project as untracked, so the list below records implementation files rather than a Git baseline diff.

## Verification

| Check | Result |
| --- | --- |
| Ruff, TypeScript and Vite | Passed. 1,727 modules transformed |
| backend.verify | 31 passed in 9.01 seconds against disposable PostgreSQL |
| Production image decode | All 109 originals and 109 resized copies passed |
| Photography | Home, Destinations, Explore, Things to Do, dishes, restaurants and hotels at 1440 and 390 pixels. No Leaflet container during listing checks. Photo clicks, dish and gallery dialogs, location marker, coordinate directions URL, 404 and stalled image recovery passed |
| Existing desktop and mobile suite | Passed navigation, account, dashboard, saved items, multi-stop routing, planner, chart, discovery, regeneration and itinerary persistence/download checks |
| Live checks | Gemini chat and plan generation returned HTTP 200 with Gemini selected. Nominatim, seven forecast days, OSRM (151.2 km), Commons metadata and image download, Photon and Wikipedia returned usable results. Wikidata Q243 resolved a Commons file and public domain metadata |

### Munnar budget regression

Three days for one traveller with an INR 8,000 cap. These are deterministic local planning estimates from the isolated browser suite.

| Self-arranged | Estimated INR |
| --- | ---: |
| None | 6,655 |
| Food | 5,005 |
| Accommodation | 3,355 |
| Transport | 5,610 |
| All three | 660 |

## Screenshots

| View | Desktop | Mobile |
| --- | --- | --- |
| Accommodation | [1440](.test-hotels-1440.jpg) | [390](.test-hotels-390.jpg) |
| Restaurants | [1440](.test-restaurants-1440.jpg) | [390](.test-restaurants-390.jpg) |
| Hotel details | [1440](.test-detail-1440.jpg) | [390](.test-detail-390.jpg) |
| Planner | [1440](.test-dashboard-1440.png) | [390](.test-dashboard-390.png) |
| Attractions | [1440](.test-sights-1440.png) | [390](.test-sights-390.png) |

Screenshots are local, Git-ignored test outputs.

## Limits

The primary Overpass host returned 502. Its alternate returned 200 with no usable records for the Munnar query. The browser suite blocks third-party traffic and checks directions URLs and markers, without following external directions or booking sites. Mobile checks used emulated viewports. The catalogue has records without verified photos, including Kerala restaurants. Category images can recur across listings and are labelled representative. Provider filename filters cannot guarantee the content of every future external image.

## Implementation files

- Backend — backend/discovery.py, backend/library.py, backend/providers.py, backend/trips.py
- Shared UI — src/components/Journey.tsx, LocationActions.tsx, PlaceCard.tsx, PlaceVisual.tsx, TripHighlights.tsx
- Pages — src/pages/CategoryDirectoryPage.tsx, ExplorePage.tsx, HomePage.tsx, PlaceDetailPage.tsx, PlannerPage.tsx, TripsAndSavedPages.tsx
- Matching, types and styling — src/lib/photography.ts, src/types/voyanta.ts, src/voyanta.css
- Photography — collection.json, card-widths.json, public/travel/collection/, public/travel/cards/
- Tests — tests/browser.mjs, tests/photography.mjs, tests/test_photography.py
