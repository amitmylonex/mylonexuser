# RFQ builder and WhatsApp port

Production routing: user frontend https://mylonexuser.vercel.app uses https://mylonexuser.onrender.com;
Admin frontend https://mylonexadmin.vercel.app uses https://mylonexadmin.onrender.com.
Meta's callback is https://mylonexuser.onrender.com/api/v1/whatsapp/webhook.
Admin sends forwarded invitations with its consent-checked RFQ worker. Enable WHATSAPP_ENABLED and
RFQ_NOTIFICATION_WORKER_ENABLED on Admin, sharing the user backend's sender ID, access token and app secret.
The user backend saves signed Flow quotes and durably queues confirmations and correction forms.
Invalid submissions get a fresh signed Submit Quote form; `Edit quote RFQ-YYYYMMDD-NNNN` requests
one for an open RFQ with no saved quote or an Admin-rejected quote. Already submitted quotes await Admin review.
Reply jobs use whatsapp_webhook_events with event_type=supplier-reply; duplicate inbound messages cannot
queue duplicates. Ambiguous sends are not retried automatically. No extra database migration is required.

| Legacy source | Contract in the new project |
| --- | --- |
| `app/buyer/inquiries/new/page.tsx` and `builder/` | Role-gated buyer workspace. Manual lines, text parsing and reconciliation, spreadsheet review, handwritten transcription review, and voice recording/transcript review. Imports remain editable local drafts until explicit submission. |
| `app/api/buyer/inquiries/{extract-text,extract-image,voice,upload}/route.ts` | Corresponding bearer-authenticated `/api/v1/buyer/inquiries/*` endpoints. Text retains the deterministic fallback. Image and audio processing retain consent checks and bounded payloads. Storage uploads use a separately configured development bucket. |
| `src/domains/rfq/batch/{schema,repo,service}.ts`, `src/domains/rfq/production.ts`, `src/domains/requests/matching.ts` | Batch creates CommunicationRequest rows, up to eight eligible catalog/woven matches per line, and an RfqBatch receipt atomically. Matching runs inside the local write transaction so a failure rolls back the batch. The receipt's dispatch counts describe local matching only. Same key and validated payload returns the receipt. A different payload with the same key returns 409. Legacy single catalog RFQs keep their exact match path. The historical Inquiry table is not involved. |
| `src/domains/notifications/whatsapp-supplier.ts`, `whatsapp-supplier-payload.ts`, and `src/domains/admin/approvals.ts` | Legacy automatic dispatch can send a matched template with allowPendingReview; it also permits unmatched recipients for templates other than the Flow-enabled template. Legacy manual forwarding sends after approval. The new app has no registered enqueue trigger or Meta send adapter. |
| `app/api/whatsapp/webhook/route.ts`, `whatsapp-inbound.ts`, `whatsapp-flow-token.ts`, and `whatsapp-quote-parser.ts` | Opt-in Flow webhook at `/api/v1/whatsapp/webhook`. Verify raw-body HMAC and configured recipient number ID. Match token binds match, supplier and request ID. Verify approved, opted-in supplier and normalized sender number. Save the quote and deduplication event in the same transaction. Text, status callbacks and reminder flows are not wired. |
| `diagnostics/whatsapp-flow/rfq-supplier-quote-v6.json` | Preserved two-screen Flow definition. Maps per-meter price, basis/validity, total and per-colour MOQ, lead time, sample details and remarks. Admin still releases each quote through the existing review endpoint. |

The conflicting states are `PENDING_ADMIN_REVIEW` at automatic send and
`FORWARDED_TO_SUPPLIER` for portal visibility and inbound quote authorization.
Sending a Flow to every approved, consented supplier would also require a
match assignment for each recipient. The queue functions currently accept
only forwarded matches. They use the existing event table for stable job IDs,
bounded backoff on explicit retryable results, and an uncertain state after a
transport exception. A crash during a send leaves a claimed job for manual
reconciliation. There is no scheduler or live provider configured.

The Prisma changes are projections of existing legacy tables and enums.
The disposable local schema already had the batch receipt, catalog, location,
and WhatsApp event tables. No DDL was applied. Production should not be
synchronized from the partial Prisma projection.

Validation used throwaway PostgreSQL and local Auth/provider fixtures. Run
`npm run test:rfq` in the frontend for the imported extraction corpus. The
MATT 2/2 fixture expects no fabric state, while both the legacy baseline and
the port infer finished. Hosted image OCR, voice processing, reference photo
storage, and Meta template/Flow binding need a dedicated staging check.


