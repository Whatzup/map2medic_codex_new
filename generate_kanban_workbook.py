"""Generate the Map2Medic Codebase Audit & Kanban Board Excel workbook.

Produces ``Map2Medic_Kanban_Tasks.xlsx`` (and copies it to
``frontend/public/downloads/Map2Medic_Kanban_Tasks.xlsx``) with three sheets:
  1. Kanban Summary          (dynamic COUNTIF/COUNTIFS/SUMIFS KPIs)
  2. Kanban Tasks & Subtasks (12-column evidence-based audit backlog)
  3. Kanban Board View       (4-column visual Kanban board by status)

Supports both ``openpyxl`` (if installed) and a zero-dependency OOXML writer
that reuses the exact workbook styles/theme when ``openpyxl`` is unavailable.
"""

from __future__ import annotations

import csv
import math
import os
import shutil
import tempfile
import zipfile
from pathlib import Path
from typing import Dict, List, Tuple
from xml.sax.saxutils import escape

try:
    import openpyxl  # type: ignore
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side  # type: ignore
    from openpyxl.utils import get_column_letter  # type: ignore
    HAS_OPENPYXL = True
except ImportError:
    HAS_OPENPYXL = False

COLUMNS: List[str] = [
    "Task ID",
    "Epic / Module",
    "Item Type",
    "Task / Subtask Title",
    "Technical Description & Acceptance Criteria",
    "Status",
    "Scope",
    "Priority",
    "File / Code References",
    "Assignee",
    "Est. Hours",
    "Notes / Blockers",
]

