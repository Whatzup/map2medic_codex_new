# Map2Medic — Web Admin Module Development Plan

**Target Platform:** Desktop Web Portal (React + TypeScript + Tailwind CSS)  
**Backend Stack:** Node.js + Express + mysql2 + MySQL  
**Scope:** End-to-end design and phased roadmap for building the Admin role from the ground up, integrated cleanly with existing **Patient** and **Provider** roles.

---

## 1. Core Functional Modules & Features

### A. User, Staff & Role Management (RBAC)
- **Internal Admin Sub-Roles:** Granular role-based access control rather than a single monolithic admin account:
  - `super_admin`: Full platform access, staff creation, system configuration, maker-checker approvals, and audit log exports.
  - `clinical_verifier`: Provider KYC, license/board registration inspection, prescription (Rx) safety verification, and post-visit vitals/notes QA.
  - `dispatch_ops`: Live visit oversight, geospatial map dispatch, manual provider reassignment, SLA escalation, and cancellation overrides.
  - `finance_admin`: Transaction reconciliation, bank/PAN verification, refund approvals, commission overrides, cash-limit enforcement, and provider payout settlements.
  - `support_agent`: Read-only visit/user inspection, masked call log inspection, feedback triage, and support ticket resolution.
- **Patient Directory & Account Controls:** Search/filter patients by phone, UID, or city; view booking history, linked family beneficiaries, uploaded prescriptions, and consent logs; suspend/reactivate accounts for policy or payment abuse.
- **Provider Roster Management:** Toggle provider active/suspended states, manage approved service zones, inspect kit inventory/schedules, and configure per-provider commission tiers.

### B. Provider Verification, Payout KYC & Clinical Onboarding
- **Multi-Stage KYC Pipeline:** Structured verification workflow (`unverified` → `pending_review` → `under_review` → `approved` / `rejected` / `reupload_required`).
- **Split-Pane Document Inspector:** Review Nursing Council / Medical Registration certificates, government IDs, malpractice insurance, and background verification documents with high-res zoom, expiry-date tagging, and standardized rejection reasons.
- **Provider Bank/UPI & PAN KYC:** Verify provider PAN card, bank account/IFSC or UPI ID, and automated penny-drop status before enabling payout eligibility.
- **Skill-Gated Service Authorization:** Restrict which clinical procedures a provider can accept (e.g., IV Drips, Injections, Wound Dressing, Pediatric Care) until corresponding credentials are verified.
- **Credential Expiry Monitoring:** Automated alerts 30/15/7 days before license expiration, with automatic dispatch suspension upon expiry.

### C. Live Operations, Geospatial Dispatch & Clinical Safety Oversight
- **Live Dispatch War Room (Grid + Geospatial Map):** Real-time monitoring of active bookings across `requested`, `searching`, `accepted`, `enroute`, `arrived`, and `in_progress` states alongside an interactive map displaying active bookings, online/idle vs. en-route providers, and zone boundaries.
- **Manual Intervention & Course-Pack Controls:** Reassign stuck or declined manual-selection bookings, force-trigger fallback auto-dispatch, execute audited `admin_override` status transitions, and manage **3-Visit Course-Pack** lifecycles (reschedule remaining sessions, swap clinician mid-pack, or process pro-rata cancellations).
- **Live SOS / Panic Button Escalation:** High-priority alert drawer with audio notification, last-known GPS coordinates, emergency contact triggers, and mandatory incident resolution workflow for field safety or acute medical emergencies.
- **Pre-Visit Rx & Post-Visit Clinical QA:** Inspect patient-uploaded Rx attachments prior to visit start, and audit post-visit vitals, clinical procedure notes, and biomedical waste/consumable logs before clearing high-risk visits.
- **Masked PSTN Call Log Inspector:** Inspect masked call durations, connection statuses, and bridge failures to resolve unreachable-party disputes without exposing personal phone numbers.
- **Zone & Slot Capacity Management:** Configure `service_zones`, `booking_time_slots`, partner hospitals/labs, and emergency/off-hours surcharges.

### D. Catalog, Pricing, Course Packs & Promotions
- **Clinical Catalog CRUD:** Manage service categories, procedures, durations, required skills, and consumable checklists.
- **Pricing & Course Packs:** Configure base rates, convenience fees, multi-session course-pack discounts, and zone-specific pricing overrides (`pricing_rules`).
- **Promo Codes & B2B Partner Referrals:** Manage discount coupons (flat/percentage, usage caps, expiry, first-visit rules) and partner hospital/lab referral billing agreements.

