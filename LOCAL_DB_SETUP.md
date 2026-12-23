# Map2Medic | Local MySQL setup on macOS

Use this guide for the first installation or after database migrations change. If MySQL is already running, start with steps 1 and 3, then go to step 5. Leave the Hostinger `.env` unchanged.

## 1. Open the project in Terminal

```bash
cd "/Users/maryam/Documents/ChatGPT/Map2Medic/map2medic_codex"
ls compose.local.yaml scripts/local-db.sh package.json
```

All three files should appear. If you moved the project, use its new folder.

## 2. Check prerequisites

Start Docker Desktop and wait for the engine to run. Install Node.js 22 or newer with npm if needed. The MySQL client runs inside Docker.

```bash
docker --context desktop-linux ps
docker compose version
node -v
npm -v
openssl version
```

An empty container list is fine. On a fresh checkout, install the locked dependencies once with `npm ci`. This replaces any existing `node_modules`.

## 3. Confirm the local target

```bash
bash scripts/local-db.sh validate
```

Expect `127.0.0.1 3307 map2medic_dev`. This validates configuration only. The script generates credentials in `.env.mysql-local` if absent. Keep this private file with the project. Replacing it will not change passwords in an existing MySQL volume.

## 4. Start MySQL and apply migrations

```bash
bash scripts/local-db.sh setup
```

Docker starts MySQL 8.4 with persistent storage. The script waits for readiness, checks authentication, imports `database/schema.sql` into an empty database and runs migrations. On an initialized database it checks for pending migrations. The script uses the migration runner's staging setting with a fixed local target.

Wait for the table count and migration names. This step does not import patient data or create sample accounts.

## 5. Verify the schema

```bash
bash scripts/local-db.sh check
bash scripts/local-db.sh shell
```

Look for `MySQL authentication and ping succeeded.` and a table list. At the MySQL prompt, run these statements individually.

```sql
SELECT DATABASE(), VERSION();
SELECT name FROM schema_migrations ORDER BY name;
EXIT;
```

Confirm the database is `map2medic_dev` and the migration list includes `000_existing_schema`, `001_checkout.sql`, `002_sessions.sql`, `003_booking_requests.sql` and `004_visit_completion.sql`.

## 6. Connect a database client if needed

In DBeaver, choose MySQL. Use host `127.0.0.1`, port `3307`, database and username `map2medic_dev`, and the `LOCAL_PASS` value from `.env.mysql-local`. Select **Test Connection**. Keep the root password private.

## Troubleshooting

| Symptom | Action |
|---|---|
| Docker permission error | Open Docker Desktop and retry step 2 in Mac Terminal. Check `docker context ls` for `desktop-linux`. |
| Port already allocated | Run `lsof -nP -iTCP:3307 -sTCP:LISTEN` and identify the conflicting service before stopping it. |
| Access denied | Check that the original local credentials file matches the existing volume. Restore the file from a private backup if available. |
| Existing tables without migration history | Stop and inspect the schema before applying changes. Preserve the volume and avoid forcing initialization. |

Continue with **LOCAL_EXECUTION.md**. To stop MySQL while preserving data, run `bash scripts/local-db.sh stop`. Avoid `docker compose down -v`, which can remove stored data.