# Strictly evidence-based audit items verified against server/, server.ts, frontend/src/, and Hostinger prod (Dec 2026)
KANBAN_ITEMS: List[Tuple[str, str, str, str, str, str, str, str, str, str, float, str]] = [
    # -------------------------------------------------------------------------
    # EPIC 1: Architecture, Environment & Full-Stack Core
    # -------------------------------------------------------------------------
    (
        "TASK-01",
        "Architecture, Environment & Full-Stack Core",
        "Task",
        "Strict Frontend/Backend Separation & Unified Dev/Prod Server",
        "Maintain clean separation between React/Vite (frontend/) and backend API layer (server.ts + server/*), with zero duplicate TSX files in frontend/src/components/. AC: Root serves unified Express + Vite middleware on :3000 in dev and standalone CJS bundle in prod.",
        "Done",
        "Full-Stack",
        "High",
        "package.json; server.ts; server.js; server/*; frontend/vite.config.ts; frontend/src/components/flow/*",
        "Platform Team",
        6.0,
        "Verified complete: unified Node.js Express + Vite middleware runner works cleanly in AI Studio & Hostinger prod; 13 legacy TSX duplicates removed.",
    ),
    (
        "TASK-01.1",
        "Architecture, Environment & Full-Stack Core",
        "Subtask",
        "Verify modular codebase isolation (frontend/ vs server/)",
        "All React UI resides in frontend/src/ and all API/MySQL/WS handlers reside cleanly in server.ts + server/{routes,services}/. AC: Clean separation of UI and backend runtime layers.",
        "Done",
        "Full-Stack",
        "High",
        "package.json; server.ts; server/*; frontend/package.json",
        "Platform Team",
        1.0,
        "Verified clean modular separation across frontend/ and server/ (legacy backend/ preserved for reference & pytest suite).",
    ),
    (
        "TASK-01.2",
        "Architecture, Environment & Full-Stack Core",
        "Subtask",
        "Unified Express (:3000/:8001) + Vite middleware runner",
        "server.ts launches Express + WebSocket upgrade server + Vite middlewares on port 3000 in dev and serves compiled frontend/dist in production via server.js -> dist-server/server.cjs. AC: Single npm run dev / npm start launches full stack cleanly.",
        "Done",
        "QA / DevOps",
        "High",
        "package.json; server.ts; server.js; frontend/vite.config.ts",
        "Platform Team",
        1.0,
        "Verified live on port 3000 (AI Studio) and port 8001 (Hostinger Express production).",
    ),
    (
        "TASK-01.3",
        "Architecture, Environment & Full-Stack Core",
        "Subtask",
        "Remove 13 unused legacy duplicate components in frontend/src/components/",
        "Eliminate orphaned root-level TSX files duplicating frontend/src/components/flow/*.tsx. AC: Only active flow/ views and shared chrome exist; tsc --noEmit passes.",
        "Done",
        "Frontend",
        "Medium",
        "frontend/src/components/flow/*; frontend/src/components/views/*; frontend/src/components/modals/*; frontend/src/components/onboarding/*",
        "Frontend Lead",
        4.0,
        "Verified removed: frontend/src/components/ holds only HeaderChrome + flow/views/modals/onboarding/admin/charts subdirectories.",
    ),
    (
        "TASK-02",
        "Architecture, Environment & Full-Stack Core",
        "Task",
        "Explicit DB-Down Error States (HTTP 503) & Health Diagnostics",
        "Ensure all backend DB failures surface explicit HTTP 503 Service Unavailable responses and the frontend renders an explicit DB-down retry banner rather than serving mock data. AC: Zero silent exception swallowing and zero mock catalog fallbacks.",
        "Done",
        "Full-Stack",
        "Critical",
        "server.ts; server/routes/workspace.ts; server/services/catalogService.ts; frontend/src/context/CareXContext.tsx",
        "Backend Lead",
        10.0,
        "Verified complete across TASK-02.1 through TASK-02.4: global 503 middleware, SELECT 1 /api/db-status & /api/health, and explicit UI retry banner.",
    ),
    (
        "TASK-02.1",
        "Architecture, Environment & Full-Stack Core",
        "Subtask",
        "Add global server HTTP 503 handler for MySQL errors",
        "Register global error middleware in server.ts catching isMysqlDisconnectError(err) and returning HTTP 503 JSON with retry metadata across all /api/* routes. AC: Simulated DB disconnect yields HTTP 503 consistently.",
        "Done",
        "Backend",
        "Critical",
        "server.ts (lines 117-124); server/db.ts",
        "Backend Lead",
        2.5,
        "Verified complete: server.ts central Express error middleware catches MySQL disconnect/connection errors and returns HTTP 503.",
    ),
    (
        "TASK-02.2",
        "Architecture, Environment & Full-Stack Core",
        "Subtask",
        "Fix hardcoded GET /api/db-status and stub POST /api/admin/clean-db",
        "/api/db-status runs SELECT 1 (503 on failure) and /api/admin/clean-db executes guarded reset in non-prod or returns 403 in production. AC: Accurate DB diagnostics and guarded reset.",
        "Done",
        "Backend",
        "High",
        "server/routes/workspace.ts; server/services/catalogService.ts",
        "Backend Lead",
        2.5,
        "Verified complete in server/routes/workspace.ts.",
    ),
    (
        "TASK-02.3",
        "Architecture, Environment & Full-Stack Core",
        "Subtask",
        "Remove silent exception fallbacks in catalogService",
        "getAllCategories, getAllCareDurations, getAllServices, getAllProviders, insertService, updateServiceRate, and deleteService propagate MySQL failures cleanly as HTTP 503. AC: Zero silent mock array returns.",
        "Done",
        "Backend",
        "Critical",
        "server/services/catalogService.ts; server/routes/catalog.ts",
        "Backend Lead",
        2.5,
        "Verified complete: MySQL failures propagate to HTTP 503 error handlers.",
    ),
    (
        "TASK-02.4",
        "Architecture, Environment & Full-Stack Core",
        "Subtask",
        "Remove frontend mock catalog/provider fallbacks in CareXContext.tsx",
        "CareXContext initializes with EMPTY_PATIENT and empty arrays, fetches via frontend/src/api/client.ts, and displays explicit DB-unavailable retry UI on HTTP 503. AC: Zero mock data fallbacks.",
        "Done",
        "Frontend",
        "Critical",
        "frontend/src/context/CareXContext.tsx; frontend/src/api/client.ts",
        "Frontend Lead",
        2.5,
        "Verified complete: zero mock fallbacks in CareXContext.",
    ),

    # -------------------------------------------------------------------------
    # EPIC 2: Database Layer, 3NF Schema & Live MySQL Migration
    # -------------------------------------------------------------------------
    (
        "TASK-03",
        "Database Layer, 3NF Schema & Live MySQL Migration",
        "Task",
        "Hostinger MySQL Connection Pool & Async Dispatch Sweeper",
        "Maintain async mysql2 connection pooling and periodic dispatch timeout cleanup in server.ts. AC: Pool handles concurrent requests and sweeps expired 20s dispatch offers.",
        "Done",
        "Database",
        "High",
        "server/db.ts; server/config.ts; server.ts",
        "Backend Lead",
        4.0,
        "Verified running live against Hostinger MySQL (srv2108.hstgr.io) with 2 warm connections.",
    ),
    (
        "TASK-03.1",
        "Database Layer, 3NF Schema & Live MySQL Migration",
        "Subtask",
        "MySQL connection pool & transactional context helper",
        "Implemented mysql2/promise pool with warmup, keepAlive, transaction() commit/rollback helper, and query helpers in server/db.ts. AC: Atomic FOR UPDATE locks commit cleanly.",
        "Done",
        "Database",
        "High",
        "server/db.ts",
        "Backend Lead",
        2.0,
        "Operational against Hostinger MySQL in production.",
    ),
    (
        "TASK-03.2",
        "Database Layer, 3NF Schema & Live MySQL Migration",
        "Subtask",
        "Background 2-second dispatch expiration sweeper",
        "server.ts runs a 2s interval worker invoking dispatchService.processExpiredDispatches with overlap guard. AC: Expired 20s offers auto-advance even without client polling.",
        "Done",
        "Backend",
        "High",
        "server.ts; server/services/dispatchService.ts",
        "Backend Lead",
        2.0,
        "Active in server.ts background worker loop.",
    ),
    (
        "TASK-04",
        "Database Layer, 3NF Schema & Live MySQL Migration",
        "Task",
        "Eliminate In-Memory Fallback Stores & Reconcile 3NF Schema Drift",
        "Persist all application entities in MySQL tables and align schema.sql / adminSchema.ts / services 1:1 with runtime queries. AC: Zero volatile in-memory persistence across restarts.",
        "Done",
        "Database",
        "Critical",
        "backend/schema.sql; server/services/adminSchema.ts; server/services/catalogService.ts; server/services/authService.ts",
        "Database Engineer",
        14.0,
        "Verified complete: all 54+ core tables + admin RBAC/audit tables run cleanly on live Hostinger MySQL; zero in-memory fallback dicts.",
    ),
    (
        "TASK-04.1",
        "Database Layer, 3NF Schema & Live MySQL Migration",
        "Subtask",
        "Reconcile schema.sql, ORM models & adminSchema with live MySQL tables",
        "Align schema definitions 1:1 with live MySQL 3NF tables and ensure Admin tables auto-initialize cleanly via adminSchema.ts. AC: Single authoritative MySQL schema.",
        "Done",
        "Database",
        "High",
        "backend/schema.sql; backend/src/models.py; server/services/adminSchema.ts",
        "Database Engineer",
        4.0,
        "Verified complete across live Hostinger MySQL.",
    ),
    (
        "TASK-04.2",
        "Database Layer, 3NF Schema & Live MySQL Migration",
        "Subtask",
        "Remove _FALLBACK_ADDRESSES & silent catches in authService",
        "Persist saved patient addresses strictly in MySQL user_addresses and surface 503 on DB error. AC: Addresses survive server restarts.",
        "Done",
        "Backend",
        "High",
        "server/services/authService.ts",
        "Backend Lead",
        2.5,
        "Verified complete: direct MySQL user_addresses CRUD.",
    ),
    (
        "TASK-04.3",
        "Database Layer, 3NF Schema & Live MySQL Migration",
        "Subtask",
        "Migrate 9 in-memory workspace stores to MySQL tables",
        "Persist cart_items, app_config, reviews, prescriptions, patient_vitals_history, provider_schedules, payouts, care_messages, and notifications directly in MySQL. AC: All workspace endpoints survive server restarts.",
        "Done",
        "Database",
        "Critical",
        "server/services/catalogService.ts; server/routes/workspace.ts",
        "Backend Lead",
        5.5,
        "Verified complete: zero volatile fallback dicts remain.",
    ),
    (
        "TASK-04.4",
        "Database Layer, 3NF Schema & Live MySQL Migration",
        "Subtask",
        "Replace hardcoded prov-priya / prov-amit ratings with reviews SQL query",
        "Compute AVG(rating) and COUNT(*) dynamically from reviews table in catalogService and dispatchService. AC: Live patient ratings displayed accurately.",
        "Done",
        "Database",
        "Low",
        "server/services/catalogService.ts; server/services/dispatchService.ts",
        "Database Engineer",
        2.0,
        "Verified complete: aggregates ROUND(AVG(r.rating), 2) and COUNT(r.id) from reviews.",
    ),
    (
        "TASK-21",
        "Database Layer, 3NF Schema & Live MySQL Migration",
        "Task",
        "MySQL Pool Disconnect Resilience & Query Retry Hardening",
        "Eliminate transient MySQL disconnect/timeout drops in long-lived worker pools via keepAlive, error detection helpers, and health checks. AC: Reliable MySQL connections in production.",
        "Done",
        "Backend",
        "Critical",
        "server/db.ts; server.ts",
        "Backend Lead",
        4.0,
        "Verified live on Hostinger MySQL with enableKeepAlive, isMysqlDisconnectError(), and HTTP 503 handling.",
    ),

    # -------------------------------------------------------------------------
    # EPIC 3: Authentication, Security, JWT & Role-Based Access Control
    # -------------------------------------------------------------------------
    (
        "TASK-05",
        "Authentication, Security, JWT & Role-Based Access Control",
        "Task",
        "User Signup, Password Login & OTP Verification Hardening",
        "Deliver end-to-end authentication across AuthScreen, AuthModal, SignUpFormScreen, and Node auth routes while eliminating OTP bypasses and hardcoded Firebase placeholders. AC: Strict OTP verification, password login, and signup persisted to MySQL.",
        "Blocked / Needs Fix",
        "Security",
        "Critical",
        "server/routes/auth.ts; server/services/authService.ts; frontend/src/components/onboarding/; frontend/src/lib/firebase.ts",
        "Security / Full-Stack",
        9.0,
        "Still open: authService.ts line 240 has isDemoValid bypass, SignUpFormScreen.tsx line 57 hardcodes 'prov-nurse-new', firebase.ts line 5 keeps 'mock-api-key', and AuthScreen social/password flows need real wiring (TASK-25).",
    ),
    (
        "TASK-05.1",
        "Authentication, Security, JWT & Role-Based Access Control",
        "Subtask",
        "Auth REST endpoints & AuthModal UI wiring",
        "Implemented /api/auth/signup, /api/auth/login/password, /api/auth/otp/request, /api/auth/otp/verify, /api/users/sync, and /api/patient/profile wired to AuthModal.tsx. AC: Users can register and switch Patient/Provider/Admin portals.",
        "Done",
        "Full-Stack",
        "High",
        "server/routes/auth.ts; frontend/src/components/modals/AuthModal.tsx",
        "Full-Stack Engineer",
        2.0,
        "Core REST routes operational.",
    ),
    (
        "TASK-05.2",
        "Authentication, Security, JWT & Role-Based Access Control",
        "Subtask",
        "Remove OTP verification bypass (isDemoValid) in authService.ts",
        "server/services/authService.ts line 240 sets isDemoValid accepting 8421/1234 or any 4-digit numeric code without a valid auth_otps record. AC: Require strict auth_otps match, enforce lockout, and restrict demo codes to non-production.",
        "Blocked / Needs Fix",
        "Security",
        "Critical",
        "server/services/authService.ts (line 240)",
        "Backend Lead",
        2.5,
        "Verified still open in server/services/authService.ts:240 (isDemoValid bypass active).",
    ),
    (
        "TASK-05.3",
        "Authentication, Security, JWT & Role-Based Access Control",
        "Subtask",
        "Wire SignUpFormScreen.tsx to POST /api/auth/signup & remove prov-nurse-new",
        "SignUpFormScreen.tsx line 57 captures password/license but discards them and hardcodes pId = 'prov-nurse-new' instead of calling /api/auth/signup. AC: Submit full payload to /api/auth/signup.",
        "Blocked / Needs Fix",
        "Frontend",
        "High",
        "frontend/src/components/onboarding/SignUpFormScreen.tsx (line 57)",
        "Frontend Lead",
        2.5,
        "Verified still open in SignUpFormScreen.tsx:57 (hardcoded 'prov-nurse-new').",
    ),
    (
        "TASK-05.4",
        "Authentication, Security, JWT & Role-Based Access Control",
        "Subtask",
        "Remove 'mock-api-key' fallback in firebase.ts & configure env guard",
        "frontend/src/lib/firebase.ts line 5 falls back to 'mock-api-key' when VITE_FIREBASE_API_KEY is absent. AC: Guard Google/Apple sign-in gracefully when unconfigured.",
        "In Progress",
        "Frontend",
        "Medium",
        "frontend/src/lib/firebase.ts (line 5)",
        "Frontend Lead",
        2.0,
        "Verified still open at frontend/src/lib/firebase.ts:5.",
    ),
    (
        "TASK-06",
        "Authentication, Security, JWT & Role-Based Access Control",
        "Task",
        "JWT Token Issuance, API Route Guards & Tenant Isolation",
        "Enforce stateless HS256 JWT authentication and per-role/per-user authorization across Admin, Patient, and Provider endpoints. AC: Unauthenticated or cross-tenant requests return 401/403.",
        "In Progress",
        "Security",
        "Critical",
        "server/services/adminAuth.ts; server/routes/admin.ts; server/routes/bookings.ts; frontend/src/context/CareXContext.tsx",
        "Security Engineer",
        10.0,
        "Admin Portal JWT + RBAC + TOTP 2FA (adminAuth.ts) is Done; patient/provider JWT issuance and route guards on bookings/dispatch/workspace still remain.",
    ),
    (
        "TASK-06.1",
        "Authentication, Security, JWT & Role-Based Access Control",
        "Subtask",
        "Issue HS256 JWT access tokens on login/signup/OTP verify",
        "Sign HS256 tokens on auth responses; Admin tokens issued via jsonwebtoken in server/services/adminAuth.ts; patient/provider JWT issuance needed in authService.ts. AC: Valid JWT issued on every login.",
        "In Progress",
        "Security",
        "Critical",
        "server/services/adminAuth.ts; server/services/authService.ts; frontend/src/context/CareXContext.tsx",
        "Backend Lead",
        3.5,
        "Admin HS256 JWT implemented in adminAuth.ts; patient/provider auth routes still rely on client session state.",
    ),
    (
        "TASK-06.2",
        "Authentication, Security, JWT & Role-Based Access Control",
        "Subtask",
        "Add role/tenant Express middleware & scope GET /api/bookings by user",
        "Admin routes enforce requireAdminAuth & requireAdminRole; patient/provider GET /api/bookings & mutation routes need per-user Bearer token authorization. AC: Strict cross-tenant PHI/PII isolation.",
        "In Progress",
        "Security",
        "Critical",
        "server/routes/admin.ts; server/routes/bookings.ts; server/routes/dispatch.ts; server/routes/workspace.ts",
        "Security Engineer",
        6.5,
        "Admin endpoints guarded cleanly; patient/provider booking & workspace routes still lack Bearer middleware.",
    ),
    (
        "TASK-22",
        "Authentication, Security, JWT & Role-Based Access Control",
        "Task",
        "Patient Identity Isolation & Multi-Patient Profile Scoping",
        "Prevent cross-patient session switching during background refreshes by strictly scoping patient profile lookups and verifying uid/email/phone identity before hydrating state. AC: Logout clears all cached state cleanly.",
        "Done",
        "Full-Stack",
        "Critical",
        "server/services/authService.ts; server/routes/auth.ts; frontend/src/context/CareXContext.tsx",
        "Full-Stack Engineer",
        4.5,
        "Verified complete.",
    ),
    (
        "TASK-25",
        "Authentication, Security, JWT & Role-Based Access Control",
        "Task",
        "Wire AuthScreen Password/Social Login & Clean Residual Legacy Mock Files",
        "Connect AuthScreen.tsx Password & Google/Apple buttons to real backend/Firebase auth (removing lines 30/36/44 onLoginSuccess mock shortcuts) and remove unreferenced mockData.ts/flowMockData.ts. AC: Zero simulated login shortcuts.",
        "Blocked / Needs Fix",
        "Full-Stack",
        "High",
        "frontend/src/components/onboarding/AuthScreen.tsx (lines 23-46); frontend/src/data/mockData.ts; frontend/src/data/flowMockData.ts",
        "Full-Stack Engineer",
        4.5,
        "Verified still open: AuthScreen.tsx lines 30, 36, 44 still call onLoginSuccess() mock shortcuts and mockData.ts/flowMockData.ts remain on disk.",
    ),
    (
        "TASK-27",
        "Authentication, Security, JWT & Role-Based Access Control",
        "Task",
        "Standalone Admin Portal (/admin) with TOTP 2FA, JWT RBAC & Operations Console",
        "Serve isolated Admin application at /admin (frontend/admin.html) backed by PBKDF2 passwords, TOTP 2FA, HS256 JWT (ADMIN_JWT_SECRET), admin_audit_logs, provider verification, pricing CRUD, and live bookings monitor. AC: Zero admin leaks in patient/provider bundle.",
        "Done",
        "Full-Stack",
        "Critical",
        "frontend/admin.html; frontend/src/adminMain.tsx; frontend/src/components/admin/*; server/routes/admin.ts; server/services/adminAuth.ts; server/services/adminService.ts",
        "Full-Stack / Security",
        12.0,
        "Verified complete: standalone /admin portal with TOTP 2FA, audit trail, provider approval, catalog management, and booking monitor.",
    ),
    (
        "TASK-28",
        "Authentication, Security, JWT & Role-Based Access Control",
        "Task",
        "Dependency Vulnerability Remediation (0 Hostinger/GitHub CVEs)",
        "Resolve all 45 reported npm vulnerabilities across cross-spawn, websocket-driver, tar, glob, terser, minimatch, @grpc/grpc-js, and esbuild via package.json overrides & regenerated lockfile. AC: npm audit and npm audit --omit=dev report 0 vulnerabilities.",
        "Done",
        "QA / Security",
        "Critical",
        "package.json; package-lock.json",
        "Platform Team",
        2.0,
        "Verified complete: both npm audit and npm audit --omit=dev report 0 vulnerabilities.",
    ),

    # -------------------------------------------------------------------------
    # EPIC 4: Patient Catalog, Cart & Mobile-First 5-Screen Flow
    # -------------------------------------------------------------------------
    (
        "TASK-07",
        "Patient Catalog, Cart & Mobile-First 5-Screen Flow",
        "Task",
        "5-Screen Mobile Patient Booking Flow & Navigation Shell",
        "Implement compact mobile-first flow covering discovery, service details, cart/assignment selection, payment, live tracking, and bedside care. AC: All 5 screens operate end-to-end against MySQL.",
        "Done",
        "Frontend",
        "High",
        "frontend/src/App.tsx; frontend/src/components/flow/Screen1Home.tsx; ServiceDetailsScreen.tsx; Screen2Cart.tsx; BottomNavBar.tsx",
        "Frontend Lead",
        8.0,
        "Verified working with live MySQL categories, pricing, inclusions, and care plans.",
    ),
    (
        "TASK-07.1",
        "Patient Catalog, Cart & Mobile-First 5-Screen Flow",
        "Subtask",
        "Screen 1 Home discovery, MySQL category chips & address selector",
        "Screen1Home.tsx renders dynamic service_categories tiles, search, popular procedures, and saved/IP address header. AC: Clicking services opens details or adds to cart.",
        "Done",
        "Frontend",
        "High",
        "frontend/src/components/flow/Screen1Home.tsx; server/routes/catalog.ts",
        "Frontend Lead",
        2.5,
        "Wired to /api/services and /api/categories.",
    ),
    (
        "TASK-07.2",
        "Patient Catalog, Cart & Mobile-First 5-Screen Flow",
        "Subtask",
        "ServiceDetailsScreen inclusions, guidelines & care duration plans",
        "Displays service_includes checklist, clinical prep notes, and care_duration_plans fetched from /api/v1/care-durations. AC: Duration multiplier updates cart pricing accurately.",
        "Done",
        "Frontend",
        "Medium",
        "frontend/src/components/flow/ServiceDetailsScreen.tsx; server/routes/catalog.ts",
        "Frontend Lead",
        2.5,
        "Verified dynamic durations and prices.",
    ),
    (
        "TASK-07.3",
        "Patient Catalog, Cart & Mobile-First 5-Screen Flow",
        "Subtask",
        "Screen 2 Cart assignment mode selector (AUTO vs MANUAL) & Guard Modal",
        "Screen2Cart.tsx offers Auto-Assign Best Specialist vs Choose My Own Care Specialist and blocks duplicate bookings via ActiveBookingGuardModal. AC: Both modes submit cleanly.",
        "Done",
        "Frontend",
        "High",
        "frontend/src/components/flow/Screen2Cart.tsx; frontend/src/context/CareXContext.tsx",
        "Frontend Lead",
        3.0,
        "Verified 409 active-booking guard behavior.",
    ),
    (
        "TASK-08",
        "Patient Catalog, Cart & Mobile-First 5-Screen Flow",
        "Task",
        "Navigation Polish, API Client Alignment & Address Geolocation",
        "Clean up admin bottom nav duplication, align frontend/src/api/client.ts with actual API routes, and persist patient lat/lng coordinates for Haversine matching. AC: Zero dead client helpers or hardcoded fallback coords.",
        "Done",
        "Full-Stack",
        "Medium",
        "frontend/src/components/Header.tsx; frontend/src/api/client.ts; frontend/src/context/CareXContext.tsx; server/routes/catalog.ts",
        "Frontend Lead",
        7.5,
        "Verified complete across TASK-08.1, TASK-08.2, and TASK-08.3.",
    ),
    (
        "TASK-08.1",
        "Patient Catalog, Cart & Mobile-First 5-Screen Flow",
        "Subtask",
        "Fix duplicate Admin mobile nav tabs in Header.tsx",
        "Consolidate admin mobile bottom navigation to distinct non-duplicate actions. AC: Distinct Admin/Services/AllScreens/Logout actions.",
        "Done",
        "Frontend",
        "Low",
        "frontend/src/components/Header.tsx",
        "Frontend Lead",
        1.0,
        "Verified complete.",
    ),
    (
        "TASK-08.2",
        "Patient Catalog, Cart & Mobile-First 5-Screen Flow",
        "Subtask",
        "Reconcile unused frontend/src/api/client.ts endpoints",
        "Implement GET /api/v1/services/:id and route all CareXContext API calls through client.ts without raw fetch() calls. AC: Unified typed API client.",
        "Done",
        "Frontend",
        "Medium",
        "frontend/src/api/client.ts; server/routes/catalog.ts; frontend/src/context/CareXContext.tsx",
        "Frontend Lead",
        3.0,
        "Verified complete: zero raw fetch() calls remain in CareXContext.",
    ),
    (
        "TASK-08.3",
        "Patient Catalog, Cart & Mobile-First 5-Screen Flow",
        "Subtask",
        "Persist patient geocoded lat/lng on bookings & user_addresses",
        "Remove hardcoded 28.4850, 77.0900 fallback coordinates and compute real Haversine distances from selected address coordinates. AC: Real coordinates stored and used in dispatch.",
        "Done",
        "Full-Stack",
        "High",
        "frontend/src/context/CareXContext.tsx; server/services/dispatchService.ts; frontend/src/components/views/NearbyView.tsx",
        "Full-Stack Engineer",
        3.5,
        "Verified complete: hardcoded 28.4850, 77.0900 fallback removed across backend and frontend.",
    ),
    (
        "TASK-23",
        "Patient Catalog, Cart & Mobile-First 5-Screen Flow",
        "Task",
        "Mobile-First UI Redesign, Onboarding Parity & Telehealth Enablement",
        "Deliver image-driven mobile-first UI across Screen1Home/NearbyView/AllScreensView, splash-to-login 1s transition, unified Pay CTA, 3-tab Visit filters, and live Telehealth category + API session routes. AC: Smooth mobile UX + Telehealth enabled.",
        "Done",
        "Full-Stack",
        "High",
        "frontend/src/components/onboarding/*; frontend/src/components/flow/Screen1Home.tsx; PaymentScreen.tsx; Screen4Tracking.tsx; server/routes/teleconsult.ts",
        "Frontend Lead",
        12.0,
        "Verified complete: Tele category enabled (ENABLE_TELE_CATEGORY = true) and teleconsult session routes wired.",
    ),
    (
        "TASK-23.1",
        "Patient Catalog, Cart & Mobile-First 5-Screen Flow",
        "Subtask",
        "Splash-to-Login 1-Second Auto-Advance & Auth UI Design Parity",
        "Auto-transition from Splash landing screen to Login after 1 second (or on tap) with emerald dark-mode brand styling. AC: Smooth transition and logout skips splash cleanly.",
        "Done",
        "Frontend",
        "Medium",
        "frontend/src/components/onboarding/SplashScreen.tsx; AuthScreen.tsx; OnboardingContainer.tsx",
        "Frontend Lead",
        3.0,
        "Verified implemented.",
    ),
    (
        "TASK-23.2",
        "Patient Catalog, Cart & Mobile-First 5-Screen Flow",
        "Subtask",
        "Single-Row Rounded-Square Category Photo Cards & Mobile Grid Layout",
        "Render full-bleed square rounded category photo tiles in a compact single-row strip on Screen1Home and clean responsive grids. AC: Zero horizontal overflow at 320px-480px.",
        "Done",
        "Frontend",
        "Medium",
        "frontend/src/components/flow/Screen1Home.tsx; NearbyView.tsx",
        "Frontend Lead",
        3.0,
        "Verified implemented.",
    ),
    (
        "TASK-23.3",
        "Patient Catalog, Cart & Mobile-First 5-Screen Flow",
        "Subtask",
        "Visits 3-Tab Filter (Active/Complete/Cancelled) & Single-CTA Checkout",
        "Single Pay CTA on PaymentScreen and split patient/provider visits into Active, Complete, and Cancelled tabs. AC: Accurate status tabs across Screen4Tracking and ProviderVisitsView.",
        "Done",
        "Frontend",
        "High",
        "frontend/src/components/flow/Screen2Cart.tsx; PaymentScreen.tsx; Screen4Tracking.tsx; ProviderVisitsView.tsx",
        "Frontend Lead",
        3.5,
        "Verified implemented.",
    ),
    (
        "TASK-23.4",
        "Patient Catalog, Cart & Mobile-First 5-Screen Flow",
        "Subtask",
        "Enable Telehealth Category & Teleconsult Session Workflow",
        "Set ENABLE_TELE_CATEGORY = true and wire /api/teleconsult/sessions/* Express routes, teleconsultService.ts, and client API calls. AC: Telehealth category and teleconsult sessions active.",
        "Done",
        "Full-Stack",
        "Low",
        "frontend/src/components/flow/Screen1Home.tsx (line 49); server/routes/teleconsult.ts; server/services/teleconsultService.ts; frontend/src/api/client.ts",
        "Product / Full-Stack",
        6.0,
        "Verified complete: ENABLE_TELE_CATEGORY = true and backend teleconsult routes live.",
    ),
    (
        "TASK-29",
        "Patient Catalog, Cart & Mobile-First 5-Screen Flow",
        "Task",
        "Home Screen & Service Asset Image Optimization, Preload & Eager Loading",
        "Compress oversized 680 KB-850 KB category & service JPEGs (~20x smaller progressive JPEGs at 17-45 KB), add HTML head preload tags, add priority eager loading in MediaThumb without shimmer delay, and refine static asset Cache-Control headers. AC: Instant Home Nurse icon & category rendering.",
        "Done",
        "Frontend / Performance",
        "High",
        "frontend/public/assets/generated/*.jpg; frontend/index.html; frontend/src/components/flow/MedicalIllustrations.tsx; Screen1Home.tsx; server.ts",
        "Frontend Lead",
        2.5,
        "Verified complete: nurse_iv_care.jpg reduced 681 KB -> 34 KB, HTML preloaded, eager priority enabled.",
    ),

    # -------------------------------------------------------------------------
    # EPIC 5: Provider Discovery, Active Exclusivity & 20-Second Dispatch Routing
    # -------------------------------------------------------------------------
    (
        "TASK-09",
        "Provider Discovery, Active Exclusivity & 20-Second Dispatch Routing",
        "Task",
        "Skill-Matched Discovery & Active-Booking Exclusivity Query",
        "Filter eligible providers in MySQL by online/verified status, zero active incomplete bookings, zero unexpired dispatch offers, 100% required clinical skill match, and Haversine proximity. AC: Busy/uncertified providers excluded.",
        "Done",
        "Backend",
        "Critical",
        "server/services/dispatchService.ts; server/routes/dispatch.ts; server/algorithms.ts",
        "Backend Lead",
        6.0,
        "Verified complete.",
    ),
    (
        "TASK-09.1",
        "Provider Discovery, Active Exclusivity & 20-Second Dispatch Routing",
        "Subtask",
        "Enforce PROVIDER_EXCLUSIVITY_SQL at MySQL query level",
        "Exclude providers with active bookings or unexpired pending dispatch offers via NOT EXISTS subqueries. AC: Busy providers excluded cleanly.",
        "Done",
        "Database",
        "Critical",
        "server/services/dispatchService.ts",
        "Backend Lead",
        2.5,
        "Verified complete.",
    ),
    (
        "TASK-09.2",
        "Provider Discovery, Active Exclusivity & 20-Second Dispatch Routing",
        "Subtask",
        "100% service_required_skills matching & batched skill lookup",
        "Check 100% intersection of service_required_skills against provider_skills via batched query and rank by Haversine distance + rating. AC: Zero N+1 DB queries.",
        "Done",
        "Backend",
        "High",
        "server/services/dispatchService.ts; server/algorithms.ts",
        "Backend Lead",
        3.5,
        "Verified complete.",
    ),
    (
        "TASK-10",
        "Provider Discovery, Active Exclusivity & 20-Second Dispatch Routing",
        "Task",
        "20-Second Acceptance Window & Real-Time WebSocket Rerouting",
        "Manage 20-second provider offer expirations, permanent exclusion for DECLINE, second-pass retry for missed timeouts, transactional locks, and real-time WebSocket push updates. AC: Sub-second offers and atomic rerouting.",
        "In Progress",
        "Full-Stack",
        "Critical",
        "server/services/dispatchService.ts; server/routes/dispatch.ts; server/realtime.ts; frontend/src/services/realtimeClient.ts; Screen3Assignment.tsx",
        "Full-Stack Engineer",
        10.0,
        "Pass 1/2 routing, FOR UPDATE locking, and native WebSockets are Done; tightening direct /accept when attemptRow is null (TASK-10.3) remains.",
    ),
    (
        "TASK-10.1",
        "Provider Discovery, Active Exclusivity & 20-Second Dispatch Routing",
        "Subtask",
        "Pass 1 fresh routing, Pass 2 timeout-only retry & DECLINE blacklist",
        "visit_dispatch_attempts logs attempt_number, pass_number, and outcome; declined providers are permanently blacklisted while timed-out providers retry in Pass 2. AC: Deterministic routing passes.",
        "Done",
        "Backend",
        "Critical",
        "server/services/dispatchService.ts",
        "Backend Lead",
        3.0,
        "Verified complete.",
    ),
    (
        "TASK-10.2",
        "Provider Discovery, Active Exclusivity & 20-Second Dispatch Routing",
        "Subtask",
        "Transactional SELECT FOR UPDATE acceptance & Screen3Assignment UI",
        "respondToVisitOfferInDb locks booking + attempt rows with FOR UPDATE, updates status='accepted', and Screen3Assignment.tsx renders live 20s countdown and Switch to Auto. AC: Concurrent double-accept returns 409.",
        "Done",
        "Full-Stack",
        "Critical",
        "server/services/dispatchService.ts; server/routes/dispatch.ts; frontend/src/components/flow/Screen3Assignment.tsx",
        "Full-Stack Engineer",
        3.0,
        "Verified complete.",
    ),
    (
        "TASK-10.3",
        "Provider Discovery, Active Exclusivity & 20-Second Dispatch Routing",
        "Subtask",
        "Tighten respondToVisitOfferInDb fallback when attemptRow is null",
        "In dispatchService.ts line 1457, direct /bookings/:id/accept calls without a pending visit_dispatch_attempts row still proceed via if (attemptRow) guard skip. AC: Require valid pending offer or explicit admin override.",
        "In Progress",
        "Backend",
        "Medium",
        "server/services/dispatchService.ts (lines 1457-1495)",
        "Backend Lead",
        1.5,
        "Stale 15s UI comment removed; backend still permits accept when attemptRow is null.",
    ),
    (
        "TASK-10.4",
        "Provider Discovery, Active Exclusivity & 20-Second Dispatch Routing",
        "Subtask",
        "Replace 2s HTTP polling & BroadcastChannel with native WebSockets",
        "Implement ws WebSocketServer in server/realtime.ts (/api/ws/events, /ws/events, /ws/bookings) paired with frontend/src/services/realtimeClient.ts & CareXContext subscriptions. AC: Sub-second dispatch & tracking updates.",
        "Done",
        "Full-Stack",
        "Medium",
        "server/realtime.ts; server.ts; frontend/src/services/realtimeClient.ts; frontend/src/context/CareXContext.tsx; Screen3Assignment.tsx",
        "Full-Stack Engineer",
        4.5,
        "Verified complete: native ws WebSocket push with PII-redacted payloads active.",
    ),

    # -------------------------------------------------------------------------
    # EPIC 6: Booking Lifecycle, OTP Start, Vitals, Cancellation & Dual Completion
    # -------------------------------------------------------------------------
    (
        "TASK-11",
        "Booking Lifecycle, OTP Start, Vitals, Cancellation & Dual Completion",
        "Task",
        "Visit Progression (Accepted -> Enroute -> Arrived -> OTP In Progress)",
        "Enforce progressive state transitions from provider acceptance through travel, arrival, 4-digit OTP verification, and per-item procedure completion. AC: All transitions persist in MySQL.",
        "Done",
        "Full-Stack",
        "High",
        "server/routes/bookings.ts; server/services/bookingService.ts; Screen4Tracking.tsx; ProviderPortalView.tsx",
        "Full-Stack Engineer",
        5.0,
        "Verified complete.",
    ),
    (
        "TASK-11.1",
        "Booking Lifecycle, OTP Start, Vitals, Cancellation & Dual Completion",
        "Subtask",
        "Enroute, Arrived & provider_live_locations duty_status updates",
        "POST /api/bookings/:id/enroute and /arrived update bookings status/ETA and sync provider_live_locations. AC: Screen4Tracking reflects live stage.",
        "Done",
        "Full-Stack",
        "High",
        "server/services/bookingService.ts; frontend/src/components/flow/Screen4Tracking.tsx",
        "Full-Stack Engineer",
        2.5,
        "Verified complete.",
    ),
    (
        "TASK-11.2",
        "Booking Lifecycle, OTP Start, Vitals, Cancellation & Dual Completion",
        "Subtask",
        "4-digit OTP verification & item-level progress checklist",
        "POST /api/bookings/:id/start-service validates start_service_otp, rejects cancelled visits (403), and PATCH /items/:itemId tracks procedure completion. AC: Invalid OTP rejected.",
        "Done",
        "Full-Stack",
        "High",
        "server/services/bookingService.ts; frontend/src/components/views/ProviderPortalView.tsx",
        "Full-Stack Engineer",
        2.5,
        "Verified complete.",
    ),
    (
        "TASK-12",
        "Booking Lifecycle, OTP Start, Vitals, Cancellation & Dual Completion",
        "Task",
        "Transactional Patient Cancellation & UI Reset",
        "Cancel cancellable visits atomically inside MySQL, guard against race conditions after OTP start (HTTP 409), free assigned provider, and reset patient UI to Screen 1. AC: Cancelled visits never resurrect on reload.",
        "Done",
        "Full-Stack",
        "Critical",
        "server/services/bookingService.ts; server/routes/bookings.ts; frontend/src/context/CareXContext.tsx",
        "Full-Stack Engineer",
        5.0,
        "Verified complete.",
    ),
    (
        "TASK-12.1",
        "Booking Lifecycle, OTP Start, Vitals, Cancellation & Dual Completion",
        "Subtask",
        "Transactional cancelBookingInDb with post-OTP 409 conflict guard",
        "Validate ownership, block cancel once status is in_progress/completed (409), set status='cancelled', free provider, and expire pending dispatches. AC: Returns JSON status='cancelled'.",
        "Done",
        "Backend",
        "Critical",
        "server/services/bookingService.ts; server/routes/bookings.ts",
        "Backend Lead",
        2.5,
        "Verified complete.",
    ),
    (
        "TASK-12.2",
        "Booking Lifecycle, OTP Start, Vitals, Cancellation & Dual Completion",
        "Subtask",
        "Patient UI cache invalidation, activeOnly filter & Screen 1 redirect",
        "CareXContext.cancelBooking resets flowCurrentScreen to 1 and activeOnly excludes completed/cancelled visits on reload. AC: Immediate reset to new booking view.",
        "Done",
        "Frontend",
        "Critical",
        "frontend/src/context/CareXContext.tsx; Screen3Assignment.tsx; Screen4Tracking.tsx",
        "Frontend Lead",
        2.5,
        "Verified complete.",
    ),
    (
        "TASK-13",
        "Booking Lifecycle, OTP Start, Vitals, Cancellation & Dual Completion",
        "Task",
        "Dual-Party Completion State Machine & Clinical Vitals Persistence",
        "Enforce awaiting_completion_confirmation until both patient and provider confirm completion, compute live elapsed timer from serviceStartedAt, and persist vitals in MySQL patient_vitals_history. AC: True dual confirmation and structured vitals history.",
        "Done",
        "Full-Stack",
        "High",
        "server/services/bookingService.ts (line 1321); frontend/src/components/flow/Screen5ServiceStarted.tsx",
        "Full-Stack Engineer",
        7.5,
        "Verified complete across TASK-13.1, TASK-13.2, and TASK-13.3.",
    ),
    (
        "TASK-13.1",
        "Booking Lifecycle, OTP Start, Vitals, Cancellation & Dual Completion",
        "Subtask",
        "Enforce dual-party completion state machine in bookingService.ts",
        "Track both is_completed_by_patient & is_completed_by_provider; transition to awaiting_completion_confirmation until both equal 1, then finalize completed and free provider. AC: No unilateral completion.",
        "Done",
        "Backend",
        "High",
        "server/services/bookingService.ts (lines 1315-1460)",
        "Backend Lead",
        3.0,
        "Verified complete: bookingService.ts sets awaiting_completion_confirmation until bothConfirmed.",
    ),
    (
        "TASK-13.2",
        "Booking Lifecycle, OTP Start, Vitals, Cancellation & Dual Completion",
        "Subtask",
        "Live serviceStartedAt elapsed timer & dual confirmation UI in Screen5ServiceStarted.tsx",
        "Compute live elapsedSeconds from activeBooking.serviceStartedAt and call completeBookingByPatient() instead of prematurely forcing status='completed'. AC: Accurate live timer & awaiting-confirmation state.",
        "Done",
        "Frontend",
        "High",
        "frontend/src/components/flow/Screen5ServiceStarted.tsx (lines 62-97, 216-220, 580-595)",
        "Frontend Lead",
        2.5,
        "Verified complete in Screen5ServiceStarted.tsx.",
    ),
    (
        "TASK-13.3",
        "Booking Lifecycle, OTP Start, Vitals, Cancellation & Dual Completion",
        "Subtask",
        "Persist bedside vitals into MySQL patient_vitals_history table",
        "Insert structured BP, HR, Temp, SpO2, Glucose, and notes into MySQL patient_vitals_history linked to booking_id and patient_id. AC: Structured vitals stored in MySQL.",
        "Done",
        "Database",
        "Medium",
        "server/services/bookingService.ts; server/services/catalogService.ts",
        "Backend Lead",
        2.0,
        "Verified complete.",
    ),

    # -------------------------------------------------------------------------
    # EPIC 7: Privacy Redaction, Masked PSTN Calling & Real-Time Comms
    # -------------------------------------------------------------------------
    (
        "TASK-14",
        "Privacy Redaction, Masked PSTN Calling & Real-Time Comms",
        "Task",
        "Pre-Acceptance Provider Privacy Redaction",
        "Strip all provider PII, phone numbers, coordinates, and start OTP before a dispatch offer is accepted across HTTP and WebSocket channels. AC: Zero PII leaks prior to acceptance.",
        "Done",
        "Security",
        "Critical",
        "server/services/dispatchService.ts; server/realtime.ts; Screen3Assignment.tsx; Screen4Tracking.tsx",
        "Security / Backend",
        4.0,
        "Verified complete across HTTP responses and WebSocket payloads.",
    ),
    (
        "TASK-14.1",
        "Privacy Redaction, Masked PSTN Calling & Real-Time Comms",
        "Subtask",
        "Enforce PRE_ACCEPTANCE_REDACTION_STATUSES in dispatchService & realtime",
        "Strip providerId, providerName, providerPhone, providerAvatar, coords, and startServiceOtp while status is pre-acceptance. AC: Clean API and WS payloads.",
        "Done",
        "Backend",
        "Critical",
        "server/services/dispatchService.ts; server/realtime.ts",
        "Backend Lead",
        2.0,
        "Verified complete.",
    ),
    (
        "TASK-14.2",
        "Privacy Redaction, Masked PSTN Calling & Real-Time Comms",
        "Subtask",
        "Pre-acceptance UI gating on Screen 3/4 & ProviderPortalView filtering",
        "Screen3Assignment/Screen4Tracking/Modals hide provider profile & disable call CTA until maskedCallEnabled=true. AC: Zero pre-accept exposure in UI.",
        "Done",
        "Frontend",
        "High",
        "frontend/src/components/flow/Screen3Assignment.tsx; Screen4Tracking.tsx; ProviderPortalView.tsx",
        "Frontend Lead",
        2.0,
        "Verified complete.",
    ),
    (
        "TASK-15",
        "Privacy Redaction, Masked PSTN Calling & Real-Time Comms",
        "Task",
        "Real Masked PSTN Calling Proxy & Persistent Booking Chat",
        "Replace simulated CallModal timer and local-state ChatModal with a real telephony number-masking proxy (Twilio/Exotel) and MySQL-backed messaging, and stop returning raw providerPhone post-accept. AC: True number masking and persisted chat.",
        "Blocked / Needs Fix",
        "Full-Stack",
        "High",
        "server/services/dispatchService.ts (line 664); frontend/src/components/flow/Modals.tsx (lines 415-510); server/routes/workspace.ts",
        "Full-Stack Engineer",
        10.0,
        "care_messages MySQL endpoints are ready, but Modals.tsx CallModal/ChatModal are still UI simulations and dispatchService.ts line 664 returns raw providerPhone post-accept.",
    ),
    (
        "TASK-15.1",
        "Privacy Redaction, Masked PSTN Calling & Real-Time Comms",
        "Subtask",
        "Remove raw providerPhone post-accept & add /api/calls/masked bridge",
        "dispatchService.ts line 664 returns raw providerPhone after acceptance and no /api/calls/masked endpoint exists yet. AC: Proxy number or Twilio/Exotel bridge via POST /api/calls/masked.",
        "To Do",
        "Backend",
        "High",
        "server/services/dispatchService.ts (line 664); server/routes/dispatch.ts",
        "Backend Lead",
        5.0,
        "Requires telephony provider credentials in .env.",
    ),
    (
        "TASK-15.2",
        "Privacy Redaction, Masked PSTN Calling & Real-Time Comms",
        "Subtask",
        "Connect CallModal to live masked call API instead of static 00:14 UI",
        "Modals.tsx lines 415-450 render static '00:14 • Encrypted Audio Call' without triggering a backend call bridge. AC: Trigger POST /api/calls/masked with live call state.",
        "Blocked / Needs Fix",
        "Frontend",
        "High",
        "frontend/src/components/flow/Modals.tsx (lines 415-450)",
        "Frontend Lead",
        2.5,
        "Verified still open: UI-only static timer modal.",
    ),
    (
        "TASK-15.3",
        "Privacy Redaction, Masked PSTN Calling & Real-Time Comms",
        "Subtask",
        "Connect ChatModal to MySQL /api/bookings/:id/messages & /api/messages",
        "Modals.tsx lines 452-510 keep messages in local React state with setTimeout auto-reply instead of calling backend workspace message APIs. AC: Persist chat in MySQL care_messages.",
        "Blocked / Needs Fix",
        "Frontend",
        "Medium",
        "frontend/src/components/flow/Modals.tsx (lines 452-510); server/routes/workspace.ts",
        "Frontend Lead",
        2.5,
        "Verified still open: backend care_messages routes ready; ChatModal frontend integration needed.",
    ),

    # -------------------------------------------------------------------------
    # EPIC 8: Provider, Patient & Admin Portals
    # -------------------------------------------------------------------------
    (
        "TASK-16",
        "Provider, Patient & Admin Portals",
        "Task",
        "Patient Profile Portal & Medical Records Sync",
        "Provide compact accordion-driven profile management, vitals trend charting, prescriptions vault, and MySQL sync matching the #084d3e emerald theme. AC: All edits, vitals, and prescriptions persist in MySQL.",
        "Done",
        "Full-Stack",
        "Medium",
        "frontend/src/components/views/PatientPortalView.tsx; frontend/src/context/CareXContext.tsx; server/routes/workspace.ts",
        "Frontend Lead",
        4.5,
        "Verified complete: profile fields, avatars, emergency contacts, prescriptions, and vitals history all sync cleanly with Hostinger MySQL.",
    ),
    (
        "TASK-16.1",
        "Provider, Patient & Admin Portals",
        "Subtask",
        "Accordion PatientPortalView UI & logout confirmation modal",
        "PatientPortalView.tsx implements collapsed accordions, vitals chart, edit profile modal, and logout confirmation matching the emerald mobile theme. AC: Clean layout.",
        "Done",
        "Frontend",
        "Medium",
        "frontend/src/components/views/PatientPortalView.tsx",
        "Frontend Lead",
        2.0,
        "Verified complete.",
    ),
    (
        "TASK-16.2",
        "Provider, Patient & Admin Portals",
        "Subtask",
        "Wire addPatientPrescription & refreshPatientMedicalRecords to MySQL APIs",
        "CareXContext.tsx calls api.createPatientPrescription and refreshPatientMedicalRecords against Hostinger MySQL endpoints. AC: Prescriptions & vitals survive reload.",
        "Done",
        "Full-Stack",
        "Medium",
        "frontend/src/context/CareXContext.tsx (lines 1619-1695); server/routes/workspace.ts",
        "Full-Stack Engineer",
        2.5,
        "Verified complete: addPatientPrescription persists directly to MySQL prescriptions table.",
    ),
    (
        "TASK-17",
        "Provider, Patient & Admin Portals",
        "Task",
        "Provider Portal Operations, Payouts & Nearby Demand Map",
        "Deliver provider dispatch console, skills catalog manager, payout requests, and real-time nearby demand map using live MySQL data and INR currency. AC: Zero hardcoded US locations or USD symbols.",
        "Done",
        "Full-Stack",
        "High",
        "frontend/src/components/views/ProviderPortalView.tsx; NearbyView.tsx; CareXContext.tsx",
        "Full-Stack Engineer",
        7.5,
        "Verified complete: payouts persist to MySQL, NearbyView uses live Haversine coords, and all rates standardized to ₹ INR.",
    ),
    (
        "TASK-17.1",
        "Provider, Patient & Admin Portals",
        "Subtask",
        "Provider 20s dispatch offer banner, OTP unlock & skills catalog",
        "ProviderPortalView.tsx renders 20s countdown banner, progressive 6-step tracker, OTP verification modal, and certified skills toggle. AC: Verified working in portal.",
        "Done",
        "Frontend",
        "High",
        "frontend/src/components/views/ProviderPortalView.tsx; server/routes/catalog.ts",
        "Frontend Lead",
        2.0,
        "Verified complete.",
    ),
    (
        "TASK-17.2",
        "Provider, Patient & Admin Portals",
        "Subtask",
        "Wire requestProviderPayout to POST /api/payouts & fix currency symbol",
        "CareXContext.tsx calls api.createPayout and formats payout & service rate toasts with ₹ INR. AC: Persisted payouts and consistent ₹ formatting.",
        "Done",
        "Full-Stack",
        "Medium",
        "frontend/src/context/CareXContext.tsx; frontend/src/api/client.ts; server/routes/workspace.ts",
        "Full-Stack Engineer",
        2.0,
        "Verified complete.",
    ),
    (
        "TASK-17.3",
        "Provider, Patient & Admin Portals",
        "Subtask",
        "Replace hardcoded Springfield Metro & mock pins in NearbyView.tsx",
        "NearbyView.tsx uses live bookings, real Haversine distance calculation (haversineKm), and ₹{hourlyRate}/hr labels cleanly. AC: Zero mock demand pins or USD symbols.",
        "Done",
        "Frontend",
        "High",
        "frontend/src/components/views/NearbyView.tsx",
        "Frontend Lead",
        3.5,
        "Verified complete: all ₹/hr labels and haversineKm distances standardized.",
    ),
    (
        "TASK-18",
        "Provider, Patient & Admin Portals",
        "Task",
        "Admin Portal, Screen4 Fallback Cleanup & Showcase Frame",
        "Complete Admin verification/catalog/monitor flows, eliminate native browser confirm() dialogs, remove UI fallbacks, and bind showcase frame toggle. AC: All portals work cleanly in iFrame constraints.",
        "In Progress",
        "Frontend",
        "Medium",
        "frontend/src/components/views/AdminPortalView.tsx; AllScreensView.tsx; Screen4Tracking.tsx",
        "Frontend Lead",
        5.5,
        "Admin confirm() dialogs and Screen4 fallback list are cleaned up; AllScreensView deviceFrame preview container sizing remains.",
    ),
    (
        "TASK-18.1",
        "Provider, Patient & Admin Portals",
        "Subtask",
        "Credential verification queue, pricing CRUD & live bookings monitor",
        "AdminPortalView & standalone /admin tabs wire document verification, service pricing/creation/deletion, and live bookings monitor. AC: Operational end-to-end.",
        "Done",
        "Frontend",
        "Medium",
        "frontend/src/components/views/AdminPortalView.tsx; frontend/src/components/admin/*",
        "Frontend Lead",
        2.0,
        "Verified complete.",
    ),
    (
        "TASK-18.2",
        "Provider, Patient & Admin Portals",
        "Subtask",
        "Remove confirm() dialogs, Screen4 fallback items & bind AllScreensView deviceFrame",
        "Native confirm() dialogs removed from AdminPortalView and Screen4Tracking fallback items removed; bind AllScreensView.tsx deviceFrame toggle state to viewport preview wrapper. AC: Responsive device frame preview.",
        "In Progress",
        "Frontend",
        "Medium",
        "frontend/src/components/views/AllScreensView.tsx (lines 23, 144-185)",
        "Frontend Lead",
        3.5,
        "Admin confirm() and Screen4 fallbacks done; only AllScreensView deviceFrame preview wrapper remains.",
    ),
    (
        "TASK-24",
        "Provider, Patient & Admin Portals",
        "Task",
        "Patient Profile Photo Upload, Responsive Edit Modal & DB Column Migration",
        "Redesign Edit Profile modal with responsive readable layout, persist compressed patient avatars and emergency contacts to MySQL, and fix BottomNavBar z-index overlap. AC: Photo & field edits survive reload.",
        "Done",
        "Full-Stack",
        "High",
        "frontend/src/components/views/PatientPortalView.tsx; BottomNavBar.tsx; server/services/authService.ts",
        "Full-Stack Engineer",
        5.0,
        "Verified complete.",
    ),

    # -------------------------------------------------------------------------
    # EPIC 9: Payments, Testing & Hostinger Deployment Readiness
    # -------------------------------------------------------------------------
    (
        "TASK-19",
        "Payments, Testing & Hostinger Deployment Readiness",
        "Task",
        "Payment Gateway Order/Verification & Refund Ledger",
        "Implement /api/payments/create-order and /api/payments/verify with HMAC SHA-256 verification and refund tracking on pre-OTP cancellation, ready for live Razorpay/Stripe credentials. AC: Cryptographically verified payment_status & refund ledger in MySQL.",
        "In Progress",
        "Full-Stack",
        "High",
        "frontend/src/components/flow/PaymentScreen.tsx; server/services/bookingService.ts (lines 1465-1600); server/routes/bookings.ts",
        "Full-Stack Engineer",
        8.0,
        "Order creation, HMAC SHA-256 verification, sandbox checkout, and refund ledger tracking are implemented; live Razorpay/Stripe SDK checkout & merchant API keys needed for production settlement.",
    ),
    (
        "TASK-19.1",
        "Payments, Testing & Hostinger Deployment Readiness",
        "Subtask",
        "Gateway order-create, HMAC SHA-256 verification & live SDK checkout",
        "PaymentScreen.tsx calls /api/payments/create-order & /api/payments/verify with HMAC SHA-256 in bookingService.ts; wire live Razorpay/Stripe client SDK modal when merchant keys are added. AC: Live & sandbox settlements verified.",
        "In Progress",
        "Full-Stack",
        "High",
        "frontend/src/components/flow/PaymentScreen.tsx; server/services/bookingService.ts (lines 1475-1565)",
        "Full-Stack Engineer",
        5.0,
        "Backend order-create + HMAC verify implemented (Razorpay Sandbox fallback); live Razorpay/Stripe checkout modal pending merchant credentials.",
    ),
    (
        "TASK-19.2",
        "Payments, Testing & Hostinger Deployment Readiness",
        "Subtask",
        "Automate gateway refund trigger inside cancelBookingInDb",
        "issueGatewayRefund & payment_status='refunded' with rfnd_* tracking ID execute on pre-OTP cancel; hook live Razorpay/Stripe refund API when live keys configured. AC: Gateway refund reflected in MySQL.",
        "In Progress",
        "Backend",
        "Medium",
        "server/services/bookingService.ts (lines 978-995, 1575-1595)",
        "Backend Lead",
        3.0,
        "DB refund ledger & helper implemented; live HTTP refund API call pending merchant keys.",
    ),
    (
        "TASK-20",
        "Payments, Testing & Hostinger Deployment Readiness",
        "Task",
        "Automated QA Suite & Hostinger Node.js Production Deployment",
        "Maintain production CJS/Vite build pipeline running live on Hostinger + AI Studio and expand automated Node/Playwright test coverage. AC: Zero-error build, lint, and full E2E test automation.",
        "In Progress",
        "QA / DevOps",
        "High",
        "server.js; server.ts; package.json; backend/tests/*",
        "QA / DevOps",
        10.0,
        "Hostinger CJS/Vite build & 9 pytest files ready; Node Express API test suite & Playwright E2E suite remain.",
    ),
    (
        "TASK-20.1",
        "Payments, Testing & Hostinger Deployment Readiness",
        "Subtask",
        "Hostinger Node.js CJS production bundle & Vite PWA build pipeline",
        "Configured npm run build (Vite build -> dist + esbuild server.ts -> dist-server/server.cjs) + server.js synchronous CJS loader + tsc verification. AC: Zero TS/lint errors and clean prod startup.",
        "Done",
        "QA / DevOps",
        "High",
        "package.json; server.js; server.ts; frontend/vite.config.ts",
        "QA / DevOps",
        2.0,
        "Verified live on Hostinger production (port 8001 + MySQL pool ready).",
    ),
    (
        "TASK-20.2",
        "Payments, Testing & Hostinger Deployment Readiness",
        "Subtask",
        "Automated API regression suite for dispatch, privacy, dual completion & payments",
        "9 pytest test suites exist under backend/tests/ covering dispatch, admin, dual completion, payments, realtime WS, and teleconsult; port/add Vitest/Supertest suite for Node server/. AC: Deterministic API CI checks.",
        "In Progress",
        "QA / DevOps",
        "High",
        "backend/tests/*.py; server/services/*",
        "QA / DevOps",
        4.0,
        "9 pytest suites exist for legacy Python; native Node/TS Express test suite recommended next.",
    ),
    (
        "TASK-20.3",
        "Payments, Testing & Hostinger Deployment Readiness",
        "Subtask",
        "Add Playwright E2E suite for 5-screen patient & provider flows",
        "Create Playwright specs testing Screen 1-5 booking, self-selection timeout -> Switch to Auto, provider portal acceptance, OTP unlock, and cancellation reset. AC: All user journeys pass headless.",
        "To Do",
        "QA / DevOps",
        "Medium",
        "frontend/src/App.tsx; frontend/src/components/flow/*.tsx; ProviderPortalView.tsx",
        "QA / DevOps",
        4.0,
        "Playwright suite not yet added to repo.",
    ),
    (
        "TASK-26",
        "Payments, Testing & Hostinger Deployment Readiness",
        "Task",
        "Full Node.js/Express Port & Hostinger LiteSpeed Production Deployment",
        "Port all API routes and services to native Node.js TypeScript (server.ts + server/*), resolve LiteSpeed ERR_REQUIRE_ASYNC_MODULE via synchronous CJS bundle (server.js -> dist-server/server.cjs), and deploy live against Hostinger MySQL. AC: Live production startup on map2medic.com.",
        "Done",
        "Full-Stack / DevOps",
        "Critical",
        "server.ts; server.js; server/routes/*; server/services/*; package.json",
        "Platform Team",
        16.0,
        "Verified complete: live production logs confirm Map2Medic server running on :8001 with Hostinger MySQL pool ready.",
    ),
]