### E. Billing, Refunds, Cash Reconciliation & Provider Payouts
- **Payment Reconciliation & GST Invoicing:** Monitor Razorpay/PayU/Pay-on-Visit transactions, cryptographic signature verification status, webhook logs, and automated GST tax invoices / refund credit notes.
- **Pay-on-Visit (PoV) Cash Ledger & Credit Caps:** Track cash/direct-UPI collections owed to the platform by providers; automatically pause dispatch when a provider's unremitted commission breaches their configured credit limit.
- **Refund Management:** Structured workflow to initiate and track full, partial, or course-pack pro-rata gateway refunds linked to cancelled or disputed bookings.
- **Provider Earning Ledger & Maker-Checker Payout Batches:** Inspect completed visit earnings (`provider_earning_ledger`), platform commissions, penalties/bonuses, and TDS (`194J`/`194C`) deductions; generate weekly/bi-weekly payout batches requiring two-step **Maker-Checker approval** (`finance_admin` → `super_admin`) above threshold limits, with UTR/settlement references and GSTR/TDS exports.

### F. Quality, Feedback & Incident Escalations
- **Feedback & Ratings Moderation:** Filter `visit_reviews` and `app_feedback` by role, star rating, and date; flag low-rated visits (<3 stars) for clinical QA follow-up.
- **Incident & Escalation Desk:** Manage patient no-shows, provider late cancellations, needle-stick/bio-waste incidents, mid-visit clinical safety alerts, and SLA breach tickets.

### G. System Configuration, Analytics & Compliance Audit Logs
- **Platform Settings & Feature Flags:** Manage dispatch acceptance timeouts, PoV cash caps, surge rules, and SMS/WhatsApp/Push notification templates dynamically via UI without code deployments.
- **Operational & Financial KPIs:** Booking conversion funnel, dispatch-to-acceptance latency (P50/P95), provider utilization by zone, cancellation rates, GMV vs. net platform revenue, and repeat-patient cohorts.
- **Immutable Audit Trail:** Append-only logging of every admin write operation and sensitive PHI read (viewing prescriptions, vitals, lab reports, or patient records) with before/after JSON snapshots.

---

## 2. Database & API Considerations

### A. New Tables & Schema Extensions (MySQL)

1. **`users` & Staff RBAC / Security Extensions**
   - Extend `users`:
     - `admin_role` ENUM (`super_admin`, `clinical_verifier`, `dispatch_ops`, `finance_admin`, `support_agent`) — nullable for non-admins
     - `account_status` ENUM (`active`, `suspended`, `deactivated`) DEFAULT `'active'`
     - `totp_secret` (`VARCHAR(64)`), `is_2fa_enabled` (`BOOLEAN` DEFAULT `FALSE`)
     - `suspended_reason` (`TEXT`), `suspended_at` (`DATETIME`), `last_login_at` (`DATETIME`)
   - New table **`admin_permissions`**:
     - `id`, `role_name`, `resource` (e.g., `providers`, `bookings`, `payouts`, `phi`, `system_configs`), `action` (`read`, `write`, `approve`, `override`), `created_at`

2. **Provider Verification & Payout KYC (`providers`, `provider_documents`, `provider_bank_accounts`)**
   - Extend `providers`:
     - `verification_status` ENUM (`unverified`, `pending_review`, `under_review`, `approved`, `rejected`, `suspended`)
     - `verified_by` (FK → `users.id`), `verified_at` (`DATETIME`), `rejection_reason` (`TEXT`)
     - `license_expires_at` (`DATE`), `commission_rate_pct` (`DECIMAL(5,2)`), `cash_credit_limit_paise` (`BIGINT`)
   - Extend `provider_documents`:
     - `document_expiry_date` (`DATE`), `reviewed_by` (FK → `users.id`), `reviewed_at` (`DATETIME`), `review_notes` (`TEXT`)
   - New table **`provider_bank_accounts`**:
     - `id`, `provider_id` (FK → `providers.id`), `account_holder_name`, `account_number_masked`, `account_number_encrypted`, `ifsc_code`, `upi_id`, `pan_number`, `penny_drop_status` (`pending`, `verified`, `failed`), `verified_by`, `verified_at`, `created_at`
   - New table **`provider_verification_logs`**:
     - `id`, `provider_id`, `document_id` (nullable), `previous_status`, `new_status`, `actor_user_id`, `notes`, `created_at`

