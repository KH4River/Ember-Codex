package com.embercodex.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

/**
 * Holds the process while the bundled content imports. The import itself runs
 * in the webview's worker, so this service owns no data: it keeps Android from
 * stopping the webview when the player leaves the app, and it carries the
 * progress in the notification. A seed that is killed mid-way commits nothing,
 * which is why the process has to survive the minutes it takes.
 */
public class ImportNotificationService extends Service {
    private static final int NOTIFICATION_ID = 41;
    private static final String CHANNEL_ID = "content-import";

    private static ImportNotificationService running;
    private static String title = "";
    private static String text = "";
    private static int percent;
    private static boolean done;

    static void start(Context context, String nextTitle, String nextText, int nextPercent) {
        title = nextTitle;
        text = nextText;
        percent = nextPercent;
        done = false;
        ContextCompat.startForegroundService(
            context,
            new Intent(context, ImportNotificationService.class)
        );
    }

    /** Before the service is up this only records the frame; onStartCommand
     *  draws it. */
    static void update(String nextText, int nextPercent) {
        text = nextText;
        percent = nextPercent;
        ImportNotificationService service = running;
        if (service != null) {
            service.publish();
        }
    }

    static void finish(String nextText) {
        text = nextText;
        done = true;
        ImportNotificationService service = running;
        if (service != null) {
            service.complete();
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = this;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        createChannel();
        ServiceCompat.startForeground(
            this,
            NOTIFICATION_ID,
            build(),
            ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
        );
        if (done) {
            complete();
        }
        return START_NOT_STICKY;
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onDestroy() {
        running = null;
        super.onDestroy();
    }

    private void publish() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.notify(NOTIFICATION_ID, build());
    }

    /** Keeps the finished notification up and lets the service go. */
    private void complete() {
        publish();
        stopForeground(STOP_FOREGROUND_DETACH);
        stopSelf();
        running = null;
    }

    private Notification build() {
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(title)
            .setContentText(text)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOnlyAlertOnce(true)
            .setOngoing(!done)
            .setAutoCancel(done);

        if (!done) {
            builder.setProgress(100, percent, false);
        }
        return builder.build();
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager manager = getSystemService(NotificationManager.class);
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            title,
            NotificationManager.IMPORTANCE_LOW
        );
        manager.createNotificationChannel(channel);
    }
}
