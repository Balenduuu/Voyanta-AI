# VOYANTA AI live discovery checks

22 December 2026 · UTC · PostgreSQL started empty for each suite. No travel records were seeded. Each row represents a real HTTP response. Counts reflect the selected limit and radius, not all businesses in a region. Times record receipt, not the last on-site survey.

The API log retains all attempts, including the initial empty cuisine response and the hotel query before generic listings were removed. The final two requests reran those checks. See [the API trace](live-discovery-report.json) for provider links, source IDs, coordinates, image credits and timestamps per result.

| UTC | API request | HTTP | Results | Example | Responding services |
|---|---|---:|---:|---|---|
| 11:22:26 | places/search?q=Snehatheeram Beach | 200 | 36 | Snehatheeram Beach | api.open-meteo.com, commons.wikimedia.org, en.wikipedia.org, photon.komoot.io |
| 11:22:30 | places/1 | 200 | 1 | Snehatheeram Beach | api.open-meteo.com, commons.wikimedia.org, en.wikipedia.org, photon.komoot.io |
| 11:22:34 | places/39 | 200 | 1 | Nalukettu | api.open-meteo.com, api.openstreetmap.org, photon.komoot.io |
| 11:22:35 | routes/driving | 200 | 1 |  | router.project-osrm.org |
| 11:22:35 | weather?lat=10.433&lon=76.0767 | 200 | 1 |  | api.open-meteo.com |
| 11:22:37 | destinations?q=Snehatheeram Beach | 200 | 1 | Snehatheram Beach | photon.komoot.io |
| 11:22:41 | locations/suggest?q=Snehatheeram Beech | 200 | 1 | Snehatheram Beach | geocoding-api.open-meteo.com, photon.komoot.io |
| 11:22:48 | places/search?q=Snehatheeram Beech | 200 | 36 | Snehatheram Beach | api.open-meteo.com, photon.komoot.io |
| 11:22:50 | places/search?q=Snehatheeram Beach&category=hotel | 200 | 26 | Abuka's hotel | api.open-meteo.com, photon.komoot.io |
| 11:22:53 | places/search?q=Snehatheeram Beach&category=resort | 200 | 5 | Sitaram Beach Retreat - Ayurvedic Resort | api.open-meteo.com, photon.komoot.io |
| 11:22:57 | places/search?q=Snehatheeram Beach&category=homestay | 200 | 6 | Mayooram | api.open-meteo.com, photon.komoot.io |
| 11:23:02 | places/search?q=Snehatheeram Beach&category=restaurant | 200 | 36 | Nalukettu | api.open-meteo.com, en.wikipedia.org, photon.komoot.io |
| 11:23:04 | places/search?q=Snehatheeram Beach&category=cafe | 200 | 29 | Janatha Fruits | api.open-meteo.com, commons.wikimedia.org, en.wikipedia.org, photon.komoot.io |
| 11:23:07 | places/search?q=Snehatheeram Beach&category=experiences | 200 | 36 | Snehatheeram Beach | api.open-meteo.com, commons.wikimedia.org, en.wikipedia.org, photon.komoot.io |
| 11:23:10 | places/search?q=Snehatheeram Beach&category=beach | 200 | 2 | Snehatheeram Beach | api.open-meteo.com, commons.wikimedia.org, en.wikipedia.org, photon.komoot.io |
| 11:23:14 | places/search?q=Snehatheeram Beach&category=temple | 200 | 19 | Vallath Vishnumaya Temple | api.open-meteo.com, photon.komoot.io |
| 11:23:18 | places/search?q=Thalikulam | 200 | 36 | DreamZ Cafe lalson's Restaurant | api.open-meteo.com, nominatim.openstreetmap.org, photon.komoot.io |
| 11:23:21 | places/search?q=Athirappilly Falls | 200 | 36 | Athirappilly Falls | api.open-meteo.com, nominatim.openstreetmap.org, photon.komoot.io |
| 11:23:23 | places/search?q=hotels in Kyoto | 200 | 36 | Hotel Honnoji | api.open-meteo.com, nominatim.openstreetmap.org, photon.komoot.io |
| 11:23:23 | places/search?q=cafes in Paris | 200 | 36 | Le Café Suédois | api.open-meteo.com, nominatim.openstreetmap.org, photon.komoot.io |
| 11:23:26 | food/guide?destination=Snehatheeram Beach | 200 | 0 | No verified regional dish information is available. Check the listed restaurants for current menus. | photon.komoot.io |
| 11:23:26 | destinations | 200 | 1 | Kerala | nominatim.openstreetmap.org |
| 11:23:30 | featured | 200 | 60 | Aiswarya Hotel | nominatim.openstreetmap.org, photon.komoot.io |
| 11:23:37 | chat | 200 | 5 | Abuka's hotel | api.open-meteo.com, geocoding-api.open-meteo.com, nominatim.openstreetmap.org, photon.komoot.io and Gemini |
| 11:23:48 | trips/generate | 200 | 35 | Snehatheram Beach | nominatim.openstreetmap.org, photon.komoot.io, router.project-osrm.org and Gemini |
| 11:25:15 | food/guide?destination=Snehatheeram Beach | 200 | 6 | Ada (food) | commons.wikimedia.org, en.wikipedia.org, photon.komoot.io |
| 11:28:13 | places/search?q=Snehatheeram Beach&category=hotel | 200 | 25 | Abuka's hotel | api.open-meteo.com, commons.wikimedia.org, en.wikipedia.org, photon.komoot.io |

