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

- Supabase is now verified ACTIVE_HEALTHY, but the Commerce schema migration remains unapplied; public feed/admin data functions are unavailable until an isolated migration test passes and a later production change is explicitly approved.
- Vercel Preview/Production need the new admin environment variables before the admin workflow can operate. The existing Supabase secret values are not disclosed in this repository.
- A real affiliate account and advertiser program must be approved, data permissions and terms reviewed, and authorized hosts configured. No real offers are included.
- Verify preview deployment, import a genuine authorized test offer, verify full lifecycle and direct link behavior, then publish only after human review.

## Phase 2B security and launch-readiness review

### Database schema verification (read-only)

The connected Supabase project `ofjykpqfdogdpmpneuaz` was confirmed `ACTIVE_HEALTHY`. Read-only catalog inspection found seven existing tables in `public` and three previously applied migrations (business uploads, upload quotas, and Community Deals). Existing public tables have RLS enabled and forced; the inspected table grants do not give `anon` or `authenticated` direct table access. No Commerce schema exists yet, and the proposed Commerce migration was **not** applied. No production rows were read, changed, or deleted.

### Migration reconciliation and fixes

The original Commerce migration on this branch was syntactically incomplete: it contained a truncated login-failure table/function, duplicated function definitions, literal escaped-newline fragments, and malformed function text. It could not safely be applied. The migration was reconstructed as one coherent migration and regression coverage now asserts function uniqueness/delimiters, the login limiter table, RLS/grants, required price evidence fields, and public expiry filtering.

The reconciled migration creates an isolated `commerce` schema; forces RLS on its six tables; revokes direct public/anon/authenticated table access; grants table access only to `service_role`; pins SECURITY DEFINER search paths; revokes public execution for privileged RPCs; and grants the public RPC only the published/current feed interface. Import is one bounded batch RPC (up to 100 records), rather than a series of per-row requests. It revalidates enabled network authorization, exact approved hosts, positive price values, required price evidence and verification, verification age, expiry, and source payload shape. Publish rechecks the applicable policy. Expired offers are excluded by the public query immediately and transitioned by the expiry routine. The login limiter serializes per hashed IP and blocks after five failures in a 15-minute window; click events are deduplicated and capped at 100 per hashed IP per day with 90-day retention.

The browser does not get the service-role key. The server uses authenticated Vercel-provided `x-forwarded-for` for hashed rate-limit keys; this assumption should be revisited if another proxy is placed in front of Vercel. Affiliate and retailer URLs are checked against exact configured HTTPS hostnames and are never fetched server-side, so the offer importer does not create an SSRF fetch path. Database/UI output uses structured data and text rendering; imported strings are not interpreted as HTML. CSV parsing enforces a 1 MB / 100-row cap, required headers, consistent columns, quoted-field correctness, and no dynamic SQL. Price evidence is an authorized reference/source plus evidence URL; a human must verify it during moderation. No automated price assertion is made.

The admin is a single shared-password account, not individual operator identities. Sessions are stateless HMAC tokens; logout expires the browser cookie but a copied token remains usable until its four-hour expiry or session-secret rotation. This is limited to owner-only testing; before inviting reviewers, add individual identities/MFA, server-side revocation, and actor attribution in the audit log. Do not rely on Preview deployment protection as the only API authorization.

### Full repository tests

`node --test` ran the complete repository suite: **100 passed, 2 failed, 102 total**. The two failures are pre-existing/unrelated to this Commerce PR:
- `business-onboarding.test.js`: expected an em dash while the existing message uses a hyphen.
- `scripts/local-guides.test.js`: fixture test attempts to read a generated guide file that is absent.

Commerce-specific tests pass, including the new migration structure checks, manual import authorization, duplicate handling, pending-only import, review/publish state transitions, click tracking, URL validation, parsing limits, and session/origin checks. There is no project package manifest declaring an alternative test command. These failures should be confirmed against `main` CI before merge, but are outside this PR's scope.

### Isolated Preview/database integration plan

Do not point Preview at Production and do not apply the migration to the live database. In an isolated local Supabase stack or a separately approved disposable project:
1. Take a schema-only snapshot; apply existing migrations in order, then this migration.
2. Inspect `pg_policies`, table grants, RLS/force-RLS flags, and function EXECUTE privileges as `anon`, `authenticated`, and `service_role`.
3. Set only Preview/test secrets: Supabase URL/service-role key, `ONLINE_DEALS_ADMIN_PASSWORD`, and `ONLINE_DEALS_SESSION_SECRET`. Never put service-role credentials in browser variables.
4. Configure a test affiliate network only after its publisher account, advertiser relationship, data rights, and allowed URL hosts are verified.
5. Import one genuine authorized feed/API record or a test-only synthetic fixture explicitly marked non-publishable; verify malformed/unauthorized rows reject, duplicates are idempotent, and accepted rows are Pending.
6. Verify unauthenticated admin actions fail; authorized reviewer can approve; publishing requires a second explicit transition; only published/current rows appear publicly and admin-only RPCs cannot execute as anon/authenticated.
7. Verify expired rows disappear from the public feed before/after the expiry routine; test click events only when the network permits first-party tracking; verify dedupe/rate caps.
8. Delete only isolated test data, verify the public Central PA marketplace routes and flows, and retain logs/results.

