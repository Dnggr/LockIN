package com.lockin.app;

import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The Update button: downloads a release's APK, checks it, and hands it to Android, which asks the user. See updateStore.ts. */
@CapacitorPlugin(name = "Updater")
public class UpdaterPlugin extends Plugin {

    private static final String API = "https://api.github.com/repos/Dnggr/LockIN/releases/tags/v";
    private static final String DOWNLOADS = "https://github.com/Dnggr/LockIN/releases/download/";
    private static final String NAME = "LockIN.apk";
    private static final long MAX_BYTES = 200_000_000;

    // Not the bridge's thread: everything else in the app waits for that one.
    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    @Override
    protected void handleOnDestroy() {
        worker.shutdownNow();
        super.handleOnDestroy();
    }

    @PluginMethod
    public void install(PluginCall call) {
        String version = call.getString("version", "");
        if (version == null || !version.matches("\\d+\\.\\d+\\.\\d+")) {
            call.reject("Not a version");
            return;
        }
        if (!getContext().getPackageManager().canRequestPackageInstalls()) {
            Uri app = Uri.parse("package:" + getContext().getPackageName());
            getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, app));
            finish(call, "permission");
            return;
        }
        worker.execute(() -> {
            try {
                File apk = download(version);
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
                Intent intent = new Intent(Intent.ACTION_VIEW)
                    .setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getActivity().startActivity(intent);
                finish(call, "started");
            } catch (IOException | JSONException | GeneralSecurityException | RuntimeException ex) {
                Logger.error(getLogTag(), "Update failed", ex);
                JSObject result = new JSObject();
                result.put("kind", "failed");
                result.put("message", "The download did not work.");
                call.resolve(result);
            }
        });
    }

    private void finish(PluginCall call, String kind) {
        JSObject result = new JSObject();
        result.put("kind", kind);
        call.resolve(result);
    }

    private HttpURLConnection open(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(20_000);
        c.setReadTimeout(60_000);
        if (c.getResponseCode() != 200) {
            int code = c.getResponseCode();
            c.disconnect();
            throw new IOException("GitHub answered " + code);
        }
        return c;
    }

    private JSONObject asset(String version) throws IOException, JSONException {
        HttpURLConnection c = open(API + version);
        ByteArrayOutputStream text = new ByteArrayOutputStream();
        try (InputStream in = c.getInputStream()) {
            byte[] buffer = new byte[16 * 1024];
            for (int n; (n = in.read(buffer)) > 0; ) {
                text.write(buffer, 0, n);
                if (text.size() > 2_000_000) throw new IOException("too large");
            }
        } finally {
            c.disconnect();
        }
        JSONArray assets = new JSONObject(text.toString("UTF-8")).getJSONArray("assets");
        for (int i = 0; i < assets.length(); i++) {
            if (NAME.equals(assets.getJSONObject(i).optString("name"))) return assets.getJSONObject(i);
        }
        throw new IOException("The release has no " + NAME);
    }

    /** Android also refuses an APK that another key signed; the SHA-256 catches a damaged one before it asks. */
    private File download(String version) throws IOException, JSONException, GeneralSecurityException {
        JSONObject asset = asset(version);
        String url = asset.getString("browser_download_url");
        String digest = asset.getString("digest");
        long size = asset.getLong("size");
        if (!url.startsWith(DOWNLOADS) || !digest.matches("sha256:[0-9a-f]{64}") || size <= 0 || size > MAX_BYTES) {
            throw new IOException("The release has no usable " + NAME);
        }
        File dir = new File(getContext().getCacheDir(), "updates");
        dir.mkdirs();
        File to = new File(dir, NAME);
        boolean good = false;
        HttpURLConnection c = open(url);
        try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(to)) {
            MessageDigest hash = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[64 * 1024];
            long got = 0;
            int shown = -1;
            for (int n; (n = in.read(buffer)) > 0; ) {
                got += n;
                if (got > size) throw new IOException("The download is larger than it should be");
                hash.update(buffer, 0, n);
                out.write(buffer, 0, n);
                int percent = (int) (got * 100 / size);
                if (percent != shown) {
                    shown = percent;
                    JSObject event = new JSObject();
                    event.put("percent", percent);
                    notifyListeners("progress", event);
                }
            }
            StringBuilder hex = new StringBuilder("sha256:");
            for (byte b : hash.digest()) hex.append(String.format(Locale.ROOT, "%02x", b));
            if (got != size || !hex.toString().equals(digest)) throw new IOException("The download is damaged");
            good = true;
        } finally {
            c.disconnect();
            if (!good) to.delete();
        }
        return to;
    }
}
