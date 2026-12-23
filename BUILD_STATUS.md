# VenueFlow 3D build status

23 December 2026 · Engineering release. Production sign-off pending.

## Phase 0 audit

The working directory contained a product brief and no checkout. The connected seat12345 repository initially had no commits. A matching saved source archive contained the Spring Boot 3.5.10 and React 19 application, CI configuration and tests. Its three Flyway files matched the existing Supabase migration history exactly. The 18 original tables used a private schema with RLS. The baseline client compiled and its five unit tests passed. The original backend passed three tests on Java 21 and PostgreSQL 17.

Retained Spring Security, JDBC, Flyway, the existing PostgreSQL transactions, Supabase Auth and separate development authentication. The Vite and TypeScript client shares one scene across SVG and Three.js. Identified missing event-level scope, standalone layouts, direct provider adapters, private object storage and operational coverage. The original archive was left intact.

## Phase checklist

| Phase | Implemented and retained | Remaining work |
| --- | --- | --- |
| 1. Foundation | Auth, onboarding, workspace switching, session cleanup, seven roles, per-event grants, invite revocation, modal keyboard focus | Hosted confirmation and password recovery, full accessibility review |
| 2. Events | Event lifecycle, revision conflict checks, saved venue versions, CSV import and export, group suggestions, exclusions, locks, bulk changes, seat history | More family and relationship constraints, load testing at 5,000 guests |
| 3. Studio | Ballroom, garden, conference hall and blank room, shared scene model, 2D and 3D editing, undo, chair offsets, publishing checks, model preview | Complex mesh collisions, architectural detail and full glTF materials. The importer accepts one embedded triangle mesh |
| 4. Guest site | Published snapshots, optional invitation-only search, check-in, private codes, menu, program, photo moderation, thumbnail generation | Live Supabase Storage transfer tests, image uploads for menu and cover instead of URLs |
| 5. Arrival | Walkthrough, route arrows, indexed grid routing, QR checkpoints, wider paths, table introductions, live updates, gallery slideshow | Real venue and hardware validation, distributed event notifications |
| 6. Commerce | Message queue and templates, ledger, paid plan limits, invoice CSV, independent payment verification, signed provider handlers, WhatsApp opt-out | Gateway deployment blocked. Vendor sandboxes, automated reconciliation, refunds, tax and general incoming conversations remain |
| 7. Business and admin | Client directory, access grants, reports, plans, channel rates, suspension, support, audit, purchases and sending controls, asset library | More granular entitlements and provider management, global localization and per-client portals |
| 8. QA | Automated Java, TypeScript, browser and controlled provider tests | Hosted Auth, device and scale testing, independent security review |
| 9. Delivery | Docker, Compose, Nginx, CI configuration, API and operating guides, hosted Supabase migrations | Web and Java hosting, Docker execution, live integrations and disaster recovery rehearsal |

## Test evidence

- Java 21 and PostgreSQL 17.5 passed 9 JUnit tests. This includes tenant and role restrictions, layout reuse, collision checks, private galleries, business reports, platform controls, one-shot message claims, opt-out, subscription limits and single ledger posting.
- Vitest passed 6 tests including routes to every template chair, blocked routes, exclusions and locks. Vite produced a production build. The lazy WebGL bundle still exceeds 500 kB before compression.
- Node 24 passed 6 controlled gateway tests. No payment requests or messages were sent to real providers.
- Playwright passed 3 Chromium workflows covering mobile organizer-to-guest publication and photo approval, desktop business venue reuse and client assignment, and the WebGL fallback with a support enquiry. Browser tests used the real API, disposable PostgreSQL and local test identities.
- All nine SQL migrations ran on fresh local PostgreSQL. Six new migrations were applied after the existing three in Supabase. Verified 27 application tables with RLS, no schema usage for browser roles, both commercial controls off, zero orders and zero outbox records. The no-client-policy advisory is intentional for the private schema.

## Blocked and next verification

The live gateway was not deployed. Automatic approval review rejected live vendor access. Keep campaign and purchase switches off. Server-side secrets and vendor sandbox approval are required before activation. No production web or API host was supplied. Follow [operations](docs/OPERATIONS.md) for the deployment sequence and [API notes](docs/API.md) for route permissions. Run staging with two independent Supabase accounts, check public and invitation-only seat lookup, approve a storage transfer and verify deletion. Rehearse backup recovery before accepting production traffic.
