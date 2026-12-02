# Price Market Phase 1 Commerce Architecture

**Status:** Proposed design only; Phase 1B read-only infrastructure reconciliation added; no production implementation authorized  
**Audit snapshot:** 2026-12-01  
**Parent roadmap:** docs/PM_MASTER_PLAN.md

## Phase 1B: infrastructure reconciliation and staged automation (2026-12-01)

The Vercel project mapped to the production domain is `pricemarket-waitlist` (project ID `prj_fSvWzHQPowJcOeqJ6pVAHEWLIqOU`). Vercel reports both production hostnames verified, apex-to-www 308, and a READY production deployment from `main` for `PriceMarketPA/pricemarket`. Expected Supabase server variable names are present in both Production and Preview; values remain hidden and must not be decrypted. The Resend key is absent. A separate `pricemarketpa` project is not mapped to the public domain.

The Supabase Price Market project `ofjykpqfdogdpmpneuaz` reports `INACTIVE`, which the connected Supabase tool defines as paused; database reads cannot run. The project is not shown as a different project, but the reason/plan is unknown. Owner should inspect the Supabase dashboard and, if intended, resume the existing project (not reset/delete/replace it). Supabase says a paused project can be restored within one year with its previous data/configuration: https://supabase.com/docs/guides/platform/free-project-pausing.

Resend’s connected account reports failed verification. DNS lookup confirms NXDOMAIN for `resend._domainkey.pricemarketpa.com`, `send.pricemarketpa.com` (MX and TXT), and `rsend.pricemarketpa.com` (CNAME). The domain dashboard provides the unique DKIM key. Owner must add its current DKIM TXT, SPF MX/TXT, and CNAME values in authoritative DNS. No DNS was changed. PR #23 is draft/open/mergeable, with successful Vercel status, no reviewer threads, no dependency/migration, and self-reported tests (78 passed) without a separate GitHub CI test status. Its Resend notification is best-effort and server-side. Preview validation requires a verified domain and `RESEND_API_KEY`; Production needs it only when released.

### Automation stages

| Stage | Routine path | Human gate |
|---|---|---|
| 1. Testing | Authorized feed import + deterministic parsing, normalization, dedupe, freshness, expiry, source/link and disclosure checks. No AI. | Human approves every offer before publication. |
| 2. Rules-based publishing | Auto-publish only for explicitly approved networks/merchant feeds when all deterministic compliance and freshness checks pass. Automatic expiration/unpublish is allowed. | Exceptions, missing/conflicting/stale fields, new sources, policy-sensitive offers, and low-confidence matches go to review. |
| 3. End-to-end automation | Scheduled authorized discovery/import, verification, publishing, expiry, and approved marketing distribution. | Human handles exceptions, source changes, unusual/high-impact claims, policy deviations, and overrides. |

Stages are enabled only through reviewed releases and explicit source-level configuration. The system logs source record, validation version/results, status transitions, actor, and time. No stage autonomously purchases services, accepts network terms, changes finance records, or increases spending. Community local deals remain separate and do not become affiliate offers.

### AI and cost controls

- Deterministic code handles routine fetches, parsing, schema validation, duplicate keys, source allowlists, URL validation, price/availability freshness, expiration, disclosures, and status transitions.
- No model call is needed for Stage 1 or normal Stage 2 decisions. Start with $0 AI spend.
- Later AI is an optional assist for batched ambiguous category matches or source-grounded summary suggestions. Cache input hashes, require constrained structured output, enforce an explicit hard per-run/month budget, and send all non-trivial output to a human or deterministic validator before display.
- AI never invents or alters a price, discount, availability, retailer claim, affiliate link, commission, program permission, or compliance decision. If the model is unavailable, the deterministic workflow continues and uncertain items stay pending.

### Cost alternatives (not approved to purchase)

Current-provider dependable production estimate remains Vercel Pro ($20) + Supabase Pro ($25) + Resend Free ($0) = **$45/month before tax/overages**, if those list prices and account eligibility apply. Supabase Free can pause after inactivity and is not dependable for production. Resend Free lists 3,000 emails/month and 100/day. Vercel positions Hobby for personal projects, so do not use Hobby as a commercial workaround.

