# Online Deals operations

This Phase 2A implementation follows the proposed architecture and automation policy in [PR #24](https://github.com/PriceMarketPA/pricemarket/pull/24), especially its Stage 1 human-review gate, private commerce schema, and deterministic validation guidance. See `docs/PM_MASTER_PLAN.md` and `docs/PM_COMMERCE_ARCHITECTURE.md` on that branch for the roadmap and design rationale.

This is a Stage 1 foundation. All imported offers stay **Pending** and require a human review before approval and publication. The page never uses fabricated catalog content. Do not treat a test fixture as inventory.

## Routes and components

- Public feed: `/online-deals` (`online-deals.html`, currently `noindex,follow` until real approved inventory exists).
- Private admin surface: `/admin-online-deals` (`admin-online-deals.html`, `noindex,nofollow`).
- Public read and click events: `api/online-deals.js`.
- Admin sign-in, import, source configuration, and state transitions: `api/online-deals-admin.js`.
- Normalization, deterministic validation, CSV/JSON parsing: `lib/online-deals-core.js`.
- Network adapter registry: `lib/affiliate-networks.js`. It currently includes only a manual authorized-feed adapter; no network account/API is connected.
- Private tables/RPCs: `supabase/migrations/20261201000000_online_deals_commerce.sql`.

## Vercel environment variables

Existing required server-only variables:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

New admin variables (configure separately in Vercel Preview and Production only after infrastructure verification):
- `ONLINE_DEALS_ADMIN_PASSWORD`: owner-chosen password with at least 16 characters.
- `ONLINE_DEALS_SESSION_SECRET`: random secret with at least 32 characters, different from the password.

Never add these values to source, browser code, PR description, logs, CSV files, or the public environment. The login cookie is HttpOnly, Secure outside local development, SameSite=Strict, scoped to the API route, and expires after four hours. Login attempts are limited to five failures per hashed client IP per 15 minutes. Mutations require a matching trusted Price Market or Vercel Preview Origin/Host pair.

## Enable an affiliate network after acceptance

1. Confirm publisher acceptance and read the network’s current product-feed, image, price freshness, caching, attribution, redirect, and marketing terms.
2. In `/admin-online-deals`, register its name, unique slug, the server adapter, exact approved affiliate-link, retailer-page, and image-host names, price data freshness limit, and permitted tracking choice. Confirm the terms checkbox only after that review.
3. The provided adapter is `manual-import`; it accepts CSV and JSON. Adding an API/feed integration requires a reviewed server-side adapter, tests, and explicit authorization. No crawler or paid AI API is included.
4. Import a file. Each row receives deterministic validation and enters Pending; duplicate network + offer keys are skipped. Invalid rows and their reasons are shown to the authenticated operator, not the public feed.

### CSV columns

Required: `title,retailer,category,currentPrice,referencePrice,referencePriceVerified,referencePriceSource,verifiedAt,expiresAt,affiliateUrl,retailerUrl`.

Optional: `description,imageUrl,externalOfferId,currency`. Dates must be ISO-8601. Set `referencePriceVerified` to `true` only when the reference price is authorized and supported by source data. CSV must be <=1 MB and <=100 rows. JSON may be an array or `{ "items": [...] }` and has the same limits.

## Validation and lifecycle

- USD only; current price must be positive; authorized reference price must exceed current price; reference-price source/evidence is required and recorded; discount is calculated by code.
- Offer, retailer, category, HTTPS retailer and affiliate URLs, exact network host allowlist, approved source, date formats, expiry, and configured data freshness are validated server-side.
- No HTML is accepted in text fields. The public page uses DOM text nodes.
- Duplicate key is stable per network and source offer ID; if no ID is supplied, it uses normalized retailer + title.
- Status transitions are Pending → Approved → Published; Pending/Approved may be Rejected; Pending/Approved/Published may be Expired. Publishing rechecks network authorization, expiry, and freshness in both server code and a restricted SQL function.
- The public RPC returns only Published offers whose expiry is in the future. Disabling a network hides its published offers immediately without deleting them. It never returns Pending or rejected rows.
- `pm_expire_online_deals()` marks overdue Pending/Approved/Published rows Expired; the admin has an “Expire due offers” action. A future scheduler can call this function with server credentials after a reviewed scheduling change. Before then, expired items are already hidden by the public feed query.
- An audit table records imports, source setup, and status transitions. A private distribution queue accepts only already-published offers for future email/social adapters; no distribution is sent by this PR.
- Click tracking is a same-origin first-party event, not a link wrapper or redirect. It is disabled by default and enabled only if the source policy allows it. The click endpoint stores a daily-limited keyed hash of the caller IP, not the IP itself. Links go directly to the exact imported affiliate URL and use `rel="sponsored"`.

## Human approval now; automation later

This implementation is Stage 1: humans approve every offer. Stage 2 can auto-publish only for explicitly approved networks and offers passing deterministic checks; exceptions remain pending. Stage 3 can automate authorized discovery, verification, publishing, expiration, and compliant marketing distribution, with exception-based human review. Routine checks use deterministic code; no LLM calls are needed. Any future AI feature is optional, budget-capped, and prohibited from creating prices, reference prices, claims, links, or compliance decisions.

## Database deployment

The migration is committed only as a file. It has **not** been applied to Supabase. Apply only after the owner restores and verifies the existing Price Market project, confirms backup/migration state, reviews grants/RLS/RPCs, and explicitly approves the database change. The Supabase CLI was not installed in the coding environment; the migration uses the repository’s timestamp naming convention and must be reviewed and validated in a disposable/local Supabase environment before applying it. Never apply it to Production as part of this PR.

## Release blockers

- The connected Supabase project is reported inactive; the public feed/admin remain unavailable until its existing project is safely resumed and verified.
- Vercel Preview/Production need the new admin environment variables before the admin workflow can operate. The existing Supabase secret values are not disclosed in this repository.
- A real affiliate account must be approved and terms reviewed; allowed hosts must be configured. No real offers are included.
- Verify preview deployment, import a genuine authorized test offer, verify full lifecycle and direct link behavior, then publish only after human review.
