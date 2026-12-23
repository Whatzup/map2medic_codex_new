# Map2Medic | Run locally on macOS

These steps use the existing local database on port 3307 and the verified project-root `.env.local`. One command starts the Express API and Vite frontend together. For first-time Docker/database provisioning, see **LOCAL_DB_SETUP.md**.

For the current Mac checkout, select the working Node 22 binary before running npm commands:

```bash
export PATH="/opt/homebrew/opt/node@22/bin:$PATH"
```

If `package-lock.json` is absent, run `npm install` once in the project root to create it and install dependencies. Once a valid lockfile is present, `npm ci` is available for clean installs. The commands below explicitly load `.env.local`. The alternative `npm run dev:local` Docker launcher instead requires the original `.env.mysql-local`; it was absent at the final check. Do not regenerate credentials against an existing Docker volume.

## 1. Open Terminal and check MySQL

Start Docker Desktop. In Terminal, run each command in order.

```bash
cd "/Users/maryam/Documents/ChatGPT/Map2Medic/map2medic_codex"
M2M_LOCAL_DB=1 node --env-file=.env.local --import tsx scripts/db-check.mjs
```

If you see a successful ping and tables, continue to step 2. If MySQL is stopped, start the existing Map2Medic MySQL container in Docker Desktop. Resolve any errors before starting the application. A fresh database needs the separate setup guide; preserve existing local credentials and data.

## 2. Start the application

```bash
M2M_LOCAL_DB=1 node --env-file=.env.local --import tsx server.ts
```

Leave this Terminal window open. `M2M_LOCAL_DB=1` validates the fixed local target `127.0.0.1:3307/map2medic_dev` and skips normal backend/project dotenv files. Node loads `.env.local` before imports. Payment-only settings are loaded from `.env.gateway`/`.env.local`. The app binds to `127.0.0.1:3000` and serves the frontend and API together.

## 3. Verify the API in your browser