A potential lower-cost commercial stack is Cloudflare Workers Paid/Pages Functions ($5 minimum) + existing Supabase Pro ($25) + Resend Free = **about $30/month before metered usage/tax**. This requires a migration assessment: porting Vercel API functions, validating Vercel-specific environment/origin logic, custom-domain DNS/TLS, deployment previews, security and performance checks. Do not switch hosting merely for the $15 headline difference; compare actual account bills, migration effort, overages, and reliability first. Cloudflare exposes spend controls. References: https://developers.cloudflare.com/workers/platform/pricing/, https://vercel.com/pricing, https://supabase.com/pricing, https://resend.com/pricing.

## 1. Scope and boundaries

Add a nationwide Online Deals lane to the existing Price Market site. Retain the Central PA marketplace as its own experience and data domain: local businesses, jobs, Happy Hours, and community-submitted deals keep their current interfaces, routes, approval behavior, and schemas.

The first online-deal release should be a curated, small catalog from one affiliate network with confirmed authorization. It is not a general-purpose shopping search engine and does not require an AI crawler. Support additional networks through adapters after one provider works end-to-end.

This design does not authorize production deployment, paid services, account creation, API applications, schema application, or vendor contract acceptance.

## 2. Audited foundation and constraints

- Static HTML/vanilla JS served from Vercel with clean URLs and no trailing slash. No framework or package manifest was found on main.
- Server endpoints are Vercel functions under api/. Existing routes use Supabase REST/RPC with server-only credentials.
- Existing upload flow already provides server-issued signed uploads, pending paths, quota/ledger checks, file verification, and storage handling. Reuse this model only for future editorial/approved commerce media where provider licenses allow it; retailer images may have stricter source-specific display/caching rules.
- Current local profiles use businesses.js. Do not put nationwide products into that object or local business listings.
- Google Apps Script/Sheets is the onboarding submission handoff. It is not a commerce database and should not become the affiliate ledger.
- Supabase migrations and native Node tests are checked in, but live introspection failed because the connected project reports INACTIVE.
- Resend is present as a pending change in PR #23, not main, and its currently connected sending domain is not verified.
- Current Vercel integration data did not confirm the production domain, environment variables, or live project mapping. Resolve those findings in the roadmap before relying on live services.
- The repository is not yet confirmed to have CI. Add a required test/check workflow before commerce writes or scheduled ingestion.

## 3. System view

```mermaid
flowchart LR
  C[Customer browser] --> V[Price Market on Vercel]
  V --> L[Existing local marketplace]
  V --> O[Online Deals UI]
  O --> R[Read-only commerce API]
  R --> DB[(Private Supabase commerce schema)]
  OP[Authenticated operator] --> A[Admin API and approval queue]
  A --> DB
  F[Authorized affiliate network API/feed] --> I[Server-side import adapter]
  I --> S[Staging and validation]
  S --> DB
  DB --> G[Approved offers]
  O --> X[First-party outbound click route]
  X --> N[Approved affiliate deep link]
  N --> F
  F --> Q[Network transaction/commission report]
  Q --> J[Server-side reconciliation import]
  J --> DB
```

The diagram deliberately places network credentials, import jobs, admin mutations, click recording, and commission reconciliation on the server. The browser receives only fields needed to render approved offers and opens approved outbound links.

## 4. Data model

Place commerce data in a private schema, for example commerce. Revoke default public access. Do not expose raw network feed tables through the public Data API. Apply least privilege and RLS as defense in depth. Public catalog reads go through a narrow server endpoint that returns approved, unexpired rows only. Admin mutations go through an authenticated server API and audited database operations.

Suggested normalized entities:

### affiliate_networks
- id, stable key, display name, provider type
- account/program state: applied, pending, approved, paused, revoked
- credential reference/name only (never secret value)
- terms version/URL, content rights and source-policy metadata
- enabled flag, owner, created/updated timestamps

### merchant_programs
- network id and network merchant/program identifier
- merchant display name and destination host allowlist
- program approval status, deeplink method, program terms
- allowed categories/countries, commission terms as reported by network, terms-effective timestamps
- review status and owner

### products
- internal id, provider product id, merchant id, normalized title/brand/model/category/GTIN where supplied
- provider source record/version, exact provider image URL and image rights metadata
- first seen/last seen, provider update time, last verified, feed run id
- no invented attributes; optional values stay null when absent

