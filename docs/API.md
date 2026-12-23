# API and integration notes

All paths below start with /api/v1. For private routes send the Supabase access token as a Bearer token. Send JSON except for photo uploads. A version conflict returns HTTP 409. After reviewing a conflict, reload the latest draft and reapply edits deliberately.

| Method and path | Operation |
| --- | --- |
| GET /me · PUT /me | Read memberships and invites, edit name |
| POST /workspaces | Create Personal, Business or Venue workspace |
| GET or POST /workspaces/{id}/team | Team activity and invitation by email |
| POST /invitations/{id}/accept or /reject | Respond as the invited account |
| PUT /workspaces/{id}/members/{actor} | Update role or remove member |
| GET or POST /workspaces/{id}/events | List summaries or create a draft |
| GET or PUT /events/{id} | Read or version the complete event document |
| GET /events/{id}/history | List up to 100 recent revisions |
| POST /events/{id}/restore/{version} | Append a previous version as a fresh revision |
| POST /events/{id}/publish, /unpublish, /archive, /activate | Change publication state with expected revision |
| DELETE /events/{id}?revision=N | Delete an archived event and its child records |
| POST /events/{id}/attendance/{guest} | Organizer check-in |
| GET /events/{id}/photos or /photos/{id} | Review moderated JPEG files |
| POST /events/{id}/photos/{id}/Approved, /Rejected or /Delete | Moderate |
| GET /public/events/{slug} | Published event, approved plan, visible menu and program |
| GET /public/events/{slug}/floor-plan, /menu, /program, /gallery | Published resources |
| POST /public/events/{slug}/find-seat | Body with name or code. POST keeps identification out of URL logs |
| POST /public/events/{slug}/check-in | Body with code |
| POST /public/events/{slug}/photos | Multipart photo, X-Invite-Code header |
| GET or POST /events/{id}/campaigns | View rates and history or queue opted-in recipients |
| GET /workspaces/{id}/wallet | Balance, pending reservations, orders and subscription |
| POST /workspaces/{id}/orders | Request UUID and positive amount or a plan UUID |
| GET /admin | Platform counts, revenue and recent accounts |
| PUT /admin/rates or /admin/plans | Admin-managed prices |
| POST /admin/profiles/{id} or /admin/workspaces/{id} | Change suspension |

The owner and administrator can manage the workspace. Managers edit and publish. Designers change only the scene. Guest managers change only guests and attendance. Finance can access billing. Viewer and Designer responses mask guest names, private contact fields and invitation codes. Restricted team members can only open explicitly granted events and events they create. Restricted members cannot browse saved venues. The platform administrator is designated independently.

## Relay contract

The [provider implementation](../supabase/functions/venueflow-gateway/relay.mjs) is optional. See [activation and secrets](OPERATIONS.md). Production activation requires a trusted HTTPS relay. Keep GATEWAY_TOKEN and WEBHOOK_TOKEN independent, each at least 32 characters. Set GATEWAY_URL to the relay origin without a trailing slash. Configure the published site origin as PUBLIC_URL. The Java client authenticates outbound requests with a Bearer token. For callbacks, require TLS and X-Webhook-Token. Restrict inbound relay traffic at ingress. The relay must verify native vendor webhooks, reconcile ambiguous responses and keep its own provider credentials private.

- The browser opens the relay at /checkout/{order}. The relay retrieves the amount and currency from GET /api/v1/public/gateway/orders/{id} with X-Webhook-Token. The hosted checkout must use these values.
- After verifying payment, the relay calls POST /api/v1/public/gateway/payments/{id}. Spring independently requests GET /payments/{id} from the trusted relay. The JSON response includes order, unique reference, numeric amount, currency and status (Paid or Failed). Only a matching paid receipt posts credit or activates the plan. Duplicate paid callbacks have no further effect.
- Spring sends POST /messages with id, channel, destination and message, plus an Idempotency-Key matching the message UUID. The relay must enforce consent, sender policies, approved WhatsApp templates and idempotency. Return a unique reference after billable acceptance. Spring debits the configured fee once. For delivery reports call POST /api/v1/public/gateway/delivery with reference and status (Delivered or Failed).
- An ambiguous response is held for review. Do not replay a message until the provider confirms its state. The bundled optional gateway handles signed callbacks and WhatsApp opt-out commands. Refunds, general inbound chat, local tax handling and automated reconciliation remain outside its scope.

## Model catalog

Authenticated platform administrators use GET and POST /admin/assets and POST /admin/assets/{id}/Published or /Archived. Upload multipart name, category and model fields. The model must be an embedded glTF 2.0 JSON file or a GLB with one uncompressed triangle primitive. Use tightly packed positions, optional unsigned indices and no external references. Apply transforms before export. Input is limited to 4 MB and 20,000 triangles. Each new upload with the same name creates a version.

Only the extracted vertex positions and triangle indices are stored. The client uses its own materials, normalizes scale and computes normals. GET /public/assets lists published models. GET /public/assets/{id} serves validated numeric geometry for published and archived versions so previous event layouts remain available. Use only models that are cleared for public display. Draft models stay private.

## Additional routes

| Method and path | Operation |
| --- | --- |
| PUT /workspaces/{id}/members/{actor}/access | Owner or admin sets restricted and events. An empty restricted list grants no existing event access. |
| DELETE /workspaces/{id}/invitations/{invitation} | Revoke a pending invite |
| POST /events/{id}/venues | Save the specified revision and name as a new venue version |
| GET /workspaces/{wid}/venues | List stored versions without guest details |
| GET or DELETE /workspaces/{wid}/venues/{id} | Fetch scene or remove one library version |
| GET /events/{id}/guests/{guest}/seating | Up to 100 assignment changes with author and revision |
| GET /events/{id}/status | Lightweight publication and check-in status |
| GET /public/events/{slug}/stream | Server-sent publication and gallery refresh signals. Re-fetch through normal API permissions. |
| GET /public/events/{slug}/gallery/{photo}?thumbnail=true | Approved thumbnail only |
| PUT /events/{id}/templates | Save named message template |
| POST /public/gateway/claim/{id} | One-time claim for the trusted gateway. Requires X-Webhook-Token. |
| POST /public/gateway/unsubscribe | Apply a verified WhatsApp opt-out. Requires X-Webhook-Token. |
| GET /workspaces/{wid}/orders/{id}/invoice | Verified order data for CSV export |
| GET or POST /workspaces/{wid}/clients | Owner or administrator reporting and client edits |
| DELETE /workspaces/{wid}/clients/{id} | Unlink events and delete client contact |
| PUT /workspaces/{wid}/clients/events/{id} | Assign or clear an event client |
| GET /admin?search=... | Platform search, orders, message totals, audit and feature controls |
| PUT /admin/settings | Set allow_campaigns, allow_purchases and max_team |
| POST /public/contact | Submit email and message |
| GET /admin/contact or DELETE /admin/contact/{id} | Review the oldest 100 enquiries or resolve one |

A privateSearch event requires the invitation code for seat lookup. Publication controls access to the venue, menu, program and approved gallery independently of private seat lookup. Do not publish confidential information in public event fields or table labels. The complete machine-readable route inventory is in [openapi.json](openapi.json).