STATUS_STYLES: Dict[str, Tuple[str, str]] = {
    "Done": ("D1FAE5", "065F46"),
    "In Progress": ("FEF3C7", "92400E"),
    "Blocked / Needs Fix": ("FFE4E6", "9F1239"),
    "To Do": ("E2E8F0", "334155"),
}

PRIORITY_STYLES: Dict[str, Tuple[str, str]] = {
    "Critical": ("FEE2E2", "991B1B"),
    "High": ("FFEDD5", "9A3412"),
    "Medium": ("DBEAFE", "1E40AF"),
    "Low": ("F1F5F9", "475569"),
}


def build_workbook_with_openpyxl(output_path: Path) -> None:
    wb = openpyxl.Workbook()

    thin_side = Side(style="thin", color="CBD5E1")
    grid_border = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)

    header_fill = PatternFill("solid", fgColor="084D3E")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    title_font = Font(name="Calibri", size=16, bold=True, color="FFFFFF")
    section_font = Font(name="Calibri", size=12, bold=True, color="084D3E")

    ws_tasks = wb.create_sheet(title="Kanban Tasks & Subtasks")
    ws_summary = wb.active
    ws_summary.title = "Kanban Summary"
    ws_board = wb.create_sheet(title="Kanban Board View")

    ws_tasks.append(COLUMNS)
    ws_tasks.row_dimensions[1].height = 30
    for col_idx in range(1, len(COLUMNS) + 1):
        cell = ws_tasks.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = grid_border

    for row_idx, item in enumerate(KANBAN_ITEMS, start=2):
        is_parent = item[2] == "Task"
        row_values = list(item)
        if not is_parent:
            row_values[3] = f"  ↳ {item[3]}"
        ws_tasks.append(row_values)

        row_fill = PatternFill("solid", fgColor="F0FDF9" if is_parent else ("FFFFFF" if row_idx % 2 == 0 else "F8FAFC"))
        base_font = Font(name="Calibri", size=10, bold=is_parent, color="0F172A")

        max_lines = max(
            math.ceil(len(str(row_values[3])) / 34),
            math.ceil(len(str(row_values[4])) / 52),
            math.ceil(len(str(row_values[8])) / 36),
            math.ceil(len(str(row_values[11])) / 30),
            2,
        )
        ws_tasks.row_dimensions[row_idx].height = max(26, min(115, max_lines * 14 + 8))

        for col_idx in range(1, len(COLUMNS) + 1):
            c = ws_tasks.cell(row=row_idx, column=col_idx)
            c.fill = row_fill
            c.font = base_font
            c.border = grid_border
            c.alignment = Alignment(
                horizontal="center" if col_idx in (1, 3, 6, 7, 8, 11) else "left",
                vertical="top" if col_idx in (4, 5, 9, 12) else "center",
                wrap_text=True,
            )

        status_val = item[5]
        if status_val in STATUS_STYLES:
            bg, fg = STATUS_STYLES[status_val]
            sc = ws_tasks.cell(row=row_idx, column=6)
            sc.fill = PatternFill("solid", fgColor=bg)
            sc.font = Font(name="Calibri", size=10, bold=True, color=fg)

        prio_val = item[7]
        if prio_val in PRIORITY_STYLES:
            bg, fg = PRIORITY_STYLES[prio_val]
            pc = ws_tasks.cell(row=row_idx, column=8)
            pc.fill = PatternFill("solid", fgColor=bg)
            pc.font = Font(name="Calibri", size=10, bold=True, color=fg)

        hc = ws_tasks.cell(row=row_idx, column=11)
        hc.number_format = "0.0"

    last_row = len(KANBAN_ITEMS) + 1
    ws_tasks.freeze_panes = "A2"
    ws_tasks.auto_filter.ref = f"A1:L{last_row}"

    col_widths = [12, 34, 11, 38, 56, 20, 14, 12, 42, 18, 11, 36]
    for idx, width in enumerate(col_widths, start=1):
        ws_tasks.column_dimensions[get_column_letter(idx)].width = width

    ws_summary.merge_cells("A1:G1")
    ws_summary["A1"] = "Map2Medic — Evidence-Based Codebase Audit & Kanban Summary (Updated Dec 2026)"
    ws_summary["A1"].fill = header_fill
    ws_summary["A1"].font = title_font
    ws_summary["A1"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws_summary.row_dimensions[1].height = 36

    ws_summary.merge_cells("A2:G2")
    ws_summary["A2"] = "Audited Paths: server.ts, server/*, frontend/src/* | Formula-driven live counts from 'Kanban Tasks & Subtasks'"
    ws_summary["A2"].fill = PatternFill("solid", fgColor="ECFDF5")
    ws_summary["A2"].font = Font(name="Calibri", size=10, italic=True, color="065F46")
    ws_summary["A2"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws_summary.row_dimensions[2].height = 22

    ws_summary["A4"] = "1. Breakdown by Kanban Status (All Tasks & Subtasks)"
    ws_summary["A4"].font = section_font
    status_headers = ["Status", "Total Items", "Parent Tasks", "Subtasks", "Est. Hours", "% of Total", "Audit Interpretation"]
    ws_summary.row_dimensions[5].height = 24
    for col_idx, h in enumerate(status_headers, start=1):
        c = ws_summary.cell(row=5, column=col_idx, value=h)
        c.fill = header_fill
        c.font = header_font
        c.alignment = Alignment(horizontal="center", vertical="center")
        c.border = grid_border

    status_notes = {
        "Done": "End-to-end wired (UI + Node Express API + live Hostinger MySQL + prod deploy).",
        "In Progress": "Partially built or requires credential/UI finish (JWT guards, Razorpay live keys, frame toggle).",
        "Blocked / Needs Fix": "Auth/OTP bypass, SignUp mock id, CallModal/ChatModal UI simulations, AuthScreen mock login.",
        "To Do": "Masked PSTN proxy endpoint & headless Playwright E2E suite.",
    }
    statuses = ["Done", "In Progress", "Blocked / Needs Fix", "To Do"]
    for offset, st in enumerate(statuses):
        r = 6 + offset
        ws_summary.row_dimensions[r].height = 22
        bg, fg = STATUS_STYLES[st]
        ws_summary.cell(r, 1, st).fill = PatternFill("solid", fgColor=bg)
        ws_summary.cell(r, 1).font = Font(name="Calibri", size=10, bold=True, color=fg)
        ws_summary.cell(r, 2, f"=COUNTIF('Kanban Tasks & Subtasks'!$F$2:$F${last_row}, A{r})")
        ws_summary.cell(r, 3, f"=COUNTIFS('Kanban Tasks & Subtasks'!$F$2:$F${last_row}, A{r}, 'Kanban Tasks & Subtasks'!$C$2:$C${last_row}, \"Task\")")
        ws_summary.cell(r, 4, f"=COUNTIFS('Kanban Tasks & Subtasks'!$F$2:$F${last_row}, A{r}, 'Kanban Tasks & Subtasks'!$C$2:$C${last_row}, \"Subtask\")")
        ws_summary.cell(r, 5, f"=SUMIFS('Kanban Tasks & Subtasks'!$K$2:$K${last_row}, 'Kanban Tasks & Subtasks'!$F$2:$F${last_row}, A{r}, 'Kanban Tasks & Subtasks'!$C$2:$C${last_row}, \"Subtask\")")
        ws_summary.cell(r, 6, f"=B{r}/$B$10")
        ws_summary.cell(r, 7, status_notes[st])
        for c_i in range(1, 8):
            cell = ws_summary.cell(r, c_i)
            cell.border = grid_border
            if c_i in (2, 3, 4, 5, 6):
                cell.alignment = Alignment(horizontal="center", vertical="center")
            if c_i == 5:
                cell.number_format = "0.0"
            if c_i == 6:
                cell.number_format = "0.0%"

    ws_summary.row_dimensions[10].height = 24
    ws_summary.cell(10, 1, "TOTAL")
    ws_summary.cell(10, 2, "=SUM(B6:B9)")
    ws_summary.cell(10, 3, "=SUM(C6:C9)")
    ws_summary.cell(10, 4, "=SUM(D6:D9)")
    ws_summary.cell(10, 5, "=SUM(E6:E9)")
    ws_summary.cell(10, 6, "=SUM(F6:F9)")
    ws_summary.cell(10, 7, "Subtask hours rolled up (avoiding double-count with parent tasks).")
    for c_i in range(1, 8):
        cell = ws_summary.cell(10, c_i)
        cell.fill = PatternFill("solid", fgColor="E2E8F0")
        cell.font = Font(name="Calibri", size=10, bold=True, color="0F172A")
        cell.border = grid_border
        if c_i in (2, 3, 4, 5, 6):
            cell.alignment = Alignment(horizontal="center", vertical="center")
        if c_i == 5:
            cell.number_format = "0.0"
        if c_i == 6:
            cell.number_format = "0.0%"

    ws_summary["A12"] = "2. Breakdown by Epic / Feature Module"
    ws_summary["A12"].font = section_font
    epic_headers = ["Epic / Module", "Done", "In Progress", "Blocked / Needs Fix", "To Do", "Total Items", "Subtask Est. Hours"]
    ws_summary.row_dimensions[13].height = 24
    for col_idx, h in enumerate(epic_headers, start=1):
        c = ws_summary.cell(row=13, column=col_idx, value=h)
        c.fill = header_fill
        c.font = header_font
        c.alignment = Alignment(horizontal="center", vertical="center")
        c.border = grid_border

    epics: List[str] = []
    for item in KANBAN_ITEMS:
        if item[1] not in epics:
            epics.append(item[1])
    for idx, epic_name in enumerate(epics):
        r = 14 + idx
        ws_summary.row_dimensions[r].height = 22
        ws_summary.cell(r, 1, epic_name)
        ws_summary.cell(r, 2, f"=COUNTIFS('Kanban Tasks & Subtasks'!$B$2:$B${last_row}, A{r}, 'Kanban Tasks & Subtasks'!$F$2:$F${last_row}, \"Done\")")
        ws_summary.cell(r, 3, f"=COUNTIFS('Kanban Tasks & Subtasks'!$B$2:$B${last_row}, A{r}, 'Kanban Tasks & Subtasks'!$F$2:$F${last_row}, \"In Progress\")")
        ws_summary.cell(r, 4, f"=COUNTIFS('Kanban Tasks & Subtasks'!$B$2:$B${last_row}, A{r}, 'Kanban Tasks & Subtasks'!$F$2:$F${last_row}, \"Blocked / Needs Fix\")")
        ws_summary.cell(r, 5, f"=COUNTIFS('Kanban Tasks & Subtasks'!$B$2:$B${last_row}, A{r}, 'Kanban Tasks & Subtasks'!$F$2:$F${last_row}, \"To Do\")")
        ws_summary.cell(r, 6, f"=SUM(B{r}:E{r})")
        ws_summary.cell(r, 7, f"=SUMIFS('Kanban Tasks & Subtasks'!$K$2:$K${last_row}, 'Kanban Tasks & Subtasks'!$B$2:$B${last_row}, A{r}, 'Kanban Tasks & Subtasks'!$C$2:$C${last_row}, \"Subtask\")")
        for c_i in range(1, 8):
            cell = ws_summary.cell(r, c_i)
            cell.border = grid_border
            cell.font = Font(name="Calibri", size=10, bold=(c_i == 1))
            if c_i > 1:
                cell.alignment = Alignment(horizontal="center", vertical="center")
            if c_i == 7:
                cell.number_format = "0.0"

    summary_widths = [46, 14, 14, 20, 14, 14, 54]
    for idx, w in enumerate(summary_widths, start=1):
        ws_summary.column_dimensions[get_column_letter(idx)].width = w

    ws_board.merge_cells("A1:D1")
    ws_board["A1"] = "Map2Medic — Visual Kanban Board (Tasks & Subtasks by Status)"
    ws_board["A1"].fill = header_fill
    ws_board["A1"].font = title_font
    ws_board["A1"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws_board.row_dimensions[1].height = 34
    board_cols = ["Done", "In Progress", "Blocked / Needs Fix", "To Do"]
    ws_board.row_dimensions[2].height = 28
    grouped: Dict[str, List[Tuple[str, str, str, str, str, str, str, str, str, str, float, str]]] = {k: [] for k in board_cols}
    for item in KANBAN_ITEMS:
        grouped[item[5]].append(item)
    for col_idx, st in enumerate(board_cols, start=1):
        bg, fg = STATUS_STYLES[st]
        cell = ws_board.cell(row=2, column=col_idx, value=f"{st.upper()} ({len(grouped[st])})")
        cell.fill = PatternFill("solid", fgColor=bg)
        cell.font = Font(name="Calibri", size=11, bold=True, color=fg)
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = grid_border
        ws_board.column_dimensions[get_column_letter(col_idx)].width = 44
    max_cards = max(len(v) for v in grouped.values())
    for card_idx in range(max_cards):
        r = 3 + card_idx
        ws_board.row_dimensions[r].height = 48
        for col_idx, st in enumerate(board_cols, start=1):
            cell = ws_board.cell(row=r, column=col_idx)
            cell.border = grid_border
            if card_idx < len(grouped[st]):
                it = grouped[st][card_idx]
                cell.value = f"[{it[0]}] ({it[2]}) {it[3]}\n{it[6]} • {it[7]} • {it[10]:.1f}h"
                cell.fill = PatternFill("solid", fgColor="F0FDF9" if it[2] == "Task" else "FFFFFF")
                cell.font = Font(name="Calibri", size=9.5, bold=(it[2] == "Task"), color="0F172A")
                cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
    ws_board.freeze_panes = "A3"
    wb.save(output_path)


def _col_letter(idx: int) -> str:
    res = ""
    while idx > 0:
        idx, rem = divmod(idx - 1, 26)
        res = chr(65 + rem) + res
    return res


def _inline_cell(ref: str, style_id: int, text: str) -> str:
    preserve = ' xml:space="preserve"' if (text.startswith(" ") or text.endswith(" ") or "\n" in text) else ""
    return f'<c r="{ref}" s="{style_id}" t="inlineStr"><is><t{preserve}>{escape(text)}</t></is></c>'


def _num_cell(ref: str, style_id: int, value: float) -> str:
    return f'<c r="{ref}" s="{style_id}" t="n"><v>{value}</v></c>'


def _formula_cell(ref: str, style_id: int, formula: str) -> str:
    return f'<c r="{ref}" s="{style_id}"><f>{escape(formula)}</f></c>'


def _empty_cell(ref: str, style_id: int) -> str:
    return f'<c r="{ref}" s="{style_id}" />'


def build_workbook_ooxml(output_path: Path, template_path: Path) -> None:
    """Zero-dependency OOXML generator preserving exact openpyxl styles/theme."""
    last_row = len(KANBAN_ITEMS) + 1
    epics: List[str] = []
    for item in KANBAN_ITEMS:
        if item[1] not in epics:
            epics.append(item[1])

    # ---- Sheet 1: Kanban Summary ----
    summary_last_row = 13 + len(epics)
    status_notes = {
        "Done": "End-to-end wired (UI + Node Express API + live Hostinger MySQL + prod deploy).",
        "In Progress": "Partially built or requires credential/UI finish (JWT guards, Razorpay live keys, frame toggle).",
        "Blocked / Needs Fix": "Auth/OTP bypass, SignUp mock id, CallModal/ChatModal UI simulations, AuthScreen mock login.",
        "To Do": "Masked PSTN proxy endpoint & headless Playwright E2E suite.",
    }
    statuses = [
        ("Done", 5),
        ("In Progress", 10),
        ("Blocked / Needs Fix", 11),
        ("To Do", 12),
    ]
    status_headers = ["Status", "Total Items", "Parent Tasks", "Subtasks", "Est. Hours", "% of Total", "Audit Interpretation"]
    epic_headers = ["Epic / Module", "Done", "In Progress", "Blocked / Needs Fix", "To Do", "Total Items", "Subtask Est. Hours"]

    s1_rows: List[str] = [
        '<row r="1" ht="36" customHeight="1">' + _inline_cell("A1", 1, "Map2Medic — Evidence-Based Codebase Audit & Kanban Summary (Updated Dec 2026)") + "</row>",
        '<row r="2" ht="22" customHeight="1">' + _inline_cell("A2", 2, "Audited Paths: server.ts, server/*, frontend/src/* | Formula-driven live counts from 'Kanban Tasks & Subtasks'") + "</row>",
        '<row r="4">' + _inline_cell("A4", 3, "1. Breakdown by Kanban Status (All Tasks & Subtasks)") + "</row>",
        '<row r="5" ht="24" customHeight="1">' + "".join(_inline_cell(f"{_col_letter(i)}5", 4, h) for i, h in enumerate(status_headers, 1)) + "</row>",
    ]
    for offset, (st, st_style) in enumerate(statuses):
        r = 6 + offset
        s1_rows.append(
            f'<row r="{r}" ht="22" customHeight="1">'
            + _inline_cell(f"A{r}", st_style, st)
            + _formula_cell(f"B{r}", 6, f"COUNTIF('Kanban Tasks & Subtasks'!$F$2:$F${last_row}, A{r})")
            + _formula_cell(f"C{r}", 6, f"COUNTIFS('Kanban Tasks & Subtasks'!$F$2:$F${last_row}, A{r}, 'Kanban Tasks & Subtasks'!$C$2:$C${last_row}, \"Task\")")
            + _formula_cell(f"D{r}", 6, f"COUNTIFS('Kanban Tasks & Subtasks'!$F$2:$F${last_row}, A{r}, 'Kanban Tasks & Subtasks'!$C$2:$C${last_row}, \"Subtask\")")
            + _formula_cell(f"E{r}", 7, f"SUMIFS('Kanban Tasks & Subtasks'!$K$2:$K${last_row}, 'Kanban Tasks & Subtasks'!$F$2:$F${last_row}, A{r}, 'Kanban Tasks & Subtasks'!$C$2:$C${last_row}, \"Subtask\")")
            + _formula_cell(f"F{r}", 8, f"B{r}/$B$10")
            + _inline_cell(f"G{r}", 9, status_notes[st])
            + "</row>"
        )
    s1_rows.append(
        '<row r="10" ht="24" customHeight="1">'
        + _inline_cell("A10", 13, "TOTAL")
        + _formula_cell("B10", 14, "SUM(B6:B9)")
        + _formula_cell("C10", 14, "SUM(C6:C9)")
        + _formula_cell("D10", 14, "SUM(D6:D9)")
        + _formula_cell("E10", 15, "SUM(E6:E9)")
        + _formula_cell("F10", 16, "SUM(F6:F9)")
        + _inline_cell("G10", 13, "Subtask hours rolled up (avoiding double-count with parent tasks).")
        + "</row>"
    )
    s1_rows.append('<row r="12">' + _inline_cell("A12", 3, "2. Breakdown by Epic / Feature Module") + "</row>")
    s1_rows.append('<row r="13" ht="24" customHeight="1">' + "".join(_inline_cell(f"{_col_letter(i)}13", 4, h) for i, h in enumerate(epic_headers, 1)) + "</row>")
    for idx, epic_name in enumerate(epics):
        r = 14 + idx
        s1_rows.append(
            f'<row r="{r}" ht="22" customHeight="1">'
            + _inline_cell(f"A{r}", 17, epic_name)
            + _formula_cell(f"B{r}", 18, f"COUNTIFS('Kanban Tasks & Subtasks'!$B$2:$B${last_row}, A{r}, 'Kanban Tasks & Subtasks'!$F$2:$F${last_row}, \"Done\")")
            + _formula_cell(f"C{r}", 18, f"COUNTIFS('Kanban Tasks & Subtasks'!$B$2:$B${last_row}, A{r}, 'Kanban Tasks & Subtasks'!$F$2:$F${last_row}, \"In Progress\")")
            + _formula_cell(f"D{r}", 18, f"COUNTIFS('Kanban Tasks & Subtasks'!$B$2:$B${last_row}, A{r}, 'Kanban Tasks & Subtasks'!$F$2:$F${last_row}, \"Blocked / Needs Fix\")")
            + _formula_cell(f"E{r}", 18, f"COUNTIFS('Kanban Tasks & Subtasks'!$B$2:$B${last_row}, A{r}, 'Kanban Tasks & Subtasks'!$F$2:$F${last_row}, \"To Do\")")
            + _formula_cell(f"F{r}", 18, f"SUM(B{r}:E{r})")
            + _formula_cell(f"G{r}", 19, f"SUMIFS('Kanban Tasks & Subtasks'!$K$2:$K${last_row}, 'Kanban Tasks & Subtasks'!$B$2:$B${last_row}, A{r}, 'Kanban Tasks & Subtasks'!$C$2:$C${last_row}, \"Subtask\")")
            + "</row>"
        )

    summary_widths = [46, 14, 14, 20, 14, 14, 54]
    s1_cols = "".join(f'<col width="{w}" customWidth="1" min="{i}" max="{i}" />' for i, w in enumerate(summary_widths, 1))
    sheet1_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<sheetPr><outlinePr summaryBelow="1" summaryRight="1" /><pageSetUpPr /></sheetPr>'
        f'<dimension ref="A1:G{summary_last_row}" />'
        '<sheetViews><sheetView workbookViewId="0"><selection activeCell="A1" sqref="A1" /></sheetView></sheetViews>'
        '<sheetFormatPr baseColWidth="8" defaultRowHeight="15" />'
        f'<cols>{s1_cols}</cols>'
        f'<sheetData>{"".join(s1_rows)}</sheetData>'
        '<mergeCells count="2"><mergeCell ref="A2:G2" /><mergeCell ref="A1:G1" /></mergeCells>'
        '</worksheet>'
    )

    # ---- Sheet 2: Kanban Tasks & Subtasks ----
    status_style_map = {"Done": 30, "In Progress": 24, "Blocked / Needs Fix": 36, "To Do": 39}
    prio_style_map = {"Critical": 38, "High": 25, "Medium": 37, "Low": 40}
    s2_rows = [
        '<row r="1" ht="30" customHeight="1">' + "".join(_inline_cell(f"{_col_letter(i)}1", 20, h) for i, h in enumerate(COLUMNS, 1)) + "</row>"
    ]
    for row_idx, item in enumerate(KANBAN_ITEMS, start=2):
        is_parent = item[2] == "Task"
        title_txt = item[3] if is_parent else f"  ↳ {item[3]}"
        max_lines = max(
            math.ceil(len(title_txt) / 34),
            math.ceil(len(item[4]) / 52),
            math.ceil(len(item[8]) / 36),
            math.ceil(len(item[11]) / 30),
            2,
        )
        ht = max(26, min(115, max_lines * 14 + 8))
        if is_parent:
            s_center, s_left_mid, s_left_top, s_hrs = 21, 22, 23, 26
        elif row_idx % 2 == 0:
            s_center, s_left_mid, s_left_top, s_hrs = 32, 33, 34, 35
        else:
            s_center, s_left_mid, s_left_top, s_hrs = 27, 28, 29, 31

        cells = [
            _inline_cell(f"A{row_idx}", s_center, item[0]),
            _inline_cell(f"B{row_idx}", s_left_mid, item[1]),
            _inline_cell(f"C{row_idx}", s_center, item[2]),
            _inline_cell(f"D{row_idx}", s_left_top, title_txt),
            _inline_cell(f"E{row_idx}", s_left_top, item[4]),
            _inline_cell(f"F{row_idx}", status_style_map[item[5]], item[5]),
            _inline_cell(f"G{row_idx}", s_center, item[6]),
            _inline_cell(f"H{row_idx}", prio_style_map[item[7]], item[7]),
            _inline_cell(f"I{row_idx}", s_left_top, item[8]),
            _inline_cell(f"J{row_idx}", s_left_mid, item[9]),
            _num_cell(f"K{row_idx}", s_hrs, item[10]),
            _inline_cell(f"L{row_idx}", s_left_top, item[11]),
        ]
        s2_rows.append(f'<row r="{row_idx}" ht="{ht}" customHeight="1">{"".join(cells)}</row>')

    s2_widths = [12, 34, 11, 38, 56, 20, 14, 12, 42, 18, 11, 36]
    s2_cols = "".join(f'<col width="{w}" customWidth="1" min="{i}" max="{i}" />' for i, w in enumerate(s2_widths, 1))
    sheet2_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<sheetPr><outlinePr summaryBelow="1" summaryRight="1" /><pageSetUpPr /></sheetPr>'
        f'<dimension ref="A1:L{last_row}" />'
        '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen" /><selection pane="bottomLeft" activeCell="A1" sqref="A1" /></sheetView></sheetViews>'
        '<sheetFormatPr baseColWidth="8" defaultRowHeight="15" />'
        f'<cols>{s2_cols}</cols>'
        f'<sheetData>{"".join(s2_rows)}</sheetData>'
        f'<autoFilter ref="A1:L{last_row}" />'
        '</worksheet>'
    )

    # ---- Sheet 3: Kanban Board View ----
    board_cols = [("Done", 41), ("In Progress", 42), ("Blocked / Needs Fix", 43), ("To Do", 44)]
    grouped: Dict[str, List[Tuple[str, str, str, str, str, str, str, str, str, str, float, str]]] = {k: [] for k, _ in board_cols}
    for item in KANBAN_ITEMS:
        grouped[item[5]].append(item)
    max_cards = max(len(v) for v in grouped.values())
    board_last_row = 2 + max_cards

    s3_rows = [
        '<row r="1" ht="34" customHeight="1">' + _inline_cell("A1", 1, "Map2Medic — Visual Kanban Board (Tasks & Subtasks by Status)") + "</row>",
        '<row r="2" ht="28" customHeight="1">' + "".join(_inline_cell(f"{_col_letter(i)}2", st_s, f"{st.upper()} ({len(grouped[st])})") for i, (st, st_s) in enumerate(board_cols, 1)) + "</row>",
    ]
    for card_idx in range(max_cards):
        r = 3 + card_idx
        row_cells = []
        for col_idx, (st, _) in enumerate(board_cols, 1):
            ref = f"{_col_letter(col_idx)}{r}"
            if card_idx < len(grouped[st]):
                it = grouped[st][card_idx]
                txt = f"[{it[0]}] ({it[2]}) {it[3]}\n{it[6]} • {it[7]} • {it[10]:.1f}h"
                row_cells.append(_inline_cell(ref, 46 if it[2] == "Task" else 45, txt))
            else:
                row_cells.append(_empty_cell(ref, 45))
        s3_rows.append(f'<row r="{r}" ht="48" customHeight="1">{"".join(row_cells)}</row>')

    s3_cols = "".join(f'<col width="44" customWidth="1" min="{i}" max="{i}" />' for i in range(1, 5))
    sheet3_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<sheetPr><outlinePr summaryBelow="1" summaryRight="1" /><pageSetUpPr /></sheetPr>'
        f'<dimension ref="A1:D{board_last_row}" />'
        '<sheetViews><sheetView workbookViewId="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen" /><selection pane="bottomLeft" activeCell="A1" sqref="A1" /></sheetView></sheetViews>'
        '<sheetFormatPr baseColWidth="8" defaultRowHeight="15" />'
        f'<cols>{s3_cols}</cols>'
        f'<sheetData>{"".join(s3_rows)}</sheetData>'
        '<mergeCells count="1"><mergeCell ref="A1:D1" /></mergeCells>'
        '</worksheet>'
    )

    workbook_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/relationships" xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<workbookPr /><workbookProtection />'
        '<bookViews><bookView visibility="visible" minimized="0" showHorizontalScroll="1" showVerticalScroll="1" showSheetTabs="1" tabRatio="600" firstSheet="0" activeTab="0" autoFilterDateGrouping="1" /></bookViews>'
        '<sheets>'
        '<sheet name="Kanban Summary" sheetId="1" state="visible" r:id="rId1" />'
        '<sheet name="Kanban Tasks &amp; Subtasks" sheetId="2" state="visible" r:id="rId2" />'
        '<sheet name="Kanban Board View" sheetId="3" state="visible" r:id="rId3" />'
        '</sheets>'
        f'<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="1" hidden="1">\'Kanban Tasks &amp; Subtasks\'!$A$1:$L${last_row}</definedName></definedNames>'
        '<calcPr calcId="124519" fullCalcOnLoad="1" />'
        '</workbook>'
    )

    tmp_fd, tmp_name = tempfile.mkstemp(suffix=".xlsx")
    os.close(tmp_fd)
    Path(tmp_name).unlink(missing_ok=True)
    tmp_path = Path(tmp_name)
    try:
        with zipfile.ZipFile(template_path, "r") as zin, zipfile.ZipFile(tmp_path, "w", zipfile.ZIP_DEFLATED) as zout:
            for info in zin.infolist():
                if info.filename == "xl/worksheets/sheet1.xml":
                    zout.writestr(info.filename, sheet1_xml.encode("utf-8"))
                elif info.filename == "xl/worksheets/sheet2.xml":
                    zout.writestr(info.filename, sheet2_xml.encode("utf-8"))
                elif info.filename == "xl/worksheets/sheet3.xml":
                    zout.writestr(info.filename, sheet3_xml.encode("utf-8"))
                elif info.filename == "xl/workbook.xml":
                    zout.writestr(info.filename, workbook_xml.encode("utf-8"))
                else:
                    zout.writestr(info.filename, zin.read(info.filename))
        shutil.move(str(tmp_path), str(output_path))
    finally:
        tmp_path.unlink(missing_ok=True)


