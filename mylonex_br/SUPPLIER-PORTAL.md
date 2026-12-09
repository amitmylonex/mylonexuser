# Supplier portal implementation and verification

## Root cause of the screenshot

Read-only inspection of the configured shared database verified that the screenshot account has a `SUPPLIER` User linked by UUID to an `APPROVED` SupplierProfile. It has two matches, both `PENDING_ADMIN_REVIEW`, and neither has `forwardedAt`. One parent RFQ is approved; the other is pending. Parent RFQ approval alone does not turn a pending supplier match into a forwarded inquiry. The empty inbox is therefore correct for this account. Neither match was altered or forwarded during this work.

Separate implementation defects were found: supplier reads and quote writes filtered by only `fabric_quick_rfq`/`buyer_batch` origins, potentially hiding forwarded legacy requests; lists stopped at 100 with no pagination; decline was absent; supplier account, catalog and order navigation were absent; six supplier lifecycle values existed in the shared DB but only three were projected; buyer list responses omitted their expected `bestQuote`; buyer detail serialization included unreviewed internal quote notes/metadata; and ordinary portal API failures did not trigger expired-session routing.

## Authentication and business rules

- Supabase Auth identifies the user. The backend verifies the bearer token and reads the database User role; browser metadata cannot grant Supplier or Admin privileges. `User.id` is the Auth UUID. `SupplierProfile.userId` is unique and resolves the supplier account.
- Public signup remains Buyer-only. Existing Admin provisioning remains the supplier creation path.
- Missing profiles return a specific account-linkage error. Only approved suppliers can read or change marketplace data. Pending, suspended, paused and removed suppliers can inspect/edit their account and see their restriction. Deleted profiles cannot edit credentials/account data.
- Matches with `PENDING_ADMIN_REVIEW` or `REJECTED_BY_ADMIN` stay hidden. Only the supplier's own forwarded or previously declined matches are visible, independent of RFQ origin. The current workflow is for BUYER-originated production RFQs.
- Quotes require positive bounded price, MOQ, lead time and dispatch location. Rejected quotes can be revised; other existing responses reject duplicate submissions. Shared portal/inbound-WhatsApp quote writes enforce approval, ownership, forwarding, open sourcing and the deadline. RFQ, supplier and match locks serialize quote/decline writes with Admin changes. Declining after any quote is prohibited.
- Supplier declines persist reason, time and actor using the existing rejection fields, retain inquiry visibility and stop notification reminders through the existing `DECLINED` state.
- Supplier APIs never return buyer identity/contact columns, raw specPayload, buyer image URLs, or provider tokens. Requirement text is redacted for email, phone and links. Specifications/shade names are whitelisted and bounded. Buyer APIs return quotes only in released/accepted states; internal notes, Admin metadata and supplier estimates are withheld.
- Dashboard/list totals use the same ownership/visibility predicates and partition received RFQs into awaiting response, quoted and declined. Search filters do not change global dashboard totals.
- Buyer acknowledgements and their existing queue remain independent of supplier forwarding approval. No notification settings were enabled or altered.

## API contracts

All paths are under `/api/v1`, require a verified Supplier identity and use `Cache-Control: no-store`.

