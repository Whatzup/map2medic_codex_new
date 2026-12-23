# Map2Medic implementation register · 18 December 2026

IDs follow the 88-item roadmap. Done means implemented locally for the stated scope. Partial means more engineering or acceptance work remains. Open means the requested outcome is outstanding. Verify means the implementation still needs an external or hosted check. No production rollout was attempted.

Current totals are 23 Done, 48 Partial, 13 Open and 4 Verify. Done records local implementation, not production acceptance.

## Financial correctness

| ID | State | Outcome or next task |
|---|---|---|
| 1 | Done | Serialize checkout reservations by user. Concurrent different receipts produced one simulated order. |
| 2 | Done | Versioned canonical invoice hashing ignores title and line order. Legacy digest comparison retained. |
| 3 | Done | Server-owned drafts restore recipient, address, coordinates, assignment and instructions. Package redemptions also support future appointment times. |
| 4 | Partial | Creating, ready, uncertain and captured states exist. Add verified expiry, abandonment and release of unpaid reservations. |
| 5 | Partial | Known Razorpay/PayU orders are polled by a durable worker with fair rotation and per-order failure isolation. Unknown order IDs and ambiguous submissions still need investigation. |
| 6 | Partial | Unlinked captures have a refund ledger, capped amounts, original-reference history and a finance UI. Support cases provide assignment and updates. Add explicit patient capture selection and a dispute workflow. |
| 7 | Partial | Razorpay and PayU test modules separated. Standardize payment, refund and settlement interfaces. |
| 8 | Verify | PayU sandbox/verification and local .env.gateway loading implemented. A real read-only inquiry on 19 December reached PayU but returned INVALID_HASH. Matching test key/salt must be corrected before testing redirects, decline, capture, replay and interruption. |
| 9 | Partial | Booked and unlinked Razorpay test refunds support caps, replay and pending-status polling. Add PayU refunds, refund webhooks, approval policy and patient refund tracking. |
| 10 | Partial | Platform remittance and a Finance tab are implemented. Add provider reporting, patient receipts and shortages. |
| 11 | Partial | Approved outstanding add-ons can be remitted after completion. Add separate online collection and failed balance recovery. |
| 12 | Partial | Finance exceptions and refund histories, verified order recovery and assigned support cases are available. Settlement imports and a full dispute workflow remain. |

## Emergency response

| ID | State | Outcome or next task |
|---|---|---|
| 13 | Done | Safety handover, reopening and closure notes are implemented with actor checks and history. MySQL tests cover forbidden actors, reopening, reassignment and repeated resolution. |
| 14 | Done | In-app reminders continue while unacknowledged. Validate operational timing before use. |
| 15 | Partial | Duty roster and primary/backup shifts are implemented and configurable in Operations. Configure real operator coverage and external escalation channels before use. |
| 16 | Done | Acknowledgement assigns the operator. Assigned staff or super-admin can resolve. |
| 17 | Done | Migration 008 queues missing historical open events. Review existing hosted alerts before running it there. |
| 18 | Done | Active super-admin and bookings/write permission determine notification recipients. |
| 19 | Partial | Durable jobs expose leases, retries, dead letters and worker health. Safety failures remain unhealthy. Independent watchdog and external delivery remain. |
| 20 | Partial | Suspension, retry, handover, reopening and closure history tested locally. Offline browsers and prolonged hosted outages still require rehearsal. |

## Booking correctness

| ID | State | Outcome or next task |
|---|---|---|
| 21 | Partial | Existing transition helpers cover some paths. Centralize all transitions across backend and frontend. |
| 22 | Partial | Booking creation requires a stable client identifier. Extend to remaining mutations and verify device retries. |
| 23 | Done | Three-visit package purchase and entitlements are implemented with one verified capture, owner checks, discounted invoice and idempotent finalization. Patient profile exposes package checkout. |
| 24 | Done | Individual credits support immediate or scheduled redemption, idempotent booking, cancellation credit return and refund of unused value after active visits finish. Concurrent MySQL scenarios passed. External refund gateway verification remains item 8/9/87. |
| 25 | Partial | Existing history covers selected transitions. Cover dispatch, retries and every override. |
| 26 | Done | Cart revisions protect edits even when quantity returns to its original value. Purchase cleanup checks owner, service, quantity and revision transactionally. MySQL race regression passed. |
| 27 | Partial | Stale offers covered. Rehearse process crashes and manual reassignment limits. |
| 28 | Partial | Database error codes added. Standardize remaining response formats and client recovery. |

