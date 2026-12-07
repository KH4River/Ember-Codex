package com.embercodex.app;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The webview's way to start, move and finish the import notification. The
 * import itself stays in shared/packs; this plugin only reports it, so a
 * notification failure never stops a seed.
 */
@CapacitorPlugin(name = "ImportProgress")
public class ImportProgressPlugin extends Plugin {
    @PluginMethod
    public void start(PluginCall call) {
        requestNotificationPermission();
        ImportNotificationService.start(
            getContext(),
            call.getString("title", ""),
            call.getString("text", ""),
            call.getInt("percent", 0)
        );
        call.resolve();
    }

    @PluginMethod
    public void update(PluginCall call) {
        ImportNotificationService.update(call.getString("text", ""), call.getInt("percent", 0));
        call.resolve();
    }

    @PluginMethod
    public void finish(PluginCall call) {
        ImportNotificationService.finish(call.getString("text", ""));
        call.resolve();
    }

    /** Android 13 and later hide the notification without this. A refusal still
     *  leaves the service running, so the import keeps its process. */
    private void requestNotificationPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return;
        }
        if (
            ContextCompat.checkSelfPermission(
                getContext(),
                Manifest.permission.POST_NOTIFICATIONS
            ) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            return;
        }
        if (getActivity() == null) {
            return;
        }
        ActivityCompat.requestPermissions(
            getActivity(),
            new String[] { Manifest.permission.POST_NOTIFICATIONS },
            41
        );
    }
}
