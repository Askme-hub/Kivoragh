# Android Google and Apple OAuth — disabled integration candidate

The current website uses Lovable managed OAuth, not necessarily direct Supabase OAuth. Confirm with Lovable Cloud that Google and Apple can use the existing project's direct Supabase authorize endpoint and PKCE before enabling this feature. Do not switch the live website's managed provider or create another project merely to make the APK work. If direct provider configuration is unsupported, this candidate cannot be activated and a supported Lovable browser handoff must be designed instead. Provider secrets stay server-side.

The candidate uses the existing account client, PKCE, the Capacitor external browser and a verified HTTPS Android App Link. The code verifier is stored via the already prepared encrypted native adapter. No access or refresh token is passed in the callback URL. A pending login lives in memory; if Android kills the process, restart sign-in. Never fall back to implicit token URLs or embedded WebView provider login.

## Prerequisites
- Install a compatible Capacitor 8 Browser plugin in the existing mobile project (npm install @capacitor/browser@^8). Register the secure session plugin per SECURE-SESSION.md.
- Confirm direct Google and Apple providers on the SAME existing backend; configure exact redirect https://kivoragh.shop/mobile-auth/callback in the auth allowlist. Configure provider callbacks as instructed by the existing auth service.
- Add an autoVerify HTTPS VIEW intent filter to the existing MainActivity, with DEFAULT and BROWSABLE categories, scheme https, host kivoragh.shop, exact path /mobile-auth/callback. Preserve existing activity filters.
- Serve /.well-known/assetlinks.json on kivoragh.shop with the real Android signing certificate SHA-256 fingerprint and package shop.kivoragh.app. Verify the App Link on the test device; do not invent fingerprints or include private signing keys. Provide a no-store, no-referrer callback fallback page without analytics or third-party scripts; it must not log callback query strings or expose tokens. If the App Link is not verified, leave this integration disabled.
- Set VITE_KIVORA_NATIVE_OAUTH=true only in a verified internal build. No provider secrets belong in VITE variables.
- Test both providers, cancelled flows, duplicate/malformed callbacks, browser return, process death, existing account identity, Apple relay email, account linking conflicts, logout and concurrent login attempts. Never automatically link accounts by phone or an unverified email; users with existing phone-only accounts may need a separately authenticated linking flow.

No provider settings, website deployment, Android manifest or signing configuration have been modified. This is not proof of successful social login.