### offers
- product id and source offer/campaign id
- source currency, amount, provider list/compare amount only when explicitly supplied and licensed, source coupon/promotion code only when supplied
- destination/deep link produced by the network or approved provider method
- price observed time, provider update time, expiration/effective dates if supplied
- derived expiry only when network terms prescribe a TTL; store derivation rule/version
- approval state: staged, needs_review, approved, rejected, paused, expired
- publish timestamp, reviewer, review note, content policy version
- source payload hash and safe provenance metadata
- never put affiliate tags, commission details, or raw feed material in public APIs unless required and licensed

### feed_runs
- network/program, adapter version, requested window, status, start/end time
- record counts read/accepted/rejected, reason counts, source cursor, checksum
- bounded operational error summary without access tokens or feed secrets
- import actor: scheduled or operator id; idempotency key

### affiliate_clicks
- internal click id, offer id, network, timestamp, redirect decision
- opaque/correlatable network click token only if allowed; do not store unnecessary PII
- minimal fraud/analytics metadata with retention limits; do not assume cross-device identity

### commission_events
- network event/transaction id with unique key per network
- click/order correlation fields as allowed, event state, gross sale/commission/currency
- pending/locked/approved/reversed/paid states only as provided by the network
- source report time, imported time, raw payload hash, reconciliation status
- corrections and reversals are append-only events; do not overwrite history

### admin_audit_events
- operator/service principal, action, target id, prior/new state or safe diff, timestamp, reason, request id
- no passwords, credentials, signed URLs, full payment data, or unrestricted raw PII

### expense_imports (later)
- imported accounting CSV/report references and source records
- manually reviewed state, vendor/category/amount/currency/period
- no bank connections, payment tools, or autonomous expense creation in Phase 1

Keep a fully separate namespace and model from pm_community_deal_reports and businesses.js. Community submissions are not affiliate inventory, and affiliate product pages must not alter local deal voting or local business approval.

## 5. Offer lifecycle and truth rules

1. **Program authorization:** record publisher acceptance and terms before requesting a feed or product API. A hidden account, browser cookie, or public product page is not authorization.
2. **Ingest:** a server-side adapter requests the provider’s documented feed/API using a secret stored in Vercel. Use pagination/cursors, bounded concurrency, timeouts, retries with backoff, request budgets, and an idempotency key.
3. **Normalize:** map exact source fields into the model. Preserve source product/offer ID, source URL, fetch/update timestamp, currency, decimal amounts, link method, and image license conditions.
4. **Validate:** reject malformed prices, unsupported currencies, missing source identity, disallowed hosts, expired products, invalid URLs, unlicensed images, and impossible date ranges. Quarantine uncertainty rather than inventing a fallback.
5. **Deduplicate:** use provider IDs first. Cross-network matching may suggest candidates, but must not merge records or transfer price/commission facts automatically.
6. **Review:** staged rows do not appear to customers. A reviewer confirms display text, source freshness, destination, eligibility, disclosure, and requested category/featured placement.
7. **Publish:** only approved offers inside their valid time window appear. A server read endpoint must enforce the same filters; hiding a card only in the browser is not an access-control rule.
8. **Refresh/expire:** provider-defined expiration wins. Otherwise apply only a documented provider-compliant freshness window. At expiry, stop showing the price/link or display an explicit stale/unavailable state that cannot be mistaken for a current deal.
9. **Track clicks:** customers click an internal route such as /go/<opaque-offer-id>. The server resolves only an approved current offer and a previously validated provider URL, records a minimal click event, then issues a 302 to the network link. Reject arbitrary redirect destinations. Apply rel="sponsored nofollow" to browser link markup where applicable.
10. **Reconcile commissions:** import network reports/webhooks as events using unique external transaction IDs. Attribute outcomes only when the network identifies them; a click is not a sale. Show pending vs reversed vs paid accurately.

Never compute an apparent savings claim from a missing or fabricated reference price. A derived percentage, if ever shown, must use an explicitly provided and permitted comparison amount, document its formula, and pass provider policy and human review. Never label an offer “verified” based only on an AI score.

## 6. Affiliate disclosure and content policy

- Put a plainly worded disclosure near the Online Deals introduction and near product recommendations/outbound purchase actions. Example: “Price Market may earn a commission when you buy through some links.” Keep the disclosure visible on mobile without requiring a customer to open a legal page.
- A separate affiliate disclosure page can explain networks, commissions, and how this affects ranking. Do not suggest that a commission guarantees a discount or price advantage.
- Identify ads/sponsored placements separately from organic order. Do not let commission amount secretly determine relevance or default sorting.
- Preserve a network/provider policy record per offer source: eligible sites, exact link mechanism, image rights, price/availability refresh period, caching limits, attribution requirements, notice copy, and product removal path.
- Amazon: evaluate the current Creators API, Associates terms, eligibility, content refresh/cache limits, timestamp/price notice requirements, and its rules before use. Do not assume legacy PA-API remains available or permitted.
- CJ and other networks are candidates only after Price Market has an accepted publisher account, program approval, terms, and API/feed authorization. Review each network’s own API/feed and tracking docs. Do not hardcode assumptions about network commissions, rates, or fees.

