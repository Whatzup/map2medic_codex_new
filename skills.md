# Map2Medic — Application Architecture, Features & Engineering Single Source of Truth (`skills.md`)

> **Mandatory Documentation Policy**
> This file (`skills.md`) is the canonical single source of truth for **Map2Medic**. It documents the full-stack architecture, database schema, security/RBAC model, clinical dispatch workflows, UI/UX standards, and chronological history of all features and modifications. Every code change must keep this document updated in-place.

---

## 1. Executive Summary & Tech Stack

### Local startup check — 22 December 2026

The active project directory is now `/Users/maryam/Documents/ChatGPT/Map2Medic/map2medic_codex`. This copy's `dev:local` script runs `scripts/local-db.sh dev`, which reads `.env.mysql-local` and fixes the database target to `127.0.0.1:3307/map2medic_dev`. It does not read `.env.local` for database credentials. A read-only local MySQL check proved that `.env.local` contained the working application password while `.env.mysql-local` failed with error 1045. Aligned only `LOCAL_PASS` in `.env.mysql-local` with that verified password; other settings were preserved and secret values were not printed. The database already has migration history. Restored missing `.env.gateway` with mock/mock settings for local payment testing. Updated the two local execution guides to the current directory.

At inspection time, root `package-lock.json` and `node_modules` were absent. Use Node 22 from `/opt/homebrew/opt/node@22/bin` and run `npm install` once in this directory to create the lockfile/install dependencies; subsequent reproducible installs can use `npm ci`. Start Docker Desktop, run `npm run db:local:setup`, `npm run db:local:check`, then `npm run dev:local`. The checked Node 22 binary works; the default Node binary still fails. Port 3307 is reachable and port 3000 was not listening. No schema/record changes or application startup were performed during this startup-instructions check.

Final recheck: `.env.mysql-local` was no longer present, while `.env.local` still authenticated successfully to the fixed local target. Current execution instructions therefore use `M2M_LOCAL_DB=1 node --env-file=.env.local --import tsx scripts/db-check.mjs` followed by the same prefix with `server.ts`. This bypasses the Docker launcher's missing credential file while retaining the application's strict loopback/database guard. `.env.local` permissions were set to owner-only. `LOCAL_EXECUTION.md` reflects this current path; do not recreate an arbitrary Docker password file against the existing volume.

**Map2Medic** is a hospital-grade, on-demand home healthcare and clinical dispatch platform connecting patients, verified medical providers (registered nurses, paramedics, physiotherapists, phlebotomists, doctors), and medical board administrators for sterile in-home clinical visits and teleconsultations.

### Core Technology Stack
- **Frontend SPA & Admin Console:** React 19, TypeScript, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), Lucide React icons, Motion, Vite PWA (`vite-plugin-pwa`), Capacitor 8 (Android).
- **Primary Full-Stack Runtime (Node.js / Express):** `server.ts` (TypeScript via `tsx` in dev, bundled to `dist-server/server.cjs` via `esbuild` with `server.js` Node entrypoint). Serves Express REST APIs (`/api/*`, `/api/v1/*`), WebSocket real-time hub (`ws`), protected `/uploads/*`, and Vite middleware (dev) or `dist/` (production) on port `3000` (or `PORT`).
- **Database:** Hostinger **MySQL** (`mysql2/promise` connection pool with explicit, immutable migrations and startup schema probes; strict DB-required policy with HTTP `503` service unavailable banner instead of silent offline clinical mocks).
- **Real-Time Communication:** Native WebSocket server (`/api/ws/events`, `/ws/events`, `/ws/bookings`) paired with browser `BroadcastChannel` and fallback polling.

---

## 2. Repository & File Structure

```text
/
├── server.ts                          # Primary Express + Vite dev/prod + WebSocket entrypoint
├── server.js                          # Production CJS wrapper for Node
├── package.json                       # Scripts (dev, build, start, lint, clean) & dependencies
├── metadata.json                      # App metadata & platform capabilities
├── skills.md                          # Single source of truth (this document)
├── server/                            # Node.js/TypeScript backend modules
│   ├── config.ts                      # Environment, origins, JWT/OTP/dispatch constants
│   ├── db.ts                          # MySQL2 pool, warmup, transaction & query helpers
│   ├── algorithms.ts                  # Haversine distance, scoring, pricing, status state machine
│   ├── realtime.ts                    # WebSocket server, role/booking subscriptions, heartbeats
│   ├── middleware/rbac.ts             # JWT + cookie auth extraction, RBAC & self-access checks
│   ├── routes/                        # Express routers (auth, catalog, bookings, dispatch, admin, teleconsult, workspace)
│   ├── services/                      # Business logic (authService, bookingService, dispatchService, catalogService, adminService, visitPrescriptions, teleconsultService, whatsappService)
│   └── utils/                         # authHelpers.ts (JWT/cookies/OTP hashing), httpErrors.ts
├── backend/                           # Private data only
│   └── uploads/
│       ├── prescriptions/             # Uploaded prescription assets
│       └── credentials/               # Uploaded provider registration, gov ID & police clearance files
└── frontend/
    ├── index.html & admin.html        # Dual SPA entry points (Main App & Admin Console)
    ├── vite.config.ts                 # Vite + Tailwind v4 + VitePWA + /admin rewrite + API proxy
    └── src/
        ├── App.tsx & AdminApp.tsx     # Root React shells
        ├── api/client.ts              # Typed HTTP client with in-memory Bearer token + cookie credentials
        ├── context/CareXContext.tsx   # Global state (auth, catalog, cart, bookings, addresses, medical records, provider route sync, WS)
        ├── types/                     # carex.ts, flowTypes.ts, admin.ts
        └── components/
            ├── onboarding/            # SplashScreen, AuthScreen, RoleSelectionScreen, SignUpFormScreen, OnboardingContainer
            ├── flow/                  # Screen1Home, Screen2Cart, ServiceDetailsScreen, PaymentScreen, Screen3Assignment, Screen4Tracking, Screen5ServiceStarted, HeaderBar, BottomNavBar, LiveLocationMap, RadarScanner, Modals, SubcategoryMacroVisual
            ├── views/                 # PatientPortalView, PatientProfileFullscreenView, ProviderHomeView, ProviderActiveVisitView, ProviderVisitsView, ProviderEarningsView, ProviderPortalView, ProviderCredentialsView, ProviderProfileSubViews, ProviderNotificationsView, NearbyView, AllScreensView
            ├── admin/                 # AdminLayout, AdminAuthGate, AdminOverviewTab, AdminVerificationTab, AdminCatalogTab, AdminBookingsTab, AdminUsersTab, AdminFeedbackTab, AdminAuditLogsTab, AdminSecurityModal
            ├── modals/                # AuthModal, VisitDetailsModal, ActiveBookingGuardModal, AppFeedbackModal, ConfirmModal, RateVisitModal
            └── charts/                # VitalsTrendChart
```

---

## 3. Database Architecture (Hostinger MySQL)

The frozen baseline lives in `database/schema.sql` and `server/baseline/`; ordered immutable migrations live in `database/migrations/`. `server/migrationManifest.ts` and `server/schemaChecks.ts` enforce the applied schema before readiness. Runtime startup does not seed or migrate the database. Core table groups:
- **Identity, Auth & RBAC:** `users` (with `account_status`, `admin_role`; DOB and gender belong to patient profiles), `auth_otps`, `user_logins`, `admin_permissions`, `admin_audit_logs`, `whatsapp_message_logs`.
- **Patient Profile & Medical Records:** `patients` (self/family profiles, `date_of_birth`, `gender`, allergy summary, medical history, emergency contact, insurance), `user_addresses` (street, flat, landmark, city, pincode, lat/lng, `is_primary` flag), family profiles exposed by the family-member API from `patients`, `patient_allergies`, `prescriptions` (self or linked family member, file upload URL/metadata), `patient_vitals_history`, `patient_consents`.
- **Catalog, Skills & Pricing Rules:** `service_categories`, `service_pricing`, `service_includes`, `service_allowed_durations`, `service_checklist_templates`, `service_required_consumables`, `service_required_skills`, `care_duration_plans`, `clinical_skills`, `consumable_catalog`, `pricing_rules`, `booking_time_slots`, `symptom_triage_map`, `vital_reference_ranges`.
- **Providers & Verification:** `providers` (`is_available` On-Duty toggle, `is_dispatch_eligible` compliance gate, `profile_photo_url`, `years_experience`, live location, title, rating, fee), `provider_credentials` (`qualification_title`, `council_name`, `registration_number`, `government_id_type`, `government_id_masked`, `police_verification_status`, `license_doc_url`, `gov_id_doc_url`, `police_doc_url`, `issue_date`, `expiry_date`, `verification_status` ENUM, `admin_remarks`, `verified_at`, `updated_at`), `provider_profiles`, `provider_skills` (synced against catalog clinical skills), `provider_badges`, `provider_documents`, `provider_bank_accounts`, `provider_verification_logs`, `provider_schedules`, `provider_kit_inventory`, `provider_live_location`.
- **Cart, Dispatch, Visits & Commerce:** `cart_items`, `bookings`, `booking_items`, `booking_otp_logs`, `booking_requests`, `visit_dispatch_attempts`, `dispatch_logs`, `booking_status_history`, `booking_checklist_items`, `teleconsult_sessions`, `ambulance_dispatches`, `lab_samples`, `lab_reports`, `payment_transactions`, `payouts`, `provider_earning_ledger`.
- **Engagement & Quality:** `care_messages`, `notifications`, `reviews`, `visit_reviews`, `app_feedback`.

---

## 4. Authentication, Session Persistence & RBAC

- **Supported Roles:** `patient`, `provider`, `admin`.
- **Auth Methods (`/api/auth/*`):**
  - Password signup & login (`/api/auth/signup`, `/api/auth/login/password`) with `bcryptjs` hashes.
  - Rate-limited OTP request & verification (`/api/auth/otp/request`, `/api/auth/otp/verify`) supporting WhatsApp Cloud API delivery (`whatsappService.ts`) and webhook status tracking.
  - Firebase token exchange (`/api/auth/firebase/exchange`).
  - Forgot/reset password (`/api/auth/password/forgot`, `/api/auth/password/reset`).
  - Current session restoration & sliding token refresh (`/api/auth/me`).
