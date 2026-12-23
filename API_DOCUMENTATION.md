# Node API changes

Use BACKEND_PARITY_AUDIT.md for the complete method and path inventory. Most patient routes use a verified m2m_token cookie or bearer token. Admin permissions use a staff bearer token. WebSocket clients need the same session and an allowed browser origin.

| Operation | Behavior |
|---|---|
| GET /api/health, /api/v1/health | Runtime, buildId and process status. Does not establish database availability. |
| GET /api/ready, /api/v1/ready, /api/db-status | HTTP 200 for a responding database with required tables. HTTP 503 otherwise. |
| POST /api/auth/logout | Revoke the presented session and clear the auth cookie. |
| GET /api/bookings and /api/bookings/:bookingId | Patient or assigned provider scope. Use dedicated admin endpoints for staff. |
| POST /api/checkout/pending or /api/v1/checkout/pending | Patient only. Send items, amount in paise, familyMemberId and prescription references as for a new order. Returns pending null or the oldest unlinked capture with receipt, orderId, amount, method and resumable. |
| POST /api/payments/create-order | Send a UUID receipt, method (upi, card, wallet or net_banking), amount in paise and items containing serviceId, quantity and optional pack3 pack. Server prices the cart. Only test gateway credentials are accepted. |
| POST /api/payments/verify | Send orderId, paymentId and signature. Verifies the order and queries gateway capture details. |
| POST /api/payments/webhook | Send raw JSON with x-razorpay-signature. Only verified payment.captured events update checkout intents. |
| POST /api/bookings | Send bookingItems, method in paymentMethod, gatewayOrderId for online payments, and requestKey or Idempotency-Key. Reuse the same key for retries. Different intents sharing a key return 409. |
| GET /uploads/prescriptions/:file or /uploads/credentials/:file | Requires authorized ownership or credential verification access. |
| POST /api/admin/clean-db | Removed from both servers. |

Booking amounts use rupees. The current cart fee is ₹30. The three-visit course rounds the 15% discount to the nearest rupee. Unrecognized quotes or differing totals are rejected. Legacy duration, urgency and custom-discount checkouts require parity review. Cash stays pending. Paid cancellation goes to refund_pending until reconciliation. No real refund is initiated here.

## Interrupted checkout

Apply migration 007 before starting the updated application. On opening checkout, check for pending captures. When resumable is true, ask the patient to confirm their current visit and address. Submit the booking using the original receipt as requestKey, orderId as gatewayOrderId and method as paymentMethod. The transaction checks the current quote, recipient, prescriptions and recorded capture. Keep the same booking payload on retry.

A mismatched or historical capture without recovery metadata requires review. New online orders are blocked while a capture remains unlinked. An order without a verified capture is outside this recovery flow. Never assume an uncertain gateway response means a payment failed.

## Checkout and finance changes

Requests for new bookings must supply Idempotency-Key, requestKey or a stable client ID. Keep the original receipt returned by create-order even if another browser initiated it. New orders use a deterministic v2 invoice identity. A saved order can be reused for the same patient and invoice. Captured transactions awaiting review are returned in captures, with the first matching payment preferred. A different cart or an uncertain order can prevent new online checkout until reconciliation. Do not remove the reservation on timeout.

The admin routes below require a valid admin bearer token. Payments operations require payouts/approve. Financial requests use amounts in integer paise and a unique reference of 8–40 letters, digits, hyphens or underscores. Never use a new reference to retry an uncertain submission.

| Method and path | Request or behavior |
|---|---|
| GET /api/admin/payments/reconciliation | Pass after equal to the preceding nextCursor to continue in receipt order. Includes missing order responses older than a minute. |
| POST /api/admin/payments/reconcile-order | receipt and orderId. Checks the original Razorpay test order against the gateway before attaching it. Does not mark it paid. |
| POST /api/admin/payments/refunds | bookingId, amountPaise, reference and reason. Only cancelled or unassigned Razorpay test bookings are eligible. Repeat the same request to query an existing refund. If the original submission timed out, add the gateway refundId after manual investigation. |
| POST /api/admin/payments/remittances | bookingId, amountPaise, reference, reason and platformReceived true. Only after finance verifies actual platform receipt of the entire cash balance or the approved add-on balance for a completed visit. Never count cash still held by a provider. |
| GET /api/admin/operations | Super-admin only. Process-local worker status, financial exceptions, overdue offers and open alerts. |
| POST /api/admin/safety/escalations/:id/resolve | Requires bookings/write and the assigned operator or super-admin. Acknowledgement is a separate step. |

PayU test checkout uses a hosted form and explicit server verification. The return page is informational. Only server-verified captures can fund bookings. Refund requests for PayU and live gateways are unsupported. A durable worker polls known pending Razorpay test refunds. Unknown refund IDs still need manual investigation.

## Saved visit restoration

New online checkouts accept bookingDraft with patientName, patientPhone, patientAddress, addressId, patientLat, patientLng, timeSlot, assignmentMode, selectedProviderId, medicalNotes, familyMemberId and prescriptionIds. The server derives ownership, priced items, amount and payment method. It preserves an immutable snapshot for the current immediate-visit flow. Resuming a paid visit revalidates current service prices, ownership, prescriptions, address availability and dispatch eligibility. A changed price or unavailable resource requires review and leaves the capture available for reconciliation. Existing v2 reservations remain on the earlier recovery flow.