## 7. Mobile-first Online Deals UX

- Give nationwide Online Deals a distinct route and clear navigation label, while preserving the existing local marketplace as the homepage’s central experience.
- Use responsive search and filters for keyword, category, merchant, price band, and current offers. Filter semantics must be based on exact available source fields.
- Product cards should show only licensed product imagery, source-backed title, exact price/currency, comparison/savings information only where permitted and sourced, merchant, last-updated indicator where required, expiration if known, and one clear outbound action.
- Show affiliate disclosure close to offers and a destination/availability caveat where needed.
- If the product expires, source is stale, or feed is unavailable, omit it from the active feed or show a truthful unavailable status. Never silently leave a stale price looking current.
- Maintain tap targets, custom Price Market dropdowns where the experience needs them, keyboard support, reduced motion, and no horizontal page overflow at existing QA breakpoints.
- Empty states must distinguish “no matching offers” from “feed refresh unavailable.”

## 8. Authorized discovery and verification engine

Phase 1 is deterministic and inexpensive:

- Pull only from approved APIs/feeds or explicit authorized exports.
- Validate identity, price/currency, link host, source timestamps, expiry, images, availability flags, and feed versions.
- Compare records to detect duplicates, stale rows, missing fields, broken destinations, surprising price movements, and feed volume anomalies.
- Use threshold-based quarantine and a human review queue.
- Keep a durable record of import evidence and decisions.

Later AI assistance may:
- Suggest taxonomy/category from provider title/description.
- Summarize provider text without adding facts.
- Rank likely duplicate pairs for a human.
- Explain why a row failed a rule.

AI must not:
- Search/browse retailer pages without authorization.
- invent or infer a live price, MSRP, discount, coupon code, availability, shipping cost, product specification, affiliate destination, commission, legal term, or review;
- auto-approve or publish an offer;
- write secrets, send customer email, change provider credentials, or spend money.
For any AI task, store model/provider, prompt-template version, source record identifiers, output, confidence, reviewer, and final decision. Set a hard per-day and per-month budget before calling any paid model.

## 9. Secure admin command center

The admin system is not a public page and must be treated as privileged software:

- Use a separate internal route with authentication verified server-side on every request. Do not rely solely on hiding links, browser storage, deployment protection, a shared password in JS, or client-supplied role fields.
- Enforce MFA/step-up authentication for privileged approvals if supported by the approved identity setup.
- Roles should be least privilege: viewer/analyst, catalog editor, reviewer/approver, finance reviewer, system administrator. Separate prepare from approve for high-impact actions where staffing permits.
- Server APIs validate role, object scope, state transition, request origin, idempotency, and provider URL allowlist. Admin reads should default to minimum fields.
- Record an append-only audit event for import, approval, rejection, publish/unpublish, price override (prefer disallow), network setting, and finance import.
- The UI may show revenue, expenses, margin, and budget status, but must label imported/unreconciled values and source periods. Phase 1 does not connect bank accounts or issue payments.
- “AI department” means a bounded queue of draft tasks with named human owner, data scope, permitted tools, dollar/action limits, approval requirements, and execution log. No free-form agent access to Supabase or Vercel credentials.
- Include emergency off switches: disable all outbound links, disable a network adapter, stop imports, unpublish all offers, and revoke a credential without deleting event history.
- Add safe admin APIs before building UI, and test role boundaries and direct URL/API access.

## 10. Secret and data security