## Buyer WhatsApp acknowledgement (4 December 2026)

Active flow: BuyerPortal loads BuyerWorkspace at /buyer/inquiries/new.
useBuilder.ts saves its pending submission and retry key in localStorage;
adapters/http.ts maps its call to POST /api/v1/buyer/inquiries/batch.
Single-line submissions use this same endpoint. batch.ts assigns RFQ numbers,
saves requests and local matches, the batch receipt and one acknowledgement in
one transaction. Summary.tsx confirms the saved RFQ references. Buyer list/detail
read the committed rows; pending without forwarding appears as Under Review.
Zero matches or quotes does not prevent acknowledgement queueing.

The separate POST /api/v1/buyer/inquiries/from-fabric endpoint now requires a UUID
idempotencyKey. FabricCard persists it in sessionStorage before sending, retaining
it across uncertain responses and reloads. Changed details get a new key. Both
endpoints scope keys to the authenticated buyer and reject changed-payload reuse.

Previously this API had no buyer send trigger, Meta sender or startup worker.
The adjacent legacy application has a Meta adapter with one positional template
reference parameter, but this API does not import it. Supplier delivery.ts is an
unregistered helper with no buyer payload. The new dedicated outbox stores buyer
references, recipient snapshot, attempts and provider ID; webhook event records
continue to deduplicate inbound supplier replies. Supplier forwarding and sending
are untouched and still require Admin approval.

### Apply and configure

Apply prisma/patches/20261204_buyer_acknowledgements.sql using psql with
--single-transaction -v ON_ERROR_STOP=1 BEFORE deploying the updated API. Never
use db push or migrate on this partial legacy Prisma projection. Patch application
and repeated application passed on an isolated schema-only copy. The patch was
subsequently applied to the configured database on 4 December 2026 to resolve the
reported profile/login 503 (missing BuyerProfile.whatsapp_consent). Existing buyers default to opted out.
Profile now exposes a WhatsApp acknowledgement checkbox. Only the authenticated
buyer's saved mobile is used, never RFQ contactPhone. Dispatch rechecks preference
and skips if consent is revoked or the saved number changed.

config.ts loads backend .env relative to its module; existing process environment
wins. Frontend .env.local is Vite configuration. The API does not read YAML.
.do/app.yaml is a deployment template: npm start runs dist/index.js, buildApp's
onReady starts the outbox worker when a DB exists and WHATSAPP_ENABLED=true.
This flag also gates inbound webhooks. Queue recording is independent of the
flag, so disabled sends remain queued. There is no new cron or separate worker
service. The deployment template retains false and supplies empty sender settings.

Reuse WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_TEMPLATE_NAME,
WHATSAPP_TEMPLATE_LANGUAGE and WHATSAPP_GRAPH_API_VERSION. Signed webhook handling
also needs WHATSAPP_APP_SECRET and WHATSAPP_WEBHOOK_VERIFY_TOKEN. Confirm the
buyer template is approved with ONE positional body parameter and intended text:

Thank you for your inquiry. We've received your RFQ {{1}} and it's under review.
You can track it in the Inquiries section of your MyloNex account.

The parameter contains the saved RFQ reference, or batch count and references.
Large batches include complete references within the parameter budget, then a
remaining count and pointer to Inquiries. hello_world is rejected. Code cannot
change an approved template's static wording. Template text/approval was initially unverified. A later read-only Meta inspection
confirmed approval and wording; see the submission-feedback diagnosis below.

### Delivery evidence and reconciliation

States distinguish QUEUED, SENDING, ACCEPTED (Meta message ID), SENT, DELIVERED,
READ, FAILED, UNCERTAIN and skipped eligibility. Only explicit HTTP 429 error
rejections retry (backoff, at most three attempts). Timeout, 5xx or missing message
ID stays UNCERTAIN. Crashed SENDING jobs are never automatically reclaimed.
Signed callbacks reconcile via provider ID or biz_opaque_callback_data (outbox ID),
including response-loss races. Delivered/read states cannot regress to sent.
For stranded SENDING/UNCERTAIN, inspect callbacks/provider evidence before manually
requeueing. If acceptance cannot be ruled out, leave unresolved to avoid duplicates.
Logs exclude numbers, tokens, payloads and provider error text.

