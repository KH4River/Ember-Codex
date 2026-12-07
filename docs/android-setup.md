# Android setup

Build the Ember Codex Android app and run it on a phone over WiFi.

Everything here is copy-paste. Commands are PowerShell on Windows.

## What you need

| | |
|---|---|
| Node | 22 or later |
| JDK | 21 |
| Android SDK | platform 36, build-tools 36.0.0, platform-tools |

Android Studio is not needed. Everything below is command line.

## 1. Install the JDK

```powershell
winget install --id EclipseAdoptium.Temurin.21.JDK -e --accept-package-agreements --accept-source-agreements
```

Tell Windows where it is:

```powershell
[Environment]::SetEnvironmentVariable('JAVA_HOME', 'C:\path\to\jdk-21.x.y-hotspot', 'User')
```

## 2. Install the Android SDK

Download "Command line tools only" from <https://developer.android.com/studio> and unzip it so that `cmdline-tools\latest\bin\` exists inside your SDK folder.

```powershell
$Sdk = "$env:LOCALAPPDATA\Android\Sdk"
& "$Sdk\cmdline-tools\latest\bin\android.exe" --sdk="$Sdk" sdk install platform-tools platforms/android-36 build-tools/36.0.0
```

If it stops to ask about licences:

```powershell
& "$Sdk\cmdline-tools\latest\bin\sdkmanager.bat" --licenses
```

## 3. Set environment variables

```powershell
$Sdk = "$env:LOCALAPPDATA\Android\Sdk"
[Environment]::SetEnvironmentVariable('ANDROID_HOME', $Sdk, 'User')
[Environment]::SetEnvironmentVariable('ANDROID_SDK_ROOT', $Sdk, 'User')
[Environment]::SetEnvironmentVariable('Path', $env:Path + ";$Sdk\platform-tools", 'User')
```

The third line puts `adb` on your PATH, so the commands below stay short.

**Close the terminal and open a new one.** These are read at startup, so nothing changes until you do.

## 4. Turn on wireless debugging on the phone

Needs Android 11 or newer. Phone and computer on the same WiFi.

1. **Settings → About phone** → tap **Build number** seven times
2. **Settings → Developer options → Wireless debugging** → on
3. Tap **Pair device with pairing code**

The dialog shows an IP, a port and a 6-digit code. It closes in under a minute.

## 5. Connect

Run this while the dialog is still open:

```powershell
adb pair <ip>:<port> <code>
```

You should see:

```
Successfully paired to 10.0.0.5:41234
```

Now go back to **Wireless debugging**, not the pairing dialog. It shows a **different** IP and port. Use that one:

```powershell
adb connect <ip>:<port>
adb devices -l
```

Your phone should be listed.

## 6. Build and install

From the repository root:

```powershell
npm install; npm run cap:sync; .\android\gradlew.bat -p android assembleDebug
```

`-p android` points Gradle at the Android project, so you can stay in the repository root.

Install it:

```powershell
adb install android\app\build\outputs\apk\debug\app-debug.apk
```

The APK is at `android\app\build\outputs\apk\debug\app-debug.apk`.

The first build downloads Gradle and every dependency, and takes minutes. Later builds take seconds.

## 7. Check it works

```powershell
adb logcat -c
adb shell monkey -p com.embercodex.app -c android.intent.category.LAUNCHER 1
adb logcat -d -s "Capacitor/Console"
```

Look for this line:

```
SQLite 3.53.3
```

That is the pass signal. It means the database opened and every migration ran. The six abilities should be on screen.

**Do not judge by whether the app opens.** It renders a screen even when the database fails, so a broken app can look fine. If you see `Database initialization failed` instead, the database is the problem and the reason is in the same log.

## Everyday loop

After every change:

```powershell
npm run cap:sync; .\android\gradlew.bat -p android assembleDebug
adb install android\app\build\outputs\apk\debug\app-debug.apk
```

The first command rebuilds the web app and copies it into the Android project. The second rebuilds the APK. Skipping either installs the previous build, and you will spend the afternoon debugging code you already fixed.

## Release signing

