# VOYANTA AI

The React and TypeScript dashboard runs at [localhost:3000](http://localhost:3000). The backend is Python FastAPI on [localhost:8000](http://localhost:8000/api/health). Explore the API in [Swagger UI](http://localhost:8000/docs), [ReDoc](http://localhost:8000/redoc), or [API.md](API.md). The OpenAPI document is available at [/openapi.json](http://localhost:8000/openapi.json).

## Overview and features

VOYANTA AI is a Kerala-first travel dashboard for worldwide destination discovery and itinerary planning. Guests can compare accommodation, restaurants and regional dishes, browse attractions, check weather and plan solo or group travel. Signed-in travelers can keep saved places, edit trip copies, export itineraries, review venues and manage preferences. Administrators use a dedicated sign-in to moderate content and manage accounts and permissions.

## Technology stack

| Layer | Implementation |
|---|---|
| Browser | React, TypeScript, Vite, Tailwind CSS and Leaflet |
| Server | Python, FastAPI, Pydantic, SQLAlchemy Core, Alembic and PostgreSQL |
| Access control | Argon2id, JWT cookies, database roles and permissions |
| Travel services | Gemini, OpenStreetMap, Photon, Nominatim, Overpass, Open-Meteo, OSRM and Wikimedia |
| Testing | pytest, FastAPI TestClient, Playwright and Microsoft Edge |

## Windows PowerShell

Use the project root for all commands. This setup was tested with Python 3.14, Node.js 24, PostgreSQL 18 and Microsoft Edge on Windows. Node is used for React tooling and Playwright. PostgreSQL is the only required data service. No Docker, Redis, administrator shell, global pip install or PowerShell execution policy change is needed.

### Resume this workspace

The virtual environment, package installation and local PostgreSQL database are already configured here. After restarting Windows use two terminals. Skip startup for any service already running. The project database on the Windows PostgreSQL service is named voyanta and uses port 5432. The original cluster at 55439 is separate. Only use one database for application writes.

**Terminal 1 | FastAPI**

```powershell
Set-Location C:\Users\balendu\Wac\Voyanta
$env:Path += ";C:\Program Files\PostgreSQL\18\bin"
.\.venv\Scripts\python.exe manage.py db
.\.venv\Scripts\python.exe manage.py check-db
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --no-proxy-headers
```

**Terminal 2 | React**

```powershell
Set-Location C:\Users\balendu\Wac\Voyanta
npm.cmd run dev
```

Use Ctrl+C in each terminal to stop the app. The db command tests a configured external service. It starts the bundled PostgreSQL cluster only when configured for that cluster or during initial local setup. The stop command leaves external services running.

### Windows database access

The Windows service uses database `voyanta` on 127.0.0.1 port 5432. The application login `voyanta_app` inherits table and sequence privileges through `voyanta_runtime`. It cannot create databases or administer roles. Do not point the project at `postgres` or `voyanta_ai` on that service. The original project cluster remains at 55439 as a separate pre-cutover copy. Writes are not synchronized.

This installation keeps the previously verified administrator and original cluster credentials in `postgres-maintenance.local` and `postgres-original.local`. Windows encrypts the passwords for this Windows account and computer. Protect the files and retain independent recovery access before changing computers. Do not upload them or put maintenance credentials in the app environment.

To open an authenticated maintenance session without displaying the password, run the following from the project directory in a private PowerShell window.

```powershell
$credential = Import-Clixml -LiteralPath .\postgres-maintenance.local
$previous = $env:PGPASSWORD
try {
    $env:PGPASSWORD = $credential.GetNetworkCredential().Password
    psql -X -w -h 127.0.0.1 -p 5432 -U $credential.UserName -d voyanta
} finally {
    $env:PGPASSWORD = $previous
    Remove-Variable credential
}
```

For this installation use `.\scripts\verify-local.ps1` with the original cluster running after building the frontend. If the original cluster is stopped, start it using `pg_ctl -D .local-db -l .local-db/server.log -w start`. Add `-ApiOnly` to the verification script for backend checks. Other installations can run `python -m backend.verify` with a separate test login permitted to create disposable databases. This wrapper passes the original cluster login only to the test process. It leaves the runtime settings intact.

### Environment and service boundaries

Use .env.example as a reference. Keep actual credentials in ignored local environment files or injected environment variables, and restart both processes after changes. Existing process variables take priority over .env. Check any inherited SQL_* and SMTP_* settings before starting. Leave maintenance credentials out of runtime configuration.

- PostgreSQL uses SQL_HOST, SQL_PORT, SQL_DB_NAME, SQL_USER and SQL_PASSWORD. The backend and Alembic read the same configuration. Use an owner connection for migrations when schema changes are pending. The runtime role needs public schema usage, DML on application tables, sequence usage and read access to the migration version. It does not need superuser or database creation rights. Run migrations separately. They do not seed or overwrite travel data. A fresh test installation may explicitly run python -m backend.seed.
- Vite uses API_PROXY_TARGET for the FastAPI upstream and FRONTEND_HOST / FRONTEND_PORT for its listener. Keep APP_URL set to the browser-visible origin. Only public Firebase settings belong under VITE_. For separate service networks adjust the internal hostnames independently from the public origin. The health endpoint is GET /api/health. No container setup is required.
- SMTP uses SMTP_URL and MAIL_FROM. For Gmail use the full percent-encoded email as the username and a Gmail app password. Use smtps on 465 or smtp with STARTTLS on 587. Keep the sender consistent with the authenticated address. SMTP_TIMEOUT_SECONDS defaults to 25. Run .\.venv\Scripts\python.exe manage.py check-mail to verify TLS and authentication without sending email. Failure logs identify the stage, exception class and SMTP status. No code or raw server response is logged.
- The integration suite creates a temporary PostgreSQL database. Run it with disposable test infrastructure and database creation privileges, never by elevating the production app login. Do not copy .env, the local PostgreSQL files, backups or test artifacts into a deployment.

### Deployment checks

- Run the API from the project root with injected server variables. Keep the frontend build independent of database, SMTP, JWT and Gemini secrets. Serve the Vite build with SPA history fallback and proxy `/api` to FastAPI. Set `APP_URL` and allowed origins to the public HTTPS address before enabling `APP_ENV=production`.
- Keep PostgreSQL and backups on separate persistent storage. Use the intended database host from the runtime network. Run migrations once with an owner account and start the API with the restricted runtime login. Run `python manage.py check-db` and check `/api/health` through the public proxy.
- Run `python manage.py check-mail` under the same account, environment and network policy as FastAPI. A successful check on a different machine or in a different shell does not establish backend access. Gmail transport can switch between TLS on 465 and STARTTLS on 587 for connection failures before authentication. A denied socket requires outbound access. Check the backend log for the failed stage. Delivery is never retried automatically after submission.
- For an optional public-data smoke test, run `node tests/live-discovery.mjs` with the local frontend and API running. Set `VOYANTA_SCREENSHOTS=1` to write screenshots under `test-results`. This exercises live providers and may encounter quotas. The regular isolated suite does not contact these providers.

### Install on another Windows laptop

Install Python, Node.js and PostgreSQL client/server tools using approved office software. Add the PostgreSQL bin directory to PATH in the terminal. Psycopg runs in Python mode with libpq from that directory. This avoids the optional binary driver blocked on this laptop. If native packages are restricted, request approved Python wheels from IT. Use npm.cmd instead of the PowerShell wrapper and call the venv executable directly.

```powershell
$env:Path += ";C:\Program Files\PostgreSQL\18\bin"
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m pip check
npm.cmd ci
```

For a new isolated installation, run the two terminal blocks above from the new root. With no .env present, manage.py db initializes .local-db with SCRAM passwords and generates private .env credentials. The database owner is for loopback-only development. Store the credentials securely. Never copy a live database directory between machines. Transfer a logical backup instead.

For an independently managed PostgreSQL instance skip manage.py db and manage.py stop. Use an existing VOYANTA database with a backup or create an empty database. On a new installation only, run the following once.

```powershell
createuser -U postgres -P voyanta_app
createdb -U postgres -O voyanta_app voyanta
Copy-Item .env.example .env -NoClobber
.\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_hex(32))"
notepad .env
```

Set SQL_HOST, SQL_PORT, SQL_DB_NAME, SQL_USER, SQL_PASSWORD, APP_URL and JWT_SECRET. Use the generated value as JWT_SECRET. The old SESSION_SECRET is supported as a fallback. Configure SQL_SSLMODE=verify-full and trusted certificates for a remote deployment. APP_URL must match the browser origin. CORS_ORIGINS accepts additional trusted origins separated by commas. No wildcard is allowed. The Vite development server and preview proxy /api to 127.0.0.1:8000. Serve the compiled frontend behind an equivalent reverse proxy for deployment.

### Migrations and existing accounts

```powershell
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe -m alembic current
```

Alembic revision 0001_baseline uses the original PostgreSQL DDL on an empty database. It adopts existing VOYANTA tables without rebuilding them and rejects an incomplete baseline. Revision 0002_rbac preserves the old permissions view as legacy_permissions, creates permissions and role_permissions tables, and copies role assignments. The original roles.permissions JSON is retained for compatibility. Revision 0003_inr changes the default currency for new records. Revision 0004_routes adds return trips, additional destinations and daily transfers. Runtime permission checks read the normalized tables on every authenticated request. The database also retains the original hotel and restaurant views over places. SQLAlchemy Core reflects the schema and SQLAlchemy sessions wrap each request in a transaction. Revision 0005_email_codes stores short-lived OTP digests. Applying migrations does not seed a travel catalogue.

For further changes use `.\.venv\Scripts\python.exe -m alembic revision -m "describe change"`, write and review the upgrade, and run manage.py migrate. Back up before upgrading. These adoption migrations are forward-only. To recover, restore the backup to a separate empty database, verify it, then point the app at it. Keep dumps out of public and Git. For the active Windows database, use a private PowerShell window and protect the resulting dump.

```powershell
$credential = Import-Clixml -LiteralPath .\postgres-maintenance.local
$previous = $env:PGPASSWORD
$backup = Join-Path $HOME ("voyanta-" + (Get-Date -Format yyyyMMdd-HHmmss) + ".dump")
try {
    $env:PGPASSWORD = $credential.GetNetworkCredential().Password
    pg_dump -w -h 127.0.0.1 -p 5432 -U $credential.UserName -d voyanta -Fc -f $backup
    if ($LASTEXITCODE -ne 0) { throw 'Backup failed.' }
    pg_restore -l $backup
} finally {
    $env:PGPASSWORD = $previous
    Remove-Variable credential
}
```

Sign in again after migration. Existing scrypt password hashes are verified with the original parameters and upgraded to Argon2id on successful login. Public signup always assigns the user role. Authentication uses seven-day HS256 JWTs in HttpOnly SameSite=Lax cookies. Logout, password reset and role changes invalidate prior local sessions. Email syntax is validated. Registration creates a password account immediately without proving mailbox ownership. Only password recovery sends a six-digit email code. Never rely on a self-entered email alone to grant admin access. After confirming the account identity, an authorized database operator can promote a registered account with the following command. Replace the example address and sign in again.

```powershell
.\.venv\Scripts\python.exe manage.py admin you@example.com
```

### Create or recover a local administrator

In interactive PowerShell, run these commands from the VOYANTA directory. Confirm the database name and port before entering credentials. The status command reads the connected PostgreSQL server and checks the live role permissions.

~~~powershell
.\.venv\Scripts\python.exe manage.py db
.\.venv\Scripts\python.exe manage.py admin-status
.\.venv\Scripts\python.exe manage.py create-admin
~~~

Enter a new email address you control. Use a unique password of 15 to 256 characters, press Enter, then confirm it and press Enter again. Python 3.14 displays asterisks. Earlier versions may display nothing as you type. Do not pass the password as an argument or pipe it into the command.

Wait for **Administrator created**. The command checks the committed account, role and Argon2id password in a new database session. If interrupted, check the account before retrying. Existing email addresses are rejected. The promotion command above applies only to an existing active account whose ownership you have verified.

~~~powershell
.\.venv\Scripts\python.exe manage.py admin-status you@example.com
.\.venv\Scripts\python.exe manage.py reset-admin
~~~

Run reset-admin only when you intend to replace an active administrator’s password. It revokes previous local sessions and clears outstanding password recovery links. Administrator recovery links are never sent to the development console. No migration or server restart is required after creation or reset.

Open [Administrator sign in](http://localhost:3000/admin). The page has no signup option. If a regular account is signed in, choose **Sign out and switch accounts**. Access requires an active administrator role with the database permission for admin access or its wildcard equivalent.

### Long trips and costs

Both endpoints count the departure and end dates. A day trip has one day and no overnight stay. A 365-day plan has 364 nights. The planner requests at most seven dates per Gemini call, with up to 53 calls for a year. Each batch uses the full route and budget, but only its own dated stops. Progress appears for long trips. Cancel stops further batches after the active request. If the service times out, returns invalid stops or dates, or runs out of quota, the local schedule covers the affected days. The planner keeps one stay per destination when possible and reserves time for arrivals and returns. It distributes available sights across days. Flexible time is explicitly labelled and excluded from driving routes. Meals and overnight stays can repeat.

The planner uses the exact matching Open-Meteo destination dates from its seven-day feed. Later days have no weather note. Regenerate closer to departure to obtain updated forecasts. Saved itineraries retain the notes available at generation time.

Under **Adjust estimated costs**, enter whole amounts in the selected currency for lodging per room per night, daily meals, local transport and visits per person, and the average transfer fare per traveler per leg. Blank fields use illustrative allowances. The model assumes two people per room, counts children as full travelers, includes the return fare when selected, and adds 10% for contingencies. The allowances are not destination-specific quotes or exchange rates. Compare with actual rates before booking. Estimated expenses can exceed your cap. The daily breakdown places each fare on the departure, onward or return date, with both fares on a same-day return. The separate daily spending targets always total the requested budget.

Existing PostgreSQL tables store the ordered days, activities, transfers and budget JSON. No destructive schema changes or new services are needed. Only POST /api/trips accepts up to 4 MiB for saving long itineraries.

### Provider settings

- Set GEMINI_API_KEY only in the backend environment and choose a GEMINI_MODEL supported by the account for generateContent with JSON responses. Travel inputs, recent trip context and preferences may be sent to Gemini. Model output needs human review. Generated stops are matched to retrieved IDs. Without a usable key the planner labels its local template and chat returns catalogue guidance. Dates support 1 to 365 days. Budgets are spending targets in the selected currency. Whole yen or minor currency units are distributed by largest remainder. Shares add to 100%, with no hotel allocation for day trips. Per-person targets count each adult and child equally. The overnight target covers the whole group. Fares, inventory, taxes and room rates are unavailable.
- Set SMTP_URL to an authenticated smtps:// URL or smtp:// with STARTTLS and set MAIL_FROM. Only password recovery requires working SMTP. Allow outbound TLS from the API process to the SMTP host and check the spam folder if a message was accepted but has not arrived. Six-digit codes expire after ten minutes, allow five attempts and can be resent after one minute. Codes are never printed. Run the Alembic upgrade to head before starting FastAPI.
- Google sign-in uses optional public Firebase web app configuration in .env.example and verified Google ID tokens. Never use a private key in a VITE_ variable. Google Places is disabled unless GOOGLE_BILLING_APPROVED=true and a server-side key is configured. No billing was enabled. Maps use Leaflet with [OpenStreetMap standard tiles](https://operations.osmfoundation.org/policies/tiles/) for interactive views. Do not bulk download or prefetch tiles.
- Online search uses submitted Nominatim lookups, Open-Meteo geocoding, Photon, Overpass and Wikimedia. Provider results are filtered by location and category. PostgreSQL provides stable IDs, moderation, saved items and history. Empty online searches do not fall back to the seeded catalogue. Weather comes from Open-Meteo. Starter credits and exact property links are in catalog.json, extra.json and Help. Only use the listed official hotel links to check availability. No bookings are made. Dashed map lines show stop order. Select Show driving route to request an estimated distance, duration and road geometry for the day's verified stops from OSRM. Driving directions exclude flexible activities and live traffic. Directions links open externally. Data and photos depend on coverage. Use OFFLINE=true to suppress backend discovery, weather and AI calls. Live tiles, Swagger UI and ReDoc assets require web access.
- Use the free services for small educational demos subject to [Nominatim policy](https://operations.osmfoundation.org/policies/nominatim/), [OSM attribution](https://www.openstreetmap.org/copyright), [Open-Meteo terms](https://open-meteo.com/en/terms) and [Unsplash licence](https://unsplash.com/license). Configure PROVIDER_AGENT and NOMINATIM_URL for your deployment. Before public use review provider quotas, media licensing, retention, privacy and monitoring. Use APP_ENV=production, HTTPS, a least-privilege DB role, backups and shared rate limits for multiple workers. Local caches and throttling are per process.

### Live provider checks

Keep OFFLINE=false for live discovery. Gemini Google Search grounding for compatible chat models requires explicit opt-in with GEMINI_SEARCH_GROUNDING=true. Confirm applicable fees and quotas first. Google Places requires GOOGLE_PLACES_API_KEY and GOOGLE_BILLING_APPROVED=true. Leave both integrations disabled without billing approval.

Keep the private key in the ignored root .env file under GEMINI_API_KEY. Leave GEMINI_MODEL=gemini-3.1-flash-lite unless your project requires a different model. Confirm the quota and billing settings in [AI Studio](https://aistudio.google.com/apikey) before enabling it. Restart FastAPI after changing .env. The admin provider table shows the model capability check. The check calls [models.get](https://ai.google.dev/api/models) with a key header and looks for generateContent. It never displays the key. Generation may still fail due to quota, unsupported JSON output or provider availability.

Run the following command from the project root after migrations and seeding. It queries public Kyoto locations. With a supported key it also makes two real guest requests for chat and planning, consuming quota and writing normal audit events. Check that chat reports Gemini and plan generation reports True. A local fallback is not a successful Gemini test.

```powershell
.\.venv\Scripts\python.exe -m backend.check_providers
```

The public [Overpass instances](https://wiki.openstreetmap.org/wiki/Overpass_API#Instances_with_global_data_coverage) can be busy or unavailable. The default tries overpass-api.de and then Private.coffee. Set OVERPASS_URL to an approved interpreter endpoint if needed. Photon and Wikimedia can return results independently. Set OSRM_URL to an alternative base URL if the [OSRM demo](https://github.com/Project-OSRM/osrm-backend/wiki/Demo-server) is unavailable. Requests to Nominatim and OSRM are spaced at least 1.1 seconds apart per process. Run a single worker for this demo. Repeated provider calls are shared only within one HTTP request. A new search makes fresh requests subject to provider cooldowns. Live attraction search starts within 5 km. If fewer than six distinct major sights match, it expands to 12 km. A final search up to 18 km accepts only selected natural landmarks with a geotagged Wikipedia article and lead image reference. Stays and dining remain within 12 km. Run `./scripts/verify-local.ps1 -LiveLandmarks` on the configured Windows test cluster to inspect the first results and photo coverage for four destinations without writing to the application database. Name and category matches do not establish current rates, hours or availability. The app keeps database identifiers and provider links for bookmarks, routes, administration and saved trips. A failed lookup returns an empty state or error. Existing records remain in PostgreSQL. A provider throttle pauses fresh lookups for that host according to Retry-After or a default cooldown.

### Real discovery checks

Run from the project root with the local PostgreSQL server running. Each command creates an isolated database, runs migrations without seeding, then drops only its temporary database. The first uses live provider and configured Gemini quota. The browser check uses the production build and Edge. Both disable optional paid integrations.

```powershell
.\.venv\Scripts\python.exe -m tests.live_discovery
npm.cmd run build
.\.venv\Scripts\python.exe -m tests.live_discovery --browser
```

The reports live-discovery-report.json and live-browser-report.json contain UTC response times, provider hosts and result counts. These are retrieval times, not a guarantee of when a provider last surveyed a place. Neither file is an application data source.

### Catalogue and data quality

For offline tests and stored records the Kerala collection uses kerala.json and Wikimedia Commons photographs. The planner also has OpenStreetMap references for Manali and Kasol. Worldwide searches and the reviewed Kyoto collection in backend/catalogue.py remain available. Fresh seed runs import it. To add the references to an existing seeded installation, run `.\.venv\Scripts\python.exe -m backend.catalogue`. The import matches existing provider IDs and adds missing records without dropping tables. Restart FastAPI to pick up reference changes. Existing unclassified buildings and rental points that were incorrectly returned as attractions are excluded from public discovery.

- The booking action opens a matched operator page. Check the property, dates, cancellation policy, taxes and final price there. No on-site checkout, scraped room rates or live availability are provided.
- The guest stay filter includes hostels and guest houses. It does not establish that the owner lives on the premises.
- Published menu examples link to the restaurant. Gemini dish ideas are displayed separately and cannot establish availability or allergen safety.
- Temple suggestions use published hours, with date-specific forecasts only inside the Open-Meteo window. They cannot predict queue length, exceptional closures or hourly conditions.
- Photo sources and licences are listed in Help. Cards without a matched photograph show a category icon. Maps open through location and route controls. Straight-line distances use the search centre or location supplied by the user. The OSRM button calculates driving estimates using verified stop coordinates.
- Service limits and project quotas still apply. No paid API is enabled by these changes.

## Production frontend and local preview

Start FastAPI and PostgreSQL first. Run these commands in a separate terminal from the project root.

~~~powershell
npm.cmd run lint
npm.cmd run build
npm.cmd run preview -- --host localhost --port 4173 --strictPort
~~~

Open [the compiled frontend](http://localhost:4173). Preview serves dist and proxies API requests. The default local backend accepts this preview origin with APP_URL set to http://localhost:3000. A custom local origin may require adding the exact preview URL to CORS_ORIGINS. Keep production origins on HTTPS. For deployment, serve dist through a web server with SPA navigation fallback and proxy /api to FastAPI. Vite preview is intended for local verification.

## Known limitations

- Currency selection changes the units and allowance presets. It does not convert a quote. Verify actual prices, especially intercity fares and room charges. An estimate below a spending cap does not establish affordability.
- OSRM provides a driving comparison without traffic. Confirm transit schedules, airport transfers and service availability. The suggested activities can require rescheduling. Some venue hours are unavailable or too complex to validate automatically.
- Public provider outages and quotas can limit results. Weather depends on the provider forecast window and the itinerary advisory preference. News, crowd levels and availability are outside the data supplied by the app.
- Trip notifications are in-app. Verification of external SMTP delivery and optional Google sign-in requires independently configured accounts.

## Verification

```powershell
npm.cmd run lint
npm.cmd run build
$env:TEST_VITE = "false"
.\.venv\Scripts\ruff.exe check backend tests manage.py
.\scripts\verify-local.ps1
```

The verification runner requires a local PostgreSQL role with CREATEDB, a free port 31987 and Edge for the browser suite. It creates a randomly named database, applies migrations, checks every OpenAPI route, runs Playwright against the built React frontend and removes only its temporary database. Use --api-only to omit Edge. Mail delivery is intercepted and external provider calls are disabled in this suite. Credentials and paid provider access must be validated separately. The npm shortcuts for Python tasks require the venv on PATH. The explicit commands above work without activation.

With Vite running on localhost port 3000, use the following in a separate PowerShell window to verify the current frontend sources without rebuilding.

```powershell
$env:TEST_VITE = "true"
.\scripts\verify-local.ps1
```

For a demonstration, sign up, bookmark Munnar, explore Kerala on the map and generate a Thrissur to Munnar itinerary. Add Kochi as an optional second destination and select Round trip to end in Thrissur. Separate multiple extra cities with semicolons. Choose 1 to 365 days, with at least one day per destination. The INR budget applies to the whole party. Existing account currency preferences take priority. Save the itinerary. Open My Trips to download or share the plan. Use the Admin Console with a separately promoted account to inspect role permissions, publication, reviews, reports and audit history.


## Version control on a shared workstation

The current directory is untracked inside a parent repository. For independent history, create a private repository in a new folder outside that worktree. Copy only reviewed source files, test files, migration scripts, public assets, configuration templates, lockfiles and documentation. Include the root catalogue JSON files and guide_photos.json. Keep .env, personal settings, .local-db, local snapshots, credentials, signing keys, .venv, node_modules and dist out of the repository. The .env.example template should contain placeholders only.

Initialize Git in the new folder. Check the root with `git rev-parse --show-toplevel`, preview files with `git status --short --untracked-files=all` and stage explicit reviewed paths. Inspect `git diff --cached` and run your organization's approved secret scanner before the first commit. Do not initialize or stage at the shared parent root.
