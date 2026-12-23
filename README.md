# Map2Medic — Rapid Clinical Care at Home

Map2Medic combines patient booking, provider visits and an admin console in one React/TypeScript frontend and Node.js/Express backend, backed by MySQL. Express is the sole application backend; `backend/uploads/` contains private documents only.

## Getting started

Use Node 22 and the root `package-lock.json`. Run commands in **this project folder**, not its parent or `frontend/`.

```sh
npm ci
npm run repo:check
npm run lint
npm test
npm run build
```

Follow [local MySQL setup](LOCAL_DB_SETUP.md) and [local execution](LOCAL_EXECUTION.md) for development. Production starts with `npm start` (`server.js` loads the compiled Express bundle). Never run Vite's development server as the production application.

## GitHub contents

The December 19, 2026 preparation measured approximately **38.3 MiB of Git candidates**, compared with a working folder of about **626 MB** before preparation. These are uncompressed source file sizes, not the final compressed Git transfer size. Dependencies and generated files stay local; `.gitignore` does not delete them or reduce local disk usage.

| Push to GitHub | Keep outside GitHub |
| --- | --- |
| `frontend/src/`, runtime public assets, `server/`, `server.ts`, `server.js` | All `node_modules/`, `dist/`, `frontend/dist/`, `dist-server/`, coverage/test output |
| Root/frontend/e2e package files and lockfiles that exist, TypeScript/Vite config | Actual `.env`, `.env.gateway`, `.env.mysql-local` and other private environment files |
| `database/schema.sql`, immutable migrations, baseline, scripts | `backend/uploads/`, database exports, backups, private keys |
| `.github/`, `deploy/`, documentation, sanitized `.env.example` | `.aistudio/`, editor state, checkpoints and source ZIP archives |

Keep the existing source assets and planning documents unless their removal is reviewed separately. The root `generate_kanban_workbook.py` is an optional planning tool, not a live Python backend dependency. No Python runtime is needed to build or serve Map2Medic.

`npm run repo:check` evaluates Git candidates using the ignore rules without initializing a repository. Once Git is initialized, it also catches tracked private/generated files that `.gitignore` alone cannot remove. It checks filenames and sizes, not secret values or past commits. Review `.env.example` and the first staged diff before committing.

Create the repository at **this directory only**, keep it private, then review before the first commit:

```sh
git init -b main
npm run repo:check
git add .
git status --short
git diff --cached --stat
git diff --cached --check
```

After reviewing the staged contents, commit and connect your own GitHub remote. Do not upload the parent `Map2Medic/` directory or manually ZIP the entire working folder. The repository check itself does not create Git metadata, commits, remotes or deployments.

## Hostinger deployment

Your selected target is **hPanel Node.js Web App hosting**. Use an **Express** app at the repository root, Node 22, build `npm run build`, entry file `server.js`, and start `npm start`. Configure secrets in hPanel and use its assigned `PORT`. The output includes both SPAs and the Express API; deploying `frontend/dist/` as a static Vite app alone omits the backend.

**Full production readiness remains blocked by hosting capabilities:** the app accepts incoming WebSockets and runs dispatch/reconciliation work in the server process. Hostinger recommends VPS for incoming WebSockets and always-running workers. Persistent private document storage must also be provisioned outside managed release folders. See [the hPanel deployment checklist](DEPLOYMENT_GUIDE.md#hpanel-nodejs-web-app-target) for configuration and the remaining decisions. The systemd/nginx/SSH deployment files are a separate **VPS-only** path, not hPanel instructions.

## Developer & AI Studio Guidelines
All contributors, developers, and AI coding assistants working on this application must strictly follow the project's engineering, architectural, and UX constitution documented in:

👉 **[`MAP2MEDIC_GUIDELINES.md`](./MAP2MEDIC_GUIDELINES.md)**

### Key Highlights
* **Theme**: Dark-teal gradient (`#073b34` / `#052e28` / `#041f1b`), glassmorphic cards (`bg-white/10 border-teal-400/20`), vibrant emerald CTAs (`#10b981`).
* **Unauthenticated Flow**: `SplashScreen` (Logo ~2s) → `AuthScreen` (Compact zero-scroll Login) → `RoleSelectionScreen` (Patient vs. Nurse) → `SignUpFormScreen` (Dedicated single form) → Redirect to **My Profile**.
* **Authenticated Flow**: Directly lands on **Services (Home)** dashboard (`/home`).
* **GPS & Location**: Precision hardware GPS with OpenStreetMap Nominatim reverse geocoding & live autocomplete search (zero fake mock coordinates).
* **Provider Matching**: Provider locking throughout visit lifecycle (`assigned`/`confirmed` → `on_the_way` → `arrived` → `service_started` → `completed`).

## Tech Stack
* **Framework**: React SPA (Vite)
* **Styling**: Tailwind CSS (`@import "tailwindcss";`)
* **Backend & Database**: Express server (`server.ts`) with MySQL
* **Type Safety**: TypeScript (`tsc --noEmit`)

## Node consolidation

Keep local `.env` files at the project root and preserve private uploaded data. Hosted credentials belong in the server environment. See [deployment and verification](DEPLOYMENT_GUIDE.md), [migration status](MIGRATION_SUMMARY.md) and [API changes](API_DOCUMENTATION.md). Use synthetic data until all cutover checks pass.

See [the 88-item implementation register](ROADMAP_STATUS.md) for scope, unverified changes and outstanding tasks.
