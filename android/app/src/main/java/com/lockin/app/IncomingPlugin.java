package com.lockin.app;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

/** What other apps share with LockIN, and the shortcuts of its icon. Kept here until the page is ready to take it. */
@CapacitorPlugin(name = "Incoming")
public class IncomingPlugin extends Plugin {

    private static final String NEW_NOTE = "com.lockin.app.NEW_NOTE";
    private static final String NEW_TASK = "com.lockin.app.NEW_TASK";
    private static final int MAX_FILES = 20;
    private static final long MAX_BYTES = 60_000_000;

    // Only touched on the bridge's own thread (execute, and plugin methods).
    private final List<JSObject> waiting = new ArrayList<>();
    private int files = 0;

    @Override
    public void load() {
        execute(() -> {
            // Pictures of an earlier run: the notes have their own copies.
            File[] old = folder().listFiles();
            if (old != null) for (File f : old) f.delete();
        });
    }

    /** Also called for the intent that started the app: BridgeActivity passes it on once the plugins are loaded. */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        accept(intent);
    }

    @PluginMethod
    public void take(PluginCall call) {
        JSArray items = new JSArray();
        for (JSObject item : waiting) items.put(item);
        waiting.clear();
        JSObject result = new JSObject();
        result.put("items", items);
        call.resolve(result);
    }

    private void accept(Intent intent) {
        // Opened again from the recent apps: Android repeats the intent of the first time.
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        String action = intent.getAction();
        if (NEW_NOTE.equals(action) || NEW_TASK.equals(action)) {
            JSObject item = new JSObject();
            item.put("kind", NEW_NOTE.equals(action) ? "note" : "task");
            execute(() -> add(item));
        } else if (Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            execute(() -> {
                try {
                    addShared(intent);
                } catch (RuntimeException ex) {
                    // Another app wrote it: whatever is in it must not close LockIN.
                    Logger.error(getLogTag(), "Could not read what was shared", ex);
                }
            });
        }
    }

    private void addShared(Intent intent) {
        CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        JSArray pictures = new JSArray();
        int failed = 0;
        for (Uri uri : streams(intent)) {
            String path = copy(uri);
            if (path == null) failed++;
            else pictures.put(path);
        }
        JSObject item = new JSObject();
        item.put("kind", "shared");
        item.put("title", subject == null ? "" : subject);
        item.put("text", text == null ? "" : text.toString());
        item.put("pictures", pictures);
        item.put("failed", failed);
        add(item);
    }

    private void add(JSObject item) {
        waiting.add(item);
        notifyListeners("incoming", new JSObject());
    }

    @SuppressWarnings("deprecation")
    private List<Uri> streams(Intent intent) {
        List<Uri> uris = new ArrayList<>();
        if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
            List<Uri> many = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (many != null) uris.addAll(many);
        } else {
            Uri one = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (one != null) uris.add(one);
        }
        ClipData clip = intent.getClipData();
        if (uris.isEmpty() && clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) if (clip.getItemAt(i).getUri() != null) uris.add(clip.getItemAt(i).getUri());
        }
        return uris.size() > MAX_FILES ? uris.subList(0, MAX_FILES) : uris;
    }

    /** The page cannot read another app's file, so it gets a copy. Null when there is none to be had. */
    private String copy(Uri uri) {
        // Never a path: LockIN's own files would be readable that way, to whoever sent it.
        String authority = uri.getAuthority();
        if (!ContentResolver.SCHEME_CONTENT.equals(uri.getScheme()) || authority == null) return null;
        // Android also takes "0@authority", with a user number in front.
        if (authority.substring(authority.lastIndexOf('@') + 1).startsWith(getContext().getPackageName())) return null;
        File to = new File(folder(), System.currentTimeMillis() + "-" + files++);
        try (InputStream in = getContext().getContentResolver().openInputStream(uri); OutputStream out = new FileOutputStream(to)) {
            if (in == null) throw new IOException("empty");
            byte[] buffer = new byte[64 * 1024];
            long total = 0;
            for (int n; (n = in.read(buffer)) > 0; ) {
                total += n;
                if (total > MAX_BYTES) throw new IOException("too large");
                out.write(buffer, 0, n);
            }
            return to.getAbsolutePath();
        } catch (IOException | RuntimeException ex) {
            Logger.error(getLogTag(), "Could not copy a shared picture", ex);
            to.delete();
            return null;
        }
    }

    private File folder() {
        File dir = new File(getContext().getCacheDir(), "shared");
        dir.mkdirs();
        return dir;
    }
}
