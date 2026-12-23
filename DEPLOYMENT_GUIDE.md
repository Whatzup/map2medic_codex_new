# Map2Medic deployment

## hPanel Node.js Web App target

The selected hosting target is hPanel Node.js Web App hosting. The existing `deploy/hostinger_deploy.sh`, `deploy/map2medic.service`, `deploy/nginx.map2medic.conf` and SSH deployment job are **VPS-only**. Do not run them on hPanel or enable `NODE_CUTOVER_APPROVED` for hPanel. GitHub pushes currently verify code; the optional VPS job requires a manual workflow and its separate approval flag.

### Build and startup settings

| Setting | Map2Medic value |
| --- | --- |
| Framework | Express (backend), not frontend-only Vite |
| Repository/root directory | Project root containing `server.js` and root `package.json` |
| Node / package manager | Node 22 / npm; install from root `package-lock.json` with `npm ci` |
| Build | `npm run build` (generates both frontend and server bundles) |
| Entry file / start | `server.js` / `npm start` |
| Runtime | `NODE_ENV=production`; let hPanel supply `PORT`; bind to `0.0.0.0` (default) |
| API origin | `VITE_API_BASE_URL=/api` for the same domain |

If hPanel requires an output directory for Express, retain the application root and the entry file; do not publish only `frontend/dist`. Verify the actual generated release retains `server.js`, `dist-server/` and `frontend/dist/` (or `dist/`). There is no production Python/Passenger/FastAPI step.

Import the private GitHub repository through hPanel. Use a staging branch/domain and turn off hPanel auto-deployment while verifying; its direct Git integration is independent of GitHub Actions and can deploy a push before CI finishes. After CI passes, select that tested revision for a manual hPanel deployment. Record the revision in `BUILD_ID` and verify it through health endpoints. Do not connect production credentials to pull request previews.

### Automatic migrations on hPanel staging

Use the normal build and entry settings above. Copy the settings from the private deploy/hpanel/.env into hPanel. The file is ignored by Git. Set AUTO_MIGRATE=true, MIGRATION_ENV=staging, MIGRATION_USER equal to MYSQL_USER, and MIGRATION_TARGET equal to the literal host:port/database (for example 127.0.0.1:3306/my_test_db). Use an isolated staging account with schema privileges. Do not enable this against production. Keep the migration SQL, scripts, server sources and tsx dependency in the release.

On each server.js launch, the app verifies the manifest, checks the target and existing history under a database lock, applies outstanding migrations in order, then runs the compiled release check before listening. A failure blocks startup. Check the startup logs and /api/ready. A restart with no changes should report zero pending migrations. The build itself never connects to MySQL.

An empty database requires npm run db:migrate -- --initialize once with staging credentials. For an existing untracked database, review and baseline it manually before enabling automation. Never initialize over existing tables. Back up before deploying schema changes and pause incompatible older writers. DDL may commit partially. On failure inspect schema_migrations and the actual schema before retrying. Never edit applied migration files. For each new migration regenerate server/migrationManifest.ts using node scripts/migration-manifest.mjs and commit both files. Keep AUTO_MIGRATE=false for manual production releases.

### Environment and persistent documents

Use the sanitized `.env.example` as a list of settings, not a production credentials file. Enter actual secrets in hPanel's Environment variables. Configure the real MySQL host/user/password/database, distinct authentication secrets, exact HTTPS `APP_URL` and `ALLOWED_ORIGINS`, real SMTP/auth integrations and the applicable gateway settings. Never copy local mock payment settings or use localhost return URLs in production. Browser `VITE_*` values are public build-time configuration; changing them requires rebuilding. Remote MySQL connections require verified TLS and the trusted CA when applicable.

The app now accepts an optional **absolute `UPLOADS_ROOT` outside the application release**. Locally it still defaults to `backend/uploads/`. Provision a private persistent directory permitted by the hosting account, outside both the managed release and `public_html`; set its actual path in hPanel. Do not use an example username/path unchanged. Copy existing `prescriptions/` and `credentials/` subfolders without changing stored filenames, keep required decryption keys, and verify permissions, authenticated downloads, backups and recovery. Never commit these documents or make the directory a static web root. If hPanel cannot provide writable persistent private storage, choose separate private storage before production; this change does not add an object-storage adapter.

### Hosting capability blockers

The current server accepts WebSocket connections and starts dispatch/background cycles every three seconds. Hostinger's [current Node.js hosting guide](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/) recommends VPS for incoming WebSockets and always-running workers; it also documents replaceable managed release folders. HTTP build/start compatibility does **not** establish full application compatibility.