1. Open [API health](http://127.0.0.1:3000/api/health) to confirm Express responds.
2. Open [Database readiness](http://127.0.0.1:3000/api/ready) to check connectivity, required tables and migration history.
3. Confirm HTTP 200, `"isDbAvailable": true` and the configured MySQL engine. The launcher validates the exact local database target.

For an HTTP status and response body, run this in a second Terminal window.

```bash
curl -i http://127.0.0.1:3000/api/ready
```

## 4. Open Map2Medic

Visit [Map2Medic locally](http://127.0.0.1:3000). Check that the home screen loads without a database error. Use synthetic records only. A new schema may have no services or accounts. Readiness does not verify OTP delivery, payments or booking flows.

## 5. Stop and restart

1. Press **Control + C** in the server Terminal to stop Express and Vite.
2. To stop MySQL too, stop the existing Map2Medic database container in Docker Desktop.
3. Next time, repeat the database check and start commands. Local records persist. The direct `.env.local` startup uses the secrets in that private file. Restart after changing backend source or an environment file.

## Troubleshooting

| Symptom | Action |
|---|---|
| Connection refused on port 3000 | Check the server Terminal for a startup failure and keep it open. |
| Port 3000 already in use | Run `lsof -nP -iTCP:3000 -sTCP:LISTEN`. Stop the earlier development server with Control + C if it is yours. |
| HTTP 503 with SCHEMA_MISSING | Stop the app, run `bash scripts/local-db.sh setup`, verify the migration list, then restart. |
| Hostinger appears in the readiness response | Stop testing. Check which process owns port 3000 and restart using step 2. |
| Checkout says unable to check previous payments | If /api/checkout/drafts returns 404, the running backend is older than the frontend. Stop the old server with Control+C, run npm run dev:local and sign in again. A 401 means the session needs a fresh sign-in; a 503 requires checking database readiness. |
| Missing module | Run `npm ci` in the project folder to reinstall locked dependencies, then retry. |

## Active mock payments

Local development now uses PAYMENT_GATEWAY=mock and PAYMENT_MODE=mock from .env.gateway. Run npm run dev:local, sign in again if prompted and open checkout. The page displays “Mock gateway · Local testing only” and offers successful, declined and cancelled payment simulations. No card, bank account, PayU page or Razorpay script is used. Normal booking, dispatch, tracking, visit completion, refund and package workflows remain available for testing.

Mock captures/refunds have distinct references and payment_transactions.gateway_name=mock. Separate mock reservations preserve the earlier PayU checkout for later. Mock mode is restricted to map2medic_dev on loopback port 3307 or the explicitly allowed disposable test databases. Startup rejects mock payments in production or against another database. Cash remains a separate booking method.

npm run payment:check reports LOCAL_MOCK_NO_EXTERNAL_GATEWAY with gatewayRequestAttempted false. This reports the selected gateway, not completion of a payment or a database readiness test. New mock payments require choosing an outcome. A decline can be retried; cancellation releases only the mock reservation and requires a new checkout reference. Already captured simulations are idempotent and cannot be cancelled by sending a later decline outcome; use the refund workflow.

## Paused PayU sandbox reference

The original .env.gateway merchant settings are preserved as comments. PayU remains paused while its restriction is resolved. Keep this reference commented during mock testing.

```dotenv
# PAYMENT_GATEWAY=payu
# PAYMENT_MODE=sandbox
# PAYMENT_ENABLED=true
# PAYU_MODE=test
# PAYU_MERCHANT_KEY=your_matching_test_key
# PAYU_MERCHANT_SALT=your_matching_test_salt
# PAYU_SUCCESS_URL=https://test-payment-middleware.payu.in/simulatorResponse
# PAYU_FAILURE_URL=https://test-payment-middleware.payu.in/simulatorResponse
# PAYU_SANDBOX_PAUSED=0
```

Once PayU confirms testing can resume, stop the app, comment/remove the active mock selection, restore the sandbox selection and uncomment the retained merchant/return settings. Confirm the matching Test-mode key/salt. Check credentials once while the backend is stopped, then restart. Reopen the saved original sandbox checkout so it receives freshly generated fields. Complete or cancel active mock visits before returning to sandbox testing. Keep mock data in the local development database.

The local launcher loads only allowlisted payment settings from .env.gateway and .env.local. Process settings take priority; .env.local overrides .env.gateway. Production .env stays isolated. Both http://127.0.0.1:3000 and http://localhost:3000 are allowed local browser origins. Changes to backend code or environment files require restart. PayU's public simulator return page supports localhost frontend testing; localhost itself is not a public return endpoint. Reference: https://docs.payu.in/docs/payu-hosted-checkout-faqs

## Configuration boundaries and new flows

.env.mysql-local contains LOCAL_ROOT and LOCAL_PASS for local Docker MySQL. It does not configure staging or the payment gateway. .env.gateway and .env.local supply only the allowlisted local sandbox settings described above. Production .env remains isolated from dev:local.

After pulling this change, stop the local app, run npm run db:local:migrate and restart npm run dev:local. Migrations through 018 are required. The patient profile now contains three-visit package purchase, credit balances, scheduling and support requests. Finance can review original unlinked/package refund references. Operations can assign support cases, manage duty shifts and record safety handovers. These local flows still need external gateway and hosted acceptance.


## PayU invalid-request restriction

If PayU displays “Invalid requests limit reached”, stop retries and contact PayU using the support address on its page. The message alone does not establish which merchant/IP limit applies or its reset time. Keep the local gateway paused with PAYU_SANDBOX_PAUSED=1 in .env.gateway. Restart after changing the flag. This blocks new PayU checkout requests and external verification, including the reconciliation worker, while retaining existing payment/checkout records. The diagnostic reports PAUSED with gatewayRequestAttempted false.

Authentication rejection (for example Invalid Hash), HTTP 429 and the provider's invalid-request-limit response also hold further backend PayU calls for the current server process. Concurrent inquiries are serialized and bounded. Ordinary unpaid/not-found results do not cause this hold. The page opened directly at PayU is outside these backend controls; do not resubmit an already opened form while troubleshooting.

Ask PayU support to confirm the sandbox merchant status and how to clear the restriction. Provide the transaction reference, environment, error and occurrence time; keep the salt secret. Once PayU confirms testing can resume, keep the backend stopped, confirm the matching Test-mode key/salt, set PAYU_SANDBOX_PAUSED=0 and run payment:check once. Start dev:local only after the inquiry is accepted. If it is rejected, restore the pause before starting the backend. Do not clear checkout records or mark them paid to bypass the block.
