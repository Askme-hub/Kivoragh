# Kivora mobile — Phase APK 01

This is an isolated, bundled Capacitor 8 + React/Vite mobile client, not a remote URL wrapper. It is a **browse-only development preview**, not an APK release. The existing TanStack Start/Lovable SSR application, PWA and production deployment are unchanged. Android package ID: shop.kivoragh.app; initial package version: 1.0.0 (native versionCode/versionName must be set and verified when generating the Android project).

## Requirements

- Node.js 22 or newer (use supported LTS).
- Android Studio 2025.2.1 or newer with Android SDK/build tools and bundled JDK, following Capacitor 8 requirements.
- Updated Android device or emulator. Capacitor 8 supports API 24+; verify target/compile SDK required for distribution at release time.
- Git access to this repository.

Official documentation: https://capacitorjs.com/docs/v8/getting-started/environment-setup and https://capacitorjs.com/docs/v8/android.

## Run first on Windows PowerShell

From the repository root:

```powershell
cd mobile
Copy-Item .env.example .env.local
npm install
npm run dev
```

The build now reads the existing repository-root .env VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY by default. Optional mobile/.env.local values override only these two public settings. These values are embedded in the client, not confidential. Never use service_role, Moolre keys, signing keys, or other privileged credentials. Do not paste credentials into chat or GitHub. The example intentionally contains no project credentials. Requires the already-installed storefront_product_prices view and read grants for anon. Actual browser/WebView CORS and database role access must be tested.

After the web preview can read real products:

```powershell
npm run build
npm run android:add
npm run android:sync
npm run android:open
```

Run the project on an emulator or physical phone from Android Studio. Run android:add only once. Commit the generated Android native source and Gradle wrapper, and the generated package-lock.json after verifying dependency installation; do not commit .env.local, local.properties, signing material, or build output. Native launcher icon/splash, target SDK, edge-to-edge safe areas, native version and permissions are subsequent tasks. No Android native project or APK binary has been generated yet.

## Why this architecture

The website uses TanStack Start SSR and generated server-function calls, with authentication attachment and Lovable server environment secrets. Those server functions cannot simply run inside a bundled WebView. The mobile app uses an independent local UI bundle with the existing public catalogue database contract. For privileged operations, introduce explicit HTTPS JSON API endpoints in the existing backend, authenticate using validated access tokens, enforce RLS/ownership and reuse server business logic. Do not expose generic service-role proxy endpoints or duplicate order/payment authority in mobile code.

The mobile preview uses public read-only requests, an in-stock and non-NULL price filter, paginated search, real product images, product detail, native Android back/minimize handling, and network/retry states. It deliberately has no customer login, checkout, cart, fake payment flow or service-worker cache. The interface uses the existing official icon. For locally generated Android projects, use the branding script below and verify the launcher and splash on-device.

## Release gates

1. Establish API contracts for phone OTP/email/OAuth auth, refresh/revocation, checkout and order recovery. Use secure OS-backed session storage; never embed privileged secrets. Enforce app-link allowlists and safe browser-based OAuth/checkout redirects. Confirm payment idempotency and stock integrity before enabling purchases.
2. Reuse actual Kivora branding; add native splash, proper Android navigation, safe areas, permissions, share, camera/scanner, GPS and notifications. Map browser key referrer restrictions require a mobile-specific provider approach; do not relax the production web key.
3. Test physical phones, slow networks, session expiry, no-network and recovery, stock and promotion changes, MoMo callback, sign-out and account switching. Add native app security and accessibility tests.
4. Create a securely backed-up release signing identity locally or in an approved secure build environment. Choose a Play App Signing enrollment plan compatible with website-sideloaded updates; keep the same package ID and compatible signing certificate. Never share private signing material. Generate a signed release APK for website distribution and AAB for Google Play; record version code, SHA-256 digest, signing certificate and release notes. Verify APK signature and install/update on a clean test device.
5. Host the verified APK on an official HTTPS endpoint with a versioned file and download metadata. Show a download link only once the release actually exists. Provide safe installation instructions and manual updates, keep PWA available for iOS, and review current Android developer verification requirements before distribution. iOS requires its own signed build and Apple distribution path.

Do not treat the preview as a production mobile app. No release, signing identity, native platform or published artifact exists from this change.

## Phase APK 03A — update an existing Windows build

From mobile/ (CMD):

```cmd
git pull --ff-only
npm run android:sync
powershell -NoProfile -ExecutionPolicy RemoteSigned -File scripts\apply-android-brand.ps1
```

Do not rerun android:add or delete android/. Keep the previously installed dependency override and package-lock.json; the PR intentionally leaves package.json untouched to avoid overwriting locally tested dependency changes. Check git status before pulling; do not discard local edits if a conflict occurs. The script changes only existing launcher/splash PNGs and recognized XML theme values, backing up the originals. It requires Windows PowerShell and the existing generated Android project. Inspect output and test adaptive icon/splash on the device; script execution has not been verified in the connector.

Build Generate APKs in Android Studio again. Install the updated debug APK over the existing debug build using the same package/signing key. No account authentication or checkout is available yet. The home screen now loads real active banners (image display only), categories, and a promotion-filtered product catalogue. Some categories may lack images; use neutral category icons rather than fabricate images. Verify guest database access and WebView connectivity. Do not distribute this internal APK publicly.
