# VOYANTA REST API

FastAPI runs at http://localhost:8000. React on port 3000 proxies /api. [Swagger UI](http://localhost:8000/docs) and [ReDoc](http://localhost:8000/redoc) use the generated OpenAPI schema. All endpoints below use the /api prefix. Send application/json and the X-Requested-With header with value VOYANTA-SPA for writes. Use the HttpOnly voyanta_session JWT cookie for local sessions. Register and login set it automatically. Password reset, logout or role changes revoke preceding local tokens. Explicit JWT bearer headers are also accepted. Mutations require the application header or configured origin. Sign-out invalidates all current local sessions for the user. Server-side middleware checks active accounts and administrator privileges on each protected request.

Successful calls return JSON and HTTP 200 or 201 except the photo stream. Errors normally have an error string. Expect 400 for invalid fields, 401 for sign-in required, 403 for insufficient permission, 404 for missing resources, 409 for conflicts, 422 for unresolved destinations, 429 for throttling and 5xx for service failures. The server limits requests to 240 per minute per client IP with tighter per-route limits. Use the frontend types in src/types/voyanta.ts and the Pydantic request models in backend/ for field details.

| Method and path | Access | Input or result |
|---|---|---|
| GET /health | Public | Checks PostgreSQL access |
| GET /auth/me | Public | User or null and unread count |
| POST /auth/register | Public | email, password (8–256 characters), displayName, optional homeCity. Returns 201 and a session directly. No email code. |
| POST /auth/login | Public | email and password |
| POST /auth/admin-login | Administrator credentials | email and password. Requires an active administrator and admin:access or wildcard before issuing a cookie. Shares the login rate limit. |
| POST /auth/forgot | Public | email. Sends a six-digit recovery code for eligible accounts. Resend after 60 seconds. |
| POST /auth/reset | Public | email, code (six digits, valid for ten minutes), password (8–256 characters) |
| POST /auth/firebase-sync | Authenticated | Verified Firebase Google ID token when enabled |
| POST /auth/logout | Public | Clears local cookie |
| PUT /profile | Account | displayName, homeCity, bio or preferences |
| POST /profile/password | Account | currentPassword when set, newPassword |
| GET /locations/suggest | Public | q (2 to 120 characters). Ranked matches include name, label, kind, value, coordinates, source and correction. Submit the selected value to preserve regional context. |
| GET /destinations, /featured | Public | Optional q on /destinations resolves a single location. Without q returns the collection. /featured returns Kerala places. |
| GET /places/search | Public | q or lat and lon, category, sort (name, rating, distance or relevance), limit up to 60 |
| GET /places/:id | Public | Listing, provider sources, photographs, reviews, nearby and weather. Admin may preview hidden listings |
| GET /places/google-photo | Public, optional | Validated photo resource name |
| GET /weather | Public | lat and lon |
| POST /routes/driving | Public | Send placeIds with 2 to 28 verified venue IDs in route order. Returns points in latitude/longitude order, distanceKm, minutes and source. A 503 means no driving estimate is available. |
| GET /food/guide | Public | destination. Regional dishes can include a recipe URL, menuUrl and suggestedSpots backed by the published menu. |
| POST /places/:id/best-time | Public | Optional travelDate, preferences from the current account |
| POST /places/:id/reviews | Account with review permission | rating, title, comment and optional visitDate |
| POST /recent/:id, GET /recent | Account | Record or read recent views |
| GET /saved, POST /saved | Account | Read items or save itemType, title and one of placeId or destinationId |
| DELETE /saved/:id | Account | Remove a saved item by saved record ID |
| POST /trips/generate | Public | Request below. Returns itinerary, groundedPlaces, weather and savedTripId. Set saveToAccount to true while signed in to persist |
| GET /trips, POST /trips | Account | Read trips with activities or submit original planning fields plus returned itinerary |
| PATCH /trips/:id, DELETE /trips/:id | Account | Change title or status (planned, upcoming, completed) or delete |
| POST /chat | Public | message, optional destination, sessionId and history. Returns reply, provider, sources and sessionId. Both chat interfaces use the travel-only gate. |
| GET /chat/sessions | Account | Up to 15 recent sessions with messages |
| GET /notifications | Account | Inbox |
| PATCH /notifications/:id/read, POST /notifications/read-all | Account | Mark one or all read |

### Discovery filters

The Explore list and map share GET /places/search. Accommodation accepts `stays`, `hotel`, `resort` and `homestay`. Restaurants use `restaurant` and cafes use `cafe`. The combined API category remains `food`, while the cuisine tab reads GET /food/guide. Things to Do uses `experiences` for the combined results and `sightseeing`, `adventure`, `nature`, `cultural` or `activities` for individual filters. These themes are derived from reviewed place IDs and the stored name and category. They do not confirm opening hours or availability. Original provider categories are preserved.

Example POST /api/trips/generate

```json
{
  "originCity": "Thrissur",
  "destinationName": "Munnar",
  "additionalDestinations": ["Kochi"],
  "roundTrip": true,
  "startDate": "2027-03-21",
  "endDate": "2027-03-23",
  "adults": 2,
  "children": 0,
  "budgetAmount": 18000,
  "currency": "INR",
  "travelType": "cultural",
  "transportPreference": "car",
  "accommodationPreference": "hotel",
  "foodPreference": "local",
  "interests": ["architecture", "nature"],
  "specialRequirements": "",
  "saveToAccount": false
}
```

The planner splits 1 to 365 inclusive dates across the ordered destinations, assigning any extra days to the first stops. Omit `additionalDestinations` for a single destination. Set `roundTrip` to return to the origin on the last day. The return requires no extra destination entry. The solo style requires one adult and no children.