- **Session & Token Parity (Patient & Provider):**
  - Both Patient and Provider logins return `{ success, user, token }` and attach an HttpOnly cookie (`m2m_token` with `SameSite=Lax`/`None` environment handling).
  - `frontend/src/api/client.ts` holds `inMemoryAuthToken` via `setAuthToken()` and automatically injects `Authorization: Bearer <token>` on every API request alongside `credentials: 'include'`.
  - `CareXContext.tsx` hydrates `inMemoryAuthToken` synchronously and on `/api/auth/me` verification so neither Patient nor Provider sessions hit false `401 Invalid or expired session` loops after login or route changes.
- **RBAC Middleware (`server/middleware/rbac.ts`):**
  - `requireAuth()` verifies user or admin JWT tokens and validates `users.account_status` (`active` vs `suspended`/`deactivated`) against MySQL on every protected request, attaching `req.user` (including resolved `providerId` for providers).
  - `requireRole([...])`, `requireUserSelfOrAdmin()`, and `requireProviderSelfOrAdmin()` enforce strict resource ownership across profiles, bookings, vitals, payouts, and admin tools.

---

## 5. API Surface Overview

- **Catalog & Providers (`/api/services`, `/api/v1/services`, `/api/categories`, `/api/v1/specialists`, `/api/providers`, `/api/provider/*`):** Service listing, details, pricing plans, duration tiers, skills synchronization, provider compliance overview (`GET /api/provider/profile/overview`), credentials CRUD & 5 MB multipart uploads (`GET/PUT /api/provider/credentials`, `POST /api/provider/credentials/upload`), compliance-guarded duty toggle (`PATCH /api/provider/status` & `PATCH /api/providers/:id/availability` returning HTTP `403` when `!is_dispatch_eligible`), bank/PAN KYC (`GET/PUT /api/provider/bank-account`), weekly schedules (`GET /api/providers/:id/schedules`, `POST /api/schedules`), and payouts (`GET /api/providers/:id/payouts`).
- **Patient Profile, Addresses & Medical Chart (`/api/patient/profile`, `/api/patient/addresses`, `/api/patient/family-members`, `/api/patients/:id/prescriptions`, `/api/prescriptions/upload`, `/api/patients/:id/vitals`):** Full MySQL CRUD with single primary-address enforcement (`is_primary = 1` resets others to `0`), multi-prescription uploads (`multer` to `backend/uploads/prescriptions`), and vitals history.
- **Cart & Bookings (`/api/cart`, `/api/bookings`, `/api/v1/bookings`, `/api/payments/*`):** Persistent MySQL cart, booking creation, Razorpay/payment order & verification, visit lifecycle actions (`/accept`, `/decline`, `/enroute`, `/arrived`, `/start-service` with 4-digit OTP check, `/items/:itemId` checklist update, `/complete-provider`, `/complete-patient`, `/cancel`, `/review`).
- **Smart Dispatch & Live Tracking (`/api/v1/providers/eligible`, `/api/v1/bookings/:id/request-provider`, `/api/v1/booking-requests/:id/respond`, `/api/v1/bookings/:id/switch-to-auto`, `/api/v1/bookings/:id/retry-dispatch`, `/api/v1/tracking/:id`):** Eligible clinician ranking, timed provider acceptance windows, automatic escalation/fallback, and pre-acceptance provider PII redaction.
- **Teleconsultation, Chat, Notifications & Feedback (`/api/teleconsult/*`, `/api/bookings/:id/messages`, `/api/users/:id/notifications`, `/api/feedback/app`):** Session lifecycle, care messaging, notification reads/clears, and user app feedback.
- **Admin Console (`/api/admin/*`):** Dedicated admin JWT auth (`adminAuth.ts`), RBAC permissions, overview KPIs, provider verification queue & logs, catalog pricing CRUD, booking timelines, user suspension/role governance, audit logs, and app feedback review.

---

## 6. Frontend UX Architecture & Design Rules

### 6.1 Visual & Navigation Standards
- **Theme:** Clinical emerald & deep teal (`#073b34` → `#041f1b` onboarding gradient, `#084d3e` primary CTA, `#f6f8f7` clean clinical canvas, crisp white rounded-2xl cards with `border-slate-200/80`).
- **Onboarding Flow (`OnboardingContainer.tsx`):** `SplashScreen` → `AuthScreen` (single-viewport `100dvh` zero-scroll lock, password & OTP sign-in) → `RoleSelectionScreen` (`Patient` vs `Nurse/Provider`) → `SignUpFormScreen` (redirects new accounts directly to Profile; returning users land on Home). Bottom nav is hidden during onboarding.
- **Navigation Bar (`BottomNavBar.tsx`):** Fixed bottom thumb-zone navigation (`Home`, `Cart`/`Nearby`, `Orders`, `My Profile`).

### 6.2 Patient Booking Flow (`Screen1Home` → `Screen5ServiceStarted`)
- **Screen 1 (`Screen1Home.tsx`):**
  - Top location header (`HeaderBar.tsx`) synced with the unified `AddressModal`.
  - Editorial Hero Banner with Trust Badge copy (`"Verified clinicians with sealed single-use sterile kits."`) using `whitespace-normal leading-snug` (no `line-clamp-1` clipping on mobile).
  - Horizontal clinical category selector cards.
  - **3-Column Macro Subcategory Rounded-Square Grid:**
    - Outer card constrained to `aspect-[1/1.05]` so 2 rows fit comfortably on mobile.
    - **Upper 80% (`h-[80%] flex-[4]`):** Unobstructed macro clinical image zone (`object-cover`) with zero overlapping badges, gradients, or text.
    - **Bottom 20% (`h-[20%] min-h-[28px]`):** Crisp integrated white strip showing bold price (`₹...`) on the left and a compact `w-6 h-6 rounded-md` `+` / `Check` button on the right.
    - Subcategory title rendered cleanly directly underneath each rounded square (`text-[11px] font-medium leading-tight line-clamp-2`).
  - **Persistent Floating View Cart Bar:** Whenever `cartItems` has >= 1 item, a fixed bottom bar (`sticky-view-cart-bar`, pinned above `BottomNavBar` at `bottom-[68px]` or stacked at `bottom-[138px]` if an active-visit banner is present) displays item count, subtotal, item summary, and a **View Cart** CTA so users can review/book at any scroll position.
- **Screen 2 (`Screen2Cart.tsx`):**
  - Cart item quantity steppers, bill breakdown, duration/time-slot picker, and Active Booking Guard preventing concurrent active bookings.
  - **Family Care Selector:** `Myself` vs `Family Member` (pulls saved family profiles from MySQL or inline name/age entry).
  - **Clinical Compliance (Rx Safeguard):** Required prescription upload or home-availability attestation for Rx-gated procedures (injections, IV drips).
  - **Sticky Bottom Delivery Bar:** Displays full selected/primary delivery address using `whitespace-normal break-words leading-snug` without ellipsis truncation.
- **Screen 3–5 (`Screen3Assignment`, `Screen4Tracking`, `Screen5ServiceStarted`):**
  - Provider matching & sonar radar (auto-dispatch or manual eligible specialist request with timed acceptance countdown).
  - Provider locking once assigned (`confirmed` → `en_route` → `arrived` → `in_progress` → `completed`).
  - Live route map, masked call/chat modals, 4-digit OTP start verification, procedure checklist tracking, vitals capture sync, dual-sided completion confirmation, and post-visit rating modal (`RateVisitModal.tsx`).

### 6.3 Patient "My Profile" (`PatientPortalView.tsx` & `PatientProfileFullscreenView.tsx`)
- **Profile Summary Card:** Read-only overview displaying patient avatar/initials, verified badge, phone, **untruncated full email** (`whitespace-normal [overflow-wrap:anywhere]`), and **untruncated multi-line primary address** (`whitespace-normal break-words leading-snug`).
- **Two-Tile Grid Layout (`grid-cols-2`, 3 rows × 2 columns):**
  1. Row 1: **Personal Information** (includes inline `Edit` button with `stopPropagation` to launch `Edit Patient Profile` modal directly, while tapping the tile opens full-screen personal details) & **Addresses** (with saved address count badge).
  2. Row 2: **Family Members** (with member count) & **Allergies** (allergy status indicator).
  3. Row 3: **Prescriptions** (with uploaded Rx count) & **Vitals History** (with readings count).
- **Removed:** `Medical History` tile/accordion has been removed from Patient `My Profile` (booking-flow medical context remains intact elsewhere).
- **Full-Screen View on Click (`PatientProfileFullscreenView.tsx`):**
  - Clicking any of the 6 tiles opens a dedicated fixed full-screen view (`fixed inset-0 z-50`) with a sticky top header, `<ChevronLeft /> Back` button, section title, and contextual primary action (`Edit Profile`, `Add Address`, `Add Member`, `Edit / Add`, `Upload Rx`, `Refresh`).
  - **Unified Address Management & Primary Toggle:** Both top-left HeaderBar and Profile Addresses trigger the exact same `AddressModal` (`Modals.tsx`) with hardware GPS + Nominatim lookup, full untruncated address display (`whitespace-normal break-words leading-relaxed`), `"Make Primary"` button persisting `is_primary = 1` in MySQL, and delete support.
  - **Prescriptions & Vitals:** Multi-prescription upload for Self or Family Member with View/Download/Delete actions; responsive SVG `VitalsTrendChart` plotting Systolic/Diastolic BP, Pulse Rate, and SpO₂ readings.

