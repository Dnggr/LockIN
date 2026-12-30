package com.lockin.app;

import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {

    /** Gone again this soon after a restart: the page itself is the problem, so do not restart for ever. */
    private static final long RESTART_GAP_MS = 15_000;
    private static long lastRestart = -RESTART_GAP_MS;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Android rebuilds a window with the intent that first opened it: what it shared is already a note.
        if (savedInstanceState != null) setIntent(new Intent(Intent.ACTION_MAIN));
        registerPlugin(IncomingPlugin.class);
        registerPlugin(UpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Android may end the page's process to free memory. Unhandled, that closes the whole app; LockIN keeps
        // everything on disk, so it opens again where it was.
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
                long now = SystemClock.elapsedRealtime();
                if (now - lastRestart < RESTART_GAP_MS) return false;
                lastRestart = now;
                recreate();
                return true;
            }
        });
    }
}
