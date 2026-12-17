package com.embercodex.app

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import androidx.activity.ComponentActivity
import androidx.core.content.FileProvider
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import java.io.File

private const val SHARE_REQUEST = 42

/** Hands a cache file to the system share sheet. Resolves false when the sheet is dismissed. */
class ShareFileModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private var pending: Promise? = null

  // A chooser that was only dismissed leaves the app visible; a chosen app covers it.
  private var covered = false
  private val watch = LifecycleEventObserver { _, event ->
    if (event == Lifecycle.Event.ON_STOP) {
      covered = true
    }
  }

  private val results =
      object : BaseActivityEventListener() {
        override fun onActivityResult(
            activity: Activity,
            requestCode: Int,
            resultCode: Int,
            data: Intent?,
        ) {
          if (requestCode != SHARE_REQUEST) {
            return
          }
          (activity as ComponentActivity).lifecycle.removeObserver(watch)
          pending?.resolve(resultCode != Activity.RESULT_CANCELED || covered)
          pending = null
        }
      }

  init {
    context.addActivityEventListener(results)
  }

  override fun getName() = "ShareFile"

  @ReactMethod
  fun share(path: String, title: String, promise: Promise) {
    val activity = reactApplicationContext.currentActivity as? ComponentActivity
    if (activity == null) {
      promise.reject("share", "No screen to share from")
      return
    }
    UiThreadUtil.runOnUiThread {
      try {
        val chooser = chooserFor(activity, File(path), title)
        pending = promise
        covered = false
        activity.lifecycle.addObserver(watch)
        activity.startActivityForResult(chooser, SHARE_REQUEST)
      } catch (error: Exception) {
        promise.reject("share", error)
      }
    }
  }

  private fun chooserFor(activity: Activity, file: File, title: String): Intent {
    val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)
    val send = Intent(Intent.ACTION_SEND)
    send.type = "application/json"
    send.putExtra(Intent.EXTRA_SUBJECT, title)
    send.putExtra(Intent.EXTRA_STREAM, uri)
    send.clipData = ClipData.newRawUri("", uri)
    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    return Intent.createChooser(send, "Share")
  }
}
