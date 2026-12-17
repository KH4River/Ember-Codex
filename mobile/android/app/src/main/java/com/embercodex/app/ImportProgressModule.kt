package com.embercodex.app

import android.content.Intent
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap

/** Sends each frame of an import to the service that shows it. */
class ImportProgressModule(context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {
  private var title = ""

  override fun getName() = "ImportProgress"

  @ReactMethod
  fun start(frame: ReadableMap, promise: Promise) {
    title = frame.getString("title").orEmpty()
    show(frame, promise)
  }

  @ReactMethod
  fun update(frame: ReadableMap, promise: Promise) {
    show(frame, promise)
  }

  /** A frame without a percent is the last one. */
  @ReactMethod
  fun finish(frame: ReadableMap, promise: Promise) {
    show(frame, promise)
  }

  private fun show(frame: ReadableMap, promise: Promise) {
    val intent = Intent(reactApplicationContext, ImportProgressService::class.java)
    intent.putExtra(ImportProgressService.TITLE, title)
    intent.putExtra(ImportProgressService.TEXT, frame.getString("text"))
    if (frame.hasKey("percent")) {
      intent.putExtra(ImportProgressService.PERCENT, frame.getInt("percent"))
    }
    try {
      ContextCompat.startForegroundService(reactApplicationContext, intent)
      promise.resolve(null)
    } catch (error: Exception) {
      promise.reject("notification", error)
    }
  }
}
