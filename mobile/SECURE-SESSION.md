# Android secure session — review candidate

The Java plugin is deliberately staged outside the locally generated `mobile/android/` project. It uses AndroidKeyStore AES-256-GCM and app-private no-backup atomic files, with random IVs, authenticated key names and a narrow allowlist. No passwords are stored; the encrypted values are Supabase session/refresh credentials and associated auth state. Hardware backing is device dependent; do not advertise biometric protection. Browser previews and APKs without the registered plugin retain memory-only authentication.

## Install in the existing native project (after review)

1. Keep the current Android project and back it up. Confirm the app package is `shop.kivoragh.app`. Copy `mobile/native/android/KivoraSecureSessionPlugin.java` to `mobile/android/app/src/main/java/shop/kivoragh/app/KivoraSecureSessionPlugin.java`.
2. In that package's existing MainActivity.java, import `android.os.Bundle` if needed and register the plugin before `super.onCreate(savedInstanceState)`. If onCreate already exists, insert only the registration line; preserve existing logic. Standard activity example:

```java
package shop.kivoragh.app;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(KivoraSecureSessionPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
```

3. Build and synchronize with `npm run android:sync`; build debug APK in Android Studio. No npm dependency change is necessary.
4. Verify the WebView stays on its bundled origin; never enable unrestricted navigation or expose this bridge to remote pages. Review CSP and XSS risks. Keystore protects data at rest, not a compromised app process.
5. Test login, app process death, restart, device reboot, token refresh, session expiry, account switch, logout and restart, invalid/corrupted key, uninstall and backup/restore. Ensure logs and WebView localStorage never contain session credentials. Confirm storage errors cannot restore a revoked session; if removal fails, do not claim successful logout. Test browser memory-only mode. Do not ship before native and security tests pass.

Current limitation: native Android source exists only locally; plugin has not been copied, registered, compiled, installed or verified. Recovery from an invalidated key is not automatic; use a controlled local app-data reset only after warning about guest shopping data. No push or payment backend activation is included here.

References: https://capacitorjs.com/docs/v8/android/custom-code and https://developer.android.com/privacy-and-security/cryptography.