| Method and path | Behavior |
|---|---|
| GET /api/checkout/drafts | Patient only. Lists owned unlinked saved visits with their original recipient, address, instructions, services, method and payment state. Also available under /api/v1. |
| POST /api/checkout/resume | Patient only. Send the original receipt. Restores the saved server payload and creates a booking using the recorded capture. Additional browser fields cannot replace the saved visit. Repeated requests return the same booking. Also available under /api/v1. |
| GET /api/admin/payments/actions | Requires payouts/approve. Lists finance action history, including state and original reference. Continue using after=nextCursor. |

The admin Finance tab exposes checkout exceptions, action history, refunds, order recovery and verified platform remittance. It retains the original reference and amount after submission. Continue uncertain requests using that same reference. Paid drafts can be recovered from the patient home banner even after the current cart changes. Ready drafts can reopen the original gateway order. Uncertain reservations remain blocked pending investigation. Package redemptions can specify a future scheduledAt timestamp. Immediate visits retain their existing flow.

## Packages, support and operations

All patient/provider routes below require the authenticated owner. New routes use /api; no /v1 alias is implied. Monetary refund inputs use integer paise. Retain the original requestKey or financial reference after an uncertain result.

| Method and path | Behavior |
|---|---|
| GET /api/packages | Patient package balances and redemption history. |
| POST /api/packages/purchase | receipt of an owned, verified PACKAGE capture. Concurrent/repeated finalization returns one package. |
| POST /api/packages/:id/redeem | requestKey, optional owned addressId, prescriptionIds and future scheduledAt in ISO format with timezone. One visit consumes one slot. Retry the original key. |
| GET /api/support/cases | Patient/provider's own requests. |
| POST /api/support/cases | category PAYMENT, REFUND, BOOKING, DOCUMENT or OTHER; short subject; optional owned receipt. |
| GET /api/support/cases/:id | Owned case and public update timeline. |
| GET /api/admin/support/cases | bookings/write queue. |
| GET /api/admin/support/cases/:id | bookings/write timeline. |
| PATCH /api/admin/support/cases/:id | bookings/write; status, note and optional assignedUid. Resolve before closing. Notes are visible to the requester. |
| GET /api/admin/safety/roster | bookings/write; eligible operators and duty shifts. |
| POST /api/admin/safety/roster | Super-admin; uid, hours 0–24 and priority 1 or 2. Zero ends duty. |
| PATCH /api/admin/safety/escalations/:id | Assigned operator or super-admin with bookings/write; action REASSIGN or REOPEN, note and uid for reassignment. |
| POST /api/admin/safety/escalations/:id/resolve | Assigned operator or supervisor; optional note for compatibility. The current response UI requires a closure note. |
| GET /api/admin/operations/jobs | Super-admin; counts and oldest due job by state. |
| GET /api/admin/payments/checkout-refunds | payouts/approve; unlinked/package refund history, after=nextCursor pagination. |
| POST /api/admin/payments/refunds | receipt selects an unlinked capture/package refund; bookingId selects a booked-payment refund. Send amountPaise, original reference, reason and known refundId only when checking a previous uncertain request. |

Package checkout uses purchaseType PACKAGE, one pack3 line with quantity 3 and a bookingDraft. Purchase saves three visit credits rather than one three-unit booking. Cancellation returns a visit credit. For an unused-value refund, finish/cancel active visits first; finance must refund the complete remaining allocation. Successful unused refunds close the package. PayU refunds remain unsupported.


## Local PayU configuration · 19 December 2026

The isolated local launcher accepts allowlisted payment settings from .env.gateway and .env.local, with process settings taking priority. It normalizes PAYU_MODE=test to sandbox and rejects live mode. PAYU_SUCCESS_URL and PAYU_FAILURE_URL override the shared PAYU_RETURN_URL fallback. For localhost development use PayU's official simulator return page as described in LOCAL_EXECUTION.md. Server-side inquiry remains the payment authority. PAYMENT_ENABLED=false blocks new online orders while preserving verification of existing payments. payment:check performs an inquiry against a new unknown reference without creating a financial transaction.


PayU pause/error handling: PAYU_SANDBOX_PAUSED=1 blocks new hosted checkout and external verification with HTTP 503/code PAYU_PAUSED. A provider authentication rejection or request-limit response holds subsequent backend calls until corrected configuration/restart, with PAYU_AUTH_REJECTED or PAYU_REQUEST_LIMIT. Known recorded captures can still be resumed without another provider request. Existing checkout/payment records are retained. See LOCAL_EXECUTION.md before unpausing; the provider must clear its own restriction.


## Local mock checkout

When the server is configured for the isolated local mock gateway, GET /api/checkout/drafts includes gateway=mock. Create-order returns mock=true and a mock_ orderId instead of hosted fields or an SDK key. POST /api/payments/verify accepts orderId and mockOutcome success, decline or cancel. It validates ownership and the server's stored invoice. Success returns a stable pay_mock_ paymentId on replay. Decline/cancel return success=false without creating a booking or capture. Cancellation releases the mock reservation and makes that uncaptured mock order terminal; use a new receipt for the next mock checkout. Decline permits retry on the original order. Once captured, the original result remains authoritative. The client must not treat a decline response as a booking confirmation.

The normal saved-booking/package APIs consume only the selected gateway's captures. Mock reservations are separate from retained sandbox reservations. Mock refunds use the existing authenticated finance endpoints and reference/cap checks, record mock provenance and transfer no money. New real sandbox financial operations remain disabled in mock mode. No new public endpoint or frontend secret is required. See LOCAL_EXECUTION.md to resume the retained PayU integration after the provider restriction is cleared.