### 6.4 Provider Portal Phase 1 (`ProviderHomeView`, `ProviderActiveVisitView`, `ProviderVisitsView`, `ProviderEarningsView`, `ProviderPortalView`, `ProviderCredentialsView`, `ProviderProfileSubViews`)
- **4-Tab Provider Navigation (`Header.tsx`, `navigation/providerRoutes.ts`, `CareXContext.tsx`):**
  1. `Home` (`/provider/home` — `ProviderHomeView`): Compliance/duty status, metrics, active-visit resume and live demand/dispatch offers.
  2. `Visits` (`/provider/visits` — `ProviderVisitsView`): Active / In Progress, Completed and Cancelled segments. Visits are collapsed by default; expanding an assigned visit opens its `ProviderActiveVisitView` execution workspace, with travel/arrival, check-in OTP, automatic Record Vitals, checklist, add-ons, safety escalation, timer and completion actions. Completed/cancelled views retain read-only audit access.
  3. `Earnings` (`/provider/earnings` — `ProviderEarningsView`): Wallet, per-visit ledger and payouts.
  4. `My Profile` (`/provider/profile` — `ProviderPortalView`): Personal details, duty status, credentials, services/skills, area/shifts, bank/tax, support and logout. Desktop and mobile navigation use the same destination; the duplicate provider header Profile shortcut is removed.
  - `/provider/active-visit` redirects to `/provider/visits`; `/provider/my-profile` and its supported subroutes resolve to `/provider/profile`. Existing profile subroute URLs remain valid.
- **Professional Credentials** (`/provider/profile/credentials` — `ProviderCredentialsView`): Compliance alert banner, registration form, and 3 multipart upload cards (`Council Registration Certificate`, `Government Photo ID`, `Police Verification Certificate`, max 5 MB PDF/JPG/PNG saved to `backend/uploads/credentials/`).
     - **My Services & Skills** (`/provider/profile/services`): Searchable/filterable 2-column skill catalog toggles persisted to MySQL.
     - **Service Area & Shifts** (`/provider/profile/availability`): Coverage zone, hourly rate, and 7-day shift schedule persistence (`/api/schedules`).
     - **Bank & Tax Details** (`/provider/profile/bank-details`): Account holder, server-masked account number, IFSC, UPI ID, and PAN tax KYC (`/api/provider/bank-account`).
     - **App Feedback & Support** (`/provider/profile/feedback`): Provider feedback modal + 24/7 clinical triage desk (`1-800-MAP2MEDIC`).
     - **Logout**: Danger-tinted tile opening a confirmation modal before clearing the session cleanly to Login.
- **Compliance & Dispatch Gate (`evaluateProviderCompliance` / `evaluate_provider_compliance`):** Expired licenses (`expiry_date < CURDATE()`) mark `EXPIRED`, disable dispatch eligibility (`is_dispatch_eligible = 0`), and pause availability unless an active booking exists; licenses within 30 days mark `EXPIRING_SOON`; only `VERIFIED`/`EXPIRING_SOON` clinicians with a registration number can toggle `ONLINE` (otherwise HTTP `403` without logging out the session) or appear in `PROVIDER_EXCLUSIVITY_SQL`.

### 6.5 Admin Portal (`/admin` via `AdminApp.tsx`)
- Separate Vite SPA entry point (`admin.html`) backed by `/api/admin/*`.
- Features `AdminAuthGate`, overview KPI metrics, clinician credential verification/rejection with audit trail, service catalog pricing editor, live booking timeline inspector, user & RBAC management, app feedback viewer, and audit log viewer.

---

## 7. Real-Time Sync, PWA & Build/Deploy Workflows

- **WebSockets (`server/realtime.ts`):** Client connects to `/api/ws/events` with role, `userId`, `providerId`, and `bookingIds`. Server validates identity against MySQL and pushes instant booking updates, dispatch requests, vitals, and chat messages with heartbeat ping/pong.
- **PWA (`frontend/vite.config.ts`):** Workbox precaching for shell/assets (excluding `/api/*`, `/ws/*`, `/uploads/*`, `/admin*`), manifest icons (`192x192`, `512x512`, maskable), `OfflineIndicator`, and `PWAInstallButton`.
- **Verification & Build Commands:**
  - Dev server: `npm run dev` (`tsx server.ts` on port `3000`).
  - Typecheck/Lint: `npm run lint` (runs `tsc --noEmit` on `frontend/tsconfig.json` and `server.ts`).
  - Production build: `npm run build` (builds `frontend/dist`, bundles `server.ts` -> `dist-server/server.cjs`, copies `dist/`).
  - Production start: `npm run start` (`node server.js`).

---

## 8. Provider visit workflow update — 19 December 2026

### Prescription access

`GET /api/bookings/:bookingId/prescriptions` lists actual uploads linked to that visit and its patient/family profile. `GET /api/bookings/:bookingId/prescriptions/:rxId/file` returns authenticated PDF/PNG/JPEG/WebP bytes. Both routes also have `/api/v1` aliases. The assigned provider may read accepted through completed visits; the owning patient and administrators with booking-read permission may also read. Unassigned providers receive 403 for both listing and file retrieval. A prescription from another visit/member cannot be substituted. The general `/uploads` handler continues to deny provider prescription access.

The file service resolves current columns and legacy `[File: URL|name]` metadata to private local prescription storage, supports existing encrypted documents, validates file signatures, audits successful reads, and returns explicit errors for missing/invalid files. Responses use no-store, inline MIME types and nosniff. No external file URL is fetched. The shared viewer fetches with Bearer authentication and cookies, displays image/PDF blobs inside the visit, revokes object URLs, supports close/back/download and image zoom, and shows explicit loading, empty, list-error and file-error states with retries.

### Status actions and persisted check-in gate

Migration `019_checkin_gate.sql` adds `bookings.checkin_otp_verified_at`. Historical backfill uses verified `start_service` OTP logs only; neither in-progress status nor service start time is evidence. Successful check-in writes the proof and log in the same transaction. Retrying valid check-in preserves the shared timer and existing verification timestamp. Legacy in-progress visits lacking proof may verify the existing check-in OTP without resetting their service timer.

| Live database state | Available next action |
|---|---|
| Accepted / Assigned / Confirmed | Start En Route |
| En Route | Mark Arrived |
| Arrived; legacy active visit without proof | Verify Check-in OTP |
| In Progress / awaiting completion, with proof | Open Clinical Chart / Enter Vitals; Complete Visit (Check-out OTP) |
| Completed | Read-only summary; View Prescription |

`ProviderVisitActionBar` stays above the measured provider bottom navigation and safe area; active content reserves the measured bar/nav heights. Inside the visit modal the same controls form a non-scrolling footer. The active visit screen also displays a prominent chart button immediately after the OTP response. Old in-flight queue responses cannot overwrite that response. Missing live status or briefing data produces an explicit error rather than a context-data fallback. Travel transitions retain the stored ETA when a new value is absent.

The clinical chart, vitals inputs and procedure editing stay locked until the timestamp exists. Both booking status/clinical writes and `POST /api/vitals` independently load assignment, status and OTP proof under a MySQL transaction; missing proof returns 403. Completed records stay read-only. Alias handling treats `arriving` as arrived and awaiting-completion as active treatment. Manual saves and autosaves are serialized, newer edits survive refreshes, close/check-out flush pending changes, and failures keep edits visible. Existing dual-party completion and distinct check-out OTP flows remain. Fabricated age/gender, checked procedure tiles and default clinical notes were removed from the chart.

### Modified files

| Files | Change |
|---|---|
| `database/migrations/019_checkin_gate.sql`, `server/migrationManifest.ts`, `server/schemaChecks.ts` | Immutable check-in proof migration, digest and readiness probe |
| `server/services/visitPrescriptions.ts`, `server/routes/bookings.ts` | Visit-scoped prescription metadata/file authorization, lifecycle responses |
| `server/services/bookingService.ts`, `server/services/catalogService.ts`, `server/routes/workspace.ts`, `server/services/visitPolicy.ts` | Transactional clinical gates, persistent/idempotent check-in, status aliases and error responses |
| `server/services/visitSafetyService.ts`, `server/services/dispatchService.ts`, `server/services/providerEarningsService.ts` | Visit/member-scoped prescriptions, real file metadata and OTP proof in responses/audit timeline |
| `frontend/src/components/VisitPrescriptions.tsx`, `frontend/src/components/ProviderVisitActionBar.tsx` | Shared authenticated viewer and mobile journey controls |
| `frontend/src/components/views/ProviderActiveVisitView.tsx`, `frontend/src/components/views/ProviderVisitsView.tsx` | Live visit selection, immediate unlock, explicit refresh errors and scoped viewing |
| `frontend/src/components/modals/VisitDetailsModal.tsx`, `frontend/src/components/modals/ProviderVisitAuditDrawer.tsx` | Locked/read-only chart states, serialized autosave, completed prescription viewing |
| `frontend/src/components/Header.tsx`, `frontend/src/types/carex.ts`, `frontend/src/api/bookings.ts` | Navigation measurement marker, check-in field and optional ETA |
| `scripts/provider-visit-check.mjs`, `scripts/mysql-check.mjs`, `server/tests/review.test.mjs` | Real isolated MySQL authorization/OTP/vitals/backfill tests and alias regression checks; deterministic existing reconciliation fixture ordering |
| `e2e/fixture.mjs`, `e2e/provider-dom.mjs`, `e2e/provider.spec.mjs`, `.github/workflows/deploy-hostinger.yml` | Provider UI fixtures confined to tests, seven DOM workflows, mobile Playwright assertions and CI DOM execution |
| `scripts/parity.mjs`, `BACKEND_PARITY_AUDIT.md`, `BACKEND_ARCHITECTURE.md`, `skills.md` | Four new route operations and current behavior documentation |

### Verification and deployment status

- TypeScript checks passed; 39 unit tests, 15 existing DOM workflows and seven provider DOM workflows passed. All 263 required Express operations are present.
- Full MySQL regression suite passed against a fresh disposable local database through migration 019, including migration replay. Provider checks cover in-progress and completed prescription delivery, bearer/cookie authentication, owner/admin access, unassigned-provider 403s, member isolation, missing/invalid files, both pre-OTP write rejections, persisted check-in, timer-preserving retries, vitals rows and completed read-only writes. Migration backfill tests leave unverified in-progress visits locked.
- Browser verification used the real shared components and compiled application stylesheet in a 375 × 667 mobile frame with a 64px bottom navigation. Start En Route, Mark Arrived and Verify Check-in OTP were clicked at scroll position zero; their bottom edge stayed at 591px above navigation. After OTP the chart button appeared immediately, the clinical chart opened, and the contained action footer stayed visible. Clinical UI and MySQL integration are verified separately using synthetic test fixtures, without changing patient records.
- The three new automated Playwright tests are registered for 375px/390px layouts and OTP/autosave. The local CLI runner could not execute them because its Chromium executable is absent. CI retains its Chromium installation step. Do not report these automated browser tests as passing locally.
- Production frontend/server build, public asset checks and two isolated HTTP smoke starts passed. Migration 019 was applied to `127.0.0.1:3307/map2medic_dev`; local MySQL authentication/ping succeeded. No Hostinger deployment was performed. Apply migration 019 using the approved deployment procedure before starting the new production build; readiness requires it. Restart the existing local development backend to load source route/service changes.
- Clinical runtime data remains MySQL-backed. Payment mock mode and commented/paused PayU sandbox configuration are preserved; the regression suite intercepts gateway traffic and makes no external payment calls.

