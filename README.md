# VenueFlow 3D

A mobile-first workspace for designing events and guiding guests from the entrance to their chair. This repository contains an integrated application. See [BUILD_STATUS.md](BUILD_STATUS.md) for tested scope, outstanding work and launch constraints.

## Run on a local development machine

Install Docker with Compose v2. Copy the example environment and set POSTGRES_PASSWORD to a new local-only password. Keep DB_PASSWORD empty to use the same local password. The local profile stores development accounts in PostgreSQL and sessions in memory. Restarting the API signs those users out.

```sh
cp .env.example .env
# Set POSTGRES_PASSWORD in .env first.
docker compose --profile local up --build
```

Open [localhost on port 8088](http://localhost:8088). Select **Start planning**. For a first event, start with Elegant Ballroom. Edit the studio, import a guest CSV and confirm the auto-seat suggestions. Add menu and program items under Details, then publish. Copy a private link from the guest record to try check-in or photo upload. Use test data locally. Never expose the local profile to the internet.

Sample CSV with fictional names and no contact information

```csv
name,group,category,rsvp
Asha Mushi,School,Friends,Confirmed
Zuri Kato,School,Friends,Pending
```

## Run from source

Use JDK 21, Maven 3.9, PostgreSQL 17 and Node 24. Start a disposable PostgreSQL database. Export DB_URL, DB_USER and DB_PASSWORD in the shell using the standard JDBC PostgreSQL URL. The database user must be able to create and own the venueflow schema. Use separate test databases. Maven does not load a Compose .env file automatically.

```sh
mvn -B verify
SPRING_PROFILES_ACTIVE=local API_DOCS=true java -jar target/venueflow-0.1.0.jar
```

In a second terminal run the web client. The development server proxies /api to port 8080.

```sh
cd web
npm ci
npm test
npm run build
VITE_LOCAL_AUTH=true npm run dev -- --host 127.0.0.1
```

Open [the development client](http://127.0.0.1:5173). With both services running, use a third terminal to run the browser journey.

```sh
cd web
npx playwright install --with-deps chromium
npm run e2e
```

Run `node preview.mjs` from web to build a self-contained local HTML preview. Its venue editing and routing use the same components as the app. Preview state lasts for the tab session. The JSON download preserves a copy. The full app persists edits via Spring and PostgreSQL.

## Architecture

- The Spring Boot 3.5.10 API uses Spring Security, typed DTOs, Spring JDBC, Flyway, Jackson and PostgreSQL. SQL and row locks keep version changes, seat assignments, wallet credits and message costs transactional. The app has a single API process with a database-backed worker.
- Supabase Auth verifies hosted accounts. The API validates each bearer token against the configured project's Auth user endpoint and checks confirmed email, suspension, workspace membership and permitted actions. Only the server has database credentials.
- The React 19 client uses TypeScript, Vite, Lucide and Three.js. Lazy-loaded 3D furniture is instanced. Both the SVG plan and the WebGL renderer use the same metric room and chair transforms. A 25 cm grid search accounts for rotated obstacles, chairs, wall clearance and wider paths. A QR code establishes the starting point. Distance is an estimate. Hosts must inspect the actual paths and emergency exits.
- The private schema stores scoped event grants, reusable venue versions, client records, support requests, communication templates, photo cleanup jobs, profiles, invitations, membership, event pointers, immutable JSONB revisions, draft guest records, published seating, attendance, moderated photos, audit actions, plans, orders, subscriptions, ledger entries, channel rates, approved model versions and queued messages. Published responses strip the guest list. Unless private invitation lookup is enabled, exact-name searches disclose table and seat. Keep the public URL private for sensitive functions. Individual actions require separate invitation codes.
- Runtime API documentation lives at [Swagger UI](http://localhost:8080/swagger-ui/index.html) and [OpenAPI JSON](http://localhost:8080/v3/api-docs) when API_DOCS=true. Default is off. [API notes](docs/API.md) cover scope, deployment and provider contracts.

## Deploy with Supabase

Read [the operating guide](docs/OPERATIONS.md) for configuration, storage, migrations, staging, rollout and recovery. A hosted database alone does not serve this application. Run both the Spring API and Nginx frontend on a container host. Keep development authentication disabled there. Use a dedicated Supabase Auth project and a TLS JDBC connection. Only baseline Flyway on a verified pre-provisioned schema.

The commercial features ship switched off. The optional [provider function](supabase/functions/venueflow-gateway) integrates with Flutterwave v3, Twilio SMS, WhatsApp Cloud and Resend. Run the controlled tests with Node 24 from the repository root.

```sh
node --test supabase/tests/*.test.mjs
```

The integration suite never charges a card or contacts a guest. Read [the build record](BUILD_STATUS.md) before enabling any service.
