import { isAdvantagePreference, isRollKind } from '../shared/models/Advantage';
import { app, dialog, ipcMain } from 'electron';
import { basename, join } from 'node:path';

import type { DatabaseApi } from '../shared/api/DatabaseApi';
import type { PageBox } from '../shared/api/RulebookApi';
import { REVIEW_KINDS, type ReviewDraft, type ReviewKind } from '../shared/packs/review';
import type { CharacterImportTextOptions } from '../shared/characters/importCharacterText';
import { isLocale, type Locale } from '../shared/i18n/messages';
import { isAccent, isScheme, type Accent, type Scheme } from '../shared/models/Theme';
import type { Character } from '../shared/models/Character';
import {
  CONTENT_KINDS,
  type ContentKind,
  type PackDetails,
  type SaveEntryRequest,
} from '../shared/models/Authoring';
import type { ImportTextOptions } from '../shared/packs/importPackText';

import { readJsonFile, writeJsonFile } from './files';
import { mainTranslate } from './messages';
import { portraitDataUrl } from './portrait';
import type { DraftFile } from './draft-file';
import type { ReadingJob } from './reading-job';
import type { ReviewPages } from './review-pages';

function assertJsonText(contents: unknown): asserts contents is string {
  if (typeof contents !== 'string') {
    throw new TypeError('file: contents must be a string');
  }
}

/** The renderer derives the name from a key, so a path separator must not
 *  reach the save dialog. */
function assertJsonName(name: unknown): asserts name is string {
  if (typeof name !== 'string' || !/^[A-Za-z0-9._-]+\.json$/.test(name)) {
    throw new TypeError('file: the file name must be <name>.json');
  }
}

function assertSlug(slug: unknown): asserts slug is string {
  if (typeof slug !== 'string' || slug.length === 0) {
    throw new TypeError('database: the pack slug must be a non-empty string');
  }
}

function assertLocale(value: unknown): asserts value is Locale {
  if (value !== undefined && !isLocale(value)) {
    throw new TypeError('database: the locale must be "en" or "es"');
  }
}

function assertScheme(value: unknown): asserts value is Scheme {
  if (!isScheme(value)) {
    throw new TypeError('database: the scheme must be "dark" or "light"');
  }
}

function assertAccent(value: unknown): asserts value is Accent {
  if (!isAccent(value)) {
    throw new TypeError('database: the accent is not one this build ships');
  }
}

function assertReference(ref: unknown): asserts ref is string {
  if (typeof ref !== 'string' || ref.length === 0) {
    throw new TypeError('database: a content reference must be a non-empty string');
  }
}

function assertUuid(uuid: unknown): asserts uuid is string {
  if (typeof uuid !== 'string' || uuid.length !== 36) {
    throw new TypeError('database: a character uuid must be a 36-character string');
  }
}

function assertCharacter(character: unknown): asserts character is Character {
  if (typeof character !== 'object' || character === null) {
    throw new TypeError('database: a character must be an object');
  }
  assertUuid((character as { uuid?: unknown }).uuid);
}

/** The kind names a table, so nothing else may reach the SQL. */
function assertContentKind(kind: unknown): asserts kind is ContentKind {
  if (!(CONTENT_KINDS as readonly unknown[]).includes(kind)) {
    throw new TypeError('database: unknown kind of content');
  }
}

function assertPackDetails(details: unknown): asserts details is PackDetails {
  if (typeof details !== 'object' || details === null) {
    throw new TypeError('database: the pack details must be an object');
  }
  if (typeof (details as { name?: unknown }).name !== 'string') {
    throw new TypeError('database: a pack needs a name');
  }
}

/** The importer checks every value of the entry; this only keeps another shape
 *  off the IPC surface before it reaches a port. */
