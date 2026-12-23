# Map2Medic — Complete Project File Structure & Documentation

This document provides a comprehensive inventory of all directories and files within the Map2Medic codebase, categorized by their architectural role and operational purpose.

---

## 1. Node application

- server.ts and server.js compose and start the Express deployment.
- server/routes, server/services and server/middleware contain API logic.
- database/schema.sql and database/migrations define the Node database.
- scripts and server/tests contain migration, inventory and regression checks.
- scripts/route-baseline.json records the 233 required HTTP operations.
- backend/uploads contains private files and must survive cutover.

## 🎨 2. Standalone Frontend (`/frontend`)
*Decoupled client web application optimized for Hostinger Apache SPA hosting.*

| File Name | Architectural Role | Purpose & Description |
| :--- | :--- | :--- |
| **`frontend/src/api/client.ts`** | Centralized API Client | Typed HTTP client exposing methods (`getCategories`, `getServices`, `getSpecialists`, `createBooking`, `getBooking`, `updateBookingStatus`, `getLiveTracking`) to communicate with backend APIs. |
| **`frontend/public/.htaccess`** | Apache SPA Rules | Apache `mod_rewrite` rule configuration allowing deep route rendering without 404 errors on Hostinger web hosting. |

---

## 📱 3. Core Mobile Flow & UI Components (`/src/components/`)
*Modular React UI components implementing the 5-screen patient delivery experience.*

| File Name | UI Purpose | Description |
| :--- | :--- | :--- |
| **`src/components/PhoneFrame.tsx`** | Viewport Frame | Realistic 3D smartphone frame with screen bezel, top status bar (time, 5G, battery), and front camera punch hole. |
| **`src/components/HeaderBar.tsx`** | Top Header | Delivery location picker (*HOME • BIS DLF Phase 5, Gurugram*) and 1-tap `1-800-MAP2MEDIC` helpline button. |
| **`src/components/BottomNavBar.tsx`** | Navigation Bar | 4-tab bottom navigation bar (`Home`, `Book Visit`, `Orders`, `My Profile`). |
| **`src/components/Screen1Home.tsx`** | Screen 1 View | Home screen with service search, 6 service categories, injection service cards, and interactive hand-tap prompt. |
| **`src/components/Screen2Cart.tsx`** | Screen 2 View | My Cart screen showing items, quantity +/- steppers, item deletion, auto-assignment notice, and bill breakdown (subtotal + fee). |
| **`src/components/Screen3Assignment.tsx`** | Screen 3 View | Booking Confirmed screen with Booking ID `#TX-2058-6718`, 5-step status tracker, interactive radar scanner, and 2x2 criteria grid. |
| **`src/components/Screen4Tracking.tsx`** | Screen 4 View | Live Tracking screen with ETA 18 mins, assigned specialist profile (Amit Kumar, RN), live route map, and call/chat triggers. |
| **`src/components/Screen5ServiceStarted.tsx`** | Screen 5 View | Service Started screen with elapsed timer, interactive 3-step progress checklist (Injection, Lab, Physio), and confetti completion trigger. |
| **`src/components/PanoramicFlowView.tsx`** | Panoramic View | Side-by-side showcase rendering all 5 mobile screens horizontally with connecting green flow arrows. |
| **`src/components/LiveLocationMap.tsx`** | Animated Route Map | Interactive map with city grid, green route polyline, destination home pin, and moving specialist scooter marker. |
| **`src/components/RadarScanner.tsx`** | Sonar Animation | Animated radar dish searching nearby certified specialists in DLF Phase 5 with candidate nodes. |
| **`src/components/MedicalIllustrations.tsx`** | Vector Illustrations | Custom SVG vector graphics for category icons (Syringe, Bandage, BP Monitor, Test Tubes, Physio, Elder) and procedure cards. |
| **`src/components/Modals.tsx`** | Dialog Modals | Interactive popup dialogs for Voice Call, Live Messaging, Specialist Profile details, and Address Selection. |

---

## 📑 4. Secondary UI Views & Utility Components (`/src/components/`)

| File Name | Purpose & Description |
| :--- | :--- |
| **`src/components/Header.tsx`** | Desktop navigation header with logo, search, and notification bell. |
| **`src/components/Footer.tsx`** | Site footer containing brand links, copyright, and emergency contact. |
| **`src/components/Map2MedicLogo.tsx`** | Scalable brand logo SVG renderer. |
| **`src/components/NotificationDropdown.tsx`** | Drawer displaying patient updates and appointment notifications. |
| **`src/components/OfflineIndicator.tsx`** | Network connectivity status banner. |
| **`src/components/PWAInstallButton.tsx`** | Progressive Web App in-app installation prompt. |
| **`src/components/ServiceIcon.tsx`** | Dynamic category icon selector. |
| **`src/components/ToastContainer.tsx`** | Floating toast alert notification container. |
| **`src/components/charts/VitalsTrendChart.tsx`** | Line chart component visualizing historical patient vitals trends. |
| **`src/components/views/`** | Portal views (`AdminPortalView.tsx`, `PatientPortalView.tsx`, `ProviderPortalView.tsx`, `NearbyView.tsx`, `AllScreensView.tsx`). |
| **`src/components/modals/`** | Secondary modals (`AuthModal.tsx`, `VisitDetailsModal.tsx`, `ActiveBookingGuardModal.tsx`). |
| **`src/components/onboarding/`** | Onboarding screens (`AuthScreen.tsx`, `RoleSelectionScreen.tsx`, `SignUpFormScreen.tsx`). |

---

## 🌉 5. Root Project & AI Studio Preview Server

| File Name | Role | Purpose & Description |
| :--- | :--- | :--- |
| **`server.ts`** | Preview Gateway | Express server mounting Vite middleware in dev to serve the SPA on port 3000 while providing `/api/v1/*` preview endpoints. |
| **`src/App.tsx`** | Application Root | Main React app component managing view mode toggles (*Panoramic* vs *Simulator*), screen transitions, and global state. |
| **`src/main.tsx`** | Entrypoint | React 19 client mounting script. |
| **`src/index.css`** | Global Styles | Tailwind CSS framework imports and custom scrollbar/animation styles. |
| **`src/types.ts`** | TypeScript Types | UI data interface definitions (`ServiceItem`, `CartItem`, `Specialist`, `ServiceProgressItem`, `ChatMessage`). |
| **`src/data/mockData.ts`** | Sample Data | Mock catalog datasets and fallback care records. |
| **`src/data/flowMockData.ts`** | Flow Sample Data | Initial mock datasets specifically for the 5-screen mobile delivery flow. |
| **`vite.config.ts`** | Bundler Config | Vite configuration with React and Tailwind CSS plugins. |
| **`tsconfig.json`** | TypeScript Config | TypeScript compiler flags and path aliases. |
| **`package.json`** | Manifest | Project dependencies and npm scripts (`dev`, `build`, `lint`, `clean`). |
| **`index.html`** | HTML Root | Single-page application entry point HTML template. |
| **`metadata.json`** | Metadata | Application name and description metadata for AI Studio. |