def write_csv_export(csv_path: Path) -> None:
    with csv_path.open("w", newline="", encoding="utf-8-sig") as fh:
        writer = csv.writer(fh)
        writer.writerow(COLUMNS)
        for item in KANBAN_ITEMS:
            writer.writerow(list(item))


def build_workbook(output_path: Path) -> None:
    if HAS_OPENPYXL:
        build_workbook_with_openpyxl(output_path)
    else:
        build_workbook_ooxml(output_path, output_path)


if __name__ == "__main__":
    root_dir = Path(__file__).resolve().parent
    out = root_dir / "Map2Medic_Kanban_Tasks.xlsx"
    build_workbook(out)
    downloads_dir = root_dir / "frontend" / "public" / "downloads"
    downloads_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy2(out, downloads_dir / "Map2Medic_Kanban_Tasks.xlsx")
    write_csv_export(downloads_dir / "Map2Medic_Kanban_Tasks_Latest.csv")
    counts: Dict[str, int] = {}
    for it in KANBAN_ITEMS:
        counts[it[5]] = counts.get(it[5], 0) + 1
    print(f"Generated {out}, {downloads_dir / 'Map2Medic_Kanban_Tasks.xlsx'}, and CSV with {len(KANBAN_ITEMS)} items: {counts}")
