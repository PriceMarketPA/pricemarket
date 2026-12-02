# Price Market Master Plan

**Status:** Phase 1B read-only reconciliation and architecture plan; no production changes authorized  
**Audit snapshot:** 2026-12-01  
**Repository:** PriceMarketPA/pricemarket  
**Purpose:** Give Price Market owners and future coding agents one durable description of the business direction, current technical baseline, decision gates, and implementation sequence.

## Phase 1B infrastructure reconciliation — 2026-12-01

This section is the current read-only reconciliation and supersedes earlier project-mapping and blocker snapshots below wherever they differ.

### Verified platform state

- **Vercel production project:** `pricemarket-waitlist` (project ID `prj_fSvWzHQPowJcOeqJ6pVAHEWLIqOU`) is the project mapped to verified `pricemarketpa.com` and `www.pricemarketpa.com`. Apex redirects to www with HTTP 308. Vercel shows a READY Production deployment from `main` at `a137dddae1de98ca520cb5aaaee02da1b4841f6b`; deployment metadata identifies `PriceMarketPA/pricemarket`. A separate project named `pricemarketpa` has no custom-domain mapping and no repo-filter match, so it is not the current production project.
- **Vercel environment names:** the mapped project has `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` configured for both Preview and Production. Values were not decrypted or exposed, so the exact URL value cannot be independently compared to the Supabase ref. Do not print it. `RESEND_API_KEY` is not configured on this project. The production Vercel billing plan was not available through the read-only project record.
- **Supabase:** project “Price Market,” ref `ofjykpqfdogdpmpneuaz`, is present in the connected Supabase organization and reports `INACTIVE`. The Supabase connector explicitly defines this status as paused; database/table/migration checks fail while it is inactive. The project identity is consistent with the Price Market integration, so the evidence points to a paused project rather than a wrong project selection. The connector cannot establish whether the pause was automatic due to Free-plan inactivity or manually initiated, nor reveal the owner’s current plan.
- **Safest recovery:** inspect the project in Supabase Dashboard and use its **Resume project** action only after confirming the project/ref and owner intent. Supabase documents that resuming within one year restores the project’s previous data and configuration. Do not reset, delete, replace, or create a new project. After resume, confirm the migration history, backups, RLS/storage policies, and security/performance checks before writing new data or migrations. See [Supabase Project Pausing](https://supabase.com/docs/guides/platform/free-project-pausing).
- **Resend:** `pricemarketpa.com` remains failed verification. The Resend dashboard marks DKIM TXT, SPF MX, and SPF TXT as failed, and the `rsend` CNAME as not started. Read-only DNS lookups currently return NXDOMAIN for all four hostnames, confirming the records are missing rather than merely waiting to propagate:
  - TXT `resend._domainkey.pricemarketpa.com` — use the exact DKIM value in Resend’s domain dashboard; keep the public key value out of this roadmap.
  - MX `send.pricemarketpa.com` → `feedback-smtp.us-east-1.amazonses.com`, priority 10.
  - TXT `send.pricemarketpa.com` → `v=spf1 include:amazonses.com ~all`.
  - CNAME `rsend.pricemarketpa.com` → `send.forge.rmta.net`.
  Add records through the domain’s authoritative DNS provider, using Resend’s current dashboard as source of truth. Do not replace unrelated root-domain MX/SPF records. Resend requires a verified sending domain; see [Resend verified domains](https://resend.com/docs/dashboard/domains/introduction).
- **PR #23 review:** PR #23 is open, draft, and mergeable against current `main`; its Vercel status check is successful and it has no submitted reviews or inline review threads. The PR body reports 78 tests passing, but GitHub exposes no separate CI test result for that run. The four-file change adds a server-only Resend call after successful non-duplicate report creation, catches/logs notification failures without failing the report response, and adds tests/docs. No package dependency or migration is introduced. The email uses a fixed Resend endpoint, fixed sender/recipient, text body, server-only key, and a five-second timeout. No critical issue was found in the diff. Deployment requires a verified sender domain and server-side `RESEND_API_KEY` in Preview for preview validation and Production when released; the key is currently absent on the mapped Vercel project. Do not merge as a way to bypass the normal review gate.
- **Production changes:** none. No environment values were revealed; no Vercel setting, Supabase state/database, or DNS record was changed.

### Updated cost and commercial-use decision

The previous $45 estimate is still the simplest current-provider production baseline, not a confirmed invoice: Vercel Pro $20/month + Supabase Pro $25/month + Resend Free $0, before taxes and usage. Resend Free currently lists 3,000 emails/month with a 100/day limit. Vercel Hobby is described for personal projects, so it is not the recommended commercial production option.

A lower-cost commercial candidate is Cloudflare Workers Paid (which includes Pages Functions) at a $5/month minimum plus Supabase Pro at $25/month, with Resend Free: **about $30/month before usage/tax**, if a measured migration of this static site and API functions is feasible. Cloudflare documents a $5 minimum and spend limits; verify the correct account/terms, custom-domain/DNS path, server-function compatibility, and total usage before considering migration. This is an option for a later cost study, not authorization to migrate or purchase. See [Cloudflare Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Vercel pricing](https://vercel.com/pricing), [Supabase pricing](https://supabase.com/pricing), and [Resend pricing](https://resend.com/pricing).

**Minimum viable additional operating spend:** use existing paid subscriptions if already active; the connected tools do not reveal current invoices. For dependable always-on production while retaining Vercel, budget $45/month before usage/tax. The lowest reviewed always-on candidate is ~$30/month after an approved Cloudflare migration. Supabase Free is $0 but can pause after low activity, so it is suitable for development/testing, not a reliable live commerce database. No paid affiliate feed or AI model is needed for the first revenue pilot; use a no-fee affiliate program only after publisher acceptance and authorized data/link access.

### Revised staged automation policy

1. **Stage 1 — human approval during testing.** Import from one authorized affiliate feed on demand or a modest schedule. Deterministic validation, dedupe, price/source timestamp checks, allowed merchant checks, expiry, and disclosure validation run first. All offers remain pending until an operator approves them. No automatic publication or AI calls are required.
2. **Stage 2 — rule-based automatic publishing.** For previously approved sources/programs only, automatically publish offers only when deterministic checks pass: required licensed fields exist, source and link are allowlisted, offer is in date, price/availability data is fresh per program terms, duplicate/policy checks pass, and required disclosure is attached. Route missing, conflicting, stale, unusual, or policy-sensitive cases to a human. Preserve an audit log and immediate unpublish/expiry path.
3. **Stage 3 — automated lifecycle with exception review.** Automate authorized discovery/feed pulls, deterministic verification, publishing, expiration, and approved marketing distribution. Humans review exceptions, source/program changes, uncertain matches, high-impact price/claim changes, and policy deviations. No autonomous purchases, service upgrades, contract acceptance, or financial-record mutation.

**AI cost rule:** routine fetch, parse, normalize, validate, deduplicate, freshness/expiry, policy gates, and status transitions are ordinary code, not model calls. Start with $0 AI spend. If AI later adds clear value, use it only for batched low-confidence categorization or source-grounded copy suggestions, enforce a per-run/month ceiling, cache by source-record hash, require structured output and human review for any customer-facing change, and never let it create prices, discounts, product facts, availability, affiliate links, or legal compliance decisions.

### Owner actions still required

1. Confirm the correct Vercel project’s hidden `SUPABASE_URL` value maps to `ofjykpqfdogdpmpneuaz` in the dashboard; confirm plan/billing and keep the service-role variable server-only.
2. Review the Supabase dashboard’s pause reason/plan and resume the existing project if appropriate; then verify data, migrations, backups, and policies.
3. Add the four Resend records at the authoritative DNS provider and re-check Resend verification. Configure `RESEND_API_KEY` in the mapped Vercel project only when PR #23 is ready for Preview/Production testing; never put it in source.
4. Confirm actual recurring vendor charges and choose the hosting option. No purchase or migration is authorized by this plan.
5. Choose and obtain approval from one affiliate program/network, including API/feed access and disclosure terms.

### Recommended next implementation assignment

After the owner resumes and verifies the existing Supabase project and confirms an eligible affiliate account, implement a **Stage 1, one-network, manual-import pilot**: adapter contract, private staging schema, deterministic validators/expiry, human review queue, disclosure-ready detail cards, and outbound-click logging. Use licensed network links/data only; no AI and no auto-publish in that PR. Keep automated tests and preview validation, and do not merge/deploy production without approval.

## 1. Business objective

Price Market is building a connected Central Pennsylvania marketplace and, over time, a broader commerce and media business. The long-term objective is for commerce, media, marketing, software, customer acquisition, and proprietary products to create useful revenue paths for one another.

The current product is a local discovery marketplace. The next product lane is nationwide online deals supported by authorized affiliate product data. These lanes should share Price Market navigation, design tokens, analytics conventions, and selected technical infrastructure while remaining separate in data, moderation, and customer-facing expectations.

A future admin command center may coordinate affiliate operations, editorial work, approvals, AI-assisted tasks, revenue, and expenses. It is an internal operator tool. It must not be presented as a public feature or grant autonomous authority to publish offers, spend money, alter financial records, or change production systems.

## 2. Non-negotiable operating rules

1. Preserve the existing local experience: Central PA businesses, locally submitted community deals, Happy Hours, jobs, profiles, onboarding, analytics, forms, and existing routes.
2. Keep Price Market branding and mobile-first presentation.
3. Every displayed product price, discount, availability claim, product image, and affiliate URL must come from a currently authorized source and satisfy that source’s terms. Never invent or fill gaps with plausible values.
4. Show a clear affiliate commission disclosure close to the product or recommendation. Link to a full disclosure page as a supplement, not as a substitute for a disclosure a customer can see with the recommendation.
5. Use only retailer/network APIs, product feeds, exports, and link-generation methods that Price Market has permission to use. No scraping, browser automation against retailer catalogs, or undocumented endpoints.
6. Never put credentials, signed tokens, privileged database keys, or network API secrets in HTML, browser JavaScript, public JSON, source maps, or Git. Read them only in server-side Vercel code.
7. Treat external feeds, product text, tracking parameters, webhooks, and AI outputs as untrusted input. Validate, normalize, bound, log safely, and encode for display.
8. A report, feed import, AI suggestion, or inferred match is not approval. Use explicit status transitions and a human approval step before an offer can be shown to customers.
9. Keep vendor commitments and additional monthly operating costs below $50 initially. Do not purchase services, disable spend caps, enable paid AI, or change production without explicit approval.
10. Do not mix affiliate offers with community-reported local deals. They have different sources, trust claims, moderation, disclosure, and expiration rules.

## 3. Repository and platform audit

The audit used the default branch, repository documentation and code, the open PR list, and read-only GitHub, Vercel, Supabase, and Resend connections. This is a source/configuration audit, not a production penetration test or a complete live database audit.

### Existing application

- The repository is a static HTML/CSS/vanilla JavaScript site with Vercel clean URLs. The checked-in Vercel configuration has cleanUrls enabled and trailingSlash disabled; the connected project reports Node.js 24.x.
- Main product areas include the homepage marketplace, five Central PA city hubs, local city/type routes, About and For Businesses pages, business onboarding, a reusable business profile renderer, and the community deal feed.
- Businesses are represented in businesses.js. Demo profiles are explicitly marked and must not be treated as real SEO or commerce inventory.
- Local listing discovery is client-side and must keep its present search/filter behavior. Community submissions have their own server endpoint and are moderated before activation.
- Business onboarding sends profile information through the existing Google Apps Script / Google Sheets pipeline. The business profile publishing utility turns an approved sheet row into a proposed businesses.js entry; it does not publish automatically.
- Google Analytics is included on public pages. Do not replace its configuration or remove existing event/form paths as part of commerce work.
- The root README is minimal. No package.json was found on main. The repository tests use Node’s built-in test runner and are organized under scripts. Repository search did not surface a GitHub Actions workflow; confirm branch contents before claiming CI coverage or adding an integration dependency.

### Supabase

- The code uses Supabase Postgres and Storage through server-side Vercel API functions. The service-role/secret credential is intended to remain server-side.
- Existing migrations define secure business-upload session/slot controls and community deal data/RPCs. The application uses signed Storage uploads and server verification; do not replace this with unrestricted browser writes.
- The relevant tables/RPCs are deliberately private and protected with RLS/privileged server operations. Future commerce tables should be in a non-public schema, with public browsing through a narrow read-only API.
- The connected Price Market Supabase project reported status INACTIVE on 2026-12-01. Table and migration introspection failed because the database was unavailable/authentication was rejected. Security and performance advisor requests returned no lints, but those results do not establish that the database was inspected while inactive.
- **Blocker:** before a live integration, the owner must confirm the correct project, restore/activate it if appropriate, validate the current migration history and RLS, confirm backups and billing, and run advisors again. Do not apply migrations or restore services as part of this planning PR.

### Vercel

- Main config uses clean URLs and trailingSlash false. Existing .html bookmarks and asset paths must remain compatible.
- The connected Vercel project named pricemarketpa reported a READY deployment targeted as production, while the project record said live=false and listed only Vercel-hosted domains rather than pricemarketpa.com. Its environment-variable listing returned no variables.
- **Blocker:** this Vercel account/project snapshot does not match the stated production site. Confirm the project ID, team, Git connection, production branch, custom-domain assignment, deployment aliases, and environment-variable inventory in the owner’s dashboard. Do not conclude from this connector snapshot alone that the public site is offline, and do not change the domain or deploy from this PR.
- Keep production and Preview secrets scoped independently. Preview must not be able to mutate production affiliate inventory or customer data.

### Resend

- PR #23 adds a best-effort server-side Resend notification for successful non-duplicate community-deal reports. At audit time PR #23 is open and unmerged, so that code is not part of main yet.
- The connected Resend account showed the pricemarketpa.com domain with failed verification status. The connected Vercel environment listing also showed no variables for the audited project.
- **Blocker:** verify the intended Resend account/domain, repair DNS through the domain owner, confirm the approved sender address, merge/redeploy PR #23 only through its normal review process, then configure RESEND_API_KEY in the correct Vercel project. Never put its value in this document or the repository.

### Unimplemented capability and known gaps

- No affiliate network connector, retailer product feed, online-deal catalog, click/commission ledger, deal-verification engine, authenticated commerce admin, revenue/expense reporting, or AI department runtime was found on main.
- The local business profile model, image pipeline, serverless functions, migrations, tests, Vercel hosting, Google Sheet submission and Resend notification work are useful building blocks, but not an affiliate commerce system.
- Production usage/billing details were not available in the audit. The cost table below is a planning scenario, not an account-specific invoice.
- No production customer rows, secret values, or private business submission contents were read.

## 4. Blockers and dependencies

### P0 — Resolve before implementation against live services

1. Reconcile the Vercel account/project/production domain/environment mismatch.
2. Reconcile the Supabase project’s INACTIVE status; verify database access, current migrations, backup posture, RLS, Storage policies, and security/performance advisors.
3. Resolve Resend domain verification and confirm PR #23 status/environment configuration.
4. Confirm the existing monthly vendor plan and actual usage. Select a written no-overage budget boundary below $50/month.
5. Identify an affiliate network where Price Market is eligible and accepted as a publisher, with approved API/feed terms for product images, price/availability caching, links, and conversion reporting.
6. Confirm ownership of required retailer/network accounts and who can approve program terms, consumer disclosure copy, data retention, and finance reporting.

### P1 — Foundation PRs after P0

- Add a CI workflow that runs the existing Node test suite and architecture/security checks on pull requests. Keep dependency-free tests unless a specific dependency is approved.
- Add a commerce data dictionary and migration design. Use a private Supabase schema, least-privilege grants, RLS as defense in depth, server-only credentials, and tests for every public/admin action.
- Add admin authentication and roles before any operator page or write endpoint exists. Audit admin actions and use MFA if the chosen authentication product and plan support it.
- Add clear ownership for featured placement, affiliate disclosures, offer lifecycle, and price-staleness review.

### P2 — Narrow online-deal pilot

- Build a separate Online Deals destination and a mobile-first search/filter/cards experience that follows Price Market design.
- Start with one authorized network and a small category/merchant scope. Prefer a manual, operator-triggered feed import while validating demand, feed terms, costs, and data quality.
- Keep imported offers in staging until validation and human approval. Keep all existing local sections intact.
- Do not add an AI API, paid feed provider, or continuously running crawler in this pilot.

### P3 — Reporting and second network

- Add network reporting import and commission reconciliation by network transaction/order ID. Distinguish pending, locked, reversed, and paid commissions where the source provides those states.
- Add a second network only after the first has reliable ingestion, expiration, disclosure, link handling, and reconciliation.
- Add a provider adapter interface so a new network does not require changes to UI/business rules.

### P4 — Verification and AI assistance

- Begin with deterministic rules: schema, URL host, source license, product ID, currency, price fields, source timestamps, expiration, duplicate confidence, broken links, missing images, and policy constraints.
- AI may suggest categories, concise summaries grounded only in source text, or duplicate review priorities. Store model/version, source fields, confidence, and proposed changes.
- Keep the original network payload/source record and make every AI change reviewable. AI must not create prices, comparison prices, discounts, coupons, product availability, retailer facts, affiliate URLs, or commission rates.
- Human approval remains the gate for publish, unpublish, network policy exception, and any low-confidence/high-impact change.

### P5 — Admin command center and ecosystem workbench

- Build an access-controlled internal console for catalog/feed health, review queues, approvals, link and commission status, revenue/expense imports, audit history, and budget use.
- Add “departments” as scoped work queues and role sets, not unrestricted autonomous agents. Every job has an owner, read/write scope, permitted tools, cost budget, approval requirement, and audit trail.
- Start finance with read-only exports and manually imported expenses. No banking credentials, payments, payroll, tax filing, or autonomous purchases in Phase 1.

## 5. Initial cost envelope

Prices below are public list prices observed 2026-12-01. Existing plan selection and actual account billing were not confirmed. Costs exclude tax, usage overages, vendor approval requirements, and labor.

| Service | Planning assumption | Monthly planning amount |
|---|---|---:|
| Vercel | Pro plan for a commercial site; includes usage credit, but metered use can exceed it | $20 |
| Supabase | Pro plan for an always-available production database; plan includes a spend cap by default | $25 |
| Resend | Free transactional tier during low-volume pilot, subject to its published quotas | $0 |
| Affiliate network | No new paid data contract or service fee assumed; account eligibility/terms must be verified | $0 assumed |
| AI discovery | No paid model calls in initial pilot | $0 |
| **Planning baseline** | **Vercel Pro + Supabase Pro + Resend Free** | **$45/month before tax and overages** |

This $45 is a conditional list-price baseline, not a guarantee that the project can operate for $45. Existing plan charges may already be covered, while database compute, Storage, egress, CDN, function, email, tax, or third-party costs can add spend. If Vercel is not already on an appropriate commercial plan or Supabase needs a paid always-on tier, the owner must approve that commitment. Keep spend caps enabled, set usage alerts, and stop feed sync before crossing the approved budget. Do not enable an uncapped billing path to keep imports running.

Official price/policy references:
- Vercel: https://vercel.com/pricing and https://vercel.com/docs/plans/pro-plan
- Supabase: https://supabase.com/pricing and https://supabase.com/docs/guides/platform/billing-on-supabase
- Resend: https://resend.com/pricing
- FTC affiliate disclosure guidance: https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking
- Amazon Associates policy and Creators API entry: https://affiliate-program.amazon.com/help/operating/policies and https://affiliate-program.amazon.com/creatorsapi/docs/en-us/introduction
- CJ developer portal: https://developers.cj.com/

Affiliate program access, API quotas, content rights, and network fees are account- and program-specific. No application or paid subscription is assumed.

## 6. Future-agent instructions

Before coding a commerce milestone:

1. Read this file and docs/PM_COMMERCE_ARCHITECTURE.md.
2. Confirm the relevant PR is based on latest main and inspect the current implementation instead of trusting old audit snapshots.
3. Restate scope as a small reviewable milestone with one data migration/API layer/UI slice at a time.
4. Verify current provider documentation and terms before coding an integration.
5. Confirm secrets are present only in the correct Vercel server environment by variable name/target; never print/decrypt values.
6. Keep feed data and customer/local data isolated.
7. Add tests for invalid, stale, duplicate, unapproved, hostile, and failure cases.
8. Update these documents when an architecture or policy decision changes.
9. Do not merge, buy, enable spend, or deploy production unless that exact action is explicitly authorized.

## 7. Success definition

Phase 1 is successful when customers can browse accurate, current, clearly disclosed online offers beside the established Price Market experience; every offer traces to an authorized feed and is removed or refreshed when stale; clicks and reported commissions can be reconciled; an authenticated operator can review the lifecycle; and the system stays within the owner-approved cost envelope without weakening current marketplace security or functionality.
