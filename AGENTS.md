# Architecture Decisions

- Seller and admin areas share `WorkspaceShell` for responsive navigation and workspace framing, while each dashboard owns its role-specific content and data.
- Delivery settings use one `delivery_zones` row per Ghana region; checkout and payment handlers share the region lookup to keep admin edits consistent across payment methods.
- Mobile checkout uses presentation-only delivery/payment steps in the existing checkout route; shared address, coupon, OTP, and order handlers remain authoritative so phone and desktop follow the same rules.
- Cart and checkout render persisted shopping state behind ClientOnly to prevent server/client total mismatches on direct visits.- Chats are one conversation per buyer–seller pair; `startConversation` reuses it and only updates `product_id` for context, so history never splits.
- Online payments use Moolre Mobile Money (USSD prompt + polling + signed webhook that re-checks status); order pricing is shared in online-order.server.ts so prices are always re-read from the database.
- Handoff UI merges are presentation-only: preserve current queries and shopping/order handlers so older source snapshots cannot remove newer features.
- Pickup stations (`pickup_*`, `seller_pickup_partnerships`) are read-only to clients; every write goes through SECURITY DEFINER `pickup_*` RPCs so status transitions, roles and admin history are enforced in the database.

- The native phone app lives in `expo/` (Expo Router + NativeWind) with its own packages; it never imports from `src/` and the website never imports from `expo/`, so each builds alone. `mobile/` is the earlier Capacitor prototype and stays untouched.
- Phone app tests are named `*_test.ts` and run with `bun test` inside `expo/`: the website's Vitest run picks up every `*.test.ts` in the repo and cannot load `bun:test`.
- The phone app's tabs are defined once in `expo/lib/tabs.ts`, and its brand tokens in `expo/global.css` + `expo/lib/theme.ts` mirror `src/styles.css`, so the two apps cannot drift apart silently.
- The phone app ships only public settings (`expo/lib/config.ts`); anything privileged goes through a server route that verifies the caller, never a key in the app.
- The phone app reads the public catalogue straight from Lovable Cloud's data API through `expo/lib/catalog/rest.ts` with the publishable key only (the owner ruled out new website routes for it); its filters in `expo/lib/catalog/queries.ts` and price checks in `pricing.ts` mirror `src/lib/products.ts`, `catalogue-search.ts` and `pricing.ts`, so a change to the website's catalogue rules must be repeated there.
- The phone app has one session holder: `expo/lib/auth/client.ts` re-exports the generated Lovable Cloud client's auth, and Google sign-in goes only through the generated `expo/integrations/lovable` helper, so password and Google sign-ins can never hold two competing sessions.
- Phone-number sign-in in the phone app goes through `/api/public/mobile-auth` (server finds the verified owner, returns only a session); the app falls back to the phone-only identity solely when the service is unreachable, never after a refusal, so rate limits and wrong-password answers stay final.
- `/api/public/mobile-auth` answers only the actions listed in `enabledActions` in `src/lib/mobile-auth.server.ts`; add an action there only in the change that ships the phone screen calling it, so no unused SMS, registration or reset path is publicly callable.
- `/api/public/mobile-auth` accepts browser calls only from the origins in `originAllowed` (`src/lib/mobile-auth.server.ts`): the app, the website and this project's own Quick view host; without the Quick view entry the browser blocks the call and phone numbers linked to email accounts cannot sign in there.