| Method | Path | Contract |
| --- | --- | --- |
| GET | `/supplier/inquiries?q=&status=all&page=1` | 20 per page; status all/awaiting/quoted/declined; bounded search; items, filteredTotal, page, pageSize, totalPages, global totals |
| GET | `/supplier/inquiries/:matchId` | Own explicitly forwarded/declined match, sanitized requirements/specifications, own quote and persisted decline |
| POST | `/supplier/inquiries/:matchId/quote` | Validated existing quote fields; new/revised response enters `PENDING_ADMIN_REVIEW`; repeated writes conflict |
| POST | `/supplier/inquiries/:matchId/decline` | `{ reason: string (5–1000), confirmed: true }`; persisted supplier rejection |
| GET | `/supplier/profile` | Own login email, contact name, company, status, phone, city, dispatch location and consent |
| PATCH | `/supplier/profile` | Only fullName, phone, city, dispatchLocation, whatsappConsent; rejects ownership/email/status/role changes; existing shared DB rate limit |
| POST | `/supplier/password` | Current-password reauthentication, newPassword and matching confirmPassword; 8–128 character supplier policy; existing provider service and rate limit |
| GET | `/supplier/catalog?q=&page=1` | Own quick catalog entries; 20 per page |
| PATCH | `/supplier/catalog/:id` | Own entry price, availability, MOQ and lead time only; approval required |
| GET | `/supplier/orders?q=&page=1` | Own persisted legacy orders, tracking/status and minimal fabric details; no buyer identity/contact/documents; 20 per page |
| POST | `/supplier/orders/:id/status` | Expected-status transition PAYMENT_RECEIVED → PRODUCTION → READY_FOR_DISPATCH → DISPATCHED; tracking required for dispatch; milestone persisted atomically; Admin retains payment/delivery authority |

Frontend navigation now connects Dashboard, Inquiries, Catalog, Orders and Account. Screens have loading, genuine empty, error/retry and saved states. Mutation controls use immediate in-memory submission locks; the backend independently serializes/conflicts state-changing actions. Session expiry from portal APIs returns the user to login. The mobile inbox was visually inspected at 390px and checked for horizontal overflow.

Admin credential management remains in `adminfr`/`adminbr`. Recovery emails now use reset-specific wording rather than announcing creation of an existing account. `mylonex_fr` handles existing `/auth/confirm?type=recovery&token_hash=...` links, verifies the one-use token with Supabase, removes it from the URL, validates/updates the password through the existing browser Auth client and clears that recovery session. Signed-in supplier password changes use the backend current-password service. No existing password is fetched or displayed.

## Schema and environment safety

The configured application database is hosted remotely in Supabase. It was used only for account/match reads and system-catalog inspection. Its existing SupplierStatus/OrderStatus enum values, `orders`, `order_milestones` and `profile_rate_limits` columns were verified before relying on them.

Prisma changes extend the partial projection with existing lifecycle values and legacy order tables; they do not introduce database structures. No production migration, `db push`, credential update, RFQ mutation or test-account creation was performed. Do not use `db push` on the partial `mylonex_br` schema. Normal deployment should regenerate the client and restart the API; local generation hit Windows' loaded query-engine DLL replacement lock while the existing dev API was running. Generated model code was produced and all real database tests/builds used it successfully; release installation should generate with the API stopped.

Write verification used a fresh PostgreSQL cluster restricted to `127.0.0.1:55439`, database `supplier_portal_test`. Only this empty disposable DB received the full Admin schema and existing additive buyer-profile/acknowledgement patches. Final SQL verified zero Users, suppliers, RFQs, matches, quotes and orders after fixture cleanup, then this test-only database server was stopped. No worker was started. Notification delivery and Auth verification were explicit test doubles, never real provider requests.

## Verification evidence

### Real database and browser

- `adminbr/test/supplier-portal.integration.test.ts`: real separate Prisma clients from both backends, actual route injection and Admin services against the disposable DB. Buyer submission, pending visibility, Admin forwarding, legacy origin visibility, direct ownership rejection, invalid/duplicate quote rejection, revision, Admin quote queue/release, buyer quote privacy, decline/quote race, totals, search/page bounds, catalog ownership/update, profile persistence, order ownership/milestones and account restrictions passed.
- `mylonex_fr/tests/phone/supplier-database.spec.ts`: real Chrome UI → local HTTP backend → disposable PostgreSQL. Pending inbox was empty, real Admin service forwarding made the RFQ visible, UI quote persisted on reload, buyer saw no quote before release and saw the released price afterward, another supplier's direct HTTP request failed, UI decline persisted after reload, and mobile list layout/totals passed. Buyer RFQ creation and Admin review were exercised through APIs/services, not clicks in the separate Admin frontend. Supabase identity verification was simulated for the fixture users; no real Auth accounts were created. The mobile screenshot is in this test's `test-results` directory.

### Mocked browser and regression tests

