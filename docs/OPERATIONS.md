# VenueFlow operations

## Environments

Use separate Postgres instances, Auth projects, storage buckets and provider accounts for development, automated tests, staging and production. Compose defaults to one Spring process plus an Nginx frontend. Nginx proxies the API and disables buffering for event streams. No Redis service is required for a single API instance. The outbox uses row locks in PostgreSQL. Server-sent notifications and request counters are process-local. Multiple replicas require a shared rate limiter and cross-instance notification transport. Polling refreshes open guest pages even after a missed notification.

## Supabase

1. Deploy the Java service and web container on a Docker host with HTTPS ingress. The Supabase project hosts the database and Auth. The two containers require a separate runtime.
2. Start with .env.example and store real configuration outside Git. Set SPRING_PROFILES_ACTIVE=production and VITE_LOCAL_AUTH=false. Use SUPABASE_URL and a publishable key from the same project. Set PUBLIC_URL to the browser origin, with no trailing slash. Restrict allowed Auth confirmation and recovery redirects to that origin and /?reset=1. Configure SMTP and test confirmation, refresh, sign-out and reset before admitting users.
3. Set DB_URL to a TLS JDBC direct or session-pooler URL, DB_USER to the appropriate schema owner and DB_PASSWORD to its password. Use a verified server certificate. Do not share the database role with clients. The private venueflow schema has RLS with no client policies. Spring performs authorization before using its owner connection. Keep venueflow out of the Data API. Do not use a service key in Vite.
4. For a new empty database keep DB_BASELINE=false. For a database preloaded outside Flyway, check each migration against src/main/resources/db/migration and verify that no Flyway history exists. Only on the first startup set DB_BASELINE=true and DB_BASELINE_VERSION to the last verified version. Use 9 only for a database with all nine migrations. Reset DB_BASELINE to false immediately. Flyway-managed environments should keep the existing history. Never baseline a different or incomplete schema.
5. Set ADMIN_UID to a verified Supabase Auth user ID. The platform menu is accessible through Account. Use separate test and production administrators. Workspace administrators have no platform privileges.
6. Run `docker compose up -d --build api web`. Check `docker compose ps` and /api/v1/public/health. Keep port 8088 private behind the ingress. Configure real client addresses only from trusted proxies. Enforce an independent request body limit and appropriate visitor rate limits at that ingress. Monitor 401, 403, 409, 429 and server errors. Do not log authorization headers, invitation URLs, upload bytes or payment payloads.
7. Test a private and a public invitation, QR route, team grant and revocation, withdrawal of a publication and approved photo retrieval. Validate each route in the actual venue. Map lengths are estimates without indoor positioning.

## Photos and retention

Without STORAGE_SECRET, normalized JPEGs and thumbnails stay in the private database. To enable object transfer, create a **private** bucket named venueflow-photos, permit only image/jpeg, deny browser access and set a server-only Supabase secret key in the Spring environment. Never make this bucket public. The worker checks the bucket before uploads, uses workspace/event/photo paths and clears the original database bytes only after successful upload. Thumbnails stay in Postgres. The API checks publication or staff access before returning bytes. The deletion trigger queues object removal including event cascades. Monitor media_cleanup, pending transfers and provider logs. Keep the same private bucket connected until the queue drains. Check for orphan objects after restoring a database or after an interrupted transfer.

PHOTO_RETENTION_DAYS=0 disables expiry. A positive integer permanently removes older photos in an hourly job. Agree the retention period with the event owner before enabling it. Enquiries expire after 90 days. Guest data is retained in historical revisions until the archived event is deleted. Honor erasure obligations across exports and backup lifecycles.

## Gateway activation boundary

The source for a separate Supabase Edge Function is under supabase/functions/venueflow-gateway. Live gateway deployment and vendor activation require explicit approval. Payments and message delivery start disabled. Keep them off until approved merchant test credentials, verified sender identities, rate settings, currency support and callback tests are in place. No credentials are shipped.

The gateway uses its own authentication because external vendor callbacks do not send Supabase user tokens. GATEWAY_URL is its full HTTPS origin and function path. Set different random GATEWAY_TOKEN and WEBHOOK_TOKEN values of at least 32 characters in the API and gateway. The gateway uses VF_API_ORIGIN for the HTTPS application origin. Keep gateway secrets in the function's environment, never in browser configuration. The gateway must be able to reach /api/v1/public/gateway. Restrict callbacks at the network edge where possible.

| Adapter | Configuration and callback path relative to the function |
| --- | --- |
| Flutterwave v3 | FLW_SECRET_KEY, FLW_SECRET_HASH, FLW_CURRENCIES as an explicit comma-separated allowlist. Use /flutterwave for charge.completed callbacks. Confirm account-specific support before listing currencies. |
| Twilio SMS | TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM. Delivery callbacks use /twilio and the exact configured gateway URL. |
| WhatsApp Cloud | META_VERSION, META_PHONE_ID, META_TEMPLATE, META_LANGUAGE, META_TOKEN, META_APP_SECRET, META_VERIFY_TOKEN. Configure /meta for verification, status and opt-out messages. Use an approved body with guest name, event name and invitation link in that order. |
| Resend | RESEND_API_KEY, RESEND_FROM, RESEND_WEBHOOK_SECRET. Configure /resend for signed delivered, bounced and failed events. |

Use only opted-in recipients. A callback never supplies the credited amount. Spring independently asks for verification by order reference before checking amount and currency and recording a credit or subscription. Billing uses workspace currency with no implicit conversions. The CSV invoice is an order record, without tax calculation. Failed or ambiguous sends move to Review and keep the amount reserved. Compare them with the vendor console before any intervention. Do not replay an ambiguous delivery. Refund automation, inbound chat handling beyond WhatsApp opt-out, and reconciliation tooling remain outstanding.

## Recovery and release

Run the CI checks on an isolated database before publishing a release. Keep artifacts tagged with the commit. Rebuild frontend images after changing public configuration. Back up Postgres including Auth, object storage and configuration separately. Encrypt backups, verify retention and rehearse restoration to an isolated project with all outbound services disabled. Check event revision pointers, live seating counts, media references and per-currency ledger totals. Compare pending orders and outbox entries with the providers before allowing delivery. Roll back to a compatible image if necessary. Restore data to a new database instead of dropping live objects.
