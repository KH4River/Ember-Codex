package com.embercodex.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

private const val NOTIFICATION_ID = 41
private const val CHANNEL_ID = "content-import"

/**
 * Keeps the process alive while content imports, so leaving the app does not lose the job, and
 * carries its progress in one notification.
 */
class ImportProgressService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent == null) {
      stopSelf()
      return START_NOT_STICKY
    }
    createChannel(intent.getStringExtra(TITLE).orEmpty())
    ServiceCompat.startForeground(
        this,
        NOTIFICATION_ID,
        build(intent),
        ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
    )
    if (!intent.hasExtra(PERCENT)) {
      // The last frame stays in the shade after the service is gone.
      ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_DETACH)
      stopSelf(startId)
    }
    return START_NOT_STICKY
  }

  private fun build(intent: Intent): Notification {
    val running = intent.hasExtra(PERCENT)
    val builder =
        NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(intent.getStringExtra(TITLE))
            .setContentText(intent.getStringExtra(TEXT))
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOnlyAlertOnce(true)
            .setOngoing(running)
            .setAutoCancel(!running)
    if (running) {
      builder.setProgress(100, intent.getIntExtra(PERCENT, 0), false)
    }
    return builder.build()
  }

  private fun createChannel(name: String) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      return
    }
    val channel = NotificationChannel(CHANNEL_ID, name, NotificationManager.IMPORTANCE_LOW)
    getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
  }

  companion object {
    const val TITLE = "title"
    const val TEXT = "text"
    const val PERCENT = "percent"
  }
}
