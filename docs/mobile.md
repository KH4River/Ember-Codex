# React Native app

`mobile/` is an Android shell over `shared/`. It seeds and reads the same
database as the other shells through one op-sqlite connection, and measures
whether that is fast enough. It has no screens of its own yet.

It installs as `com.embercodex.app.r0`, beside the Capacitor build, with its
own database.

## Build and run

Needs JDK 21 and the Android SDK.

```sh
cd mobile
npm install
cd android
./gradlew assembleRelease -PreactNativeArchitectures=x86_64,arm64-v8a
adb install -r app/build/outputs/apk/release/app-release.apk
```

The release build is signed with the debug key. From the repository root,
`npm run mobile:check` type-checks the app; its logic is tested by
`npm run test:node`.

On Windows, a native dependency with long source paths can exceed the
260-character limit and fail the native build.

## Measuring

Open the app, then **Measure**. Each job reads a character sheet every half
second while it runs. All but **Export with no save waiting** also ask for one
save after a second, and a read asked for after a save waits for it.

## Gates

Emulator numbers (Android 16, x86_64, 2 GB), release build. **No phone has
been measured.**

| Gate | Emulator | Result |
|---|---|---|
| Cold seed under 60 s, progress moving | 6.3 to 19.9 s | passed |
| Full export under 60 s | 7.3 to 9.0 s; 24.9 to 27.8 s with the bench pack | passed |
| No read blocked over 200 ms during an export, no save waiting | 146 to 183 ms | passed |
| The same with a save waiting | 6.6 to 8.4 s; 26.3 s with the bench pack | failed |
| No frame gap over 100 ms during an export | 44 to 76 ms usually; 127 ms and 306 ms once each, 250 ms once with the bench pack | failed |
| A pack import does not block reads | 1.9 s of a 2.2 s import | failed |
| Saves during a job queue and complete | waited, then completed | passed |

The bench pack is 2000 invented spells. An export is 1,053,377 bytes without it
and 2,885,443 with it. The Capacitor build takes about 9 minutes to export on
the emulator and over 8 on a phone.

The two blocked-read failures follow from the scheduling rule, not from the
driver's speed: a read asked for after a write waits for that write, and the
write waits its turn behind an export.

A relaunch is ready in 1.0 s without reseeding, and a first seed killed partway
completes on the next launch.
