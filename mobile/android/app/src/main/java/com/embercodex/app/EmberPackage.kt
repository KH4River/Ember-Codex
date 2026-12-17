package com.embercodex.app

import android.view.View
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ReactShadowNode
import com.facebook.react.uimanager.ViewManager

/** The app's own native modules. */
class EmberPackage : ReactPackage {
  @Deprecated("Deprecated in Java")
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
      listOf(ShareFileModule(reactContext), ImportProgressModule(reactContext))

  override fun createViewManagers(
      reactContext: ReactApplicationContext
  ): List<ViewManager<View, ReactShadowNode<*>>> = emptyList()
}
