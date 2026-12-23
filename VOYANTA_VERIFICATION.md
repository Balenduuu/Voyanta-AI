# VOYANTA AI verification · 21 December 2026

## Scope

The parent Git repository lists Voyanta as untracked. Both staged and unstaged diffs for the project were empty. This report identifies the files edited during this continuation. No files were staged or committed. The existing local PostgreSQL cluster was started with manage.py db. Database writes for verification went to disposable databases. No application migration, seed, user change or administrative write was run against the existing application database.

## Implementation

| File | Change |
| --- | --- |
| [ExplorePage](src/pages/ExplorePage.tsx) | Select stops in travel order up to the API limit of 28. Inspect a place or switch between list and map without losing the selected route. Search and filter changes clear the selection. |
| [InteractiveMap](src/components/InteractiveMap.tsx) | Refit on container resize and include both the driving geometry and original markers. OSRM can snap a stop to a road outside the attraction. |
| [Shared styles](src/voyanta.css) | Increased stop control touch areas and styled disabled controls. Retained the existing navy, teal and ivory palette, DM Sans and Plus Jakarta Sans. |
| [AdminPage](src/pages/AdminPage.tsx) | Refresh failed dashboard reads, reduce reloads on unrelated session updates and simplify loading copy. |
| [Management](src/components/Management.tsx) | Separate failed requests, empty reports and unmatched filters. Provide report retry, wrap narrow rows and handle zero totals as report values. |
| [Edge coverage](tests/browser.mjs) | Added navigation, back and forward, multi-stop selection, resize, download content, report filtering and contrast checks. Pace automated requests within the existing API limit. |

## Production verification

TypeScript passed with npm.cmd run lint. Vite built 1,722 modules into dist with entry index-B6sEYm9K.js. Ruff and pip check passed. The final backend run passed 22 tests in 32.15 seconds. The test server serves dist from localhost with external providers disabled. A separate guest browser run used configured live providers.

The full backend.verify command exited 0. The Edge suite passed on the final build.

- The main navigation checks clicked 14 destinations at 375 and 1440 px and tested browser history. Direct navigation covered 26 paths at 390 px including aliases, recovery, places, accounts and admin access.
- Admin heading, description and tab text met the 4.5 to 1 contrast threshold at 390 and 1360 px. Normal-user denial, admin sign-in, role and account changes, publication controls and report filters passed. An earlier run encountered unavailable reports. The final suite paces API traffic and fails on HTTP 429 and admin server errors. It recorded neither.
- Registration through the API, UI login, session reload, password update, profile and settings persistence, saved destinations and hotels, reviews, notifications, category filters and both assistant interfaces passed.
- Three-stop selection, removal, focus, list switching, map resizing, routing failure feedback, trip saving, rename, editing, completion and deletion passed. The test read the contents of both downloaded text files. It also verified the 365-day plan and 366-day rejection.
- Browser totals matched INR 9,790 for Manali to Kasol, INR 6,655 for Thrissur to Munnar and JPY 131,780 for Paris to Kyoto.

## Live providers and limits

- OpenStreetMap tiles loaded. OSRM returned 38.93 km and 76 minutes for Eravikulam National Park, Mattupetty Dam and Kundala Dam. All three markers were inside the map at 390 and 1440 px. The positions of the stops and the route geometry can differ where vehicles cannot reach the destination.
- Gemini returned a chat response and generated a three-day Thrissur to Munnar plan. A separate generation request returned HTTP 503 from Gemini. The app served its labelled local planner and guide. Both itinerary paths estimated INR 6,655 against INR 8,000 with INR 1,345 remaining. These are planning estimates.
- All 62 bundled JPEGs decoded. The visible destination, accommodation, dining and activity directory pages showed zero failed image loads during the live checks. Listings without verified photography can display map previews.
- Browser coverage used local production assets in headless Edge with resized viewports. Physical devices, Safari, Firefox, interactive third-party sign-in, live reset email delivery, native sharing and booking checkout were outside these checks. No public deployment was performed.

## Screenshots

These links reference local, Git-ignored captures. The isolated test screenshots include disposable test accounts and offline provider labels.

[Desktop home](.test-desktop.png) · [Mobile home](.test-mobile.png) · [Desktop admin](.test-console.jpg) · [Mobile admin](.test-admin-mobile.png) · [Reports](.test-reports.jpg)

[Map](.test-live-map.jpg) · [Mobile map](.test-live-mobile-map.jpg) · [Planner with loaded tiles](.test-planner-ready.jpg) · [Mobile itinerary](.test-itinerary.jpg) · [Assistant fallback](.test-assistant-ready.jpg)

[Destinations](.test-live-destinations.jpg) · [Accommodation](.test-live-accommodation.jpg) · [Dining](.test-live-food-dining.jpg) · [Things to do](.test-live-things-to-do.jpg)