3. **Immutable Compliance & Audit Logs**
   - New table **`admin_audit_logs`**:
     - `id` (PK), `actor_user_id` (FK → `users.id`), `actor_role` (`VARCHAR`)
     - `action` (`VARCHAR`, e.g., `PROVIDER_APPROVED`, `BOOKING_REASSIGNED`, `PAYOUT_SETTLED`, `PATIENT_RX_VIEWED`, `SOS_RESOLVED`)
     - `target_type` (`VARCHAR`: `booking`, `provider`, `patient`, `payout`, `service_pricing`, `system_config`)
     - `target_id` (`VARCHAR`)
     - `before_state` (`JSON`), `after_state` (`JSON`), `reason` (`TEXT`)
     - `ip_address` (`VARCHAR(45)`), `user_agent` (`VARCHAR(255)`), `created_at` (`DATETIME`)
     - Composite indexes on `(target_type, target_id)` and `(actor_user_id, created_at)`

4. **Refunds, Provider Wallet Ledger & Payout Batches**
   - New table **`refund_requests`**:
     - `id`, `booking_id`, `payment_transaction_id`, `amount_paise`, `refund_type` (`full`, `partial`, `course_pack_prorata`), `reason`, `status` (`requested`, `approved`, `processed`, `failed`), `gateway_refund_id`, `requested_by`, `approved_by`, `processed_by`, `created_at`, `processed_at`
   - New table **`provider_wallet_ledger`**:
     - `id`, `provider_id`, `booking_id` (nullable), `entry_type` (`online_earning`, `pov_commission_due`, `cash_settlement_received`, `penalty`, `bonus`, `payout_debit`), `amount_paise`, `running_balance_paise`, `notes`, `created_at`
   - Extend `payouts`:
     - `batch_id` (`VARCHAR`), `maker_user_id` (FK → `users.id`), `checker_user_id` (FK → `users.id`), `approved_at` (`DATETIME`), `settlement_reference` (`VARCHAR`), `tds_deducted_paise` (`BIGINT`), `failure_reason` (`TEXT`)

5. **Support, SOS Incidents, Promotions & System Configs**
   - New table **`support_tickets`**:
     - `id`, `booking_id` (nullable), `reporter_user_id`, `reporter_role`, `category` (`sos_emergency`, `clinical_safety`, `payment`, `provider_no_show`, `biowaste_incident`, `app_bug`), `priority` (`low`, `medium`, `high`, `critical`), `status` (`open`, `investigating`, `resolved`, `closed`), `gps_lat`, `gps_lng`, `assigned_admin_id`, `resolution_notes`, `created_at`, `resolved_at`
   - New table **`promo_codes`**:
     - `id`, `code` (`VARCHAR(32)` UNIQUE), `discount_type` (`flat`, `percentage`), `discount_value`, `max_discount_paise`, `min_order_paise`, `usage_limit`, `used_count`, `valid_from`, `valid_until`, `is_active`
   - New table **`system_configs`**:
     - `config_key` (PK), `config_value` (`JSON`), `description`, `updated_by`, `updated_at`

### B. Middleware, Security & Performance Guardrails (Express)

- **Hardened Admin Auth & 2FA Middleware:**
  - Require verified TOTP 2FA tokens on login for all `admin_role` accounts, short-lived access tokens (15–30 min) with refresh rotation, and optional IP allowlist middleware for `super_admin` and `finance_admin` routes.
  - Enforce granular Express authorization middleware per route:
    - `Depends(require_admin_role(["super_admin", "dispatch_ops"]))`
    - `Depends(require_permission("payouts:approve"))`
- **Maker-Checker Enforcement:**
  - Enforce `maker_user_id != checker_user_id` at the service/database level for high-value payout batches and manual commission overrides.
- **Atomic Audit Logging:**
  - Wrap all admin write endpoints and sensitive PHI read endpoints (Rx downloads, post-visit vitals, lab reports, patient profiles) in an audit helper that writes to `admin_audit_logs` within the same DB transaction.
- **Server-Side Pagination & Projections:**
  - All list endpoints must enforce `page`, `limit` (capped at `100`), `sort_by`, `sort_dir`, and explicit query filters—eliminating full-table loads into frontend React state.
- **Dispatch Enforcement Gate:**
  - Ensure `dispatch_service` strictly filters `providers.verification_status == 'approved'`, `users.account_status == 'active'`, and unremitted PoV cash balance `< cash_credit_limit_paise`.

### C. Core `/api/admin/*` API Endpoints

