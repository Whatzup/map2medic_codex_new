# Local verification · 18 December 2026

- Type checks, 25 unit tests, production build and two HTTP smoke starts passed. With MySQL unavailable both readiness aliases returned 503.
- The frozen route inventory matched 240 Express operations including all 214 legacy method/path pairs. This checks literal declarations with normalized parameters.
- Disposable MySQL initialization through migration 006, repeat migration and integration checks passed before and after removal. Coverage includes sessions, ownership, concurrent bookings, provider offers, payments, prescriptions, teleconsultation, staff actions and safety delivery.
- A separate compiled-server probe against freshly migrated disposable MySQL passed twice. Both readiness aliases returned 200 with isDbAvailable true. The local development database passed the read-only release check.
- Workflow YAML parsing, deployment shell syntax and offline npm ci dry run passed. No hosted workflow or deployment was triggered.

## Outstanding evidence

The public health endpoints identified Express without the expected build identity. Both public readiness aliases returned 404. The archived legacy suites were not executed side by side. Full response equivalence, browser workflows, live gateway and OTP delivery, socket reassignment and restore testing remain open. Follow BACKEND_MIGRATION_PLAN.md before release.

## Roadmap regression pass

Migrations 008–010 applied on local development MySQL. Clean disposable initialization and replay passed. Tests cover two receipts sharing one gateway order, timeout reservation, PayU amount mismatch and simulated verification, cart cleanup, partial refunds, duplicate requests, over-refund protection, remittance, alert reminders, assignment and resolution. Three isolated React DOM scenarios and a simulated failed release, restoration and subsequent promotion passed. Browser launch was blocked by macOS Mach service permissions. The CI Playwright run, external gateways, staging and live release remain unverified.

## Saved visit and finance portal pass

Added three draft validation unit tests, bringing the unit suite to 28. Added real authenticated saved-draft API calls, repeated resume requests, owner isolation, deleted-address rejection, price-change rejection, renamed-service compatibility and finance role revocation checks. The original saved visit survives changed browser address fields. Six DOM workflows cover legacy recovery, saved draft restoration, finance references, safety acknowledgement and a render failure. Four Playwright scenarios are registered for CI. Browser execution remains unverified locally.


## Unfinished-task implementation pass

All 30 unit tests, nine real-component DOM workflows, TypeScript checks, 259 required/declared route operations, production build and HTTP smoke tests pass. Clean disposable MySQL initialization through 017 and replay pass, along with ownership, concurrent package finalization/redemption, scheduled dispatch exactly once, cancellation credit return, unused-value refund caps, cart revision protection, duty handover/reopening/closure, support ownership, durable lease recovery, payment polling fairness during a simulated outage and independent worker capacity during a blocked gateway inquiry. Known gateway responses are mocked, and no external charge/refund was submitted.

Migrations through 017 are applied to local development MySQL. An encrypted logical backup and private-upload restoration rehearsal passed with row data/count and file hash verification. Existing uploaded files remain in their original encoding. External scanner, gateway, Chromium CI, hosted readiness/build identity, deployment and rollback verification remain open. See ROADMAP_STATUS.md for all remaining engineering and acceptance items.


## Local gateway configuration · 19 December 2026

Added allowlisted .env.gateway/.env.local loading for isolated local development, sandbox-only validation, distinct HTTPS return pages and a read-only payment diagnostic. Three new unit tests cover process precedence, database/signing-key isolation, live-mode rejection, invalid return URLs and exact inquiry hashing. All 33 unit tests, ten DOM workflows, disposable MySQL regressions, type checks, route inventory, build and HTTP smoke tests pass.

An actual signed inquiry reached test.payu.in and returned INVALID_HASH. Return pages now use PayU's documented simulator for localhost testing, and the gateway secret file has owner-only permissions. No order, charge, capture or refund was created. Replace the configured key/salt with the matching Test-mode pair before continuing real sandbox acceptance. No staging application/SSH access was supplied.


## Checkout recovery error diagnosis · 19 December 2026

The process serving local port 3000 returned health/readiness 200 but checkout/drafts 404, identifying an outdated running backend. The updated frontend distinguishes missing recovery endpoints, expired authentication, forbidden roles and database unavailability while keeping payment submission blocked until recovery checks succeed. Three additional DOM regressions verify missing-endpoint recovery after retry, expired sign-in and database outage, bringing the DOM suite to 13 workflows. Backend source and environment changes require restarting the local launcher. Workspace process permissions prevented stopping the existing Terminal-owned server. A subsequent unauthenticated recovery probe returned 401, but the process then stopped again. Stable startup and authenticated recovery remain under verification.

A fresh payment:check read the regenerated credential file and still received INVALID_HASH. No surrounding whitespace or .env.local override was found. The checkout/drafts 404 occurs before gateway verification and is a separate issue.


## PayU provider restriction guard · 19 December 2026

The user reported “Invalid requests limit reached” on the PayU hosted page. No external verification or checkout was submitted while investigating this restriction. The local file now sets PAYU_SANDBOX_PAUSED=1, and the user confirmed the backend stopped. The diagnostic reports PAUSED and gatewayRequestAttempted false. Exact provider reset timing and restriction scope are unverified and require PayU support.

Added a bounded serialized inquiry client that holds subsequent calls after authentication rejection, HTTP 429 or the provider's invalid-request-limit message. Four new tests cover manual pause with zero calls, concurrent authentication failures with exactly one outbound attempt, HTML/HTTP limit responses and ordinary unpaid responses. All 37 unit tests passed. Disposable MySQL initialization/replay and regression passed, including zero external PayU calls during reconciliation, no new checkout intent and preservation of the existing READY reservation and unpaid capture state. No existing local checkout/payment record was deleted or marked paid.


## Local mock gateway and independent testing · 19 December 2026

Active local configuration is now mock/mock. PayU settings, including the current merchant credentials, are retained only as comments in the ignored .env.gateway file; the PayU pause remains enabled. No real gateway request was made in this pass. Mock mode also disables external reconciliation and gateway credential use. It is rejected in production and outside the explicitly allowed local/disposable database targets.

Migration 018 is applied to local MySQL and passed clean disposable initialization and replay. It adds separate mock checkout reservations, is_mock/mock_outcome provenance and an explicit mock ledger gateway. Existing PayU reservations and captures are preserved. Regression covers successful, declined and cancelled simulations, owner isolation, concurrent/repeated confirmations and booking recovery, server-priced amounts, separate gateway records, partial/full and unused-package refunds, scheduled package credit return, check-in/check-out OTPs and one provider ledger entry after completion. The arrival boundary is seeded as a fixture; dispatch matching and offer ownership are tested separately by the existing suite. All payment tests assert zero outbound gateway calls.

Type checks, 39 unit tests, 15 DOM workflows, the 259-operation route inventory, build, HTTP smoke checks and the expanded MySQL suite pass. The local server starts with database readiness 200. Five Playwright workflows are registered, including mock checkout. Chromium was installed under /tmp for an actual run, but macOS denied Mach-port registration before any test body executed. Their browser acceptance remains pending a supported runner; this is not a passing browser result.


Final local mock startup also verified both localhost:3000 and 127.0.0.1:3000 as allowed browser origins (HTTP 200), while an untrusted origin remains HTTP 403. Database readiness is HTTP 200 after migration 018. Mock cancellation releases its own reservation and cannot later capture that cancelled order; a new checkout reference works. The wider suite and booking ledger checks pass after this change.
