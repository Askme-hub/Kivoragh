# Kivora mobile architecture decision

Phase APK 01: separate mobile/ workspace in the same repository, independent npm dependencies and Vite build. Preserve the existing Lovable deployment configuration and root package scripts. Choose Capacitor 8, locally bundled assets, Android first, package ID shop.kivoragh.app. No server.url production wrapper. Browser-only PWA remains supported.

Use the existing backend as the sole source of truth. Current storefront_product_prices provides authoritative public prices; mobile filters stock > 0 before pagination. Future authenticated API endpoints must verify Supabase JWT server-side, use explicit schemas, account ownership and existing order/payment validation. Never rely on a client-supplied order total. The native app is not yet connected to privileged endpoints.

A separate workspace avoids disrupting SSR but introduces a second UI that must be maintained; extract framework-independent formatting, validation and domain types once contracts stabilize. Authentication storage and OAuth return URLs require native-specific design. Current web push, Geoapify restrictions, browser service worker and TanStack server functions are not automatically portable.

See mobile/README.md for local setup, build and release gates. The next phase is Android platform generation and device validation, then authenticated mobile APIs and complete shopping flows. No APK has been built or signed.