A debug APK is signed with the SDK's debug key. A release APK needs your own
key, and the app reads it from `android/keystore.properties` when that file
exists. Without the file, `assembleRelease` still builds and signs with the
debug key, which is useful for testing and not for distribution.

1. Create a keystore once and store it outside the repository:

   ```powershell
   New-Item -ItemType Directory -Force android\keystore
   keytool -genkeypair -v -keystore android\keystore\ember-codex-release.jks `
     -alias ember-codex -keyalg RSA -keysize 2048 -validity 10000
   ```

2. Copy the template and fill in the passwords:

   ```powershell
   Copy-Item android\keystore.properties.example android\keystore.properties
   ```

3. Build the signed release:

   ```powershell
   npm run cap:sync
   .\android\gradlew.bat -p android assembleRelease
   ```

The APK is at `android\app\build\outputs\apk\release\app-release.apk`.

`android/keystore.properties` and every `*.jks`/`*.keystore` file are ignored by
git. Never commit the keystore or its passwords; back the keystore up separately,
because a store key cannot be replaced for an installed app.

`storeFile` is resolved from `android/app`, so the template's
`../keystore/ember-codex-release.jks` points at `android/keystore/`.

## Troubleshooting

**`adb` is not recognised** — close the terminal and open a new one. The PATH change needs it.

**`adb devices` is empty**

- Phone and computer are on different WiFi. A work phone and a home laptop will not see each other.
- The pairing code expired. Open the dialog again and use a fresh code and port.
- You used the pairing port for `connect`. They are different ports.

**The connection keeps dropping** — wireless debugging ends when the screen locks. Keep the screen on.

**The app runs old code** — you skipped `cap:sync` or the Gradle step. Run all three commands in the everyday loop.

**`JAVA_HOME is not set`** — set it and open a new terminal.

**`SDK processing ... only understands SDK XML versions up to 3`** — harmless.

**Gradle downloads a build-tools version you did not ask for** — harmless.

**Something fails with a policy message instead of an error code** — managed Windows machines block unsigned tools without saying so. Ask your administrator whether `adb.exe` is blocked.

## Notes

`android/` is generated by `npx cap add android` and committed, apart from Gradle output and the copied web assets, which its `.gitignore` covers. `npm run cap:add:android` regenerates it.

Two files were edited by hand and would be lost if the folder were regenerated:

- `android/app/src/main/AndroidManifest.xml`
- `android/app/src/main/res/xml/data_extraction_rules.xml`

They keep the database out of cloud backup, so a restored backup cannot arrive holding characters whose content rows no longer exist.

## Data layer

The Android UI thread does not own the database. `shared/db` and `shared/packs`
run in a Web Worker, and the worker sends `DatabasePort` calls to the main
thread, which owns the `@capacitor-community/sqlite` connection. The worker
bundle still carries the data layer, so this is a thread boundary, not a native
one. Desktop does not do this: Electron main owns the database there. A typed
native plugin would remove the data layer from the webview entirely.

## First launch and the import notification

The first launch writes the bundled content: 4,865 rows through the webview,
which is the one wait long enough to lose the app. While it runs, the app
raises a foreground service (`ImportNotificationService`) and shows its progress
in the notification shade. The service owns no data; it exists so Android does
not stop the webview when you leave the app, and so you can see that the
minutes are progress and not a hang.

What that buys and what it does not:

- Home, the notification shade, or the screen locking: the import continues and
  the notification keeps moving.
- Swiping the app from recents: the webview goes with it, so the import stops.
  Nothing is committed: the whole import is one transaction, and the next launch
  starts it again.
- Android 13 and later asks once for notification permission. A refusal does not
  stop the import; it only hides the progress.
- An import that fails leaves a notification saying so, and the boot screen
  offers the retry; it never reports content the database does not have.
- A battery optimiser that kills apps in the background can still end it, which
  is also true of the screen staying on.

The same notification covers a pack import from the Packs page, where the wait
is seconds.

## iOS

Not covered. Apple ships the iOS SDK only through Xcode, which needs macOS, so the iOS shell cannot be built or run from any other platform. Desktop packaging, release signing and the test suite are summarised in `docs/distribution.md`.