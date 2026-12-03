# Unified storefront pricing (Phase 9C)

Requires the operator-installed public.storefront_product_prices security-invoker view and its read grants. Do not deploy to an environment without this view. The view uses database time and preserves RLS. Public flash_sales and flash_sale_items SELECT policies must permit both guests and authenticated users to see the same offers as service_role; verify actual role-specific queries.

Public product listings filter out NULL effective prices and stock <= 0 before paging. Price sorting uses effective price. Direct product details retain sold-out messaging but refuse unavailable/conflicting prices. Cart and wishlist quotes preserve saved records and identify conflicts; order creation validates the same view before calculating totals. No changes to base seller inventory or POS price calculation.

Foreground catalogue queries refresh every 60 seconds; cart quotes every 30 seconds and immediately before checkout. This is polling, not instantaneous promotion switching; the order server always rechecks independently. The flash-sale rail's featured campaign/countdown still uses client time for presentation; displayed item prices come from the view. Changes can occur between price validation and order insertion; durable idempotency/atomic reservation remain separate work. Admin input validation is not a database guarantee against overlapping promotions. Conflicting active prices must be resolved by admin.

## Test before production rollout
- Verify identical view results under anon, authenticated and service_role for approved test products.
- Verify regular price, lower active price, future/expired/disabled offer, above-regular offer, equal-price overlaps, different-price overlaps, zero stock, and restock.
- Verify homepage, search and sort, categories, shop, product detail, wishlist, cart, checkout. Confirm conflicting item cannot be purchased and saved item remains.
- Keep cart open across promotion expiry; verify stale-price checkout is rejected before charging or order creation.
- Verify controlled online and COD order totals, receipt and stock. Do not use repeated real payments as a test harness.
- Run typecheck, tests and production build. Measure database query plans and mobile performance with realistic catalogue size. Effective-price sorting and repeated view queries can add database workload.