| Domain | Endpoints |
| :--- | :--- |
| **Auth, Overview & SOS** | `POST /api/admin/auth/2fa/verify`, `GET /api/admin/overview/metrics`, `GET /api/admin/overview/sos-alerts` |
| **Users & Staff RBAC** | `GET /api/admin/users`, `PATCH /api/admin/users/{id}/status`, `GET/POST/PATCH /api/admin/staff` |
| **Provider Verification** | `GET /api/admin/providers/verification-queue`, `POST /api/admin/providers/{id}/verify`, `PATCH /api/admin/providers/{id}/documents/{doc_id}`, `POST /api/admin/providers/{id}/verify-bank` |
| **Bookings, Map & Dispatch** | `GET /api/admin/bookings`, `GET /api/admin/dispatch/live-map`, `GET /api/admin/bookings/{id}/timeline`, `POST /api/admin/bookings/{id}/reassign`, `POST /api/admin/bookings/{id}/course-pack/adjust`, `PATCH /api/admin/bookings/{id}/override-status` |
| **Catalog, Zones & Promos** | `GET/POST/PATCH/DELETE /api/admin/catalog/services`, `GET/POST/PATCH /api/admin/catalog/zones`, `GET/POST/PATCH /api/admin/catalog/pricing-rules`, `GET/POST/PATCH /api/admin/promos` |
| **Finance & Payouts** | `GET /api/admin/finance/transactions`, `POST /api/admin/finance/refunds`, `GET /api/admin/finance/pov-ledger`, `GET/POST /api/admin/finance/payouts/batches`, `POST /api/admin/finance/payouts/batches/{id}/approve` |
| **Quality, Calls & Tickets** | `GET /api/admin/feedback`, `GET /api/admin/bookings/{id}/call-logs`, `GET/POST/PATCH /api/admin/tickets` |
| **Config, Logs & Reports** | `GET/PATCH /api/admin/system-configs`, `GET /api/admin/audit-logs`, `GET /api/admin/analytics/summary`, `GET /api/admin/analytics/export` |

---

## 3. Key UI/UX Screens (Desktop Web Portal)

Design the Admin portal as a **desktop-first operational console** with a persistent collapsible left sidebar, top global search bar, persistent SOS emergency alert banner, dense multi-column data tables, and slide-over inspector drawers—isolated cleanly from the mobile-first Patient/Provider layout.

1. **Executive Command Center (Dashboard)**
   - **KPI Strip:** Live Active Visits, Stuck/Unassigned Visits (>3 min SLA alert), Pending Provider Verifications, Today's GMV, Open SOS / Critical Incidents.
   - **Zone Supply/Demand Overview:** Active bookings vs. available online providers per service zone.
   - **Action-Required Queue:** Prioritized cards linking directly to SLA-breaching bookings, expiring licenses, PoV credit limit locks, and low-rating alerts.

2. **Live Operations & Geospatial Dispatch War Room**
   - **Split/Toggle View (Data Grid + Live Ops Map):** Filterable tabs (*Needs Attention*, *Active In-Field*, *Course Packs*, *Completed*, *Cancelled/Disputed*) alongside a live map of active visits and online clinicians.
   - **Visit Inspector Slide-Over Drawer:** Chronological `booking_status_history`, OTP status, masked call log history, inline pre-visit Rx & post-visit vitals viewer, course-pack session manager, and guarded actions (*Reassign Specialist*, *Override Status*, *Cancel & Pro-Rata Refund*).

3. **Provider Onboarding & KYC Workbench**
   - **Split-Pane Reviewer:** Left queue of pending clinicians; right pane with zoomable clinical license/ID preview, registration number/expiry tagging, Bank/UPI & PAN penny-drop verification panel, and *Approve / Request Re-upload / Reject* actions.

4. **User Directory (Patients, Providers & Admin Staff)**
   - Searchable tabular directories with account/verification status badges and a **User 360° Drawer** (visit history, PoV cash wallet balance, Rx records, suspend/reactivate modal).
   - Dedicated **Staff & Permissions** matrix for assigning `admin_role` access and enforcing 2FA.

5. **Finance, PoV Ledger & Maker-Checker Payouts Console**
   - **Transactions & GST Invoices Ledger:** Filter by gateway, PoV cash vs. online, and verification status, with one-click refund/credit-note initiation.
   - **PoV Cash Reconciliation Tab:** Track clinicians approaching cash collection caps and record cash/UPI settlements.
   - **Payout Batch Builder:** Date-range selector showing per-provider completed visits, gross earnings, commission %, TDS (`194J`/`194C`), and net payout, with dual-step Maker-Checker approval and NEFT/GSTR export.

