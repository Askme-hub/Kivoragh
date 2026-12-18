# Kivora Dine-In — phase 1
Phase 1 is a restaurant-owned QR menu foundation, not an ordering or payment system. No new restaurant service is enabled by migration. The only public RPC resolves an active code for the exact approved food seller and returns the printed table label, area and section; it cannot create a session, order or charge. Public codes are printed identifiers, not credentials or proof of presence.

1. Run `dine-in-phase-1.sql` in Lovable owner SQL editor. Seven flags must be true.
2. Run `dine-in-phase-1-test.sql` in the same editor. It uses an existing approved food seller and a second account, rolls everything back, and verifies ownership, correct/wrong shop, rotation and disabled areas. If no food seller is approved, stop and arrange one before testing.
3. Publish site. In Seller Hub > Shop settings > Dine-In, enable indoor/outdoor dining and save; food seller must previously be enabled and shop approved. Delivery and seller pickup remain controlled by existing settings.
4. Add a labeled table with area/section and download its 5 × 7 inch PNG (1500 × 2100 px). Scan the code from another phone while signed out. Check correct restaurant, table, food menu, marketplace discovery link, no checkout controls. Deactivate the table or replace code; old code must show unavailable. Reprint if shop slug or table label changes.
5. Verify route without a table code still has existing store menu and checkout. Reopen normal food checkout; no payment flags should change.

Phase 1 limit: 200 tables per seller; no deletion, use deactivate or replace code. A future phase needs separate server-controlled guest sessions, staff check-in approval, per-session authorization, idempotent order/stock/bill creation, staff role permissions, notification rate limits, payment verification, audit trail and transactional tests. No guest ordering or billing should be enabled merely by scanning a printed QR code.