Read-only original evidence: RFQ-20261203-0003 was pending with zero matches and a
saved buyer phone. The webhook table held two processed inbound events and no
buyer outbound evidence. Historical RFQs are not backfilled. User chose LOCAL-ONLY
verification; no real recipient was contacted. Live verification requires applying
the SQL patch, deploying this API, confirming template approval/wording and valid
credentials, opting in an authorised test buyer, and tracing a fresh submission's
outbox ID to Meta message ID and signed delivered callback. Mocked acceptance and
callbacks do not prove live delivery.

Local verification: acknowledgement endpoint tests cover single/batch creation,
concurrent replay, rollback, invalid submission, missing number, no consent,
provider failure/timeout, callback reconciliation and zero supplier sends. Worker
startup/readiness and shutdown passed using the built API on disposable PostgreSQL.
Backend full suite: 30 passed, one skipped, one known pre-existing bestQuote.price
failure in test/rfq.test.ts. Frontend profile tests: four passed. Production builds
passed (frontend VITE_API_URL=/); lint retained existing warnings.


### Profile/login 503 follow-up (4 December 2026)

The updated profile query failed with Prisma P2022 because the configured database
was missing BuyerProfile.whatsapp_consent. Applied the additive acknowledgement
SQL patch transactionally after the user requested the fix. The real profile
repository query passed afterward, and GET /api/v1/me returned HTTP 200 using
fixture authentication against that same database. Browser sign-in was not
replayed. There were zero queued acknowledgements; no WhatsApp was sent. Existing
buyer preferences remain opted out by default.


## RFQ delivery contact phone (4 December 2026)

Destination.tsx now uses shared/components/PhoneInput with a searchable country
selector and national-number input. libphonenumber-js/max is a dependency in both
frontend and backend so validation uses the same maintained country metadata.
The blank field defaults to India; saved international contacts infer their
country unless a persisted contactPhoneCountry explicitly selects a shared-code
country. useBuilder's existing v1 draft stores this optional ISO country alongside
the original contactPhone. Existing drafts remain readable. Optional profile
prefill only fills an untouched contact, never replaces saved draft input, and
never follows the delivery country. Changing either control saves the phone and
selected country together. Search supports country names and calling codes;
keyboard controls include arrows, Enter, Home/End and Escape.

lineDraft normalizes the shared contact to E.164 for every line; invalid contacts
block submission. Both existing RFQ validation schemas use contact-phone.ts for
country-metadata validation and E.164 normalization. The API field is still
contactPhone; the phone-country UI state is stripped by the request schema.
Backend accepts valid legacy Indian national input as a compatibility path.
Delivery contact does not change BuyerProfile or WhatsApp consent/recipient rules.

Browser checks: npm run test:phone (Playwright, installed Chrome) exercises the
actual /buyer/inquiries/new React route with fixture authentication/network:
blank India, Indian typing, international paste, country name/code search,
keyboard navigation, inline invalid state, overseas profile/draft prefill,
Canada shared-code restoration, 390px mobile layout, and two-line submission.
Fixture network handling keeps customer data and notifications untouched.
Backend endpoint tests against disposable PostgreSQL verify contact normalization
is persisted on every line while the buyer acknowledgement retains the profile
recipient. Unit tests cover invalid and over-prefixed numbers as well.


Contact-phone validation results: three Chrome form scenarios passed; 122 focused
frontend regression tests passed; backend contact/acknowledgement endpoint tests
passed with persisted E.164 contacts on disposable PostgreSQL, including an overseas
contact with Indian delivery. Frontend production build and backend build/typecheck
passed. Lint has existing warnings. The broad extraction run retained its known
MATT fabric-state expectation failure and Vitest onTaskUpdate timeout; contact-related
regressions found during the run were corrected and their focused suites passed.

Final wider RFQ rerun excluding the large dataset file: 1,858 passed, one known
MATT fabric-state expectation failure; no other failures or worker timeout.


## Submission feedback and WhatsApp diagnosis (4 December 2026)

Builder.tsx now opens SubmissionDialog during the existing batch request and on
confirmed success. It reuses FabricLoader (including reduced-motion support) and
a native modal dialog for focus containment and inert background controls. Success
lists saved references in a keyboard-scrollable area; View inquiries navigates to
/buyer/inquiries only after a lightweight buyer-scoped receipt is persisted.
Create another RFQ resets the builder; no timed redirect is used.

useBuilder.ts persists the original pending payload/key before sending, excludes
already persisted pending state from background autosave, and separates confirmed
server success from subsequent browser-storage failures. localStorage failure after
commit falls back to a sessionStorage navigation receipt. If neither store works,
the successful save remains visible and navigation is withheld until Retry saving
confirmation succeeds. The original pending key remains available for safe recovery.

