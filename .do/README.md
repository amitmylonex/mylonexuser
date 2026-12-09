# DigitalOcean deployment review — 26 November 2026

## Deployment status

**Prepared locally; not deployed.** No resources were created, payment details
entered, live traffic changed, or source data modified. User requested that both
existing source environments remain unchanged pending review. There is no
deployed commit, assigned frontend/API URL, target backup, or cloud restore yet.

Checkout: `https://github.com/amitmylonex/mylonexuser.git`, branch `main`, commit
`cd753a90d41848edace091ccc46d068391be1f2d`. Initially clean. Changes in this
checkout are uncommitted. No applicable AGENTS.md was found in this checkout or
its ancestor directories. The adjacent legacy checkout has its own AGENTS.md;
it was read and that checkout was not modified.

## Repository and request traces

Both components use npm/package-lock.json and Node 24 (tested with 24.14.1,
npm 11.11.0; engines now pinned to 24.x). Backend `postinstall` generates Prisma
6.19.2; `npm run build` runs TypeScript; `npm start` runs `dist/index.js`.
Frontend `npm run build` runs TypeScript and Vite, producing browser-only `dist`.
Existing `mylonex_fr/vercel.json` is Vercel-specific, not a DigitalOcean fallback.
The new spec sets `catchall_document: index.html` and preserves `/api` upstream.

Homepage: `mylonex_fr/src/features/home/LandingPage.tsx` calls
`request('/public/featured-fabrics')` in `src/shared/api.ts`, which adds `/api/v1`.
`mylonex_br/src/app.ts` registers `modules/catalog/routes.ts`; the handler joins
`supplier_catalog` and `SupplierProfile` in PostgreSQL, filtering active fabrics
and APPROVED suppliers. `infrastructure/services.ts` owns the Prisma connection.

Login: `mylonex_fr/src/shared/session/auth.ts` calls Supabase
`signInWithPassword`; the SDK persists/refreshes the browser session in local
storage (`mylonex-buyer-session`). `shared/session/portal-api.ts` sends a Bearer
token to `/api/v1/auth/session`, then loads the appropriate account. Backend
`modules/auth/verify-session.ts` calls Supabase `getUser(token)`, requires confirmed
email, and looks up `User.id`/`User.role` in PostgreSQL. Database roles are BUYER,
SUPPLIER, ADMIN; a browser-supplied role does not grant access. Frontend
`AccountRoutes.tsx` and `routes.ts` choose/gate dashboards. Admin is redirected to
the separate `VITE_ADMIN_URL`. API auth uses bearer tokens, not session cookies;
changing SameSite cookies does not resolve this architecture. CORS permits only
configured frontend/admin origins; several mutating routes also check Origin.

RFQ: frontend `shared/session/rfq-api.ts` and legacy builder HTTP adapter send
authenticated requests; `mylonex_br/src/modules/rfqs/routes.ts` checks role and
ownership, then `service.ts` / `batch.ts` write `communication_requests`, matches,
and batch receipts transactionally. Suppliers see only approved/forwarded matches;
buyers see quotes only after admin release. The new backend also implements
`/api/v1/admin/rfq-review`; `mylonex_admin/src/features/admin/rfq-api.ts` uses it.

## Dependencies and settings actually read

Paths below are relative to this checkout unless explicitly marked adjacent.