function assertSaveEntryRequest(request: unknown): asserts request is SaveEntryRequest {
  if (typeof request !== 'object' || request === null) {
    throw new TypeError('database: a save must be an object');
  }
  const { target, kind, entry } = request as Record<string, unknown>;
  assertContentKind(kind);
  if (typeof target !== 'object' || target === null) {
    throw new TypeError('database: a save names its pack');
  }
  if ('newPack' in target) assertPackDetails(target.newPack);
  else assertSlug((target as { pack?: unknown }).pack);
  if (typeof entry !== 'object' || entry === null) {
    throw new TypeError('database: an entry must be an object');
  }
  assertReference((entry as { key?: unknown }).key);
  if (typeof (entry as { name?: unknown }).name !== 'string') {
    throw new TypeError('database: an entry needs a name');
  }
}

function assertCharacterImportOptions(
  options: unknown,
): asserts options is CharacterImportTextOptions | undefined {
  if (options === undefined) {
    return;
  }
  if (typeof options !== 'object' || options === null) {
    throw new TypeError('database: character import options must be an object');
  }
  const mode = (options as { mode?: unknown }).mode;
  if (mode !== undefined && mode !== 'replace' && mode !== 'keep-both') {
    throw new TypeError('database: character import mode must be replace or keep-both');
  }
  const locale = (options as { locale?: unknown }).locale;
  if (locale !== undefined && !isLocale(locale)) {
    throw new TypeError('database: character import locale must be "en" or "es"');
  }
}

function assertImportOptions(options: unknown): asserts options is ImportTextOptions | undefined {
  if (options === undefined) {
    return;
  }
  if (typeof options !== 'object' || options === null) {
    throw new TypeError('database: import options must be an object');
  }
  const mode = (options as { mode?: unknown }).mode;
  if (mode !== undefined && mode !== 'replace' && mode !== 'keep-both') {
    throw new TypeError('database: import mode must be replace or keep-both');
  }
  const newSlug = (options as { newSlug?: unknown }).newSlug;
  if (newSlug !== undefined && typeof newSlug !== 'string') {
    throw new TypeError('database: newSlug must be a string');
  }
  assertLocale((options as { locale?: unknown }).locale);
}

const jsonFilters = (): { name: string; extensions: string[] }[] => [
  { name: mainTranslate()({ key: 'file.filter.json' }), extensions: ['json'] },
];

/**
 * The renderer sees these operations only. The SQL and the schema stay in this
 * process; no raw statement crosses the bridge, and the payloads are still
 * validated because a renderer can call the preload API directly.
 */