6. **Service Catalog, Pricing, Zones & Promos Manager**
   - Tabular inline price/duration editing, 3-visit pack configuration, required skill/consumable mapping, service zone toggles, and promo code manager.

7. **Analytics, Feedback, System Config & Audit Viewer**
   - **Analytics Workspace:** Interactive charts for booking volume, P95 dispatch latency, cancellation breakdown, and revenue margins.
   - **Feedback & SOS/Incident Desk:** Triage low visit ratings and high-priority clinical/SOS tickets.
   - **System Configs & Notification Templates:** UI controls for dispatch timers, surge rules, and message templates.
   - **Audit Log Inspector:** Filter by actor, action type, or entity ID with expandable JSON `before_state` / `after_state` diff viewer and CSV export.

---

## 4. Phased Implementation Roadmap

### Phase 1: MVP — Security, Provider KYC & Core Operations (Weeks 1–3)
**Objective:** Establish a 2FA-secured, RBAC-protected desktop web shell and enable compliant provider verification (clinical + bank/PAN) and live booking oversight.

- **Backend:**
  - Implement Admin JWT + TOTP 2FA verification, `require_admin_role` dependencies, and the `admin_audit_logs` table/helper for all admin mutations and PHI reads.
  - Add `verification_status`, `account_status`, and `provider_bank_accounts` (PAN/bank/penny-drop); block unverified/suspended providers from dispatch queries.
  - Replace client-side data dumps with paginated `/api/admin/providers`, `/api/admin/bookings`, `/api/admin/users`, and `/api/admin/catalog` endpoints.
- **Frontend (Web Portal):**
  - Build dedicated desktop `AdminLayout` (left sidebar + top search + wide tables) separate from the mobile Patient/Provider shell.
  - Ship **Provider Verification Workbench** (split-pane document viewer + Bank/PAN KYC + approve/reject with reason).
  - Ship **Live Bookings Table + Visit Inspector Drawer** (timeline, Rx check, post-visit notes view, manual reassign, cancel).
  - Ship **Catalog & Pricing Manager**.

### Phase 2: Core Operations — Finance, Map Dispatch & Escalations (Weeks 4–7)
**Objective:** Empower operations, support, and finance teams to run daily field, cash-collection, and settlement workflows end-to-end.

- **Backend:**
  - Implement `refund_requests` (full, partial, and 3-visit course-pack pro-rata) integrated with Razorpay/PayU refund APIs and GST credit notes.
  - Build `provider_wallet_ledger` to enforce Pay-on-Visit (PoV) cash commission limits in the dispatch engine.
  - Build `payouts` batch generation, TDS calculation, and settlement reference tracking.
  - Implement `support_tickets` (including SOS emergency escalation), `promo_codes`, masked call log endpoints, granular `admin_permissions`, and WebSocket live booking updates.
- **Frontend:**
  - Ship **Finance, PoV Ledger & Payouts Console** (transaction ledger, refund modal, cash settlement tracker, payout batch manager).
  - Ship **Geospatial Live Ops Map** inside the Visit Control Desk + Course-Pack session adjuster.
  - Ship **SOS / Support & Escalation Desk** linked to **Feedback & Ratings Moderation** and **Call Log Inspector**.
  - Ship **Patient Directory**, **Provider Roster Controls**, **Promo Manager**, and **Staff RBAC Management** screens.

### Phase 3: Advanced Governance, Automation & Compliance (Weeks 8–12)
**Objective:** Introduce Maker-Checker financial controls, proactive SLA automation, dynamic system configs, and audit-ready Indian healthcare/tax reporting.

- **Backend & Background Workers:**
  - Enforce **Maker-Checker dual approval** on high-value payout batches and commission overrides.
  - Build `system_configs` API for dynamic dispatch timers, PoV limits, and notification templates.
  - Scheduled workers (APScheduler/Celery):
    - Auto-flag expiring provider licenses (30/15/7 days) and auto-suspend upon expiry.
    - Auto-escalate bookings stuck in `searching` (>3 mins) or `arrived` without OTP start (>15 mins) into `support_tickets` / admin alerts.
    - Daily automated payment gateway and GST/TDS reconciliation job.
  - Pre-aggregated analytics endpoints for cohort retention, zone supply-demand heatmaps, and clinician SLA scorecards.
- **Frontend:**
  - Ship **Executive Analytics Dashboard** (funnel conversion, P95 dispatch latency, zone heatmaps, revenue margins).
  - Ship **Platform Settings, Feature Flags & Notification Templates UI**.
  - Ship **Audit Log JSON Diff Viewer** and **GSTR-1 / TDS Compliance Export Center**.