| Dependency / owner | Required flow and environment names | Evidence |
| --- | --- | --- |
| PostgreSQL / API | Catalog, roles, profiles, RFQs, matches, quotes, chat; `DATABASE_URL` | `mylonex_br/src/infrastructure/services.ts`, `prisma/schema.prisma` |
| Supabase Auth / browser + API | Required login and signup; browser `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`; API `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` | frontend `shared/session/auth.ts`; backend `modules/auth/routes.ts`, `verify-session.ts` |
| API routing / frontend | `VITE_API_URL`; `/` works for same-origin ingress | frontend `shared/api.ts`, `legacy-rfq/adapters/http.ts` |
| Browser origins / API | `FRONTEND_ORIGIN`, optional `ADMIN_ORIGIN`; `HOST`, `PORT`, `NODE_ENV`, `LOG_LEVEL` | backend `config.ts`, `app.ts`, `index.ts` |
| Supabase product images / API | Required for RFQ image upload; `SUPABASE_PRODUCT_IMAGES_BUCKET`; same server Supabase settings | backend `modules/rfqs/extraction-routes.ts` |
| Supabase private avatars / API | Required for avatar feature; `SUPABASE_AVATARS_BUCKET` (default `mylonex-avatars`); private signed URLs | backend `modules/profile/profile.routes.ts`, `profile.avatar.ts` |
| Existing catalog/quote images | DB stores URL arrays/references, not image bytes; retain original buckets/CDN or migrate and verify objects separately | `prisma/schema.prisma`: imageUrls, images, buyerImageUrls, responseImageUrls, avatarPath |
| OpenAI / API | Optional chat fallback; image OCR/audio need provider; `OPENAI_API_KEY`, chat `OPENAI_CHAT_MODEL` | backend `modules/chat/routes.ts`, `modules/rfqs/extraction-env.ts`, extraction routes and legacy services |
| Confirmation email / Supabase | Signup depends on provider email/SMTP settings; callback is `<FRONTEND_ORIGIN>/auth/callback` | backend `modules/auth/routes.ts`; frontend `features/auth/confirmation.ts` |
| WhatsApp inbound / API | Opt-in `/api/v1/whatsapp/webhook`; `WHATSAPP_ENABLED`, `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | backend `modules/rfqs/whatsapp/inbound.ts`, `whatsapp-flow-token.ts` |
| Outbound notifications/jobs | No registered outbound send adapter or scheduler in this buyer API; do not assume automatic WhatsApp works | `mylonex_br/RFQ-PORT.md`, `modules/rfqs/whatsapp/delivery.ts`, `src/app.ts` |
| Admin + remaining legacy pages | `VITE_ADMIN_URL`, `VITE_LEGACY_SITE_URL`, `VITE_TERMS_URL`, `VITE_PRIVACY_URL`; some catalog-detail, supplier catalog/profile, legal links remain on `www.mylonex.com` | frontend `routes.ts`, `shared/components/SiteLink.tsx`, `features/auth/AuthPage.tsx` |

Local backend .env contains legacy POSTMARK_*, WHATSAPP_ACCESS_TOKEN/template
settings, CRON_SECRET, APP_BASE_URL and NEXT_PUBLIC_SITE_URL. This buyer backend
does not read those legacy settings. Copying that .env wholesale would enable
neither legacy email dispatch nor scheduled reminders. Do not copy it to cloud.
No tracked `127.0.0.1:55439` or stale Render/Vercel production API origin was found
in active buyer API/frontend source. Local `.env.local` uses a localhost API;
the build now rejects that rather than silently shipping it.

## Data review and migration blockers

Redacted read-only observations of the current buyer/supplier configured DB:
4 Users, 2 BuyerProfiles, 1 SupplierProfile, 1 communication_request,
1 match, 0 responses. All 4 application user IDs matched `auth.users` IDs.
`public._prisma_migrations` is absent. These are observations of a candidate
source, **not confirmation that it is the authoritative customer environment**.
The observed existing connection reported `pg_stat_ssl.ssl=false`; production
configuration now requires explicit TLS. Target TLS has not been tested.

The current buyer API and adjacent `../MylonexAdmin/adminbr` use the same
Supabase Auth URL and matching DB hostname, database name and username (pooler
ports differ); the deployed admin settings are not yet proven. The adjacent `../mylonex-nextjs` uses a different
Auth URL and different database connection identity. User chose to keep both
unchanged until review. Do not copy customer rows or switch writes yet.

`mylonex_br/prisma/schema.prisma` explicitly describes a partial legacy projection.
Only an additive buyer-profile SQL patch is checked in. There is no valid
full production migration chain in this repo. Adjacent legacy migrations and
separate admin migrations exist, but cannot be declared authoritative merely
because they exist. Do not use db push, migrate dev/reset, or synthesize a
production baseline from the projection.

A schema-only snapshot (no customer rows or identities) was exported read-only
to a local temporary directory outside Git. For local PostgreSQL 18 restoration,
the copy omitted `CREATE SCHEMA public` (already present) and provider-specific
`ALTER COLUMN ... SET (pg_attver=...)` metadata. The remaining schema restored
transactionally into a new loopback database; the additive buyer profile patch
was reapplied transactionally and was idempotent. This establishes a local
compatibility test only, not a verified PG17 production migration or data restore.
The provider-specific dump metadata is a real migration compatibility issue to
resolve with the authoritative source's supported dump tooling.

Before any approved cutover:

1. Confirm authoritative DB, Auth project, storage buckets, deployed admin API,
   all legacy writers, notification workers and callback/webhook owners.
2. Take a consistent encrypted/restricted-access full backup from that source
   using its supported direct/session connection (not the transaction pooler),
   with globals/roles/extensions assessed separately. Keep backup outside Git.
3. Restore to an isolated approved target, with no production writes and outbound
   email/WhatsApp suppressed. Preserve IDs and full schema, not only projected
   tables. Preserve auth identities in Supabase unless a separate approved Auth
   migration is designed. Preserve storage objects and verify reference reads.
4. Compare table counts, PK/FK relationships, orphan counts, role distribution,
   Auth IDs, representative RFQs/matches/quotes, image references and signed avatars.
5. Review a delta strategy: pause *all* source writers for a final consistent
   backup/restore, or use rehearsed CDC with lag/sequence reconciliation. The
   initial copy alone cannot capture subsequent writes.
6. Obtain explicit traffic/write-switch approval. Admin and buyer API must use
   the same authoritative target before RFQ writes resume. Verify new buyer RFQ
   visibility to the intended admin and supplier access after approval.

## Account, proposed resources and cost

Authenticated browser: team “My Team”; wizard project “first-project”. The
displayed signup balance is **$5.00**. Account shows “Finish Account Set Up” and
requires adding a payment method before the first resource. The $31/month
wizard was unsubmitted: two frontend web-service containers plus a development
DB, with no separate buyer backend. It was not created. Complete app/database
inventory and free-slot allocation could not be verified behind account setup;
recheck before creating anything, and reuse approved resources if present.

No doctl installation, DigitalOcean connector, or authenticated API token was
available. `propose-app-spec` was therefore not called. YAML parses locally;
this is **not provider validation**. Template blanks are deliberate deployment
blockers; fill public settings and secrets through secure provider settings.
Do not commit a filled template. Re-propose the final spec and check account
allocation, regional stock, instance sizing, DB storage and pricing first.

| Proposed component | Configuration | Monthly baseline before credits |
| --- | --- | --- |
| Frontend `frontend` | Static `mylonex_fr/dist`, global CDN, index.html fallback; bundled with API app | $0 incremental |
| API `api` | App `mylonex-user`, BLR, 1 fixed shared vCPU / 512 MiB, 1 instance (`apps-s-1vcpu-0.5gb`) | $5 |
| DB `mylonex-postgres` | Separate managed PostgreSQL 17, BLR1, 1 shared vCPU / 1 GiB, 1 node (`db-s-1vcpu-1gb`); disk allocation needs final quote | From $15 |
| Total | No standby/HA, no workers, no dedicated egress IP | **From $20/month** plus tax/overages/external providers |

This is an estimate, not a billing approval request or provider quote. 512 MiB
is a candidate for low traffic: local API + smoke proxy used about 100 MiB after
25 catalog reads, but OCR/image/voice peak memory and real concurrency remain
unmeasured. Resize only with cost approval. Region BLR/BLR1 is documented for
App Platform and managed PostgreSQL and favors Indian users; measured network
latency and account capacity are unverified. Static content uses the CDN.

Managed PostgreSQL includes daily backups and a seven-day PITR window; no target
exists, so neither backup coverage nor a restore drill has been verified on it.
Restrict trusted sources to the approved app and necessary admin backend;
temporary migration access must be narrow and reviewed. Use a dedicated runtime
DB user and explicit `sslmode=verify-full` with provider CA where supported;
at minimum require encrypted TLS and verify pg_stat_ssl on the real target.
No public “all sources” rule. App spec does not create a development database.

After signup credits, baseline recurs at from $20/month. With only $5 available,
that balance covers roughly one quarter of a month at that baseline, not free
hosting indefinitely. Exact expiry was not visible; policy is 90 days from
signup. An alert is not a cap. No spending was authorized beyond free use.

Startup credits: user says MyloNex has not yet been accepted. The current
DigitalOcean Startups page says new applications are paused until early 2027;
active awards continue. Award amounts vary. No $5,000 award is verified or
included in this estimate. Old Hatch pages are not the current application rules.

## Validation results (local only)

| Check | Result |
| --- | --- |
| npm ci, both lockfiles | Passed; backend generated Prisma client |
| Backend typecheck + production build | Passed |
| Frontend lint | Passed with 20 existing warnings |
| Frontend production build | Passed with VITE_API_URL=/; large chunk warning |
| Backend tests without DB | 26 passed, 3 skipped |
| Backend tests with isolated schema | 28 passed, 1 failed, no skips: `test/rfq.test.ts:60` expects `bestQuote.price`, absent in current list response. Prior RFQ creation, forwarding, quote revision and release assertions passed before that assertion |
| Frontend chat/profile | 2 chat + 4 profile passed |
| Frontend RFQ corpus | 1,962 passed, 1 failed (MATT expects unstated fabricState, receives finished; already documented in RFQ-PORT.md); also Vitest worker onTaskUpdate timeout |
| Built frontend → built API → disposable PostgreSQL | Browser displayed synthetic “Deployment Test Cotton” returned from real SQL catalog join |
| Nested buyer route refresh | Built SPA loaded and redirected anonymous session to sign-in gate |
| Health/readiness through local ingress | /api/v1/health=ok; /api/v1/ready=ready |
| API restart persistence | Original synthetic catalog record remained retrievable after stopping and restarting the built API; readiness remained ready |
| Production configuration rejection | Backend rejects local HTTP origin; frontend build rejects localhost API |
| Frontend bundle inspection | No matches for configured server secret values; no localhost:4000 API or 127.0.0.1:55439 |
| Customer data backup/restore and live logins/uploads | Not performed; source review/cutover on hold; no designated test accounts |
| Dependency audit | Backend: 4 high findings through Prisma tooling; frontend: 1 moderate, 1 high (xlsx), 2 critical through Vitest/tinypool. Major upgrades/no automatic xlsx fix; recorded, not force-upgraded outside deployment scope |

Auth fixtures and synthetic data tests do not prove live Supabase login/session
persistence, signup email, storage, hosted OCR/audio or Meta binding. No real
emails, WhatsApp messages or provider AI calls were sent during local smoke tests.

## Approved-deployment procedure and rollback

After source review, budget approval, account setup and final provider proposal:
push a reviewed commit; deploy_on_push remains disabled to prevent unintended
updates. Create/reuse only the approved managed DB, restore through the verified
owner migration process, set trusted sources and TLS, then inject DATABASE_URL
and SUPABASE_SECRET_KEY as runtime secrets. Set matching public Supabase settings
in frontend build variables. Optional OPENAI settings stay server-side and
WHATSAPP_ENABLED stays false for staging. Configure real ADMIN_ORIGIN/admin URL
only for the reviewed admin environment. Do not add email-sending credentials
to the test deployment.

Use assigned HTTPS APP_URL initially, `VITE_API_URL=/`, exact Supabase callback
allowlist `<APP_URL>/auth/callback`, and a reviewed signup email template. Verify
health *and* readiness, nested routes, buyer/supplier logins, correct dashboards,
session refresh, UI RFQ creation/readback, admin visibility and supplier approval
flow. Verify upload/signed retrieval and persisted records after API restart.
Record assigned URLs, deployed commit, actual resource names/size, TLS evidence,
cost, backup/PITR state and restore drill. Domain or source-write switch requires
separate explicit approval.

Rollback before cutover: leave source traffic unchanged and deploy the prior
reviewed app revision if needed; do not delete resources as part of this task.
Rollback after cutover: freeze writers, assess/reconcile target-only writes,
restore matching app revisions and reviewed connection/origin settings, then
switch all writers together only with approval. Never blindly point old code
at a now-divergent source DB. Preserve source backups, Auth and storage.

## Sources checked

- [App pricing and propose operation](https://docs.digitalocean.com/products/app-platform/details/pricing/)
- [App spec reference](https://docs.digitalocean.com/products/app-platform/reference/app-spec/)
- [PostgreSQL pricing](https://docs.digitalocean.com/products/databases/postgresql/details/pricing/)
- [PostgreSQL backup/restore](https://docs.digitalocean.com/products/databases/postgresql/how-to/restore-from-backups/)
- [App availability](https://docs.digitalocean.com/products/app-platform/details/availability/)
- [PostgreSQL availability](https://docs.digitalocean.com/products/databases/postgresql/details/availability/)
- [Signup credit requirements](https://docs.digitalocean.com/platform/billing/signup-credit/)
- [Current startup program](https://www.digitalocean.com/startups)
