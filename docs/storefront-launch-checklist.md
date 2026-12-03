# Kivora storefront launch verification

Run on a deployment matching the current main commit. Record date, device, browser, commit, pass/fail and evidence. Do not mark tests passed based on a merge.

## Build gate
Use the project's existing dependency installation procedure (Bun lockfile is present). Run npm run typecheck, npm run test, npm run build. Resolve failures before publishing. Check generated routes and service worker update.

## Customer smoke tests
- Home: banner images, actual category photos, product rails, quick add, mobile navigation, back behavior.
- Categories: select main category, actual grouped subcategories, empty categories, See all, filter and next page.
- Search: empty landing, history, multiword search, punctuation, suggestions, price sorting, no results, pagination.
- Products: real gallery photos, unavailable images, quantity controls, ratings, seller links.
- Cart: add products from two sellers; change quantities; save for later; move wishlist item back. Reduce stock in a test product after adding it; the cart must retain requested quantities and block checkout until resolved. Check zero stock and new prices.
- Account: sign in/out; switch test users; confirm private records are not shared. Edit and delete a test address.
- Checkout: compare delivery fees, coupon and store credit. Test zero-fee pickup, multi-seller pickup restriction, price changes and payment method eligibility.
- Payments: controlled Moolre and COD orders; failed, interrupted and successful confirmation; verify one order, recorded amount, stock, refunds and wallet records. Local click guard is not durable idempotency. Do not make repeated live payments to test failure paths.
- Maps: test on https://kivoragh.shop after publishing. Keep production-only Geoapify referer restriction. Preview tiles may be denied. Confirm GPS pin, saved pickup marker and order destination snapshot. Private street maps require explicit operator opt-in; manual addresses remain available.
- PWA: verify updated service worker removes legacy caches and no map tiles or private HTML are cached. Test offline messaging, reconnect, install and notifications.
- Regression: seller tools, POS owner/cashier, admin categories, product approval and existing orders.

## Performance
Measure mobile Lighthouse on published Home, Categories, Search and Product detail pages (three runs each, median, cold cache). Record LCP, CLS, TBT, transfer size and requests. Suggested targets: LCP <=2.5s, CLS <=0.1, TBT <=200ms on comparable lab settings. Field INP needs real-user data; a lab score is not evidence of field performance. Check no full-catalogue fetch on core routes, bounded query pages, lazy images/maps, and stock bursts. Compare against a measured baseline if available.

## Outstanding review
Server-side ratings aggregation (global ratings query can reach API row cap), indexed search and relevance ranking, consistent campaign pricing across all product surfaces, durable checkout idempotency/atomic order creation, review purchase verification, complete seller update policy, private-map provider approval and live location validation. None of these are certified by the storefront redesign. 