---

## 9. Unified provider navigation and endpoint correction — 19 December 2026

### Root causes found

1. Desktop and mobile provider navigation separately exposed Active Visit and Visits, while a header Profile shortcut duplicated the My Profile destination. Profile controls already shared `ProviderPortalView`; they were retained together, with no second profile implementation.
2. Successful check-in updated the visit but did not instruct the active workspace to open the clinical editor. Legacy list OTP controls also refreshed data without opening Record Vitals.
3. `CareXContext.updateBookingStatus` optimistically displayed vitals/notifications before the request and swallowed failures. A caller could consequently report a successful save after an API error.
4. Direct vitals writes and booking-status clinical writes accepted different field formats. Provider `GET /api/vitals` also used patient-only authorization rather than visit assignment. Errors were not consistently structured.
5. Vitals history used second-resolution timestamps and lacked a deterministic secondary sort. Legacy booking snapshots could take precedence over newer history, producing stale reloads after rapid autosaves.
6. The local server was still running old source: its prescription route returned 404 even though that route existed in the project. Read-only checks of local prescription linkage/storage found no member mismatch, missing stored file or invalid path. After the user stopped the old server and the updated server was started, the protected route correctly returned 401 without authentication. Do not infer a Hostinger storage issue from that local stale-server failure.

### Current behavior and API contract

- Four provider navigation tabs: Home, Visits, Earnings, My Profile. The Visits Active / In Progress segment opens the live assigned workspace automatically. Completed and Cancelled remain live API filters. Switching filters clears old rows and ignores superseded requests. All internal active-visit links, acceptance redirects, legacy URLs and intended post-login destinations resolve to Visits. Credential, service, shift, bank/tax, support, editing, duty and logout controls remain in My Profile; profile refresh failures now show an explicit retry state.
- Check-in returns a persisted verification timestamp and the updated booking. The action bar validates that proof, closes the OTP dialog, updates the workspace, invalidates visit caches and automatically opens **Record Vitals**. Its form is first in the scrollable modal body and focuses systolic BP. Failed or unconfirmed check-in keeps the OTP dialog open with the exact server error. Existing check-out OTP, timer and dual-party completion controls remain.
- Canonical provider clinical endpoints: `GET /api/bookings/:bookingId/vitals` and `PUT /api/bookings/:bookingId/vitals`, also available under `/api/v1`. They enforce current provider assignment and persisted check-in proof; completed visits are read-only. A successful PUT returns `{success:true, booking, vitals}` with the reloaded database record. The frontend sends its form snapshot through `api.saveVisitVitals`; legacy `POST /api/vitals` and booking-status writes remain compatible.
- `clinicalVitals.ts` normalizes form strings and numeric camel/snake aliases into the existing history columns. It handles BP, pulse, SpO2, Celsius/Fahrenheit, glucose and notes; malformed values produce 400 with `success:false`, `error`, `code:INVALID_VITALS` and `field`. Explicitly cleared inputs remain empty, and glucose is stored separately instead of repeatedly appended to notes. Provider legacy GET requires a booking/visit ID and does not expose unrelated patient history.
- Migration `020_vitals_precision.sql` changes history `recorded_at` to nullable `DATETIME(6)` with `CURRENT_TIMESTAMP(6)`. Both write paths use `NOW(6)`; history reads order by timestamp and ID, preferring current history over legacy snapshots. Vitals save failures propagate to the form and retain edits, rather than showing fabricated success. Static rhythm/temperature interpretations were removed from reading tiles.
- Assigned-provider image/PDF prescriptions still use the scoped authenticated APIs and private storage described in section 8. No authorization was relaxed. Missing, forbidden and failed loads remain explicit. Health metadata now advertises the visit prescription/vitals/check-in capabilities, making old-server diagnosis clearer.

### Modified files

| Files | Purpose |
|---|---|
| `frontend/src/navigation/providerRoutes.ts`, `frontend/src/context/CareXContext.tsx`, `frontend/src/App.tsx` | Canonical/legacy routing, intended login redirects, server-confirmed updates and propagated errors |
| `frontend/src/components/Header.tsx`, `frontend/src/components/views/ProviderHomeView.tsx` | Four-tab navigation and unified profile/visits links |
| `frontend/src/components/views/ProviderVisitsView.tsx`, `frontend/src/components/views/ProviderActiveVisitView.tsx`, `frontend/src/components/ProviderVisitActionBar.tsx` | Embedded workspace, filter request isolation, immediate check-in transition and cache invalidation |
| `frontend/src/components/modals/VisitDetailsModal.tsx`, `frontend/src/components/views/ProviderPortalView.tsx`, `frontend/src/api/bookings.ts` | Record Vitals form/contract, structured error presentation and explicit profile loading failures |
| `server/services/clinicalVitals.ts`, `server/services/catalogService.ts`, `server/services/bookingService.ts`, `server/services/dispatchService.ts` | Shared clinical normalization, existing schema writes, proof/assignment gates and accurate reloads |
| `server/routes/bookings.ts`, `server/routes/workspace.ts`, `server/schemaChecks.ts` | Canonical routes, legacy compatibility, structured errors and schema probes |
| `database/migrations/020_vitals_precision.sql`, `server/migrationManifest.ts` | Immutable microsecond precision migration and readiness digest |
| `scripts/provider-visit-check.mjs`, `scripts/smoke.mjs`, `scripts/parity.mjs`, `server/tests/providerWorkflow.test.mjs` | MySQL API/ordering regression, protected-route smoke checks, route inventory and routing/normalization unit tests |
| `e2e/fixture.mjs`, `e2e/provider-dom.mjs`, `e2e/provider.spec.mjs`, `e2e/provider-navigation-fixture.mjs`, `e2e/provider-navigation-dom.mjs`, `.github/workflows/deploy-hostinger.yml` | Auto-open/error UI tests, real navigation/profile component fixtures and CI execution |
| `BACKEND_PARITY_AUDIT.md`, `BACKEND_ARCHITECTURE.md`, `skills.md` | Current routes, root causes and operational verification |

### Verification and remaining operational work

- TypeScript checks, 43 unit tests, 15 existing DOM workflows, nine provider workflows and the navigation/profile DOM scenario passed. All 267 required Express operations are present. The production build, public asset check, two HTTP smoke starts and simulated release promotion/rollback passed.
- Full regression suite passed against disposable real MySQL through migration 020 and replay. Added HTTP checks cover canonical and legacy payloads, pre-OTP 403s, assignment restrictions, structured invalid-input 400s, successful writes and accurate fresh reloads, microsecond schema precision, image/PDF access in active/completed visits and unassigned prescription 403s. Runtime clinical data has no mock fallback; synthetic fixtures exist only in tests.
- A browser check at 375 × 667 used the actual Header, Visits, active workspace, chart, viewer and profile components with test-only API responses. It verified four navigation tabs, legacy URL canonicalization, automatic OTP → Record Vitals, save/close, an authenticated image blob loading successfully and preserved profile controls. MySQL persistence and authorization were tested separately through live HTTP handlers. Automated Playwright execution remains unavailable locally because Chromium is not installed; tests stay registered in CI.
- Migration 020 is applied to local `map2medic_dev`; authentication/ping and `/api/ready` return success. The local application was restarted with current source on `http://127.0.0.1:3000`; the formerly missing prescription endpoint is now mounted and authenticated. New signing keys mean an existing development login may need a fresh sign-in.
- Backend automatic watch startup was unavailable on this Mac (native watcher file limit and tsx IPC permission). Standard startup was restored. After future backend edits, restart `npm run dev:local`; Vite still reloads frontend edits. No watcher workaround or OS permission change was installed.
- No Hostinger deployment or remote database mutation was performed. Production must apply migration 020 (and 019 if absent) before starting this build. PayU remains paused/commented and the existing local mock **payment** mode remains separate from live clinical data.

---

## 10. Independent completion and collapsed visit cards — 19 December 2026

### Completion contract

The provider and patient must confirm independently. **Current ordering (23 December 2026): provider confirmation is required first; an early patient confirmation returns 409 without setting the patient flag.** The provider checkout OTP endpoint retains its URL for compatibility but records **only provider confirmation**, using the same locked transaction as the direct confirmation flow. It never marks the patient complete. The patient confirms through the patient-owned completion endpoint. Final status, `service_ended_at`, settlement and queue promotion occur only after both flags are true; retries do not duplicate OTP logs or finalization. Administrative status overrides cannot mark a visit completed without both confirmations, and settlement checks both flags as well as status.

| Provider confirmed | Patient confirmed | Visit state | Provider clinical actions |
|---|---|---|---|
| No | No | In progress | Enter/edit vitals after verified check-in; confirm own side |
| Yes | No | Awaiting completion confirmation | Continue entering/editing vitals; await patient |
| No | Yes | Legacy patient-first record only; new writes are rejected | View clinical chart only; provider confirmation can finalize |
| Yes | Yes | Completed | Read-only summary, vitals and prescription viewing |

`clinicalWriteError` enforces the patient-confirmation lock from the current MySQL row while holding its transaction lock. It covers canonical/direct vitals saves, legacy clinical/status writes and procedure updates. Frontend `canEditVisitVitals` uses the corresponding live proof/status/flags; provider confirmation alone does not disable autosave. A patient confirmation prevents later clinical writes even if the provider UI is stale. Completion notes cannot be used by the provider to overwrite clinical notes after the patient has confirmed. The timer ends when both confirmations finalize the visit; completed audit duration prefers `service_ended_at`.