The production project is healthy, but this review did not apply any migration or run integration actions against production.

### CJ Affiliate and Rakuten: $0 onboarding checklist

Use free publisher signup and do not buy a feed, API tier, or service:
1. Create/verify a publisher account using the actual Price Market website and accurate business/contact/tax information.
2. Complete the network’s publisher profile and accept publisher/network terms.
3. Apply individually to advertisers/merchant programs that authorize Price Market’s intended website/app promotion. Wait for each merchant approval before importing links or data.
4. Read each advertiser’s terms for allowed channels, coupon/deal language, trademark/creative use, link handling, attribution, data retention, and whether price/product feeds are permitted.
5. Request the lowest-cost/free authorized data path. Start with manual CSV/JSON import only when the merchant/network explicitly permits that source and reuse. Do not scrape websites or assume API/feed access.
6. Store only approved retailer/affiliate URL hosts and source evidence; record the data source, verification time, expiration, and terms review. Use the required disclosure near each affiliate CTA and any additional network-required wording.
7. Import a small authorized test set into isolated Preview, review it manually, and do not publish until approval and accurate price evidence are confirmed.

CJ’s publisher account is free, but advertiser program requirements/approval and tool access remain separate. CJ’s Developer Portal offers publisher APIs; access depends on an eligible publisher account/permissions and applicable program/data terms. Rakuten publisher signup is free, but advertiser approval is per program. Rakuten Product Catalog setup requires technical feed access plus individual advertiser feed approval; use it only after both are granted. Neither network’s approval or data permission is assumed here.

### Vercel free-tier constraints and deployment

The Vercel project connection was reviewed without changing settings. The account tool did not reveal the team’s current plan, so confirm it in the dashboard. Read-only environment metadata with decryption disabled confirmed that Preview and Production have the existing `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` names; no values were read. The new `ONLINE_DEALS_ADMIN_PASSWORD` and `ONLINE_DEALS_SESSION_SECRET` variables are absent from Preview. Vercel documents Hobby as personal/noncommercial; Price Market affiliate commerce is commercial, so Hobby should not be assumed compliant even if quotas are sufficient. The official pricing page currently lists Pro from $20/month with $20 of usage credit; it remains a paid plan and exceeds the $0 additional budget unless the account already pays for it. Current Vercel Function request/response payload limits are 4.5 MB; this implementation caps imports at 1 MB and 100 rows. Function invocation/compute quotas, log retention, deployment protection, and team features depend on the active plan. Do not upgrade under the $0 budget; if the project is on Hobby, owner must select an allowed no-cost commercial hosting arrangement or defer launch until an existing paid plan is confirmed. No production deployment or environment changes were performed.

### Remaining blockers and owner actions

- Confirm the team’s Vercel plan and commercial-use eligibility; keep spend at $0. Do not enable a paid feature without approval.
- Create CJ Affiliate and Rakuten publisher accounts, obtain merchant-by-merchant approval, and confirm feed/API/manual-file rights and link policies.
- Provide real affiliate network hostnames/terms only after authorization; do not use the synthetic `.example` fixtures.
- Run the documented isolated migration/integration checks. The migration is not production-applied; request a separate explicit production migration review later.
- Set the four server-only Vercel secrets for isolated Preview only after the isolated test database is ready; do not change Production env.
- Re-run the full suite and resolve the two unrelated baseline failures in a separate task or verify main CI ownership.
- Keep all offers Pending until a human reviewer confirms authorization, reference price evidence, expiry, disclosure, and advertiser terms.

## Sources

- CJ publisher support and signup: https://www.cj.com/support
- CJ Developer Portal: https://developers.cj.com/
- Rakuten publisher signup: https://pubhelp.rakutenadvertising.com/hc/en-us/articles/20898125890573-Publisher-Sign-Up-Process
- Rakuten Product Catalog approval and feed guidance: https://pubhelp.rakutenadvertising.com/hc/en-us/articles/11258487715981-Product-Catalog-Data-Feed-Implementation-Guidelines
- Rakuten product link requirements: https://pubhelp.rakutenadvertising.com/hc/en-us/articles/10623933503373-Product-Links
- FTC affiliate endorsement disclosure: https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking
- Vercel Hobby plan and commercial-use limits: https://vercel.com/docs/plans/hobby
- Vercel Functions limits: https://vercel.com/docs/functions/limitations
- Vercel request-header forwarding behavior: https://vercel.com/docs/headers/request-headers
