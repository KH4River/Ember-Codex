# Ember Codex

This is an Ember Codex app built mainly with [Electron](https://electronjs.org) and [Angular](https://angular.dev), with SQLite underneath. It is a character creator for the 2024 D&D ruleset that keeps everything on your own device, so there is no account and nothing to sync: a character stays on the device where you made it. The SRD 5.2.1 core is built in and seeded on first launch; anything else arrives separately as importable packs, each able to declare its own licence and attribution.

The project is under active development.

## Requirements

Since it is a NodeJS project, installing dependencies is straightforward as soon as you have NodeJS (and by extension NPM) on your machine: open the project folder and run `npm i`.

Node 22 or later is required, because `node:sqlite` has no earlier implementation and the verification harness depends on it.

| Concern | Choice |
|---|---|
| Desktop shell | Electron |
| UI | Angular, using standalone components and signals |
| Mobile shell | React Native (Android) |
| Database | SQLite, via `node:sqlite` on desktop and op-sqlite on mobile |
| Tests | Vitest |

Exact versions are pinned in `package.json` and `package-lock.json`.

## Running it

From then on, starting the project using Electron will require running `npm run electron`, which will trigger two concurrent processes: the renderer process, where our Angular application runs on port 4200 by default, and the main process which is our Electron app wrapping around the browser, showing said Angular application.

**The compile step that runs first is not optional.** `electron/build/` is gitignored, so on a fresh clone it does not exist and `package.json` points `main` into it, which means a clone that skips the build exits with a module-not-found error on `app.js`.

It is recommended to just run `npm run serve` or `ng serve` (in case the Angular CLI is installed globally on your machine) to work directly in the Angular application, in which case http://localhost:4200 is all you need for the interface. There is no database in a browser, so anything that touches SQLite has to be checked through Electron or on a device. Running the two in separate terminals is also worth considering, because `npm run electron` uses `--kill-others` and a crash in one process takes down the other, and a stale `ng serve` already holding port 4200 will make a second one fail to bind.

| Script | What it does |
|---|---|
| `npm run electron` | Compile the main process, then serve and launch the desktop app |
| `npm run serve` | Angular dev server on port 4200 |
| `npm run build` | Production Angular build |
| `npm run build:electron` | Compile `electron/` on its own |
| `npm run generate:migrations` | Rebuild the generated migrations module, for a reason explained below |
| `npm run generate:srd` | Regenerate the built-in SRD pack from the 2024 SRD API |
| `npm run test` | Both test suites |
| `npm run test:angular` | Angular specs through `ng test` |
| `npm run test:node` | Shared and Electron specs through TypeScript and Vitest |
| `npm run watch` | Development build in watch mode |
| `npm run ng` | Pass anything through to the Angular CLI |
| `npm run mobile:check` | Type-check the phone app |
| `npm run e2e` | Playwright against the built desktop app |
| `npm run package` | Desktop installer in `release/` |

The phone app lives in `mobile/` and needs a JDK and the Android SDK. [`docs/android-setup.md`](docs/android-setup.md) covers the path from a fresh clone to an app on a phone.

## Verification

Before a change is reported as done, all three of these must pass:

```
node tools/verify-migration.mjs
npm test
npm run build
```

`verify-migration.mjs` applies the schema to an in-memory database and checks that it holds up: that every table is created, that every foreign key resolves to a real table and column, and that the rules-specific shapes behave such as HP at zero, weapon masteries, ability ceilings and rest generations. It is worth reading, since it doubles as executable documentation of what this project believes.

`npm test` runs both suites: `ng test` for Angular, then `tsc -p tsconfig.test.json` followed by Vitest for the shared and Electron specs. The second suite exists because those specs sit outside the Angular workspace, where `ng test` cannot see them. `npm run test:angular` and `npm run test:node` run either side on its own.

None of those three compile `electron/`, so anything touching the main process also needs `npm run build:electron`, since a TypeScript error in `electron/app.ts` would otherwise pass every gate.

## Layout

As of writing this, all Electron logic lives within the folder `electron/`.

| Path | Holds |
|---|---|
| `angular/` | The Angular application, its specs, and `angular.json`, which is the workspace root |
| `shared/` | Platform-agnostic code imported by both shells: the schema, migrations, repositories, models, pack logic and their specs |
| `electron/` | Main process only: window, paths, the typed database API and IPC, plus its specs |
| `mobile/` | The React Native app for Android |
| `docs/` | Android setup, the phone app, distribution, the pack format and its sample, and the interface-language guide |
| `tools/` | Verification harnesses, which are not application code |

Because `angular.json` sits inside `angular/`, the npm scripts `cd angular` before calling `ng`, and running `ng` from the repository root fails with a confusing "not available when running the Angular CLI outside a workspace".

The `@/*` import alias maps to both `angular/src/app/*` and `shared/*`, so a component importing `@/models/Character` resolves to `shared/models/`. Reading an import gives you the consumer, never the definition.

## The database

The schema lives in `shared/db/migrations/*.sql` and is applied in order at startup, each file setting its own `PRAGMA user_version` so the runner knows how many have already been applied.

Migrations cannot be imported directly: Node cannot import a `.sql` file, and the Angular builder's `.sql` loader breaks Node builtin resolution in the test build. So `shared/db/migrations.generated.ts` is generated from them instead.

**Run `npm run generate:migrations` after editing any `.sql` file.** The verification harness fails loudly if you forget, because otherwise the application runs stale SQL while the harness tests the fresh file.

The application reaches SQLite through a single `DatabasePort` interface with two adapters, one talking to `node:sqlite` over Electron IPC on the desktop and one using op-sqlite on mobile. Business SQL lives in `shared/db/repositories/` and never inside an adapter, which is what lets the same statements execute on every platform.

## Characters

A character is a portable `uuid` plus the rows that hang off it: ability scores, classes, proficiencies, items and the rest. The creation page writes the character in one transaction, the list page reads it back, and an edit route reopens it unchanged.

Export and import move a character as a single `ember-codex.character` JSON file through the same platform file seam packs use. The file names content by pack reference, so it carries no pack content: importing a character needs the packs it references to be installed first, and the importer says which pack is missing instead of writing a partial character. Importing a uuid that is already stored asks whether to replace it or keep both, because two characters may legitimately share a name.

## Content and licensing

Character-creation content comes from two places. The SRD 5.2.1 core is generated from the published 2024 SRD API by `tools/generate-srd-pack.mjs` and seeded through the normal pack importer on first launch. Everything else arrives as a user-imported JSON pack. Both carry a `source` row.

The generated SRD pack declares `CC-BY-4.0` and the attribution the licence requires. Its source is the D&D 5e SRD API at `https://www.dnd5eapi.co/api/2024`, which serves SRD 5.2.1 by Wizards of the Coast LLC. Regenerate it with `node tools/generate-srd-pack.mjs`; the output is `shared/srd/srdPack.ts`.

Pack files are `ember-codex.pack` version 1, documented in [`docs/pack-format.md`](docs/pack-format.md). New collections join version 1 until the format genuinely breaks; the validator warns about any other version instead of refusing the file.

Eldritch Invocations are transcribed from the SRD's own options section by the generator, because the API publishes the Warlock feature but not the list. Third-caster subclasses (Eldritch Knight, Arcane Trickster) are Player's Handbook content and none ships: the pack format carries a subclass `castingProgression` of `third`, and a fixture pack proves the combined caster level, so a homebrew pack can supply one without a code change.

`source.license` and `source.attribution` record what a pack declares and the credit that comes with it, and a `CHECK` constraint prevents a pack from claiming a licence without also carrying an attribution. This only records what the source says, though. Nothing verifies the claim, and the database is local to the device with no server and no upload path.

### Your own packs

The app can make a pack of its own and add items, spells, feats, backgrounds, species, subclasses, classes, invocations and metamagic to it, from a blank form or from a copy of anything installed. Imported packs and the SRD are read only; copy an entry to change it. This works on desktop and on the phone.

### Reading a rulebook PDF

The desktop app can read a PDF and draft a pack from it, with a review screen for the entries it is unsure about. It reads the text in the file, and can check it against a local reading model. The model is not shipped with the app: it is looked for in the `reader` folder of the app's user data, or in the folder named by `EMBER_READER_DIR`, which must hold `llama-server`, `GLM-OCR-Q8_0.gguf` and `mmproj-GLM-OCR-Q8_0.gguf`. Without them only the PDF text is read.

### Spanish SRD credits — required before any release that ships it

The English SRD is this repository's generation of the API data. The **Spanish rules text is not ours**: it is Wizards of the Coast's official Spanish translation of SRD 5.2.1, published under CC-BY-4.0. The bilingual index used to align that text to the pack's slugs comes from the Markdown conversion at `github.com/alex3rq/dnd-srd-markdown-espanol` (also CC-BY-4.0), which converted the official PDF; its licence asks for credit for the conversion.

Every release that bundles or generates the Spanish text must carry both credits:

- In the data: the Spanish pack's `source.attribution` (`shared/srd/srdPackEs.ts`, generated by `tools/build-srd-translation.mjs --pack`), and the translation file's `attribution` field if one is shipped.
- In the app: the Settings page (or an About entry) must show the same two lines once Spanish content ships.
- In the release notes: the same two lines.

Do not ship the Spanish text without them, and do not describe it as this project's own translation.

## Interface languages

The interface ships in English and Spanish. A device with no stored choice opens in the browser's language when this build carries it, otherwise English; the choice is remembered, switchable from Settings at any time, mirrored into `app_setting.ui_locale`, and carried by a backup bundle. Spanish is a lazy chunk, so English readers never download it.

Interface text lives in the catalogues under `shared/i18n/`. The rules vocabulary the bundled packs ship — skills, tools, languages — is named by the catalogue too, so it reads in the chosen language without a second pack; a pack's own names and all prose come from the pack, and a translation file imported from the Packs page can rewrite them in place. The bundled SRD also ships as two complete editions — `shared/srd/srdPack.ts` and `srdPackEs.ts` — with the same source key and slugs, so a Spanish interface imports the Spanish one in place; `tools/build-srd-translation.mjs` generates it from the English pack and must be run again when that pack changes. The credits that licence requires are shown on the Settings page. How to change copy, translate content and add a language are documented in [`docs/i18n.md`](docs/i18n.md).

## Themes

The app ships black with an Ember accent. Settings separates the page **mode** (Black, White or System) from the accent **theme**: Ember, Rose, Arcane, Grove, Storm, Dawn and Tome — the six after Ember each with a pastel variant that brings its own page colour — plus Blood Moon, Basic and High contrast. Both choices are remembered, applied before the page paints from renderer storage — System resolves through the OS setting and follows it when it changes — mirrored into `app_setting.ui_scheme` and `app_setting.ui_accent`, and carried by a backup bundle as `settings.uiScheme` and `settings.uiAccent`. The Electron splash follows the OS until the page paints. A bundle without theme settings leaves the installed ones alone, and a bundle that knows only some of them restores those on their own.


## Roadmap

| Area | Where it is going |
|---|---|
| Content packs | Importing additional character-creation content as JSON, each pack declaring its own licence and attribution. The SRD 5.2.1 core is already built in |
| Characters | Creating, saving and reopening characters, and moving one between databases as a JSON file |
| Distribution | Windows and Linux installers build with `npm run package`; see [`docs/distribution.md`](docs/distribution.md). The Android app still needs its own signing key |
| Mobile | The Android app covers characters, sheets and packs, but not PDF reading. An iOS build needs macOS and Xcode to compile at all |