features/buyer/submission-receipt.ts stores only buyer/batch IDs, inquiry IDs,
references and save time, with buyer scoping and a one-day display lifetime.
BuyerInquiryList mounts a fresh, separately fetched RecentSubmission section above
normal filters. GET /buyer/inquiries?submission=<batch UUID> validates ownership,
resolves the saved batch receipt, and returns all its inquiries (up to 200), ignoring
normal list filters/pagination for this focused request. Other buyers receive 404.
Current status comes from the backend; it is not invented from browser storage.
Normal result rows also receive a highlight when they belong to that receipt.

Read-only evidence for RFQ-20261204-0002:
- Saved status pending, zero matches, batch receipt and outbox IDs correlate.
- Buyer profile phone is present and valid; whatsappConsent is false.
- Outbox status SKIPPED_NO_CONSENT, attempts 0, no provider message ID or delivery
  evidence. The blocker is the explicit messaging preference, not Admin approval.
- WHATSAPP_ENABLED=true; a recent pg_stat_activity observation showed an actual
  API connection polling buyer_acknowledgements. No second worker was introduced.
- Using the existing configured credentials, read-only Meta token/business/template
  queries discovered the account and confirmed _mylonex_inquiry_confirmation is
  APPROVED, language en, POSITIONAL, static header Mylonex, one body parameter {{1}}.
  Its actual approved body is: "Thank you for your inquiry with MyloNex! Your inquiry
  ID is {{1}}. Our team will contact you shortly."
- The existing sender correctly maps saved RFQ references to that one body parameter.
  The current approved text does NOT mention Under Review or the Inquiries section.
  Changing static wording requires a template edit/approval through Meta; code cannot
  change that wording while sending the existing approved template.

For future acknowledgements the buyer must enable the Profile WhatsApp preference
and submit a new RFQ. Consent was not enabled by this work, and this historical
skipped acknowledgement was not requeued or backfilled. Supplier outreach remains
behind Admin approval. No real WhatsApp message was sent. Provider acceptance,
rejection and delivery callbacks in automated tests were simulated.

Verification: nine Chrome form scenarios cover single/batch submission, loader,
duplicate suppression, focus, keyboard, reload, same-key recovery after a lost
response, validation rejection, 25-reference scrolling, mobile reduced-motion,
localStorage fallback, and both stores failing after a confirmed save. Database
endpoint tests cover rollback, zero matches/quotes, missing/revoked preference,
invalid number, simulated rejection/uncertainty and zero supplier sends; a 23-line
batch remains retrievable despite unrelated filters/page settings and is denied
to another buyer. Thirteen receipt/phone/draft unit tests passed. Production builds
and backend typecheck passed. No production/customer RFQs were created by tests.


## Visible buyer WhatsApp preference (4 December 2026)

The worker and transactional acknowledgement trigger both use the existing
BuyerProfile.whatsappConsent field (database whatsapp_consent, default false).
GET /api/v1/me already selects it, and authenticated PATCH /api/v1/me/profile
already validates and updates it as an optional strict boolean. No duplicate
preference, new endpoint, database column or notification sender was introduced.

Before this update My profile did not display the setting; Edit profile contained
a small standalone acknowledgement checkbox. WhatsAppNotifications.tsx now exposes
an explicitly titled section on BOTH My profile and Edit profile, directly below
the account card. It shows the saved destination mobile, On/Off status, the exact
requested checkbox text, and a dedicated Save WhatsApp preference button. Changes
are not sent until the buyer explicitly saves. Save failures keep the unsaved
choice visible with an error and do not claim that the saved value changed.

profileApi.saveWhatsAppPreference sends only {whatsappConsent: boolean} through
the existing authenticated PATCH route and publishes the accepted server profile
to the existing cache. The old checkbox was removed from ProfileForm; unrelated
personal-detail saves no longer include a potentially stale consent value.

Verification: two Chrome scenarios use the actual profile route with fixture APIs
to cover visible default-off state, explicit enable, refresh, Edit profile,
exactly one checkbox, a fresh fixture-authenticated login, disable, and failed
save/reload. Eight backend profile tests passed, including a new disposable-DB
integration test of authenticated consent writes, rejected anonymous/malformed or
foreign-identity writes, persistence with a new session verifier, QUEUED for new
opted-in RFQs, SKIPPED_NO_CONSENT when off, revocation before dispatch, and no
resend of historical skips after enabling. No real WhatsApp was sent and no
customer consent was changed. Live recipient delivery remains a separate check
requiring explicit authorisation and an opted-in designated test buyer.


