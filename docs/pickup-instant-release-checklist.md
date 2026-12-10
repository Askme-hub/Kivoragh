# Instant pickup release checklist

Current state: development branch only; no live gate activation in this change.

1. Run F7 preflight against production: all rows must be true.
2. Run F7 staging test on an isolated staging database with migrations F1–F6B and at least two eligible approved sellers, an approved pickup station and an independent buyer address. Never run synthetic receipts on production. Every scenario must pass; a skipped scenario is not a pass. No real Moolre request is made by SQL.
3. Run the repository typecheck/test/build scripts on the branch and check the browser on desktop/mobile. Confirm recovery from checkout and order details, including after reload, expired quotations, expired OTP and uncertain requests.
4. Verify actual Moolre sandbox/test merchant status response (reference, amount, GHS, merchant account, transaction ID) and signed webhook behavior. A successful synthetic receipt is not a provider test.
5. Confirm operational cancellation/expiry for unpaid reservations, stock return and review handling; no automatic second payment after an ambiguous provider result. Verify carrier reimbursement with actual receipt and collection, not merely seller-entered carrier details.
6. Verify safe cart reconciliation after paid orders, preserving unrelated items. Currently cart removal is manual.
7. Review/merge the draft PR after passing builds and staging tests. Deploy with all new initiation gates off; existing reconciliation must remain available for any already-initiated payment.
8. Controlled payment rollout only with owner approval and monitored test accounts. Enable the necessary DB and server gates only after the above checks. Test a real small amount and reconcile it. Do not enable unrelated COD or withdrawal flags. Stop new initiation if a discrepancy occurs; do not disable reconciliation of in-flight payments.

Do not treat this checklist or SQL installation as evidence of live payment success.