- Store network credentials, service-role keys, Resend keys, and admin signing material only in Vercel server-side environment variables or an explicitly approved secret manager.
- Environment variables must not use a public prefix. Never print decrypted variables, secrets, signed upload URLs, authorization headers, or access tokens into logs or PRs.
- Store only a credential reference in the database, not credential value.
- Keep commerce schema unexposed; revoke PUBLIC/anon/authenticated table and function privileges by default. Use narrow API responses, explicit RLS grants/policies where needed, and privilege-review tests.
- Do not create a SECURITY DEFINER public RPC as an access shortcut. Review function ownership, search_path, grants, and auth checks for any privileged SQL function.
- Verify webhook signature, timestamp, idempotency, and replay handling. Validate network-originated links against a merchant/network host allowlist.
- Retention: choose limits for raw feed payloads, click metadata, rejected content, and audit records before launch. Prefer source hashes and minimal aggregates over retaining unnecessary raw content or personal information.
- Add rate limits and bounded payload sizes to operator import and read endpoints.

## 11. Cost architecture and operating guardrails

Current public price references on 2026-12-01 show a planning baseline of $20/month for Vercel Pro, $25/month for Supabase Pro, and $0 for Resend Free—$45/month before taxes, usage overages, and non-covered features. The connected project billing plans were not verified. Existing plan spend may already be present. Free Supabase projects may pause after inactivity, which conflicts with always-on production service. Vercel Hobby is described for personal/noncommercial use; confirm the correct commercial plan.

To stay below the additional $50 cap:
- Keep one Vercel project, one existing Supabase project, one existing verified sender domain, and Resend Free during the pilot.
- Do not create a new database project, new email domain, managed feed vendor, paid AI subscription, premium analytics product, or new paid CDN.
- Keep spend caps enabled and usage alerts active. Disable any metered sync if a cap/alert is unavailable.
- Start with manual import; schedule a single daily run only after quotas, cron entitlement, network limits, and cost metrics are verified.
- Store feed images by reference initially if terms allow; use licensed image delivery rules and avoid copying product images into Supabase Storage unless explicitly permitted.
- Set hard API request, record count, storage, function duration, and email thresholds. Alerts and stop behavior are part of acceptance tests.
- Recalculate costs immediately before approval; prices and plan terms change.

## 12. Reliability, observability, and tests

### Feed and API reliability
- Every import is idempotent, bounded, resumable, and safe to retry.
- Use source cursor/checkpoint, feed version/checksum, unique provider IDs, and upsert conflict rules.
- Implement timeout, retry/backoff on transient errors, circuit-breaker/disable toggle, quota-aware fetching, and a dead-letter/review queue.
- Never treat an empty response as a verified empty catalog if the source request failed.
- Use safe structured logs with request/run IDs and counts, not credential values or complete signed URLs.
- Track feed freshness, provider error rate, rejected field counts, offers awaiting review, stale offers visible (target zero), click redirects, and commission reconciliation gaps.
- Revenue is reported only from provider transactions; displayed commission rate and expected earnings must not be portrayed as guaranteed income.

### Tests required before public launch
- No local/business/community data is changed or republished by an online deal import.
- Feed normalization preserves exact decimal price and ISO currency; missing/invalid price cannot publish.
- Unsupported host, invalid destination, stale/expired item, false discount, missing source ID, invalid image license, duplicate source ID, malformed payload, and replayed webhook are rejected/quarantined.
- Only approved/current offers are returned to public API.
- Direct route rejects arbitrary destinations and refuses expired/unapproved offers; click event is recorded safely.
- Network credentials are never returned to the browser or logged.
- Admin unauthenticated and unauthorized API requests fail; role separation and audit event behavior are verified.
- Commission events deduplicate and represent reversal/paid states truthfully.
- Budget limit stops imports/AI at the configured threshold.
- Existing homepage/local search, city/category filters, local deals, Happy Hours, jobs, business profile, onboarding, Apps Script handoff, analytics, and media uploads still pass.
- Mobile and desktop responsive checks include 390, 430, 768, 1024, 1280, 1440, and 1920 where applicable; no page-level horizontal overflow.
- Run the existing built-in Node test suite and CI on every PR.

## 13. Decision gates before writing commerce code

A future implementation PR may start only after the owner confirms:
- Vercel project/team/domain mapping and actual environment names (without exposing secret values);
- Supabase project is active and its schema, migration history, backup/restore posture, RLS, and Storage policies have been inspected;
- Resend sender domain is valid if notifications are needed;
- one affiliate network has accepted Price Market, approved the site, and granted documented product/feed/report access;
- a visible affiliate disclosure and privacy/data-retention policy approach is approved;
- actual baseline vendor plan costs and $50 cap/stop controls are known;
- the desired initial merchants/categories and who can approve offers are identified.

Until then, documentation and isolated non-production tests are allowed; no production changes or live affiliate data ingestion should occur.
