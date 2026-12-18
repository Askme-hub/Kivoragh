# Bold marketplace restyle (page by page)

- [x] Home, header, categories
- [x] Product page
- [x] Cart
- [x] Checkout
- [x] Categories & search results
- [x] Shop (seller storefront)
- [x] Account, orders, wishlist
- [x] Seller hub & POS

## Handoff design merge
- [x] Homepage and product cards — integrated in the friend UI merge; browser QA pending
- [x] Mobile navigation and menu — integrated in the friend UI merge; browser QA pending
- [x] Account and order pages, preserving live features — integrated; regression QA pending
- [ ] Check phone, desktop and dark appearance — requires browser/device QA

## Phone app Phase 4B
- [x] Continue with Google in the phone app (one shared session)
- [x] Phone sign-in service `/api/public/mobile-auth` added from mobile/auth-backend-activation (owner approved 2026-12-16)
- [ ] Publish the website so installed apps can reach the phone sign-in service — waits on owner
- [ ] Real sign-in on a phone with an existing account (phone, Google) — waits on owner testing
- [ ] Continue with Apple in the phone app — not available in Lovable phone apps yet


## Phone app Phase 5A — Customer account
- [x] Native customer account hub and display-name editor (existing profile RLS; no authentication changes).
- [x] Native paginated order history and recorded status updates, including food status and refund precedence.
- [x] Native read-only saved delivery addresses.
- [ ] Verify native build and real customer account reads/updates in Mobile Beta before release.
- [ ] Native address editing, phone verification, rewards/referrals and wishlist synchronization; existing website actions or on-device wishlist remain available until implemented.


## Phone app Phase 5A — detailed order and address views
- [x] Owner confirmed live account, order and address data loads in Mobile Beta.
- [x] Dedicated native order detail screen with recorded status history, items, payment and delivery summaries.
- [x] Richer saved-address cards, including recipient, delivery instructions, pickup location, GPS pin status and update date.
- [ ] Verify updated screens and physical-device builds; order actions and address writes remain on the existing website.


## Phone app Phase 5B1 — live rewards and native door-address management
- [x] Native add, edit and delete door-delivery addresses via existing customer RLS; address edits preserve default state and only clear outdated coordinates after confirmation.
- [x] Read-only store-credit balance, existing referral code RPC, programme status, and paginated referral activity.
- [ ] Verify the Expo build and real account writes/reads in Mobile Beta; map pin and pickup edits remain on website.
- [ ] Native phone verification, profile image updates, account settings and wishlist sync remain subsequent stages.


## Phone app Phase 5B2 — customer settings and wishlist foundation
- [x] Owner confirmed Phase 5B1 works in Mobile Beta.
- [x] Native account settings and persistent system/light/dark appearance.
- [x] Native signed-in phone verification screen; only authenticated SMS request and verification actions enabled alongside existing sign-in. Registration/reset remain disabled.
- [ ] Verify build, publish service and test with owner's real SMS/account (no test SMS sent during development).
- [x] Owner approved shared wishlist schema; SQL prepared in `docs/sql/customer-wishlist.sql`.
- [x] Owner applied and verified the migration: all six checks true (RLS, signed-in operations, anonymous blocked, update blocked, three policies, phone verification RPC).
- [x] Website and phone share account wishlist membership using authenticated, user-filtered REST requests; guest lists remain local and separate. Explicit import clears acknowledged local favourites only.
- [ ] Verify both production builds in Lovable; publish website changes and test same-account add/remove in both directions, guest isolation, and account switching. No real customer records were accessed during code tests.
- [ ] Native profile image picker and remaining security settings; website remains available.



## Phone app — Kivora visual storefront refinement
- [x] Owner requested a shopping experience inspired by reference screenshots; original Kivora mark, palette, artwork and typography retained, not a reproduction of another app.
- [x] Anchored shop/search header, support shortcut, own promotional carousel, essentials and real catalogue collection rails.
- [x] Categories: independently scrolling selector, real grouped subcategories/photos and working subcategory route filters.
- [x] Larger image-first product cards and ratings, full-width Quick view tabs, branded native tab options, cart summary and live saved-item preview, fixed product action bar.
- [ ] Check the complete Expo builds, phone safe areas, light/dark appearance and real interactions in Lovable Mobile Beta.
- [ ] Later: native checkout and payment UI using existing authoritative checkout and Moolre. Only door delivery and seller shop pickup initially; dedicated pickup stations remain postponed.


## Phone app Phase 6A — native checkout review
- [x] Native checkout from the existing cart, authenticated customer, one marketplace seller per basket (matches current website).
- [x] Fresh product prices/stock and classification; live seller delivery settings; customer-owned door addresses and seller-shop pickup only.
- [x] Configured regional fee and Ghana delivery date; legacy fee only if a live zone can be resolved. Missing data fails closed. Estimated undiscounted subtotal plus shipping, not an authoritative payment quote.
- [ ] Owner to test in Mobile Beta and on a phone with actual delivery settings and saved addresses.
- [ ] Native final quote, coupons, credit, eligibility, COD and Moolre order/payment integration, confirmation and recovery. No order or payment is created in this stage; dedicated pickup partnerships remain disabled.

## Phone app Phase 6B — Mobile Money integration (release gated)
- [x] Native MoMo network selection, authoritative read-only quote, customer-bound payment recovery and order confirmation UI.
- [x] Private idempotent payment-attempt ledger SQL prepared at `docs/sql/mobile-payment-attempts.sql`; no database access from customers and disabled by default.
- [x] Server route `/api/public/mobile-payment`: verified session and phone, authoritative item/address/seller/total checks, one active native request per customer, bounded OTP and status-only reconciliation. Ordinary website order pricing and verified finalization are shared.
- [ ] Apply the migration and confirm all SQL checks; publish website route without enabling the gate. Test server-side quote and availability in Mobile Beta.
- [ ] Sandbox/staging end-to-end payment, interruption and concurrent website/native checkout review; owner approval required before enabling live collections. No Moolre payment or OTP sent during development. Vouchers, store credit, COD, grouped and food checkout remain deferred in the native app.

- Phase 6C: prepare an account-scoped one-attempt live MoMo pilot (disabled by default) and native cash eligibility review. SQL migration, database behavior tests, published server and manual owner-authorized test still required. Native cash placement deferred until transactional/idempotent order creation is verified.

## Seller product photo upgrade
- [x] Review 48 generated pictures against originals; share one pair between duplicate listings.
- [x] Add two pictures to each of 25 listings, retaining seller originals and approval statuses.
- [x] All 48 picture URLs return valid images; clothing, perfume and phone galleries display both new pictures and seller originals in the website.
- [x] Studio pictures for the last 12 products (2 each, sellers' originals kept after them)
- [x] Search matches subcategories on the website and in the phone app