Before production, either move this complete backend to a suitable VPS, or separately implement and verify an hPanel-compatible deployment architecture for real-time delivery and reliably scheduled background work. Existing client polling does not replace server dispatch/payment reconciliation. Do not silently disable jobs or claim a successful home-page load proves booking safety. No such architecture migration or hosted verification has been performed in this preparation.

### Release checks

Preparation removed an old source ZIP from `frontend/public/assets/aistudio/` into ignored local `internal/archives/`. The archive included an environment file with `GEMINI_API_KEY` and `APP_URL` entries. Their values were not printed or used. If an older build containing that archive was hosted, remove the publicly served archive and cached copies, and rotate any real credential it contained. The current public source and rebuilt outputs contain no ZIP archive; future archive/config leaks fail the public-asset check.

1. Pass repository, type, unit, DOM, isolated-MySQL, build and smoke checks in CI.
2. Back up the target database/private storage; review and apply the immutable schema through **023** using the separately authorized production migration process. Do not copy the local development database or alter migration digests.
3. Run `npm run validate:production` against the built candidate with the real target environment, then verify `/api/health`, `/api/v1/health`, `/api/ready` and `/api/v1/ready`. Health must report the expected revision and readiness must confirm DB/schema availability; health alone is insufficient.
4. Verify uploads survive redeployment and rollback, authorized image/PDF viewing works, and unassigned providers are denied. Exercise OTP check-in, vitals save/reload, both completion orders and final read-only state with synthetic users.
5. Verify real-time updates, process restarts/idle periods, dispatch jobs, payment reconciliation, monitoring and rollback on the actual plan. Resolve the capability blockers above before routing clinical traffic.

## Deployment rehearsal / VPS alternative

Use a fresh Node 22 environment with MySQL 8.4 and npm 10.9.2. Keep all credentials outside version control. Set DATABASE_URL, JWT_SECRET, ADMIN_JWT_SECRET, APP_URL, ALLOWED_ORIGINS and BUILD_ID in the process. Use separate staging credentials, isolated storage and synthetic users. Set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET only for the test gateway.

```sh
npm ci
npm run lint
npm test
npm run test:parity
npm run build
npm run test:smoke
```

Configure TELECONSULT_DOCTOR_ID only after verifying the assigned clinician and their eligibility. The service rejects a missing or unavailable supervising clinician.

For an **empty disposable** local database called m2m_ci set DATABASE_URL to its local test account first. Do not point at a shared database.

```sh
export MIGRATION_ENV=test
export MIGRATION_TARGET=127.0.0.1:3306/m2m_ci
npm run db:migrate -- --initialize
npm run db:migrate
npm run test:mysql
npm start
```

For a restored staging schema set MIGRATION_ENV=staging and MIGRATION_TARGET to the matching host:port/database. Omit --initialize. Run migrations using a separate identity before startup. Check build identity, readiness, private files, web sockets and a full patient/provider workflow through the public proxy.

The included service template requires a Linux VPS with systemd, Node at /usr/bin/node, service user www-data and root /var/www/map2medic. Verify the actual Hostinger plan. Use the Node service on port 8001. Install the protected root .env before deployment. Move required values from earlier hosting configurations into that file or the service environment. Never expose the source tree or backend/uploads as a web root. Configure TLS, origin allowlists, forwarded headers and WebSocket upgrades. Confirm the account can write only the intended private upload directories.

Production deploy requires a manual main-branch workflow, NODE_CUTOVER_APPROVED=true and the production environment. Leave it disabled during verification. The deployment script verifies the expected revision and readiness. CI writes the tested commit to dist-server/BUILD_ID. The launcher reads this file. Retain a separate previous release and database snapshot before promoting. On failure stop the new process, restore the last verified release and compatible data snapshot in isolation, reconcile intervening payments and repeat the checks before routing users.

## Public verification

Check /api/health and /api/v1/health for runtime express and the exact tested buildId. Both /api/ready and /api/v1/ready must return HTTP 200 with isDbAvailable true. A missing route blocks promotion. Confirm the public proxy reaches the same release as loopback.

Use a clean release directory. The workflow excludes private storage and environment files and leaves old remote files in place. Restore or mount private storage at backend/uploads and test authenticated downloads. Confirm the active service and proxy before retiring any old remote launchers. Keep a verified rollback copy. Keep one application process until cross-instance WebSocket delivery is implemented. MySQL job claims coordinate background execution. The migration runner is restricted to test and staging. Production schema changes require a separately reviewed rollout.