## Piece-dyed paragraph quantity regression (4 December 2026)

Reproduced the exact trousers paragraph beginning "We need 2,500 metres of olive
green 3/1 twill". This was not a missing metre/comma regex: NUMBER/numeric already
recognize commas and k suffixes, and TextAnalysis normalizes metre spellings while
mapping evidence offsets back to the original source. extractPlainQuantities
correctly recognized 2500 and allocated it to Olive Green. reconcileColourTotal
then matched the word "piece" in "piece-dyed" as a non-metre package unit, marked
the colour ledger incomplete and deleted result.quantity. collectPlainFields
therefore returned no quantity; extractPlainLine mapped undefined into draft.quantity.
The builder quantity input displays that as blank and Summary sums it as zero.

The backend AI path used the same reconciliation in source grounding. A correct
AI quantity proposal could be rejected because validAiField compares the proposal
to metres(full fabric source), which also returned undefined after the false
package-unit check. The frontend revalidates the response and reconciles it with
local candidates, so an AI response, a deterministic-mode response, and a provider
failure could all exhibit the same loss before builder state was written.

Both mirrored text/colour-totals.ts modules now exclude piece-dyed / piece dyeing
processing phrases ONLY from that package-unit role check. Original source,
matching spans, evidence offsets, numeric parsing, bounds/conflict rules, and
real piece/roll/kg safeguards remain intact. No quantity or production-cycle
fallback/default was added. The exact paragraph and six metre variants now retain
2500 m through field recognition, source-grounded AI proposals, reconciliation,
draft mapping, browser apply, summary, and draft reload. Production cycle remains
undefined and required, and the Send action stays disabled until required details
are supplied.

New coverage: frontend piece-dyed-quantity.test.ts (16 tests, first observed 15
failures before the fix), backend test/piece-dyed-quantity.test.ts (metre variants,
negative cases, AI grounding and extraction service with a simulated provider),
and tests/phone/paste-quantity.spec.ts (actual React paste/apply flow in Chrome,
local/AI/failure-fallback, summary, missing production cycle and draft reload).
No live provider call or customer RFQ submission was made for verification.


## Registration WhatsApp consent (4 December 2026)

AuthPage.tsx places an optional unchecked checkbox immediately below the mobile
number, with the requested MyloNex wording and Profile helper text. The existing
buyer signup API now accepts whatsappConsent as a strict boolean, default false
when omitted. Signup phone validation uses libphonenumber-js/max, normalizes valid
Indian national/international numbers to E.164, and rejects invalid or extended
numbers regardless of consent choice. Public registration remains buyer-only;
role and client-provided consent timestamps/sources are rejected.

The existing server-managed Supabase app_metadata.mylonex_buyer_signup intent now
stores the validated choice plus a server-generated opt-in timestamp and source
registration BEFORE the database write. User-editable metadata cannot override
that intent. ensureBuyer copies these fields into the same BuyerProfile preference
only when creating a profile; email confirmation and interrupted database creation
therefore retain the original choice. Existing profiles are returned unchanged,
including on repeat signup and later login after a Profile preference change.

prisma/patches/20261204_buyer_consent_tracking.sql adds nullable
whatsapp_consent_at and whatsapp_consent_source fields. Opt-in records a time;
off does not manufacture an affirmative-consent timestamp. Registration decisions
have source registration; explicit later Profile changes use source profile and
update/clear the affirmative timestamp. Existing boolean preferences and historical
unknown audit values are not backfilled. The patch passed repeated application
on isolated PostgreSQL and was applied transactionally to the configured database;
existing consent values were verified unchanged across the schema addition.
No duplicate preference, endpoint or outbound sender was introduced.

Verification: 12 backend tests passed, including strict boolean/phone validation,
checked/unchecked/omitted input, buyer-only role enforcement, confirmation-required
and immediate-session registration, trusted metadata recovery after interrupted
provisioning, registration-to-Profile persistence, consent audit values, and
preservation of existing preferences. A simulated acknowledgement sender verified
that the worker uses the saved registration choice. Four Chrome scenarios used
actual registration and Profile screens with fixture auth/email callbacks and
checked both choices through both verification paths plus refresh. Four existing
frontend profile tests and both production builds passed. No real emails or
WhatsApp messages were sent; browser authentication/provider responses were mocked.
Live WhatsApp delivery remains unverified and requires an explicitly authorised
opted-in test recipient.
