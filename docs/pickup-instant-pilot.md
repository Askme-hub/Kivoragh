# Controlled instant-pickup payment pilot

Install pickup-instant-pilot.sql with all instant payment gates disabled. Confirm the compact report, including zero active pilot accounts, private allowlist and three installed triggers.

Do not activate until the current production database flags and Lovable preview have been checked. Select one independent buyer account (not a seller or station operator for the test transaction) and eligible low-cost product/partner station. The allowlist must contain the verified account UUID, a small GHS maximum and an expiry time. Never share credentials or OTPs. Do not activate COD, withdrawals or unrelated grouped payment paths.

The pilot checks eligibility in the trusted order bridge and database triggers for new grouped pickup orders, payment reservations and claimed initial/OTP submissions. In-flight submissions that were already claimed cannot be recalled by turning off flags. Status reconciliation and receipt recording must stay available even after the pilot ends.

A successful build is not a successful payment. Observe the real Moolre prompt, exact payment reference/amount/currency/account and verified receipt, then check order allocations and parcel creation. Repeat with two sellers only after the one-seller test reconciles. Stop initiation on ambiguity; do not request a second charge.

F7/F8 tests predate this migration. If rerunning them in isolated staging, temporarily configure a test allowlist within the rollback transaction or temporarily set pilot_only=false within that same transaction. Never change the public pilot setting for a synthetic receipt test.