## Database reliability

| ID | State | Outcome or next task |
|---|---|---|
| 29 | Done | Baseline implementations moved to server/baseline with original checksums. |
| 30 | Partial | Migration 005 handles an already committed column. Test crash recovery at each migration boundary. |
| 31 | Done | Target includes host, port and database. Local and CI jobs also specify expected user. |
| 32 | Done | Runtime readiness and release checks share migration digests and required column probes. |
| 33 | Open | Profile production-like data, review execution plans and validate indexes. |
| 34 | Partial | Encrypted local database/private-upload backup and disposable restoration scripts are implemented and exercised. Add scheduled offsite production backups, independent key custody and large-dataset streaming/routines support. |
| 35 | Partial | TLS validation supported and required by remote preflight. Verify hosted certificates and account privileges. |
| 36 | Partial | Database acquisition/query/write latency histograms and failure counters are exposed. Add transaction duration, saturation, deadlock and slow-query monitoring. |

## Privacy and security

| ID | State | Outcome or next task |
|---|---|---|
| 37 | Done | Internal downloads and public SQL moved outside web roots. Postbuild checks reject internal file extensions. |
| 38 | Partial | Optional AES-GCM file encryption with key rotation and an executable malware-scanner adapter are implemented and unit tested. Deploy keys/scanner, migrate existing plaintext files and define retention before calling storage protection complete. |
| 39 | Partial | Authorized download completion is audited with a hashed path. Replacement/deletion lifecycle audit and retention remain. |
| 40 | Open | Complete privileged account policy, access reviews, session revocation and rotation exercises. |
| 41 | Partial | Request telemetry excludes bodies and raw URLs. Review all historical log calls and centralize sensitive data filtering. |
| 42 | Partial | Added messaging request timeouts. Add delivery verification, duplicate suppression and retry policies. |
| 43 | Partial | Production startup rejects missing/shared/short signing secrets and non-HTTPS APP_URL. Remote preflight validates DB TLS and migration probes. Gateway, messaging, file keys/scanner and operator acceptance remain. |
| 44 | Open | Test every role, ownership boundary, permission change and file-access combination. |

## Frontend

| ID | State | Outcome or next task |
|---|---|---|
| 45 | Partial | Separate auth, address, notification and cart contexts provide narrower subscriptions. Header and notification menu use domain hooks. Core state orchestration, patient/provider contexts and most consumers still need decomposition. |
| 46 | Done | Frontend identity, patients, providers, bookings, catalog, admin, finance, operations and package API modules use a common transport and compatible client exports. |
| 47 | Partial | Corrected shared error classifier and selected call sites. Finish bootstrap and remaining workflow states. |
| 48 | Partial | Saved checkout recovery retains purpose, original visit/package and gateway reference. Patient support cases are available. Verified unpaid expiry/cancellation remains item 4. |
| 49 | Partial | Removed unused bank and UPI controls. Present only configured gateways and record confirmed payment instruments. |
| 50 | Partial | Checkout resets on account change and cart responses check owner. Audit all cached records and subscriptions. |
| 51 | Done | Patient/provider screens, admin tabs and root entry points have render error recovery. DOM fallback tested without resubmitting mutations. |
| 52 | Open | Run mobile accessibility, rendering performance and offline tests. |

## Backend maintainability

