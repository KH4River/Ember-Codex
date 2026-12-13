# React Native app

`mobile/` is an Android shell over `shared/`. It seeds and reads the same
database as the other shells through three op-sqlite connections (one writes,
one serves reads, one serves backups and
exports), and measures whether that is fast enough.

Its screens so far are a hub, the characters list and a character sheet, in the
colours and language the database stores.

The sheet keeps hit points, armour class, initiative, speed and status on top,
with Actions and Spells under them. It takes damage and healing, rolls death
saves, edits conditions and effects, rolls actions and casts spells, and saves
what changes. It has no Features, Overview or Inventory view, no rests, no coins,
no Metamagic and no editing of the character.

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

The palettes are generated from the desktop stylesheet. After a theme change
there, run `node tools/generate-mobile-theme.mjs`.

Icons are [Material Symbols Outlined](https://github.com/google/material-design-icons),
Apache License 2.0, in `android/app/src/main/assets/fonts/`.

Windows stops a path at 260 characters. The app builds its native code in
`mobile/.cxx` to stay under that; a clone in a much deeper folder can still
fail the native build.

## Measuring

Open the app, then **Measure**, which also shows how long startup took. Each job reads a character sheet every half
second while it runs. All but **Export with no save waiting** also ask for one
save after a second. A save waits for another write, not for a backup.

## Gates

Release builds. The phone is a OnePlus Nord CE4 Lite (CPH2621); the emulator is
Android 16, x86_64, 2 GB.

| Gate | Phone | Emulator | Result on the phone |
|---|---|---|---|
| Cold seed under 60 s, progress moving | 8.2 s | 6.3 to 19.9 s | passed |
| Full export under 60 s | 10.7 to 12.3 s; 36.1 s with the bench pack | 6.9 to 7.7 s; 23.7 s with the bench pack | passed |
| No read blocked over 200 ms during an export, no save waiting | 197 ms | 141 ms | passed |
| The same with a save waiting | 196 ms; 242 ms with the bench pack | 145 to 290 ms; 211 ms with the bench pack | missed with the bench pack |
| No frame gap over 100 ms during an export | 37 to 46 ms | 42 to 64 ms usually; 124 ms once | passed |
| A pack import does not block reads | 2.7 s; worst read 206 ms, frame gap 118 ms | 2 s; worst read 155 to 600 ms, frame gap 144 to 176 ms | missed |
| Saves during a job queue and complete | 3 ms during an export; 1.7 s during an import, 8.8 s while removing the bench pack | 1 to 16 ms; 1 to 1.6 s; 5 s | passed |

Removing the bench pack took 9.8 s on the phone, with a worst read of 240 ms.

The bench pack is 2000 invented spells. An export is 1,053,377 bytes without it
and 2,885,443 with it. The Capacitor build takes about 9 minutes to export on
the emulator and over 8 on a phone.

There is one writer, so a save made during a pack import or removal waits for
it. Screens keep reading meanwhile and show what was there before. The one
exception: a character edited during such a job and then reopened waits for the
job to finish, because reading it early would let the next save undo the edit.

A relaunch is ready in under a second (0.5 s on the phone) without reseeding, and a first seed killed
partway completes on the next launch.