The patient screen no longer attempts a provider-only clinical write as part of confirmation. Its vitals and procedure progress are read-only and derived from the live visit; fabricated default readings/clinical notes were removed. Patient confirmation errors are shown explicitly. The checkout OTP remains visible while waiting for provider confirmation, and its copy explains that it confirms the provider side. Existing completed records are not retrospectively reopened or assigned new consent flags.

### Collapsed visits

`ProviderVisitCard` renders a compact header for each Active, Completed and Cancelled visit with `aria-expanded` and an accessible toggle button. All cards start collapsed, including after filter changes. Clicking a card expands it; clicking again collapses it, and opening another card closes the previous one. Detail requests/workspace components mount only for the expanded card. Active work is scoped to that exact visit ID; queue-switch actions select the corresponding parent card. Completed/cancelled cards expose viewing controls only. Completed prescriptions retain their authenticated viewer. Check-in still opens Record Vitals immediately inside an explicitly expanded visit.

### Root causes and modified files

- `server/services/bookingService.ts`: checkout previously set both flags and finalized unconditionally. It now shares the independent confirmation transaction, records only provider confirmation, preserves waiting state and finalizes once. Clinical/status and item writes check the patient lock.
- `server/services/visitPolicy.ts`, `server/services/catalogService.ts`: shared clinical edit policy requires verified check-in, active treatment and no patient completion.
- `server/services/adminBookingsService.ts`, `server/services/providerEarningsService.ts`: guard administrative completion/settlement with both flags; audit duration uses final service end.
- `frontend/src/utils/visitPermissions.ts`, `frontend/src/components/ProviderVisitActionBar.tsx`, `frontend/src/components/modals/VisitDetailsModal.tsx`: shared edit permission, accurate waiting/read-only labels, provider-only confirmation controls and explicit save errors.
- `frontend/src/components/ProviderVisitCard.tsx`, `frontend/src/components/views/ProviderVisitsView.tsx`, `frontend/src/components/views/ProviderActiveVisitView.tsx`: collapsed list, exact selected-visit workspace, read-only completed cards and parent-controlled queue switching. Obsolete duplicate list OTP dialogs and background timers were removed.
- `frontend/src/components/flow/Screen5ServiceStarted.tsx`, `frontend/src/context/CareXContext.tsx`: patient confirmation uses its own API without writing clinical data; errors propagate, checkout messaging reflects independent confirmation, and waiting patients can still retrieve the provider checkout OTP.
- `scripts/mysql-check.mjs`, `scripts/provider-visit-check.mjs`, `server/tests/providerWorkflow.test.mjs`: both completion orders, concurrent confirmations, checkout retry, waiting-period edits, all clinical write rejections after patient completion, final read-only state and denied administrative shortcut. Existing payment/package tests now use legitimate dual confirmation rather than force-completion fixtures.
- `e2e/provider-dom.mjs`, `e2e/provider-navigation-dom.mjs`, `e2e/provider-navigation-fixture.mjs`, `e2e/patient-completion-dom.mjs`, `.github/workflows/deploy-hostinger.yml`: provider waiting/edit/read-only UI states, collapsed active/completed/cancelled cards, isolated patient confirmation, retained OTP visibility and CI execution.
- `BACKEND_ARCHITECTURE.md`, `skills.md`: current completion/edit contract and validation evidence.

### Verification and operation

44 unit tests, 15 existing DOM workflows, 11 provider workflows, navigation/card expansion tests and the patient completion DOM flow passed. The full disposable real-MySQL suite passed through the existing migrations, including both confirmation orders, concurrent finalization, no settlement before both sides, provider edits while awaiting the patient, and 403 responses after patient confirmation. Typechecks, production build, public assets and two HTTP smoke starts passed; all 267 required routes remain present. Test fixtures are isolated from runtime clinical data.

No schema migration is needed for this change: both flags/timestamps already exist. The local development server was restarted and readiness returns 200. Refresh the browser and sign in again if its development session expired. Hostinger has not been deployed. Automated Chromium/Playwright execution remains unavailable locally; DOM and MySQL checks above are the completed verification.

---

## 11. GitHub preparation and hPanel deployment assessment — 19 December 2026

### Repository contents and public asset protection

The initial working folder measured about 626 MB: approximately 522 MB of dependency folders and 51 MB of generated builds. Git candidates after preparation total approximately 38.3 MiB uncompressed. Local folder size is not Git transfer size. Dependencies/builds remain on disk and are recreated with npm; no clinical data or local credentials were deleted. This project has not been initialized as a Git repository, connected to a remote, committed, pushed or deployed during preparation.

`.gitignore` now excludes dependency/build/test output, actual environment files, private uploads, keys, source archives, database dumps/backups and local editor/AI/checkpoint state. The sanitized `.env.example`, lockfiles, source/public runtime images, immutable SQL baseline/migrations, scripts and documentation remain eligible. Existing potentially duplicate source images were retained pending a separate usage review.

`scripts/repository-check.mjs` (`npm run repo:check`) reports candidate file counts/sizes and rejects prohibited filenames, oversized files, unreviewed symlinks and missing required source/config files. Before Git initialization it uses temporary metadata outside the project to evaluate ignore rules. With an existing repository it checks tracked files too, including private files forced past `.gitignore`; it rejects a parent-project repository boundary. This is a filename/size check, not a scan of secret values or historical commits. The initial staged diff still needs review before a first commit.

An old source ZIP inside `frontend/public/assets/aistudio/` was moved reversibly into ignored `internal/archives/`. Its listing contained an environment file with GEMINI_API_KEY and APP_URL entries; their values were not printed or used. The source and generated public folders now contain no ZIP archives. `scripts/check-assets.mjs` now rejects compressed archives, environment files, private key/data files, TypeScript/JSX source and tool metadata in public assets. If a prior hosted release exposed that archive, remove the old public/cached copy and rotate any real included credentials; no hosted inspection or rotation has occurred here.

### Selected Hostinger target and remaining blockers

The user selected **hPanel Node.js Web App hosting**, not VPS. `README.md` and `DEPLOYMENT_GUIDE.md` describe Express at the repository root, Node 22, root npm installation, `npm run build`, entry `server.js`, `npm start`, same-origin `/api`, platform PORT and hPanel environment variables. Static-only frontend deployment would omit the API. The SSH/systemd/nginx templates and optional manual GitHub deployment remain explicitly VPS-only; no cutover flag was enabled. CI now checks repository contents and uses read-only contents permissions.

Hostinger's official Node hosting guide recommends VPS for incoming WebSockets and always-running workers. This application uses both. Full hPanel production readiness therefore remains unresolved: either choose an appropriate complete-backend host or implement and verify a separate architecture for real-time delivery and reliably scheduled dispatch/reconciliation. Jobs were not disabled or replaced with mock data. hPanel's direct Git auto-deployment is independent of CI; use a controlled staging/manual release until verification passes.

`server/uploadsConfig.ts` adds optional `UPLOADS_ROOT`: an absolute private directory outside the application release. `server/config.ts` resolves it after environment loading; absent configuration preserves the existing local `backend/uploads` default. All prescription/credential upload and download routes already consume this central root. Relative, release-contained and filesystem-root paths are rejected. `.env.example` documents the optional setting. Operators must provision a non-public persistent directory, preserve subfolders/filenames and decryption keys, and test permissions, redeployment, rollback and backups on the actual account. No object-storage adapter or server data transfer was added.

Production schema requirements in deployment documentation now include migration **020**. No schema or SQL behavior changed during this preparation. Existing local mock payments and paused/commented PayU sandbox credentials remain untouched; mock mode remains forbidden in production.

### Modified files and verification

Modified: `.gitignore`, `package.json`, `.env.example`, `.github/workflows/deploy-hostinger.yml`, `scripts/check-assets.mjs`, `scripts/smoke.mjs`, `server/config.ts`, `README.md`, `DEPLOYMENT_GUIDE.md`, `BACKEND_ARCHITECTURE.md`, `skills.md`. Added: `scripts/repository-check.mjs`, `server/uploadsConfig.ts`, `server/tests/deploymentFiles.test.mjs`. Moved the public source archive into ignored local storage. Rebuilt generated output is excluded from Git.

47 unit tests passed, including forced-tracked credential rejection, public archive/config rejection and persistent upload path validation. Typechecks, production build/public asset checks, repository preflight and both isolated HTTP smoke starts passed. HTTP smoke uses a disposable external upload root, confirms credential/prescription directory creation, persistence across two starts and unauthenticated download rejection. Existing simulated VPS promotion/rollback checks passed. Local verification ran on the available Node 26.5/npm 12.2; Node 22/npm CI and actual hPanel execution still require hosted verification. Vite reports existing large-chunk and future config-loader warnings; these did not fail the build. No MySQL regression rerun was needed for this filename/configuration-only change; CI retains the full isolated database suite.

---

## 12. Visit prescriptions, OTP workflow and patient UI — 23 December 2026

### Current behavior and root causes