## Versioned deployment prerequisites

The manual production workflow expects HOSTINGER_APP_DIR=/var/www/map2medic, a trusted HOSTINGER_KNOWN_HOSTS entry verified independently, SSH access and the updated systemd template. It cannot bootstrap the older directory layout. Provision releases/, shared/.env and shared/uploads/ first. Restore and verify a known-good previous Node release including dist-server/BUILD_ID, then point current to that directory. Both uploads and the environment must be accessible to the service identity. The Linux host needs flock, GNU mv, systemd and Node 22. Confirm that the server can probe its own public HTTPS domain and both API aliases without caching. Configure the release environment with distinct JWT_SECRET and ADMIN_JWT_SECRET values of at least 32 characters, HTTPS APP_URL and MYSQL_SSL_MODE=verify for remote databases. MYSQL_SSL_CA_PATH may point to a trusted CA. Run npm run validate:production on the built candidate with the target configuration.

Use a separately authorized migration process. Review existing checkout exceptions and open escalations before migrating. Apply through 023 and validate compatibility with the rollback release. The deploy script uses one scheduler, switches the current symlink and restarts the service. This may cause brief downtime. It restores the previous application on restart or probe failure. Database migrations are never automatically reversed. If rollback verification fails keep traffic off the unhealthy service, inspect service logs, compare the build and migrations, and reconcile captured payments before restoring traffic.

For incidents, inspect /api/admin/operations with super-admin credentials. Check lastSuccess and failures for both workers, expired offers, alerts, unresolved payments and finance actions. Inspect the original gateway transaction before retrying a charge or refund. REQUEST_LOGS=1 enables route-level structured timing logs. The hosted workflow and real rollback still require staging verification.

## New runtime dependencies

Migrations 011–018 add frozen booking locations, unlinked refund history, jobs, support cases, safety roster, metric snapshots, cart revisions, packages, scheduled visits and reconciliation cursors. Readiness and release checks require their digests and columns. Do not revert database migrations as part of application rollback. Rehearse compatibility with the actual rollback release on staging.

Migration 019 adds persisted check-in OTP proof; 020 preserves decimal vital precision. Both are required by the current provider visit workflow and schema probes. Migration 021 adds the multi-select feedback categories JSON column and backfills the existing category; apply it before deploying this release. The original category remains available for older readers.

Optional private storage settings are FILE_ENCRYPTION_KEY_BASE64 (32 random bytes encoded in base64), FILE_KEY_ID, FILE_DECRYPT_KEYS (JSON mapping of old key IDs to base64 keys), FILE_ENCRYPTION_REQUIRED=1, FILE_SCANNER_PATH (absolute executable clamscan path) and FILE_SCAN_REQUIRED=1. Store keys outside source control, retain old decryption keys and verify backup recovery before rotating. Existing files are not automatically rewritten or scanned. Configure retention with the data owner before deletion.

For a local-only encrypted backup, provide BACKUP_KEY_BASE64 securely to scripts/backup-local.mjs, then use create with a new encrypted filename outside the application directory. Use verify with that filename to restore into a randomly named disposable schema and temporary upload directory. Verification compares row data/counts and upload hashes, then removes the clone. Keep the key separately from backups. This tool targets loopback port 3307/map2medic_dev only, has memory limits and rejects routines/triggers. Use a reviewed streaming/offsite system for production backups.

Operations exposes support assignment, duty shifts and safety handover/reopening. Set actual primary/backup coverage and rehearse response before enabling clinical traffic. Reminders remain in-app. An external watchdog and escalation channel are still required. No automatic approval or live refund capability is implied by the local test gateway.


The local mock gateway requires migration 018 and is forbidden in production. Do not copy the development database or enable mock/mock configuration during promotion. The schema addition is compatible with real sandbox configuration, but mock data is not production funding. PayU remains paused and its local credentials commented until the provider confirms testing can resume.

Migration 022 adds nullable `patients.age_years` for explicitly entered ages when DOB is unknown. Apply it before this release; existing DOBs and family records are preserved. DOB-derived ages take precedence. Parent uniqueness is enforced by account-locked create/update transactions, without deleting existing family profiles.

### Migration 023
Back up vitals and pause old writers before upgrading. Check for any booking linked to multiple patient IDs and resolve those discrepancies before migration. Migration 023 retains the latest recorded_at per booking, breaking ties by descending ID. Unlinked readings remain independent. Deploy the updated API before resuming writes. Older insert-only releases cannot edit a visit with an existing row under the new unique key.
