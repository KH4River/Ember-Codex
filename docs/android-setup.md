# Android setup

Build the Ember Codex phone app in `mobile/` and run it on a phone over WiFi.

Everything here is copy-paste. Commands are PowerShell on Windows.

## What you need

| | |
|---|---|
| Node | 22 or later |
| JDK | 21 |
| Android SDK | platform 37, build-tools 37.0.0, platform-tools |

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
& "$Sdk\cmdline-tools\latest\bin\android.exe" --sdk="$Sdk" sdk install platform-tools platforms/android-37.0 build-tools/37.0.0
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
npm install; npm --prefix mobile install
cd mobile\android; .\gradlew.bat assembleRelease -PreactNativeArchitectures=x86_64,arm64-v8a
adb install -r app\build\outputs\apk\release\app-release.apk
```

The APK is at `mobile\android\app\build\outputs\apk\release\app-release.apk`.

The first build downloads Gradle and every dependency, and takes minutes. Later
builds are much quicker. A clone in a deep folder can fail the native build,
because Windows stops a path at 260 characters.

## 7. Check it works

```powershell
adb shell monkey -p com.embercodex.app -c android.intent.category.LAUNCHER 1
```

The first launch writes the bundled content and shows its progress. The hub
appears when it is done. A failure is shown on screen with a retry.

## Release signing

The release build is still signed with the debug key in
`mobile/android/app/debug.keystore`, which is in the repository and so is not
private. Change it to a key of your own before handing the app to anyone: an
installed app only accepts updates signed with the same key, and changing the key
later means uninstalling, which erases the characters on the phone.

Keep the keystore and its passwords outside the repository and back them up.
`*.jks` and `keystore.properties` files are ignored by git.

## Troubleshooting

**`adb` is not recognised** — close the terminal and open a new one. The PATH change needs it.

**`adb devices` is empty**

- Phone and computer are on different WiFi. A work phone and a home laptop will not see each other.
- The pairing code expired. Open the dialog again and use a fresh code and port.
- You used the pairing port for `connect`. They are different ports.

**The connection keeps dropping** — wireless debugging ends when the screen locks. Keep the screen on.

**`JAVA_HOME is not set`** — set it and open a new terminal.

**`SDK processing ... only understands SDK XML versions up to 3`** — harmless.

**Gradle downloads a build-tools version you did not ask for** — harmless.

**Something fails with a policy message instead of an error code** — managed Windows machines block unsigned tools without saying so. Ask your administrator whether `adb.exe` is blocked.

## iOS

Not covered. Apple ships the iOS SDK only through Xcode, which needs macOS, so an iOS build cannot be made or run from any other platform. Desktop packaging, release signing and the test suite are summarised in `docs/distribution.md`.