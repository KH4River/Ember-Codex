package com.embercodex.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

private const val NOTIFICATION_ID = 41
private const val CHANNEL_ID = "content-import"

/** What the notification shows. A frame without a percent is the last one. */
data class ImportFrame(val title: String, val text: String, val percent: Int?)

/**
 * Keeps the process alive while content imports, so leaving the app does not lose the job, and
 * carries its progress in one notification.
 */
class ImportProgressService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val frame = latest
    if (intent == null || frame == null) {
      stopSelf()
      return START_NOT_STICKY
    }
    running = this
    createChannel(this, frame.title)
    carry(frame)
    // The job can finish before the service is up.
    if (frame.percent == null) {
      end(this)
    }
    return START_NOT_STICKY
  }

  /** Android limits how long this kind of service may run, and ends the app if it stays. */
  override fun onTimeout(startId: Int, fgsType: Int) {
    leave()
  }

  override fun onDestroy() {
    running = null
    super.onDestroy()
  }

  private fun carry(frame: ImportFrame) {
    ServiceCompat.startForeground(
        this,
        NOTIFICATION_ID,
        build(this, frame),
        ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
    )
  }

  private fun leave() {
    // Detaching keeps what the service holds, so it has to hold the latest frame.
    latest?.let { carry(it) }
    // The notification stays in the shade after the service is gone.
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_DETACH)
    running = null
    stopSelf()
  }

  companion object {
    var latest: ImportFrame? = null
    private var running: ImportProgressService? = null

    fun show(context: Context) {
      val frame = latest ?: return
      createChannel(context, frame.title)
      context
          .getSystemService(NotificationManager::class.java)
          .notify(NOTIFICATION_ID, build(context, frame))
    }

    fun end(context: Context) {
      val service = running
      if (service == null) {
        show(context)
      } else {
        service.leave()
      }
    }

    private fun build(context: Context, frame: ImportFrame): Notification {
      val running = frame.percent != null
      val builder =
          NotificationCompat.Builder(context, CHANNEL_ID)
              .setContentTitle(frame.title)
              .setContentText(frame.text)
              .setSmallIcon(android.R.drawable.stat_sys_download)
              .setPriority(NotificationCompat.PRIORITY_LOW)
              .setOnlyAlertOnce(true)
              .setOngoing(running)
              .setAutoCancel(!running)
      if (frame.percent != null) {
        builder.setProgress(100, frame.percent, false)
      }
      return builder.build()
    }

    private fun createChannel(context: Context, name: String) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
        return
      }
      val channel = NotificationChannel(CHANNEL_ID, name, NotificationManager.IMPORTANCE_LOW)
      context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }
  }
}