| ID | State | Outcome or next task |
|---|---|---|
| 53 | Partial | Patient/family/address management, identity rules and SMTP transport are extracted from authService. Session and authentication orchestration still need separation. |
| 54 | Partial | Package funding/redemption and canonical request identity are separate modules. Booking persistence, orchestration and lifecycle still share bookingService. |
| 55 | Partial | Scheduled visit processing and shared eligibility are extracted. Dispatch matching, offer handling and escalation still need further separation. |
| 56 | Partial | Admin accounts, catalog and bookings are separated, alongside finance and operations. Provider verification/overview and remaining admin responsibilities still need review. |
| 57 | Partial | Shared validation primitives exist and new requests validate ownership and references. Adopt consistent schemas and typed response validation across all routes. |
| 58 | Partial | Static inventory now requires all 259 declared operations, including all 214 legacy operations. Typed OpenAPI schemas and comprehensive behavior contracts remain. |
| 59 | Done | Database jobs have dedupe keys, transactional claims, recoverable leases, heartbeat, backoff, dead letters and shutdown coordination. Bounded concurrent slots keep gateway polling from blocking safety/dispatch. |
| 60 | Partial | WebSocket payload/rate limits and bounded pending delivery/backlog are enforced. Authorization batching and cross-instance delivery remain. |

## Deployment

| ID | State | Outcome or next task |
|---|---|---|
| 61 | Open | Resolve previously observed public readiness 404s and verify public release identity. |
| 62 | Verify | Versioned release workflow written. Provision the new directory structure and known-good previous build. |
| 63 | Verify | Simulated rollback passed. Rehearse systemd restart, public probes and compatible DB rollback on staging. |
| 64 | Done | Workflow transfers an explicit runtime file list. |
| 65 | Verify | Strict known-host checking configured. Supply independently verified host entry and test on staging. |
| 66 | Partial | Node 22 selected in CI and .nvmrc. Align actual local, hosted Node and npm versions. |
| 67 | Done | Missing deployment configuration now fails the requested deployment job. |
| 68 | Open | Inspect hosted legacy services, launchers, proxies and remaining files without disturbing private uploads. |
| 69 | Partial | Startup, schema probes and checksum verification cover migrations through 017. Environment-specific hosted dependencies still need verification. |
| 70 | Open | Provision isolated staging and rehearse migration and promotion. |

## Monitoring and operations

| ID | State | Outcome or next task |
|---|---|---|
| 71 | Partial | Structured request completion logs exist. Add centralized storage, correlation and retention. |
| 72 | Partial | Latency distributions, worker health and 30-day database metric snapshots are implemented. Extend dashboard trends and external storage/alerts. |
| 73 | Partial | Unlinked payments, uncertain orders and pending actions counted. Add aging and automated alerts. |
| 74 | Partial | Open and acknowledged counts and worker state available. Add response SLA and overdue escalation. |
| 75 | Partial | Expired offers and sweep status available. Add assignment time, acceptance and reassignment metrics. |
| 76 | Open | Implement database resource and performance dashboards. |
| 77 | Open | Integrate external incident notifications and escalation policies. |
| 78 | Partial | Deployment, backup and recovery guidance updated. Local restoration passed. Named operational owners and hosted recovery rehearsal remain. |

## Verification and acceptance

| ID | State | Outcome or next task |
|---|---|---|
| 79 | Done | Expanded disposable MySQL and authenticated endpoint regression tests pass through migration 018, including concurrent scheduling/redemption and reconciliation fairness. |
| 80 | Done | Added duplicate receipt, equivalent invoice, timeout and refund regression scenarios. |
| 81 | Partial | 15 DOM workflows cover saved recovery, package finalization, original refund references, safety closure and render recovery. Five Playwright scenarios are registered. Execute Chromium in CI and expand full authenticated journeys. |
| 82 | Open | Exercise real concurrent tabs, account changes and multiple devices. |
| 83 | Partial | Mocked timeout, invalid amount, replay and payment capture covered. Add delayed callbacks, reversal and gateway downtime. |
| 84 | Partial | Concurrency tests pass. Add sustained workload tests and capacity targets. |
| 85 | Done | Encrypted backup restoration rehearsed on local MySQL plus private uploads, with row data/counts and upload hashes compared. Disposable restore schema/files removed. Hosted rehearsal remains item 78/87. |
| 86 | Open | Verify all legacy business contracts and mobile workflows against approved fixtures. |
| 87 | Open | Run staging acceptance with operators and external sandbox services. |
| 88 | Open | Perform authorized production deployment, probe verification and rollback rehearsal. |

## Current verification and boundaries