export function registerDatabaseIpc(api: DatabaseApi): void {
  ipcMain.handle('database:list-abilities', () => api.listAbilities());
  ipcMain.handle('database:list-packs', () => api.listPacks());
  ipcMain.handle('database:get-settings', () => api.getSettings());
  ipcMain.handle('database:set-ui-locale', (_event, locale: unknown) => {
    assertLocale(locale);
    return api.setUiLocale(locale);
  });
  ipcMain.handle('database:set-ui-scheme', (_event, scheme: unknown) => {
    assertScheme(scheme);
    return api.setUiScheme(scheme);
  });
  ipcMain.handle('database:set-ui-accent', (_event, accent: unknown) => {
    assertAccent(accent);
    return api.setUiAccent(accent);
  });
  ipcMain.handle('database:set-roll-preference', (_event, kind: unknown, preference: unknown) => {
    if (!isRollKind(kind) || !isAdvantagePreference(preference)) {
      throw new TypeError('unknown advantage preference');
    }
    return api.setRollPreference(kind, preference);
  });
  ipcMain.handle(
    'database:import-pack',
    (event, contents: unknown, options: unknown, requestId: unknown) => {
      assertJsonText(contents);
      assertImportOptions(options);
      if (requestId !== undefined && typeof requestId !== 'number') {
        throw new TypeError('the import request id must be a number');
      }
      return api.importPack(contents, options, (progress) => {
        if (requestId === undefined) return;
        if (event.sender.isDestroyed()) return;
        event.sender.send('database:import-progress', requestId, progress);
      });
    },
  );
  ipcMain.handle('database:export-pack', (_event, slug: unknown, locale: unknown) => {
    assertSlug(slug);
    assertLocale(locale);
    return api.exportPack(slug, locale);
  });
  ipcMain.handle('database:import-translation', (_event, contents: unknown, locale: unknown) => {
    assertJsonText(contents);
    assertLocale(locale);
    return api.importTranslation(contents, locale);
  });
  ipcMain.handle('database:apply-content-language', (_event, locale: unknown) => {
    assertLocale(locale);
    if (locale === undefined) throw new TypeError('database: a content language is required');
    return api.applyContentLanguage(locale);
  });
  ipcMain.handle('database:remove-pack', (_event, slug: unknown, locale: unknown) => {
    assertSlug(slug);
    assertLocale(locale);
    return api.removePack(slug, locale);
  });
  ipcMain.handle('database:list-characters', () => api.listCharacters());
  ipcMain.handle('database:load-character', (_event, uuid: unknown) => {
    assertUuid(uuid);
    return api.loadCharacter(uuid);
  });
  ipcMain.handle('database:load-sheet', (_event, uuid: unknown) => {
    assertUuid(uuid);
    return api.loadSheet(uuid);
  });
  ipcMain.handle('database:save-combat-state', (_event, uuid: unknown, state: unknown) => {
    assertUuid(uuid);
    if (typeof state !== 'object' || state === null) {
      throw new TypeError('combat state must be an object');
    }
    return api.saveCombatState(uuid, state as never);
  });
  ipcMain.handle('database:save-character', (_event, character: unknown, locale: unknown) => {
    assertCharacter(character);
    assertLocale(locale);
    return api.saveCharacter(character, locale);
  });
  ipcMain.handle('database:list-pack-entries', () => api.listPackEntries());
  ipcMain.handle(
    'database:load-pack-entry',
    (_event, kind: unknown, ref: unknown, copy: unknown) => {
      assertContentKind(kind);
      assertReference(ref);
      return api.loadPackEntry(kind, ref, copy === true);
    },
  );
  ipcMain.handle('database:list-authoring-options', () => api.listAuthoringOptions());
  ipcMain.handle('database:create-pack', (_event, details: unknown, locale: unknown) => {
    assertPackDetails(details);
    assertLocale(locale);
    return api.createPack(details, locale);
  });
  ipcMain.handle(
    'database:edit-pack',
    (_event, slug: unknown, details: unknown, locale: unknown) => {
      assertSlug(slug);
      assertPackDetails(details);
      assertLocale(locale);
      return api.editPack(slug, details, locale);
    },
  );
  ipcMain.handle('database:save-pack-entry', (_event, request: unknown, locale: unknown) => {
    assertSaveEntryRequest(request);
    assertLocale(locale);
    return api.savePackEntry(request, locale);
  });
  ipcMain.handle(
    'database:delete-pack-entry',
    (_event, kind: unknown, ref: unknown, locale: unknown) => {
      assertContentKind(kind);
      assertReference(ref);
      assertLocale(locale);
      return api.deletePackEntry(kind, ref, locale);
    },
  );
  ipcMain.handle('database:delete-character', (_event, uuid: unknown) => {
    assertUuid(uuid);
    return api.deleteCharacter(uuid);
  });
  ipcMain.handle('database:export-character', (_event, uuid: unknown, locale: unknown) => {
    assertUuid(uuid);
    assertLocale(locale);
    return api.exportCharacter(uuid, locale);
  });
  ipcMain.handle('database:import-character', (_event, contents: unknown, options: unknown) => {
    assertJsonText(contents);
    assertCharacterImportOptions(options);
    return api.importCharacter(contents, options);
  });
  ipcMain.handle('database:export-bundle', () => api.exportBundle());
  ipcMain.handle('database:restore-bundle', (_event, contents: unknown, locale: unknown) => {
    assertJsonText(contents);
    assertLocale(locale);
    return api.restoreBundle(contents, locale);
  });
  ipcMain.handle('database:list-origins', () => api.listOrigins());
  ipcMain.handle('database:list-classes', () => api.listClasses());
  ipcMain.handle('database:list-creation-content', () => api.listCreationContent());
  ipcMain.handle('database:list-premades', () => api.listPremades());
  ipcMain.handle('database:list-class-options', (_event, classRef: unknown) => {
    assertReference(classRef);
    return api.listClassOptions(classRef);
  });
  ipcMain.handle('database:get-species-detail', (_event, speciesRef: unknown) => {
    assertReference(speciesRef);
    return api.getSpeciesDetail(speciesRef);
  });
  ipcMain.handle('database:sqlite-version', () => api.sqliteVersion());
}