- The cart's upload area previously reused the complete patient prescription archive. It now holds only successful uploads from the current cart action and selected recipient, supports multiple files and subsequent upload batches, and submits all selected prescription IDs. Changing recipient clears that selection; late responses cannot attach to the new recipient. Deselecting every file submits no prescription reference. The separate patient medical-record archive remains available.
- `View Prescription` opens a dedicated full-screen visit page, listing every visit-linked file before the user selects an image or PDF. It fetches authenticated bytes with bearer/cookie credentials and reports explicit loading, empty, list-error and file-error states. Assignment, booking/member linkage, MIME checks and owner/admin access remain enforced by the backend; unassigned providers receive 403. Completed visits retain prescription access.
- The provider briefing query selected nonexistent `users.dob` and `users.gender`, causing `ER_BAD_FIELD_ERROR`. It now reads `patients.date_of_birth` and `patients.gender`, including the selected family profile, through the existing assigned-provider route. Errors remain explicit; missing clinical values are not invented.
- Patient check-in/completion codes appear above the page header in a sticky, safe-area-aware banner. Provider OTP entry dialogs open at the top of the viewport. Patient OTP values remain redacted from provider responses; providers enter the code supplied by the patient.
- The provider no longer has a Mark Arrived action or Arrived milestone. En Route directly exposes Verify Check-in OTP; the start-service transaction accepts En Route, verifies the real OTP and persists check-in proof before unlocking Record Vitals. Existing arrived API/status compatibility remains for older clients.
- With the chart open, its form contains Save Vitals (Draft) and View Prescription; the separate action bar contains Confirm My Completion OTP while confirmation is pending. With the chart closed, the action bar contains Open Chart and View Prescription. Autosave and save-before-checkout/close remain intact; duplicate chart/complete buttons were removed. Completed charts are read-only.
- Provider completion records only the provider flag. Vitals remain editable until the patient's later confirmation. Patient confirmation is disabled until provider confirmation and is also rejected server-side if submitted early. Patient confirmation then atomically finalizes both-party completion, ends the timer and settles once. The UI switches to My Bookings, excludes the record from active lists and shows it under Completed; the care tracker includes Completed. Visit cards stay collapsed by default.
- Patient navigation and booking-related messages use My Bookings; the internal `orders` navigation key is retained for compatibility. The Services page has one Care Specialities heading. Feedback now accepts multiple known categories, persists the JSON selection and displays all categories in patient/admin views while retaining the original single category for older readers.
- Concurrent teleconsult regression on MariaDB returned `ER_CHECKREAD` (1020). The transaction helper retries it once after rollback and only before a commit attempt; ambiguous commits are never retried.

### Modified files

- Backend: `server/services/visitSafetyService.ts`, `server/services/bookingService.ts`, `server/services/catalogService.ts`, new `server/services/feedbackCategories.ts`, `server/db.ts`, `server/schemaChecks.ts`, `server/migrationManifest.ts`, and new `database/migrations/021_feedback_categories.sql`.
- Visit UI: `frontend/src/components/VisitPrescriptions.tsx`, new `VisitOtpBanner.tsx`, `ProviderVisitActionBar.tsx`, `modals/VisitDetailsModal.tsx`, `views/ProviderActiveVisitView.tsx`, `flow/Screen2Cart.tsx`, `flow/Screen4Tracking.tsx`, `flow/Screen5ServiceStarted.tsx`, and `frontend/src/context/CareXContext.tsx`.
- Patient/feedback UI: `flow/BottomNavBar.tsx`, `flow/Screen1Home.tsx`, `flow/ServiceDetailsScreen.tsx`, `flow/PaymentScreen.tsx`, `flow/SavedCheckoutList.tsx`, `modals/AppFeedbackModal.tsx`, `admin/AdminFeedbackTab.tsx`, `frontend/src/App.tsx`, `frontend/src/api/catalog.ts`, and `frontend/src/types/carex.ts` (component paths relative to `frontend/src/components` unless explicit).
- Verification: `server/tests/feedbackCategories.test.mjs`, `scripts/mysql-check.mjs`, `scripts/provider-visit-check.mjs`, `e2e/provider-dom.mjs`, `e2e/fixture.mjs`, `e2e/provider.spec.mjs`, `e2e/playwright.config.mjs`, `e2e/patient-completion-dom.mjs`, `e2e/provider-navigation-fixture.mjs`, new `e2e/visit-updates-dom.mjs`, `e2e/package-lock.json`, and `.github/workflows/deploy-hostinger.yml`. Documentation: `BACKEND_ARCHITECTURE.md`, `DEPLOYMENT_GUIDE.md`, and this file.

### Database and verification

Migration 021 adds nullable JSON `app_feedback.categories` and backfills each existing category into a one-element array. Earlier migration digests remain unchanged. Readiness requires the new column. Applied successfully to the existing local development database at `127.0.0.1:3307/map2medic_dev`; no Hostinger database or deployment was changed. Production/staging must apply 021 through the documented migration process before this release starts.

The complete isolated MariaDB regression suite passed through migration 021. It exercised real multipart uploads of two files, visit-scoped listing/downloads, in-progress/completed PNG/PDF access, unassigned-provider 403s, briefing 200/403, feedback POST/GET persistence and invalid-category 400s, En Route check-in, pre-OTP clinical rejection, vitals reload/precision, provider-first completion, waiting-period edits, concurrent finalization, and active/completed API list separation. Payment regressions made no external gateway calls; the existing local mock gateway/paused PayU configuration remains unchanged. Runtime clinical flows use the real database and file storage, not test fixture data.

All 50 unit tests and the provider, navigation, patient completion and current-action upload DOM checks passed. The new DOM cases also verify selection/deselection metadata, top check-in OTP, My Bookings, the single services heading and collapsed completed-only cards. Existing 15 checkout/safety DOM flows and 267-route parity checks passed. Typechecks and the production build/public asset checks passed. Automated Chromium mobile geometry checks could not execute locally because the environment aborts the browser at launch; DOM checks do not establish visual/touch geometry. The mobile Playwright assertions remain in CI for a supported browser environment. Hosted end-to-end verification remains outstanding. The disposable database was shut down and removed after the suite; the application database on port 3307 remains running. Restart of the existing port-3000 development process was denied by the OS, so backend reload/readiness verification is pending the user stopping that process.

---

## 13. Patient family details, DOB/age and booking navigation — 23 December 2026

### Behavior and root causes

- Family relationship choices remain Father, Mother, Spouse, Child and Other. Shared helpers retain gender hints for legacy Son/Daughter, Brother/Sister, Husband/Wife and Grandfather/Grandmother inputs while grouping them into the five categories. Father/Mother auto-select Male/Female and disable redundant gender selection in both profile and booking forms; neutral categories allow manual choice. Backend create/update also derives gender and persists it, independent of frontend state.
- Duplicate Father/Mother profiles were previously allowed. Family create/update now locks the account row before checking other family profiles and writing. This prevents concurrent duplicates and returns a clear 409. The editor disables already-used parent categories while allowing the current parent to be edited. Existing records are not deleted or bulk rewritten.
- DOB forms previously had inconsistent age presentation, manual age fields could disagree with DOB, and a cleared DOB could retain a previous age. New shared DobAgeFields drives patient edit, family edit, onboarding signup and auth-modal signup. Valid DOB changes update exact age immediately, including age zero; age is read-only with DOB and clears on DOB removal. Max-date constraints, explicit invalid/future warnings and backend validation apply. Registration/profile/family APIs return 400 for invalid DOB rather than a misleading database outage.
- MariaDB integration found an actual birthday shift: MySQL DATE values became the previous calendar day when converted through toISOString(). New dateOnly handling preserves the calendar DOB in patient/family/provider reads and clinical briefing calculations. Month/day and leap-year boundaries are covered by tests.
- Family age-only entries previously became an invented January 1 DOB. Migration 022 introduces nullable patients.age_years; explicit ages persist there only when DOB is absent. Real DOB always determines displayed age. Clearing DOB without supplying age clears both; an explicitly supplied age is retained without a fake DOB. Existing historical DOB values are preserved.
- Book Visit previously always opened the cart, producing an empty page plus Browse Services. The services navigation entry now renders the existing live service catalogue directly, hiding the home editorial hero. Catalogue selection starts from a returned DB category. Active pre-acceptance, accepted/en-route and treatment visits instead open assignment, tracking and care respectively; this includes awaiting_completion_confirmation.
- Removed embedded Three-Visit packages and Support requests from the patient profile. A single Support button near the bottom opens the existing database-backed support form/history, with close/Escape controls. Package/support APIs and historical data remain available to existing flows. No gateway configuration was changed.

### Modified files

- Shared/new: shared/demographics.ts, frontend/src/components/DobAgeFields.tsx, frontend/src/navigation/patientBooking.ts, database/migrations/022_patient_age.sql.
- Frontend: frontend/src/components/views/PatientPortalView.tsx, frontend/src/components/flow/Screen2Cart.tsx, frontend/src/components/flow/Screen1Home.tsx, frontend/src/components/onboarding/SignUpFormScreen.tsx, frontend/src/components/modals/AuthModal.tsx, frontend/src/lib/dateUtils.ts, frontend/src/context/CareXContext.tsx, frontend/src/App.tsx.
- Backend: server/services/patientService.ts, server/services/authService.ts, server/services/catalogService.ts, server/services/visitSafetyService.ts, server/routes/auth.ts, server/schemaChecks.ts and regenerated server/migrationManifest.ts. Prior migration files were not changed.
- Verification: new server/tests/demographics.test.mjs, scripts/patient-profile-check.mjs, e2e/patient-profile-dom.mjs; updated scripts/mysql-check.mjs and .github/workflows/deploy-hostinger.yml. Documentation: skills.md, BACKEND_ARCHITECTURE.md and DEPLOYMENT_GUIDE.md.

### Verification and deployment

The full disposable MariaDB regression suite passed through migration 022, including existing payment/booking/visit/prescription/clinical/completion regressions and the new real HTTP/MySQL profile cases: Father gender correction, Mother gender correction, concurrent duplicate-parent 201/409 outcomes, duplicate rejection on edit, neutral gender, exact persisted birthday/age, age-only persistence without DOB, newborn age zero, DOB clearing and invalid/future DOB 400s. Fixture data stayed in the disposable regression database; no external payment gateway was contacted.

UI DOM checks exercise actual App bottom navigation, the live-catalogue component, patient profile and booking family forms: one tap reaches Services without an empty cart/Browse step; En Route and In Progress retain tracking/care; gender is mapped/disabled or selectable as appropriate; duplicate parent choices are disabled; DOB changes age immediately, clearing removes it, future dates warn, and payloads retain mapped gender/date/age. Profile editing clears DOB/age correctly. Support is absent as an embedded panel and opens/submits through the actual support API client on demand. Shared-helper unit checks cover birthdays, leap dates, infant ages, invalid dates, calendar serialization, all requested gender aliases and visit routing.

Migration 022 has been applied successfully to the existing local application database at 127.0.0.1:3307/map2medic_dev. Final verification: 55 unit tests, typechecks, the production build/public asset checks, 267/267 route parity and both HTTP smoke starts passed. After resuming from the quota interruption, the patient profile/navigation, 15 checkout/safety DOM workflows, 11 provider DOM workflows and provider navigation checks passed again. The full isolated MariaDB suite had already passed through 022 before the interruption. The stopped disposable test database was removed; the application database remains running on port 3307.

