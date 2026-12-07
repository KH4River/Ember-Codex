package com.embercodex.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /** Registered before the bridge is created, which is what makes a local
     *  plugin reachable from the webview. */
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ImportProgressPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
