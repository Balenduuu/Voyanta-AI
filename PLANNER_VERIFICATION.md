# VOYANTA AI Trip Planner · 21 December 2026

## What changed

The planner accepts independent **None — Self-arranged** choices for transport, meals and lodging. Excluded services have no expense row, rate override, suggested venue, transfer recommendation or chart segment. The saved record retains the user's preference. Both text exports identify self-arranged services and list only included costs.

When any service is excluded, the planner shows projected expenses without assigning spending targets. The difference between the budget cap and projected costs stays available to the traveller. The existing 10% contingency is computed only on included estimates and rounded up. With all three services excluded, only activities and their contingency remain. A zero allowance does not certify that an attraction is free.

The result includes a destination banner, budget status, an interactive breakdown, verified highlights, day tabs, a daily timeline, a route map and conditional recommendations. Weather appears only for matching forecast dates. The first three highlights use existing verified records, interest matches, review counts where available and source coverage. The order reflects the records available for the destination and does not represent an official popularity ranking. Where media is missing the card displays a map preview. Admission, opening times, availability, dietary suitability and rates are not inferred from a photo or an AI response. Visit durations are planning suggestions.

The trip API validates Gemini JSON against Pydantic models, dates, stop IDs, duplicates and duration constraints. With self-arranged services the model receives filtered listings. The application consumes validated IDs and durations and suppresses free-form suggestions for those plans. The backend independently recalculates expenses before persistence. Existing trip preference fields and JSONB storage support the change without a migration.

## Budget verification

One adult travelling from Thrissur to Munnar, 4–6 March 2027. The default illustrative costs are INR 950 transportation, INR 3,000 accommodation, INR 1,500 meals and INR 600 activities before contingency.

| Self-arranged | Total INR | Remaining on INR 8,000 | Coverage |
|---|---:|---:|---|
| None | 6,655 | 1,345 | API and Edge |
| Meals | 5,005 | 2,995 | API and Edge |
| Accommodation | 3,355 | 4,645 | API and Edge |
| Transportation | 5,610 | 2,390 | API and Edge |
| Meals and accommodation | 1,705 | 6,295 | API |
| Transportation and meals | 3,960 | 4,040 | API |
| Transportation and accommodation | 2,310 | 5,690 | API |
| All three | 660 | 7,340 | API and Edge |

The API tests also used an INR 500 cap and asserted a deficit for every exclusion combination. A separate zero-cost case used an explicit zero visit allowance. The server rejected an injected transfer and a changed budget row. The browser tests read downloaded file contents and checked saved preferences after reload.

## Actual test runs

- Ruff and TypeScript passed. Vite built 1,723 modules in 8.65 seconds. The production entry is `index-vM5dIIlZ.js`.
- The backend suite passed all 30 tests in 13.13 seconds. All 62 bundled JPEGs decoded.
- The final backend.verify command exited 0. Edge desktop and mobile tests passed, including the exclusion matrix, interactive chart, route controls, saving, reopening, editing and both text downloads. An earlier run logged a Windows connection reset during teardown. The final combined run finished without it.

- The primary browser suite ran against compiled assets served by FastAPI with an isolated PostgreSQL database. The suite checks login, session restoration, admin permissions, navigation, profile, saved places, travel directories and trip workflows. The planner tests exercise changing preferences, generating, regenerating, editing, chart selection, route focus, saving, downloading, reopening and deleting trips.
- Separate guest Edge checks at 320, 390, 768 and 1440 CSS pixels measured zero horizontal document overflow. The route summary cleared the zoom buttons by at least 14 px. The destination and available attraction photographs decoded. The Munnar shortlist included Eravikulam National Park, Mattupetty Dam and KDHP Tea Museum.
- Gemini model metadata responded successfully. Live generation returned HTTP 503, including on the self-arranged retry. The app showed its labelled local template and returned the correct totals. Valid and invalid structured Gemini responses were exercised with controlled inputs in tests. Live generation on the upgraded planner remains unconfirmed.
- The desktop and phone checks used Edge viewports on Windows. Physical devices, external booking transactions and the completeness of provider records for every destination were not verified. No deployment was performed.

## Files

| File | Scope |
|---|---|
| [backend/trips.py](backend/trips.py) | Request validation, cost calculations, discovery, AI constraints, scheduling and save verification |
| [src/pages/PlannerPage.tsx](src/pages/PlannerPage.tsx) | Preferences, generated dashboard, timeline, actions and exports |
| [src/components/TripHighlights.tsx](src/components/TripHighlights.tsx) | New attraction, service and chart components |
| [src/components/PlaceCard.tsx](src/components/PlaceCard.tsx) | Export the existing map preview for reuse |
| [src/components/Report.tsx](src/components/Report.tsx) | Saved summaries and downloads |
| [src/pages/TripsAndSavedPages.tsx](src/pages/TripsAndSavedPages.tsx) | Suppress driving recommendations for self-arranged transport |
| [src/voyanta.css](src/voyanta.css) | Responsive planner styling |
| [tests/test_itinerary_qa.py](tests/test_itinerary_qa.py) | Backend regression cases |
| [tests/browser.mjs](tests/browser.mjs) | Production browser regression cases |

No dependencies, authentication rules, admin code or database schema changed. The existing database was inspected read-only. Tests used disposable PostgreSQL databases. The parent repository lists Voyanta as untracked, so the file inventory is based on this session's edits.

## Local screenshots

[Desktop dashboard](.test-overview-1440.png) · [Mobile dashboard](.test-overview-390.png) · [Tablet](.test-overview-768.png) · [Narrow phone](.test-overview-320.png)

[Attractions](.test-highlights-1440.png) · [Timeline and map](.test-timeline-1440.png) · [Phone route](.test-timeline-390.png) · [All three excluded](.test-dashboard-390.png) · [Remaining expense categories](.test-opt-out.png)
