package com.embercodex.app

import android.content.Intent
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UiThreadUtil

/**
 * Sends each frame of an import to the service that shows it. Only the first frame starts the
 * service: Android refuses a start from the background, so the later ones reach it directly.
 */
class ImportProgressModule(context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {
  private var title = ""

  override fun getName() = "ImportProgress"

  @ReactMethod
  fun start(frame: ReadableMap, promise: Promise) {
    title = frame.getString("title").orEmpty()
    ImportProgressService.latest = frameOf(frame)
    val intent = Intent(reactApplicationContext, ImportProgressService::class.java)
    try {
      ContextCompat.startForegroundService(reactApplicationContext, intent)
      promise.resolve(null)
    } catch (error: Exception) {
      promise.reject("notification", error)
    }
  }

  @ReactMethod
  fun update(frame: ReadableMap, promise: Promise) {
    post(frame, promise) { ImportProgressService.show(reactApplicationContext) }
  }

  @ReactMethod
  fun finish(frame: ReadableMap, promise: Promise) {
    post(frame, promise) { ImportProgressService.end(reactApplicationContext) }
  }

  /** On the main thread, in step with the service's own callbacks. */
  private fun post(frame: ReadableMap, promise: Promise, work: () -> Unit) {
    val next = frameOf(frame)
    UiThreadUtil.runOnUiThread {
      ImportProgressService.latest = next
      try {
        work()
        promise.resolve(null)
      } catch (error: Exception) {
        promise.reject("notification", error)
      }
    }
  }

  private fun frameOf(frame: ReadableMap): ImportFrame {
    var percent: Int? = null
    if (frame.hasKey("percent")) {
      percent = frame.getInt("percent")
    }
    return ImportFrame(title, frame.getString("text").orEmpty(), percent)
  }
}