- Six supplier browser fixture tests passed: quote persistence, duplicate-click prevention, decline, filters, empty/error/retry/loading states, pending-account presentation, mobile navigation/profile/catalog/orders, expired sessions, and the Admin recovery-link password form. HTTP/provider responses in these six tests were mocked.
- Admin backend full suite: 171 passed, including the real disposable DB integration above. After reset-email wording changes, 17 supplier provisioning/credential regressions passed again.
- Marketplace backend full suite: 40 passed, one unrelated optional database test skipped; includes the real RFQ database test and new supplier endpoint authorization/privacy tests (`supplier-portal-tests.log`).
- Current frontend feature/shared unit tests: 12 passed. The broader RFQ parser run completed with 1,978 passing tests, one failure in the existing `matt-weave-regression.test.ts` (expected absent fabric state, existing parser returns `finished`), and a Vitest worker reporting timeout during the large composition matrix. Parser/default-state code was not changed in this task. These broader checks are not claimed as passing (`supplier-rfq-unit-tests.log`).
- Marketplace frontend/backend production builds and backend typecheck passed. Frontend lint exited successfully with existing warnings. The frontend production build used `VITE_API_URL=/` and an HTTPS Admin origin because its existing build guard correctly rejects development HTTP URLs.
- An initial unrestricted Vitest discovery also entered `.legacy-preview` and encountered archived Next.js environment/route test failures; that run was stopped. It is not reported as a passing current-app suite.

To rerun cross-backend/browser database checks, explicitly set `SUPPLIER_TEST_DATABASE_URL` to the isolated loopback `supplier_portal_test` URL. Each test refuses remote targets. The ordinary existing RFQ database test uses `RFQ_TEST_DATABASE_URL`, likewise restricted to a loopback `_test` DB.

## Current boundaries

- The screenshot account still has zero forwarded inquiries until an Admin explicitly forwards an eligible pending match. Automatically forwarding those real records would violate the approval gate and was not done.
- Real Supabase sign-in/password recovery delivery and outbound WhatsApp/email were deliberately not invoked. Provider recovery requests were browser-mocked; authenticated identity and business/database behavior were separately verified as described above. Prior Admin credential-management tests remain available in `MylonexAdmin/adminbr/test`.
- Catalog pricing/availability, profile/account security and order milestones are now connected in this frontend. Fabric specification authoring, imports, detailed woven products/capabilities, lifecycle changes, payment and delivery confirmation remain in their existing Admin workflows. Legacy-only supplier-as-requester/sampling submission and self-deletion screens were inspected as reference but were not newly exposed as unsupported or destructive controls.
- Existing access JWTs can remain valid until expiry after an Admin password update; the earlier credential flow documents and verifies refresh-session revocation.

## Files changed for this task

`mylonex_br`: `prisma/schema.prisma`; `src/app.ts`; `src/modules/rfqs/{routes,schema,service}.ts`; new `src/modules/suppliers/{inquiries,inquiry.routes,account.routes,workspace.routes}.ts`; `test/rfq.test.ts`; new `test/supplier-security.test.ts`; this report.

`mylonex_fr`: `src/App.tsx`; `src/AccountRoutes.tsx`; `src/routes.ts`; `src/shared/components/PortalLayout.tsx`; `src/shared/session/{auth,portal-api,rfq-api}.ts`; `src/features/supplier/{InquiryPages,SupplierDashboard,SupplierPortal}.tsx`; new `SupplierAccount.tsx`, `SupplierWorkspace.tsx`; new `src/features/auth/RecoveryPage.tsx`; new `tests/phone/{supplier-portal,supplier-database}.spec.ts`.

`adminbr`: `src/modules/suppliers/supplier-provisioning.provider.ts`; `supplier-credentials.service.ts`; new `test/supplier-portal.integration.test.ts`. Existing `adminfr` forwarding, quote-review and credential UI were reused without a new frontend edit in this task.

Existing unrelated working-tree changes were retained. Builds regenerated local dist outputs; tests produced normal logs/screenshots/results.