/** JSON files are read and written here, so the renderer never sees a path. */
export function registerFileIpc(): void {
  ipcMain.handle('file:open', async (_event, locale: unknown) => {
    assertLocale(locale);
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: jsonFilters(),
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    const path = result.filePaths[0];
    return { name: basename(path), contents: readJsonFile(path, locale) };
  });

  ipcMain.handle('portrait:pick', async (_event, locale: unknown) => {
    assertLocale(locale);
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return portraitDataUrl(result.filePaths[0], locale);
  });

  ipcMain.handle(
    'file:save',
    async (_event, contents: unknown, suggestedName: unknown, locale: unknown) => {
      assertJsonText(contents);
      assertJsonName(suggestedName);
      assertLocale(locale);
      const result = await dialog.showSaveDialog({
        defaultPath: join(app.getPath('documents'), suggestedName),
        filters: jsonFilters(),
      });
      if (result.canceled || !result.filePath) {
        return false;
      }
      writeJsonFile(result.filePath, contents, locale);
      return true;
    },
  );
}

function assertPage(page: unknown): asserts page is number {
  if (!Number.isInteger(page) || (page as number) < 1) {
    throw new TypeError('rulebook: a page must be a positive integer');
  }
}

function assertBox(box: unknown): asserts box is PageBox {
  const sides = ['x', 'y', 'width', 'height'] as const;
  if (typeof box !== 'object' || box === null || !sides.every((side) => Number.isFinite((box as PageBox)[side]))) {
    throw new TypeError('rulebook: a box needs its four sides');
  }
}

function assertDraft(draft: unknown): asserts draft is ReviewDraft {
  if (typeof draft !== 'object' || draft === null || !Array.isArray((draft as ReviewDraft).entries)) {
    throw new TypeError('rulebook: a draft needs its entries');
  }
}

async function pickPdf(): Promise<string | null> {
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  const [path] = result.filePaths;
  if (result.canceled || !path) {
    return null;
  }
  return path;
}

/** The renderer asks for a reading; which file is read is chosen here. */
export function registerRulebookIpc(reading: ReadingJob, drafts: DraftFile, pages: ReviewPages): void {
  ipcMain.handle('rulebook:choose', async (_event, locale: unknown) => {
    assertLocale(locale);
    const path = await pickPdf();
    if (path) {
      // The reading runs on; the window hears of it as it goes.
      void reading.start(path);
    }
  });
  ipcMain.handle('rulebook:clear', () => {
    pages.close();
    reading.clear();
  });
  ipcMain.handle('rulebook:state', () => reading.state());
  ipcMain.handle('rulebook:draft', () => drafts.read()?.draft ?? null);
  ipcMain.handle('rulebook:save-draft', (_event, draft: unknown) => {
    assertDraft(draft);
    const saved = drafts.read();
    if (saved) {
      reading.changed({ ...saved, draft });
    }
  });
  ipcMain.handle('rulebook:page', (_event, page: unknown) => {
    assertPage(page);
    return pages.image(page);
  });
  ipcMain.handle('rulebook:find-pdf', async (_event, locale: unknown) => {
    assertLocale(locale);
    const path = await pickPdf();
    if (!path) {
      return 'cancelled';
    }
    if (await pages.moveTo(path)) {
      return 'found';
    }
    return 'other';
  });
  ipcMain.handle('rulebook:read-box', (_event, page: unknown, box: unknown) => {
    assertPage(page);
    assertBox(box);
    return pages.box(page, box);
  });
  ipcMain.handle('rulebook:read-entry', (_event, kind: unknown, page: unknown, lines: unknown) => {
    assertPage(page);
    if (!REVIEW_KINDS.includes(kind as ReviewKind) || typeof lines !== 'string') {
      throw new TypeError('rulebook: an entry needs its kind and its text');
    }
    return pages.entry(kind as ReviewKind, page, lines);
  });
  ipcMain.handle('rulebook:close-pages', () => pages.close());
}