Local development MySQL has migrations 000–018. Disposable initialization and migration replay passed separately. All 39 unit tests, 15 DOM workflows, type checks, the 259-operation inventory, production build and HTTP smoke checks passed. MySQL scenarios include package captures, concurrent redemption, scheduled dispatch exactly once, credit return, unused refund caps, cart revisions, support ownership, safety handover and reconciliation fairness during an outage. Gateway responses in regression tests are simulated.

The local backup rehearsal encrypted the database and private uploads, restored into a disposable schema/directory and compared data and file hashes. It does not establish offsite production recovery. Existing private files have not been encrypted in place, and no malware scanner has been configured.

The supplied .env.mysql-local is local MySQL configuration. It supplies neither a staging host nor SSH access. No hosted environment or external gateway was changed. Chromium execution, real sandbox acceptance, public readiness/build identity, deployment and rollback remain unverified. Keep one application process until multi-instance socket delivery is implemented.

## Remaining work order

1. Finish payment expiry/abandonment without releasing uncertain captures, unknown-order reconciliation, PayU refunds, financial reporting, add-on collection, settlement imports and patient refund tracking — IDs 4–12.
2. Complete centralized lifecycle/idempotency/error contracts, dispatch crash recovery and history — IDs 21–22, 25, 27–28.
3. Finish frontend state decomposition, configured payment choices, cache isolation and accessibility/offline/performance tests — IDs 45, 47, 49–50, 52.
4. Complete service decomposition, shared request/response schemas, OpenAPI behavior coverage and multi-instance socket delivery — IDs 53–58, 60.
5. Profile realistic DB workloads, exercise migration crash boundaries, implement scheduled offsite backups and production document scanning/encryption/retention, review privileged access and role boundaries — IDs 30, 33–36, 38–44.
6. Configure real safety coverage, independent monitoring and incident delivery, historical dashboards and centralized logs, with operational owners — IDs 15, 19–20, 71–78.
7. Supply isolated staging/SSH and sandbox return configuration, then execute browser/device, gateway, mobile parity, load, hosted migration/restore, deployment and rollback acceptance — IDs 8, 35, 61–63, 65–66, 68–70, 81–84, 86–88.

Partial items contain additional engineering work. This register does not claim all 88 outcomes are complete.

## Gateway configuration follow-up · 19 December 2026

.env.gateway now supplies allowlisted payment configuration to dev:local. It cannot override DB targets or signing secrets. Sandbox mode is enforced. The localhost app uses PayU's documented public simulator return page; no public tunnel or local callback endpoint was created. Distinct success/failure URLs are supported, and placeholders/local HTTP returns are rejected.

The read-only payment:check command reached PayU's sandbox verification endpoint, which returned INVALID_HASH with the current credentials. No order, payment or refund was created. Matching Test-mode merchant key/salt is required to continue gateway acceptance. This file does not supply staging application hosting/SSH access.


Local recovery follow-up on 19 December found a stale running backend on port 3000 returning checkout/drafts 404 while health/readiness returned 200. Actionable recovery diagnostics are implemented. A transient 401 response confirmed a current protected route, but the local process subsequently stopped; stable startup is under verification. Backend changes require a restart and fresh local sign-in after signing secrets rotate. The regenerated gateway file still yields INVALID_HASH in a fresh read-only inquiry, separately from the recovery endpoint failure.


PayU provider-restriction follow-up on 19 December added a persistent local pause and a bounded inquiry client that stops calls after authentication or request-limit rejection. The user confirmed the backend stopped; payment:check reports PAUSED without attempting a gateway call. Four new unit tests and the disposable MySQL pause/preservation scenario pass. External acceptance remains blocked until PayU support confirms the restriction is cleared and the test credential pair is accepted.


Mock-testing continuation on 19 December: local gateway selection is mock/mock. The original PayU sandbox configuration is commented and preserved, with its pause active. Migration 018 separates mock reservations and ledger provenance; it does not consume or convert the earlier PayU checkout. Independent booking/refund/package/OTP/ledger scenarios pass with zero external gateway calls. Real PayU acceptance is deliberately deferred at the user's request, not marked complete. Five Playwright scenarios are registered but their local Chromium launch is blocked by macOS Mach-port permissions.