Each day includes `transfers` and a date-specific weather note. Driving times are OSRM estimates. Straight-line distances are labelled when a road route is unavailable. Each budget category contains daily group spending targets in `daily`. Accommodation covers nights only. Actual costs and availability require separate checks. Send the original route fields and the returned itinerary to POST /trips to save the plan.

### Longer plans

POST /trips/generate with Accept application/x-ndjson and saveToAccount false sends newline-delimited JSON progress records containing completed, then the usual result object. Accumulate whole lines across network chunks. The React planner uses this for trips longer than a week. Plain JSON and direct-save requests retain the original response format and limit the time spent waiting for model batches. Local scheduling fills uncovered dates. The summary identifies mixed generation.

Optional rates fields are room, food, local, fare and activities (whole values from 0 to 10000000). Supply the same rates when saving. The itinerary includes projectedTotal, budgetWarning, and projectedCost on each budget line. Each budget line includes dailyEstimates in whole units of the chosen currency. The estimatedRange and daily fields are allocation targets within the requested cap. Only matched dates receive a weatherNote. Missing forecasts yield an empty string.

## Administrator endpoints

| Method and path | Payload or result |
|---|---|
| GET /admin/overview | Counts, duplicate candidates, provider configuration and audit log |
| GET /admin/users, PATCH /admin/users/:id | Users and roles, update roleName or isActive |
| GET /admin/places | Optional q, latest 80 listings |
| POST /admin/places | name, category, city, country, latitude, longitude, sourceUrl and optional website. Pending publication |
| PATCH /admin/places/:id, DELETE /admin/places/:id | isVerified publication flag, description or website, or delete |
| POST /admin/duplicates/merge | keepId and mergeId. Reassigns associated records transactionally |
| PATCH /admin/destinations/:id | isFeatured, isTrending or seasonTag |
| GET /admin/reports | Reviews, trips, notifications, destinations, permissions, usage counts and destination counts |
| POST /admin/manage | area and id. Reviews, Trips and Notifications delete one record. Destinations toggles featured status. Permissions toggles review creation for a non-admin role. Send requires recipient user id and message |

## Trip estimates and assistant output

Supported currencies are USD, EUR, GBP, INR, JPY and SGD. Each budgetBreakdown item has category, percent, estimatedRange and notes. The spending targets allocate the entire cap across five categories. The separate projected expenses are derived from room nights, people, meals, travel legs, activities and a 10% contingency. Currency changes do not perform FX conversion. Save the generated itinerary unchanged. The server rejects altered totals or invalid allocations. Regenerate after editing your trip inputs.

Chat returns provider, reply, sources, sessionId and groundedPlacesCount. Gemini citations are resolved from the supplied place IDs on the server. The local guide is identified when generation or validation fails. Provider configuration is visible to authorized administrators at GET /api/admin/overview. The public documentation contains no credentials.

Place responses can include officialUrl, menuItems, stayType and photoSource. Only confirmed accommodation records expose bookingUrl. The food guide labels each item with its source and includes a URL for published menu selections. Saved trip practicalTips include budget and backup alternatives. The server rejects duplicate venue IDs within a day and restores venue names, coordinates and published admission information from the catalogue before saving.


### Location discovery

Use the shared debounced input for suggestions. It queries the local catalogue, GeoNames via Open-Meteo and Photon. Public Nominatim is reserved for submitted lookups. Keep a single local API worker for process-local request pacing. See the [Nominatim policy](https://operations.osmfoundation.org/policies/nominatim/).

GET /places/search reports `ok` for matching listings, `unknown` for unresolved locations, `empty` for a resolved location without matches and `unavailable` when failures prevent a conclusive empty result. Online search uses live provider responses. The status does not guarantee exhaustive coverage or current availability. Relevance considers article links, available page views, heritage, site type, photographs, locality and distance. These are proxies for public interest, not visitor counts. Attraction search starts at 5 km and widens to 12 km when fewer than six distinct major sights qualify. A final pass up to 18 km is limited to selected natural landmarks with a coordinate-bearing Wikipedia article and a lead image reference. Distance, rating and name sorting remain explicit alternatives.


### Planner, preferences and review behavior

- Trip days reserve the first morning of an arrival and the final evening of a return when possible. For flights, allow airport and ground transfers. A straight-line distance is not a flight route. Road durations are driving estimates only.
- Activities with `category=flexible` have no verified venue ID. Coordinates indicate a general area. Exclude those activities from directions and map pins. A stay is selected for each night when available. When a venue's listed closing time conflicts with a meal slot, the planner can substitute an alternative.
- The existing preference `weatherAlerts` controls itinerary forecast retrieval. The legacy `emailNotifications` field controls in-app notifications when saving a trip. No email delivery is implied.
- POST /places/{id}/reviews accepts rating, title, comment and optional visitDate. Future visit dates return HTTP 400. Planned visits belong to the separate best-time endpoint.
- The default local preview uses http://localhost:4173. The API accepts it for the default local development origin. Production uses explicitly trusted HTTPS origins.


### Operator evidence

The cuisine tab displays menu links only for dishes with a supplied menuUrl. The regional guide links to [Malabar Cafe](https://www.hyatt.com/content/dam/hotel/propertysites/assets/grand/cokgh/documents/en_US/dining/malabar-cafe/GHKB-Malabar-Cafe.pdf) and [The Rice Boat](https://assets.tajhotels.com/en-in/hotels/taj-malabar-cochin/restaurants/the-rice-boat/the-rice-boat-menu.pdf). Third-party availability and pricing may change. A property redirect opens the operator's website. It does not reserve a room.
