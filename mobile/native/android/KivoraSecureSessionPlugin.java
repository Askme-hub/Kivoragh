package shop.kivoragh.app;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Local-only Supabase storage adapter. Not a general purpose file or credential API. */
@CapacitorPlugin(name = "KivoraSecureSession")
public class KivoraSecureSessionPlugin extends Plugin {
    private static final String ALIAS = "kivora.session.aes.v1";
    private static final String STORAGE_KEY = "kivora-mobile-account-memory";
    private static final int MAX = 262144;
    private static final Object LOCK = new Object();

    private String checkedKey(PluginCall call) {
        String key = call.getString("key");
        if (!(STORAGE_KEY.equals(key) || (STORAGE_KEY + "-code-verifier").equals(key) || (STORAGE_KEY + "-user").equals(key))) {
            throw new IllegalArgumentException("Unsupported storage key");
        }
        return key;
    }

    private AtomicFile file(String key) {
        return new AtomicFile(new File(getContext().getNoBackupFilesDir(), key + ".encrypted"));
    }

    private SecretKey secret(boolean create) throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(ALIAS)) {
            java.security.Key key = ks.getKey(ALIAS, null);
            if (!(key instanceof SecretKey)) throw new IllegalStateException("Unexpected key");
            return (SecretKey) key;
        }
        if (!create) throw new IllegalStateException("Session key unavailable");
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .build());
        return generator.generateKey();
    }

    @PluginMethod
    public void get(PluginCall call) {
        synchronized (LOCK) {
            try {
                String key = checkedKey(call);
                AtomicFile file = file(key);
                JSObject out = new JSObject();
                if (!file.getBaseFile().exists() && !new File(file.getBaseFile().getPath() + ".bak").exists()) {
                    out.put("value", JSONObject.NULL);
                    call.resolve(out);
                    return;
                }
                byte[] stored = file.readFully();
                if (stored.length < 29 || stored.length > MAX + 29 || stored[0] != 1) throw new IllegalStateException("Invalid session");
                byte[] iv = java.util.Arrays.copyOfRange(stored, 1, 13);
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, secret(false), new GCMParameterSpec(128, iv));
                cipher.updateAAD(key.getBytes(StandardCharsets.UTF_8));
                byte[] plain = cipher.doFinal(stored, 13, stored.length - 13);
                out.put("value", new String(plain, StandardCharsets.UTF_8));
                call.resolve(out);
            } catch (Exception e) {
                // No plaintext fallback and no logging of token or cryptographic error details.
                call.reject("Secure session could not be opened");
            }
        }
    }

    @PluginMethod
    public void set(PluginCall call) {
        synchronized (LOCK) {
            try {
                String key = checkedKey(call);
                String value = call.getString("value");
                if (value == null) throw new IllegalArgumentException("Missing value");
                byte[] plain = value.getBytes(StandardCharsets.UTF_8);
                if (plain.length > MAX) throw new IllegalArgumentException("Session too large");
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.ENCRYPT_MODE, secret(true));
                cipher.updateAAD(key.getBytes(StandardCharsets.UTF_8));
                byte[] iv = cipher.getIV();
                if (iv.length != 12) throw new IllegalStateException("Unexpected IV");
                byte[] encrypted = cipher.doFinal(plain);
                byte[] record = ByteBuffer.allocate(1 + iv.length + encrypted.length).put((byte)1).put(iv).put(encrypted).array();
                AtomicFile file = file(key);
                FileOutputStream stream = file.startWrite();
                try {
                    stream.write(record);
                    file.finishWrite(stream);
                } catch (Exception e) {
                    file.failWrite(stream);
                    throw e;
                }
                call.resolve();
            } catch (Exception e) {
                call.reject("Secure session could not be saved");
            }
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        synchronized (LOCK) {
            try {
                AtomicFile file = file(checkedKey(call));
                file.delete();
                File base = file.getBaseFile();
                if (base.exists() || new File(base.getPath() + ".bak").exists() || new File(base.getPath() + ".new").exists()) {
                    throw new IllegalStateException("Session deletion failed");
                }
                call.resolve();
            } catch (Exception e) {
                call.reject("Secure session could not be removed");
            }
        }
    }
}