The old port-3000 process was no longer running on resumption. Started the updated source with Node 22, M2M_LOCAL_DB=1 and .env.local; health/readiness and the new frontend/shared module URLs return HTTP 200 at http://127.0.0.1:3000. Local gateway mode remains mock/mock; Hostinger was not changed. Mobile visual/touch geometry was not reverified: automated Chrome launch was blocked in the earlier session. DOM tests establish behavior, not rendered mobile geometry.

---

## 14. Historical changelog

Earlier references to the retired backend describe past releases. See BACKEND_ARCHITECTURE.md for the current runtime.

1. **Initial Platform & Dual-Stack Foundation:** Established React + Vite + Tailwind CSS v4 frontend, 5-screen patient delivery flow, onboarding sequence, GPS Nominatim address lookup, Provider & Admin portals, and dual Node/Express (`server/`) + Python FastAPI (`backend/`) backends connected to Hostinger MySQL.
2. **Database Reliability & Strict Live Data Mode:** Enforced live Hostinger MySQL connection pooling with `warmUpPool()`, removed silent clinical mock fallbacks, and surfaced explicit HTTP `503` recovery banners when DB connectivity is unavailable.
3. **Provider Profile Skills & On-Duty Sync:** Synchronized provider skills with live patient service categories/subcategories from MySQL and wired the Provider On-Duty toggle to persist directly to MySQL with live green UI state.
4. **Provider Auth & Session Expiration Fix:** Unified Patient and Provider login payloads (`{ user, token }`), synchronized in-memory Bearer tokens (`setAuthToken`) + HttpOnly cookie attachment (`m2m_token`), and updated `rbac.ts` / `authService.ts` / `CareXContext.tsx` so Provider sessions persist cleanly without `"Invalid or expired session"` logout loops.
5. **Patient Profile, Address Sync, Family Profiles, Prescriptions & Cart Safeguards:** Unified top-left and profile `Add Address` modals via `AddressModal`, added persistent `is_primary` MySQL address defaulting, implemented `family_members` CRUD and cart family selection, added multi-prescription uploads for Self/Family, and enforced active-booking & Rx cart safeguards.
6. **Patient Profile 2-Tile Grid, Full-Screen Views, Trust Badge & 80/20 Subcategory Cards (Latest):**
   - Replaced stacked accordions in `PatientPortalView.tsx` with a 3×2 `grid-cols-2` tile layout (`Personal Information`, `Addresses`, `Family Members`, `Allergies`, `Prescriptions`, `Vitals History`).
   - Extracted `PatientProfileFullscreenView.tsx` so tapping any tile opens a dedicated full-screen detail view with a sticky `<ChevronLeft /> Back` header and contextual actions.
   - Removed `Medical History` from Patient `My Profile`.
   - Fixed mobile address truncation (`whitespace-normal break-words`) across `PatientPortalView.tsx`, `PatientProfileFullscreenView.tsx`, `Modals.tsx`, and `Screen2Cart.tsx`.
   - Fixed `"Verified clinicians with sealed single-use sterile kits."` trust badge wrapping in `Screen1Home.tsx` (`whitespace-normal leading-snug`).
   - Redesigned `Screen1Home.tsx` subcategory cards into compact `aspect-[1/1.05]` rounded squares with an 80% unobstructed image zone, a 20% bottom price + compact `+` strip, and subcategory title directly beneath the card.
7. **Documentation Baseline (`skills.md`):** Created `/skills.md` in project root as the authoritative architectural, feature, and change log reference.
8. **Profile Full Email Visibility & Persistent Scrollable View Cart Bar:**
   - Removed `truncate` and `max-w-[180px]` clipping on email addresses in `PatientPortalView.tsx`, `PatientProfileFullscreenView.tsx` (full-width Email Address card on mobile), and `ProviderPortalView.tsx` using `whitespace-normal [overflow-wrap:anywhere]` so full email IDs always remain visible.
   - Added a fixed floating **View Cart** bar (`data-testid="sticky-view-cart-bar"`) on `Screen1Home.tsx` pinned above `BottomNavBar` whenever items are in the cart (with dynamic scroll padding and stacking above any active visit banner) so users can open Cart and book visits at any scroll depth.
9. **Move Profile Edit Button Into Personal Information Tile:**
   - Removed the outer `Edit` button from the top Patient Profile summary card in `PatientPortalView.tsx` and placed it inside the **Personal Information** tile header (using `e.stopPropagation()` to open the Edit Personal Information modal directly, while tapping the tile opens the full-screen Personal Information view).
10. **Provider Portal Phase 1 (5-Tab Architecture, 2-Tile Profile Grid & Professional Credentials Compliance):**
    - Added `provider_credentials` MySQL table and extended `providers` with `is_dispatch_eligible`, `profile_photo_url`, and `years_experience` across Node (`adminSchema.ts`) and Python (`models.py`, `admin_schema.py`).
    - Built server compliance engines (`providerComplianceService.ts`, `provider_compliance_service.py`) enforcing credential verification & license expiry checks across duty toggle (`PATCH /api/provider/status`, `PATCH /api/providers/:id/availability`), dispatch exclusivity (`PROVIDER_EXCLUSIVITY_SQL`), 5 MB multipart uploads (`/uploads/credentials/`), bank KYC, and admin verification sync.
    - Upgraded provider navigation to 5 tabs (`Home`, `Active Visit`, `Visits`, `Earnings`, `My Profile`) with route sync in `CareXContext.tsx` and fixed `isSessionAuthError` so credential-expiry HTTP `403` responses never trigger `"Session Expired"` logouts.
    - Refactored `ProviderPortalView.tsx` into a compact top identity card + 6-tile 2-column grid opening dedicated full-screen views (`ProviderCredentialsView.tsx`, `ProviderProfileSubViews.tsx`) with mobile-safe wrapping and zero mock data.
11. **Provider Portal Phase 2 (Shift & Service Radius Controls, Redacted Dispatch Modal with Smart Decline Reasons, & Next-in-Queue Multi-Visit Chaining):**
    - **Database Schema Upgrades (`adminSchema.ts`, `models.py`, `admin_schema.py`):**
      - Extended `providers` with `service_radius_km` (DECIMAL(4,1) DEFAULT 8.0, 2–25 km range), `pause_new_requests` (BOOLEAN DEFAULT 0), `accept_queued_visits` (BOOLEAN DEFAULT 1), `base_latitude` (DECIMAL(10,7)), `base_longitude` (DECIMAL(10,7)), and `base_locality_label` (VARCHAR(160)).
      - Created `provider_shifts` table (`provider_id`, `day_of_week` 0=Mon through 6=Sun, `is_active`, `start_time`, `end_time`, composite unique index).
      - Created `dispatch_decline_logs` table (`booking_id`, `provider_id`, `reason_code`, `reason_text`, `action_type`, `created_at`) recording smart decline analytics.
      - Extended `bookings` with `is_queued_followup` (BOOLEAN DEFAULT 0), `preceding_booking_id` (VARCHAR(64)), and `estimated_queue_start_at` (DATETIME).
    - **FastAPI & Express Endpoint Parity:**
      - Provider Availability & Shifts: `GET /api/provider/availability-settings`, `PUT /api/provider/availability-settings`, `POST /api/provider/pause-requests`.
      - Redacted Dispatch Lifecycle: `GET /api/provider/dispatch/incoming`, `POST /api/provider/dispatch/:bookingId/accept`, `POST /api/provider/dispatch/:bookingId/decline`.
    - **Smart Dispatch Matching & Next-in-Queue Chaining:**
      - Dispatch filter strictly checks `service_radius_km` (Haversine formula against patient address or current provider GPS), active shift window matching current IST day and time, and skips providers with `pause_new_requests = 1`.
      - Providers with an in-progress visit can accept a queued follow-up booking during the final 15 minutes if `accept_queued_visits = 1`, linking `preceding_booking_id` and setting `is_queued_followup = 1`.
      - Completing the primary visit (or verifying Check-Out OTP) automatically promotes the queued follow-up (`is_queued_followup = 0`), updates provider duty status to `dispatched`, and emits `queued_visit_promoted` + `booking_status_updated` WebSocket events.
    - **Frontend Components & Real-Time Sync:**
      - `ProviderIncomingDispatchModal.tsx`: Global high-priority 20s countdown modal showing redacted locality/distance/payout, 1-tap accept, and smart decline reason picker (`TOO_FAR`, `OUTSIDE_SHIFT`, `HEAVY_TRAFFIC`, `EQUIPMENT_UNAVAILABLE`, `EMERGENCY_PERSONAL`, `OTHER`).
      - `ProviderAvailabilitySubView`: Full-screen editor in `ProviderProfileSubViews.tsx` with 2–25 km radius slider, base GPS lookup, pause requests switch, queue chaining opt-in, and 7-day Mon–Sun shift schedule configurator.
      - `ProviderPortalView`: Updated "Service Area & Shifts" tile displaying live radius, active shift count, and pause status chip.
      - `ProviderHomeView` & `ProviderActiveVisitView`: Live radius badge, Pause Requests quick button, outside-shift notice, and distinct primary active visit vs. "Up Next in Queue" cards with direct start/switch actions.
      - `CareXContext.tsx`: Wired availability settings state, incoming dispatch queue actions, and WebSocket real-time event listeners (`dispatch_offer`, `dispatch_rerouted`, `queued_visit_promoted`).
12. **Dispatch Incoming Requests Schema Fix (`Unknown column 'b.category'`):**
    - Removed non-existent column `b.category` from the `SELECT` query in `getRedactedIncomingDispatches` (`server/services/dispatchService.ts` and `backend/src/services/dispatch_service.py`).
    - Derived the dispatch offer `category` reliably from parsed `booking_items` (`servicesSummary[0]?.category`) with standard fallback to `'Clinical Care'`.
    - Added an idempotent `category` column definition (`VARCHAR(100) DEFAULT 'Clinical Care'`) to `bookings` table migrations in `server/services/adminSchema.ts`, `backend/src/services/admin_schema.py`, `database/schema.sql`, and `backend/schema.sql` for full schema resilience.
