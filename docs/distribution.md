# Distribution

How Ember Codex is packaged, tested and signed. The app is MIT-licensed; see
`LICENSE`. The bundled SRD pack keeps its CC-BY-4.0 attribution inside the pack
file and in its `source` block.

## Desktop

`electron-builder.yml` builds the desktop installers from the two build outputs
the app already produces:

- `electron/build/` — the compiled main process and preload;
- `angular/dist/ember-codex/browser/` — the renderer the packaged app loads.

Both paths are included in the app archive. The packaged load path lives in
`electron/app.ts` and is relative to the app root, so the archive layout must
keep `electron/build/electron/app.js` and
`angular/dist/ember-codex/browser/index.html`.

| Command | Result |
|---|---|
| `npm run package` | Installer for the host platform in `release/` |
| `npm run package:dir` | Unpacked app in `release/<platform>-unpacked/`, no installer |
| `npm run build` | Renderer only |
| `npm run build:electron` | Main process only |

| Setting | Value |
|---|---|
| app id | `com.embercodex.app` |
| product name | Ember Codex |
| version | `package.json` |
| output | `release/` |
| Windows target | NSIS installer |
| Linux target | AppImage |
| icon | `build/icon.png` (512×512) |

The icon has no 512 px original in the repository. `build/icon.png` was made by
upscaling a 432×432
launcher icon to 512×512 with high-quality bicubic interpolation. electron-builder
derives the Windows `.ico` from that PNG. Replace `build/icon.png` with real
artwork at 512 px or larger when it exists.

## End-to-end tests

`e2e/` runs Playwright against the real Electron process:

```powershell
npm run build
npm run build:electron
npm run e2e
```

The config starts a static server on `http://localhost:4200` from the built
renderer, because the unpackaged app loads the dev URL. Each run gets a fresh
user-data directory, so one run cannot see another run's characters. The tests
cover creation, level up, experience, rests and the choices changed after them,
invocations, sheet buttons, the SRD combat rules and pack authoring.

On Linux CI the same command runs under `xvfb-run`. If Electron cannot start
(for example, no display or a missing system library), the suite fails at
`_electron.launch`; the error names the missing piece.

## Accessibility target

The creation tabs and the sheet cards target **WCAG 2.1 AA**:

- every form control has a visible label or an `aria-label`;
- a live error uses `role="alert"`;
- no `div` or `span` is made focusable as a substitute for a button.

This is a target for the surfaces the app owns, not a claim about third-party
content inside a pack.

## Backup and restore

The Characters page writes and reads one JSON bundle:

```json
{
  "format": "ember-codex.bundle",
  "formatVersion": 1,
  "exportedAt": "2026-01-01T00:00:00.000Z",
  "characters": [],
  "packs": [],
  "ownPacks": []
}
```

`characters` holds the same character-file envelopes the single-character
export writes, and `packs` holds the same pack files the pack export writes.
`ownPacks` names the packs made in the app, so a restore keeps them editable.
Restore runs the existing importers, packs first, and reports each item as added
or refused with the importer's own reason. A pack that names content in another
pack is retried after the round that installed its dependency. A whole-database
file copy is not part of the contract; the bundle is. Single-character export
and the per-pack export stay.

## Android

The phone app is built with Gradle from `mobile/android`. See
`docs/android-setup.md` for the build and for the signing key it still needs.

## iOS

iOS is documented as macOS-only and is not attempted here. Apple ships the iOS
SDK only with Xcode, which runs only on macOS. The `shared/` code would carry
over, but the iOS project, signing and Simulator/Xcode steps must run on a Mac.