## Edge browser

The same live response was inspected at desktop and mobile widths. The [browser log](live-browser-report.json) includes visible text, map presence, loaded image counts and horizontal overflow.

| UTC | View | Results | Widths checked | Responding services |
|---|---|---:|---|---|
| 11:27:05 | / | 60 | 1440 px, 390 px | en.wikipedia.org, nominatim.openstreetmap.org, photon.komoot.io |
| 11:27:14 | /explore?q=Snehatheeram Beach | 36 | 1440 px, 390 px | api.open-meteo.com, commons.wikimedia.org, en.wikipedia.org, photon.komoot.io |
| 11:27:23 | /explore?q=Snehatheeram Beach&view=map | 36 | 1440 px, 390 px | api.open-meteo.com, commons.wikimedia.org, en.wikipedia.org, photon.komoot.io |
| 11:27:27 | /destinations?q=Snehatheeram Beach | 1 | 1440 px, 390 px | photon.komoot.io |
| 11:27:33 | /accommodation?q=Snehatheeram Beach | 37 | 1440 px, 390 px | api.open-meteo.com, photon.komoot.io |
| 11:27:38 | /food-dining?q=Snehatheeram Beach | 39 | 1440 px, 390 px | api.open-meteo.com, photon.komoot.io |
| 11:27:43 | /food-dining?q=Snehatheeram Beach&category=cuisine | 0 | Before retry | photon.komoot.io |
| 11:28:49 | /food-dining?q=Snehatheeram Beach&category=cuisine | 6 | 1440 px, 390 px | commons.wikimedia.org, en.wikipedia.org, photon.komoot.io |
| 11:28:56 | /things-to-do?q=Snehatheeram Beach | 36 | 1440 px, 390 px | api.open-meteo.com, commons.wikimedia.org, en.wikipedia.org, photon.komoot.io |
| 11:29:05 | /place/74 | 1 | 1440 px, 390 px | api.open-meteo.com, commons.wikimedia.org, en.wikipedia.org, photon.komoot.io |

## Scope

Results came from live services. The existing data model still stores provider identities and venue records to support permanent links, reviews, bookmarks and trips. Those records do not supply search candidates. This check did not verify individual provider claims on site, commercial inventory, or every country. A guest house listing does not verify an owner-occupied homestay. Missing media is displayed as a category icon. The assistant and planner used provider results and Gemini generation, with Google Search grounding switched off.
