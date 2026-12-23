# Database migration

The new baseline is database/schema.sql. It preserves the original MySQL tables with a pending payment default. Database migrations run through scripts/migrate.mjs using an explicit host/database target, a MySQL lock and checksummed history. The existing auth and admin schema upgrades run first. Their code must remain unchanged after applying the baseline. Add subsequent changes as new SQL files.

| Migration | Effect |
|---|---|
| 001 | Adds checkout_intents and changes the default on bookings.payment_status. Existing rows retain their status. |
| 002 | Stores hashes of revoked user tokens in revoked_sessions. |
| 003 | Binds an actor and retry key to one booking and request fingerprint in booking_intents. |
| 004 | Adds missing checkout OTP and completion timestamp columns when absent. |

Use a separate migration account. Before staging, capture a consistent snapshot of MySQL and private uploads and record checksums. Rehearse restore into an isolated instance. Compare counts, foreign keys, totals, linked prescriptions and attachment access. MySQL DDL may commit independently. If a migration fails, inspect the schema and ledger before replay. Restore to a separate database if needed. Preserve new transaction records for reconciliation. Do not reset a shared database or restore the old paid default.

No production database was changed. The migration command deliberately rejects production. Staging verification on existing data remains required.


## Local continuation

Local development MySQL now has migrations through 017. Migrations 011–017 add frozen booking coordinates, unlinked refund ledgers, durable jobs/support/roster/metrics, cart revisions, package entitlements and funding, scheduled visits, canonical booking fingerprints and reconciliation cursors. Clean disposable initialization, replay and regression tests passed. Applied migrations remain checksummed and immutable. Production schema was not changed.


Migration 018 adds checkout_intents.is_mock/mock_outcome, a scoped index, mock_checkout_reservations and the mock ledger gateway enum value. Applied locally; clean disposable initialization/replay pass. Original sandbox payment rows and reservations are unchanged. Mock data must remain in the isolated development/test database.