13. **Provider Portal Phase 3 (Pre-Visit Clinical Briefing & Sterile Kit Checklist, Mid-Visit Add-On Service Requests, & Doctor Escalation / Lone-Worker SOS):**
    - **Database Schema Updates (`adminSchema.ts`, `admin_schema.py`, `models.py`):**
      - Extended `bookings` with `family_member_id` (nullable `VARCHAR(64)`), `addon_total_amount` (`DECIMAL(10,2) DEFAULT 0.00`), and `final_total_amount` (`DECIMAL(10,2)`).
      - Created `booking_kit_checks` (`booking_id`, `provider_id`, `item_key`, `item_label`, `is_confirmed`, `confirmed_at`; unique composite index on `(booking_id, item_key)`).
      - Created `booking_addon_requests` (`booking_id`, `requested_by_provider_id`, `service_id`, `service_name_snapshot`, `quantity`, `unit_price`, `total_price`, `clinical_reason`, `status` ENUM `PENDING_PATIENT`/`APPROVED`/`REJECTED`, `responded_at`, `created_at`).
      - Created `visit_escalations` (`booking_id`, `provider_id`, `escalation_type` ENUM `DOCTOR_CONSULT`/`LONE_WORKER_SOS`, `severity` ENUM `ROUTINE`/`URGENT`/`CRITICAL`, `vitals_snapshot_json`, `provider_note`, `latitude`, `longitude`, `status` ENUM `OPEN`/`ACKNOWLEDGED`/`RESOLVED`, `assigned_admin_or_doctor`, `resolved_at`, `created_at`).
    - **Express & FastAPI Endpoints (`visitSafetyService.ts`, `visit_safety_service.py`, `bookings.ts`, `bookings.py`):**
      - Briefing & Kit: `GET /api/provider/visits/:bookingId/briefing` (strictly member-scoped to `family_member_id` vs `patient_id` for allergies, medical conditions, prescriptions, next-of-kin contact, ordered services, and auto-seeded `booking_kit_checks`) and `PATCH /api/provider/visits/:bookingId/kit-checklist/:itemKey`.
      - Mid-Visit Add-Ons: `GET /api/provider/addons/catalog` (live DB catalog prices), `POST /api/provider/visits/:bookingId/addons`, `GET /api/provider/visits/:bookingId/addons`, `GET /api/patient/bookings/:bookingId/addons`, `POST /api/patient/bookings/:bookingId/addons/:addonId/respond` (atomic transaction recomputing `addon_total_amount` & `final_total_amount` and emitting `addon_requested` / `addon_responded` / `booking_status_updated`).
      - Clinical Escalation & Safety: `POST /api/provider/visits/:bookingId/escalate-doctor`, `POST /api/provider/visits/:bookingId/sos`, and `GET /api/provider/visits/:bookingId/escalations` (attaching latest vitals snapshot + GPS coordinates and notifying admins in real time via `visit_escalation_created` / `lone_worker_sos`).
    - **Frontend UI & Live Sync (`types/carex.ts`, `api/client.ts`, `CareXContext.tsx`, `ProviderActiveVisitView.tsx`, `PatientAddonsPanel.tsx`, `Screen4Tracking.tsx`, `Screen5ServiceStarted.tsx`):**
      - Upgraded `ProviderActiveVisitView.tsx` with the strictly member-scoped Pre-Visit Clinical Briefing card (high-contrast Allergies Alert banner, conditions chips, zoomable Rx preview modal, next-of-kin call button), persistent Sterile Kit Checklist + soft non-blocking reminder inside Start-Care OTP modal, Mid-Visit Add-On Request catalog modal + live bill summary, Duty Doctor Escalation modal, and 1-second press-and-hold Lone-Worker SOS trigger with browser GPS capture.
      - Added `PatientAddonsPanel.tsx` into `Screen4Tracking.tsx` and `Screen5ServiceStarted.tsx` so patients receive instant live add-on approval cards and updated bill totals.
14. **Provider Portal Phase 4 (Read-Only Post-Visit Audit Drawer, Earnings Wallet, Per-Visit Commission Ledger, & Payout Management):**
    - **Database Schema Updates (`adminSchema.ts`, `admin_schema.py`, `models.py`, `.env.example`, `config.ts`, `config.py`):**
      - Extended `provider_bank_accounts` with `bank_name`, `pan_number_masked`, `verification_status` (`NOT_ADDED`/`PENDING_REVIEW`/`VERIFIED`/`REJECTED`), `updated_at`, and nullable `account_number_masked`/`ifsc_code`/`pan_number` to support UPI-only setups alongside bank accounts.
      - Created `provider_ledger_entries` (`provider_id`, `booking_id`, `payout_request_id`, `entry_type` ENUM `VISIT_CREDIT`/`ADDON_CREDIT`/`PLATFORM_COMMISSION`/`TDS_DEDUCTION`/`PAYOUT_DEBIT`/`ADJUSTMENT`, `gross_amount`, `commission_rate_pct`, `net_amount`, `settlement_status` ENUM `PENDING`/`AVAILABLE`/`PAID`/`REVERSED`, `description`, `created_at`; idempotent unique key `(provider_id, booking_id, entry_type)`).
      - Created `provider_payout_requests` (`provider_id`, `amount`, `payout_method` ENUM `UPI`/`BANK_TRANSFER`, `destination_masked`, `status` ENUM `REQUESTED`/`PROCESSING`/`PAID`/`FAILED`/`REJECTED`, `utr_reference`, `failure_reason`, `requested_at`, `processed_at`).
      - Externalized `PLATFORM_COMMISSION_PCT` (default `15.0`) and `MIN_PAYOUT_AMOUNT` / `MIN_PAYOUT_AMOUNT_INR` (default `100.0`).
    - **Ledger Settlement & Express/FastAPI Parity (`providerEarningsService.ts`, `provider_earnings_service.py`, `bookingService.ts`, `booking_service.py`, `bookings.ts`, `bookings.py`, `catalog.ts`, `catalog.py`):**
      - Automatically runs `postVisitSettlementLedgerInConn` / `post_visit_settlement_ledger_in_conn` upon Check-Out OTP verification and dual-party completion, computing `Base + Approved Add-ons − Platform Commission = Net Payout` idempotently.
      - Mounted `GET /api/provider/visits`, `GET /api/provider/visits/:bookingId/audit` (strictly read-only + provider ownership enforced), `GET /api/provider/earnings/summary?range=7d|30d|90d`, `GET /api/provider/earnings/ledger?filter=all|visits|payouts`, `POST /api/provider/earnings/payout-request` (atomic `FOR UPDATE` balance check against live MySQL ledger & payout rows), and `GET`/`PUT /api/provider/bank-details`.
    - **Frontend UI (`ProviderVisitsView.tsx`, `ProviderVisitAuditDrawer.tsx`, `ProviderEarningsView.tsx`, `ProviderProfileSubViews.tsx`, `CareXContext.tsx`):**
      - `ProviderVisitsView.tsx` now displays net payout earned and patient rating stars on completed cards and opens the read-only `ProviderVisitAuditDrawer` for completed/cancelled visits without altering active visit workflows.
      - `ProviderEarningsView.tsx` provides the Wallet Hero card, Withdraw to Bank / UPI modal sheet, interactive `7D|30D|90D` earnings bar chart, bank/UPI status banner, and itemized transaction ledger linking directly to each visit's audit drawer.
      - `ProviderBankDetailsSubView` supports Bank Transfer, standalone UPI ID, optional TDS PAN (masked on server read), and verification status display.


## Visit vitals and procedures — 23 December 2026

- Migration 023_visit_vitals.sql retains the latest recorded_at per non-null booking_id (highest ID on ties), preserves independent readings, adds updated_at and uq_vitals_booking. Regenerated server/migrationManifest.ts and updated server/schemaChecks.ts. Pause legacy writers during migration as described in DEPLOYMENT_GUIDE.md.
- server/services/catalogService.ts and bookingService.ts used to insert independent rows. Both now call visitVitalsStore.ts within the existing authorized booking transaction. The saved row has a stable ID and database timestamps. dispatchService.ts exposes the current row, and vitals_updated refreshes patient history.
- PatientProfileFullscreenView.tsx and utils/vitalsHistory.ts use one ordered list for cards and chart. Latest Visit Vitals excludes note-only and unlinked readings. VisitDetailsModal.tsx disables Save during autosave as well as manual writes.
- invoice.ts derives lines from booked catalog services. The old chart rendered raw booking_items with no edit action. Screen5ServiceStarted.tsx expected title-case states and defaulted the category to injections. Dual confirmation did not advance line states. ProcedureChecklist.tsx now shares the authorized item PATCH across the chart and ProviderActiveVisitView.tsx. bookingService.ts writes lowercase states and completes open items at dual confirmation. procedureItems.ts distinguishes automatic closure from provider confirmation and handles older completed summaries on read. providerEarningsService.ts, ProviderVisitAuditDrawer.tsx and types/carex.ts expose booked titles and closure source.
- Verified on local MySQL (18 rows to 6, exact retained IDs checked), disposable MariaDB (scripts/provider-visit-check.mjs migration ties, NULLs, unique index, repeated API saves, patient reads, checklist and dual confirmation), server/tests/visitVitals.test.mjs, e2e/provider-dom.mjs and the other five DOM suites. 58 tests passed, TypeScript, build, smoke and 267-route parity passed. No hosted migration or deployment.

## hPanel staging migration automation — 23 December 2026

server.js honors AUTO_MIGRATE=true before loading Express. scripts/migrate.mjs --automatic requires staging, an explicit matching account and target, a valid production runtime configuration and an initialized, compatible migration history. The existing named lock serializes changes. scripts/release-check.ts verifies schema probes, digests and the unique booking index. package.json exposes db:verify. Manual migration and initialization remain separate. See DEPLOYMENT_GUIDE.md and .env.example for settings. The private deploy/hpanel/.env opts into staging and requires actual test credentials and target in hPanel.

Verified migration 022 to 023 and a second zero-pending startup with HTTP readiness on disposable MariaDB. Invalid credentials and a missing unique index blocked startup. server/tests/autoMigration.test.mjs covers account, target, environment and initialization guards. No hosted changes.
